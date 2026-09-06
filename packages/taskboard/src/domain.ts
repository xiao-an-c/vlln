// @vlln/dsh-plugin-taskboard 任务域。
// - 任务内容管理（人类专属）：编辑标题/描述/优先级/分类/执行模式 + 硬删除任务（含评论清理），模型工具刻意不提供
// - 任务分类：每工作区可建/重命名/删除分类，纯过滤器（不拆分工作区），任务可挂/改分类
// - 执行模式（agent preset）：任务可挂 presetId 覆盖项目默认；null = 跟随项目
// - 人类权威状态迁移（approve/accept/return/unblock/cancel/reopen）与人工评论
// - 主任务批量操作（DSH-30/41）：cascade 随 approve/cancel/reopen/accept 生效——主任务迁移后，
//   其后代中状态仍属该动作 from 的一并执行相同迁移；不匹配的后代跳过并列 skipped 明细
// - 显式前置依赖（DSH-29）：dependsOn 声明串行链（done/canceled 解除），环检测覆盖
//   parentTaskId + dependsOn 两类边的并集（混环会让调度器死锁）
// - 验收权放权（DSH-47）：acceptanceBy 显式标记 + effectiveAcceptanceBy 三级解析
//   （本任务显式值 → 沿 parentTaskId 最近显式祖先 → 默认根 human/子 planner）；
//   写入口仅人类专属 taskboard.task.acceptance，taskUpdate/draft_update 白名单刻意排除
// - 查询：列表分页过滤（状态/分类/搜索）+ 任务详情（含评论）
// 七状态生命周期与乐观版本 CAS 的约定见 README「功能」。
import { fail, str, optStr, version, field, newId } from './validate'
import { findProject, findTask } from './store'
import {
  STATUSES, PRIORITIES, PAGE_SIZE, HUMAN_ACTIONS, normalizeAcceptanceBy,
  type Category, type Comment, type Project, type RelatedTaskView, type Task, type TaskStore,
} from './types'
import type { PresetRegistry } from './presets'

/** 每任务评论上限（超过时裁掉最旧的） */
const MAX_COMMENTS_PER_TASK = 200

/**
 * DSH-47：验收权放权三级解析结果（publicTask 视图字段 effectiveAcceptanceBy/inheritedFrom 的来源）。
 */
export interface AcceptanceResolution {
  /** 有效验收人：'human' = 人类验收；'planner' = 放权给规划助手 */
  effective: 'human' | 'planner'
  /** 继承来源（最近一个显式设置验收权的祖先 id + identifier）；null = 本任务显式值或默认值（非继承，UI 不标「继承自」） */
  inheritedFrom: { id: string; identifier: string } | null
}

/**
 * DSH-47：有效验收人三级解析（纯函数，tasks 为 store.tasks 快照、task 为待解析任务）：
 * 1. 本任务显式值（'human'/'planner'）直接生效（inheritedFrom = null）；
 * 2. 无显式值沿 parentTaskId 向上取最近显式祖先的值（inheritedFrom = 该祖先 id+identifier；
 *    就近优先——子任务显式值会遮蔽更上层主任务的值，逃生门因此双向可用）；
 * 3. 链上无任何显式值回落默认：根任务（无 parentTaskId）= 'human'（人类权威是起点），
 *    子任务 = 'planner'（子任务交验默认进助手验收回合），inheritedFrom = null（默认而非继承）。
 * visited 集合防御存量脏数据父链成环（父链互指）时死循环。语义：主任务放权 → 整棵子树继承；
 * 主任务显式收回 → 整棵子树继承人类验收（覆盖子任务默认放权 =「主任务一键收回」）。
 */
export function effectiveAcceptanceBy(tasks: Task[], task: Task): AcceptanceResolution {
  const explicit = (t: Task) => t.acceptanceBy === 'human' || t.acceptanceBy === 'planner' ? t.acceptanceBy : undefined
  const self = explicit(task)
  if (self !== undefined) return { effective: self, inheritedFrom: null }
  const seen = new Set<string>([task.id])
  let cursorId = task.parentTaskId ?? null
  while (cursorId !== null && !seen.has(cursorId)) {
    seen.add(cursorId)
    const ancestor = tasks.find((t) => t.id === cursorId)
    if (ancestor === undefined) break
    const found = explicit(ancestor)
    if (found !== undefined) {
      return { effective: found, inheritedFrom: { id: ancestor.id, identifier: ancestor.identifier } }
    }
    cursorId = ancestor.parentTaskId ?? null
  }
  return { effective: task.parentTaskId != null ? 'planner' : 'human', inheritedFrom: null }
}

/**
 * DSH-41：支持级联（cascade）的人类动作白名单。
 * unblock / return_todo 刻意不支持（批量场景弱）——携带 cascade 时拒 TASK_INVALID_INPUT 并列出支持动作。
 */
const CASCADE_ACTIONS = new Set(['approve', 'cancel', 'reopen', 'accept'])

/**
 * DSH-30/41：级联迁移后代的系统评论文案（拼进「随主任务 X-XX 一键<动作中文>」）。
 * approve 保持 DSH-30 原文（「批准 → 待认领」），其余动作按各自语义命名。
 */
const CASCADE_ACTION_LABELS: Record<string, string> = {
  approve: '批准 → 待认领',
  cancel: '取消',
  reopen: '重开',
  accept: '验收',
}

/** taskboard.task.create 的输入（人类看板 / 弹窗） */
interface CreateTaskInput {
  projectId: unknown
  title: unknown
  description?: unknown
  priority?: unknown
  startStatus?: unknown
  categoryId?: unknown
  newCategory?: unknown
  presetId?: unknown
  /** DSH-14：创建时直接挂到主任务上（同项目、防环） */
  parentTaskId?: unknown
  /** DSH-29：创建时声明前置依赖（数组元素为任务 id/identifier，同项目、防环） */
  dependsOn?: unknown
}

/**
 * 任务域操作面：分类管理、任务内容管理（人类专属）、人类权威状态迁移与评论、查询视图。
 * 另导出供 agent/auto 复用的原语（publicTask/touch/addComment 等）。
 */
export interface TaskDomain {
  normCategories(p: Project): Category[]
  findCat(p: Project, categoryId: string): Category | null
  publicCats(p: Project): Array<{ id: string; name: string }>
  uniqueCatName(p: Project, name: string, exceptId: string | null): void
  makeCat(p: Project, name: string): Category
  resolveCategoryId(p: Project, categoryId: unknown, newCategory: unknown): string | null
  publicTask(t: Task): Record<string, unknown>
  touch(t: Task): void
  addComment(task: Task, author: string, body: string, isSystem: boolean): Comment
  createTask(args: Record<string, unknown>): Record<string, unknown>
  /** 规划助手起草（DSH-20）：强制 backlog 的任务创建 + 系统评论留痕，等待人类审批 */
  draftTask(args: Record<string, unknown>): Record<string, unknown>
  /** 规划助手改草稿（DSH-20）：CAS + 仅 backlog 可改；todo 后的修改权归人类/Worker 流程 */
  draftUpdate(args: Record<string, unknown>): Record<string, unknown>
  taskUpdate(args: Record<string, unknown>): Record<string, unknown>
  /** 验收权放权/收回（DSH-47，人类专属）：CAS 设 acceptanceBy 并留系统评论；模型工具刻意不提供 */
  taskAcceptance(args: Record<string, unknown>): Record<string, unknown>
  taskDelete(args: Record<string, unknown>): Record<string, unknown>
  categoryCreate(args: Record<string, unknown>): Record<string, unknown>
  categoryRename(args: Record<string, unknown>): Record<string, unknown>
  categoryDelete(args: Record<string, unknown>): Record<string, unknown>
  humanTransition(args: Record<string, unknown>): Record<string, unknown>
  humanComment(args: Record<string, unknown>): Record<string, unknown>
  listTasks(args: Record<string, unknown>): Record<string, unknown>
  taskDetail(args: Record<string, unknown>): Record<string, unknown>
  /** 依赖序：是否存在未完成依赖子任务（自动派工过滤谓词） */
  /** 依赖序（DSH-29 扩展）：是否存在未完成依赖（未完成子任务 ∪ 未完成 dependsOn 前置，派工过滤谓词） */
  hasOpenDependencies(taskId: string): boolean
  /** 依赖闸门：仍有未完成子任务/前置依赖时抛 TASK_BLOCKED_BY_SUBTASKS（认领/提交验收前调用） */
  guardDependencies(task: Task, verb: string): void
  /** 有效验收人三级解析（DSH-47）：本任务显式值 → 最近显式祖先 → 默认根 human/子 planner */
  effectiveAcceptanceBy(task: Task): AcceptanceResolution
  /** 关联上下文（自动派工指令用）：主任务 + 子任务清单 + dependsOn 前置清单 */
  relatedOf(task: Task): { parent: Task | null; subtasks: Task[]; dependsOn: Task[] }
}

/** 构建任务域（闭包持有 store 与 persist，各写操作完成后统一落盘） */
export function createDomain({ store, persist, presets }: { store: TaskStore; persist: () => void; presets: PresetRegistry }): TaskDomain {
  // ---- presetId（执行模式）：归一化与校验（known 在服务缺失时放行） ----
  function normPresetId(raw: unknown): string | null {
    if (raw === undefined || raw === null || raw === '') return null
    const id = str(raw, 'presetId', 64)
    if (!presets.known(id)) fail('TASK_INVALID_INPUT', `unknown presetId: ${id}`)
    return id
  }

  // ---- 任务关联（DSH-14 子任务 ↔ 主任务，Obsidian 式双向链接） ----
  /** 关联任务摘要视图（详情抽屉的 主任务/子任务 行共用） */
  function relatedView(t: Task): RelatedTaskView {
    return { id: t.id, identifier: t.identifier, title: t.title, status: t.status }
  }

  // ---- 依赖序（DSH-14 返工：子任务是依赖项，先执行子任务） ----
  /** 依赖解除判定：done = 依赖已交付；canceled = 人类取消该依赖（同样不再阻塞） */
  function dependencyResolved(t: Task): boolean {
    return t.status === 'done' || t.status === 'canceled'
  }
  /** 某任务的全部子任务（父链接反向索引） */
  function subtasksOf(taskId: string): Task[] {
    return store.tasks.filter((t) => t.parentTaskId === taskId)
  }
  /**
   * DSH-30：某任务的全部后代（沿 parentTaskId 向下 BFS 展开，含孙代）。
   * client 侧 descendantIdsOf（client/util.ts）是同款先例；host 侧独立实现：
   * visited 集合防御存量脏数据成环（父链互指）——级联展开绝不挂死。
   */
  function descendantsOf(taskId: string): Task[] {
    // 一次扫描建父链接反向索引：childrenOf[父 id] = 子任务清单（自引用边视为无主任务丢弃）
    const childrenOf = new Map<string, Task[]>()
    for (const t of store.tasks) {
      if (t.parentTaskId == null || t.parentTaskId === t.id) continue
      const list = childrenOf.get(t.parentTaskId)
      if (list === undefined) childrenOf.set(t.parentTaskId, [t])
      else list.push(t)
    }
    const out: Task[] = []
    const visited = new Set<string>([taskId])
    let cursor = 0
    const queue = [taskId]
    while (cursor < queue.length) {
      const current = queue[cursor++]
      for (const child of childrenOf.get(current) ?? []) {
        if (visited.has(child.id)) continue
        visited.add(child.id)
        out.push(child)
        queue.push(child.id)
      }
    }
    return out
  }
  /** 某任务 dependsOn 引用的前置任务清单（按存储 id 序；悬空引用——已删任务等——跳过） */
  function dependsOnTasksOf(taskId: string): Task[] {
    const self = store.tasks.find((t) => t.id === taskId)
    if (self === undefined || !Array.isArray(self.dependsOn)) return []
    return self.dependsOn
      .map((id) => store.tasks.find((t) => t.id === id))
      .filter((t): t is Task => t !== undefined)
  }
  /** 未完成的依赖子任务：status 不是 done/canceled 的子任务，阻塞主任务的认领/提交验收/自动派工 */
  function openSubtasksOf(taskId: string): Task[] {
    return subtasksOf(taskId).filter((t) => !dependencyResolved(t))
  }
  /** 未完成的前置依赖（DSH-29）：dependsOn 引用里尚未 done/canceled 的任务，同样阻塞派工/认领/提交验收 */
  function openDependsOnOf(taskId: string): Task[] {
    return dependsOnTasksOf(taskId).filter((t) => !dependencyResolved(t))
  }
  /** 是否存在未完成依赖（未完成子任务 ∪ 未完成前置依赖；自动派工过滤谓词与依赖闸门共用） */
  function hasOpenDependencies(taskId: string): boolean {
    return openSubtasksOf(taskId).length > 0 || openDependsOnOf(taskId).length > 0
  }
  /** 依赖进度视图：total = 子任务总数；done = 已解除依赖数（done+canceled）；open = 仍阻塞数 */
  function subtaskProgress(taskId: string): { total: number; done: number; open: number } {
    const subs = subtasksOf(taskId)
    const done = subs.filter(dependencyResolved).length
    return { total: subs.length, done, open: subs.length - done }
  }
  /** 关联上下文（自动派工指令用）：主任务 + 子任务清单 + dependsOn 前置清单 */
  function relatedOf(task: Task): { parent: Task | null; subtasks: Task[]; dependsOn: Task[] } {
    const parent = task.parentTaskId != null ? store.tasks.find((t) => t.id === task.parentTaskId) ?? null : null
    return { parent, subtasks: subtasksOf(task.id), dependsOn: dependsOnTasksOf(task.id) }
  }
  /** 依赖闸门：仍有未完成依赖（子任务/前置依赖）时拒绝（认领/提交验收），错误分列两类依赖的编号 */
  function guardDependencies(task: Task, verb: string): void {
    const openSubs = openSubtasksOf(task.id)
    const openDeps = openDependsOnOf(task.id)
    if (openSubs.length === 0 && openDeps.length === 0) return
    const parts: string[] = []
    if (openSubs.length > 0) parts.push(`${openSubs.length} 个未完成子任务（${openSubs.map((t) => t.identifier).join('、')}）`)
    if (openDeps.length > 0) parts.push(`${openDeps.length} 个未完成前置依赖（${openDeps.map((t) => t.identifier).join('、')}）`)
    fail('TASK_BLOCKED_BY_SUBTASKS', `依赖未完成：${task.identifier} 有 ${parts.join('、')}。子任务与前置依赖都是依赖项，需先完成全部依赖（或由人类取消/解除）才能${verb}本任务。`)
  }

  /**
   * 解析并校验 parentTaskId：主任务必须存在且属于同一项目；不得指向自己；
   * 沿主任务祖先链上溯检测环（visited 集合同时防御存量数据里可能存在的环）。
   * undefined/null/'' 归一为 null（= 顶层任务/解除关联）。
   */
  function resolveParentId(project: Project, selfId: string | null, raw: unknown): string | null {
    if (raw === undefined || raw === null || raw === '') return null
    const parentId = str(raw, 'parentTaskId', 64)
    const parent = findTask(store, parentId)
    if (parent.projectId !== project.id) fail('TASK_INVALID_INPUT', '主任务必须属于同一个工作区（项目）')
    if (parent.id === selfId) fail('TASK_CYCLE', '任务不能把自己设为主任务')
    const seen = new Set<string>()
    if (selfId !== null) seen.add(selfId)
    let cursor: Task | undefined = parent
    while (cursor !== undefined && !seen.has(cursor.id)) {
      seen.add(cursor.id)
      const nextId: string | null = cursor.parentTaskId ?? null
      cursor = nextId === null ? undefined : store.tasks.find((t) => t.id === nextId)
    }
    if (cursor !== undefined) {
      fail('TASK_CYCLE', `cannot link ${parent.identifier} as parent: it would create a parent-task cycle`)
    }
    return parent.id
  }

  // ---- 显式前置依赖（DSH-29 串行编排：并行 = 不声明 dependsOn，串行 = depends_on 链） ----
  /** 并集边目标：某任务沿 parentTaskId 与 dependsOn 两类边指向的全部「先决任务」id（环检测用） */
  function unionEdgeTargetsOf(taskId: string): string[] {
    const t = store.tasks.find((x) => x.id === taskId)
    if (t === undefined) return []
    const targets: string[] = []
    if (t.parentTaskId != null) targets.push(t.parentTaskId)
    if (Array.isArray(t.dependsOn)) targets.push(...t.dependsOn)
    return targets
  }
  /**
   * 环检测（覆盖两类边的并集）：从 selfId 的出边出发沿 parentTaskId + dependsOn 边上溯，
   * 若能绕回 selfId 即成环——两类边混环会让调度器互相等待死锁，必须一并拒绝。
   * selfDependsOverride：本任务 dependsOn 的候选值（尚未落 store，走参数覆盖）；传 undefined
   * = 检查 store 现状（parentTaskId 变更后的兜底断言）。visited 集合同时防御存量脏数据成环时死循环。
   */
  function assertNoUnionCycle(selfId: string, selfDependsOverride?: string[]): void {
    const self = store.tasks.find((t) => t.id === selfId)
    const stack: string[] = []
    if (self !== undefined && self.parentTaskId != null) stack.push(self.parentTaskId)
    stack.push(...(selfDependsOverride ?? (Array.isArray(self?.dependsOn) ? self.dependsOn : [])))
    const seen = new Set<string>([selfId])
    while (stack.length > 0) {
      const current = stack.pop()!
      if (current === selfId) fail('TASK_CYCLE', `cannot add dependency of ${selfId}: it would close a parent/dependsOn cycle (scheduler deadlock)`)
      if (seen.has(current)) continue
      seen.add(current)
      stack.push(...unionEdgeTargetsOf(current))
    }
  }
  /**
   * 解析并校验 dependsOn：每个元素支持任务 id 或 identifier，必须存在且属于同一项目；
   * 不得包含自身；去重保序；沿两类边并集做环检测。undefined/null/''/空数组归一为 null（= 无前置）。
   */
  function resolveDependsOn(project: Project, selfId: string | null, raw: unknown): string[] | null {
    if (raw === undefined || raw === null || raw === '') return null
    if (!Array.isArray(raw)) fail('TASK_INVALID_INPUT', 'dependsOn must be an array of task ids/identifiers')
    const ids: string[] = []
    for (const item of raw) {
      const dep = findTask(store, str(item, 'dependsOn', 64))
      if (dep.projectId !== project.id) fail('TASK_INVALID_INPUT', '前置依赖必须属于同一个工作区（项目）')
      if (dep.id === selfId) fail('TASK_CYCLE', '任务不能把自己设为前置依赖')
      if (!ids.includes(dep.id)) ids.push(dep.id)
    }
    if (selfId !== null) assertNoUnionCycle(selfId, ids)
    return ids.length === 0 ? null : ids
  }

  // ---- 乐观版本 CAS：写操作共用「读任务 + 校验版本」原语 ----
  function casTask(args: Record<string, unknown>): Task {
    const task = findTask(store, str(field(args, 'taskId', 'task_id'), 'taskId', 64))
    const expected = version(args.version)
    if (task.version !== expected) {
      fail('TASK_STALE_VERSION', `${task.identifier} moved on (current version ${task.version}); reread and retry`)
    }
    return task
  }

  // ---- categories（工作区内纯过滤器分组） ----
  function normCategories(p: Project): Category[] {
    if (!Array.isArray(p.categories)) p.categories = []
    return p.categories
  }
  function findCat(p: Project, categoryId: string): Category | null {
    return normCategories(p).find((c) => c.id === categoryId) ?? null
  }
  function publicCats(p: Project): Array<{ id: string; name: string }> {
    return normCategories(p).map((c) => ({ id: c.id, name: c.name }))
  }
  function uniqueCatName(p: Project, name: string, exceptId: string | null): void {
    const clash = normCategories(p).some((c) => c.id !== exceptId && c.name === name)
    if (clash) fail('CATEGORY_EXISTS', `分类「${name}」已存在于该工作区`)
  }
  function makeCat(p: Project, name: string): Category {
    const c: Category = { id: newId('cat'), name, createdAt: new Date().toISOString() }
    normCategories(p).push(c)
    return c
  }
  function resolveCategoryId(p: Project, categoryId: unknown, newCategory: unknown): string | null {
    if (newCategory !== undefined && newCategory !== null && newCategory !== '') {
      const name = str(newCategory, 'newCategory', 40)
      const existing = normCategories(p).find((c) => c.name === name)
      return existing !== undefined ? existing.id : makeCat(p, name).id
    }
    if (categoryId === undefined || categoryId === null || categoryId === '') return null
    const cat = findCat(p, str(categoryId, 'categoryId', 64))
    if (cat === null) fail('TASK_INVALID_INPUT', `unknown categoryId: ${String(categoryId)}`)
    return cat.id
  }

  // ---- 对外只读视图（裁掉内部字段，null 归一） ----
  /** 对外只读任务视图：裁掉 store 内部形态差异，可选字段归一为 null；
   *  附带依赖进度（subtaskTotal/Done/Open，DSH-14 返工）与前置依赖视图（dependsOn/dependsOnOpen，
   *  DSH-29），看板卡片与模型工具共用同一数据源 */
  function publicTask(t: Task) {
    const progress = subtaskProgress(t.id)
    const depTasks = dependsOnTasksOf(t.id)
    // DSH-47：有效验收人三级解析（列表与详情视图同源；子5 徽标与子4 自动触发据此判定）
    const acceptance = effectiveAcceptanceBy(store.tasks, t)
    return {
      id: t.id, identifier: t.identifier, projectId: t.projectId, title: t.title, description: t.description,
      status: t.status, priority: t.priority, labels: t.labels, version: t.version, claimedBy: t.claimedBy,
      reviewResult: t.reviewResult, createdAt: t.createdAt, updatedAt: t.updatedAt,
      categoryId: t.categoryId ?? null,
      presetId: t.presetId ?? null,
      sessionId: t.sessionId ?? null,
      parentTaskId: t.parentTaskId ?? null,
      /** DSH-29：前置依赖 id 清单（null/缺省归一空数组 = 无前置）与未解除计数（done/canceled 解除） */
      dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn : [],
      dependsOnOpen: depTasks.filter((d) => !dependencyResolved(d)).length,
      subtaskTotal: progress.total,
      subtaskDone: progress.done,
      subtaskOpen: progress.open,
      /** DSH-47：有效验收人（三级解析）与继承来源（null = 本任务显式值或默认值，非继承） */
      effectiveAcceptanceBy: acceptance.effective,
      inheritedFrom: acceptance.inheritedFrom,
    }
  }
  /** 乐观版本 +1 并刷新 updatedAt（所有写操作的收口，CAS 的版本来源） */
  function touch(t: Task): void {
    t.version += 1
    t.updatedAt = new Date().toISOString()
  }
  /** 追加评论并裁掉超出上限的最旧评论 */
  function addComment(task: Task, author: string, body: string, isSystem: boolean): Comment {
    const comment: Comment = { id: newId('comment'), taskId: task.id, author, body, system: isSystem === true, at: new Date().toISOString() }
    store.comments.push(comment)
    pruneOldComments(task.id)
    return comment
  }
  // 裁剪只保留最近的 MAX_COMMENTS_PER_TASK 条（store.comments 全局扁平，按 taskId 过滤后重建）
  function pruneOldComments(taskId: string): void {
    const mine = store.comments.filter((c) => c.taskId === taskId)
    if (mine.length <= MAX_COMMENTS_PER_TASK) return
    const keepIds = new Set(mine.slice(-MAX_COMMENTS_PER_TASK).map((c) => c.id))
    store.comments = store.comments.filter((c) => c.taskId !== taskId || keepIds.has(c.id))
  }

  // ---- 任务内容管理（人类专属） ----
  /** 创建任务：分配项目内自增编号 identifier，起始状态仅限 backlog/todo */
  function createTask(args: Record<string, unknown>) {
    const input = args as unknown as CreateTaskInput
    const project = findProject(store, str(input.projectId, 'projectId', 64))
    const title = str(input.title, 'title', 200)
    const description = optStr(input.description, 'description', 20000)
    const priority = input.priority === undefined ? 'medium' : str(input.priority, 'priority', 16)
    if (!PRIORITIES.includes(priority as never)) fail('TASK_INVALID_INPUT', `unknown priority: ${priority}`)
    const start = input.startStatus === undefined ? 'backlog' : str(input.startStatus, 'startStatus', 16)
    if (start !== 'backlog' && start !== 'todo') fail('TASK_INVALID_INPUT', 'a task can only be created as backlog or todo')
    const categoryId = resolveCategoryId(project, input.categoryId, input.newCategory)
    const presetId = normPresetId(input.presetId)
    const parentTaskId = resolveParentId(project, null, input.parentTaskId)
    // DSH-29：创建时即可声明前置依赖（新任务尚无入边，无混环风险；自引用因 id 未存在自然被拒）
    const dependsOn = resolveDependsOn(project, null, input.dependsOn)
    store.seq[project.key] = (store.seq[project.key] ?? 0) + 1
    const now = new Date().toISOString()
    const task: Task = {
      id: newId('task'), identifier: `${project.key}-${store.seq[project.key]}`, projectId: project.id,
      title, description, status: start, priority: priority as Task['priority'], labels: [],
      categoryId, version: 1, claimedBy: null, reviewResult: '', createdAt: now, updatedAt: now,
      presetId, parentTaskId, dependsOn,
    }
    store.tasks.push(task)
    persist()
    return { task: publicTask(task), categories: publicCats(project) }
  }

  // ---- 规划助手起草（DSH-20：规划阶段的模型落点；批准权仍在人类） ----
  /** 起草任务：复用 createTask 但强制 startStatus='backlog'（规划助手不允许直接进 todo），附系统评论留痕 */
  function draftTask(args: Record<string, unknown>) {
    const created = createTask({ ...args, startStatus: 'backlog' })
    const view = created.task as { id: string }
    const task = findTask(store, view.id)
    addComment(task, 'aido:planner', '由 AI工作面板 规划助手起草（backlog，等待人类审批后才会派工）。', true)
    persist()
    return created
  }

  /** 修改草稿：CAS + 仅 backlog 状态可改（approve 进入 todo 后，改权归人类编辑/Worker 流程） */
  function draftUpdate(args: Record<string, unknown>) {
    const task = casTask(args)
    if (task.status !== 'backlog') {
      fail('TASK_INVALID_TRANSITION', `${task.identifier} 已不是草稿（现为 ${task.status}）：规划助手只能修改 backlog 中的草稿，其余修改请在看板由人类操作`)
    }
    if (!applyFieldUpdate(task, args)) {
      fail('TASK_INVALID_INPUT', 'nothing to update: pass title/description/priority/categoryId/parentTaskId/dependsOn')
    }
    touch(task)
    persist()
    return { task: publicTask(task) }
  }

  /** 单字段更新器：args 有该键才应用；返回是否发生了变更 */
  function applyFieldUpdate(task: Task, args: Record<string, unknown>): boolean {
    // DSH-47：acceptanceBy 刻意不在本白名单——放权的唯一写入口是人类专属
    // taskboard.task.acceptance，编辑弹窗（taskUpdate）与助手草稿更新（draftUpdate）
    // 都不得间接改动放权标记（批准权/验收权的权威分离）；出现即明确拒绝而非静默忽略
    if (args.acceptanceBy !== undefined) {
      fail('TASK_INVALID_INPUT', 'acceptanceBy cannot be changed via task update; use taskboard.task.acceptance (human only)')
    }
    let changed = false
    if (args.title !== undefined) {
      task.title = str(args.title, 'title', 200)
      changed = true
    }
    if (args.description !== undefined) {
      task.description = optStr(args.description, 'description', 20000)
      changed = true
    }
    if (args.priority !== undefined) {
      const priority = str(args.priority, 'priority', 16)
      if (!PRIORITIES.includes(priority as never)) fail('TASK_INVALID_INPUT', `unknown priority: ${priority}`)
      task.priority = priority as Task['priority']
      changed = true
    }
    if (args.categoryId !== undefined) {
      const project = findProject(store, task.projectId)
      const cid = (args.categoryId === null || args.categoryId === '') ? null : str(args.categoryId, 'categoryId', 64)
      if (cid !== null && findCat(project, cid) === null) fail('TASK_INVALID_INPUT', `unknown categoryId: ${cid}`)
      task.categoryId = cid
      changed = true
    }
    if (args.presetId !== undefined) {
      task.presetId = normPresetId(args.presetId)
      changed = true
    }
    if (args.parentTaskId !== undefined) {
      const project = findProject(store, task.projectId)
      task.parentTaskId = resolveParentId(project, task.id, args.parentTaskId)
      // DSH-29：主任务边变更后对 store 现状做并集环断言——新主任务边若沿其他任务的
      // dependsOn 边绕回自身（混合环），resolveParentId 沿父链检测不到，这里兜底拒绝
      assertNoUnionCycle(task.id, undefined)
      changed = true
    }
    if (args.dependsOn !== undefined) {
      // DSH-29：draftUpdate/taskUpdate 均可改前置依赖（空数组/null = 清空全部前置）
      const project = findProject(store, task.projectId)
      task.dependsOn = resolveDependsOn(project, task.id, args.dependsOn)
      changed = true
    }
    return changed
  }

  /** 内容更新（CAS）：只允许字段编辑，不允许改状态；无可更新字段时直接报错 */
  function taskUpdate(args: Record<string, unknown>) {
    const task = casTask(args)
    if (!applyFieldUpdate(task, args)) {
      fail('TASK_INVALID_INPUT', 'nothing to update: pass title/description/priority/categoryId/presetId/parentTaskId/dependsOn')
    }
    touch(task)
    persist()
    return { task: publicTask(task) }
  }

  /**
   * 验收权放权/收回（DSH-47，人类专属权威操作，模型工具刻意不提供）：CAS 校验后显式设置
   * task.acceptanceBy 并留系统评论留痕。放权是加法不是转让——人类按钮（accept/return 等
   * HUMAN_ACTIONS）行为零改动，放权后人类仍可随时亲自验收；再次调用设回即收回。
   * 子任务的放权会被后代沿父链继承（见 effectiveAcceptanceBy），主任务设值即整棵子树生效。
   */
  function taskAcceptance(args: Record<string, unknown>) {
    const task = casTask(args)
    const acceptanceBy = normalizeAcceptanceBy(args.acceptanceBy)
    if (acceptanceBy === undefined) {
      fail('TASK_INVALID_INPUT', 'acceptanceBy must be "human" or "planner"')
    }
    task.acceptanceBy = acceptanceBy
    touch(task)
    addComment(task, 'human:web-client',
      acceptanceBy === 'planner' ? '验收权已放权给规划助手' : '验收权已收回，恢复人类验收', true)
    persist()
    return { task: publicTask(task) }
  }

  // 任务硬删除：人类专属权威操作（模型工具刻意不提供），CAS 防误删并发中任务；连同其评论一并清除；
  // 其子任务自动解除关联（回到顶层，不级联删除——子任务本身仍是独立任务）；
  // 其他任务 dependsOn 里对本任务的引用一并清理（DSH-29：删前置 = 自动解除对该前置的等待）
  function taskDelete(args: Record<string, unknown>) {
    const task = casTask(args)
    const removedComments = store.comments.filter((c) => c.taskId === task.id).length
    for (const child of store.tasks) {
      if (child.parentTaskId === task.id) child.parentTaskId = null
      if (Array.isArray(child.dependsOn) && child.dependsOn.includes(task.id)) {
        const next = child.dependsOn.filter((id) => id !== task.id)
        child.dependsOn = next.length > 0 ? next : null
      }
    }
    store.tasks = store.tasks.filter((t) => t.id !== task.id)
    store.comments = store.comments.filter((c) => c.taskId !== task.id)
    persist()
    return { deleted: true, id: task.id, identifier: task.identifier, removedComments }
  }

  // ---- 分类管理 ----
  /** 分类创建（工作区内唯一命名） */
  function categoryCreate(args: Record<string, unknown>) {
    const p = findProject(store, str(args.projectId, 'projectId', 64))
    const name = str(args.name, 'name', 40)
    uniqueCatName(p, name, null)
    const c = makeCat(p, name)
    persist()
    return { categories: publicCats(p), created: { id: c.id, name: c.name } }
  }
  /** 分类重命名（同样受工作区内唯一命名约束） */
  function categoryRename(args: Record<string, unknown>) {
    const p = findProject(store, str(args.projectId, 'projectId', 64))
    const name = str(args.name, 'name', 40)
    const c = findCat(p, str(args.categoryId, 'categoryId', 64))
    if (c === null) fail('CATEGORY_NOT_FOUND', `category not found: ${String(args.categoryId)}`)
    uniqueCatName(p, name, c.id)
    c.name = name
    persist()
    return { categories: publicCats(p) }
  }
  /** 分类删除：不删任务，已挂该分类的任务全部解除关联（categoryId 归 null） */
  function categoryDelete(args: Record<string, unknown>) {
    const p = findProject(store, str(args.projectId, 'projectId', 64))
    const cid = str(args.categoryId, 'categoryId', 64)
    const kept = normCategories(p).filter((c) => c.id !== cid)
    if (kept.length === normCategories(p).length) fail('CATEGORY_NOT_FOUND', `category not found: ${cid}`)
    p.categories = kept
    const unassigned = store.tasks.filter((t) => t.projectId === p.id && t.categoryId === cid)
    for (const t of unassigned) t.categoryId = null
    persist()
    return { categories: publicCats(p), unassigned: unassigned.length }
  }

  // ---- 人类权威状态迁移与评论 ----
  /**
   * 人类权威状态迁移：按 HUMAN_ACTIONS 表校验 from→to，目标非 in_progress 时清空认领；附可选 reason 系统评论。
   * DSH-30/41 一键批量操作：args.cascade === true 且 action ∈ {approve, cancel, reopen, accept} 时级联——
   * 主任务迁移后，收集其全部后代（沿 parentTaskId 向下展开，含孙代），其中 status 仍属
   * HUMAN_ACTIONS[action].from 的一并执行相同迁移（claimedBy 清空、touch 版本+1、逐条系统评论
   * 「随主任务 X-XX 一键<动作中文>」）；from 不匹配的后代跳过并列 skipped（记录原状态，不写评论、不动版本）。
   * 各动作语义由 HUMAN_ACTIONS 表统一表达：approve 只迁 backlog 后代（DSH-30 现状）；cancel 取消全部
   * 活跃后代（backlog/todo/in_progress/in_review/blocked → canceled）；reopen 重开 done/canceled 后代为
   * todo；accept 验收 in_review 后代为 done。级联 cancel 与单任务取消的会话语义一致：in_progress 后代
   * 取消即终态，其 Worker 会话后续 submit_review 会被状态机拒绝、nudge 检测 findOwnedTask=null 自行
   * 停止——不新增会话管理逻辑。
   * cascade 携带在 unblock / return_todo 上直接拒 TASK_INVALID_INPUT（不静默忽略——静默会让调用方
   * 误以为级联生效），错误信息列出支持级联的动作。主任务自身迁移规则与不级联时完全一致
   * （from 不匹配照旧报 TASK_INVALID_TRANSITION 状态机错）。
   * 只级联 parentTaskId 从属树；不级联 dependsOn 前置（依赖是调度语义不是从属关系，前置的处置由人类另行决定）。
   * 返回值恒含 cascade/skipped 明细数组：未触发级联时为空数组（字段保持返回，client 按空数组兼容）。
   */
  function humanTransition(args: Record<string, unknown>) {
    const task = casTask(args)
    const action = str(args.action, 'action', 32)
    const rule = HUMAN_ACTIONS[action]
    if (rule === undefined) fail('TASK_INVALID_INPUT', `unknown human action: ${action}`)
    // DSH-30/41：cascade 仅随白名单动作生效；unblock/return_todo 等携带直接拒绝（防御误传静默生效）
    const cascade = args.cascade === true
    if (cascade && !CASCADE_ACTIONS.has(action)) {
      fail('TASK_INVALID_INPUT', `cascade is only supported with actions: ${[...CASCADE_ACTIONS].join(' / ')}`)
    }
    if (!rule.from.includes(task.status)) fail('TASK_INVALID_TRANSITION', `${action} is not allowed from ${task.status}`)
    task.status = rule.to
    if (rule.to !== 'in_progress') task.claimedBy = null
    touch(task)
    const note = optStr(args.reason, 'reason', 2000)
    if (note !== '') addComment(task, 'human:web-client', note, true)
    // 级联迁移——后代迁移是纯内存操作 + 逐条系统评论，无中间失败点（先全部计算后统一应用，
    // 不回滚主任务：主任务 CAS 已通过）；全部完成后一次 persist() 收口。
    const cascadeMoved: Array<{ id: string; identifier: string; title: string; from: string; to: string }> = []
    const skipped: Array<{ id: string; identifier: string; title: string; status: string }> = []
    if (cascade) {
      const label = CASCADE_ACTION_LABELS[action]
      for (const d of descendantsOf(task.id)) {
        if (!rule.from.includes(d.status)) {
          // from 不匹配的后代：跳过不动（不写评论、不动版本），列明细给看板 toast
          skipped.push({ id: d.id, identifier: d.identifier, title: d.title, status: d.status })
          continue
        }
        const from = d.status
        d.status = rule.to
        if (rule.to !== 'in_progress') d.claimedBy = null
        touch(d)
        addComment(d, 'human:web-client', `随主任务 ${task.identifier} 一键${label}`, true)
        cascadeMoved.push({ id: d.id, identifier: d.identifier, title: d.title, from, to: d.status })
      }
    }
    persist()
    return { task: publicTask(task), cascade: cascadeMoved, skipped }
  }
  /** 人工评论（作者固定 human:web-client，非系统评论） */
  function humanComment(args: Record<string, unknown>) {
    const task = casTask(args)
    const body = str(args.body, 'body', 20000)
    addComment(task, 'human:web-client', body, false)
    touch(task)
    persist()
    return { task: publicTask(task) }
  }

  // ---- 查询（模型工具 taskboard_list / taskboard_get） ----
  /** 分页任务列表：状态/分类/主任务/子串搜索多级过滤，返回当页 + total（供模型翻页） */
  function listTasks(args: Record<string, unknown>) {
    const project = findProject(store, str(args.project_id, 'project_id', 64))
    const statuses = validateStatusFilter(args.statuses)
    const search = typeof args.search === 'string' ? args.search.trim().toLowerCase() : ''
    const offset = validateOffset(args.offset)
    let all = store.tasks.filter((t) => t.projectId === project.id)
    if (statuses !== undefined && statuses.length > 0) {
      all = all.filter((t) => statuses.includes(t.status))
    }
    if (args.category_id !== undefined && args.category_id !== null && args.category_id !== '') {
      all = all.filter((t) => t.categoryId === args.category_id)
    }
    // DSH-14：按主任务过滤（精确 id/identifier；字面量 'none' = 只看顶层任务）
    if (args.parent_id !== undefined && args.parent_id !== null && args.parent_id !== '') {
      if (args.parent_id === 'none') {
        all = all.filter((t) => t.parentTaskId == null)
      } else {
        const parent = findTask(store, String(args.parent_id))
        all = all.filter((t) => t.parentTaskId === parent.id)
      }
    }
    if (search !== '') {
      all = all.filter((t) => `${t.identifier} ${t.title} ${t.description}`.toLowerCase().includes(search))
    }
    return { tasks: all.slice(offset, offset + PAGE_SIZE).map(publicTask), offset, total: all.length, pageSize: PAGE_SIZE }
  }
  function validateStatusFilter(statuses: unknown): string[] | undefined {
    if (statuses === undefined) return undefined
    if (!Array.isArray(statuses)) fail('TASK_INVALID_INPUT', 'statuses must be an array')
    for (const s of statuses) {
      if (!STATUSES.includes(s as never)) fail('TASK_INVALID_INPUT', `unknown status: ${String(s)}`)
    }
    return statuses as string[]
  }
  function validateOffset(offset: unknown): number {
    if (offset === undefined) return 0
    if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0) {
      fail('TASK_INVALID_INPUT', 'offset must be a non-negative integer')
    }
    return offset
  }
  /** 任务详情：任务 + 评论（去内部字段）+ parent/subtasks/dependsOn 关联视图（依赖序排列） */
  function taskDetail(args: Record<string, unknown>) {
    const task = findTask(store, str(field(args, 'taskId', 'task_id'), 'task_id', 64))
    const comments = store.comments
      .filter((c) => c.taskId === task.id)
      .map((c) => ({ author: c.author, body: c.body, system: c.system === true, at: c.at }))
    // DSH-14：双向链接视图——parent（子任务反向发现主任务）+ subtasks（主任务列出全部子任务）。
    // DSH-14 返工：子任务按依赖序排列——未完成的依赖排前（先执行子任务），已解除依赖（done/canceled）沉底。
    const parent = task.parentTaskId != null ? store.tasks.find((t) => t.id === task.parentTaskId) : undefined
    const subtasks = subtasksOf(task.id)
      .slice()
      .sort((a, b) => Number(dependencyResolved(a)) - Number(dependencyResolved(b)))
    // DSH-29：前置依赖视图——同样按依赖序排列（未完成排前），详情抽屉与模型工具共用
    const dependsOn = dependsOnTasksOf(task.id)
      .slice()
      .sort((a, b) => Number(dependencyResolved(a)) - Number(dependencyResolved(b)))
    return { task: publicTask(task), parent: parent !== undefined ? relatedView(parent) : null, subtasks: subtasks.map(relatedView), dependsOn: dependsOn.map(relatedView), comments }
  }

  return {
    normCategories, findCat, publicCats, uniqueCatName,
    makeCat, resolveCategoryId, publicTask, touch, addComment,
    createTask, draftTask, draftUpdate, taskUpdate, taskAcceptance, taskDelete,
    categoryCreate, categoryRename, categoryDelete,
    humanTransition, humanComment, listTasks, taskDetail,
    hasOpenDependencies, guardDependencies, relatedOf,
    // DSH-47：有效验收人解析（子4 自动触发/子5 徽标的判定入口；纯函数本体导出便于单测）
    effectiveAcceptanceBy: (task: Task) => effectiveAcceptanceBy(store.tasks, task),
  }
}
