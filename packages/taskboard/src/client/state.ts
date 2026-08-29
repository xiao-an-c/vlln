// @vlln/dsh-plugin-taskboard 浏览器 half：看板文案常量 + 浮层开关状态（模块级单例）。
// 开关状态是 EntryBtn（侧栏入口）与 App（全屏浮层）的共享源；apply 只装一次，
// 模块级单例与原单文件 apply 闭包形态行为一致。
// 状态/优先级的取值集合复用 host 领域常量（../types），这里只负责中文文案与展示顺序。
import { useState, useEffect } from 'react'
import type { TaskStatus, TaskPriority } from '../types'

// DSH-12 项目更名：Taskboard → AIDO（爱做）。
// AIDO = "AI Do"：AI 像人类用待办清单一样，在这里领任务、干活、交验收。
// 只改品牌展示名；包名 / 模型工具名（taskboard_*）/ RPC 路由 / 存储文件等内部标识
// 保持 taskboard 词干不变（已安装身份与既有 prompt 契约的兼容性，见 README「命名」）。
export const APP_NAME = 'AIDO'
export const APP_SUB = 'AI 任务清单'
export const APP_TITLE = 'AIDO（爱做）· AI 任务清单'

/** 看板列顺序与列头文案 */
export const STATUS_ORDER: TaskStatus[] = ['backlog', 'todo', 'in_progress', 'in_review', 'blocked', 'done', 'canceled']
export const STATUS_LABELS: Record<TaskStatus, string> = {
  backlog: '待批准', todo: '待认领', in_progress: '进行中', in_review: '待验收',
  blocked: '受阻', done: '已完成', canceled: '已取消',
}
export const PRIORITY_LABELS: Record<TaskPriority, string> = { low: '低', medium: '中', high: '高', urgent: '紧急' }

/** DSH-12：完成类列（done/canceled）折叠阈值 —— 超过该数量自动折叠成紧凑摘要，手动展开后记忆选择 */
export const FOLD_STATUSES: TaskStatus[] = ['done', 'canceled']
export const FOLD_THRESHOLD = 6

let open = false
const subscribers = new Set<(value: boolean) => void>()

/** 浮层开关（EntryBtn 与 App 共享的模块级单例） */
export function setOpen(value: boolean): void {
  open = value
  subscribers.forEach((notify) => { notify(value) })
}

/** 订阅浮层开关：[isOpen, setOpen] */
export function useOpen(): [boolean, typeof setOpen] {
  const [isOpen, setIsOpen] = useState(open)
  useEffect(function () {
    subscribers.add(setIsOpen)
    return function () { subscribers.delete(setIsOpen) }
  }, [])
  return [isOpen, setOpen]
}
