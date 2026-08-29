// @vlln/dsh-plugin-better-sidebar-services 浏览器 half（构建前源码）。
// 契约：TS 模块命名导出 name / inject / apply；由 scripts/build.mjs 打包为
// .dsh-plugin/client.js（__ModuleLoader__.load 包装）。react / react/jsx-runtime 是 seed word。
//
// UI 形态：better-sidebar 侧栏页签（services:panel，single 实例）——
// 树形服务快捷方式（根目录 → 项目 → 启动目标，忽略依赖包）+ 一键启停 + 实时日志查看。
// better-sidebar 未安装时优雅降级：页签不出现，RPC（/services/api/rpc）仍可用。
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'

export const name = '@vlln/dsh-plugin-better-sidebar-services'

export const inject = ['timer']

// ---------- 结构类型（收敛运行时真实用到的最小面，见 docs/bundle-contract.md 类型缺口说明） ----------
interface TabProps {
  visible?: boolean
  /** better-sidebar 的会话作用域：cwd = 当前会话工作区（自动扫描根的来源） */
  scope?: { sessionId?: string; cwd?: string }
}
interface TabDescriptorFace {
  id: string
  title: string
  order?: number
  single?: boolean
  icon?: (size: number) => unknown
  component: (props: TabProps) => unknown
}
interface BetterSidebarFace {
  registerTab(descriptor: TabDescriptorFace): () => void
}
interface TimerFace {
  interval(fn: () => void, ms: number): () => void
}

interface LogLine {
  seq: number
  ts: number
  stream: 'out' | 'err' | 'sys'
  text: string
}
type ProcStatus = 'starting' | 'running' | 'stopped' | 'exited'
interface ProcSnapshot {
  targetId: string
  status: ProcStatus
  pid: number | null
  startedAt: number | null
  exitedAt: number | null
  exitCode: number | null
  signal: string | null
  uptimeMs: number
}
interface RunTarget {
  targetId: string
  kind: string
  projectId: string
  rootId: string
  name: string
  command: string
  args: string[]
  cwd: string
  description: string
}
interface ServiceProject {
  projectId: string
  rootId: string
  dir: string
  name: string
  kinds: string[]
  targets: RunTarget[]
  /** 项目描述文件（dsh.services.json）声明的启动组，按列出顺序逐个启动 */
  groups?: Array<{ name: string; targetIds: string[] }>
}
interface ServiceRoot {
  rootId: string
  dir: string
  name: string
  error?: string
  projects: ServiceProject[]
}
interface TreePayload {
  roots: ServiceRoot[]
  statuses: Record<string, ProcSnapshot>
  /** 本次生效的自动根（= 会话工作区），无则 null */
  workspaceRoot?: string | null
  generatedAt: number
}
interface LogsPayload {
  lines: LogLine[]
  lastSeq: number
  trimmed: boolean
}
interface CustomTarget {
  id: string
  name: string
  cwd: string
  command: string
  args: string[]
}
interface PluginConfig {
  roots: string[]
  customTargets: CustomTarget[]
}

const PLUGIN_ID = '@vlln/dsh-plugin-better-sidebar-services'

/** RPC 统一入口：POST /services/api/rpc，{ok,data} 解包；失败抛 Error（message 为服务端 error）。 */
async function rpc<T = unknown>(action: string, args?: Record<string, unknown>): Promise<T> {
  const res = await fetch('/services/api/rpc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, args: args || {} }),
  })
  const r = (await res.json()) as { ok: boolean; data?: T; error?: string }
  if (!r || !r.ok) throw new Error(r && r.error ? r.error : `RPC ${action} 失败`)
  return r.data as T
}

function msgOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function fmtTime(ts: number): string {
  const d = new Date(ts)
  const p = (n: number): string => (n < 10 ? '0' : '') + n
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function fmtUptime(snap: ProcSnapshot | undefined): string {
  if (!snap || snap.status !== 'running' || !snap.startedAt) return ''
  const s = Math.floor((Date.now() - snap.startedAt) / 1000)
  if (s < 5) return '刚刚'
  if (s < 3600) return `${Math.floor(s / 60)}m${s % 60}s`
  return `${Math.floor(s / 3600)}h${Math.floor((s % 3600) / 60)}m`
}

function shorten(p: string): string {
  if (p.length <= 44) return p
  return p.slice(0, 22) + '…' + p.slice(-20)
}

const STATUS_TEXT: Record<ProcStatus, string> = {
  starting: '启动中',
  running: '运行中',
  stopped: '已停止',
  exited: '已退出',
}

// ---------- 样式（自管 <style> 标签，静态 bundle 环境没有动态插件的 styles.insert） ----------
let styleTag: HTMLStyleElement | null = null
function insertStyle(css: string): void {
  if (typeof document === 'undefined' || !document.head) return
  styleTag = document.createElement('style')
  styleTag.setAttribute('data-plugin', PLUGIN_ID)
  styleTag.textContent = css
  document.head.appendChild(styleTag)
}

const CSS = `
.svc-panel{position:relative;display:flex;flex-direction:column;height:100%;min-height:0;font-size:12.5px;color:inherit;overflow:hidden;}
.svc-head{display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.25));flex-shrink:0;min-width:0;}
.svc-title{font-weight:600;font-size:13px;}
.svc-count{font-size:11.5px;opacity:.75;}
.svc-spacer{flex:1;}
.svc-err{color:#e05d5d;font-size:11.5px;max-width:40%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.svc-btn{display:inline-flex;align-items:center;justify-content:center;gap:4px;font-size:11.5px;padding:3px 10px;border-radius:6px;border:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.35));background:transparent;color:inherit;cursor:pointer;flex-shrink:0;}
.svc-btn:hover{border-color:var(--dsw-alias-brand-primary, #5b8def);color:var(--dsw-alias-brand-primary, #5b8def);}
.svc-btn:disabled{opacity:.5;cursor:default;}
.svc-btn.on{border-color:var(--dsw-alias-brand-primary, #5b8def);color:var(--dsw-alias-brand-primary, #5b8def);}
.svc-btn-ico{display:inline-flex;align-items:center;}
.svc-btn.svc-go{width:26px;height:22px;padding:0;display:inline-flex;align-items:center;justify-content:center;border-radius:6px;}
.svc-btn.svc-go.start:hover{border-color:#34c77b;color:#34c77b;}
.svc-btn.svc-go.stop:hover{border-color:#e05d5d;color:#e05d5d;}
.svc-tree{flex:1 1 auto;overflow-y:auto;min-height:0;padding:4px 0 12px;}
.svc-empty{padding:24px 16px;text-align:center;opacity:.6;}
.svc-root{margin-top:6px;}
.svc-root-head{display:flex;align-items:center;gap:6px;padding:4px 12px;cursor:pointer;user-select:none;font-weight:600;}
.svc-root-head:hover{background:var(--dsw-alias-bg-layer-1, rgba(127,127,127,.08));}
.svc-caret{display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;opacity:.55;}
.svc-caret svg{transition:transform .12s ease;}
.svc-caret.closed svg{transform:rotate(-90deg);}
.svc-caret.leaf{width:10px;}
.svc-folder{display:inline-flex;align-items:center;flex-shrink:0;opacity:.75;}
.svc-root-name{font-size:12.5px;}
.svc-root-path{font-size:11px;opacity:.55;font-weight:400;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.svc-root-err{font-size:11px;color:#e0a83c;font-weight:400;}
.svc-proj{display:flex;align-items:center;gap:6px;padding:5px 12px 3px 28px;font-size:11.5px;opacity:.9;min-width:0;}
.svc-proj .svc-spacer{flex:1;}
.svc-btn.svc-group{font-size:10.5px;padding:2px 7px;gap:3px;opacity:.9;}
.svc-proj.clickable{cursor:pointer;user-select:none;border-radius:6px;}
.svc-proj.clickable:hover{background:var(--dsw-alias-bg-layer-1, rgba(127,127,127,.08));}
.svc-kind{font-size:10px;padding:1px 6px;border-radius:4px;border:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.35));opacity:.85;flex-shrink:0;}
.svc-target{display:flex;align-items:center;gap:7px;padding:4px 12px 4px 54px;cursor:pointer;min-width:0;}
.svc-target:hover{background:var(--dsw-alias-bg-layer-1, rgba(127,127,127,.08));}
.svc-target.sel{background:color-mix(in srgb, var(--dsw-alias-brand-primary, #5b8def) 12%, transparent);}
.svc-dot{width:8px;height:8px;border-radius:50%;flex-shrink:0;background:rgba(127,127,127,.45);}
.svc-dot.running{background:#34c77b;box-shadow:0 0 4px rgba(52,199,123,.8);}
.svc-dot.starting{background:#e0a83c;}
.svc-dot.exited{background:#e05d5d;}
.svc-target-name{font-size:12px;font-weight:500;flex-shrink:0;max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.svc-target-desc{flex:1;font-size:11px;opacity:.55;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;}
.svc-target-uptime{font-size:10.5px;opacity:.6;flex-shrink:0;}
.svc-logwrap{flex:0 0 46%;min-height:120px;display:flex;flex-direction:column;border-top:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.25));}
.svc-loghead{display:flex;align-items:center;gap:7px;padding:6px 12px;border-bottom:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.18));flex-shrink:0;min-width:0;}
.svc-logname{font-size:12px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.svc-logstate{font-size:10.5px;opacity:.7;flex-shrink:0;}
.svc-logbody{flex:1;overflow-y:auto;margin:0;padding:6px 10px;font-family:var(--dsw-alias-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);font-size:11.5px;line-height:1.55;white-space:pre-wrap;word-break:break-all;user-select:text;}
.svc-line .svc-ts{opacity:.45;margin-right:6px;}
.svc-line.err{color:#e05d5d;}
.svc-line.sys{opacity:.6;font-style:italic;}
.svc-overlay{position:absolute;inset:0;z-index:20;background:var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1, rgba(20,20,20,.92)));display:flex;flex-direction:column;}
.svc-set-head{display:flex;align-items:center;gap:8px;padding:10px 14px;border-bottom:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.25));flex-shrink:0;}
.svc-set-body{flex:1;overflow-y:auto;padding:12px 14px;display:flex;flex-direction:column;gap:14px;}
.svc-set-sec{font-size:12px;font-weight:600;margin-bottom:6px;}
.svc-row{display:flex;align-items:center;gap:8px;margin-bottom:6px;min-width:0;}
.svc-input{flex:1;min-width:0;font-size:12px;padding:4px 8px;border-radius:6px;border:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.35));background:transparent;color:inherit;}
.svc-input::placeholder{opacity:.4;}
.svc-x{border:none;background:transparent;color:inherit;opacity:.55;cursor:pointer;padding:2px 6px;flex-shrink:0;display:inline-flex;align-items:center;}
.svc-x:hover{opacity:1;color:#e05d5d;}
.svc-set-foot{display:flex;gap:8px;justify-content:flex-end;padding:10px 14px;border-top:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.25));flex-shrink:0;}
.svc-hint{font-size:11px;opacity:.55;margin-top:4px;}
`

// ---------- 图标（对齐 DSH 壳的 outline 语言：16 viewBox / 1.5 currentColor 圆头描边 / 圆角矩形；
//            几何约定参照 dsh-better-sidebar icons.tsx） ----------
type IconProps = { size?: number; className?: string }

function svgProps(size: number, className?: string): Record<string, unknown> {
  return {
    width: size,
    height: size,
    className,
    viewBox: '0 0 16 16',
    fill: 'none',
    xmlns: 'http://www.w3.org/2000/svg',
    'aria-hidden': 'true',
  }
}

/** 折叠箭头：向右 chevron，展开态由 CSS 旋转 90°（explorer 树同款交互） */
function IconChevron(props: IconProps): ReactElement {
  const s = props.size ?? 12
  return (
    <svg {...svgProps(s, props.className)}>
      <path
        d="M6 3.5 10.5 8 6 12.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** 文件夹：圆角翻盖 folder */
function IconFolder(props: IconProps): ReactElement {
  const s = props.size ?? 13
  return (
    <svg {...svgProps(s, props.className)}>
      <path
        d="M1.5 4.2c0-.94.76-1.7 1.7-1.7h2.3c.5 0 .98.22 1.3.6l.83 1c.32.38.8.6 1.3.6h3.87c.94 0 1.7.76 1.7 1.7v5.9c0 .94-.76 1.7-1.7 1.7H3.2c-.94 0-1.7-.76-1.7-1.7z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** 启动：圆角实心三角 */
function IconPlay(props: IconProps): ReactElement {
  const s = props.size ?? 12
  return (
    <svg {...svgProps(s, props.className)}>
      <path
        d="M5.1 3.4v9.2c0 .8.88 1.29 1.56.86l7.06-4.6a1.03 1.03 0 0 0 0-1.72L6.66 2.54A1.03 1.03 0 0 0 5.1 3.4z"
        fill="currentColor"
        stroke="none"
      />
    </svg>
  )
}

/** 停止：圆角实心方块（better-sidebar IconStopOutline16 同款几何） */
function IconStop(props: IconProps): ReactElement {
  const s = props.size ?? 12
  return (
    <svg {...svgProps(s, props.className)}>
      <rect x="4" y="4" width="8" height="8" rx="1.5" fill="currentColor" stroke="none" />
    </svg>
  )
}

/** 关闭：X */
function IconX(props: IconProps): ReactElement {
  const s = props.size ?? 12
  return (
    <svg {...svgProps(s, props.className)}>
      <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

/** 刷新：环形箭头 */
function IconRefresh(props: IconProps): ReactElement {
  const s = props.size ?? 12
  return (
    <svg {...svgProps(s, props.className)}>
      <path
        d="M13.2 8a5.2 5.2 0 1 1-1.52-3.68M13.2 2.6v2.9h-2.9"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** 设置：滑杆（sliders，比齿轮在 12px 下更清晰） */
function IconSliders(props: IconProps): ReactElement {
  const s = props.size ?? 12
  return (
    <svg {...svgProps(s, props.className)}>
      <path d="M2.5 5.2h11M2.5 10.8h11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="6" cy="5.2" r="1.7" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="10.5" cy="10.8" r="1.7" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  )
}

/** 清空：垃圾桶 */
function IconTrash(props: IconProps): ReactElement {
  const s = props.size ?? 12
  return (
    <svg {...svgProps(s, props.className)}>
      <path
        d="M2.75 4.4h10.5M6.3 4.4V3.1c0-.33.27-.6.6-.6h2.2c.33 0 .6.27.6.6v1.3M4.3 4.4l.5 7.9c.05.77.68 1.36 1.44 1.36h3.52c.76 0 1.39-.6 1.44-1.36l.5-7.9"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** 终端（页签图标）：better-sidebar IconTerminalOutline16 同款几何 */
function IconTerminal(props: IconProps): ReactElement {
  const s = props.size ?? 16
  return (
    <svg {...svgProps(s, props.className)}>
      <rect x="1.5" y="2.5" width="13" height="11" rx="2" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M4.5 6.25 6.75 8 4.5 9.75"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M8.5 10.4h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

// ---------- 小组件 ----------
function StatusDot(props: { snap: ProcSnapshot | undefined }): ReactElement {
  const status: ProcStatus = props.snap ? props.snap.status : 'stopped'
  return <span className={`svc-dot ${status}`} title={STATUS_TEXT[status]} />
}

function TargetRow(props: {
  target: RunTarget
  snap: ProcSnapshot | undefined
  busy: boolean
  selected: boolean
  onSelect: () => void
  onStart: () => void
  onStop: () => void
}) {
  const running = props.snap ? props.snap.status === 'running' || props.snap.status === 'starting' : false
  return (
    <div
      className={`svc-target${props.selected ? ' sel' : ''}`}
      onClick={() => props.onSelect()}
      title={`${props.target.description}\n${props.target.cwd}`}
    >
      <StatusDot snap={props.snap} />
      <span className="svc-target-name">{props.target.name}</span>
      <span className="svc-target-desc">{props.target.description}</span>
      <span className="svc-target-uptime">{fmtUptime(props.snap)}</span>
      {running ? (
        <button
          className="svc-btn svc-go stop"
          disabled={props.busy}
          title="停止"
          onClick={(e) => {
            e.stopPropagation()
            props.onStop()
          }}
        >
          <IconStop size={11} />
        </button>
      ) : (
        <button
          className="svc-btn svc-go start"
          disabled={props.busy}
          title="启动"
          onClick={(e) => {
            e.stopPropagation()
            props.onStart()
          }}
        >
          <IconPlay size={11} />
        </button>
      )}
    </div>
  )
}

// ---------- 日志面板：选中目标的增量日志尾 ----------
function LogPane(props: {
  target: RunTarget
  snap: ProcSnapshot | undefined
  visible: boolean
  timer: TimerFace
  onClose: () => void
}) {
  const { target, snap, visible, timer, onClose } = props
  const [lines, setLines] = useState<LogLine[]>([])
  const [autoscroll, setAutoscroll] = useState(true)
  const [paused, setPaused] = useState(false)
  const sinceRef = useRef(0)
  const boxRef = useRef<HTMLPreElement | null>(null)

  useEffect(() => {
    // 切换目标：清空视图，从最新开始
    sinceRef.current = 0
    setLines([])
    setPaused(false)
  }, [target.targetId])

  useEffect(() => {
    if (!visible || paused) return
    let alive = true
    const tick = (): void => {
      void rpc<LogsPayload>('logs', { targetId: target.targetId, since: sinceRef.current })
        .then((r) => {
          if (!alive) return
          sinceRef.current = r.lastSeq
          if (r.lines.length) {
            setLines((prev) => {
              const next = [...prev, ...r.lines]
              return next.length > 3000 ? next.slice(next.length - 3000) : next
            })
          }
        })
        .catch(() => {
          /* 静默：下一轮重试 */
        })
    }
    tick()
    const stop = timer.interval(tick, 1000)
    return () => {
      alive = false
      stop()
    }
  }, [target.targetId, visible, paused, timer])

  useEffect(() => {
    if (autoscroll && boxRef.current) boxRef.current.scrollTop = boxRef.current.scrollHeight
  }, [lines, autoscroll])

  const statusText = snap ? STATUS_TEXT[snap.status] : '已停止'
  const detail = snap && snap.status === 'exited' && snap.exitCode !== null ? `（退出码 ${snap.exitCode}）` : ''

  return (
    <div className="svc-logwrap">
      <div className="svc-loghead">
        <StatusDot snap={snap} />
        <span className="svc-logname" title={`${target.description} · ${target.cwd}`}>
          {target.name}
        </span>
        <span className="svc-logstate">
          {statusText}
          {detail}
          {fmtUptime(snap) ? ` · ${fmtUptime(snap)}` : ''}
        </span>
        <span className="svc-spacer" />
        <button className={`svc-btn${paused ? '' : ' on'}`} onClick={() => setPaused((p) => !p)}>
          {paused ? '继续' : '暂停'}
        </button>
        <button
          className={`svc-btn${autoscroll ? ' on' : ''}`}
          onClick={() => setAutoscroll((a) => !a)}
          title="自动滚动到最新日志"
        >
          自动滚动
        </button>
        <button
          className="svc-btn"
          onClick={() => {
            void rpc('logs.clear', { targetId: target.targetId }).catch(() => undefined)
            setLines([])
          }}
        >
          <span className="svc-btn-ico"><IconTrash size={11} /></span>
          清空
        </button>
        <button className="svc-x" title="关闭日志" onClick={onClose}>
          <IconX size={12} />
        </button>
      </div>
      <pre className="svc-logbody" ref={boxRef}>
        {lines.length === 0 ? (
          <span style={{ opacity: 0.5 }}>（暂无日志——启动后这里实时滚动）</span>
        ) : (
          lines.map((l) => (
            <div key={l.seq} className={`svc-line ${l.stream}`}>
              <span className="svc-ts">{fmtTime(l.ts)}</span>
              {l.text}
            </div>
          ))
        )}
      </pre>
    </div>
  )
}

// ---------- 设置页：扫描根目录 + 自定义命令 ----------
function splitArgs(text: string): string[] {
  return text.trim().split(/\s+/).filter(Boolean)
}

function CustomRow(props: {
  value: CustomTarget
  onChange: (next: CustomTarget) => void
  onRemove: () => void
}) {
  const [argsText, setArgsText] = useState(props.value.args.join(' '))
  return (
    <div style={{ border: '1px solid rgba(127,127,127,.2)', borderRadius: 8, padding: '8px 10px', marginBottom: 8 }}>
      <div className="svc-row">
        <input
          className="svc-input"
          style={{ flex: '0 0 30%' }}
          placeholder="名称"
          value={props.value.name}
          onChange={(e) => props.onChange({ ...props.value, name: e.target.value })}
        />
        <input
          className="svc-input"
          placeholder="工作目录（绝对路径）"
          value={props.value.cwd}
          onChange={(e) => props.onChange({ ...props.value, cwd: e.target.value })}
        />
        <button className="svc-x" title="删除此条目" onClick={props.onRemove}>
          <IconX size={12} />
        </button>
      </div>
      <div className="svc-row">
        <input
          className="svc-input"
          style={{ flex: '0 0 30%' }}
          placeholder="命令（如 node / java / ./mvnw）"
          value={props.value.command}
          onChange={(e) => props.onChange({ ...props.value, command: e.target.value })}
        />
        <input
          className="svc-input"
          placeholder="参数（空格分隔）"
          value={argsText}
          onChange={(e) => {
            setArgsText(e.target.value)
            props.onChange({ ...props.value, args: splitArgs(e.target.value) })
          }}
        />
      </div>
    </div>
  )
}

function SettingsView(props: { cwd?: string; onClose: () => void; onSaved: () => void }) {
  const { cwd, onClose, onSaved } = props
  const [cfg, setCfg] = useState<PluginConfig | null>(null)
  const [newRoot, setNewRoot] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    rpc<{ config: PluginConfig }>('config.get')
      .then((r) => setCfg(r.config))
      .catch((e) => setError(msgOf(e)))
  }, [])

  function addRoot(path: string): void {
    const p = path.trim()
    if (!p) return
    if (!p.startsWith('/')) {
      setError('请填写绝对路径（以 / 开头）')
      return
    }
    setError('')
    setCfg((c) => {
      if (!c) return c
      const norm = p.replace(/\/+$/, '') || '/'
      if (c.roots.includes(norm)) return c
      return { ...c, roots: [...c.roots, norm] }
    })
    setNewRoot('')
  }

  async function save(): Promise<void> {
    if (!cfg) return
    setSaving(true)
    setError('')
    try {
      await rpc('config.put', { config: cfg, cwd: cwd || undefined })
      onSaved()
      onClose()
    } catch (e) {
      setError(msgOf(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="svc-overlay">
      <div className="svc-set-head">
        <span className="svc-title">设置</span>
        <span className="svc-spacer" />
        {error && <span className="svc-err" style={{ maxWidth: '60%' }}>{error}</span>}
        <button className="svc-btn" onClick={onClose}>
          取消
        </button>
      </div>
      <div className="svc-set-body">
        <div>
          <div className="svc-set-sec">额外扫描根目录（可选——当前会话工作区已自动扫描）</div>
          {(cfg ? cfg.roots : []).map((r, i) => (
            <div className="svc-row" key={r}>
              <span className="svc-input" style={{ border: 'none', padding: 0 }} title={r}>
                {shorten(r)}
              </span>
              <span className="svc-spacer" />
              <button
                className="svc-x"
                title="移除"
                onClick={() =>
                  setCfg((c) => (c ? { ...c, roots: c.roots.filter((_, j) => j !== i) } : c))
                }
              >
                <IconX size={12} />
              </button>
            </div>
          ))}
          <div className="svc-row">
            <input
              className="svc-input"
              placeholder="添加额外目录绝对路径，如 /Users/me/other-projects"
              value={newRoot}
              onChange={(e) => setNewRoot(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') addRoot(newRoot)
              }}
            />
            <button className="svc-btn" onClick={() => addRoot(newRoot)}>
              添加
            </button>
          </div>
          <div className="svc-hint">
            当前会话工作区自动扫描，无需配置。额外根目录同样浅扫（向下最多 3 层），
            跳过 node_modules / target / build 等依赖与产物目录，不做依赖树分析；
            多模块工程（Maven &lt;module&gt; / Gradle include）会下钻到子模块。
          </div>
        </div>
        <div>
          <div className="svc-set-sec">自定义命令（任意可执行命令，不受探测器限制）</div>
          {(cfg ? cfg.customTargets : []).map((t, i) => (
            <CustomRow
              key={i}
              value={t}
              onChange={(next) =>
                setCfg((c) => {
                  if (!c) return c
                  const list = c.customTargets.slice()
                  list[i] = next
                  return { ...c, customTargets: list }
                })
              }
              onRemove={() =>
                setCfg((c) =>
                  c ? { ...c, customTargets: c.customTargets.filter((_, j) => j !== i) } : c,
                )
              }
            />
          ))}
          <button
            className="svc-btn"
            onClick={() =>
              setCfg((c) =>
                c
                  ? {
                      ...c,
                      customTargets: [
                        ...c.customTargets,
                        { id: '', name: '', cwd: '', command: '', args: [] },
                      ],
                    }
                  : c,
              )
            }
          >
            + 添加自定义命令
          </button>
        </div>
      </div>
      <div className="svc-set-foot">
        <button className="svc-btn" disabled={saving || !cfg} onClick={() => void save()}>
          {saving ? '保存中…' : '保存并重新扫描'}
        </button>
      </div>
    </div>
  )
}

function baseName(p: string): string {
  const parts = p.replace(/\/+$/, '').split('/')
  return parts[parts.length - 1] || p
}

// ---------- 主面板 ----------
function ServicesPanel(props: { visible: boolean; timer: TimerFace; cwd?: string }) {
  const { visible, timer, cwd } = props
  const [tree, setTree] = useState<TreePayload | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [busy, setBusy] = useState<Record<string, boolean>>({})
  const [error, setError] = useState('')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})

  const refresh = useCallback((): Promise<void> => {
    return rpc<TreePayload>('tree', { cwd: cwd || undefined })
      .then(setTree)
      .catch((e) => setError(msgOf(e)))
  }, [cwd])

  useEffect(() => {
    if (!visible) return
    void refresh()
    const stop = timer.interval(() => void refresh(), 3000)
    return stop
  }, [visible, refresh, timer])

  function act(targetId: string, action: 'start' | 'stop'): void {
    setBusy((b) => ({ ...b, [targetId]: true }))
    setError('')
    rpc(action, { targetId, cwd: cwd || undefined })
      .then(() => refresh())
      .catch((e) => setError(msgOf(e)))
      .finally(() => setBusy((b) => ({ ...b, [targetId]: false })))
  }

  const statuses = tree ? tree.statuses : {}
  const roots = tree ? tree.roots : []
  const workspaceRoot = tree ? tree.workspaceRoot ?? null : null
  let runningCount = 0
  for (const s of Object.values(statuses)) {
    if (s.status === 'running' || s.status === 'starting') runningCount++
  }
  const selectedTarget: RunTarget | null = selectedId ? findTarget(roots, selectedId) : null

  /** 按组顺序启动（清单 groups 的列出顺序即启动顺序） */
  async function runGroup(proj: ServiceProject, group: { name: string; targetIds: string[] }): Promise<void> {
    setBusy((b) => ({ ...b, [proj.projectId]: true }))
    setError('')
    for (const id of group.targetIds) {
      try {
        await rpc('start', { targetId: id, cwd: cwd || undefined })
      } catch (e) {
        setError(`组「${group.name}」在 ${id.split('#').pop()} 处中断: ${msgOf(e)}`)
        break
      }
    }
    await refresh()
    setBusy((b) => ({ ...b, [proj.projectId]: false }))
  }

  /** 停止项目内全部运行中目标 */
  async function stopProject(proj: ServiceProject): Promise<void> {
    setBusy((b) => ({ ...b, [proj.projectId]: true }))
    setError('')
    for (const t of proj.targets) {
      const s = statuses[t.targetId]
      if (!s || (s.status !== 'running' && s.status !== 'starting')) continue
      try {
        await rpc('stop', { targetId: t.targetId })
      } catch (e) {
        setError(msgOf(e))
        break
      }
    }
    await refresh()
    setBusy((b) => ({ ...b, [proj.projectId]: false }))
  }

  return (
    <div className="svc-panel">
      <div className="svc-head">
        <span className="svc-title">服务</span>
        <span className="svc-count">{runningCount > 0 ? `${runningCount} 运行中` : '全部停止'}</span>
        {workspaceRoot && (
          <span className="svc-count" title={workspaceRoot}>
            · {baseName(workspaceRoot)}
          </span>
        )}
        <span className="svc-spacer" />
        {error && <span className="svc-err" title={error}>{error}</span>}
        <button
          className="svc-btn"
          onClick={() => {
            setError('')
            rpc<TreePayload>('scan', { cwd: cwd || undefined })
              .then(setTree)
              .catch((e) => setError(msgOf(e)))
          }}
        >
          <span className="svc-btn-ico">
            <IconRefresh size={11} />
          </span>
          扫描
        </button>
        <button className="svc-btn" onClick={() => setShowSettings(true)}>
          <span className="svc-btn-ico">
            <IconSliders size={11} />
          </span>
          设置
        </button>
      </div>

      <div className="svc-tree">
        {!tree && <div className="svc-empty">加载中…</div>}
        {tree && roots.length === 0 && (
          <div className="svc-empty">
            当前工作区没有发现 Node / Java 服务
            <br />
            （浅层扫描：向下最多 3 层，忽略依赖包与构建产物；多模块工程会下钻到子模块）。
            <br />
            可在「设置」添加额外根目录或自定义命令。
          </div>
        )}
        {roots.map((root) => {
          const rootCollapsed = collapsed[root.rootId] === true
          return (
            <div className="svc-root" key={root.rootId}>
              <div
                className="svc-root-head"
                onClick={() => setCollapsed((c) => ({ ...c, [root.rootId]: !rootCollapsed }))}
              >
                <span className={`svc-caret${rootCollapsed ? ' closed' : ''}`}>
                  <IconChevron size={11} />
                </span>
                <span className="svc-folder">
                  <IconFolder size={13} />
                </span>
                <span className="svc-root-name">{root.name}</span>
                {root.dir && (
                  <span className="svc-root-path" title={root.dir}>
                    {shorten(root.dir)}
                  </span>
                )}
                {root.error && <span className="svc-root-err">{root.error}</span>}
              </div>
              {!rootCollapsed &&
                root.projects.map((proj) => {
                  const projCollapsed = collapsed[proj.projectId] === true
                  const single = proj.targets.length === 1
                  const projClickable = proj.targets.length > 1
                  const groups = proj.groups ?? []
                  const projBusy = busy[proj.projectId] === true
                  const projRunning = proj.targets.some((t) => {
                    const s = statuses[t.targetId]
                    return s && (s.status === 'running' || s.status === 'starting')
                  })
                  const head = (
                    <div
                      className={`svc-proj${projClickable ? ' clickable' : ''}`}
                      onClick={
                        projClickable
                          ? () => setCollapsed((c) => ({ ...c, [proj.projectId]: !projCollapsed }))
                          : undefined
                      }
                    >
                      {projClickable ? (
                        <span className={`svc-caret${projCollapsed ? ' closed' : ''}`}>
                          <IconChevron size={10} />
                        </span>
                      ) : (
                        <span className="svc-caret leaf" />
                      )}
                      <span className="svc-folder">
                        <IconFolder size={12} />
                      </span>
                      {proj.kinds.map((k) => (
                        <span className="svc-kind" key={k}>
                          {k}
                        </span>
                      ))}
                      <span title={proj.dir}>{proj.name}</span>
                      {!projClickable && single && (
                        <span className="svc-root-path" title={proj.dir}>
                          {shorten(proj.dir)}
                        </span>
                      )}
                      <span className="svc-spacer" />
                      {groups.map((g) => (
                        <button
                          key={g.name}
                          className="svc-btn svc-group"
                          disabled={projBusy}
                          title={`按顺序启动组「${g.name}」（${g.targetIds.length} 个目标，列出顺序即启动顺序）`}
                          onClick={(e) => {
                            e.stopPropagation()
                            void runGroup(proj, g)
                          }}
                        >
                          <IconPlay size={9} />
                          {g.name}
                        </button>
                      ))}
                      {projRunning && (
                        <button
                          className="svc-btn svc-go stop"
                          disabled={projBusy}
                          title="停止本项目全部运行中目标"
                          onClick={(e) => {
                            e.stopPropagation()
                            void stopProject(proj)
                          }}
                        >
                          <IconStop size={9} />
                        </button>
                      )}
                    </div>
                  )
                  return (
                    <div key={proj.projectId}>
                      {head}
                      {!projCollapsed &&
                        proj.targets.map((t) => (
                          <TargetRow
                            key={t.targetId}
                            target={t}
                            snap={statuses[t.targetId]}
                            busy={busy[t.targetId] === true}
                            selected={selectedId === t.targetId}
                            onSelect={() => setSelectedId(t.targetId)}
                            onStart={() => act(t.targetId, 'start')}
                            onStop={() => act(t.targetId, 'stop')}
                          />
                        ))}
                    </div>
                  )
                })}
            </div>
          )
        })}
      </div>

      {selectedTarget && (
        <LogPane
          target={selectedTarget}
          snap={statuses[selectedTarget.targetId]}
          visible={visible}
          timer={timer}
          onClose={() => setSelectedId(null)}
        />
      )}

      {showSettings && (
        <SettingsView
          cwd={cwd}
          onClose={() => setShowSettings(false)}
          onSaved={() => void refresh()}
        />
      )}
    </div>
  )
}

function findTarget(roots: ServiceRoot[], targetId: string): RunTarget | null {
  for (const root of roots) {
    for (const proj of root.projects) {
      for (const t of proj.targets) {
        if (t.targetId === targetId) return t
      }
    }
  }
  return null
}

// ---------- 页签图标 ----------
function svcIcon(size: number): ReactElement {
  return <IconTerminal size={size || 16} />
}

// ---------- 插件入口 ----------
/** 注册 services:panel 页签（better-sidebar 未装则静默不注册）；样式自管 <style> 标签。 */
export function apply(ctx: ClientContext): void {
  insertStyle(CSS)
  const timer = ctx as unknown as TimerFace

  ctx.inject(['betterSidebar'], (scope) => {
    const bs = (scope as unknown as { betterSidebar?: BetterSidebarFace }).betterSidebar
    if (!bs || typeof bs.registerTab !== 'function') {
      // better-sidebar 未安装/版本过旧：面板不出现（RPC 仍可用），不抛错
      return
    }
    ctx.effect(() =>
      bs.registerTab({
        id: 'services:panel',
        title: '服务',
        order: 56,
        single: true,
        icon: svcIcon,
        component: (tabProps: TabProps) => (
          <ServicesPanel
            visible={tabProps.visible !== false}
            timer={timer}
            cwd={tabProps.scope?.cwd}
          />
        ),
      }),
    )
  })
}
