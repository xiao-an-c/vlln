// @vlln/dsh-plugin-taskboard 任务域。
// - 任务内容管理（人类专属）：编辑标题/描述/优先级/分类/执行模式 + 硬删除任务（含评论清理），模型工具刻意不提供
// - 任务分类：每工作区可建/重命名/删除分类，纯过滤器（不拆分工作区），任务可挂/改分类
// - 执行模式（agent preset）：任务可挂 presetId 覆盖项目默认；null = 跟随项目
// - 人类权威状态迁移（approve/accept/return/unblock/cancel/reopen）与人工评论
// - 查询：列表分页过滤（状态/分类/搜索）+ 任务详情（含评论）
// 七状态生命周期与乐观版本 CAS 的约定见 README「功能」。
import { fail, str, optStr, version, field, newId } from './validate'
import { findProject, findTask } from './store'
import {
  STATUSES, PRIORITIES, PAGE_SIZE, HUMAN_ACTIONS,
  type Category, type Comment, type Project, type RelatedTaskView, type Task, type TaskStore,
} from './types'
import type { PresetRegistry } from './presets'

/** 每任务评论上限（超过时裁掉最旧的） */
const MAX_COMMENTS_PER_TASK = 200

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
  taskDelete(args: Record<string, unknown>): Record<string, unknown>
  categoryCreate(args: Record<string, unknown>): Record<string, unknown>
  categoryRename(args: Record<string, unknown>): Record<string, unknown>
  categoryDelete(args: Record<string, unknown>): Record<string, unknown>
  humanTransition(args: Record<string, unknown>): Record<string, unknown>
  humanComment(args: Record<string, unknown>): Record<string, unknown>
  listTasks(args: Record<string, unknown>): Record<string, unknown>
  taskDetail(args: Record<string, unknown>): Record<string, unknown>
  /** 依赖序：是否存在未完成依赖子任务（自动派工过滤谓词） */
  hasOpenSubtasks(taskId: string): boolean
  /** 依赖闸门：仍有未完成子任务时抛 TASK_BLOCKED_BY_SUBTASKS（认领/提交验收前调用） */
  guardDependencies(task: Task, verb: string): void
  /** 关联上下文（自动派工指令用）：主任务 + 子任务清单 */
  relatedOf(task: Task): { parent: Task | null; subtasks: Task[] }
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
  /** 未完成的依赖子任务：status 不是 done/canceled 的子任务，阻塞主任务的认领/提交验收/自动派工 */
  function openSubtasksOf(taskId: string): Task[] {
    return subtasksOf(taskId).filter((t) => !dependencyResolved(t))
  }
  /** 是否存在未完成依赖子任务（自动派工过滤谓词） */
  function hasOpenSubtasks(taskId: string): boolean {
    return openSubtasksOf(taskId).length > 0
  }
  /** 依赖进度视图：total = 子任务总数；done = 已解除依赖数（done+canceled）；open = 仍阻塞数 */
  function subtaskProgress(taskId: string): { total: number; done: number; open: number } {
    const subs = subtasksOf(taskId)
    const done = subs.filter(dependencyResolved).length
    return { total: subs.length, done, open: subs.length - done }
  }
  /** 关联上下文（自动派工指令用）：主任务 + 子任务清单 */
  function relatedOf(task: Task): { parent: Task | null; subtasks: Task[] } {
    const parent = task.parentTaskId != null ? store.tasks.find((t) => t.id === task.parentTaskId) ?? null : null
    return { parent, subtasks: subtasksOf(task.id) }
  }
  /** 依赖闸门：仍有未完成子任务时拒绝（认领/提交验收），错误列出未完成依赖的编号 */
  function guardDependencies(task: Task, verb: string): void {
    const open = openSubtasksOf(task.id)
    if (open.length === 0) return
    const list = open.map((t) => t.identifier).join('、')
    fail('TASK_BLOCKED_BY_SUBTASKS', `依赖未完成：${task.identifier} 有 ${open.length} 个未完成子任务（${list}）。子任务是依赖项，需先完成全部子任务（或由人类取消/解除关联）才能${verb}本任务。`)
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
   *  附带依赖进度（subtaskTotal/Done/Open，DSH-14 返工），看板卡片与模型工具共用同一数据源 */
  function publicTask(t: Task) {
    const progress = subtaskProgress(t.id)
    return {
      id: t.id, identifier: t.identifier, projectId: t.projectId, title: t.title, description: t.description,
      status: t.status, priority: t.priority, labels: t.labels, version: t.version, claimedBy: t.claimedBy,
      reviewResult: t.reviewResult, createdAt: t.createdAt, updatedAt: t.updatedAt,
      categoryId: t.categoryId ?? null,
      presetId: t.presetId ?? null,
      sessionId: t.sessionId ?? null,
      parentTaskId: t.parentTaskId ?? null,
      subtaskTotal: progress.total,
      subtaskDone: progress.done,
      subtaskOpen: progress.open,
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
    store.seq[project.key] = (store.seq[project.key] ?? 0) + 1
    const now = new Date().toISOString()
    const task: Task = {
      id: newId('task'), identifier: `${project.key}-${store.seq[project.key]}`, projectId: project.id,
      title, description, status: start, priority: priority as Task['priority'], labels: [],
      categoryId, version: 1, claimedBy: null, reviewResult: '', createdAt: now, updatedAt: now,
      presetId, parentTaskId,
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
    addComment(task, 'aido:planner', '由 AIDO 规划助手起草（backlog，等待人类审批后才会派工）。', true)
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
      fail('TASK_INVALID_INPUT', 'nothing to update: pass title/description/priority/categoryId/parentTaskId')
    }
    touch(task)
    persist()
    return { task: publicTask(task) }
  }

  /** 单字段更新器：args 有该键才应用；返回是否发生了变更 */
  function applyFieldUpdate(task: Task, args: Record<string, unknown>): boolean {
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
      changed = true
    }
    return changed
  }

  /** 内容更新（CAS）：只允许字段编辑，不允许改状态；无可更新字段时直接报错 */
  function taskUpdate(args: Record<string, unknown>) {
    const task = casTask(args)
    if (!applyFieldUpdate(task, args)) {
      fail('TASK_INVALID_INPUT', 'nothing to update: pass title/description/priority/categoryId/presetId/parentTaskId')
    }
    touch(task)
    persist()
    return { task: publicTask(task) }
  }

  // 任务硬删除：人类专属权威操作（模型工具刻意不提供），CAS 防误删并发中任务；连同其评论一并清除；
  // 其子任务自动解除关联（回到顶层，不级联删除——子任务本身仍是独立任务）
  function taskDelete(args: Record<string, unknown>) {
    const task = casTask(args)
    const removedComments = store.comments.filter((c) => c.taskId === task.id).length
    for (const child of store.tasks) {
      if (child.parentTaskId === task.id) child.parentTaskId = null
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
  /** 人类权威状态迁移：按 HUMAN_ACTIONS 表校验 from→to，目标非 in_progress 时清空认领；附可选 reason 系统评论 */
  function humanTransition(args: Record<string, unknown>) {
    const task = casTask(args)
    const action = str(args.action, 'action', 32)
    const rule = HUMAN_ACTIONS[action]
    if (rule === undefined) fail('TASK_INVALID_INPUT', `unknown human action: ${action}`)
    if (!rule.from.includes(task.status)) fail('TASK_INVALID_TRANSITION', `${action} is not allowed from ${task.status}`)
    task.status = rule.to
    if (rule.to !== 'in_progress') task.claimedBy = null
    touch(task)
    const note = optStr(args.reason, 'reason', 2000)
    if (note !== '') addComment(task, 'human:web-client', note, true)
    persist()
    return { task: publicTask(task) }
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
  /** 任务详情：任务 + 评论（去内部字段）+ parent/subtasks 双向链接视图（子任务按依赖序排列） */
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
    return { task: publicTask(task), parent: parent !== undefined ? relatedView(parent) : null, subtasks: subtasks.map(relatedView), comments }
  }

  return {
    normCategories, findCat, publicCats, uniqueCatName,
    makeCat, resolveCategoryId, publicTask, touch, addComment,
    createTask, draftTask, draftUpdate, taskUpdate, taskDelete,
    categoryCreate, categoryRename, categoryDelete,
    humanTransition, humanComment, listTasks, taskDetail,
    hasOpenSubtasks, guardDependencies, relatedOf,
  }
}
