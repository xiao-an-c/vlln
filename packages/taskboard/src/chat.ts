// @vlln/dsh-plugin-taskboard AIDO 规划助手（聊天面板）host half。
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
// 弹窗提问…），再把 AIDO 看板定位信息经 aido:board 运行时上下文实时注入（每个模型步重算，
// 轻量指针——绑定项目/project_id/分类/统计，明细由 taskboard_list/get 接口按需查询）——
// 助手只研究（read/glob/grep/web）+ 起草任务（taskboard_draft/_update，落 backlog 等人类审批），
// 执行交给派工 Worker。
//
// 流式回读：订阅 session/event，把本插件创建的对话会话事件折叠成紧凑 JSON feed
// （user 气泡 / assistant 增量与成稿 / 工具调用行 / 回合忙闲），client 经 RPC 以 since 增量拉取。
// feed 按元会话分键（一个项目多个会话互不混淆），DSH 会话 id → 元会话 id 经由路由表映射
// （一个元会话复活多次会对应多个 DSH 会话 id）。事件契约（DSH-20 修正）：监听器收到
// (session, event)，载荷在 event.data 里——与 dsh-session 的 append 发射路径及真实持久化日志核对过。
//
// 工具展示（DSH-20）：走官方 presenter 链——ctx.tools.get(name).presentCall(args)，
// 与 apiproxy 的 viewFor 完全同源；官方视图（card/title）可用就展示官方标题，
// 不可用回落工具名；tool/result 经 callId 配对后回填完成/出错状态。
//
// 持久化（DSH-20）：会话列表 + 各会话 feed 落盘 .dsh/taskboard-chat.json（dirty 才写 +
// dispose 冲洗；v3 格式；旧「按项目单会话」格式自动迁移为「历史会话」）；host 重启后恢复。
// 全部依赖可选：agents / agentDefaultModel / agentPresets / g.on / fs 缺失时对应能力降级并记日志，
// 绝不影响看板主流程。
import { uuid, messageOf } from './validate'
import { findProject } from './store'
import {
  CHAT_FEED_MAX, CHAT_SESSION_PREFIX, CHAT_STORE_PATH, CHAT_RECENT_CALLS_CAP, CHAT_SESSIONS_MAX_PER_PROJECT,
} from './types'
import type { FsFace, HostFace, TaskStore, ToolDefFace } from './types'
import type { PresetRegistry } from './presets'
import type { SessionLinker } from './sessions'
import { readModelSelection, installModelSelection } from './auto'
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
}

/** 元会话背后的活 Agent（一个项目同时至多一个；归档 = dispose 并移除） */
interface ChatLive {
  metaId: string
  dshSessionId: string
  handle: { dispose(): void; agent: { followup(message: Record<string, unknown>): void; cancel?(cause: unknown): void } }
  creating: Promise<void> | null
}

/** 落盘形态 v3：会话列表 + 各会话 feed；兼容读旧版（projects：按项目单会话） */
interface ChatPersistBlob {
  version?: 3
  sessions?: Record<string, {
    projectId: string; title: string; createdAt: string; lastActiveAt: string; seq: number; items: ChatFeedItem[]
  }>
  /** 旧版遗留（按项目单会话）：hydrate 时迁移为「历史会话」 */
  projects?: Record<string, { seq: number; items: ChatFeedItem[] }>
}

export interface ChatAdvisor {
  status(args: Record<string, unknown>): Record<string, unknown>
  /** 新建一个会话并设为当前查看（归档旧活 Agent，feed 保留可回看）。引号键：避免被解析为 construct 签名 */
  'new'(args: Record<string, unknown>): Promise<Record<string, unknown>>
  send(args: Record<string, unknown>): Promise<Record<string, unknown>>
  poll(args: Record<string, unknown>): Record<string, unknown>
  cancel(args: Record<string, unknown>): Record<string, unknown>
  /** 周期落盘扫描（index.ts 的 interval effect 调用）：dirty 才写 */
  saveTick(): void
  /** 插件停止/更新时回收全部对话会话（index.ts 的 effect 调用）；回收前冲洗落盘 */
  disposeAll(): void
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

/** 创建 AIDO 对话管理器 */
export function createChatAdvisor(deps: {
  g: HostFace
  log: (m: string) => void
  logErr: (m: string) => void
  store: TaskStore
  projectPath(projectId: string): string
  presets: PresetRegistry
  linker: SessionLinker
}): ChatAdvisor {
  const { g, log, logErr, store, projectPath, presets, linker } = deps
  const metas = new Map<string, ChatMeta>()
  const feeds = new Map<string, ChatFeed>()
  /** 每项目至多一个活 Agent（新建/切换归档旧的；复活 = 重新 create） */
  const live = new Map<string, ChatLive>()
  /** DSH 会话 id → 元会话 id（一个元会话复活多次会对应多个 DSH 会话 id） */
  const metaIdByDshSession = new Map<string, string>()
  /** tool/call → { name, args } 的配对缓存（tool/result 的官方 presentResult 需要回查 call 参数） */
  const recentCalls = new Map<string, { name: string; args: unknown }>()
  let createSeq = 0

  const now = (): string => new Date().toISOString()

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
          }
        }
        const target = await fsService!.resolve(CHAT_STORE_PATH)
        await fsService!.writeText(target, JSON.stringify({ version: 3, sessions } satisfies ChatPersistBlob))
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

  /** 确保元会话背后有活 Agent（cwd=项目路径，挂预设作研究工具载体 + 规划师组合，钉当前模型选择） */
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
    const selection = readModelSelection(g)
    const dshSessionId = `${CHAT_SESSION_PREFIX}${projectId}-${++createSeq}-${uuid().slice(0, 8)}`
    const presetId = await presets.resolveWorkerPreset(project.presetId ?? presets.defaultId)
    const feed = feedOf(metaId)
    // 占位条目：handle/creating 字段在创建落定时原地填充；并发请求 await creating 去重
    const pending: ChatLive = {
      metaId, dshSessionId,
      handle: { dispose() { /* 创建完成前无真实句柄 */ }, agent: { followup() { /* 创建完成前不可用 */ } } },
      creating: null,
    }
    const creating = (async () => {
      if (g.agents === undefined) throw Object.assign(new Error('agents service unavailable'), { code: 'CHAT_UNAVAILABLE' })
      if (selection === undefined) throw Object.assign(new Error('no host model selection'), { code: 'CHAT_UNAVAILABLE' })
      const handle = await g.agents.create({
        sessionId: dshSessionId,
        meta: { cwd, agentPreset: presetId },
        agentOptions: { provider: selection.provider, model: selection.model },
        setup: async (agentCtx: PlannerAgentCtx) => {
          // 预设提供研究工具面（read/glob/grep/web…）；失败只记日志（无预设时助手仍可规划）
          try {
            if (g.agentPresets !== undefined) await g.agentPresets.mount(agentCtx, presetId)
          } catch (e) {
            logErr(`taskboard: chat preset mount failed ${messageOf(e)}`)
          }
          installModelSelection(agentCtx, { current: selection })
          // 规划助手组合：complete 规划师人设 + 执行工具围栏 + AIDO 看板定位注入。
          // board 闭包每次模型步重算（store 是活数据）；轻量指针 + 明细走 taskboard_list/get 接口。
          composePlanner(agentCtx, {
            cwd, log, logErr,
            board: () => renderBoardContext({ store, projectId }),
          })
        },
      }) as ChatLive['handle']
      // 会话挂进 cwd 对应的工作区分组 + 固定标题（都只记日志，不影响主流程）
      linker.attachWorkerSession(dshSessionId, cwd)
      try {
        const titleService = g.sessionTitle
        const session = (handle as { agent?: { session?: unknown } }).agent?.session
        if (titleService?.rename !== undefined && session !== undefined && session !== null) {
          titleService.rename(session, `AIDO 规划助手 · ${project.name}`)
        }
      } catch { /* 命名失败不影响会话 */ }
      log(`taskboard: planner chat session created ${dshSessionId} for project ${project.name} cwd=${cwd} preset=${presetId}`)
      pending.handle = handle
      metaIdByDshSession.set(dshSessionId, metaId)
      push(metaId, { kind: 'notice', text: `AIDO 规划助手已就绪 · 只研究不执行 · 看板数据已实时注入 · 工作目录 ${cwd}` })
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
    logErr('taskboard: ctx.on unavailable; AIDO chat will send without streaming feed')
  }

  return {
    /** 会话列表 + 默认查看会话 + 忙闲（client 打开面板时问询） */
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
    },
  }
}
