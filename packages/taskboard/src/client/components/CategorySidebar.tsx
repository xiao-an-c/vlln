// @vlln/dsh-plugin-taskboard 浏览器 half：左侧分类栏（纯过滤器）。
// 「全部 / 未分类 / 各分类」行 + 新建 / 重命名（行内 CatInput）/ 删除（二次点击确认）。
// 新建/重命名/删除的输入与确认都是本组件内部状态；RPC 经 props 回调到 App（成功后 bump）。
// 悬停行露出 ✎ / ✕；两者互斥；点击行 = 选中过滤器并清掉删除确认。
import { useState } from 'react'
import { CatInput } from './CatInput'

export function CategorySidebar(props: {
  /** 「全部」计数（项目内全部任务） */
  totalCount: number
  /** 「未分类」计数 */
  uncategorizedCount: number
  categories: Array<{ id: string; name: string }>
  /** categoryId → 任务数 */
  counts: Record<string, number>
  selectedId: string
  onSelect: (id: string) => void
  onCreate: (name: string) => void
  onRename: (categoryId: string, name: string) => void
  onDelete: (categoryId: string) => void
  onActionError: (error: unknown) => void
}) {
  const {
    totalCount, uncategorizedCount, categories, counts,
    selectedId, onSelect, onCreate, onRename, onDelete, onActionError,
  } = props
  const [adding, setAdding] = useState(false)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  function selectAndClearConfirm(id: string): void {
    onSelect(id)
    setConfirmDeleteId(null)
  }

  function createCategory(name: string): void {
    Promise.resolve()
      .then(() => onCreate(name))
      .then(() => setAdding(false))
      .catch((e: unknown) => onActionError(e))
  }

  function renameCategory(categoryId: string, name: string): void {
    Promise.resolve()
      .then(() => onRename(categoryId, name))
      .then(() => setRenamingId(null))
      .catch((e: unknown) => onActionError(e))
  }

  function deleteCategory(categoryId: string): void {
    Promise.resolve()
      .then(() => onDelete(categoryId))
      .then(() => setConfirmDeleteId(null))
      .catch((e: unknown) => onActionError(e))
  }

  function row(id: string, label: string, count: number) {
    const manageable = id !== '' && id !== 'none'
    let trailing
    if (manageable && renamingId !== id) {
      trailing = (
        <span className="ops">
          <button
            className="tb-mini"
            title="重命名"
            onClick={(e) => { e.stopPropagation(); setRenamingId(id); setConfirmDeleteId(null) }}
          >
            ✎
          </button>
          {confirmDeleteId === id ? (
            <button
              className="tb-mini dng"
              title="再次点击确认删除"
              onClick={(e) => { e.stopPropagation(); deleteCategory(id) }}
            >
              确认删除
            </button>
          ) : (
            <button
              className="tb-mini dng"
              title="删除分类（任务变为未分类）"
              onClick={(e) => { e.stopPropagation(); setConfirmDeleteId(id); setRenamingId(null) }}
            >
              ✕
            </button>
          )}
        </span>
      )
    } else if (renamingId !== id) {
      trailing = <span className="cnt">{String(count)}</span>
    }
    if (renamingId === id) {
      return (
        <div
          key={id}
          className={selectedId === id ? 'tb-cati sel' : 'tb-cati'}
          onClick={() => selectAndClearConfirm(id)}
        >
          <span className="nm">{label}</span>
          <CatInput
            initial={label}
            placeholder="新名称"
            onOk={(name) => renameCategory(id, name)}
            onCancel={() => setRenamingId(null)}
          />
        </div>
      )
    }
    return (
      <div
        key={id}
        className={selectedId === id ? 'tb-cati sel' : 'tb-cati'}
        onClick={() => selectAndClearConfirm(id)}
      >
        <span className="nm">{label}</span>
        {trailing}
      </div>
    )
  }

  return (
    <div className="tb-side">
      <div className="tb-side-h">
        <span>分类</span>
        <button
          className="tb-mini"
          title="新建分类"
          onClick={() => { setAdding(true); setRenamingId(null); setConfirmDeleteId(null) }}
        >
          ＋
        </button>
      </div>
      {row('', '全部', totalCount)}
      {row('none', '未分类', uncategorizedCount)}
      {categories.map((c) => row(c.id, c.name, counts[c.id] ?? 0))}
      {adding ? (
        <CatInput
          key="new"
          placeholder="新分类名称"
          onOk={createCategory}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <div className="tb-cati add" onClick={() => setAdding(true)}>＋ 新建分类</div>
      )}
    </div>
  )
}
