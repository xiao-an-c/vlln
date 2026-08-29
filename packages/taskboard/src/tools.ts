// @vlln/dsh-plugin-taskboard 模型工具层。
// 静态路径：tools.register plain spec（JSON Schema 根）。权威分离：模型工具刻意不提供
// update/delete/approve 等人类专属操作，只有 list/get/claim/comment/submit_review/block/release_claim。
import type { HostFace } from './types'
import { STATUSES } from './types'
import type { TaskDomain } from './domain'
import type { AgentOps } from './agent'

/** 工具定义：execute 返回值统一 JSON 序列化为文本输出 */
export interface ToolDef {
  name: string
  description: string
  parameters: Record<string, unknown>
  execute: (args: Record<string, unknown>, exec?: Record<string, unknown>) => unknown
}

/** 输出声明：工具返回值统一按文本渲染（staticSpec 里已 JSON 序列化） */
function toolOutput() {
  return {
    schema: { type: 'string' },
    render: (_args: unknown, value: unknown) => [{ type: 'text', text: String(value) }],
  }
}

/** 包装为 tools 服务可注册的 plain spec；args 为 null/undefined 时兜底 {}（工具层直解引用会抛 TypeError） */
function staticSpec(def: ToolDef) {
  return {
    name: def.name,
    description: def.description,
    parameters: def.parameters,
    output: toolOutput(),
    timeoutMs: 120000,
    execute: function (this: unknown, args?: Record<string, unknown>, exec?: Record<string, unknown>) {
      return Promise.resolve(def.execute.call(this, args ?? {}, exec)).then((value) => JSON.stringify(value))
    },
  }
}

// ---- 共享参数 schema：list 的分页过滤参数 / 各写操作共用的 CAS 双参数 / CAS + reason ----

const LIST_TOOL_PARAMETERS = {
  type: 'object',
  properties: {
    project_id: { type: 'string', description: 'Exact project id' },
    statuses: { type: 'array', items: { type: 'string', enum: STATUSES }, description: 'Filter by status' },
    category_id: { type: 'string', description: 'Filter by category id' },
    parent_id: { type: 'string', description: "Filter by parent task id or identifier (subtasks of that task); the literal 'none' lists top-level tasks only" },
    search: { type: 'string', description: 'Substring search over id/title/description' },
    offset: { type: 'integer', description: 'Page offset' },
  },
  required: ['project_id'],
  additionalProperties: true,
}

const CAS_PARAMETERS = {
  type: 'object',
  properties: {
    task_id: { type: 'string', description: 'Opaque task id' },
    expected_version: { type: 'integer', description: 'Exact current version from taskboard_get' },
  },
  required: ['task_id', 'expected_version'],
  additionalProperties: true,
}

const CAS_WITH_REASON_PARAMETERS = {
  type: 'object',
  properties: {
    task_id: { type: 'string', description: 'Opaque task id' },
    expected_version: { type: 'integer', description: 'Exact current version' },
    reason: { type: 'string', description: 'Concrete reason in Markdown (shown as a board comment)' },
  },
  required: ['task_id', 'expected_version', 'reason'],
  additionalProperties: true,
}

/** 组装全部任务板模型工具定义（name/description/JSON Schema/执行体，执行体委托 domain 与 agentOps） */
export function buildToolDefs(domain: TaskDomain, agentOps: AgentOps): ToolDef[] {
  return [
    {
      name: 'taskboard_list',
      description: 'List bounded current tasks for one exact project_id. Read before selecting or mutating work. The result reports the matching total; pass offset to read past one page.',
      parameters: LIST_TOOL_PARAMETERS,
      execute: (args) => domain.listTasks(args),
    },
    {
      name: 'taskboard_get',
      description: 'Read the current task, its exact optimistic version, description, claim owner, parent/subtask links (parent = the task this one is linked under; subtasks = tasks linked under it), and comments before any write.',
      parameters: {
        type: 'object',
        properties: { task_id: { type: 'string', description: 'Opaque task id or identifier' } },
        required: ['task_id'],
        additionalProperties: true,
      },
      execute: (args) => domain.taskDetail(args),
    },
    {
      name: 'taskboard_claim',
      description: 'Atomically claim one eligible todo task after reading it. Pass the exact current version. Claim admission rechecks status and exclusive ownership against that version.',
      parameters: CAS_PARAMETERS,
      execute: (args, exec) => agentOps.agentClaim(args, exec),
    },
    {
      name: 'taskboard_comment',
      description: 'Append a durable comment after rereading the task. Pass its exact current version; the write increments that version. The body MUST be written in Markdown (the board renders it): structure status updates with headings, bullet lists, bold, tables, and fenced code blocks instead of plain-text walls of text.',
      parameters: {
        type: 'object',
        properties: {
          task_id: { type: 'string', description: 'Opaque task id' },
          expected_version: { type: 'integer', description: 'Exact current version' },
          body: { type: 'string', description: 'Comment body in Markdown (headings/lists/bold/code fences); rendered as Markdown on the board' },
        },
        required: ['task_id', 'expected_version', 'body'],
        additionalProperties: true,
      },
      execute: (args, exec) => agentOps.agentComment(args, exec),
    },
    {
      name: 'taskboard_submit_review',
      description: 'Submit the in_progress task you own for human review, only after verified work. Requires verification evidence, a result comment, and the exact current version. This never accepts the task as done; only a human may accept. Write verification and result_comment in Markdown (the board renders Markdown): summarize what changed, how it was verified (commands + outcomes), files touched, and follow-up risks, using headings and bullet lists.',
      parameters: {
        type: 'object',
        properties: {
          task_id: { type: 'string', description: 'Opaque task id' },
          expected_version: { type: 'integer', description: 'Exact current version' },
          verification: { type: 'string', description: 'Verification evidence in Markdown: steps run, commands + outcomes, files changed (headings/lists/code fences)' },
          result_comment: { type: 'string', description: 'Concise note for the human reviewer, in Markdown' },
        },
        required: ['task_id', 'expected_version', 'verification', 'result_comment'],
        additionalProperties: true,
      },
      execute: (args, exec) => agentOps.agentSubmitReview(args, exec),
    },
    {
      name: 'taskboard_block',
      description: 'Block the in_progress task this session owns, with a concrete non-empty reason and the exact current version. A task you have not claimed can only be changed by a human.',
      parameters: CAS_WITH_REASON_PARAMETERS,
      execute: (args, exec) => agentOps.agentBlock(args, exec),
    },
    {
      name: 'taskboard_release_claim',
      description: 'Release only your own in_progress claim, recording a reason. Read the task first and pass its exact current version.',
      parameters: CAS_WITH_REASON_PARAMETERS,
      execute: (args, exec) => agentOps.agentRelease(args, exec),
    },
  ]
}

/** 逐个把工具注册进 host（每个工具独立 effect，插件停止/更新时随 effect 自动回收） */
export function registerTools(g: HostFace, defs: ToolDef[]): void {
  for (const def of defs) {
    g.effect(() => g.tools.register(staticSpec(def) as Record<string, unknown>), `taskboard: tool ${def.name}`)
  }
}
