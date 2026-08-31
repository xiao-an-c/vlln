// @vlln/dsh-plugin-taskboard 浏览器 half：RPC 返回视图与组件 props 的共享类型。
// 视图字段与 host publicTask/publicCats 的输出一一对齐（见 ../rpc.ts 方法表）；
// 组件一律依赖这些类型，而不是 any。
import type { TaskStatus, TaskPriority } from '../types'

/** host domain.publicTask 输出（内部字段已裁剪、null 归一） */
export interface PublicTask {
  id: string
  identifier: string
  projectId: string
  title: string
  description: string
  status: TaskStatus
  priority: TaskPriority
  labels: string[]
  version: number
  claimedBy: string | null
  reviewResult: string
  createdAt: string
  updatedAt: string
  categoryId: string | null
  presetId: string | null
  sessionId: string | null
  /** 关联主任务 id（DSH-14）；null = 顶层任务 */
  parentTaskId: string | null
  /** DSH-14 依赖序：子任务总数 / 已解除依赖数（done+canceled）/ 仍阻塞数（旧 host 响应可能缺省，用 ?? 0 防御） */
  subtaskTotal: number
  subtaskDone: number
  subtaskOpen: number
}

/** host domain.publicCats 输出 */
export interface CategoryInfo { id: string; name: string }

/** taskboard.snapshot 的 projects[] 行 */
export interface ProjectSummary {
  id: string
  key: string
  name: string
  path: string | null
  categories: CategoryInfo[]
  presetId: string
}

/** taskboard.snapshot 响应 */
export interface Snapshot {
  projects: ProjectSummary[]
  tasks: PublicTask[]
  statuses: TaskStatus[]
}

/** host domain.taskDetail 输出里的关联任务摘要（主任务/子任务行共用，DSH-14） */
export interface RelatedTaskInfo { id: string; identifier: string; title: string; status: TaskStatus }

/** taskboard.task 响应里的评论行 */
export interface BoardComment { author: string; body: string; system: boolean; at: string }

/** taskboard.task 响应（详情抽屉）：task + 双向链接视图（parent/subtasks）+ 评论 */
export interface TaskDetailData {
  task: PublicTask
  /** 反向发现：本任务挂靠的主任务；null = 顶层任务 */
  parent: RelatedTaskInfo | null
  /** 正向展开：挂在本任务下的全部子任务 */
  subtasks: RelatedTaskInfo[]
  comments: BoardComment[]
  /** DSH-15：关联会话是否仍在运行（host 侧活动会话检测） */
  sessionRunning?: boolean
}

/** DSH-15：taskboard.session.view 响应（found=存在；running=运行中；openable=主界面可打开） */
export interface SessionViewInfo { found: boolean; running: boolean; openable: boolean }

/** DSH-15：回放事件条目（k = 说话方/种类） */
export interface TranscriptEntry {
  k: 'user' | 'assistant' | 'tool' | 'tool-result'
  text?: string
  name?: string
  args?: string
}

/** DSH-15：taskboard.session.transcript 响应 */
export interface TranscriptData { found: boolean; running: boolean; entries: TranscriptEntry[] }

/** taskboard.presets 响应行 */
export interface PresetInfo { id: string; name: string; description: string }

/** 下拉选择器的单个选项 */
export interface SelectOption { value: string; label: string }

/** 新建任务表单值（TModal → App.onCreate） */
export interface TaskFormValues {
  title: string
  desc: string
  pri: TaskPriority
  st: TaskStatus
  catId: string
  catNew: string
  preId: string
  /** 关联主任务 id；'' = 顶层任务（从父任务抽屉进入时由 fixedParent 固定） */
  parentId: string
}

/** 编辑任务表单值（EModal → App.onSave；状态不进编辑表单——迁移走人类权威操作） */
export interface TaskEditValues {
  title: string
  desc: string
  pri: TaskPriority
  catId: string
  preId: string
  /** 关联主任务 id；'' = 解除关联（顶层任务） */
  parentId: string
}

/** 详情抽屉里的人类权威操作按钮 */
export interface AuthorityAction {
  action: string
  label: string
  primary?: boolean
  danger?: boolean
}
