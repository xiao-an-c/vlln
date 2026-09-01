// @vlln/dsh-plugin-taskboard 浏览器 half：RPC 返回视图与组件 props 的共享类型。
// 视图字段与 host publicTask/publicCats 的输出一一对齐（见 ../rpc.ts 方法表）；
// 组件一律依赖这些类型，而不是 any。
import type { TaskStatus, TaskPriority } from '../types'

/** DSH-47/50：放权继承来源（最近显式祖先的 id + identifier，详情徽标「继承自 DSH-XX」取 identifier） */
export interface AcceptanceSourceInfo { id: string; identifier: string }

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
  /** DSH-29 显式前置依赖 id 清单（空数组 = 无前置；旧 host 响应可能缺省，用 ?? [] 防御） */
  dependsOn: string[]
  /** DSH-29 未解除的前置依赖数（前置 done/canceled 即解除；旧 host 响应缺省，用 ?? 0 防御） */
  dependsOnOpen: number
  /** DSH-14 依赖序：子任务总数 / 已解除依赖数（done+canceled）/ 仍阻塞数（旧 host 响应可能缺省，用 ?? 0 防御） */
  subtaskTotal: number
  subtaskDone: number
  subtaskOpen: number
  /**
   * DSH-47/50：有效验收人（host 三级解析：本任务显式值 → 最近显式祖先 → 默认根 human/子 planner）。
   * 旧 host 响应缺省/脏值一律按 'human' 防御降级（acceptanceViewOf 归一），不崩溃、不误导。
   */
  effectiveAcceptanceBy?: 'human' | 'planner'
  /** DSH-47/50：放权继承来源（最近一个显式设置验收权的祖先）；null/缺省 = 默认值场景（非继承，不标「继承自」） */
  inheritedFrom?: AcceptanceSourceInfo | null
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

/** taskboard.task 响应（详情抽屉）：task + 双向链接视图（parent/subtasks/dependsOn）+ 评论 */
export interface TaskDetailData {
  task: PublicTask
  /** 反向发现：本任务挂靠的主任务；null = 顶层任务 */
  parent: RelatedTaskInfo | null
  /** 正向展开：挂在本任务下的全部子任务 */
  subtasks: RelatedTaskInfo[]
  /** DSH-29：dependsOn 前置依赖清单（未完成排前；旧 host 响应可能缺省，用 ?? [] 防御） */
  dependsOn?: RelatedTaskInfo[]
  comments: BoardComment[]
  /** DSH-15：关联会话是否仍在运行（host 侧活动会话检测） */
  sessionRunning?: boolean
}

/** DSH-15：taskboard.session.view 响应（found=存在；running=运行中；openable=主界面可打开） */
export interface SessionViewInfo { found: boolean; running: boolean; openable: boolean }

/** DSH-30：一键批准的级联明细行（cascade 行含 from/to；skipped 行含跳过时的原状态） */
export interface CascadeRowInfo {
  id: string
  identifier: string
  title: string
  /** cascade 行：迁移前状态（backlog） */
  from?: string
  /** cascade 行：迁移后状态（固定 todo） */
  to?: string
  /** skipped 行：跳过时的原状态（todo/in_progress/in_review/blocked/done/canceled） */
  status?: string
}

/** DSH-30：taskboard.task.transition 响应（task + 级联批准明细；旧 host 响应缺省按空数组防御） */
export interface TransitionResult {
  task: PublicTask
  /** 随主任务一并迁移到 todo 的后代清单（未触发级联时为空数组/缺省） */
  cascade?: CascadeRowInfo[]
  /** 非 backlog 被跳过的后代清单（未触发级联时为空数组/缺省） */
  skipped?: CascadeRowInfo[]
}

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

/** DSH-28：taskboard.automation / taskboard.automation.set 响应（项目级自动派工配置 + 活跃数） */
export interface AutomationStatus {
  enabled: boolean
  /** 项目级并发 Worker 上限（1-8；旧 host 响应可能缺省，客户端按 1 兜底） */
  maxConcurrent: number
  /** 当前该项目 auto 会话认领的 in_progress 任务数 */
  active: number
  /** DSH-15：最近结束的 Worker 会话 id（看板轮询到即刷新浏览器会话基线） */
  ended?: string[]
}

/**
 * DSH-40：项目 automation 配置投影（App 的 taskboard.automation 快照 → TaskDetail 容量提示用）。
 * null/缺省 = 配置不可用（旧 host 响应缺字段 / 拉取失败），容量提示静默跳过。
 */
export interface AutomationConfig {
  enabled: boolean
  /** 项目级并发 Worker 上限（1-8），一键批准容量提示的比较基准 */
  maxConcurrent: number
}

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
