// @vlln/dsh-plugin-taskboard 浏览器 half：展示工具函数（纯函数）。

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
