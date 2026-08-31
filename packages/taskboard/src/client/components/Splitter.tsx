// @vlln/dsh-plugin-taskboard 浏览器 half：拖拽分隔条（DSH-22 右栏容器调宽）。
// 拖拽上报「相对按下点的累计位移」而非逐事件增量：宽度 = 起点宽度 + f(指针位置)，
// 幂等且自愈——事件丢失/重复/乱序都不会累积漂移，反向拖动立即重新贴合指针，
// 不会出现「指针悬空一段后列宽猛跳」（返工前逐事件增量 + 元素级监听的真实缺陷）。
// pointerdown 即在 window 挂 move/up/cancel 兜底监听：指针移出 6px 热区、列随拖拽
// 重排、或指针捕获被中断时，拖拽依旧持续跟随、松手必收尾（setPointerCapture 仅为主路径）。
import { useEffect, useRef, useState } from 'react'

/**
 * 竖向拖拽分隔条：置于右栏容器左缘，拖拽左右移动改变右栏宽度。
 * @param props.onDragStart 拖拽开始：宿主快照起始宽度，作为 onResize 的换算基准
 * @param props.onResize 拖拽中：totalDx = 相对 pointerdown 的累计水平位移
 *   （px，向右为正）；宿主按语义换算宽度并自行 clamp
 * @param props.onReset 双击回调：宿主重置为默认宽度
 * @param props.title 悬停提示（说明可拖拽与双击重置）
 */
export function Splitter(props: {
  onDragStart: () => void
  onResize: (totalDx: number) => void
  onReset: () => void
  title: string
}) {
  const { onDragStart, onResize, onReset, title } = props
  const [drag, setDrag] = useState(false)
  const elRef = useRef<HTMLDivElement | null>(null)
  // 拖拽进行中用 ref 判定而非 state：move 事件高频触发，读 state 有闭包时序风险
  const dragRef = useRef(false)
  const downX = useRef(0)
  // window 兜底监听的具柄：闭包须跨重渲染稳定，否则 removeEventListener 配对失败会泄漏
  const winHandlers = useRef<{ move: (ev: PointerEvent) => void; up: () => void } | null>(null)

  /** 摘除 window 兜底监听并还原全局拖拽态（endDrag 与组件卸载共用） */
  function detachWindow(): void {
    document.body.style.userSelect = ''
    document.body.style.cursor = ''
    const handlers = winHandlers.current
    if (handlers !== null) {
      window.removeEventListener('pointermove', handlers.move)
      window.removeEventListener('pointerup', handlers.up)
      window.removeEventListener('pointercancel', handlers.up)
      winHandlers.current = null
    }
  }

  function endDrag(): void {
    if (!dragRef.current) return
    dragRef.current = false
    setDrag(false)
    detachWindow()
  }

  // 卸载兜底：拖拽中途列被关闭（分隔条卸载）时，window 监听必须摘除、全局态必须还原
  useEffect(function () {
    return function () {
      dragRef.current = false
      detachWindow()
    }
  }, [])

  function onPointerDown(ev: React.PointerEvent<HTMLDivElement>): void {
    if (ev.button !== 0) return // 只响应主键：右键/中键不进入拖拽
    dragRef.current = true
    downX.current = ev.clientX
    setDrag(true)
    onDragStart()
    // 拖拽划过文本会触发原生选中、抢占后续 move——拖拽期间全局禁文本选择并固定光标
    document.body.style.userSelect = 'none'
    document.body.style.cursor = 'col-resize'
    // 指针捕获让后续事件持续派发回分隔条（主路径）；window 兜底监听保证捕获被中断
    // 或环境未实现（jsdom）时拖拽不脱手。宽度按绝对位移换算，双路径重复投递也幂等。
    try { elRef.current?.setPointerCapture?.(ev.pointerId) } catch { /* 指针已释放等：忽略 */ }
    const move = function (nativeEv: PointerEvent): void {
      if (!dragRef.current) return
      // onResize 闭包可能滞后于最新渲染，但宿主实现只读 ref（换算基准），无陈旧数据风险
      onResize(nativeEv.clientX - downX.current)
    }
    const up = function (): void { endDrag() }
    winHandlers.current = { move, up }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  return (
    <div
      ref={elRef}
      className={drag ? 'tb-split on' : 'tb-split'}
      role="separator"
      aria-orientation="vertical"
      title={title}
      onPointerDown={onPointerDown}
      onDoubleClick={onReset}
    />
  )
}
