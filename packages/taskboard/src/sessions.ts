// @vlln/dsh-plugin-taskboard Worker 会话关联层（DSH-10）。
// 三个职责，全部围绕「自动派工产生的会话在 DeepSeekHarness 侧的可见性」：
// 1. 标题规则（buildSessionTitle）：`<任务编号> <任务标题>`，UTF-8 字节安全截断（含代理对），
//    上限对齐部署配置 dsh-base session-title maxTitleBytes=80 —— Worker 会话不再显示工作组名。
// 2. 工作区挂载（attachWorkerSession）：spawn 后把会话 attach 到 cwd 对应的 DSH 工作区分组
//    （workspaceRegistry.resolveByPath → attachSession），不再落「未分组」。
// 3. 历史回填（backfillWorkerSessions）：启动时扫 sessionPersistence 头清单，把历史上所有
//    taskboard-auto-* 会话按其 cwd 补挂到对应工作区（attach 幂等，已挂载不产生写入）。
// 全部依赖均为可选服务：缺失或单条失败只记日志，绝不影响派工主流程。
import { AUTO_CLAIM_PREFIX } from './types'
import { messageOf } from './validate'
import type { HostFace, Task } from './types'

/** 部署配置 dsh-base session-title：maxTitleBytes=80（rename 超限会被拒绝，这里先截到位） */
const MAX_TITLE_BYTES = 80
const ELLIPSIS = '…'

/** UTF-8 字节数（代理对按 4 计、不重复计数） */
export function utf8Len(s: string): number {
  let n = 0
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++; continue }
    n += c < 0x80 ? 1 : (c < 0x800 ? 2 : 3)
  }
  return n
}

/**
 * 会话标题规则：`<任务编号> <任务标题>`（例：`DSH-10 优化会话`）。
 * 标题部分按 UTF-8 字节预算在码点边界截断，超出补省略号；整体不超过 MAX_TITLE_BYTES。
 */
export function buildSessionTitle(task: Pick<Task, 'identifier' | 'title'>): string {
  const prefix = `${task.identifier} `
  const raw = (task.title ?? '').trim()
  const budget = MAX_TITLE_BYTES - utf8Len(prefix) - utf8Len(ELLIPSIS)
  if (budget <= 0) return prefix
  let out = ''
  let i = 0
  let truncated = false
  while (i < raw.length) {
    const ch = String.fromCodePoint(raw.codePointAt(i)!)
    if (utf8Len(out) + utf8Len(ch) > budget) { truncated = true; break }
    out += ch
    i += ch.length
  }
  if (truncated || (raw !== '' && out !== raw)) return prefix + out + ELLIPSIS
  // 标题为空（或全空白）时去掉编号后的分隔空格，避免尾随空白
  return out === '' ? task.identifier : prefix + out
}

export interface SessionLinker {
  /** 把会话挂进 cwd 对应的工作区分组（可选服务缺失/路径未注册/校验不符时只记日志） */
  attachWorkerSession(sessionId: string, cwd: string): void
  /** 按任务内容命名 Worker 会话（sessionTitle.rename，user 源会钉住标题、停用自动生成） */
  nameWorkerSession(handle: { agent?: { session?: unknown } }, task: Task): void
  /** 启动回填：把历史 taskboard-auto-* 会话按 cwd 补挂到对应工作区，返回补挂数量 */
  backfillWorkerSessions(): Promise<number>
}

/** sessionPersistence.list() 头信息的最小读取面 */
interface SessionHeader { id?: unknown; cwd?: unknown }

/** 创建会话关联层（三个职责互不依赖，均为可选服务，失败只记日志） */
export function createSessionLinker(deps: { g: HostFace; log: (m: string) => void; logErr: (m: string) => void }): SessionLinker {
  const { g, log, logErr } = deps
  // 回填去重：同一会话只尝试一次，避免重复日志与重复 realpath 校验
  const backfilled = new Set<string>()

  function attachWorkerSession(sessionId: string, cwd: string): void {
    const registry = g.workspaceRegistry
    if (registry?.resolveByPath === undefined) return
    registry.resolveByPath(cwd).then((ws) => {
      if (ws === undefined || ws === null) return
      return ws.attachSession(sessionId).then(() => {
        log(`taskboard: session ${sessionId} attached to workspace ${cwd}`)
      })
    }).catch((e: unknown) => {
      // 常见：路径未注册/realpath 不一致/会话头尚未可见 —— 只记日志，等启动回填兜底
      logErr(`taskboard: attach session ${sessionId} to ${cwd} failed ${messageOf(e)}`)
    })
  }

  function nameWorkerSession(handle: { agent?: { session?: unknown } }, task: Task): void {
    const titleService = g.sessionTitle
    const session = handle.agent?.session
    if (titleService?.rename === undefined || session === undefined || session === null) return
    try {
      titleService.rename(session, buildSessionTitle(task))
    } catch (e) {
      logErr(`taskboard: rename session for ${task.identifier} failed ${messageOf(e)}`)
    }
  }

  async function backfillWorkerSessions(): Promise<number> {
    const persistence = g.sessionPersistence
    const registry = g.workspaceRegistry
    if (persistence?.list === undefined || registry?.resolveByPath === undefined) return 0
    let headers: SessionHeader[]
    try {
      headers = await persistence.list()
    } catch (e) {
      logErr(`taskboard: session backfill list failed ${messageOf(e)}`)
      return 0
    }
    let attached = 0
    for (const header of headers) {
      const sessionId = typeof header?.id === 'string' ? header.id : ''
      const cwd = typeof header?.cwd === 'string' ? header.cwd : ''
      if (sessionId === '' || !sessionId.startsWith(AUTO_CLAIM_PREFIX) || cwd === '') continue
      if (backfilled.has(sessionId)) continue
      backfilled.add(sessionId)
      try {
        const ws = await registry.resolveByPath(cwd)
        if (ws === undefined || ws === null) continue
        await ws.attachSession(sessionId)
        attached++
      } catch (e) {
        logErr(`taskboard: backfill session ${sessionId} → ${cwd} failed ${messageOf(e)}`)
      }
    }
    return attached
  }

  return { attachWorkerSession, nameWorkerSession, backfillWorkerSessions }
}
