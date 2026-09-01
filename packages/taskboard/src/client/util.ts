// @vlln/dsh-plugin-taskboard 浏览器 half：展示工具函数（纯函数）。
import type { AcceptanceSourceInfo } from './types'

/** ISO 时间戳 → 「YYYY-MM-DD HH:mm」本地展示（createdAt/updatedAt/评论时间共用） */
export function formatDateTime(iso: string): string {
  return iso.slice(0, 16).replace('T', ' ')
}

/** 统一错误文案提取（Error 优先，退化为 String） */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** 长会话 id 截断展示：超过 max 取前 max 位加省略号 */
export function truncate(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) + '…' : text
}

/**
 * DSH-14：任务自身 + 全部后代任务 id 集合（选主任务时的非法候选——挂到后代会成环）。
 * BFS 沿 parentTaskId 反向索引展开；visited 集合防御存量数据里可能存在的环。
 * parentTaskId 缺失（旧 host 响应）按顶层任务处理（== null 同时接住 undefined）。
 */
export function descendantIdsOf(tasks: Array<{ id: string; parentTaskId: string | null }>, rootId: string): Set<string> {
  const childrenOf: Record<string, string[]> = {}
  for (const t of tasks) {
    if (t.parentTaskId == null || t.id === t.parentTaskId) continue
    const list = childrenOf[t.parentTaskId]
    if (list === undefined) childrenOf[t.parentTaskId] = [t.id]
    else list.push(t.id)
  }
  const out = new Set<string>([rootId])
  const queue = [rootId]
  while (queue.length > 0) {
    const current = queue.pop()!
    for (const childId of childrenOf[current] ?? []) {
      if (out.has(childId)) continue
      out.add(childId)
      queue.push(childId)
    }
  }
  return out
}

// ---- DSH-50：验收人视图（放权标记的客户端防御消费面） ----

/** 归一后的验收人视图：effective = 有效验收人；inheritedFrom = 继承来源（null = 默认值场景） */
export interface AcceptanceView {
  effective: 'human' | 'planner'
  inheritedFrom: AcceptanceSourceInfo | null
}

/**
 * DSH-50：从任务视图归一出验收人视图（详情徽标 / 卡片角标 / 按钮文案共用同一份，渲染不打架）。
 * 防御口径（旧 host 响应缺 effectiveAcceptanceBy/inheritedFrom 字段的混合窗口绝不崩溃）：
 * - effective：只认 'planner'（host 三级解析后的放权态）；缺省、'human' 或任何脏值一律按 'human'；
 * - inheritedFrom：接受 {id, identifier} 形状（identifier 非空串才采信，id 缺省归 ''）；
 *   兼容 string 形状（视为 identifier）；其余形状按 null（默认值场景，不标「继承自」）。
 */
export function acceptanceViewOf(task: { effectiveAcceptanceBy?: unknown; inheritedFrom?: unknown }): AcceptanceView {
  const effective = task.effectiveAcceptanceBy === 'planner' ? 'planner' : 'human'
  const raw: unknown = task.inheritedFrom
  let inheritedFrom: AcceptanceSourceInfo | null = null
  if (typeof raw === 'string' && raw !== '') {
    inheritedFrom = { id: '', identifier: raw }
  } else if (raw !== null && typeof raw === 'object' && typeof (raw as { identifier?: unknown }).identifier === 'string' && (raw as { identifier: string }).identifier !== '') {
    const shape = raw as { id?: unknown; identifier: string }
    inheritedFrom = { id: typeof shape.id === 'string' ? shape.id : '', identifier: shape.identifier }
  }
  return { effective, inheritedFrom }
}

/**
 * DSH-50：验收人徽标文案（TaskDetail 徽标与文案断言共用）——三种组合一处收口：
 * human → 「验收：人类」；planner 且无继承来源 → 「验收：规划助手」；
 * planner 且继承自有值 → 「验收：规划助手（继承自 DSH-XX）」（XX = 最近显式祖先 identifier）。
 */
export function acceptanceBadgeText(view: AcceptanceView): string {
  if (view.effective !== 'planner') return '验收：人类'
  return view.inheritedFrom !== null
    ? `验收：规划助手（继承自 ${view.inheritedFrom.identifier}）`
    : '验收：规划助手'
}
