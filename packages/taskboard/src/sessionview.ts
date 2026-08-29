// @vlln/dsh-plugin-taskboard 会话查看层（DSH-15）。
// 背景：Worker 会话随回合结束被 dispose，host 会把它从活动清单移除并推给浏览器删除；
// 核心的全量 session.list 本可把已结束会话作为「冷会话」合并回来（带 cwd 的都可以），
// 但浏览器只在重载/重连时才拉全量；历史遗留的无 cwd 会话更被 session.list 永久过滤。
// 本模块给看板补上三条通道，全部只读、全部可选依赖（缺失只记日志，绝不影响派工）：
// 1. isLive —— 活动会话服务里有 id = 会话仍在运行（详情抽屉显示 运行中/已结束）。
// 2. noteEnded/recentlyEnded —— Worker 回合结束（dispose）后短周期登记，看板轮询到即
//    刷新浏览器会话基线，让已结束会话立刻回到侧栏工作区分组。
// 3. sessionInfo/transcript —— 经 sessionPersistence 读任意已结束会话（含无 cwd 的历史
//    会话），给出「能否在主界面打开」与内置回放的纯文本事件流。
import { fail } from './validate'
import type { HostFace, TaskStore } from './types'

/** 回放事件条目（k = 说话方/种类；text/name/args 按种类取用） */
export interface TranscriptEntry {
  k: 'user' | 'assistant' | 'tool' | 'tool-result'
  text?: string
  name?: string
  args?: string
}

/** taskboard.session.view 的返回：found=会话存在；running=运行中；openable=主界面可打开（有 cwd） */
export interface SessionInfo { found: boolean; running: boolean; openable: boolean }

/** taskboard.session.transcript 的返回 */
export interface TranscriptData { found: boolean; running: boolean; entries: TranscriptEntry[] }

export interface SessionView {
  /** 会话是否仍在运行（活动会话服务可查到） */
  isLive(sessionId: string): boolean
  /** Worker 回合结束（dispose）后登记 */
  noteEnded(sessionId: string): void
  /** 最近结束的会话 id（短周期窗口内，供看板轮询触发浏览器基线刷新） */
  recentlyEnded(): string[]
  /** 会话 id 是否属于看板任务（查询面仅开放任务关联的会话） */
  owns(sessionId: string): boolean
  /** 会话存在性/运行态/可打开性 */
  sessionInfo(sessionId: string): Promise<SessionInfo>
  /** 会话回放事件流（裁剪后的小型视图） */
  transcript(sessionId: string): Promise<TranscriptData>
}

/** 回放条目与文本上限（响应体控制在数百 KB 内） */
const MAX_ENTRIES = 300
const MAX_TEXT = 1600
const MAX_ARGS = 240
/** 结束登记的保留窗口与容量 */
const ENDED_WINDOW_MS = 120_000
const ENDED_CAP = 64

/** 超长文本截断（补省略号） */
function clamp(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) + '…' : text
}

/** 取 content 数组里全部 text 部分拼接（无则 ''） */
function joinTextParts(content: unknown): string {
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const part of content) {
    if (part !== null && typeof part === 'object' && (part as { type?: unknown }).type === 'text') {
      const text = (part as { text?: unknown }).text
      if (typeof text === 'string' && text !== '') parts.push(text)
    }
  }
  return parts.join('\n')
}

/**
 * 纯函数：把持久化事件流裁剪成回放条目（只保留 user/assistant 消息与工具调用/结果，
 * 跳过 chunk 级噪声；超过 MAX_ENTRIES 只保留最近的）。
 */
export function shapeTranscript(events: unknown[]): TranscriptEntry[] {
  const out: TranscriptEntry[] = []
  for (const event of events) {
    if (event === null || typeof event !== 'object') continue
    const type = (event as { type?: unknown }).type
    const data = (event as { data?: unknown }).data
    if (data === null || typeof data !== 'object') continue
    const d = data as Record<string, unknown>
    if (type === 'user/message') {
      const text = clamp(joinTextParts(d.content), MAX_TEXT)
      if (text !== '') out.push({ k: 'user', text })
    } else if (type === 'assistant/message') {
      // message.content 里的 reasoning/tool-call 部分跳过：前者冗长，后者有独立的 tool/call 事件
      const message = d.message
      const text = message !== null && typeof message === 'object'
        ? clamp(joinTextParts((message as Record<string, unknown>).content), MAX_TEXT)
        : ''
      if (text !== '') out.push({ k: 'assistant', text })
    } else if (type === 'tool/call') {
      const name = typeof d.name === 'string' ? d.name : 'tool'
      const args = typeof d.arguments === 'string' ? clamp(d.arguments, MAX_ARGS) : ''
      out.push({ k: 'tool', name, args })
    } else if (type === 'tool/result') {
      const message = d.message
      const content = message !== null && typeof message === 'object'
        ? (message as Record<string, unknown>).content
        : undefined
      if (!Array.isArray(content)) continue
      const parts: string[] = []
      for (const block of content) {
        if (block === null || typeof block !== 'object') continue
        const inner = (block as { content?: unknown }).content
        const text = joinTextParts(inner)
        if (text !== '') parts.push(text)
      }
      if (parts.length > 0) out.push({ k: 'tool-result', text: clamp(parts.join('\n'), MAX_TEXT) })
    }
  }
  return out.length > MAX_ENTRIES ? out.slice(out.length - MAX_ENTRIES) : out
}

/** 创建会话查看层（ended 登记只存内存，重启即清空——回放/存活判断始终以 host 服务为准） */
export function createSessionView(deps: {
  g: HostFace
  logErr: (m: string) => void
  store: TaskStore
}): SessionView {
  const { g, logErr, store } = deps
  // 结束登记环形窗口：push 最新、超容量裁最旧，recentlyEnded 按时间窗过滤
  const ended: Array<{ id: string; at: number }> = []

  function isLive(sessionId: string): boolean {
    // Cordis 契约：未声明 inject 的服务必须经 ctx.get 读取（返回 undefined = 服务不存在）。
    // 属性访问 g.sessions 会在真实运行时抛 `cannot get property "sessions" without inject`，
    // 被 RPC guard 包成 ok:false → 所有带 sessionId 的任务详情打不开（线上事故，勿改回属性访问）。
    const sessions = g.get('sessions') as HostFace['sessions'] | undefined
    if (sessions?.list === undefined) return false
    try {
      return sessions.list().some((session) => String(session?.id) === sessionId)
    } catch {
      return false
    }
  }

  function noteEnded(sessionId: string): void {
    const now = Date.now()
    // 去重：同一会话只保留最新一条登记
    for (let i = ended.length - 1; i >= 0; i--) {
      if (ended[i].id === sessionId) ended.splice(i, 1)
    }
    ended.push({ id: sessionId, at: now })
    if (ended.length > ENDED_CAP) ended.splice(0, ended.length - ENDED_CAP)
  }

  function recentlyEnded(): string[] {
    const cutoff = Date.now() - ENDED_WINDOW_MS
    const out: string[] = []
    for (let i = ended.length - 1; i >= 0; i--) {
      if (ended[i].at < cutoff) break
      if (!out.includes(ended[i].id)) out.push(ended[i].id)
    }
    return out
  }

  function owns(sessionId: string): boolean {
    return store.tasks.some((t) => t.sessionId === sessionId)
  }

  /** 断言会话属于看板任务（查询面不开放无关会话） */
  function assertOwned(sessionId: string): void {
    if (!owns(sessionId)) fail('TASK_NOT_FOUND', `session ${sessionId} is not linked to any taskboard task`)
  }

  async function sessionInfo(sessionId: string): Promise<SessionInfo> {
    assertOwned(sessionId)
    const running = isLive(sessionId)
    let persisted = false
    let openable = false
    const persistence = g.sessionPersistence
    if (persistence?.list !== undefined) {
      try {
        const headers = await persistence.list()
        for (const header of headers) {
          if (typeof header?.id !== 'string' || header.id !== sessionId) continue
          persisted = true
          // 有 cwd 的冷会话可被核心 session.list 收录并随基线刷新回到主界面；无 cwd 只能走回放
          openable = typeof header.cwd === 'string' && header.cwd !== ''
          break
        }
      } catch (e) {
        logErr(`taskboard: session info list failed ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    return { found: running || persisted, running, openable }
  }

  async function transcript(sessionId: string): Promise<TranscriptData> {
    assertOwned(sessionId)
    const persistence = g.sessionPersistence
    if (persistence?.inspect === undefined) {
      return { found: false, running: isLive(sessionId), entries: [] }
    }
    try {
      const inspected = await persistence.inspect(sessionId)
      const events = Array.isArray(inspected?.events) ? inspected.events : []
      return { found: true, running: isLive(sessionId), entries: shapeTranscript(events) }
    } catch (e) {
      // 未持久化/已被清理 → found:false，客户端据此提示「会话不存在」
      logErr(`taskboard: session transcript ${sessionId} failed ${e instanceof Error ? e.message : String(e)}`)
      return { found: false, running: isLive(sessionId), entries: [] }
    }
  }

  return { isLive, noteEnded, recentlyEnded, owns, sessionInfo, transcript }
}
