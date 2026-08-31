// @vlln/dsh-plugin-taskboard 类型与常量层。
// host 服务最小类型面（faces）+ 任务域实体（Task/Project/Category/Comment）+ 领域常量。
// 拆分约定见本包 README「架构」；client half 复用本层的 TaskStatus/TaskPriority 与
// 状态/优先级常量（type-only 或纯常量，无 node 依赖）。
import type { IncomingMessage, ServerResponse } from 'node:http'

/** webServer 最小类型面（better-sidebar-services 同款收敛） */
export interface WebServerFace {
  register(route: {
    kind: 'exact' | 'prefix'
    path: string
    handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
  }): () => void
}
/** 工具定义的展示面（官方 presenter 链路的最小读取面，apiproxy viewFor 同款） */
export interface ToolDefFace {
  presentCall?(args: unknown): unknown
  presentResult?(args: unknown, result: unknown): unknown
}
/** tools 服务最小类型面（静态路径无 defineTool 守卫，直接注册 plain spec） */
export interface ToolsFace {
  register(definition: Record<string, unknown>): () => void
  /** 按名取工具定义（无 scope = 全局视图，官方展示链路用）；服务不支持或未知工具返回 undefined */
  get?(name: string, scope?: unknown): ToolDefFace | undefined
}
/** fs 服务最小类型面（与动态插件 ctx.get('fs') 相同） */
export interface FsFace {
  resolve(path: string, opts?: { cwd?: string }): Promise<unknown>
  readText(target: unknown): Promise<string>
  writeText(target: unknown, content: string): Promise<unknown>
}

export interface HostFace {
  logger?: { info(msg: string): void; warn(msg: string): void; error(msg: string): void }
  webServer: WebServerFace
  tools: ToolsFace
  /** 自动派工：创建全新 Worker 会话；DSH-21 起打回返工优先走 resume 续聊（宿主过旧无 resume 时回落 create） */
  agents?: {
    create(opts: Record<string, unknown>): Promise<{ dispose(): void; agent: WorkerAgentFace }>
    /** DSH-21：在已持久化会话上恢复 Agent（完整历史回载），打回/重开后的返工派工续聊用 */
    resume?(opts: ResumeWorkerOptions): Promise<{ dispose(): void; agent: WorkerAgentFace }>
    /** DSH-21 v3 填入对话：取 live Agent（会话被人类在主界面打开时非空）——返工指令直接投进打开的对话 */
    get?(id: string): WorkerAgentFace | undefined
  }
  agentDefaultModel?: { currentSelection(): { provider?: string; model?: string; reasoningEffort?: string } | null | undefined }
  sandboxPolicy?: { workspaceRoot?: string }
  /** DSH 工作区注册表（resolveByPath/attachSession 用于把 Worker 会话挂进对应分组） */
  workspaceRegistry?: {
    list(): Array<{ id: unknown; title?: string; path: string }>
    resolveByPath?(path: string): Promise<WorkspaceAttachFace | undefined | null>
  }
  /** 会话持久化（list 头信息用于把历史 Worker 会话回填进工作区分组；inspect 读任意已结束会话的事件流） */
  sessionPersistence?: {
    list?(signal?: unknown): Promise<Array<{ id?: unknown; cwd?: string }>>
    inspect?(id: string, signal?: unknown): Promise<{ meta?: { id?: unknown; cwd?: unknown }; events?: unknown[] }>
  }
  /** 活动会话服务（最小读取面：isLive 判断 Worker 会话是否仍在运行）。
   *  Cordis 契约：本服务未列入插件 inject，必须经 ctx.get('sessions') 读取——
   *  属性访问 g.sessions 在真实运行时抛 "cannot get property without inject"。 */
  sessions?: { list?(): Array<{ id: unknown }> }
  /** 会话标题服务（rename 用于按任务内容命名 Worker 会话） */
  sessionTitle?: { rename?(session: unknown, title: string): unknown }
  agentPresets?: {
    mount(agentCtx: unknown, preset: string): Promise<void>
    list?(): Promise<Array<Record<string, unknown>>>
    resolve?(preset: string): Promise<{ id?: string } | null | undefined>
  }
  get(key: string): unknown
  /** 注册可回收副作用：返回值是可选的 disposer（cleanup 在插件停止/更新时执行） */
  effect(fn: () => void | (() => void), label?: string): void
  interval(fn: () => void, ms: number): () => void
  /** Cordis 事件订阅（ctx.on；AIDO 对话的 session/event 流式回读用）。缺失时聊天只发不收。 */
  on?(event: string, fn: (...args: never[]) => unknown): () => void
}
/** Workspace.attachSession 的最小类型面（resolveByPath 返回值） */
export interface WorkspaceAttachFace {
  attachSession(sessionId: string): Promise<void>
}
/** 自动派工 Worker 会话的最小类型面（agents.create 返回值） */
export interface WorkerAgentFace {
  followup(message: Record<string, unknown>): void
  whenIdle(): Promise<void>
  /** Worker 背后的会话对象（sessionTitle.rename 用；由运行时提供） */
  session?: unknown
}
/** DSH-21：agents.resume 的最小入参面（在已持久化会话上恢复 Agent，打回返工续聊用）。
 *  setup 与 create 的语义一致（恢复期组合全新作用域：挂预设 + 钉模型选择）；
 *  agentOptions 复用 AgentOptions 的 provider/model 子集。 */
export interface ResumeWorkerOptions {
  resumeSessionId: string
  agentOptions?: { provider: string; model: string }
  setup?(agentCtx: never): unknown
}

// ---- 任务域实体 ----

/** 任务七状态生命周期（迁移规则见 HUMAN_ACTIONS 与 agent 侧操作） */
export type TaskStatus = 'backlog' | 'todo' | 'in_progress' | 'in_review' | 'blocked' | 'done' | 'canceled'
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent'

/** 工作区内分类（纯过滤器，不影响任务归属） */
export interface Category { id: string; name: string; createdAt: string }
/** 任务实体（落盘形态；version 为乐观 CAS 版本，写操作 +1） */
export interface Task {
  id: string; identifier: string; projectId: string; title: string; description: string
  status: TaskStatus; priority: TaskPriority; labels: string[]; categoryId: string | null
  version: number; claimedBy: string | null; reviewResult: string
  createdAt: string; updatedAt: string
  /** 执行模式（agent preset id）按任务覆盖；null/缺省 = 跟随项目默认 */
  presetId: string | null
  /** 最近一次认领本任务的会话 id（详情抽屉「打开会话」入口）；claimedBy 清空后仍保留 */
  sessionId?: string | null
  /** 关联主任务 id（DSH-14 子任务能力，Obsidian 式双向链接的存储点）；null/缺省 = 顶层任务 */
  parentTaskId?: string | null
}
/** 详情/选择器里的关联任务摘要视图（不含内部字段） */
export interface RelatedTaskView {
  id: string
  identifier: string
  title: string
  status: TaskStatus
}
/** 看板项目 = 一个 DSH 工作区（id 形如 ws-<workspaceId>，由 store.syncWorkspaces 自动维护） */
export interface Project {
  id: string; key: string; name: string; path: string; workspaceId: string; categories: Category[]; createdAt: string
  /** 项目默认执行模式（agent preset id）；缺省 = WORKER_PRESET */
  presetId?: string
}
/** 任务评论（system = 系统自动留痕，如状态迁移原因 / block 理由） */
export interface Comment { id: string; taskId: string; author: string; body: string; system: boolean; at: string }

/** 落盘 JSON 的内存形态（.dsh/taskboard-dynamic.json） */
export interface TaskStore {
  projects: Project[]; tasks: Task[]; comments: Comment[]
  seq: Record<string, number>; automation: Record<string, boolean>
}

// ---- 领域常量 ----

export const STATUSES: TaskStatus[] = ['backlog', 'todo', 'in_progress', 'in_review', 'blocked', 'done', 'canceled']
export const PRIORITIES: TaskPriority[] = ['low', 'medium', 'high', 'urgent']
/** listTasks 每页条数 */
export const PAGE_SIZE = 100
/** 自动派工扫描周期（index.ts 的调度 interval 使用） */
export const AUTO_INTERVAL_MS = 10000
/** 单工作区同时活跃的自动 Worker 上限 */
export const AUTO_MAX_PER_WORKSPACE = 1
/** 自动派工 Worker 会话 id / claimedBy 的统一前缀（识别与僵尸认领回收的依据） */
export const AUTO_CLAIM_PREFIX = 'taskboard-auto-'
/** AIDO 对话会话 id 前缀（每个项目一个常驻对话会话；与 Worker 会话、人类会话互不混淆） */
export const CHAT_SESSION_PREFIX = 'aido-chat-'
/** 对话 feed 每项目保留的最大条数（超出裁掉最旧；client 以 since 增量拉取） */
export const CHAT_FEED_MAX = 800
/** 对话 feed 落盘文件路径（相对 sandbox 工作区根，fs 服务解析；DSH-20 会话重开不丢） */
export const CHAT_STORE_PATH = '.dsh/taskboard-chat.json'
/** 对话 feed 落盘扫描周期（dirty 才写，叠住 delta 突发；DSH-20） */
export const CHAT_SAVE_INTERVAL_MS = 1000
/** 工具 call↔result 配对缓存上限（官方 presentResult 需要回查 call 参数） */
export const CHAT_RECENT_CALLS_CAP = 256
/** 每项目保留的规划会话数上限（超出时最旧的不再落盘；DSH-20 会话列表） */
export const CHAT_SESSIONS_MAX_PER_PROJECT = 30
/** Worker 执行模式兜底 id（agentPresets 中的 standard） */
export const WORKER_PRESET = 'standard'
/** 人类专属权威状态迁移表（approve/accept/return/unblock/cancel/reopen；模型工具刻意不提供） */
export const HUMAN_ACTIONS: Record<string, { from: TaskStatus[]; to: TaskStatus }> = {
  approve: { from: ['backlog'], to: 'todo' },
  accept: { from: ['in_review'], to: 'done' },
  return_todo: { from: ['in_review'], to: 'todo' },
  unblock: { from: ['blocked'], to: 'todo' },
  cancel: { from: ['backlog', 'todo', 'in_progress', 'in_review', 'blocked'], to: 'canceled' },
  reopen: { from: ['done', 'canceled'], to: 'todo' },
}
