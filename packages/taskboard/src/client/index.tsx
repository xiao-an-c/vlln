// @vlln/dsh-plugin-taskboard 浏览器 half（构建前源码）。
// 契约：TS 模块命名导出 name / inject / apply；由 scripts/build.mjs 打包为
// .dsh-plugin/client.js（__ModuleLoader__.load 包装）。react 是 seed word。
//
// UI：侧边栏底部入口按钮（sidebar.footer.action）+ 全屏看板浮层（shell.overlay）。
// RPC：同源 fetch POST /taskboard-rpc（host half 的 webServer 前缀路由，见 ../rpc.ts 由 host 提供）。
//
// 本文件只做装配：注入样式（styles.ts）+ 注册两个 slots（EntryBtn / App）；组件、文案与
// 开关状态、RPC 封装分别归类在 components/、state.ts、rpc.ts。
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import type { BoardClientContext } from './components/App'
import { APP_NAME } from './state'
import { injectTaskboardStyles } from './styles'
import { EntryBtn } from './components/EntryBtn'
import { App } from './components/App'

export const name = '@vlln/dsh-plugin-taskboard'

// DSH-10：App 需要 ctx.sessions（会话清单存在性检查 + open）——inject 边仅是加载/预取元数据，
// 运行时 apply 先于本插件挂载，App 在点击时才读取快照
export const inject = ['timer', 'slots', 'sessions']

/** slots 服务的本地结构类型（官方 SlotMap 只声明了已知槽位，实际槽位名是开放字符串） */
interface SlotsService {
  inject(name: string, register: () => unknown): unknown
  register(options: { name: string; id: string; order?: number; label?: string }, component: unknown): unknown
}

export function apply(ctx: ClientContext): void {
  injectTaskboardStyles()

  ctx.inject(['slots'], (scope) => {
    const slots = scope.slots as unknown as SlotsService
    slots.inject('sidebar.footer.action', function () {
      return slots.register(
        { name: 'sidebar.footer.action', id: 'tb-entry', order: 30, label: APP_NAME },
        function () { return <EntryBtn /> },
      )
    })
    slots.inject('shell.overlay', function () {
      return slots.register(
        { name: 'shell.overlay', id: 'tb-board', order: 40, label: APP_NAME },
        function () { return <App ctx={ctx as unknown as BoardClientContext} /> },
      )
    })
  })
}
