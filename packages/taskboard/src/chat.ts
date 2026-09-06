// @vlln/dsh-plugin-taskboard AI工作面板 规划助手（聊天面板）host half。
// 每个工作区（项目）维护一个「规划会话列表」（DSH-20 验收反馈）：可以新建 AI 助手会话、
// 切换/查看历史会话。元会话（ChatMeta）归插件所有并落盘；每个元会话背后挂一个真实的
// Agent 会话（cwd = 项目路径，读项目文件靠它自带的 read/glob/grep 研究工具），同一项目
// 同时至多一个活 Agent——新建/切换到别的会话时归档旧的（dispose Agent、保留 feed 可回看），
// 往归档会话发消息会自动复活（新 Agent 实例、同一 feed 续写）。挂载项目默认执行模式预设作为
// 「研究工具载体」，钉住 Host 当前模型选择——与自动派工 Worker（auto.ts）同一条 agents.create
// 链路，但生命周期归插件、不随单任务消亡。
//
// 规划助手组合（DSH-20 人类反馈：对话定位是辅助规划任务，不是干活；此前直接挂 Worker 预设
// 导致系统提示是编码 Agent、还触发一堆执行弹窗）：setup 窗口内由 planner.composePlanner
// 注册 complete 规划师人设（压制预设编码提示）并逐名屏蔽执行类工具（bash/write/edit/派工/
// 弹窗提问…），再把 AI工作面板 看板定位信息经 aido:board 运行时上下文实时注入（每个模型步重算，
// 轻量指针——绑定项目/project_id/分类/统计，明细由 taskboard_list/get 接口按需查询）——
// 助手只研究（read/glob/grep/web）+ 起草任务（taskboard_draft/_update，落 backlog 等人类审批），
// 执行交给派工 Worker。
//
// 流式回读：订阅 session/event，把本插件创建的对话会话事件折叠成紧凑 JSON feed
// （user 气泡 / assistant 增量与成稿 / 工具调用行 / 回合忙闲），client 经 RPC 以 since 增量拉取。
// feed 按元会话分键（一个项目多个会话互不混淆），DSH 会话 id → 元会话 id 经由路由表映射
// （DSH-52 起复活续聊保持同一 DSH 会话 id，路由表不再一号一换；仅回落 create 时才登记新
// id）。事件契约（DSH-20 修正）：监听器收到
// (session, event)，载荷在 event.data 里——与 dsh-session 的 append 发射路径及真实持久化日志核对过。
//
// 工具展示（DSH-20）：走官方 presenter 链——ctx.tools.get(name).presentCall(args)，
// 与 apiproxy 的 viewFor 完全同源；官方视图（card/title）可用就展示官方标题，
// 不可用回落工具名；tool/result 经 callId 配对后回填完成/出错状态。
//
// 持久化（DSH-20）：会话列表 + 各会话 feed 落盘 .dsh/taskboard-chat.json（dirty 才写 +
// dispose 冲洗；v4 格式，会话条目带 dshSessionId 复活续聊目标（DSH-52），v3 存量无此字段
// 视为「待创建」不迁移报错；旧「按项目单会话」格式自动迁移为「历史会话」）；host 重启后恢复。
// 全部依赖可选：agents / agentDefaultModel / agentPresets / g.on / fs / llm 缺失时对应能力降级并
// 记日志，绝不影响看板主流程。
//
// 规划助手模型配置（DSH-45）：项目级「模型 + Max 推理等级」选择（官方选择器同形态
// {provider, model, reasoningEffort?}），落盘 modelSelections 字段，与 Worker 派工模型完全隔离
// ——auto.ts 的调度器每次派工仍读 Host 当前选择，本配置只进本文件的会话创建与活 Agent ref
// （每项目一份稳定 ref 对象，chat.setmodel 原地更新 ref.current，下一次模型步即用新选择；
// 官方 agentDefaultModel.saveSelection 进程级一份，绝不调用）。缺省（未配置）= 跟随 Host 当前
// 模型选择，升级前行为完全不变；模型目录经 ctx.get('llm') 按官方 buildModelCatalog 配方组装。
//
// 会话上下文存活（DSH-52）：元会话持久化最近一次 DSH 会话 id（落盘 v4 sessions 条目
// dshSessionId 字段；v3 存量无此字段 = 待创建，首句发言走 create 并补记），host 重启/
// 归档复活优先 agents.resume 续聊原会话（完整历史回载，与 auto.ts 打回返工同一条链路，
// setup 与 create 完全同款——共用同一构造函数：挂执行模式预设 + installModelSelection +
// composePlanner，避免两份漂移）——「host 半边待 web 重启生效」disposeAll 后下一句话不再
// 失忆开局。resume 抛错/会话已被持久化层清理/旧 host 无 resume 时回落 create 全新会话：
// 抛错回落补「无法恢复」notice 说明并把新 id 写回元会话；旧 host 静默回落（升级前行为）。
//
// 自动验收回合（DSH-51）：放权任务（effectiveAcceptanceBy='planner'，含默认放权的子任务）的
// Worker 交验进入 in_review 时，agent.ts 经 index.ts 注入的回调调用 notifySubmittedForReview，
// 给该项目**已活**的规划助手投一条结构化验收回合（任务摘要 + 验收清单 + Worker 证据全文 +
// accept/return 裁决指令）。降级红线：项目无活规划会话（绝不懒创建）/followup 抛错一律降级
// ——任务留在 in_review、记日志、补系统评论提示人类验收，绝不影响 submit_review 主流程；去重
// 按 taskId+version（每次进入 in_review 只投一轮，打回再交验版本变化自然再触发）。
import { uuid, messageOf } from './validate'
import { findProject } from './store'
import {
  ACCEPTANCE_CHECKLIST_KIND, ACCEPTANCE_CHECKLIST_TITLE,
  CHAT_FEED_MAX, CHAT_SESSION_PREFIX, CHAT_STORE_PATH, CHAT_RECENT_CALLS_CAP, CHAT_SESSIONS_MAX_PER_PROJECT,
  CHAT_MODEL_FIELD_MAX,
} from './types'
import type { Comment, FsFace, HostFace, LlmFace, Task, TaskStore, ToolDefFace } from './types'
import type { PresetRegistry } from './presets'
import type { SessionLinker } from './sessions'
import { readModelSelection, installModelSelection } from './auto'
import type { ModelSelection } from './auto'
import { composePlanner, renderBoardContext } from './planner'
import type { PlannerAgentCtx } from './planner'

/** 对话 feed 条目（纯 JSON，直接进 RPC 响应；tool/toolend 携带官方展示数据） */
export type ChatFeedItem =
  | { seq: number; kind: 'user'; text: string }
  | { seq: number; kind: 'delta'; text: string }
  | { seq: number; kind: 'assistant'; text: string }
  | { seq: number; kind: 'tool'; name: string; callId?: string; title?: string; card?: string }
  | { seq: number; kind: 'toolend'; callId?: string; name?: string; error?: boolean; title?: string }
  | { seq: number; kind: 'notice'; text: string }
  | { seq: number; kind: 'turn'; phase: 'start' | 'end' }

/** 去掉 seq 的可推送形态（Omit 需要手动分发到联合的每个成员） */
type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never
type ChatFeedInput = DistributiveOmit<ChatFeedItem, 'seq'>

interface ChatFeed {
  seq: number
  items: ChatFeedItem[]
  busy: boolean
}

/** 元会话：面板「会话列表」里的一行；feed 与标题归插件所有，落盘可恢复 */
interface ChatMeta {
  id: string
  projectId: string
  title: string
  createdAt: string
  lastActiveAt: string
  /** DSH-52：背后最近一次的 DSH 会话 id（复活时 agents.resume 的续聊目标）；缺省 = 待创建（v3 存量/全新会话） */
  dshSessionId?: string
}

/** 元会话背后的活 Agent（一个项目同时至多一个；归档 = dispose 并移除） */
interface ChatLive {
  metaId: string
  dshSessionId: string
  handle: { dispose(): void; agent: { followup(message: Record<string, unknown>): void; cancel?(cause: unknown): void } }
  creating: Promise<void> | null
}

/** 落盘形态 v4：会话列表 + 各会话 feed + 项目级模型选择（DSH-45）；兼容读旧版（v3 无
 *  modelSelections = 全部「跟随主机」；v4 会话条目的 dshSessionId（DSH-52）在 v3 存量中
 *  缺失 = 「待创建」；更旧「按项目单会话」格式迁移为「历史会话」） */
interface ChatPersistBlob {
  version?: 4
  sessions?: Record<string, {
    projectId: string; title: string; createdAt: string; lastActiveAt: string; seq: number; items: ChatFeedItem[]
    /** DSH-52：复活续聊目标（agents.resume 的 resumeSessionId）；v3 存量无此字段 = 待创建 */
    dshSessionId?: string
  }>
  /** 旧版遗留（按项目单会话）：hydrate 时迁移为「历史会话」 */
  projects?: Record<string, { seq: number; items: ChatFeedItem[] }>
  /** DSH-45：项目级规划助手模型选择（projectId → 选择）；缺项目 = 跟随 Host 当前选择 */
  modelSelections?: Record<string, unknown>
}

export interface ChatAdvisor {
  status(args: Record<string, unknown>): Record<string, unknown>
  /** 新建一个会话并设为当前查看（归档旧活 Agent，feed 保留可回看）。引号键：避免被解析为 construct 签名 */
  'new'(args: Record<string, unknown>): Promise<Record<string, unknown>>
  send(args: Record<string, unknown>): Promise<Record<string, unknown>>
  poll(args: Record<string, unknown>): Record<string, unknown>
  cancel(args: Record<string, unknown>): Record<string, unknown>
  /** DSH-45：模型目录（llm 服务按官方 buildModelCatalog 配方）+ 当前生效选择；llm 缺失/失败降级返回 */
  models(args: Record<string, unknown>): Promise<Record<string, unknown>>
  /** DSH-45：设置/清除项目级模型选择（provider/model 缺省 = 清除恢复「跟随主机」），原地更新活 Agent ref */
  setmodel(args: Record<string, unknown>): Promise<Record<string, unknown>>
  /** 周期落盘扫描（index.ts 的 interval effect 调用）：dirty 才写 */
  saveTick(): void
  /** 插件停止/更新时回收全部对话会话（index.ts 的 effect 调用）；回收前冲洗落盘 */
  disposeAll(): void
  /**
   * DSH-51：自动验收回合投递（agent.ts 的 submit_review 触发，index.ts 装配时注回 agentOps）。
   * 给该项目的活规划助手投一条结构化验收回合；项目无活规划会话/followup 抛错一律降级
   * （任务留在 in_review + 记日志 + 系统评论提示人类），绝不懒创建会话、绝不外抛。
   */
  notifySubmittedForReview(task: Task): void
}

/** 提取 content 里的纯文本块并拼接（feed 只留文本，工具参数/结果不进 feed） */
function textOf(content: unknown): string {
  if (!Array.isArray(content)) return ''
  return content
    .filter((b): b is { type: 'text'; text: string } => !!b && typeof b === 'object' && (b as { type?: string }).type === 'text')
    .map((b) => (typeof b.text === 'string' ? b.text : ''))
    .join('')
}

/** 从 session/event 里安全取出载荷（契约：载荷在 event.data；缺失退化为空对象） */
function payloadOf(event: unknown): Record<string, unknown> {
  if (event === null || typeof event !== 'object') return {}
  const data = (event as { data?: unknown }).data
  return data !== null && typeof data === 'object' ? data as Record<string, unknown> : {}
}

/** 归一化 feed items（hydrate 时过滤坏行） */
function normItems(raw: unknown): ChatFeedItem[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((i): i is ChatFeedItem => i !== null && typeof i === 'object'
    && Number.isFinite((i as { seq?: unknown }).seq) && typeof (i as { kind?: unknown }).kind === 'string')
}

// ---- DSH-51：自动验收回合（消息构造 + 投递降级） ----

/** 验收回合消息里的描述摘要行数上限（完整描述可 taskboard_get 查看，防超长描述撑爆回合消息） */
const REVIEW_DESC_LINES = 12

/** 投递失败降级时系统评论的作者（与 taskboard:auto-rework / auto-recovery 同款风格） */
const AUTO_REVIEW_AUTHOR = 'taskboard:auto-review'

/**
 * DSH-51：构造投给规划助手的结构化验收回合消息（模块级纯函数，便于测试）。
 * 必含：任务编号/标题/描述摘要、该任务最新验收清单（kind='acceptance-checklist'，没有则注明
 * 「无清单，请先按任务描述自行拟定核对点」）、Worker 的 verification 与 result_comment 全文、
 * accept/return 裁决指令与「守卫被拒不重试」要求。清单/说明从 store 评论取：清单按 kind 取
 * 末位（与 agentPlanAcceptance 的 upsert 取法同口径），result_comment 优先按 Worker 会话 id
 * （task.sessionId）署名匹配、匿名交验回落最后一条非系统评论，清单类评论一律不算提交说明。
 */
export function buildReviewTurnMessage(store: TaskStore, task: Task): string {
  // 描述摘要：前 REVIEW_DESC_LINES 行，超出截断并注明完整内容获取方式
  const descLines = task.description === '' ? [] : task.description.split('\n')
  const desc = descLines.length === 0
    ? '（无描述）'
    : descLines.slice(0, REVIEW_DESC_LINES).join('\n')
      + (descLines.length > REVIEW_DESC_LINES ? '\n…（描述过长已截断，完整内容请 taskboard_get 查看）' : '')
  // 最新验收清单：遍历取末位（防御存量脏数据出现多条）
  let checklist: Comment | undefined
  for (const c of store.comments) {
    if (c.taskId === task.id && c.kind === ACCEPTANCE_CHECKLIST_KIND) checklist = c
  }
  // 去掉正文首行的固定展示标题（本消息自带「## 验收清单」节标题，避免同级标题叠用）
  const checklistPrefix = `## ${ACCEPTANCE_CHECKLIST_TITLE}\n\n`
  const checklistText = checklist === undefined
    ? '（无清单，请先按任务描述自行拟定核对点）'
    : (checklist.body.startsWith(checklistPrefix) ? checklist.body.slice(checklistPrefix.length) : checklist.body).trim()
  // Worker 的 result_comment：优先取本任务 Worker 会话（task.sessionId，claim 时记录、交验后保留）
  // 署名的最后一条非系统评论（submit_review 以会话 id 落提交说明）；无 sessionId 的匿名交验回落
  // 最后一条非系统评论。清单类评论（kind 标记）永远不算提交说明，两条路径都排除。
  let result: Comment | undefined
  const sid = typeof task.sessionId === 'string' && task.sessionId !== '' ? task.sessionId : null
  for (const c of store.comments) {
    if (c.taskId !== task.id || c.system === true || c.kind === ACCEPTANCE_CHECKLIST_KIND) continue
    if (sid !== null && c.author !== sid) continue
    result = c
  }
  return [
    `【AI工作面板 自动验收回合】任务 ${task.identifier}「${task.title}」的 Worker 已提交验收（in_review）。该任务的有效验收人是规划助手（放权生效），请你完成验收裁决。`,
    '',
    '## 任务信息',
    `- 编号: ${task.identifier}`,
    `- task_id（opaque id）: ${task.id}`,
    `- 标题: ${task.title}`,
    `- 当前版本: ${task.version}（裁决前先 taskboard_get 实读，以实读版本为准）`,
    '- 描述摘要:',
    desc,
    '',
    '## 验收清单',
    checklistText,
    '',
    '## Worker 验证证据（verification 全文）',
    task.reviewResult === '' ? '（未附验证证据）' : task.reviewResult,
    '',
    '## Worker 提交说明（result_comment 全文）',
    result === undefined ? '（未找到提交说明）' : `- [${result.author}] ${result.body}`,
    '',
    '## 裁决要求',
    '1. 对照验收清单逐步核对；可动用 read/glob/grep 等只读工具与读代码复核，也可用 taskboard_get / taskboard_list 查看任务详情与全部评论。',
    '2. 核对通过 → 调用 taskboard_accept（comment 附对照清单的逐项证据结论）；发现问题 → 调用 taskboard_return（comment 附具体缺陷：哪一步清单没过、期望 vs 实际）。',
    '3. 若工具守卫拒绝（如人类已收回放权、CAS 版本过期），不要重试轰炸：向人类说明情况，由人类决定后续处理。',
  ].join('\n')
}

/**
 * DSH-45：把任意落盘/RPC 入参形态归一化为合法模型选择（provider/model 必须为非空串，
 * trim 后采纳；reasoningEffort 仅在非空串时保留——空串/非串视为无档位）；不合法返回 undefined。
 * 模块级纯函数：hydrate 归一化坏数据不崩溃、setmodel 入参校验共用。
 */
export function normalizeChatModelSelection(raw: unknown): ModelSelection | undefined {
  if (raw === null || typeof raw !== 'object') return undefined
  const provider = typeof (raw as { provider?: unknown }).provider === 'string' ? (raw as { provider: string }).provider.trim() : ''
  const model = typeof (raw as { model?: unknown }).model === 'string' ? (raw as { model: string }).model.trim() : ''
  if (provider === '' || model === '') return undefined
  const out: ModelSelection = { provider, model }
  const effort = (raw as { reasoningEffort?: unknown }).reasoningEffort
  if (typeof effort === 'string' && effort.trim() !== '') out.reasoningEffort = effort.trim()
  return out
}

/** DSH-45：模型目录条目（官方 buildModelCatalog 同形；catalog membership 是 advisory） */
interface ChatModelEntry {
  id: string
  name: string
  reasoning?: { efforts: Array<{ id: string; name: string; description?: string }>; defaultEffort?: string }
}
/** DSH-45：chat.models 响应里的 provider 分组 / 单 provider 失败条目 */
interface ChatModelGroup { id: string; name: string; models: ChatModelEntry[] }
interface ChatModelFailure { id: string; name: string; message: string }

/** DSH-45：模型目录条目的推理档位视图（resolveModelInfo().reasoning 归一化；无/异常 = 无档位） */
function reasoningView(raw: { reasoning?: unknown } | null | undefined): ChatModelEntry['reasoning'] {
  const r = raw?.reasoning
  if (r === null || typeof r !== 'object') return undefined
  const effortsRaw = (r as { efforts?: unknown }).efforts
  if (!Array.isArray(effortsRaw)) return undefined
  const efforts = effortsRaw
    .filter((e): e is { id: string; name: string; description?: string } => e !== null && typeof e === 'object'
      && typeof (e as { id?: unknown }).id === 'string' && (e as { id: string }).id !== ''
      && typeof (e as { name?: unknown }).name === 'string')
    .map((e) => ({ id: e.id, name: e.name, ...(typeof e.description === 'string' ? { description: e.description } : {}) }))
  if (efforts.length === 0) return undefined
  const defaultEffort = (r as { defaultEffort?: unknown }).defaultEffort
  return { efforts, ...(typeof defaultEffort === 'string' && defaultEffort !== '' ? { defaultEffort } : {}) }
}

/** 创建 AI工作面板 对话管理器 */
export function createChatAdvisor(deps: {
  g: HostFace
  log: (m: string) => void
  logErr: (m: string) => void
  store: TaskStore
  projectPath(projectId: string): string
  presets: PresetRegistry
  linker: SessionLinker
  /** DSH-51：验收回合投递失败降级时在任务上留系统评论（可选；缺失只记日志） */
  addComment?(task: Task, author: string, body: string, isSystem: boolean): unknown
  /** DSH-51：降级系统评论的落盘（可选；缺失 = 评论仅内存态） */
  persist?: () => void
}): ChatAdvisor {
  const { g, log, logErr, store, projectPath, presets, linker, addComment, persist } = deps
  const metas = new Map<string, ChatMeta>()
  const feeds = new Map<string, ChatFeed>()
  /** 每项目至多一个活 Agent（新建/切换归档旧的；复活优先 resume 续聊原会话，DSH-52） */
  const live = new Map<string, ChatLive>()
  /** DSH-45：项目级「规划助手模型选择」配置（未配置 = 跟随 Host 当前选择）；hydrate 恢复、setmodel 写入 */
  const modelSelections = new Map<string, ModelSelection>()
  /**
   * DSH-45：每项目一份稳定模型选择 ref（installModelSelection 原地读 ref.current 并记 ref.assembled）。
   * pinned = 会话创建时钉住的选择（项目级自定义 ?? Host 当前）；current = 下一次模型步生效的选择
   * ——chat.setmodel 原地更新 current，活 Agent 不重启即换 provider/model/effort（官方请求头瀑布
   * 语义：请求间替换并记录快照，KV cache 失效可接受）；清除自定义时 current 回退 pinned。
   */
  const modelRefs = new Map<string, { current: ModelSelection | undefined; pinned: ModelSelection | undefined; assembled?: ModelSelection }>()
  /** DSH 会话 id → 元会话 id（DSH-52 起复活续聊保持同一 id；仅回落 create 时才登记新 id） */
  const metaIdByDshSession = new Map<string, string>()
  /** tool/call → { name, args } 的配对缓存（tool/result 的官方 presentResult 需要回查 call 参数） */
  const recentCalls = new Map<string, { name: string; args: unknown }>()
  /** DSH-51：已投递验收回合的去重登记（taskId:version——每次进入 in_review 唯一，打回再交验版本变化自然再触发） */
  const reviewNotified = new Set<string>()
  let createSeq = 0

  const now = (): string => new Date().toISOString()

  /**
   * DSH-45：项目当前生效选择 = 项目级自定义 ?? Host 当前选择。
   * 未配置时与升级前完全一致（跟随 Host）；Host 也缺失时返回 undefined（创建会话才报错）。
   */
  function effectiveSelection(projectId: string): ModelSelection | undefined {
    return modelSelections.get(projectId) ?? readModelSelection(g)
  }

  // ---- 持久化：读一次（hydrated）+ 写链串行（与 store.ts 同款姿态） ----
  const fsService: FsFace | undefined = g.get('fs') as FsFace | undefined
  let writeChain: Promise<void> = Promise.resolve()
  let dirty = false
  /** 落盘加载完成信号；写入排队在其之后，避免首写覆盖加载中的数据 */
  const hydrated: Promise<void> = fsService === undefined ? Promise.resolve() : hydrate()

  /** 启动恢复：读落盘会话列表与 feed（v3；旧版按项目单会话格式迁移为「历史会话」） */
  async function hydrate(): Promise<void> {
    try {
      const target = await fsService!.resolve(CHAT_STORE_PATH)
      const blob = JSON.parse(await fsService!.readText(target)) as Partial<ChatPersistBlob>
      if (blob === null || typeof blob !== 'object') return
      let restored = 0
      // v3：按元会话恢复
      if (blob.sessions !== null && typeof blob.sessions === 'object') {
        for (const [metaId, saved] of Object.entries(blob.sessions)) {
          if (saved === null || typeof saved !== 'object' || typeof saved.projectId !== 'string' || saved.projectId === '') continue
          const items = normItems(saved.items)
          if (typeof metas.get(metaId) !== 'undefined') continue
          metas.set(metaId, {
            id: metaId, projectId: saved.projectId,
            title: typeof saved.title === 'string' && saved.title !== '' ? saved.title : '会话',
            createdAt: typeof saved.createdAt === 'string' ? saved.createdAt : now(),
            lastActiveAt: typeof saved.lastActiveAt === 'string' ? saved.lastActiveAt : now(),
            // DSH-52：恢复复活续聊目标（v3 存量无此字段 = 「待创建」，不迁移报错）
            ...(typeof saved.dshSessionId === 'string' && saved.dshSessionId !== '' ? { dshSessionId: saved.dshSessionId } : {}),
          })
          const clipped = items.slice(-CHAT_FEED_MAX)
          const seq = clipped.reduce((max, i) => Math.max(max, i.seq), Number(saved.seq) || 0)
          feeds.set(metaId, { seq, items: clipped, busy: false })
          restored += 1
        }
      }
      // 旧版迁移：按项目单会话 → 合成「历史会话」（确定性 id，幂等）
      if (blob.projects !== null && typeof blob.projects === 'object') {
        for (const [projectId, saved] of Object.entries(blob.projects)) {
          if (saved === null || typeof saved !== 'object' || !Array.isArray(saved.items)) continue
          const metaId = `legacy-${projectId}`
          if (metas.has(metaId)) continue
          const items = normItems(saved.items)
          if (items.length === 0) continue
          const clipped = items.slice(-CHAT_FEED_MAX) as ChatFeedItem[]
          const seq = clipped.reduce((max, i) => Math.max(max, i.seq), Number(saved.seq) || 0)
          metas.set(metaId, { id: metaId, projectId, title: '历史会话', createdAt: now(), lastActiveAt: now() })
          feeds.set(metaId, { seq, items: clipped, busy: false })
          restored += 1
        }
      }
      // DSH-45：恢复项目级模型选择（v3 旧文件无此字段 = 全部跟随主机；坏数据逐条归一化丢弃，不崩）
      if (blob.modelSelections !== null && typeof blob.modelSelections === 'object') {
        for (const [projectId, raw] of Object.entries(blob.modelSelections)) {
          const sel = normalizeChatModelSelection(raw)
          if (sel !== undefined) modelSelections.set(projectId, sel)
        }
      }
      if (restored > 0) log(`taskboard: chat sessions restored: ${restored}`)
    } catch (error) {
      // 无落盘文件（首次）或文件损坏：空列表起步，绝不阻断主流程
      log(`taskboard: chat sessions starting empty (${messageOf(error)})`)
    }
  }

  /** 排队一次全量快照写入（writeChain 串行，且排在 hydrated 之后；每项目超出上限裁最旧会话） */
  function persistNow(): void {
    if (fsService === undefined) return
    dirty = false
    writeChain = writeChain.then(async () => {
      await hydrated
      try {
        // 每项目超出 CHAT_SESSIONS_MAX_PER_PROJECT：最旧（lastActiveAt 最早）的会话不再落盘
        const byProject = new Map<string, ChatMeta[]>()
        for (const m of metas.values()) {
          const list = byProject.get(m.projectId) ?? []
          list.push(m)
          byProject.set(m.projectId, list)
        }
        const dropped = new Set<string>()
        for (const [, list] of byProject) {
          if (list.length <= CHAT_SESSIONS_MAX_PER_PROJECT) continue
          const sorted = list.slice().sort((a, b) => a.lastActiveAt.localeCompare(b.lastActiveAt))
          for (const m of sorted.slice(0, sorted.length - CHAT_SESSIONS_MAX_PER_PROJECT)) dropped.add(m.id)
        }
        const sessions: NonNullable<ChatPersistBlob['sessions']> = {}
        for (const [metaId, m] of metas) {
          if (dropped.has(metaId)) continue
          const f = feeds.get(metaId)
          if (f === undefined || f.items.length === 0) continue
          sessions[metaId] = {
            projectId: m.projectId, title: m.title, createdAt: m.createdAt, lastActiveAt: m.lastActiveAt,
            seq: f.seq, items: f.items,
            // DSH-52：随快照写出复活续聊目标（undefined 时 JSON.stringify 自动省略，与 v3 形态兼容）
            dshSessionId: m.dshSessionId,
          }
        }
        const target = await fsService!.resolve(CHAT_STORE_PATH)
        // DSH-45：v4 起随快照写出项目级模型选择（modelSelections 恒在，空对象 = 全部跟随主机）
        const modelSelectionsJson: Record<string, ModelSelection> = {}
        for (const [pid, sel] of modelSelections) modelSelectionsJson[pid] = sel
        await fsService!.writeText(target, JSON.stringify({ version: 4, sessions, modelSelections: modelSelectionsJson } satisfies ChatPersistBlob))
      } catch (error) {
        logErr(`taskboard: chat persist failed ${messageOf(error)}`)
      }
    })
  }

  const feedOf = (metaId: string): ChatFeed => {
    let f = feeds.get(metaId)
    if (f === undefined) {
      f = { seq: 0, items: [], busy: false }
      feeds.set(metaId, f)
    }
    return f
  }

  const push = (metaId: string, item: ChatFeedInput): void => {
    const f = feedOf(metaId)
    f.items.push({ ...item, seq: ++f.seq } as ChatFeedItem)
    if (f.items.length > CHAT_FEED_MAX) f.items.splice(0, f.items.length - CHAT_FEED_MAX)
    dirty = true
  }

  // ---- 会话列表 helpers ----

  const metasOf = (projectId: string): ChatMeta[] =>
    [...metas.values()].filter((m) => m.projectId === projectId).sort((a, b) => a.createdAt.localeCompare(b.createdAt))

  /** 默认查看的会话：有活 Agent 的会话优先（新建/复活即刻可见），否则取最近活跃的一个；没有则 null */
  const defaultMetaId = (projectId: string): string | null => {
    const current = live.get(projectId)
    if (current !== undefined) return current.metaId
    let best: ChatMeta | null = null
    for (const m of metas.values()) {
      if (m.projectId !== projectId) continue
      // lastActiveAt 相同（同毫秒创建）时取 createdAt 更晚的，保证确定性
      if (best === null || m.lastActiveAt > best.lastActiveAt
        || (m.lastActiveAt === best.lastActiveAt && m.createdAt > best.createdAt)) best = m
    }
    return best?.id ?? null
  }

  const touchMeta = (metaId: string): void => {
    const m = metas.get(metaId)
    if (m === undefined) return
    m.lastActiveAt = now()
    dirty = true
  }

  /** 创建一个元会话（标题按项目内序号；feed 同步初始化） */
  function createMeta(projectId: string): ChatMeta {
    const title = `会话 ${metasOf(projectId).length + 1}`
    const meta: ChatMeta = { id: `chatm-${Date.now().toString(36)}-${uuid().slice(0, 8)}`, projectId, title, createdAt: now(), lastActiveAt: now() }
    metas.set(meta.id, meta)
    feedOf(meta.id)
    dirty = true
    return meta
  }

  /** 归档一个项目的当前活 Agent（feed 保留可回看；往该会话再发消息会复活） */
  function archiveLive(projectId: string, exceptMetaId: string | null): void {
    const current = live.get(projectId)
    if (current === undefined || current.metaId === exceptMetaId) return
    live.delete(projectId)
    if (current.creating !== null) {
      current.creating.then(() => { try { current.handle.dispose() } catch { /* 已被并发清理 */ } }).catch(() => {})
      return
    }
    try { current.handle.dispose() } catch (e) { logErr(`taskboard: chat archive dispose failed ${String(e)}`) }
  }

  /**
   * DSH-52：create/resume 共用的 setup 窗口构造（同一份构造函数避免两份漂移）——挂载项目
   * 执行模式预设作研究工具载体 + 钉住每项目稳定模型 ref（DSH-45）+ 规划助手组合（complete
   * 规划师人设 + 执行工具围栏 + 看板实时注入）。agents.resume 的 setup 与 create 语义一致。
   */
  function makeChatSetup(
    cwd: string, projectId: string, presetId: string,
    modelRef: { current: ModelSelection | undefined; pinned: ModelSelection | undefined; assembled?: ModelSelection },
  ): (agentCtx: PlannerAgentCtx) => Promise<void> {
    return async (agentCtx: PlannerAgentCtx) => {
      // 预设提供研究工具面（read/glob/grep/web…）；失败只记日志（无预设时助手仍可规划）
      try {
        if (g.agentPresets !== undefined) await g.agentPresets.mount(agentCtx, presetId)
      } catch (e) {
        logErr(`taskboard: chat preset mount failed ${messageOf(e)}`)
      }
      // DSH-45：传每项目稳定 ref（此前是创建时一次性字面量）——setmodel 原地更新 ref.current，
      // 活 Agent 的下一次模型步即用新 provider/model/effort，不重启会话、上下文不丢
      installModelSelection(agentCtx, modelRef)
      // 规划助手组合：complete 规划师人设 + 执行工具围栏 + AI工作面板 看板定位注入。
      // board 闭包每次模型步重算（store 是活数据）；轻量指针 + 明细走 taskboard_list/get 接口。
      composePlanner(agentCtx, {
        cwd, log, logErr,
        board: () => renderBoardContext({ store, projectId }),
      })
    }
  }

  /** 确保元会话背后有活 Agent（DSH-52：复活优先 agents.resume 续聊原会话，上下文不丢；
   *  无续聊目标/续聊失败回落 create 全新会话。cwd=项目路径，钉当前生效模型选择） */
  async function ensureLive(projectId: string, metaId: string): Promise<ChatLive> {
    const current = live.get(projectId)
    if (current !== undefined && current.metaId === metaId) {
      // 并发去重：创建中的占位条目等它落定，不要叠开第二个 Agent
      if (current.creating !== null) await current.creating
      return live.get(projectId)!
    }
    archiveLive(projectId, metaId)
    const cwd = projectPath(projectId)
    const project = findProject(store, projectId)
    // DSH-45：创建/复活即钉住「当前生效选择」——项目级自定义优先，未配置回落 Host 当前选择（升级前行为）
    const selection = effectiveSelection(projectId)
    // 全新会话 id（仅 create 路径使用；resume 续聊成功保持原 id，一号不再一换）
    const freshSessionId = `${CHAT_SESSION_PREFIX}${projectId}-${++createSeq}-${uuid().slice(0, 8)}`
    const presetId = await presets.resolveWorkerPreset(project.presetId ?? presets.defaultId)
    const feed = feedOf(metaId)
    // DSH-45：准备每项目稳定 ref（pinned = 本次创建/复活钉住的选择；活 Agent 期间 setmodel 原地更新 current）
    const modelRef = modelRefs.get(projectId) ?? { current: selection, pinned: selection }
    modelRef.pinned = selection
    modelRef.current = selection
    modelRefs.set(projectId, modelRef)
    // DSH-52：复活续聊目标 = 元会话记着的上一次 DSH 会话 id（v3 存量/全新元会话无 = 待创建）
    const resumeSessionId = metas.get(metaId)?.dshSessionId ?? ''
    const setup = makeChatSetup(cwd, projectId, presetId, modelRef)
    // 占位条目：handle/creating 字段在创建落定时原地填充；并发请求 await creating 去重
    const pending: ChatLive = {
      metaId, dshSessionId: resumeSessionId !== '' ? resumeSessionId : freshSessionId,
      handle: { dispose() { /* 创建完成前无真实句柄 */ }, agent: { followup() { /* 创建完成前不可用 */ } } },
      creating: null,
    }
    const creating = (async () => {
      if (g.agents === undefined) throw Object.assign(new Error('agents service unavailable'), { code: 'CHAT_UNAVAILABLE' })
      // DSH-45：报错路径改进——有项目级自定义选择时 Host 缺失也放行；两者都缺才不可用
      if (selection === undefined) throw Object.assign(new Error('no model selection (host & project)'), { code: 'CHAT_UNAVAILABLE' })
      // DSH-52：复活优先续聊原会话（agents.resume，完整历史回载）——有续聊目标且 host 支持
      // 才尝试；抛错（会话已被持久化层清理等）回落全新 create，绝不把复活失败抛给用户
      let handle: ChatLive['handle'] | null = null
      let sessionId = freshSessionId
      let resumeFailed = ''
      if (resumeSessionId !== '' && typeof g.agents.resume === 'function') {
        try {
          handle = await g.agents.resume({
            resumeSessionId,
            agentOptions: { provider: selection.provider, model: selection.model },
            setup,
          }) as ChatLive['handle']
          sessionId = resumeSessionId // 续聊保持原会话 id（路由表/元会话不再一号一换）
        } catch (e) {
          resumeFailed = messageOf(e)
          logErr(`taskboard: chat resume ${resumeSessionId} failed (${resumeFailed}); falling back to fresh session`)
        }
      }
      if (handle === null) {
        // 全新会话：首建 / v3 存量补建 / resume 失败回落 / 旧 host 无 agents.resume（静默回落）
        handle = await g.agents.create({
          sessionId,
          meta: { cwd, agentPreset: presetId },
          agentOptions: { provider: selection.provider, model: selection.model },
          setup,
        }) as ChatLive['handle']
      }
      // 会话挂进 cwd 对应的工作区分组（attach 幂等，续聊自愈重挂）+ 固定标题（resume 沿用现有
      // 逻辑；都只记日志，不影响主流程）
      linker.attachWorkerSession(sessionId, cwd)
      try {
        const titleService = g.sessionTitle
        const session = (handle as { agent?: { session?: unknown } }).agent?.session
        if (titleService?.rename !== undefined && session !== undefined && session !== null) {
          titleService.rename(session, `AI工作面板 规划助手 · ${project.name}`)
        }
      } catch { /* 命名失败不影响会话 */ }
      log(`taskboard: planner chat session ${sessionId === resumeSessionId ? 'resumed' : 'created'} ${sessionId} for project ${project.name} cwd=${cwd} preset=${presetId}`)
      pending.handle = handle
      pending.dshSessionId = sessionId
      metaIdByDshSession.set(sessionId, metaId)
      // DSH-52：feed 通知按路径区分——续聊成功报「已恢复」；续聊失败先报「无法恢复（原因）」
      // 再报就绪；全新会话只报就绪（升级前行为）
      if (sessionId === resumeSessionId) {
        push(metaId, { kind: 'notice', text: '会话已恢复（上下文完整回载）' })
      } else {
        if (resumeFailed !== '') {
          push(metaId, { kind: 'notice', text: `原会话上下文无法恢复（${resumeFailed}），已新开会话继续` })
        }
        push(metaId, { kind: 'notice', text: `AI工作面板 规划助手已就绪 · 只研究不执行 · 看板数据已实时注入 · 工作目录 ${cwd}` })
      }
      // DSH-52：把生效会话 id 记回元会话（续聊保持原 id；回落/首建记新 id），随快照落盘
      const meta = metas.get(metaId)
      if (meta !== undefined && meta.dshSessionId !== sessionId) {
        meta.dshSessionId = sessionId
        dirty = true
      }
      feed.busy = false
    })()
    pending.creating = creating
    live.set(projectId, pending)
    creating.catch(() => { if (live.get(projectId) === pending) live.delete(projectId) })
    await creating
    // 创建落定：复位 creating（null = 已就绪），archive/disposeAll 走同步回收分支
    if (live.get(projectId) === pending) pending.creating = null
    return live.get(projectId)!
  }

  // ---- 官方工具展示（DSH-20）：与 apiproxy viewFor 同一条 presenter 链，失败一律软回落 ----

  /** 官方 presentCall 视图：ctx.tools.get(name).presentCall(JSON.parse(arguments)) */
  function officialCallView(name: string, rawArgs: unknown): Record<string, unknown> | undefined {
    const tools = g.tools
    if (tools?.get === undefined) return undefined
    let def: ToolDefFace | undefined
    try {
      def = tools.get(name) as ToolDefFace | undefined
    } catch { return undefined }
    if (def?.presentCall === undefined) return undefined
    try {
      const args = typeof rawArgs === 'string' ? JSON.parse(rawArgs) : rawArgs
      const view = def.presentCall(args)
      return view !== null && typeof view === 'object' ? view as Record<string, unknown> : undefined
    } catch { return undefined }
  }

  /** 官方 presentResult 视图（需要 callId 回查参数；配对不上/未注册 presenter 都返回 undefined） */
  function officialResultView(callId: string, d: Record<string, unknown>): Record<string, unknown> | undefined {
    const call = recentCalls.get(callId)
    if (call === undefined) return undefined
    const tools = g.tools
    if (tools?.get === undefined) return undefined
    let def: ToolDefFace | undefined
    try {
      def = tools.get(call.name) as ToolDefFace | undefined
    } catch { return undefined }
    if (def?.presentResult === undefined) return undefined
    try {
      const message = d.message as { content?: unknown } | undefined
      const block = Array.isArray(message?.content) ? (message!.content as unknown[])[0] : undefined
      if (block === null || typeof block !== 'object') return undefined
      const b = block as { content?: unknown; isError?: unknown }
      const view = def.presentResult(call.args, { content: b.content, isError: b.isError === true })
      return view !== null && typeof view === 'object' ? view as Record<string, unknown> : undefined
    } catch { return undefined }
  }

  /** 记住 call 供 result 配对（容量封顶，FIFO 淘汰） */
  function rememberCall(callId: string, name: string, rawArgs: unknown): void {
    if (callId === '') return
    recentCalls.delete(callId)
    recentCalls.set(callId, { name, args: typeof rawArgs === 'string' ? safeParse(rawArgs) : rawArgs })
    if (recentCalls.size > CHAT_RECENT_CALLS_CAP) {
      const oldest = recentCalls.keys().next().value
      if (oldest !== undefined) recentCalls.delete(oldest)
    }
  }

  function safeParse(raw: string): unknown {
    try { return JSON.parse(raw) } catch { return raw }
  }

  // ---- 流式回读：session/event → feed（DSH 会话 id 路由到元会话 feed） ----
  if (typeof g.on === 'function') {
    g.effect(() => g.on!('session/event', (...args: never[]) => {
      const session = args[0] as { id?: unknown } | undefined
      const event = args[1] as { type?: string; [k: string]: unknown } | undefined
      if (session === undefined || event === undefined || typeof session.id !== 'string') return
      const metaId = metaIdByDshSession.get(session.id)
      if (metaId === undefined) return
      // 载荷契约：事件形状是 { type, seq, time, data }，业务字段全部在 data 里（DSH-20 修正）
      const d = payloadOf(event)
      switch (event.type) {
        case 'user/message': {
          const text = textOf(d.content)
          if (text !== '') push(metaId, { kind: 'user', text })
          break
        }
        case 'assistant/chunk': {
          const chunk = d.chunk as { type?: string; text?: string } | undefined
          if (chunk?.type === 'text-delta' && typeof chunk.text === 'string' && chunk.text !== '') {
            push(metaId, { kind: 'delta', text: chunk.text })
          }
          break
        }
        case 'assistant/message': {
          const message = d.message as { content?: unknown } | undefined
          const text = textOf(message?.content)
          // 空成稿（纯 reasoning/tool-call 的中间步）不推送，避免客户端清掉还在流式的文本
          if (text !== '') push(metaId, { kind: 'assistant', text })
          break
        }
        case 'tool/call': {
          const name = typeof d.name === 'string' && d.name !== '' ? d.name : 'tool'
          const callId = typeof d.callId === 'string' ? d.callId : ''
          rememberCall(callId, name, d.arguments)
          const view = officialCallView(name, d.arguments)
          const title = typeof view?.title === 'string' && view.title !== '' ? view.title : name
          push(metaId, view !== undefined
            ? { kind: 'tool', name, ...(callId !== '' ? { callId } : {}), title, ...(typeof view.card === 'string' ? { card: view.card } : {}) }
            : { kind: 'tool', name, ...(callId !== '' ? { callId } : {}), title })
          break
        }
        case 'tool/result': {
          const message = d.message as { source?: { callId?: unknown } } | undefined
          const callId = typeof message?.source?.callId === 'string' ? message.source.callId : ''
          if (callId === '') break
          const call = recentCalls.get(callId)
          const block = Array.isArray((d.message as { content?: unknown })?.content)
            ? ((d.message as { content: unknown[] }).content)[0] as { isError?: unknown } | undefined
            : undefined
          const error = block?.isError === true
          const view = officialResultView(callId, d)
          push(metaId, {
            kind: 'toolend', callId, name: call?.name, error,
            ...(typeof view?.title === 'string' && view.title !== '' ? { title: view.title } : {}),
          })
          break
        }
        case 'turn/start':
          feedOf(metaId).busy = true
          dirty = true
          push(metaId, { kind: 'turn', phase: 'start' })
          break
        case 'turn/end':
          feedOf(metaId).busy = false
          dirty = true
          push(metaId, { kind: 'turn', phase: 'end' })
          break
        default:
          break
      }
    }), 'taskboard: chat session/event feed')
  } else {
    logErr('taskboard: ctx.on unavailable; AI工作面板 chat will send without streaming feed')
  }

  // ---- DSH-51：自动验收回合投递（submit_review 触发，index.ts 把本方法注回 agentOps） ----

  /** 降级收口：记日志 + 可选系统评论提示人类兜底（评论/落盘失败吞掉，绝不外抛） */
  function degradeReviewNotify(task: Task, reason: string): void {
    logErr(`taskboard: planner review turn not delivered for ${task.identifier}: ${reason}; task stays in_review for human acceptance`)
    try {
      addComment?.(task, AUTO_REVIEW_AUTHOR, `自动验收回合投递失败（${reason}），请人类验收。`, true)
      persist?.()
    } catch { /* 降级评论永不致命 */ }
  }

  /**
   * 投递结构化验收回合给该项目的活规划助手。去重按 taskId+version（同一次进入 in_review 只投
   * 一轮，登记先行防并发重复投递）；项目无活规划会话（含创建中——占位句柄的 followup 是空操作，
   * 投了即丢）或 followup 抛错一律降级：任务留在 in_review、记日志、补系统评论提示人类验收，
   * 绝不懒创建规划会话、绝不外抛（submit_review 主流程不受影响）。
   */
  function notifySubmittedForReview(task: Task): void {
    const dedupKey = `${task.id}:${task.version}`
    if (reviewNotified.has(dedupKey)) return
    reviewNotified.add(dedupKey)
    try {
      const chat = live.get(task.projectId)
      if (chat === undefined || chat.creating !== null) {
        degradeReviewNotify(task, '项目暂无就绪的规划助手会话')
        return
      }
      chat.handle.agent.followup({
        id: uuid(),
        role: 'user',
        content: [{ type: 'text', text: buildReviewTurnMessage(store, task) }],
        source: { kind: 'taskboard', taskId: task.id },
      })
      touchMeta(chat.metaId)
      log(`taskboard: planner review turn delivered for ${task.identifier} (session ${chat.dshSessionId})`)
    } catch (e) {
      degradeReviewNotify(task, messageOf(e))
    }
  }

  return {
    /** 会话列表 + 默认查看会话 + 忙闲 + 当前生效模型选择（client 打开面板时问询） */
    status(args) {
      const projectId = typeof args.projectId === 'string' ? args.projectId : ''
      const viewId = defaultMetaId(projectId)
      const current = live.get(projectId)
      return {
        ready: current !== undefined,
        busy: viewId !== null && feeds.get(viewId)?.busy === true,
        sessionId: viewId,
        sessions: metasOf(projectId).map((m) => ({
          id: m.id, title: m.title, createdAt: m.createdAt, lastActiveAt: m.lastActiveAt,
          live: current?.metaId === m.id,
        })),
        // DSH-45：生效选择与是否自定义（client 旧 host 兼容按缺失处理，非强制字段）
        effective: effectiveSelection(projectId) ?? null,
        custom: modelSelections.has(projectId),
      }
    },

    /** 新建会话：归档旧活 Agent（feed 保留回看），创建元会话 + 活 Agent 并设为当前查看 */
    async new(args) {
      const projectId = typeof args.projectId === 'string' ? args.projectId : ''
      if (projectId === '') throw Object.assign(new Error('projectId required'), { code: 'TASK_INVALID_INPUT' })
      findProject(store, projectId) // 项目必须存在
      const meta = createMeta(projectId)
      await ensureLive(projectId, meta.id)
      return { ok: true, sessionId: meta.id }
    },

    /** 发送一条人类消息（sessionId 缺省 = 最近活跃会话；都没有则懒创建「会话 1」；归档会话自动复活） */
    async send(args) {
      const projectId = typeof args.projectId === 'string' ? args.projectId : ''
      const text = typeof args.text === 'string' ? args.text.trim() : ''
      if (projectId === '') throw Object.assign(new Error('projectId required'), { code: 'TASK_INVALID_INPUT' })
      if (text === '') throw Object.assign(new Error('text required'), { code: 'TASK_INVALID_INPUT' })
      findProject(store, projectId) // 项目必须存在
      let metaId = typeof args.sessionId === 'string' && metas.has(args.sessionId) ? args.sessionId : defaultMetaId(projectId)
      if (metaId === null) metaId = createMeta(projectId).id
      touchMeta(metaId)
      const chat = await ensureLive(projectId, metaId)
      chat.handle.agent.followup({
        id: uuid(),
        role: 'user',
        content: [{ type: 'text', text }],
        source: { kind: 'user' },
      })
      return { ok: true, sessionId: metaId }
    },

    /** 增量拉取 feed（client 每 ~1.2s 轮询当前查看的会话；sessionId 缺省 = 最近活跃会话） */
    poll(args) {
      const projectId = typeof args.projectId === 'string' ? args.projectId : ''
      const since = typeof args.since === 'number' && Number.isFinite(args.since) ? args.since : 0
      const requested = typeof args.sessionId === 'string' && metas.has(args.sessionId) ? args.sessionId : null
      const metaId = requested ?? (projectId !== '' ? defaultMetaId(projectId) : null)
      const f = metaId !== null ? feeds.get(metaId) : undefined
      return {
        items: f !== undefined ? f.items.filter((i) => i.seq > since) : [],
        busy: f?.busy === true,
      }
    },

    /** 打断当前回合（人类点「停止」；只打断当前项目的活 Agent） */
    cancel(args) {
      const projectId = typeof args.projectId === 'string' ? args.projectId : ''
      const chat = live.get(projectId)
      if (chat === undefined) return { ok: false }
      try {
        chat.handle.agent.cancel?.({ kind: 'user' })
        return { ok: true }
      } catch (e) {
        logErr(`taskboard: chat cancel failed ${messageOf(e)}`)
        return { ok: false }
      }
    },

    /**
     * DSH-51：自动验收回合投递（见上方 notifySubmittedForReview 实现）。
     * 放权任务交验即由 agent.ts 触发；无活会话/异常一律降级，绝不外抛。
     */
    notifySubmittedForReview,

    /**
     * DSH-45：模型目录 + 当前生效选择（client 模型选择器数据源）。
     * 经 ctx.get('llm') 按官方 buildModelCatalog 配方组装：listProviders × listModels ×
     * resolveModelInfo，单 provider 失败进 failures 不拖垮其余分组（空分组丢弃）。
     * llm 服务缺失 / listProviders 失败：groups/failures 置空降级，effective/custom 照常返回
     * （客户端降级为只读展示）。
     */
    async models(args) {
      const projectId = typeof args.projectId === 'string' ? args.projectId : ''
      const llm = g.get('llm') as LlmFace | undefined
      const groups: ChatModelGroup[] = []
      const failures: ChatModelFailure[] = []
      if (llm !== undefined && llm !== null
        && typeof llm.listProviders === 'function' && typeof llm.listModels === 'function'
        && typeof llm.resolveModelInfo === 'function') {
        try {
          const providers = await llm.listProviders()
          const results = await Promise.all((Array.isArray(providers) ? providers : []).map(async (provider) => {
            try {
              if (provider === null || typeof provider !== 'object' || typeof provider.id !== 'string' || provider.id === '') {
                throw new Error('invalid provider entry')
              }
              const models = await llm.listModels(provider.id)
              const entries = await Promise.all((Array.isArray(models) ? models : []).map(async (model) => {
                if (model === null || typeof model !== 'object' || typeof model.id !== 'string' || model.id === '') {
                  throw new Error('invalid model entry')
                }
                const info = await llm.resolveModelInfo(provider.id, model.id)
                const reasoning = reasoningView(info)
                return {
                  id: model.id,
                  name: typeof model.name === 'string' && model.name !== '' ? model.name : model.id,
                  ...(reasoning !== undefined ? { reasoning } : {}),
                }
              }))
              return { kind: 'group' as const, group: { id: provider.id, name: provider.name, models: entries } }
            } catch (error) {
              return {
                kind: 'failure' as const,
                failure: {
                  id: provider !== null && typeof provider === 'object' && typeof provider.id === 'string' ? provider.id : '?',
                  name: provider !== null && typeof provider === 'object' && typeof provider.name === 'string' ? provider.name : '?',
                  message: messageOf(error),
                },
              }
            }
          }))
          for (const r of results) {
            // 空分组丢弃（与官方配方一致）；failure 原样进 failures
            if (r.kind === 'group') {
              if (r.group.models.length > 0) groups.push(r.group)
            } else {
              failures.push(r.failure)
            }
          }
        } catch (error) {
          // listProviders 整体失败：目录降级为空（客户端只读展示），不影响 effective/custom
          logErr(`taskboard: chat model catalog failed ${messageOf(error)}`)
        }
      }
      const effective = effectiveSelection(projectId)
      return {
        groups,
        failures,
        effective: effective !== undefined ? { ...effective } : null,
        custom: modelSelections.has(projectId),
      }
    },

    /**
     * DSH-45：设置/清除项目级「规划助手模型选择」。
     * - provider/model **缺省**（键不存在/undefined）= 清除自定义、恢复「跟随主机」；
     * - **提供了** provider/model 则必须是非空串（trim 后采纳）——空串按验收口径视为非法输入
     *   拒绝（TASK_INVALID_INPUT），与「缺省=清除」区分，防止客户端 bug 静默丢配置；
     * - reasoningEffort 整体替换语义（官方清除口径）：新选择不带 effort（空串/缺省）= 无档位，
     *   旧 effort 不保留——客户端换到无推理档位模型时只传 provider/model 即完成清除。
     * 写入项目级配置并 persist；活 Agent 存在时同步原地更新其 ref.current（下一次模型步生效），
     * 清除时 current 回退创建时钉住的 pinned。返回生效选择与是否自定义。
     */
    async setmodel(args) {
      const projectId = typeof args.projectId === 'string' ? args.projectId : ''
      if (projectId === '') throw Object.assign(new Error('projectId required'), { code: 'TASK_INVALID_INPUT' })
      findProject(store, projectId) // 项目必须存在
      const hasProvider = args.provider !== undefined && args.provider !== null
      const hasModel = args.model !== undefined && args.model !== null
      if (!hasProvider && !hasModel) {
        // 清除自定义：恢复「跟随主机」；活 Agent 的 ref 原地回退创建时钉住的选择
        if (modelSelections.delete(projectId)) dirty = true
        const ref = modelRefs.get(projectId)
        if (ref !== undefined) ref.current = ref.pinned
        const effective = ref?.current ?? readModelSelection(g)
        return { effective: effective !== undefined ? { ...effective } : null, custom: false }
      }
      const provider = typeof args.provider === 'string' ? args.provider.trim() : ''
      const model = typeof args.model === 'string' ? args.model.trim() : ''
      if (provider === '' || model === '') {
        throw Object.assign(new Error('provider/model required (empty string is invalid; omit both to reset)'), { code: 'TASK_INVALID_INPUT' })
      }
      if (provider.length > CHAT_MODEL_FIELD_MAX || model.length > CHAT_MODEL_FIELD_MAX) {
        throw Object.assign(new Error(`provider/model too long (max ${CHAT_MODEL_FIELD_MAX})`), { code: 'TASK_INVALID_INPUT' })
      }
      const effort = typeof args.reasoningEffort === 'string' && args.reasoningEffort.trim() !== '' ? args.reasoningEffort.trim() : undefined
      if (effort !== undefined && effort.length > CHAT_MODEL_FIELD_MAX) {
        throw Object.assign(new Error(`reasoningEffort too long (max ${CHAT_MODEL_FIELD_MAX})`), { code: 'TASK_INVALID_INPUT' })
      }
      const sel: ModelSelection = effort !== undefined ? { provider, model, reasoningEffort: effort } : { provider, model }
      modelSelections.set(projectId, sel)
      dirty = true
      const ref = modelRefs.get(projectId)
      if (ref !== undefined) ref.current = { ...sel }
      return { effective: { ...sel }, custom: true }
    },

    /** 周期落盘扫描：自上次写入以来有变化才写（叠住 delta 突发） */
    saveTick() {
      if (!dirty) return
      persistNow()
    },

    /** 插件停止时回收全部对话会话（含仍在创建中的：等落定后 dispose 同一条目）；回收前冲洗落盘 */
    disposeAll() {
      if (dirty) persistNow()
      for (const chat of live.values()) {
        if (chat.creating !== null) {
          chat.creating.then(() => { try { chat.handle.dispose() } catch { /* 已被并发清理 */ } }).catch(() => {})
          continue
        }
        try { chat.handle.dispose() } catch (e) { logErr(`taskboard: chat dispose failed ${String(e)}`) }
      }
      live.clear()
      metaIdByDshSession.clear()
      recentCalls.clear()
      modelRefs.clear() // DSH-45：活 Agent 已全部回收，ref 随之作废（下次 ensureLive 重建）
    },
  }
}
