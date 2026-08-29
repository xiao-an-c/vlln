// @vlln/dsh-plugin-taskboard 浏览器 half（DSH-8）：
//   MdView —— Markdown 渲染块（可选 expandable：悬停露出 ⛶，点开全屏只读查看）；
//   MdViewer —— Markdown 全屏查看浮层（Esc / 遮罩 / ✕ 关闭）；五轮反馈起经 BodyPortal
//   挂到 document.body（z:29），完全浮在 better-sidebar 上面（层级契约见 Portal.tsx）。
// 渲染一律走 ../md 的自包含解析器（React 元素输出，无 innerHTML，天然转义）。
import { useState, useEffect, useMemo } from 'react'
import { mdBlocks } from '../md'
import { BodyPortal } from './Portal'

// 展开/收起图标（内联 SVG 四角向外，避免 ⛶ 字符在部分系统字体下渲染成彩色 emoji）
function ExpandIcon() {
  return (
    <svg width={11} height={11} viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M4.2 1H1v3.2M7.8 1H11v3.2M11 7.8V11H7.8M1 7.8V11h3.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function MdViewer(props: { title?: string; text: string; onClose: () => void }) {
  // Esc 关闭：捕获阶段 + stopImmediatePropagation，压过 TModal 等更外层弹窗的 Esc 处理
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      props.onClose()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [])
  const title = props.title ?? '全屏查看'
  return (
    <BodyPortal>
      <div
        className="tb-mdfull"
        onMouseDown={(e) => { if (e.target === e.currentTarget) props.onClose() }}
      >
        <div className="tb-mdfull-p" role="dialog" aria-modal="true" aria-label={title}>
          <div className="tb-mdfull-h">
            <strong>{title}</strong>
            <span className="tb-sub">Esc 关闭</span>
            <span className="tb-mde-sp" />
            <button type="button" className="tb-x" aria-label="关闭" onClick={props.onClose}>✕</button>
          </div>
          <div className="tb-mdfull-b tb-scroll">
            <div className="tb-md">{mdBlocks(props.text)}</div>
          </div>
        </div>
      </div>
    </BodyPortal>
  )
}

export function MdView(props: {
  text?: unknown
  expandable?: boolean
  title?: string
  emptyText?: string
  className?: string
}) {
  const [viewerOpen, setViewerOpen] = useState(false)
  const text = typeof props.text === 'string' ? props.text : ''
  const empty = text.trim() === ''
  const nodes = useMemo(
    () => (empty ? null : mdBlocks(text)),
    [text, empty],
  )
  if (empty || !props.expandable) {
    return (
      <div className={empty ? 'tb-md tb-md-empty' : `tb-md${props.className !== undefined ? ` ${props.className}` : ''}`}>
        {empty ? (props.emptyText ?? '（无内容）') : nodes}
      </div>
    )
  }
  return (
    <div className="tb-mdwrap">
      <div className={`tb-md${props.className !== undefined ? ` ${props.className}` : ''}`}>{nodes}</div>
      <button type="button" className="tb-mdexp" title="全屏查看" aria-label="全屏查看" onClick={() => setViewerOpen(true)}>
        <ExpandIcon />
        <span>全屏</span>
      </button>
      {viewerOpen && (
        <MdViewer title={props.title ?? '查看'} text={text} onClose={() => setViewerOpen(false)} />
      )}
    </div>
  )
}
