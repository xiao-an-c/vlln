// @vlln/dsh-plugin-taskboard 模型工具层。
// 静态路径：tools.register plain spec（JSON Schema 根）。权威分离：模型工具刻意不提供
// update/delete/approve 等人类专属操作，只有 list/get/claim/comment/submit_review/block/release_claim、
// 规划助手专属的 draft/draft_update（DSH-20 起草链路）、plan_acceptance（DSH-49 验收清单 upsert）
// 与 accept/return（DSH-48 助手验收裁决：仅规划助手会话 + 已放权任务）。
import type { HostFace } from './types'
import { PRIORITIES, STATUSES } from './types'
import type { TaskDomain } from './domain'
import type { AgentOps } from './agent'

/** 工具定义：execute 返回值统一 JSON 序列化为文本输出；presentCall 供官方面板/对话 feed 展示 */
export interface ToolDef {
  name: string
  description: string
  parameters: Record<string, unknown>
  execute: (args: Record<string, unknown>, exec?: Record<string, unknown>) => unknown
  /** 官方 presenter（apiproxy viewFor 同源）：调用卡的标题等展示视图；缺省 = 无官方视图 */
  presentCall?: (args: Record<string, unknown>) => unknown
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
    // 官方展示链（apiproxy viewFor / DSH-20 对话 feed 都读它）；缺省不挂
    ...(def.presentCall !== undefined ? { presentCall: def.presentCall } : {}),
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

/** 任务板工具的官方调用视图（generic 卡 + 中文标题；DSH-20 官方面板与对话 feed 共用同一 presenter 链） */
function taskToolView(args: Record<string, unknown>, verb: string): Record<string, unknown> {
  const id = typeof args.task_id === 'string' && args.task_id !== '' ? ` ${args.task_id}` : ''
  return { card: 'generic', kind: 'taskboard', title: `${verb}${id}` }
}

/** 组装全部任务板模型工具定义（name/description/JSON Schema/执行体，执行体委托 domain 与 agentOps） */
export function buildToolDefs(domain: TaskDomain, agentOps: AgentOps): ToolDef[] {
  return [
    {
      name: 'taskboard_list',
      description: 'List bounded current tasks for one exact project_id. Read before selecting or mutating work. Each task reports parentTaskId plus dependency progress: subtaskTotal/subtaskDone/subtaskOpen (parent/child) and dependsOn/dependsOnOpen (explicit serial predecessors, DSH-29); any open count > 0 = blocked by unfinished dependencies — execute dependencies first. The result reports the matching total; pass offset to read past one page.',
      parameters: LIST_TOOL_PARAMETERS,
      presentCall: (args) => taskToolView(args, '查看任务列表'),
      execute: (args) => domain.listTasks(args),
    },
    {
      name: 'taskboard_get',
      description: 'Read the current task, its exact optimistic version, description, claim owner, parent/subtask links (parent = the task this one is linked under; subtasks = tasks linked under it), dependsOn predecessors (explicit serial chain), and comments before any write. subtaskTotal/subtaskDone/subtaskOpen report subtask dependency progress and dependsOnOpen the unresolved predecessors: any of them > 0 means unfinished dependencies block this task — execute dependencies first.',
      parameters: {
        type: 'object',
        properties: { task_id: { type: 'string', description: 'Opaque task id or identifier' } },
        required: ['task_id'],
        additionalProperties: true,
      },
      presentCall: (args) => taskToolView(args, '查看任务'),
      execute: (args) => domain.taskDetail(args),
    },
    {
      name: 'taskboard_draft',
      description: 'Draft a new planning task on this board; it is created directly in backlog and will NOT be dispatched until a human approves it (approve: backlog → todo is human-only). Use this to turn a discussed plan into a concrete task. The description must be self-contained: workers cannot see this conversation — write background, goal, files/modules involved, constraints, and acceptance criteria. Use depends_on to orchestrate: omit it = parallel with other tasks (subject to the project maxConcurrent cap); declare it = serial chain (this task is dispatched only after every predecessor is done/canceled). Capacity rule (DSH-39): before drafting a parallel task group, compare its size with the project maxConcurrent from the injected board context (自动派工容量 line); when parallel tasks M exceed the cap N, the main task description MUST begin with "⚠ 当前项目并发上限 N < 并行任务数 M，请人类先在看板「并行 N」选择器调高，否则将逐个执行" (replace N/M with the real numbers); serial chains via depends_on dispatch one-by-one by dependency and need no such warning.',
      parameters: {
        type: 'object',
        properties: {
          project_id: { type: 'string', description: 'Exact project id' },
          title: { type: 'string', description: 'One-line, deliverable-oriented title' },
          description: { type: 'string', description: 'Self-contained description (background/goal/files/constraints/acceptance criteria) in Markdown' },
          priority: { type: 'string', enum: PRIORITIES, description: 'Defaults to medium' },
          category_id: { type: 'string', description: 'Existing category id to attach' },
          new_category: { type: 'string', description: 'Category name to use-or-create (wins over category_id)' },
          parent_task_id: { type: 'string', description: 'Parent task id/identifier to link under (same project; subtasks are dispatch dependencies)' },
          depends_on: { type: 'array', items: { type: 'string' }, description: 'Predecessor task ids/identifiers (same project; serial chain — omit = parallel dispatch under the project concurrency cap, declare = dispatched only after every predecessor is done/canceled)' },
        },
        required: ['project_id', 'title'],
        additionalProperties: true,
      },
      presentCall: (args) => ({ card: 'generic', kind: 'taskboard', title: `起草任务: ${typeof args.title === 'string' ? args.title : ''}` }),
      execute: (args) => domain.draftTask({
        projectId: args.project_id,
        title: args.title,
        ...(args.description === undefined ? {} : { description: args.description }),
        ...(args.priority === undefined ? {} : { priority: args.priority }),
        ...(args.category_id === undefined ? {} : { categoryId: args.category_id }),
        ...(args.new_category === undefined ? {} : { newCategory: args.new_category }),
        ...(args.parent_task_id === undefined ? {} : { parentTaskId: args.parent_task_id }),
        ...(args.depends_on === undefined ? {} : { dependsOn: args.depends_on }),
      }),
    },
    {
      name: 'taskboard_draft_update',
      description: 'Edit a draft that is still in backlog (CAS: pass the exact current version from taskboard_get). Only backlog drafts are editable by this tool — once a human approves the task into todo, further changes belong to the human board and the worker flow. Pass only the fields to change. depends_on rewrites the whole predecessor list (pass [] to clear all predecessors; add/remove entries to re-orchestrate serial vs parallel before approval). When re-orchestration turns a group parallel, re-apply the capacity warning rule from taskboard_draft (parallel tasks M > project maxConcurrent N ⇒ ⚠ warning at the top of the main task description).',
      parameters: {
        type: 'object',
        properties: {
          task_id: { type: 'string', description: 'Opaque task id' },
          expected_version: { type: 'integer', description: 'Exact current version from taskboard_get' },
          title: { type: 'string', description: 'New title' },
          description: { type: 'string', description: 'Replacement description in Markdown' },
          priority: { type: 'string', enum: PRIORITIES },
          category_id: { type: 'string', description: 'Category id to attach (empty clears)' },
          new_category: { type: 'string', description: 'Category name to use-or-create (wins over category_id)' },
          parent_task_id: { type: 'string', description: 'Parent task id/identifier (empty clears the link)' },
          depends_on: { type: 'array', items: { type: 'string' }, description: 'Full replacement predecessor list (task ids/identifiers); [] clears all predecessors — declare = serial chain, omit key = unchanged' },
        },
        required: ['task_id', 'expected_version'],
        additionalProperties: true,
      },
      presentCall: (args) => taskToolView(args, '更新草稿'),
      execute: (args) => domain.draftUpdate({
        taskId: args.task_id,
        version: args.expected_version,
        ...(args.title === undefined ? {} : { title: args.title }),
        ...(args.description === undefined ? {} : { description: args.description }),
        ...(args.priority === undefined ? {} : { priority: args.priority }),
        ...(args.category_id === undefined ? {} : { categoryId: args.category_id }),
        ...(args.new_category === undefined ? {} : { newCategory: args.new_category }),
        ...(args.parent_task_id === undefined ? {} : { parentTaskId: args.parent_task_id }),
        ...(args.depends_on === undefined ? {} : { dependsOn: args.depends_on }),
      }),
    },
    {
      name: 'taskboard_plan_acceptance',
      description: 'Create or replace the acceptance checklist comment (「📋 验收清单」) on one task — upsert semantics: a task keeps exactly one checklist comment (internal kind: acceptance-checklist); calling again replaces its body in place instead of appending. Planning-assistant sessions only; worker sessions are rejected with TASK_FORBIDDEN. The checklist MUST have three fixed sections: a) 最终产物想象 — what the user will see and how they will use it once the work is done; b) 分步验收流程 — per step: the operation/command to run, the expected result, and the checkpoint to watch; c) 分工 — which steps the planning assistant can verify itself (read-only checks, code reading, build/static checks) and which steps require the human (real device, visual inspection, accounts, production environment). Drafting rule (DSH-49): right after taskboard_draft creates a main task (one that will spawn subtasks and needs final acceptance), immediately call this tool on it with the checklist; update it during execution as the single carrier of acceptance progress; review verdicts are judged against the latest checklist.',
      parameters: {
        type: 'object',
        properties: {
          task_id: { type: 'string', description: 'Opaque task id' },
          expected_version: { type: 'integer', description: 'Exact current version' },
          checklist: { type: 'string', description: 'Checklist body in Markdown with the three fixed sections (最终产物想象 / 分步验收流程 / 分工); rendered under the fixed heading 「📋 验收清单」' },
        },
        required: ['task_id', 'expected_version', 'checklist'],
        additionalProperties: true,
      },
      presentCall: (args) => taskToolView(args, '写验收清单'),
      execute: (args, exec) => agentOps.agentPlanAcceptance(args, exec),
    },
    {
      name: 'taskboard_accept',
      description: 'Acceptance verdict (DSH-48): pass one in_review task → done, judged as the delegated acceptance authority. Planning-assistant sessions only, and only for tasks whose effectiveAcceptanceBy resolves to planner (human-delegated); otherwise TASK_FORBIDDEN — if rejected for missing delegation, tell the human to delegate acceptance on the task detail panel first (放权给规划助手验收). Verify BEFORE accepting: walk the latest 「📋 验收清单」 comment item by item and only accept when every assistant-verifiable step passes. comment is REQUIRED Markdown = the verdict evidence: per-checklist-item conclusions plus cited evidence (commands + outcomes); the comment is posted as a normal comment under your session identity. CAS: pass the exact current version from taskboard_get (stale → TASK_STALE_VERSION). Per-task only — no cascade parameter and no batch acceptance; the parent task wrap-up stays with the human. Rejected calls change nothing.',
      parameters: {
        type: 'object',
        properties: {
          task_id: { type: 'string', description: 'Opaque task id' },
          expected_version: { type: 'integer', description: 'Exact current version from taskboard_get' },
          comment: { type: 'string', description: 'Required verdict evidence in Markdown: per-checklist-item conclusions + cited evidence (commands/outcomes), posted as a normal comment' },
        },
        required: ['task_id', 'expected_version', 'comment'],
        additionalProperties: true,
      },
      presentCall: (args) => taskToolView(args, '验收通过'),
      execute: (args, exec) => agentOps.agentAccept(args, exec),
    },
    {
      name: 'taskboard_return',
      description: 'Acceptance verdict (DSH-48): return one in_review task → todo for rework, judged as the delegated acceptance authority. Planning-assistant sessions only, and only for tasks whose effectiveAcceptanceBy resolves to planner (human-delegated); otherwise TASK_FORBIDDEN — if rejected for missing delegation, tell the human to delegate acceptance on the task detail panel first (放权给规划助手验收). comment is REQUIRED Markdown = the concrete defects: which checklist step failed and expected vs actual, so the worker can rework without guessing; the comment is posted as a normal comment under your session identity. CAS: pass the exact current version from taskboard_get (stale → TASK_STALE_VERSION). After a return the task goes back to todo and the existing auto-dispatch scheduler resumes it (rework continues in the recorded worker session); no cascade parameter — judge tasks one by one, the parent task wrap-up stays with the human. Rejected calls change nothing.',
      parameters: {
        type: 'object',
        properties: {
          task_id: { type: 'string', description: 'Opaque task id' },
          expected_version: { type: 'integer', description: 'Exact current version from taskboard_get' },
          comment: { type: 'string', description: 'Required defect report in Markdown: which checklist step failed, expected vs actual, posted as a normal comment' },
        },
        required: ['task_id', 'expected_version', 'comment'],
        additionalProperties: true,
      },
      presentCall: (args) => taskToolView(args, '验收打回'),
      execute: (args, exec) => agentOps.agentReturn(args, exec),
    },
    {
      name: 'taskboard_claim',
      description: 'Atomically claim one eligible todo task after reading it. Pass the exact current version. Claim admission rechecks status and exclusive ownership against that version, and refuses with TASK_BLOCKED_BY_SUBTASKS while the task still has unfinished subtasks or unresolved dependsOn predecessors — dependencies first (done/canceled releases them).',
      parameters: CAS_PARAMETERS,
      presentCall: (args) => taskToolView(args, '认领任务'),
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
      presentCall: (args) => taskToolView(args, '评论任务'),
      execute: (args, exec) => agentOps.agentComment(args, exec),
    },
    {
      name: 'taskboard_submit_review',
      description: 'Submit the in_progress task you own for human review, only after verified work. Requires verification evidence, a result comment, and the exact current version. Refuses with TASK_BLOCKED_BY_SUBTASKS while unfinished subtask or dependsOn-predecessor dependencies remain — resolve them first. This never accepts the task as done; only a human may accept. Write verification and result_comment in Markdown (the board renders Markdown): summarize what changed, how it was verified (commands + outcomes), files touched, and follow-up risks, using headings and bullet lists.',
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
      presentCall: (args) => taskToolView(args, '提交验收'),
      execute: (args, exec) => agentOps.agentSubmitReview(args, exec),
    },
    {
      name: 'taskboard_block',
      description: 'Block the in_progress task this session owns, with a concrete non-empty reason and the exact current version. A task you have not claimed can only be changed by a human.',
      parameters: CAS_WITH_REASON_PARAMETERS,
      presentCall: (args) => taskToolView(args, '阻塞任务'),
      execute: (args, exec) => agentOps.agentBlock(args, exec),
    },
    {
      name: 'taskboard_release_claim',
      description: 'Release only your own in_progress claim, recording a reason. Read the task first and pass its exact current version.',
      parameters: CAS_WITH_REASON_PARAMETERS,
      presentCall: (args) => taskToolView(args, '释放认领'),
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
