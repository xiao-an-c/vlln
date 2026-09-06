// @vlln/dsh-plugin-taskboard 自动派工调度器。
// 开启后每 10s（AUTO_INTERVAL_MS，见 index.ts 的 interval effect）扫描 todo 任务，自动创建真实
// Agent 会话执行：挂载按需选择的 Agent 模式预设（任务 presetId > 项目 presetId > standard 兜底，
// resolve 校验不可用则回落 standard），cwd = 任务所属工作区路径，模型跟随 Host 当前选择
// （installModelSelection 拦截 system-prompt/assemble 与 agent/request 注入）。
// Worker 结束仍未提交验收时补一轮 nudge；dispose 统一在 index.ts 的 effect 中收口。
// DSH-14 返工：依赖序——有未完成依赖子任务的主任务不派工（先执行子任务），派工指令附带
// 关联上下文（主任务归属 + 子任务依赖清单）。
// DSH-21：打回返工续聊——任务带着上一次 Worker 会话 id（task.sessionId）再次进入 todo 时，
// 优先在原会话上续工（完整上下文不丢、不重读大量文件），只下发「验收反馈 + 增量返工」指令；
// resume 不可用或失败（宿主过旧/会话数据已清理）回落 agents.create 全新会话，行为与首派一致。
// DSH-21 v3 填入对话：目标会话正开着（人类在主界面打开，live Agent 在注册表里）时，直接把
// 返工指令作为一条对话消息投进打开的会话（followup 投递到 inbox 并唤醒驱动器）——不 resume、
// 不等待，人类当场看到 Worker 在同一对话里返工。该会话不归调度器所有：绝不 dispose、不登记结束。
// DSH-21 v2 宽限（竞态兜底）：仅当 get 不到 live Agent、而 resume 又撞上 persistence 的
// "cannot prepare session while it is live"（sessions 注册表 live 但无 Agent）时，进入宽限
// 窗口重试；超窗才回落全新会话并留系统评论说明。
// DSH-28 并行派工：并发度是项目级配置（maxConcurrent，1-8）——autoTick 按「上限 − 活跃数 −
// 派工中未认领数」的容量差额，一轮取多个最旧候选逐个 spawnWorker（默认 1 = 原串行行为）。
// DSH-29 显式前置依赖：dependsOn 声明串行链——有未解除前置（非 done/canceled）的任务不进
// 派工候选（并行 = 不声明依赖，串行 = depends_on 链），派工指令附带前置依赖清单与先做前置的要求。
import { uuid, messageOf } from './validate'
import { findProject, automationConfigOf } from './store'
import { AUTO_CLAIM_PREFIX, WORKER_PRESET } from './types'
import type { Comment, HostFace, Task, TaskStore, WorkerAgentFace } from './types'
import type { PresetRegistry } from './presets'
import type { SessionLinker } from './sessions'
import type { SessionView } from './sessionview'

/** 调度器对外能力：活跃 Worker 统计 / 调度一轮 / 停止时回收全部 Worker 会话 */
export interface TaskScheduler {
  /** 某工作区当前处于 in_progress 且由 auto 会话认领的任务数（看板展示用） */
  autoActiveCount(projectId: string): number
  /** 调度一轮：同步工作区与预设缓存，为开启自动派工的工作区按容量差额（maxConcurrent − 活跃数）并行派工 */
  autoTick(): void
  /** dispose 全部活跃 Worker 会话（插件停止时由 index.ts 的 effect 调用） */
  disposeAll(): void
}

/** Worker 完成一轮但未交验收时的提醒指令 */
function buildNudge(task: Task): string {
  return `你的回合结束了，但任务 ${task.identifier} 仍是 in_progress 且未提交验收。请立即：先 taskboard_get 确认当前版本与你的工作成果，然后 taskboard_submit_review（附 verification 与 result_comment）；若确实无法完成则 taskboard_block 附原因。这是最后一步，不要做其他事。`
}

/** 关联任务状态的中文标记（派工指令的子任务/前置依赖清单共用） */
const TASK_STATUS_TAGS: Record<string, string> = {
  backlog: '待批准', todo: '待认领', in_progress: '进行中', in_review: '待验收',
  blocked: '受阻', done: '已完成', canceled: '已取消',
}

/** 指令「关联上下文」段的入参：主任务归属 + 子任务清单 + dependsOn 前置清单（DSH-29，可选兼容旧调用） */
export interface TaskLinks {
  parent: Task | null
  subtasks: Task[]
  /** 显式前置依赖（DSH-29）：缺省 = 无前置清单段落 */
  dependsOn?: Task[]
}

/** DSH-14/29 返工：指令的「关联上下文」段——主任务归属 + 子任务依赖清单 + 前置依赖清单 */
export function buildLinksSection(links: TaskLinks): string[] {
  const lines: string[] = []
  if (links.parent !== null) {
    lines.push(`- 主任务: ${links.parent.identifier} ${links.parent.title}（本任务是它的子任务；完成本任务并提交验收即可，主任务由人类统筹）`)
  }
  if (links.subtasks.length > 0) {
    const rendered = links.subtasks.map((s) => `${s.identifier}［${TASK_STATUS_TAGS[s.status] ?? s.status}］`).join('、')
    lines.push(`- 子任务（依赖项，共 ${links.subtasks.length} 个）: ${rendered}`)
    lines.push('- 子任务是本任务的依赖项，必须先完成全部子任务再收尾本任务；若发现仍有未完成的依赖子任务，先完成它们，确实无法完成时 taskboard_block 说明。')
  }
  // DSH-29：前置依赖（串行约束，非主/子关系）——清单带状态标记，并明确「先做前置，后做本任务」
  if (links.dependsOn !== undefined && links.dependsOn.length > 0) {
    const rendered = links.dependsOn.map((d) => `${d.identifier}［${TASK_STATUS_TAGS[d.status] ?? d.status}］`).join('、')
    lines.push(`- 前置依赖（串行前置，共 ${links.dependsOn.length} 个）: ${rendered}`)
    lines.push('- 前置依赖是本任务的串行前置（先做前置，后做本任务）；若发现仍有未完成的前置依赖，先完成它们，确实无法完成时 taskboard_block 说明。')
  }
  return lines
}

/** 派工指令共用注意段（首次派工与打回返工续聊共用，硬性要求一致） */
const WORKER_NOTES = [
  '注意：',
  '- 你的回合结束前必须已调用 taskboard_submit_review 或 taskboard_block 之一，这是硬性要求。',
  '- 文件写入等副作用必须真正执行完成后再报告，禁止先报告后执行。',
  '- 只有人类能在看板上验收，任务不会被你置为 done；不要修改任务标题与描述；不要认领其他任务。',
  '- 评论、verification、result_comment 一律用 Markdown 书写（看板按 Markdown 渲染）：',
  '  用小标题/列表/粗体/表格组织内容，命令与输出放进代码块；禁止纯文本大段落糊成一团。',
]

/** 派工指令（Worker 会话的第一条 user 消息）；links 提供时追加关联上下文（主任务/子任务/前置依赖） */
export function buildInstruction(task: Task, cwd: string, links?: TaskLinks): string {
  const body = [
    `你是 AI工作面板 自动化 Worker，独立完成下面这个任务。工作目录是 ${cwd}，请在该目录内完成所有文件操作。`,
    '',
    `任务编号: ${task.identifier}`,
    `task_id（认领与提交必须用这个 opaque id）: ${task.id}`,
    `当前版本: ${task.version}`,
    `标题: ${task.title}`,
    '描述:',
    task.description === '' ? '（无描述）' : task.description,
    '',
    '执行规则：',
    '1. 先调用 taskboard_claim 认领（task_id 用上面的 opaque id，expected_version 用上面的当前版本）。',
    '2. 按「描述」实际完成工作。你可以使用 bash、read、write、edit 等全部工具。',
    '3. 完成并自检后，调用 taskboard_submit_review 提交验收，必须附 verification（验证证据）与 result_comment（给人类的简洁说明）。',
    '4. 无法完成时调用 taskboard_block 附上原因阻塞。',
    '',
    ...WORKER_NOTES,
  ]
  if (links !== undefined) {
    const linkLines = buildLinksSection(links)
    if (linkLines.length > 0) body.push('', '关联上下文：', ...linkLines)
  }
  return body.join('\n')
}

/** 返工反馈评论上限（防打回反馈超长撑爆首条指令） */
const REWORK_FEEDBACK_LIMIT = 10

/**
 * DSH-21 v2/v3：竞态宽限窗口（默认 10 分钟，AUTO_INTERVAL_MS=10s 即 60 个调度周期）。
 * 仅用于「get 不到 live Agent、resume 又撞 sessions-live 检查」的兜底重试；窗口内任务不派工
 * 也不回落新会话（下个周期优先走填入对话），超窗仍不行才回落全新会话。测试经 deps.liveDeferMs 注入小窗口。
 */
export const REWORK_LIVE_DEFER_MS = 10 * 60_000

/** dsh-session-persistence prepare 对 live 会话的报错特征（预检与 prepare 之间竞态的防御性分类） */
const LIVE_SESSION_ERROR_RE = /while it is live/i

/** 宽限超窗回落时在任务上留的系统评论作者 */
const REWORK_FALLBACK_AUTHOR = 'taskboard:auto-rework'

/**
 * DSH-21：收集打回返工的「人类验收反馈」评论（纯函数，便于测试）。
 * 取上一个 Worker 会话最后一次发言（提交验收的 result 评论，author = 会话 id）之后的全部
 * 评论——打回时的人类评论与系统留痕（打回原因）都在其中；找不到该会话的发言（评论被裁剪、
 * 会话 id 缺失）时回落为最近几条人类评论。返回按时间正序、最多 REWORK_FEEDBACK_LIMIT 条。
 */
export function collectReviewFeedback(
  taskComments: Comment[],
  sessionId: string | null,
): Array<{ author: string; body: string; system: boolean; at: string }> {
  let lastOwn = -1
  if (sessionId !== null && sessionId !== '') {
    for (let i = 0; i < taskComments.length; i++) {
      if (taskComments[i].author === sessionId) lastOwn = i
    }
  }
  const window = lastOwn >= 0
    ? taskComments.slice(lastOwn + 1)
    : taskComments.filter((c) => c.author === 'human:web-client')
  return window.filter((c) => c.body.trim() !== '').slice(-REWORK_FEEDBACK_LIMIT)
}

/**
 * DSH-21：打回返工指令（续聊原会话时下发的第一条 user 消息）。
 * 不重发完整任务书——原指令、已读文件、已完成的工作都在会话上下文里；只带任务坐标
 * （认领所需的 task_id 与 CAS 版本）、人类验收反馈与增量返工要求。links 语义与 buildInstruction 一致。
 */
export function buildReworkInstruction(
  task: Task,
  cwd: string,
  feedback: Array<{ author: string; body: string; system?: boolean }>,
  links?: TaskLinks,
): string {
  const body = [
    `你此前在本会话执行过任务 ${task.identifier}「${task.title}」并提交了验收，人类验收后把它打回待认领。请直接在本会话继续返工：你之前读过的文件、已做的修改和结论都还在上下文里，优先增量复用，不要重新读取大量文件或从头再做一遍。`,
    '',
    `任务编号: ${task.identifier}`,
    `task_id（认领与提交必须用这个 opaque id）: ${task.id}`,
    `当前版本: ${task.version}`,
    `工作目录: ${cwd}`,
    '',
    feedback.length > 0
      ? '人类验收反馈（打回相关评论，按时间正序）:'
      : '人类验收反馈: 本次打回没有附带评论；请先 taskboard_get 读取任务详情与全部评论，结合自己上一轮的工作自查问题。',
    ...feedback.map((c) => `- [${c.author}]${c.system === true ? '（系统）' : ''} ${c.body}`),
    '',
    '执行规则：',
    '1. 先 taskboard_get 确认任务当前状态与版本（人类可能改过描述），再调用 taskboard_claim 认领（task_id 用上面的 opaque id，expected_version 用上面的当前版本）。',
    '2. 按验收反馈增量返工，优先复用本会话上下文里已有的信息与已完成的工作，不要重读大量文件。',
    '3. 完成并自检后，调用 taskboard_submit_review 提交验收，必须附 verification（验证证据）与 result_comment（给人类的简洁说明）。',
    '4. 无法完成时调用 taskboard_block 附上原因阻塞。',
    '',
    ...WORKER_NOTES,
  ]
  if (links !== undefined) {
    const linkLines = buildLinksSection(links)
    if (linkLines.length > 0) body.push('', '关联上下文：', ...linkLines)
  }
  return body.join('\n')
}

/** agent 默认模型选择的最小读取面（DSH-45 起导出：chat.ts 的项目级模型选择共用同形态） */
export interface ModelSelection { provider: string; model: string; reasoningEffort?: string }

/**
 * 读取 Host 当前模型选择并归一化（provider/model 必填非空，reasoningEffort 可选）；
 * 无有效选择时返回 undefined。模块级纯函数：调度器与 AI工作面板 对话会话共用。
 */
export function readModelSelection(g: HostFace): ModelSelection | undefined {
  const sel = g.agentDefaultModel?.currentSelection() ?? undefined
  if (sel === undefined || sel === null) return undefined
  const provider = typeof sel.provider === 'string' ? sel.provider.trim() : ''
  const model = typeof sel.model === 'string' ? sel.model.trim() : ''
  if (provider === '' || model === '') return undefined
  const out: ModelSelection = { provider, model }
  if (typeof sel.reasoningEffort === 'string' && sel.reasoningEffort.trim() !== '') out.reasoningEffort = sel.reasoningEffort
  return out
}

interface AgentCtxEvents {
  on(event: string, fn: (...args: never[]) => unknown): void
}

/**
 * 会话内钉住 Host 当前模型选择（装配期记 variables，请求期覆写 provider/model）。
 * 模块级纯函数：调度器与 AI工作面板 对话会话共用。
 */
export function installModelSelection(agentCtx: AgentCtxEvents, ref: { current: ModelSelection | undefined; assembled?: ModelSelection }): void {
  agentCtx.on('system-prompt/assemble', (...args: never[]) => {
    const next = args[2] as () => Promise<{ variables?: Record<string, unknown> } & Record<string, unknown>>
    const selected = ref.current
    return next().then((assembled) => {
      ref.assembled = selected
      if (selected === undefined) return assembled
      const vars = { ...assembled.variables, provider: selected.provider, model: selected.model }
      return { ...assembled, variables: vars }
    })
  })
  agentCtx.on('agent/request', (...args: never[]) => {
    const next = args[1] as () => Promise<Record<string, unknown>>
    return next().then((resolved) => {
      const selected = ref.assembled
      if (selected === undefined) return resolved
      const out = { ...resolved }
      delete out.reasoningEffort
      out.provider = selected.provider
      out.model = selected.model
      if (selected.reasoningEffort !== undefined) out.reasoningEffort = selected.reasoningEffort
      return out
    })
  })
}

/** WorkerAgentHandle：agents.create 返回的最小面 */
interface WorkerHandle {
  dispose(): void
  agent: WorkerAgentFace
}

/**
 * 派工候选（纯函数，便于测试）：todo 且未被认领、且无未完成依赖（子任务 ∪ dependsOn 前置）的
 * 任务中按 createdAt 升序取最早的 limit 个（limit 缺省 1 = 现状「只取最旧一个」的行为）。
 * DSH-14 返工：子任务是依赖项——先派子任务，依赖全部解除（done/canceled）后主任务才进入候选。
 * DSH-29：dependsOn 前置同样按依赖序——前置未解除（非 done/canceled）的后继任务不进候选；
 * 不声明 dependsOn 的任务互为并行候选（在 maxConcurrent 容量内同轮派工）。
 * DSH-21 修复：isDeferred 命中的打回任务（续聊目标会话 live 且仍在宽限窗口内）本轮跳过，
 * 让同工作区其余任务先行。DSH-28：limit = 项目容量差额，一轮可返回多个候选并行派工。
 */
export function pickAutoEligibleTask(
  projectId: string,
  tasks: Task[],
  hasOpenDependencies: (taskId: string) => boolean,
  isDeferred?: (task: Task) => boolean,
  limit = 1,
): Task[] {
  const eligible = tasks.filter((t) =>
    t.projectId === projectId && t.status === 'todo' && t.claimedBy === null && !hasOpenDependencies(t.id)
    && (isDeferred === undefined || !isDeferred(t)))
  // createdAt 升序（ISO 字符串字典序即时间序）：先到先派；slice(0, limit) 兜底非法 limit
  eligible.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  return eligible.slice(0, Math.max(1, limit))
}

/**
 * 创建自动派工调度器。每个 autoTick 周期扫描开启自动派工的工作区，按项目并发配置
 * （maxConcurrent，DSH-28）为最旧的未认领 todo 任务 spawn 真实 Worker 会话（DSH-21：
 * 任务记录过 Worker 会话 id 的返工派工优先 agents.resume 续聊原会话；目标会话 live
 * （人类在主界面打开）时进入宽限窗口，不派工也不回落，超窗才回落全新会话；resume 其他
 * 失败同样回落）；同一时刻派工中的任务用 autoPending 去重，活跃 Worker 数受项目
 * maxConcurrent 限制。Worker 结束后统一 dispose 并向 sessionView 登记结束。
 */
export function createScheduler(deps: {
  g: HostFace
  log: (m: string) => void
  logErr: (m: string) => void
  store: TaskStore
  syncWorkspaces(): void
  projectPath(projectId: string): string
  presets: PresetRegistry
  linker: SessionLinker
  sessionView: SessionView
  persist(): void
  /** DSH-14/29：任务是否存在未完成依赖（未完成子任务 ∪ 未完成 dependsOn 前置——依赖序过滤） */
  hasOpenDependencies(taskId: string): boolean
  /** DSH-14/29：任务的关联上下文（主任务 + 子任务清单 + dependsOn 前置清单），写进派工指令 */
  relatedOf(task: Task): { parent: Task | null; subtasks: Task[]; dependsOn: Task[] }
  /** DSH-21 修复：宽限超窗回落全新会话时在任务上留系统评论（可选；缺失只记日志） */
  addComment?(task: Task, author: string, body: string, isSystem: boolean): unknown
  /** DSH-21 修复：live 宽限窗口毫秒数（测试注入；默认 REWORK_LIVE_DEFER_MS） */
  liveDeferMs?: number
}): TaskScheduler {
  const { g, log, logErr, store, syncWorkspaces, projectPath, presets, linker, sessionView, persist, hasOpenDependencies, relatedOf } = deps
  const liveDeferMs = deps.liveDeferMs ?? REWORK_LIVE_DEFER_MS
  const addComment = deps.addComment
  const autoHandles = new Map<string, WorkerHandle>()
  const autoPending = new Set<string>()
  /** DSH-21 修复：打回任务 id → 首次 live 宽限时刻（宽限期内跳过派工，超窗回落 create） */
  const reworkLiveDefers = new Map<string, number>()
  const agentsService = g.agents
  const presetsService = g.agentPresets

  /** 读取 Host 当前模型选择（归一化逻辑见模块级 readModelSelection） */
  function currentModelSelection(): ModelSelection | undefined {
    return readModelSelection(g)
  }

  function autoActiveCount(projectId: string): number {
    return store.tasks.filter((t) =>
      t.projectId === projectId && t.status === 'in_progress'
      && t.claimedBy !== null && t.claimedBy.startsWith(AUTO_CLAIM_PREFIX),
    ).length
  }

  /** 挑选本项目最旧的未认领 todo 任务（先到先派，依赖序过滤见 pickAutoEligibleTask）；最多 limit 个 */
  function autoEligibleTasks(projectId: string, limit: number): Task[] {
    return pickAutoEligibleTask(projectId, store.tasks, hasOpenDependencies, reworkWaitsForLive, limit)
  }

  /** DSH-21 v3：任务是否处于「竞态宽限」跳过态（供派工候选过滤）。
   *  仅当宽限登记在窗内、且「填入对话」路径不可用（无 live Agent）、会话仍 sessions-live 时才跳过；
   *  live Agent 一旦出现（可投递）立即放行——填入对话总能立刻完成，绝不因宽限卡住派工。 */
  function reworkWaitsForLive(task: Task): boolean {
    const first = reworkLiveDefers.get(task.id)
    if (first === undefined || Date.now() - first >= liveDeferMs) return false
    const reworkId = reworkSessionIdOf(task)
    if (reworkId === '') return false
    if (agentsService === undefined || agentsService.get?.(reworkId) !== undefined) return false
    return sessionView.isLive(reworkId)
  }

  /**
   * DSH-21 v2/v3：resume 撞上 live 检查（get 不到 live Agent 的竞态/无主 live 会话）时的宽限
   * 处理。返回 true = 本轮不派工（任务留在 todo，下个调度周期优先走「填入对话」或重试续聊）；
   * false = 宽限已用尽，调用方回落全新会话（先在任务上留系统评论说明，看板上可见原因）。
   */
  function deferReworkOnLive(task: Task, reworkId: string): boolean {
    const now = Date.now()
    const first = reworkLiveDefers.get(task.id)
    if (first === undefined) {
      reworkLiveDefers.set(task.id, now)
      log(`taskboard: rework target session ${reworkId} of ${task.identifier} is live (opened in UI?); deferring rework dispatch up to ${Math.round(liveDeferMs / 1000)}s`)
      return true
    }
    if (now - first < liveDeferMs) return true
    reworkLiveDefers.delete(task.id)
    logErr(`taskboard: rework target ${reworkId} of ${task.identifier} still live after ${Math.round(liveDeferMs / 1000)}s grace; falling back to fresh session`)
    if (addComment !== undefined) {
      try {
        addComment(task, REWORK_FALLBACK_AUTHOR, `返工续聊目标会话 \`${reworkId}\` 持续处于打开状态（宽限 ${Math.round(liveDeferMs / 1000)}s 后仍 live），为不阻塞任务已改用全新会话执行返工。原会话及其上下文未受影响，仍可在侧栏查看。`, true)
      } catch { /* 评论永不致命 */ }
    }
    return false
  }

  /** 执行模式优先级：任务 presetId > 项目 presetId > standard（resolve 校验失败再兜底） */
  function wantedPreset(task: Task): string {
    if (task.presetId !== undefined && task.presetId !== null && task.presetId !== '') return task.presetId
    try {
      const presetId = findProject(store, task.projectId).presetId
      if (typeof presetId === 'string' && presetId !== '') return presetId
    } catch {
      // 项目缺失时保持默认
    }
    return WORKER_PRESET
  }

  /** 确认任务仍处于本 auto 会话认领下的 in_progress（nudge 前防已被人类接管/改状态） */
  function findOwnedTask(taskId: string, sessionId: string): Task | null {
    return store.tasks.find((t) => t.id === taskId && t.status === 'in_progress' && t.claimedBy === sessionId) ?? null
  }

  /** 跑一轮 Worker 回合（instruction 由调用方按 首派/返工 选择）；回合结束仍未交验收则补一轮 nudge */
  async function runWorkerTurns(handle: WorkerHandle, task: Task, sessionId: string, instruction: string): Promise<void> {
    handle.agent.followup({
      id: uuid(), role: 'user',
      content: [{ type: 'text', text: instruction }],
      source: { kind: 'taskboard', taskId: task.id },
    })
    await handle.agent.whenIdle()
    if (findOwnedTask(task.id, sessionId) === null) return
    log(`taskboard: worker ended without review; nudging ${task.identifier}`)
    handle.agent.followup({
      id: uuid(), role: 'user',
      content: [{ type: 'text', text: buildNudge(task) }],
      source: { kind: 'taskboard', taskId: task.id },
    })
    await handle.agent.whenIdle()
  }

  /** create/resume 共用的 setup 窗口：挂载执行模式预设 + 钉住 Host 当前模型选择 */
  function makeWorkerSetup(presetId: string, selection: ModelSelection): (agentCtx: AgentCtxEvents) => Promise<void> {
    return async (agentCtx: AgentCtxEvents) => {
      if (presetsService !== undefined) await presetsService.mount(agentCtx, presetId)
      installModelSelection(agentCtx, { current: selection })
    }
  }

  /** DSH-21：任务记录过的 auto Worker 会话 id（打回返工续聊的 resume 目标）；首派返回 '' */
  function reworkSessionIdOf(task: Task): string {
    return typeof task.sessionId === 'string' && task.sessionId.startsWith(AUTO_CLAIM_PREFIX) ? task.sessionId : ''
  }

  /** DSH-21：收集打回验收反馈（上一会话最后一次发言之后的评论；纯函数见 collectReviewFeedback） */
  function reviewFeedbackOf(task: Task, sessionId: string): Array<{ author: string; body: string; system: boolean; at: string }> {
    return collectReviewFeedback(
      store.comments.filter((c) => c.taskId === task.id),
      sessionId,
    )
  }

  /** 派工全流程：解析预设与模型 → 续聊（返工）或新建（首派）Worker 会话 → 跑回合 → 无论成败 dispose 并登记结束 */
  async function spawnWorker(task: Task): Promise<void> {
    const selection = currentModelSelection()
    if (selection === undefined || agentsService === undefined) {
      logErr(`taskboard: no host model selection or agents service available; skip worker for ${task.identifier}`)
      return
    }
    const cwd = projectPath(task.projectId)
    const presetId = await presets.resolveWorkerPreset(wantedPreset(task))
    const setup = makeWorkerSetup(presetId, selection)
    // DSH-21：任务带着上一次 Worker 会话 id = 打回/重开后的返工派工——优先续聊原会话
    //（上下文不丢），失败回落全新会话
    const reworkId = reworkSessionIdOf(task)
    let handle: WorkerHandle | undefined
    let resumedId = ''
    let ownsHandle = true
    if (reworkId !== '' && typeof agentsService.resume === 'function') {
      // DSH-21 v3 填入对话：目标会话正开着（人类在主界面打开了它，或上一回合尚未结束）时，
      // 不 resume（会撞 persistence 的 live 检查）、也不干等宽限——直接把返工指令作为一条
      // 对话消息投进这个打开的会话：上下文原样都在，人类能当场看到 Worker 在同一对话里返工。
      // 该会话不属于本调度器：绝不 dispose、不登记结束。
      const liveAgent = agentsService.get?.(reworkId)
      if (liveAgent !== undefined && typeof liveAgent.followup === 'function') {
        handle = { dispose() { /* 借用的 live 会话：所有权在宿主/GUI */ }, agent: liveAgent }
        resumedId = reworkId
        ownsHandle = false
        reworkLiveDefers.delete(task.id)
        log(`taskboard: rework delivered into live session ${reworkId} for ${task.identifier} (fill-in-conversation)`)
      } else {
        try {
          handle = await agentsService.resume({
            resumeSessionId: reworkId,
            agentOptions: { provider: selection.provider, model: selection.model },
            setup,
          })
          resumedId = reworkId
          reworkLiveDefers.delete(task.id)
          log(`taskboard: worker session resumed ${reworkId} for ${task.identifier} (rework, context kept)`)
        } catch (e) {
          const message = messageOf(e)
          if (LIVE_SESSION_ERROR_RE.test(message)) {
            // 竞态：get 与 prepare 之间刚好被打开——下个调度周期会走上面的「填入对话」路径，
            // 这里只做短宽限（到上限才回落 create），绝不放弃续聊
            if (deferReworkOnLive(task, reworkId)) return
          } else {
            reworkLiveDefers.delete(task.id)
            logErr(`taskboard: resume ${reworkId} failed for ${task.identifier}: ${message}; falling back to fresh session`)
          }
        }
      }
    }
    if (handle === undefined) {
      const sessionId = AUTO_CLAIM_PREFIX + uuid()
      // DSH-10：派工即记下 Worker 会话 id（不 bump 版本，避免破坏 Worker 按 buildInstruction
      // 里版本号做的 CAS 认领；Worker 自己 claim 时也会经 agentClaim 记录同一 id）
      task.sessionId = sessionId
      persist()
      try {
        handle = await agentsService.create({
          sessionId,
          meta: { cwd, agentPreset: presetId },
          agentOptions: { provider: selection.provider, model: selection.model },
          setup,
        })
      } catch (e) {
        logErr(`taskboard: worker spawn failed ${messageOf(e)}`)
        return
      }
      // DSH-10：会话按任务内容命名（user 源钉住标题）。续聊会话标题在持久化里已存在，不重命名。
      linker.nameWorkerSession(handle, task)
    }
    const sessionId = resumedId !== '' ? resumedId : String(task.sessionId)
    autoHandles.set(task.id, handle)
    // DSH-10：挂进 cwd 对应的工作区分组（幂等）——首派挂新会话；续聊自愈（重启/工作区改名后补挂）。
    // 两者都只记日志不抛错，绝不影响派工主流程
    linker.attachWorkerSession(sessionId, cwd)
    log(`taskboard: worker session ${resumedId !== '' ? (ownsHandle ? 'resumed' : 'live (fill-in-conversation)') : 'created'} ${sessionId} for ${task.identifier} cwd=${cwd} preset=${presetId} on ${selection.provider}/${selection.model}`)
    try {
      // DSH-21：首派发完整任务书；续聊只发「验收反馈 + 增量返工」指令
      const instruction = resumedId !== ''
        ? buildReworkInstruction(task, cwd, reviewFeedbackOf(task, resumedId), relatedOf(task))
        : buildInstruction(task, cwd, relatedOf(task))
      await runWorkerTurns(handle, task, sessionId, instruction)
    } catch (e) {
      logErr(`taskboard: worker turn failed ${messageOf(e)}`)
    } finally {
      autoHandles.delete(task.id)
      if (ownsHandle) {
        // DSH-21 修复：await dispose——dispose 内部要先等回合收尾再 detach 会话（摘出 live
        // 注册表），不 await 的话任务立刻被再次派工/续聊会撞上 prepare 的 live 检查
        try { await handle.dispose() } catch (e) { logErr(`taskboard: worker dispose failed ${String(e)}`) }
        // DSH-15：dispose 会把会话从活动清单移除（浏览器随即删除侧栏条目）。登记结束后，
        // 看板轮询到 recentlyEnded() 即刷新浏览器会话基线，已结束会话立刻以冷会话身份
        // 回到侧栏工作区分组，而不是等页面重载。
        sessionView.noteEnded(sessionId)
      }
      // 「填入对话」借用的 live 会话不 dispose 也不登记结束：它仍归宿主/GUI 所有，保持打开
    }
  }

  /**
   * 单轮调度：只对开启自动派工且项目仍存在的生效。DSH-28：并发度是项目级配置
   * （maxConcurrent，1-8），容量 = 上限 − 活跃数 − 派工中未认领数；差额 > 0 时按差额
   * 一轮取多个候选逐个 spawnWorker（同一轮内并行开出多个独立 Worker 会话）。
   * autoPending 去重防止同一任务重复派工（Worker 认领是异步的，spawn 后、claim 前
   * 任务仍是 todo 未认领，必须从容量里扣除，否则下轮会超发）；宽限跳过过滤保持不变。
   */
  function autoTick(): void {
    syncWorkspaces()
    presets.refresh()
    // DSH-21 修复：清理失效的 live 宽限登记（任务已不在/不再是 todo）
    for (const id of reworkLiveDefers.keys()) {
      const t = store.tasks.find((x) => x.id === id)
      if (t === undefined || t.status !== 'todo') reworkLiveDefers.delete(id)
    }
    for (const projectId of Object.keys(store.automation)) {
      const config = automationConfigOf(store, projectId)
      if (!config.enabled) continue
      const known = store.projects.some((p) => p.id === projectId)
      if (!known) continue
      const pendingCount = store.tasks.filter((t) => autoPending.has(t.id) && t.projectId === projectId).length
      const capacity = config.maxConcurrent - autoActiveCount(projectId) - pendingCount
      if (capacity <= 0) continue
      const candidates = autoEligibleTasks(projectId, capacity).filter((t) => !autoPending.has(t.id))
      for (const task of candidates) {
        autoPending.add(task.id)
        log(`taskboard: automation spawning worker for ${task.identifier} in ${projectPath(projectId)}`)
        spawnWorker(task).then(
          () => { autoPending.delete(task.id) },
          () => { autoPending.delete(task.id) },
        )
      }
    }
  }

  /** 停止时回收全部活跃 Worker 会话（单个 dispose 失败只记日志，不阻断其余） */
  function disposeAll(): void {
    for (const handle of autoHandles.values()) {
      try { handle.dispose() } catch (e) { logErr(`taskboard: worker dispose failed ${String(e)}`) }
    }
    autoHandles.clear()
    reworkLiveDefers.clear()
  }

  return { autoActiveCount, autoTick, disposeAll }
}

// ---- host（重）启动恢复：释放僵尸认领 ----
// Worker 会话随进程消亡，但任务侧 claimedBy 仍指向上一进程的 auto 会话，任务会永久卡死在
// in_progress（调度器只认领 todo 且未认领的任务，无人回收）。加载完成后调用本函数：把仍在
// in_progress 且 claimedBy 为 auto 前缀的任务释放回待认领并留系统评论；若该工作区自动派工
// 仍开启，下一个调度周期会重新接手。in_review 等已交验收的状态不受影响（claimedBy 已清空）。
export function releaseStaleAutoClaims(
  store: TaskStore,
  touch: (t: Task) => void,
  addComment: (t: Task, author: string, body: string, isSystem: boolean) => unknown,
  log: (m: string) => void,
): number {
  const stale = store.tasks.filter((t) =>
    t.status === 'in_progress'
    && typeof t.claimedBy === 'string' && t.claimedBy.startsWith(AUTO_CLAIM_PREFIX))
  for (const t of stale) {
    t.status = 'todo'
    t.claimedBy = null
    touch(t)
    addComment(t, 'taskboard:auto-recovery', '检测到主机（重）启动时 Worker 会话已不存在，自动释放回待认领；若该工作区自动派工开启，将被重新接手。', true)
    log(`taskboard: released stale auto claim on ${t.identifier} (worker session gone)`)
  }
  return stale.length
}
