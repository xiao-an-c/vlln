// @vlln/dsh-plugin-taskboard 浏览器 half：AI工作面板 规划助手面板（看板左栏·与分类二选一面板，DSH-25 起）。
// 交互完全对齐 DSH 原生对话（dsh-client-ui-conversation 的视觉规格，token 实测自运行页面）：
// - 助手消息：无气泡平文（16px/24px，label-primary），Markdown 渲染
// - 人类消息：右对齐气泡（--dsw-specific-bubble，圆角 22，padding 10 16，max-width 82%）
// - 工具行：24px 高，16px 三级色图标 + 14px 二级色工具名（CY-8Ka_root 同款结构）
// - composer：22px 圆角卡片（input-major 底 + border-l2-thin + shadow-lv2），
//   底部工具行左「变成任务」/右 34px 圆形发送键（button-info-fill，↑ 箭头；忙时白色方块停止键）
// 定位（DSH-20 人类反馈）：规划助手只研究和规划任务（读代码/查资料/起草 backlog 草稿），
// 不执行工作——执行由派工 Worker 完成。
// 数据：chat.send / chat.poll（1.2s 增量轮询）/ chat.cancel —— host half 的 chat.ts。
import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { call } from '../rpc'
import { errorMessage } from '../util'
import { MdView } from './MdView'

/** 与 host chat.ts 的 ChatFeedItem 对齐（client 只读；tool/toolend 带官方展示数据） */
type ChatFeedItem =
  | { seq: number; kind: 'user'; text: string }
  | { seq: number; kind: 'delta'; text: string }
  | { seq: number; kind: 'assistant'; text: string }
  | { seq: number; kind: 'tool'; name: string; callId?: string; title?: string; card?: string }
  | { seq: number; kind: 'toolend'; callId?: string; name?: string; error?: boolean; title?: string }
  | { seq: number; kind: 'notice'; text: string }
  | { seq: number; kind: 'turn'; phase: 'start' | 'end' }

/** 会话列表行（host chat.status 返回；id 为元会话 id，poll/send 都用它） */
type ChatSessionInfo = { id: string; title: string; createdAt: string; lastActiveAt: string; live: boolean }

/** DSH-45：模型目录（host chat.models 返回，官方 buildModelCatalog 同形；membership 是 advisory） */
type ChatModelEffort = { id: string; name: string; description?: string }
type ChatModelEntry = { id: string; name: string; reasoning?: { efforts: ChatModelEffort[]; defaultEffort?: string } }
type ChatModelGroup = { id: string; name: string; models: ChatModelEntry[] }
type ChatModelCatalog = {
  groups: ChatModelGroup[]
  failures: Array<{ id: string; name: string; message: string }>
  effective: { provider: string; model: string; reasoningEffort?: string } | null
  custom: boolean
}

type ChatLine =
  | { role: 'user'; text: string }
  | { role: 'assistant'; text: string; streaming?: boolean }
  | { role: 'tool'; text: string; callId?: string; status: 'run' | 'ok' | 'err' }
  | { role: 'notice'; text: string }

/** 快捷提问（仅空对话时展示；点击填入输入框，不直接发送） */
const QUICK_PROMPTS = [
  '浏览这个项目的目录结构与 README，梳理现状',
  '基于项目现状，给我三个值得做的任务建议',
  '帮我把一个想法拆成可派工的任务清单（含主/子任务）',
]

/** 发送键的向上箭头（DSH 同款细线风格） */
function ArrowUpIcon() {
  return (
    <svg width={16} height={16} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 13V3.5M8 3.5L4.2 7.3M8 3.5l3.8 3.8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** 停止键的白色方块（DSH 运行中同款） */
function StopIcon() {
  return (
    <svg width={12} height={12} viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <rect x={1.5} y={1.5} width={9} height={9} rx={2} fill="currentColor" />
    </svg>
  )
}

/** 工具行的 leading 图标（16px 三级色，DSH 工具卡同位） */
function ToolGlyph() {
  return (
    <svg width={13} height={13} viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <rect x={2.2} y={1.8} width={9.6} height={10.4} rx={2} stroke="currentColor" strokeWidth="1.3" />
      <path d="M4.8 5h4.4M4.8 7.2h4.4M4.8 9.4h2.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  )
}

function PlusGlyph() {
  return (
    <svg width={14} height={14} viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M7 2.5v9M2.5 7h9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

/** 找最后一条流式中的助手行（delta 追加目标；跳过中间的工具行） */
function lastStreaming(lines: ChatLine[]): Extract<ChatLine, { role: 'assistant' }> | undefined {
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]
    if (line.role === 'assistant' && line.streaming === true) return line
    if (line.role !== 'tool') return undefined
  }
  return undefined
}

/** DSH-45：目录内模型选项的 value 编解码（JSON 数组串，provider/model 含任意字符都不歧义） */
function modelKey(provider: string, model: string): string {
  return JSON.stringify([provider, model])
}
function parseModelKey(key: string): [string, string] | null {
  try {
    const arr = JSON.parse(key)
    if (Array.isArray(arr) && arr.length === 2 && typeof arr[0] === 'string' && typeof arr[1] === 'string') {
      return [arr[0], arr[1]]
    }
  } catch { /* 非目录键 */ }
  return null
}

/** 一条 feed 条目合并进行视图（原位修改，调用方负责拷贝数组） */
function mergeItem(lines: ChatLine[], item: ChatFeedItem): void {
  switch (item.kind) {
    case 'user':
      lines.push({ role: 'user', text: item.text })
      break
    case 'delta': {
      const target = lastStreaming(lines)
      if (target !== undefined) target.text += item.text
      else lines.push({ role: 'assistant', text: item.text, streaming: true })
      break
    }
    case 'assistant': {
      const target = lastStreaming(lines)
      if (target !== undefined) { target.text = item.text; target.streaming = false }
      else if (item.text.trim() !== '') lines.push({ role: 'assistant', text: item.text })
      break
    }
    case 'tool':
      // 官方 presenter 标题优先（如 bash 显示命令本身），回落工具名
      lines.push({ role: 'tool', text: item.title !== undefined && item.title !== '' ? item.title : item.name, callId: item.callId, status: 'run' })
      break
    case 'toolend': {
      // 按 callId 回填完成/出错状态（从尾向头找最近同 callId 的运行中工具行）；
      // 行文本保持调用标题稳定（命令/路径比泛化的「命令完成」更有信息量）
      if (item.callId === undefined || item.callId === '') break
      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i]
        if (line.role === 'tool' && line.callId === item.callId && line.status === 'run') {
          line.status = item.error === true ? 'err' : 'ok'
          break
        }
      }
      break
    }
    case 'notice':
      lines.push({ role: 'notice', text: item.text })
      break
    case 'turn':
      if (item.phase === 'end') {
        const target = lastStreaming(lines)
        if (target !== undefined) target.streaming = false
        // 兜底：回合结束仍未收到 result 的工具行不再保持运行态
        for (const line of lines) {
          if (line.role === 'tool' && line.status === 'run') line.status = 'ok'
        }
      }
      break
  }
}

export function ChatPanel(props: {
  ctx: { interval(fn: () => void, ms: number): () => void }
  projectId: string
  projectName: string
  /** 关闭对话层（头部右上角 ✕，与详情层同款 tb-x；层叠露出底层详情） */
  onClose: () => void
  /** 「变成任务」：App 侧预填新建任务弹窗（title 取首行，desc 全文） */
  onComposeTask: (title: string, desc: string) => void
}) {
  const { ctx, projectId, projectName, onClose, onComposeTask } = props
  const [lines, setLines] = useState<ChatLine[]>([])
  const [busy, setBusy] = useState(false)
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  // DSH-20 会话列表：当前查看的会话 + 全部会话（新建/切换/回看历史）
  const [sessions, setSessions] = useState<ChatSessionInfo[]>([])
  const [sessId, setSessId] = useState('')
  // DSH-45：模型目录 + 当前生效选择（null = 未拉到/旧 host → 头部只读降级）
  const [cat, setCat] = useState<ChatModelCatalog | null>(null)
  const sessIdRef = useRef('')
  const sinceRef = useRef(0)
  const listRef = useRef<HTMLDivElement | null>(null)

  /** 拉会话列表并同步当前查看的会话（打开面板/切项目/新建后调用） */
  function refreshSessions() {
    call<{ sessionId?: string | null; sessions?: ChatSessionInfo[] }>('chat.status', { projectId })
      .then(function (r) {
        const list = Array.isArray(r.sessions) ? r.sessions : []
        setSessions(list)
        setSessId(function (prev) {
          const next = typeof r.sessionId === 'string' && r.sessionId !== '' ? r.sessionId : (list[0]?.id ?? '')
          // 用户正在看的会话不在默认位（如刚切到历史会话）时不打断视图；仅初始化/失效时跟随
          if (prev !== '' && list.some((s) => s.id === prev)) return prev
          if (next !== prev) {
            sessIdRef.current = next
            sinceRef.current = 0
            setLines([])
          }
          return next
        })
      })
      .catch(function () { /* host 未就绪：下轮重试 */ })
  }

  // 轮询：按项目 + 当前查看的会话隔离 —— 切项目/切会话即重置本地行视图并从零拉 feed
  useEffect(function () {
    sinceRef.current = 0
    sessIdRef.current = ''
    setLines([])
    setBusy(false)
    setError('')
    setSessions([])
    setSessId('')
    refreshSessions()
    let alive = true
    let pending = false
    async function poll() {
      if (pending) return
      pending = true
      try {
        const r = await call<{ items?: ChatFeedItem[]; busy?: boolean }>('chat.poll', { projectId, sessionId: sessIdRef.current || undefined, since: sinceRef.current })
        if (!alive) return
        const items = Array.isArray(r.items) ? r.items : []
        if (items.length > 0) {
          sinceRef.current = items[items.length - 1].seq
          setLines(function (prev) {
            const next = [...prev]
            for (const item of items) mergeItem(next, item)
            return next
          })
        }
        if (typeof r.busy === 'boolean') setBusy(r.busy)
      } catch { /* host 未就绪 / 项目刚切换：下个周期再试 */ }
      pending = false
    }
    poll()
    const stop = ctx.interval(poll, 1200)
    return function () { alive = false; stop() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, ctx])

  // DSH-45：拉模型目录 + 当前生效选择（打开面板/切项目时一次；失败降级为只读回显，不崩溃）
  useEffect(function () {
    let alive = true
    setCat(null)
    call<ChatModelCatalog>('chat.models', { projectId })
      .then(function (r) {
        if (!alive || r === null || typeof r !== 'object') return
        setCat({
          groups: Array.isArray(r.groups) ? r.groups : [],
          failures: Array.isArray(r.failures) ? r.failures : [],
          effective: r.effective ?? null,
          custom: r.custom === true,
        })
      })
      .catch(function () { /* host 未就绪 / 旧 host 无此方法：保持只读降级 */ })
    return function () { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])

  /** DSH-45：应用模型选择（「跟随主机」= 不带 provider/model 的清除调用；带档位模型附带默认档位） */
  async function applyModel(key: string) {
    if (cat === null) return
    try {
      if (key === '') {
        const r = await call<{ effective?: ChatModelCatalog['effective'] }>('chat.setmodel', { projectId })
        setCat({ ...cat, effective: r.effective ?? null, custom: false })
        return
      }
      const pair = parseModelKey(key)
      if (pair === null) return
      const entry = cat.groups.find((gp) => gp.id === pair[0])?.models.find((m) => m.id === pair[1])
      const efforts = entry?.reasoning?.efforts
      const args: { projectId: string; provider: string; model: string; reasoningEffort?: string } = {
        projectId, provider: pair[0], model: pair[1],
      }
      // 官方语义：新选择带档位时初始取 defaultEffort（无则首项）；不带档位 = 清除旧 effort
      if (efforts !== undefined && efforts.length > 0) {
        args.reasoningEffort = entry?.reasoning?.defaultEffort ?? efforts[0].id
      }
      const r = await call<{ effective?: ChatModelCatalog['effective'] }>('chat.setmodel', args)
      setCat({ ...cat, effective: r.effective ?? null, custom: true })
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  /** DSH-45：应用推理等级改动（沿用当前自定义 provider/model，只换 effort） */
  async function applyEffort(effortId: string) {
    if (cat === null || cat.effective === null || !cat.custom) return
    try {
      const r = await call<{ effective?: ChatModelCatalog['effective'] }>('chat.setmodel', {
        projectId, provider: cat.effective.provider, model: cat.effective.model, reasoningEffort: effortId,
      })
      setCat({ ...cat, effective: r.effective ?? null, custom: true })
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  /** 切换查看的会话（下拉选择）：重置行视图，下一轮 poll 从零回放该会话 feed */
  function switchSession(id: string) {
    if (id === sessIdRef.current) return
    sessIdRef.current = id
    setSessId(id)
    sinceRef.current = 0
    setLines([])
    setBusy(false)
    setError('')
  }

  /** 新建会话：host 归档旧活 Agent（feed 保留可回看），返回新会话 id */
  async function newSession() {
    setError('')
    try {
      const r = await call<{ sessionId?: string }>('chat.new', { projectId })
      if (typeof r.sessionId === 'string' && r.sessionId !== '') {
        sessIdRef.current = r.sessionId
        setSessId(r.sessionId)
      }
      sinceRef.current = 0
      setLines([])
      setBusy(false)
      refreshSessions()
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  // 新行自动滚底
  useEffect(function () {
    const el = listRef.current
    if (el !== null) el.scrollTop = el.scrollHeight
  }, [lines, busy])

  async function send() {
    const text = input.trim()
    if (text === '' || busy) return
    setInput('')
    setError('')
    try {
      const r = await call<{ sessionId?: string }>('chat.send', { projectId, sessionId: sessIdRef.current || undefined, text })
      // 首条消息懒创建会话 / 历史会话复活：同步会话列表与当前查看 id
      if (typeof r.sessionId === 'string' && r.sessionId !== '' && r.sessionId !== sessIdRef.current) {
        sessIdRef.current = r.sessionId
        setSessId(r.sessionId)
      }
      refreshSessions()
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  function onInputKey(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey) return
    if (event.nativeEvent.isComposing) return
    event.preventDefault()
    send()
  }

  function stop() {
    call('chat.cancel', { projectId }).catch(function () { /* 会话未创建时无需打断 */ })
  }

  /** 最后一条非空助手回复（「变成任务」的内容来源） */
  function lastAssistant(): string {
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i]
      if (line.role === 'assistant' && line.text.trim() !== '') return line.text
    }
    return ''
  }

  function composeTask() {
    const text = lastAssistant()
    if (text === '') return
    const firstLine = text.trim().split('\n').map((s) => s.trim().replace(/^#+\s*/, '')).find((s) => s !== '') ?? ''
    const title = firstLine !== '' ? firstLine.slice(0, 120) : '来自规划助手的任务'
    onComposeTask(title, text)
  }

  // ---- DSH-45：模型/等级选择器派生视图（catalog membership 是 advisory，目录外选择照官方口径回显实际值） ----
  const eff = cat !== null ? cat.effective : null
  const custom = cat !== null && cat.custom
  const groups = cat !== null ? cat.groups : []
  const hasCatalog = groups.length > 0
  const selGroup = custom && eff !== null ? groups.find((gp) => gp.id === eff.provider) : undefined
  const selModel = selGroup !== undefined && eff !== null ? selGroup.models.find((m) => m.id === eff.model) : undefined
  const selEfforts = selModel?.reasoning?.efforts
  /** 目录外自定义选择的合成键（渲染一条回显实际值的 option，保证 select 能选中） */
  const CUSTOM_KEY = '__custom__'
  const modelValue = !custom || eff === null ? '' : selModel !== undefined ? modelKey(eff.provider, eff.model) : CUSTOM_KEY
  // 等级选择器仅当选中的自定义模型带档位时出现；选「跟随主机」/无档位模型时隐藏（host 侧清除 effort）
  const showEffortSel = custom && eff !== null && selEfforts !== undefined && selEfforts.length > 0
  const effortOptions = showEffortSel && selEfforts !== undefined && eff !== null
    ? (eff.reasoningEffort === undefined || selEfforts.some((e2) => e2.id === eff.reasoningEffort)
      ? selEfforts
      : [...selEfforts, { id: eff.reasoningEffort, name: eff.reasoningEffort }])
    : []
  const effortValue = showEffortSel && selEfforts !== undefined && eff !== null
    ? (eff.reasoningEffort ?? selModel?.reasoning?.defaultEffort ?? selEfforts[0].id)
    : ''
  // 目录不可用（groups 空）：当前生效选择的只读文本 + 失败提示 title
  const roText = eff !== null
    ? `${eff.provider} / ${eff.model}${eff.reasoningEffort !== undefined ? ` · ${eff.reasoningEffort}` : ''}`
    : '跟随主机'
  const roTitle = cat !== null && cat.failures.length > 0
    ? `模型目录不可用：${cat.failures.map((f) => `${f.name}: ${f.message}`).join('；')}`
    : '模型目录不可用（当前跟随 Host 模型选择）'

  const hasAssistant = lastAssistant() !== ''
  const empty = lines.length === 0

  // ---- 行渲染：DSH 对话同款（助手平文 / 人类气泡 / 24px 工具行） ----
  const rows = lines.map(function (line, i) {
    if (line.role === 'user') {
      return (
        <div key={i} className="tbcc-userRow">
          <div className="tbcc-bubble">{line.text}</div>
        </div>
      )
    }
    if (line.role === 'assistant') {
      return (
        <div key={i} className="tbcc-assistant">
          <MdView text={line.text} emptyText="" />
          {line.streaming === true && line.text.trim() === '' && <span className="tbcc-cursor">▍</span>}
        </div>
      )
    }
    if (line.role === 'tool') {
      const mark = line.status === 'err' ? '✕' : line.status === 'ok' ? '✓' : '⋯'
      return (
        <div key={i} className={line.status === 'err' ? 'tbcc-toolRow err' : 'tbcc-toolRow'}>
          <span className="tbcc-toolGlyph"><ToolGlyph /></span>
          <span className="tbcc-toolTitle">{line.text}</span>
          <span className={line.status === 'err' ? 'tbcc-toolMark err' : 'tbcc-toolMark'}>{mark}</span>
        </div>
      )
    }
    return <div key={i} className="tbcc-notice">{line.text}</div>
  })

  return (
    <div className="tbcc">
      <div className="tbcc-head">
        <span className={busy ? 'tbcc-dot busy' : 'tbcc-dot'} title={busy ? '回合进行中' : '空闲'} />
        <span className="tbcc-title" title={`规划助手 · ${projectName}`}>规划助手 · {projectName}</span>
        <span className="tbcc-spacer" />
        {/* DSH-45：模型 + 推理等级选择器（项目级；改动即 chat.setmodel 保存并对活 Agent 即时生效）。
            目录不可用时降级为只读文本 + 失败提示 title，不崩溃 */}
        {hasCatalog ? (
          <select
            className="tbcc-modelSel"
            value={modelValue}
            title="规划助手模型（项目级；「跟随主机」= 用 Host 当前选择，与 Worker 派工模型互不影响）"
            onChange={(e) => applyModel(e.target.value)}
          >
            <option value="">跟随主机（默认）</option>
            {custom && eff !== null && selModel === undefined && (
              <option value={CUSTOM_KEY}>{eff.provider} / {eff.model}</option>
            )}
            {groups.map(function (gp) {
              return (
                <optgroup key={gp.id} label={gp.name}>
                  {gp.models.map(function (m) {
                    return <option key={gp.id + '\u0000' + m.id} value={modelKey(gp.id, m.id)}>{m.name}</option>
                  })}
                </optgroup>
              )
            })}
          </select>
        ) : (
          <span className="tbcc-modelRo" title={roTitle}>{roText}</span>
        )}
        {showEffortSel && (
          <select
            className="tbcc-effortSel"
            value={effortValue}
            title="推理等级（Max）"
            onChange={(e) => applyEffort(e.target.value)}
          >
            {effortOptions.map(function (ef) {
              return <option key={ef.id} value={ef.id}>{ef.name}</option>
            })}
          </select>
        )}
        {/* 会话列表（DSH-20）：历史会话可回看，＋ 新建 AI 助手会话 */}
        <select
          className="tbcc-sessSel"
          value={sessId}
          title="切换/查看历史会话"
          onChange={(e) => switchSession(e.target.value)}
        >
          {sessId === '' && <option value="">新对话</option>}
          {sessions.map(function (s) {
            return <option key={s.id} value={s.id}>{s.title}{s.live ? ' · 进行中' : ''}</option>
          })}
        </select>
        <button type="button" className="tbcc-sessNew" title="新建 AI 助手会话" onClick={newSession}>＋</button>
        {/* DSH-22 返工：右上角关闭按钮（与详情层同款 tb-x），收起对话层不动详情层 */}
        <button type="button" className="tb-x" title="关闭对话" aria-label="关闭对话" onClick={onClose}>✕</button>
      </div>
      <div className="tbcc-scroll" ref={listRef}>
        {empty ? (
          <div className="tbcc-hero">
            <div className="tbcc-heroTitle">和规划助手一起梳理 {projectName}</div>
            <div className="tbcc-heroSub">它只研究和规划：读项目文件、查资料、把想法起草成看板任务草稿（backlog，由你审批）。动手执行由派工 Worker 完成。</div>
            <div className="tbcc-chips">
              {QUICK_PROMPTS.map(function (prompt) {
                return (
                  <button key={prompt} type="button" className="tbcc-chip" onClick={() => setInput(prompt)}>
                    {prompt}
                  </button>
                )
              })}
            </div>
          </div>
        ) : rows}
        {busy && lastStreaming(lines) === undefined && (
          <div className="tbcc-working">规划助手思考中…</div>
        )}
      </div>
      {error !== '' && <div className="tbcc-err">{error}</div>}
      {/* composer：DSH 同款 22px 圆角卡片 + 底部工具行 + 34px 圆形主键 */}
      <div className="tbcc-composerWrap">
        <div className="tbcc-card">
          <textarea
            className="tbcc-input"
            value={input}
            placeholder={`和规划助手讨论…（Enter 发送）`}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onInputKey}
          />
          <div className="tbcc-row">
            <button
              type="button"
              className="tbcc-composeBtn"
              disabled={!hasAssistant}
              onClick={composeTask}
              title="把最后一条助手回复预填进新建任务弹窗"
            >
              <PlusGlyph />
              <span>变成任务</span>
            </button>
            <span className="tbcc-trailing">
              {busy
                ? <button type="button" className="tbcc-primary" title="停止当前回合" onClick={stop}><StopIcon /></button>
                : <button type="button" className="tbcc-primary" title="发送" disabled={input.trim() === ''} onClick={send}><ArrowUpIcon /></button>}
            </span>
          </div>
        </div>
        <div className="tbcc-stats">{lines.filter((l) => l.role === 'user').length} 问 · {lines.filter((l) => l.role === 'assistant').length} 答</div>
      </div>
    </div>
  )
}
