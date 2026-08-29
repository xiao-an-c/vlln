// @vlln/dsh-plugin-taskboard 浏览器 half：侧栏底部入口按钮（sidebar.footer.action 槽位）。
// 展开通栏（图标+文字），折叠仅图标（样式见 ../styles.ts）。
import { APP_NAME, APP_TITLE, setOpen, useOpen } from '../state'

function KanbanIcon() {
  return (
    <span className="tb-entry-ico">
      <svg width={18} height={18} viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <rect x={2} y={2} width={4} height={10} rx={1.2} fill="currentColor" />
        <rect x={7.75} y={2} width={4} height={14} rx={1.2} fill="currentColor" />
        <rect x={13.5} y={2} width={4} height={8} rx={1.2} fill="currentColor" />
      </svg>
    </span>
  )
}

export function EntryBtn() {
  const [isOpen] = useOpen()
  return (
    <button
      type="button"
      className="tb-entry-btn"
      aria-label={APP_TITLE}
      title={APP_TITLE}
      onClick={() => setOpen(!isOpen)}
    >
      <KanbanIcon />
      <span className="tb-entry-txt">{APP_NAME}</span>
    </button>
  )
}
