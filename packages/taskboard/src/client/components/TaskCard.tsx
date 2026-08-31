// @vlln/dsh-plugin-taskboard 浏览器 half：看板卡片与其角标（chips）。
// chips 同时被任务卡片与详情抽屉头部复用（同结构、同样式 .tb-cp）。
import { PRIORITY_LABELS } from '../state'
import type { PublicTask } from '../types'

export interface Chip {
  /** 附加样式类（p-high / tb-done / cat / ir …） */
  className?: string
  text: string
}

export function TaskChips({ chips }: { chips: Chip[] }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
      {chips.map((chip, index) => (
        <span key={index} className={`tb-cp${chip.className !== undefined ? ` ${chip.className}` : ''}`}>{chip.text}</span>
      ))}
    </div>
  )
}

/** 卡片角标：优先级 + 分类 + 执行模式覆盖 + 任务关联与依赖序（DSH-14）+ 认领态 + 待验收提示（未知分类/模式不显示） */
export function taskCardChips(
  task: PublicTask,
  categoryName?: string,
  presetName?: string,
  links?: { parentIdentifier?: string; subtaskCount?: number },
): Chip[] {
  const chips: Chip[] = [{ className: `p-${task.priority}`, text: PRIORITY_LABELS[task.priority] ?? task.priority }]
  if (categoryName !== undefined) chips.push({ className: 'cat', text: `#${categoryName}` })
  if (presetName !== undefined) chips.push({ className: 'cat', text: `⚡${presetName}` })
  if (links?.parentIdentifier !== undefined) chips.push({ className: 'cat', text: `↗${links.parentIdentifier}` })
  // DSH-14 返工（依赖序）：子任务是依赖项——主任务卡片显示完成进度，未完成依赖加 ⛔ 告警角标。
  // subtaskTotal 缺失（旧 host 混合窗口）时退回 buildTaskLinks 的客户端计数。
  const total = Math.max(task.subtaskTotal ?? 0, links?.subtaskCount ?? 0)
  const done = task.subtaskDone ?? 0
  const open = task.subtaskOpen ?? 0
  if (total > 0) chips.push({ className: 'cat', text: `↳ 子任务 ${done}/${total}` })
  if (open > 0) chips.push({ className: 'bl', text: `⛔ 依赖未完成×${open}` })
  if (task.claimedBy !== null) chips.push({ text: '已认领' })
  if (task.status === 'in_review') chips.push({ className: 'ir', text: '等待人工验收' })
  return chips
}

export function TaskCard(props: {
  task: PublicTask
  categoryName?: string
  presetName?: string
  /** DSH-14：主任务编号（卡片 ↗ 角标） */
  parentIdentifier?: string
  /** DSH-14：子任务数（卡片 ↳ 角标） */
  subtaskCount?: number
  onOpen: (taskId: string) => void
}) {
  const { task, categoryName, presetName, parentIdentifier, subtaskCount, onOpen } = props
  return (
    <div className="tb-card" onClick={() => onOpen(task.id)}>
      <div className="tb-key">{task.identifier} · v{task.version}</div>
      <div className="tb-t">{task.title}</div>
      <TaskChips chips={taskCardChips(task, categoryName, presetName, { parentIdentifier, subtaskCount })} />
    </div>
  )
}
