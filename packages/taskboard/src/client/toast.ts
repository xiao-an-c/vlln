// @vlln/dsh-plugin-taskboard 浏览器 half：轻量 toast（DSH-10）。
// body 级单例容器 + 逐条浮动提示，自动消失；样式见 styles.ts（.tb-toast-host / .tb-toast）。
// 层级契约：z-index 10080 —— 看板浮层是 body 直挂 portal，toast 必须浮在所有插件浮层之上。
let host: HTMLDivElement | null = null
const REMOVE_MS = 2600
const FADE_MS = 200

function ensureHost(): HTMLDivElement | null {
  if (typeof document === 'undefined' || document.body === null) return null
  if (host !== null && host.isConnected) return host
  host = document.createElement('div')
  host.className = 'tb-toast-host'
  host.setAttribute('role', 'status')
  host.setAttribute('aria-live', 'polite')
  document.body.appendChild(host)
  return host
}

/** 弹出一条 toast：2.6s 后淡出移除（卸载 body 的场景静默丢弃） */
export function showToast(message: string): void {
  const hostEl = ensureHost()
  if (hostEl === null) return
  const item = document.createElement('div')
  item.className = 'tb-toast'
  item.textContent = message ?? ''
  hostEl.appendChild(item)
  window.setTimeout(() => {
    item.className = 'tb-toast tb-toast-out'
    window.setTimeout(() => {
      item.remove()
      // 容器空了就地回收，避免长期驻留遮挡（pointer-events:none 已兜底，这里只是整洁）
      if (host !== null && host.isConnected && host.childElementCount === 0) {
        host.remove()
        host = null
      }
    }, FADE_MS)
  }, REMOVE_MS)
}
