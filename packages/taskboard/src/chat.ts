// @vlln/dsh-plugin-taskboard AIDO 规划助手（聊天面板）host half。
// 每个工作区（项目）一个常驻的真实 Agent 会话：cwd = 项目路径（读项目文件靠它自带的
// read/glob/grep 研究工具），挂载项目默认执行模式预设作为「研究工具载体」，钉住 Host 当前
// 模型选择——与自动派工 Worker（auto.ts）同一条 agents.create 链路，但生命周期归插件、
// 不随单任务消亡。
//
// 规划助手组合（DSH-20 人类反馈：对话定位是辅助规划任务，不是干活；此前直接挂 Worker 预设
// 导致系统提示是编码 Agent、还触发一堆执行弹窗）：setup 窗口内由 planner.composePlanner
// 注册 complete 规划师人设（压制预设编码提示）并逐名屏蔽执行类工具（bash/write/edit/派工/
// 弹窗提问…）——助手只研究（read/glob/grep/web）+ 起草任务（taskboard_draft/_update，
// 落 backlog 等人类审批），执行交给派工 Worker。
//
// 流式回读：订阅 session/event，把本插件创建的对话会话事件折叠成紧凑 JSON feed
// （user 气泡 / assistant 增量与成稿 / 工具调用行 / 回合忙闲），client 经 RPC 以 since 增量拉取。
// 事件契约（DSH-20 修正）：监听器收到 (session, event)，载荷在 event.data 里
// （user/message 的 data 就是消息本体；tool/call 的 data 带 callId/name/arguments）——
// 与 dsh-session 的 append 发射路径及真实持久化日志逐一核对过。
//
// 工具展示（DSH-20）：走官方 presenter 链——ctx.tools.get(name).presentCall(args)，
// 与 apiproxy 的 viewFor 完全同源；官方视图（card/title）可用就展示官方标题，
// 不可用回落工具名；tool/result 经 callId 配对后回填完成/出错状态。
//
// 持久化（DSH-20）：feed 按项目落盘 .dsh/taskboard-chat.json（dirty 才写 + dispose 冲洗），
// host 重启后恢复——面板关闭再打开、web 重启都不丢对话。
// 全部依赖可选：agents / agentDefaultModel / agentPresets / g.on / fs 缺失时对应能力降级并记日志，
// 绝不影响看板主流程。
import { uuid, messageOf } from './validate'
import { findProject } from './store'
import { CHAT_FEED_MAX, CHAT_SESSION_PREFIX, CHAT_STORE_PATH, CHAT_RECENT_CALLS_CAP } from './types'
import type { FsFace, HostFace, TaskStore, ToolDefFace } from './types'
import type { PresetRegistry } from './presets'
import type { SessionLinker } from './sessions'
import { readModelSelection, installModelSelection } from './auto'
import { composePlanner } from './planner'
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

/** 一个项目一个常驻对话会话 */
interface ChatSession {
  projectId: string
  sessionId: string
  handle: { dispose(): void; agent: { followup(message: Record<string, unknown>): void; cancel?(cause: unknown): void } }
  creating: Promise<void> | null
}

/** 落盘形态：projectId → feed 快照（seq + items 已截断到 CHAT_FEED_MAX） */
interface ChatPersistBlob {
  projects: Record<string, { seq: number; items: ChatFeedItem[] }>
}

export interface ChatAdvisor {
  status(args: Record<string, unknown>): Record<string, unknown>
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
  const sessions = new Map<string, ChatSession>()
  const projectIdBySession = new Map<string, string>()
  const feeds = new Map<string, ChatFeed>()
  /** tool/call → { name, args } 的配对缓存（tool/result 的官方 presentResult 需要回查 call 参数） */
  const recentCalls = new Map<string, { name: string; args: unknown }>()
  let createSeq = 0

  // ---- 持久化：读一次（hydrated）+ 写链串行（与 store.ts 同款姿态） ----
  const fsService: FsFace | undefined = g.get('fs') as FsFace | undefined
  let writeChain: Promise<void> = Promise.resolve()
  let dirty = false
  /** 落盘加载完成信号；写入排队在其之后，避免首写覆盖加载中的数据 */
  const hydrated: Promise<void> = fsService === undefined ? Promise.resolve() : hydrate()

  /** 启动恢复：读落盘 feed（按项目采用；本地已有内容的项目让位，防覆盖活动事件） */
  async function hydrate(): Promise<void> {
    try {
      const target = await fsService!.resolve(CHAT_STORE_PATH)
      const blob = JSON.parse(await fsService!.readText(target)) as Partial<ChatPersistBlob>
      if (blob === null || typeof blob !== 'object' || blob.projects === null || typeof blob.projects !== 'object') return
      let restored = 0
      for (const [projectId, saved] of Object.entries(blob.projects)) {
        if (saved === null || typeof saved !== 'object' || !Array.isArray(saved.items)) continue
        const items = saved.items.filter((i) => i !== null && typeof i === 'object'
          && Number.isFinite((i as { seq?: unknown }).seq) && typeof (i as { kind?: unknown }).kind === 'string')
        if (items.length === 0) continue
        const existing = feeds.get(projectId)
        // 只收养"处女" feed（本地从没发生过事件）；已有内容的（重启窗口里进了新事件）让位
        if (existing !== undefined && (existing.items.length > 0 || existing.seq > 0)) continue
        const clipped = items.slice(-CHAT_FEED_MAX) as ChatFeedItem[]
        const seq = clipped.reduce((max, i) => Math.max(max, i.seq), Number(saved.seq) || 0)
        feeds.set(projectId, { seq, items: clipped, busy: false })
        restored += 1
      }
      if (restored > 0) log(`taskboard: chat feed restored for ${restored} project(s)`)
    } catch (error) {
      // 无落盘文件（首次）或文件损坏：空 feed 起步，绝不阻断主流程
      log(`taskboard: chat feed starting empty (${messageOf(error)})`)
    }
  }

  /** 排队一次全量快照写入（writeChain 串行，且排在 hydrated 之后） */
  function persistNow(): void {
    if (fsService === undefined) return
    dirty = false
    writeChain = writeChain.then(async () => {
      await hydrated
      try {
        const projects: ChatPersistBlob['projects'] = {}
        for (const [projectId, f] of feeds) {
          if (f.items.length > 0) projects[projectId] = { seq: f.seq, items: f.items }
        }
        const target = await fsService!.resolve(CHAT_STORE_PATH)
        await fsService!.writeText(target, JSON.stringify({ projects } satisfies ChatPersistBlob))
      } catch (error) {
        logErr(`taskboard: chat feed persist failed ${messageOf(error)}`)
      }
    })
  }

  const feedOf = (projectId: string): ChatFeed => {
    let f = feeds.get(projectId)
    if (f === undefined) {
      f = { seq: 0, items: [], busy: false }
      feeds.set(projectId, f)
    }
    return f
  }

  const push = (projectId: string, item: ChatFeedInput): void => {
    const f = feedOf(projectId)
    f.items.push({ ...item, seq: ++f.seq } as ChatFeedItem)
    if (f.items.length > CHAT_FEED_MAX) f.items.splice(0, f.items.length - CHAT_FEED_MAX)
    dirty = true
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

  // ---- 流式回读：session/event → feed（只认本插件创建的对话会话） ----
  if (typeof g.on === 'function') {
    g.effect(() => g.on!('session/event', (...args: never[]) => {
      const session = args[0] as { id?: unknown } | undefined
      const event = args[1] as { type?: string; [k: string]: unknown } | undefined
      if (session === undefined || event === undefined || typeof session.id !== 'string') return
      const projectId = projectIdBySession.get(session.id)
      if (projectId === undefined) return
      // 载荷契约：事件形状是 { type, seq, time, data }，业务字段全部在 data 里（DSH-20 修正）
      const d = payloadOf(event)
      switch (event.type) {
        case 'user/message': {
          const text = textOf(d.content)
          if (text !== '') push(projectId, { kind: 'user', text })
          break
        }
        case 'assistant/chunk': {
          const chunk = d.chunk as { type?: string; text?: string } | undefined
          if (chunk?.type === 'text-delta' && typeof chunk.text === 'string' && chunk.text !== '') {
            push(projectId, { kind: 'delta', text: chunk.text })
          }
          break
        }
        case 'assistant/message': {
          const message = d.message as { content?: unknown } | undefined
          const text = textOf(message?.content)
          // 空成稿（纯 reasoning/tool-call 的中间步）不推送，避免客户端清掉还在流式的文本
          if (text !== '') push(projectId, { kind: 'assistant', text })
          break
        }
        case 'tool/call': {
          const name = typeof d.name === 'string' && d.name !== '' ? d.name : 'tool'
          const callId = typeof d.callId === 'string' ? d.callId : ''
          rememberCall(callId, name, d.arguments)
          const view = officialCallView(name, d.arguments)
          const title = typeof view?.title === 'string' && view.title !== '' ? view.title : name
          push(projectId, view !== undefined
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
          push(projectId, {
            kind: 'toolend', callId, name: call?.name, error,
            ...(typeof view?.title === 'string' && view.title !== '' ? { title: view.title } : {}),
          })
          break
        }
        case 'turn/start':
          feedOf(projectId).busy = true
          dirty = true
          push(projectId, { kind: 'turn', phase: 'start' })
          break
        case 'turn/end':
          feedOf(projectId).busy = false
          dirty = true
          push(projectId, { kind: 'turn', phase: 'end' })
          break
        default:
          break
      }
    }), 'taskboard: chat session/event feed')
  } else {
    logErr('taskboard: ctx.on unavailable; AIDO chat will send without streaming feed')
  }

  /** 确保项目的规划会话存在（懒创建：cwd=项目路径，挂预设作研究工具载体 + 规划师组合，钉当前模型选择） */
  async function ensureSession(projectId: string): Promise<ChatSession> {
    const existing = sessions.get(projectId)
    if (existing !== undefined) {
      // 并发去重：创建中的占位条目等它落定，不要叠开第二个会话
      if (existing.creating !== null) await existing.creating
      return sessions.get(projectId)!
    }
    const cwd = projectPath(projectId)
    const project = findProject(store, projectId)
    const selection = readModelSelection(g)
    const sessionId = `${CHAT_SESSION_PREFIX}${projectId}-${++createSeq}-${uuid().slice(0, 8)}`
    const presetId = await presets.resolveWorkerPreset(project.presetId ?? presets.defaultId)
    const feed = feedOf(projectId)
    // 占位条目：handle/creating 字段在创建落定时原地填充；并发请求 await creating 去重
    const pending: ChatSession = {
      projectId, sessionId,
      handle: { dispose() { /* 创建完成前无真实句柄 */ }, agent: { followup() { /* 创建完成前不可用 */ } } },
      creating: null,
    }
    const creating = (async () => {
      if (g.agents === undefined) throw Object.assign(new Error('agents service unavailable'), { code: 'CHAT_UNAVAILABLE' })
      if (selection === undefined) throw Object.assign(new Error('no host model selection'), { code: 'CHAT_UNAVAILABLE' })
      const handle = await g.agents.create({
        sessionId,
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
          // 规划助手组合：complete 规划师人设 + 执行工具围栏（DSH-20 核心修复；软降级不炸创建）
          composePlanner(agentCtx, { cwd, log, logErr })
        },
      }) as ChatSession['handle']
      // 会话挂进 cwd 对应的工作区分组 + 固定标题（都只记日志，不影响主流程）
      linker.attachWorkerSession(sessionId, cwd)
      try {
        const titleService = g.sessionTitle
        const session = (handle as { agent?: { session?: unknown } }).agent?.session
        if (titleService?.rename !== undefined && session !== undefined && session !== null) {
          titleService.rename(session, `AIDO 规划助手 · ${project.name}`)
        }
      } catch { /* 命名失败不影响会话 */ }
      log(`taskboard: planner chat session created ${sessionId} for project ${project.name} cwd=${cwd} preset=${presetId}`)
      pending.handle = handle
      projectIdBySession.set(sessionId, projectId)
      push(projectId, { kind: 'notice', text: `AIDO 规划助手已就绪 · 只研究不执行 · 工作目录 ${cwd}` })
      feed.busy = false
    })()
    pending.creating = creating
    sessions.set(projectId, pending)
    creating.catch(() => { if (sessions.get(projectId) === pending) sessions.delete(projectId) })
    await creating
    // 创建落定：复位 creating（null = 已就绪），disposeAll 走同步回收分支
    if (sessions.get(projectId) === pending) pending.creating = null
    return sessions.get(projectId)!
  }

  return {
    /** 会话忙闲与就绪状态（client 打开面板时问询） */
    status(args) {
      const projectId = typeof args.projectId === 'string' ? args.projectId : ''
      const chat = sessions.get(projectId)
      const f = feeds.get(projectId)
      return {
        ready: chat !== undefined,
        busy: f?.busy === true,
        sessionId: chat?.sessionId ?? null,
      }
    },

    /** 发送一条人类消息（懒创建会话；返回前消息已进入会话 inbox） */
    async send(args) {
      const projectId = typeof args.projectId === 'string' ? args.projectId : ''
      const text = typeof args.text === 'string' ? args.text.trim() : ''
      if (projectId === '') throw Object.assign(new Error('projectId required'), { code: 'TASK_INVALID_INPUT' })
      if (text === '') throw Object.assign(new Error('text required'), { code: 'TASK_INVALID_INPUT' })
      findProject(store, projectId) // 项目必须存在
      const chat = await ensureSession(projectId)
      chat.handle.agent.followup({
        id: uuid(),
        role: 'user',
        content: [{ type: 'text', text }],
        source: { kind: 'user' },
      })
      return { ok: true, sessionId: chat.sessionId }
    },

    /** 增量拉取 feed（client 每 ~1.2s 轮询一次） */
    poll(args) {
      const projectId = typeof args.projectId === 'string' ? args.projectId : ''
      const since = typeof args.since === 'number' && Number.isFinite(args.since) ? args.since : 0
      const f = feeds.get(projectId)
      return {
        items: f !== undefined ? f.items.filter((i) => i.seq > since) : [],
        busy: f?.busy === true,
      }
    },

    /** 打断当前回合（人类点「停止」） */
    cancel(args) {
      const projectId = typeof args.projectId === 'string' ? args.projectId : ''
      const chat = sessions.get(projectId)
      if (chat === undefined) return { ok: false }
      try {
        chat.handle.agent.cancel?.({ kind: 'user' })
        return { ok: true }
      } catch (e) {
        logErr(`taskboard: chat cancel failed ${messageOf(e)}`)
        return { ok: false }
      }
    },

    /** 周期落盘扫描：自上次写入以来 feed 有变化才写（叠住 delta 突发） */
    saveTick() {
      if (!dirty) return
      persistNow()
    },

    /** 插件停止时回收全部对话会话（含仍在创建中的：等落定后 dispose 同一条目）；回收前冲洗落盘 */
    disposeAll() {
      if (dirty) persistNow()
      for (const chat of sessions.values()) {
        if (chat.creating !== null) {
          chat.creating.then(() => { try { chat.handle.dispose() } catch { /* 已被并发清理 */ } }).catch(() => {})
          continue
        }
        try { chat.handle.dispose() } catch (e) { logErr(`taskboard: chat dispose failed ${String(e)}`) }
      }
      sessions.clear()
      projectIdBySession.clear()
      recentCalls.clear()
    },
  }
}
