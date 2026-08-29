// @vlln/dsh-plugin-better-sidebar-services 长驻服务进程管理。
// spawn（独立进程组）+ 逐行日志环形缓冲 + 状态机 + 可靠停止。
// 先例：kosho-tunnel 用 node:child_process 直接管理 frpc；本文件把同一手法泛化为服务启动器。
import { spawn, type ChildProcess } from 'node:child_process'

/** 单行日志：seq 单调递增，供客户端增量拉取（logsSince）。 */
export interface LogLine {
  seq: number
  ts: number
  stream: 'out' | 'err' | 'sys'
  text: string
}

/** 进程状态机：starting → running → (stopped 用户停止 | exited 自行退出)。 */
export type ProcStatus = 'starting' | 'running' | 'stopped' | 'exited'

/** 进程瞬时状态快照（RPC 返回给客户端渲染）。 */
export interface ProcSnapshot {
  targetId: string
  status: ProcStatus
  pid: number | null
  startedAt: number | null
  exitedAt: number | null
  exitCode: number | null
  signal: string | null
  uptimeMs: number
}

/** 一次启动的完整描述（来自 RunTarget 或自定义条目）。 */
export interface StartSpec {
  targetId: string
  command: string
  args: string[]
  cwd: string
  /** 附加环境变量（覆盖继承值；manifest 目标使用） */
  env?: Record<string, string>
}

/** 增量日志应答：lines 为 seq > since 的新增行。 */
export interface LogsResult {
  lines: LogLine[]
  lastSeq: number
  /** true = since 早于缓冲保留范围，中间有丢失（客户端应整体刷新） */
  trimmed: boolean
}

const MAX_LINES = 2000
const MAX_LOG_BYTES = 256 * 1024
const STOP_GRACE_MS = 3000
/** 剥离 ANSI 色码/光标控制，日志面板按纯文本渲染 */
const ANSI_RE = /\x1B\[[0-9;?]*[A-Za-z]|\x1B\][^\x07\x1B]*(?:\x07|\x1B\\)/g

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/** 从未启动过的目标的空快照（RPC 对未知 targetId 统一回它，而非报错）。 */
export function idleSnapshot(targetId: string): ProcSnapshot {
  return {
    targetId,
    status: 'stopped',
    pid: null,
    startedAt: null,
    exitedAt: null,
    exitCode: null,
    signal: null,
    uptimeMs: 0,
  }
}

/** 单个目标进程：spawn → 逐行收集 → 停止（SIGTERM 进程组 → 宽限 → SIGKILL）。 */
class TargetProcess {
  private child: ChildProcess | null = null
  private status: ProcStatus = 'stopped'
  private pid: number | null = null
  private startedAt: number | null = null
  private exitedAt: number | null = null
  private exitCode: number | null = null
  private signalName: string | null = null
  private userStop = false
  private readonly partial: Record<'out' | 'err', string> = { out: '', err: '' }
  private lines: LogLine[] = []
  private logBytes = 0
  private nextSeq = 1
  private exitWaiters: Array<() => void> = []

  constructor(readonly targetId: string) {}

  get running(): boolean {
    return this.status === 'starting' || this.status === 'running'
  }

  snapshot(): ProcSnapshot {
    return {
      targetId: this.targetId,
      status: this.status,
      pid: this.pid,
      startedAt: this.startedAt,
      exitedAt: this.exitedAt,
      exitCode: this.exitCode,
      signal: this.signalName,
      uptimeMs: this.status === 'running' && this.startedAt !== null ? Date.now() - this.startedAt : 0,
    }
  }

  /** 启动目标：继承宿主环境变量并强制关闭颜色（FORCE_COLOR=0），返回 starting/running 快照；重复启动抛错。 */
  start(spec: StartSpec): ProcSnapshot {
    if (this.running) throw new Error('已在运行中')
    this.userStop = false
    this.status = 'starting'
    this.exitCode = null
    this.signalName = null
    this.exitedAt = null

    let child: ChildProcess
    try {
      child = spawn(spec.command, spec.args, {
        cwd: spec.cwd,
        env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', ...(spec.env ?? {}) },
        stdio: ['ignore', 'pipe', 'pipe'],
        // 独立进程组：停止时 kill(-pid) 可靠端掉 npm/pnpm/maven 拉起的整棵子进程树
        detached: true,
      })
    } catch (e) {
      this.status = 'exited'
      this.append('sys', `启动失败: ${errMsg(e)}`)
      throw new Error(`启动失败: ${errMsg(e)}`)
    }

    this.child = child
    this.pid = typeof child.pid === 'number' ? child.pid : null
    if (this.pid !== null) {
      this.status = 'running'
      this.startedAt = Date.now()
    }
    this.append('sys', `$ ${[spec.command, ...spec.args].join(' ')}   (cwd: ${spec.cwd})`)

    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => this.pushStream('out', chunk))
    child.stderr?.on('data', (chunk: string) => this.pushStream('err', chunk))
    child.on('error', (e: Error) => {
      // spawn ENOENT 等派生失败（异步到达）
      this.append('sys', `进程错误: ${e.message}`)
      if (this.status === 'starting') this.finish(null, null)
    })
    child.on('close', (code, signal) => this.finish(code, signal))
    return this.snapshot()
  }

  private finish(code: number | null, signal: NodeJS.Signals | null): void {
    this.flushPartial()
    this.status = this.userStop ? 'stopped' : 'exited'
    this.exitCode = typeof code === 'number' ? code : null
    this.signalName = typeof signal === 'string' ? signal : null
    this.exitedAt = Date.now()
    this.pid = null
    this.child = null
    const why = this.exitCode !== null ? `code: ${this.exitCode}` : `signal: ${this.signalName ?? 'null'}`
    this.append('sys', `— 进程退出 (${why}) —`)
    for (const w of this.exitWaiters.splice(0)) w()
  }

  private pushStream(stream: 'out' | 'err', chunk: string): void {
    this.partial[stream] += chunk
    let idx = this.partial[stream].indexOf('\n')
    while (idx >= 0) {
      const line = this.partial[stream].slice(0, idx).replace(/\r$/, '')
      this.partial[stream] = this.partial[stream].slice(idx + 1)
      if (line) this.append(stream, line)
      idx = this.partial[stream].indexOf('\n')
    }
    // 防御：异常长的无换行输出直接落一行，避免 partial 无界增长
    if (this.partial[stream].length > 64 * 1024) {
      this.append(stream, this.partial[stream])
      this.partial[stream] = ''
    }
  }

  private flushPartial(): void {
    for (const s of ['out', 'err'] as const) {
      const rest = this.partial[s].replace(/\r$/, '')
      this.partial[s] = ''
      if (rest) this.append(s, rest)
    }
  }

  private append(stream: LogLine['stream'], text: string): void {
    const line: LogLine = {
      seq: this.nextSeq++,
      ts: Date.now(),
      stream,
      text: text.replace(ANSI_RE, ''),
    }
    this.lines.push(line)
    this.logBytes += line.text.length + 24
    while (this.lines.length > 1 && (this.lines.length > MAX_LINES || this.logBytes > MAX_LOG_BYTES)) {
      const dropped = this.lines.shift()
      if (!dropped) break
      this.logBytes -= dropped.text.length + 24
    }
  }

  /** 增量拉日志：返回 seq > since 的行；trimmed=true 表示 since 已被环形缓冲淘汰（客户端应整体刷新）。 */
  logsSince(since: number): LogsResult {
    const lastSeq = this.nextSeq - 1
    if (since >= lastSeq) return { lines: [], lastSeq, trimmed: false }
    const first = this.lines.length ? this.lines[0].seq : this.nextSeq
    const trimmed = since + 1 < first
    const out = this.lines.filter((l) => l.seq > since)
    return { lines: out, lastSeq, trimmed }
  }

  clearLogs(): void {
    this.lines = []
    this.logBytes = 0
  }

  /** 可靠停止：SIGTERM 进程组 → 宽限期（默认 3s）→ SIGKILL；返回终态快照。 */
  async stop(graceMs = STOP_GRACE_MS): Promise<ProcSnapshot> {
    if (!this.running) return this.snapshot()
    this.userStop = true
    if (!this.signalGroup('SIGTERM')) {
      this.append('sys', '— 进程已不存在 —')
      this.finish(null, null)
      return this.snapshot()
    }
    const exited = await Promise.race([
      this.waitExit(),
      new Promise<'timeout'>((resolve) => {
        const t = setTimeout(() => resolve('timeout'), graceMs)
        t.unref?.()
      }),
    ])
    if (exited === 'timeout') {
      this.append('sys', '— 停止宽限期到，SIGKILL 进程组 —')
      this.signalGroup('SIGKILL')
      await Promise.race([this.waitExit(), new Promise<void>((resolve) => {
        const t = setTimeout(() => resolve(), 2000)
        t.unref?.()
      })])
    }
    return this.snapshot()
  }

  /** 尽力而为的同步强杀（process 'exit' 钩子里只能同步调用）。 */
  forceKillSync(): void {
    if (this.pid !== null) {
      try {
        process.kill(-this.pid, 'SIGKILL')
      } catch {
        // 进程组已不在
      }
    }
    try {
      this.child?.kill('SIGKILL')
    } catch {
      // 同上
    }
  }

  private signalGroup(sig: NodeJS.Signals): boolean {
    const pid = this.pid
    if (pid === null) return false
    try {
      process.kill(-pid, sig)
      return true
    } catch {
      try {
        this.child?.kill(sig)
        return true
      } catch {
        return false
      }
    }
  }

  private waitExit(): Promise<void> {
    if (!this.running) return Promise.resolve()
    return new Promise((resolve) => {
      this.exitWaiters.push(resolve)
    })
  }
}

/** targetId → 进程。不存在记录的目标视为 stopped（idle 快照）。 */
export class ProcessManager {
  private procs = new Map<string, TargetProcess>()
  private exitHook: (() => void) | null = null

  constructor() {
    // 进程退出时的最后防线：同步 SIGKILL 全部子进程组（尽力而为）
    this.exitHook = () => {
      for (const p of this.procs.values()) p.forceKillSync()
    }
    process.on('exit', this.exitHook)
  }

  /** 启动指定目标（未记录的 targetId 自动建档）。 */
  start(spec: StartSpec): ProcSnapshot {
    let p = this.procs.get(spec.targetId)
    if (!p) {
      p = new TargetProcess(spec.targetId)
      this.procs.set(spec.targetId, p)
    }
    return p.start(spec)
  }

  /** 停止目标；未记录视为已停止（返回 idle 快照）。 */
  async stop(targetId: string): Promise<ProcSnapshot> {
    const p = this.procs.get(targetId)
    if (!p) return idleSnapshot(targetId)
    return p.stop()
  }

  /** 单目标快照；无记录返回 null（与 idleSnapshot 的「视为已停止」语义不同，调用方自辨）。 */
  statusOf(targetId: string): ProcSnapshot | null {
    const p = this.procs.get(targetId)
    return p ? p.snapshot() : null
  }

  /** 全部已记录目标的快照表（tree 载荷的 statuses 字段）。 */
  statuses(): Record<string, ProcSnapshot> {
    const out: Record<string, ProcSnapshot> = {}
    for (const [id, p] of this.procs) out[id] = p.snapshot()
    return out
  }

  /** 当前处于 starting/running 的进程数（面板头部「N 运行中」）。 */
  runningCount(): number {
    let n = 0
    for (const p of this.procs.values()) if (p.running) n++
    return n
  }

  /** 增量日志（未记录的目标回空结果而非报错）。 */
  logsSince(targetId: string, since: number): LogsResult {
    const p = this.procs.get(targetId)
    if (!p) return { lines: [], lastSeq: 0, trimmed: false }
    return p.logsSince(since)
  }

  /** 清空指定目标的日志缓冲。 */
  clearLogs(targetId: string): void {
    this.procs.get(targetId)?.clearLogs()
  }

  /** 插件卸载 / web 停止：回收全部子进程（v1 生命周期绑定 DSH，见 README「未来扩展」）。 */
  async disposeAll(): Promise<void> {
    const jobs: Array<Promise<unknown>> = []
    for (const p of this.procs.values()) {
      if (p.running) jobs.push(p.stop(800).catch(() => undefined))
    }
    await Promise.all(jobs)
    if (this.exitHook) {
      process.removeListener('exit', this.exitHook)
      this.exitHook = null
    }
  }
}
