// @vlln/dsh-plugin-taskboard 浏览器 half（DSH-8 五轮反馈）：body 级 Portal。
//
// 为什么必须 portal：本插件的 UI 挂在 shell.overlay 槽位，宿主把它放进 AppFrame 的
// overlayLayer（position:absolute + z-index:20，构成 stacking context）。better-sidebar
// 的面板宿主 [data-dsh-panel-host] 直接挂在 document.body 下、z-index:25 —— 20 < 25，
// 我们内部写多大的 z-index 都会被困在 overlayLayer 里压不过侧栏（全屏时侧栏的关闭按钮
// 等浮在全屏层上面）。把全视口浮层 portal 到 body 后，我们以 body 直接子元素的身份
// 参与 root stacking context，才能完全浮在 better-sidebar 上面。
//
// 层级契约（styles.ts 同步维护）：
//   overlayLayer(app 内浮层) 20 < better-sidebar 宿主 25 < taskboard 26/28/29 < ui-cordis
//   动态插件面板 30。夹在中间 = 盖住侧栏、不挡 cordis 审批弹层。
// 六轮反馈补充：z-index 只决定「画在谁上面」；点击拦截由 pointer-events 决定——
// tb-backdrop 现为 pe:none（面板外点击全部穿透，侧栏照常可点），只有 tb-panel 是 pe:auto，
// 与 better-sidebar 自身「宿主 pe:none + 面板 pe:auto」的浮动窗口语义一致。
import { createPortal } from 'react-dom'
import type { ReactNode } from 'react'

export function BodyPortal({ children }: { children: ReactNode }) {
  if (typeof document === 'undefined' || document.body === null) return null
  return createPortal(children, document.body)
}
