// @vlln/dsh-plugin-taskboard 浏览器 half（DSH-8）：统一的 Markdown 输入框（新建任务/编辑任务描述、评论输入共用同一实现）。
// DSH-8 四轮反馈（行内只留干净输入框，其余统一收进全屏）：
//   - 行内 = 一个 textarea + 右上角「内部悬浮」的 ⛶ 全屏按钮（绝对定位在输入框内部，不是输入框外部的按钮条）；
//     编辑/预览 seg 按钮取消（四轮反馈明确要求），Markdown 提示交给 placeholder；
//   - 全屏 = 整屏双栏（左编辑、右实时预览，窄屏上下堆叠）——「编辑 + 预览显示」统一放到全屏中；
//     头部：标题 + 键位提示 + submitLabel 主按钮（发送/创建/保存）+ 收起；
//   - 键位：Ctrl/⌘+Enter 提交（行内与全屏都生效）；Enter 换行（IME 组合中不触发）；
//   - Esc 在全屏时只关全屏（捕获阶段 stopImmediatePropagation，不穿透到外层弹窗）；
//   - 提交失败就地显示错误（行内与全屏都可见）；提交中防重复触发；成功才收起全屏（清空输入由调用方在 onSubmit 里做）。
//   - 五轮反馈：全屏层经 BodyPortal 挂到 document.body（z:28），压过 better-sidebar(z:25)、
//     不被 shell.overlay 外层 overlayLayer(z:20) 的 stacking context 困住（层级契约见 Portal.tsx）。
// 纯受控组件：值与变更全部由调用方持有（value/onChange）。
// DSH-19：clearable = 行内右上角（⛶ 左侧）显示 × 清空按钮，内容非空才出现，点击 onChange('')
//   一键清空（调用方的 onChange 链路同步移除草稿）；仅行内显示，全屏无此按钮。
import { useState, useRef, useEffect } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { MdView } from './MdView'
import { BodyPortal } from './Portal'
import { errorMessage } from '../util'

function ExpandIcon() {
  return (
    <svg width={11} height={11} viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M4.2 1H1v3.2M7.8 1H11v3.2M11 7.8V11H7.8M1 7.8V11h3.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function ShrinkIcon() {
  return (
    <svg width={11} height={11} viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M1 4.2h3.2V1M11 4.2H7.8V1M7.8 11V7.8H11M4.2 11V7.8H1" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function ClearIcon() {
  return (
    <svg width={11} height={11} viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

export function MdEditor(props: {
  value: string
  onChange: (value: string) => void
  onSubmit?: () => Promise<unknown>
  rows?: number
  maxLength?: number
  placeholder?: string
  title?: string
  submitLabel?: string
  autoFocus?: boolean
  /** DSH-19：内容非空时显示 × 清空按钮（点击清空；草稿由调用方 onChange('') 链路同步移除） */
  clearable?: boolean
}) {
  const { value, onChange, onSubmit, rows = 4, maxLength, placeholder = '支持 Markdown', title, submitLabel, autoFocus = false, clearable = false } = props
  const [full, setFull] = useState(false)
  const [error, setError] = useState('')
  const hasSubmit = typeof onSubmit === 'function'
  const busyRef = useRef(false)
  // Esc 独占（全屏时）：监听器必须「挂载即注册」——React 子组件 effect 先于父组件执行，
  // 才能在 document 捕获阶段排在 TModal 等外层弹窗的 Esc 监听之前；若等全屏打开才注册，
  // 会被追加到监听列表末尾，导致同一次 Esc 把外层弹窗一并关掉。full 走 ref 读取。
  const fullRef = useRef(full)
  fullRef.current = full

  const closeFull = () => { setFull(false) }

  useEffect(() => {
    function onEsc(event: KeyboardEvent) {
      if (!fullRef.current || event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      closeFull()
    }
    document.addEventListener('keydown', onEsc, true)
    return () => document.removeEventListener('keydown', onEsc, true)
  }, [])

  function submit(): void {
    if (!hasSubmit || busyRef.current || onSubmit === undefined) return
    busyRef.current = true
    setError('')
    Promise.resolve()
      .then(onSubmit)
      .then(() => { busyRef.current = false; closeFull() })
      .catch((e: unknown) => { busyRef.current = false; setError(errorMessage(e)) })
  }

  function textareaKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>): void {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault()
      if (hasSubmit) submit()
    }
  }

  function change(next: string): void {
    if (error !== '') setError('')
    onChange(next)
  }

  // 行内与全屏共用同一受控 textarea 形态；全屏强制聚焦。
  // clearable 时加 tb-mde-ta-clr（行内右侧留出 ×+⛶ 两个悬浮按钮的空当；全屏无 × ，该类无匹配规则不生效）
  function renderTextarea(autoFocusNow: boolean) {
    return (
      <textarea
        className={clearable ? 'tb-mde-ta tb-mde-ta-clr' : 'tb-mde-ta'}
        value={value}
        placeholder={placeholder}
        maxLength={maxLength}
        rows={rows}
        spellCheck={false}
        onChange={(e) => change(e.target.value)}
        onKeyDown={textareaKeyDown}
        autoFocus={autoFocusNow}
      />
    )
  }

  const inline = (
    <div className="tb-mde">
      {renderTextarea(autoFocus)}
      {clearable && value !== '' && (
        <button type="button" className="tb-mde-clr" title="清空内容" aria-label="清空内容" onClick={() => onChange('')}>
          <ClearIcon />
        </button>
      )}
      <button type="button" className="tb-mde-fs" title="全屏输入" aria-label="全屏输入" onClick={() => setFull(true)}>
        <ExpandIcon />
      </button>
      {error !== '' && <div className="tb-mde-err">{error}</div>}
    </div>
  )

  const fullPanel = full ? (
    <BodyPortal>
      <div className="tb-mde-full">
        <div className="tb-mde-full-p" role="dialog" aria-modal="true" aria-label={title ?? '全屏输入'}>
          <div className="tb-mde-full-h">
            <strong>{title ?? '全屏输入'}</strong>
            <span className="tb-mde-hint">Markdown · Ctrl/⌘+Enter{submitLabel !== undefined ? ` ${submitLabel}` : ''}</span>
            <span className="tb-mde-sp" />
            {hasSubmit && (
              <button type="button" className="tb-mde-full-pri" onClick={submit}>{submitLabel ?? '完成'}</button>
            )}
            <button type="button" className="tb-btn" onClick={closeFull}>
              <ShrinkIcon />
              收起
            </button>
          </div>
          {error !== '' && <div className="tb-mde-full-err">{error}</div>}
          <div className="tb-mde-full-b">
            <div className="tb-mde-full-pane">
              <div className="tb-mde-full-lab">编辑</div>
              {renderTextarea(true)}
            </div>
            <div className="tb-mde-full-pane">
              <div className="tb-mde-full-lab">预览</div>
              <div className="tb-mde-pv tb-scroll">
                <MdView text={value} emptyText="（暂无内容，左侧开始输入）" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </BodyPortal>
  ) : null

  return (
    <>
      {inline}
      {fullPanel}
    </>
  )
}
