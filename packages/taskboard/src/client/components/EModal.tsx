// @vlln/dsh-plugin-taskboard 浏览器 half：编辑任务弹窗（人类专属，CAS 版本由调用方携带）。
// DSH-8 优化：描述 textarea → MdEditor（Markdown 编辑/预览 + ⛶ 全屏输入）；
//   编辑器不包 <label>（避免 label 把内部按钮点击转发给第一个可标注控件，DSH-7 Sel 同款教训）。
// DSH-12 优化：编辑与创建完全同字段 —— 在 标题/描述/优先级 之外补齐 分类 / 执行模式
//   （此前这两项只在详情抽屉里能改，编辑弹窗刻意隐藏，用户反馈「希望编辑时全部可编辑」）。
//   初始状态不进编辑弹窗：状态迁移是人类权威操作（HUMAN_ACTIONS 表 + 详情抽屉按钮），
//   表单里塞裸状态选择器会绕过迁移语义。
//   另：错误就地显示（.tb-form-err，不再只写弹窗遮罩后面的 .tb-err）+ 提交中防重复 +
//   Esc 忽略提交中；保存失败弹窗保持打开，由 App.onSave 返回的 promise 决定关窗时机。
// DSH-14 优化：补齐 主任务 关联选择（无主任务 = 顶层任务；候选排除自身与后代防成环）。
import { useState, useRef, useEffect } from 'react'
import { Sel } from './Sel'
import { MdEditor } from './MdEditor'
import { descendantIdsOf, errorMessage } from '../util'
import { PRIORITY_LABELS } from '../state'
import type { CategoryInfo, PresetInfo, PublicTask, SelectOption, TaskEditValues } from '../types'

export function EModal(props: {
  task: PublicTask
  categories: CategoryInfo[]
  presets: PresetInfo[]
  /** 项目内全部任务（DSH-14：主任务候选） */
  tasks: PublicTask[]
  followName: string
  onCancel: () => void
  /** 保存：返回真实 promise 给 MdEditor（成功才收起全屏）；rejection 就地显示后重抛 */
  onSave: (values: TaskEditValues) => Promise<unknown>
}) {
  const { task, categories, presets, tasks, followName, onCancel, onSave } = props
  const [title, setTitle] = useState(task.title)
  const [desc, setDesc] = useState(task.description)
  const [pri, setPri] = useState(task.priority)
  const [catId, setCatId] = useState(task.categoryId ?? '')
  const [preId, setPreId] = useState(task.presetId ?? '')
  // DSH-14：主任务关联（'' = 顶层任务/解除关联）
  const [parentId, setParentId] = useState(task.parentTaskId ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const clearError = () => { if (error !== '') setError('') }

  const priorityOptions: SelectOption[] = (['low', 'medium', 'high', 'urgent'] as const).map((p) => ({ value: p, label: PRIORITY_LABELS[p] }))
  // 分类 / 执行模式（跟随项目 = 置空覆盖），选项结构与 TModal（新建）一致
  const categoryOptions: SelectOption[] = [
    { value: '', label: '不分类' },
    ...categories.map((c) => ({ value: c.id, label: c.name })),
  ]
  const modeOptions: SelectOption[] = [
    { value: '', label: followName !== '' ? `跟随项目（${followName}）` : '跟随项目' },
    ...presets.map((p) => ({ value: p.id, label: p.name })),
  ]
  // DSH-14：主任务候选 = 同项目任务排除「自己 + 后代」（挂到后代会成环）；host 侧 resolveParentId 兜底校验
  const forbidden = descendantIdsOf(tasks, task.id)
  const parentOptions: SelectOption[] = [
    { value: '', label: '无主任务（顶层任务）' },
    ...tasks.filter((t) => !forbidden.has(t.id)).map((t) => ({ value: t.id, label: `${t.identifier} ${t.title}` })),
  ]

  // Esc 关闭：捕获阶段独占（stopPropagation 防止同一次按键穿透到看板浮层的 Esc 分层退出）；
  // 与 TModal 同款；提交中忽略，防止关窗竞态。busy 走 ref，监听器只注册一次。
  const busyRef = useRef(busy)
  busyRef.current = busy
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape' || busyRef.current) return
      event.preventDefault()
      event.stopPropagation()
      onCancel()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [])

  function save(): Promise<void> {
    if (busy) return Promise.reject(new Error('保存中，请稍候'))
    if (title.trim() === '') return Promise.reject(new Error('请先输入标题'))
    setError('')
    setBusy(true)
    return Promise.resolve()
      .then(() => onSave({ title: title.trim(), desc: desc.trim(), pri, catId, preId, parentId }))
      .then(() => { setBusy(false) })
      .catch((e: unknown) => {
        setBusy(false)
        setError(errorMessage(e))
        throw e
      })
  }

  return (
    <div
      className="tb-modal"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onCancel() }}
    >
      <div className="tb-form">
        <strong>编辑任务 {task.identifier}</strong>
        {error !== '' && <div className="tb-form-err">{error}</div>}
        <label>
          标题
          <input value={title} maxLength={200} onChange={(e) => { clearError(); setTitle(e.target.value) }} />
        </label>
        <div className="tb-field">
          <span className="tb-flabel">描述（自动派工 Worker 会照此执行，支持 Markdown）</span>
          <MdEditor
            value={desc}
            onChange={(v) => { clearError(); setDesc(v) }}
            rows={6}
            maxLength={20000}
            placeholder="任务描述…（支持 Markdown）"
            title="任务描述 · 全屏输入"
            onSubmit={save}
            submitLabel="保存"
          />
        </div>
        <div className="row">
          <label>优先级<Sel value={pri} options={priorityOptions} onChange={(v) => setPri(v as typeof pri)} /></label>
        </div>
        <div className="row">
          <label>分类<Sel value={catId} options={categoryOptions} onChange={setCatId} /></label>
          {presets.length > 0 && <label>执行模式<Sel value={preId} options={modeOptions} onChange={setPreId} /></label>}
        </div>
        {/* DSH-14：主任务关联（无主任务 = 顶层任务） */}
        <div className="tb-field">
          <span className="tb-flabel">主任务（可选，关联后作为其子任务；不可选自身与后代）</span>
          <Sel value={parentOptions.some((o) => o.value === parentId) ? parentId : ''} options={parentOptions} onChange={setParentId} />
        </div>
        <div className="tb-act">
          <button onClick={onCancel} disabled={busy}>取消</button>
          <button className="pri" disabled={busy} onClick={() => { save().catch(() => {}) }}>
            {busy ? '保存中…' : '保存'}
          </button>
        </div>
      </div>
    </div>
  )
}
