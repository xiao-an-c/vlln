// @vlln/dsh-plugin-taskboard 浏览器 half：单个看板列（含 DSH-12 完成列折叠）。
// done/canceled 列完成类任务只进不出会无限堆积：超过阈值自动折叠（folded 由调用方
// 折算「手动记忆 > 阈值自动」的最终值），折叠时只显示紧凑摘要（数量 + 最近一条标题）。
import { FOLD_STATUSES, STATUS_LABELS } from '../state'
import { TaskCard } from './TaskCard'
import type { TaskStatus } from '../../types'
import type { PublicTask } from '../types'

/** 折叠摘要行里展示的「最近一条任务」（updatedAt 最大者；没有任务返回 null） */
export function latestTaskOf(tasks: PublicTask[]): PublicTask | null {
  let latest: PublicTask | null = null
  for (const task of tasks) {
    if (latest === null || task.updatedAt > latest.updatedAt) latest = task
  }
  return latest
}

export function BoardColumn(props: {
  status: TaskStatus
  tasks: PublicTask[]
  folded: boolean
  onToggleFold: () => void
  onOpenTask: (taskId: string) => void
  categoryNames: Record<string, string>
  presetNames: Record<string, string>
  /** DSH-14：子任务 id → 主任务编号（卡片 ↗ 角标） */
  parentRefs: Record<string, string>
  /** DSH-14：任务 id → 子任务数（卡片 ↳ 角标） */
  subtaskCounts: Record<string, number>
}) {
  const { status, tasks, folded, onToggleFold, onOpenTask, categoryNames, presetNames, parentRefs, subtaskCounts } = props
  const foldable = FOLD_STATUSES.includes(status)
  const head = foldable ? (
    <button
      type="button"
      className="tb-ch-tog"
      title={folded ? '展开此列' : '折叠此列'}
      aria-expanded={folded ? 'false' : 'true'}
      onClick={() => onToggleFold()}
    >
      <span className="tb-ch-ar" aria-hidden="true">{folded ? '▸' : '▾'}</span>
      <span>{STATUS_LABELS[status]}</span>
    </button>
  ) : (
    <span>{STATUS_LABELS[status]}</span>
  )
  const latest = latestTaskOf(tasks)
  const body = folded ? (
    <div className="tb-fold" role="button" title="点击展开" onClick={onToggleFold}>
      <span>已折叠 {tasks.length} 个任务</span>
      {latest !== null && <span className="tb-fold-sub">最近：{latest.title}</span>}
    </div>
  ) : (
    tasks.map((task) => (
      <TaskCard
        key={task.id}
        task={task}
        categoryName={categoryNames[task.categoryId ?? '']}
        presetName={presetNames[task.presetId ?? '']}
        parentIdentifier={parentRefs[task.id]}
        subtaskCount={subtaskCounts[task.id]}
        onOpen={onOpenTask}
      />
    ))
  )
  return (
    <div className="tb-col">
      <div className="tb-ch">
        {head}
        <span>{String(tasks.length)}</span>
      </div>
      {body}
    </div>
  )
}
