// @vlln/dsh-plugin-taskboard 浏览器 half：新建任务弹窗（标题/描述/优先级/初始状态/分类/执行模式，可顺手新建分类）。
// 执行模式 = 自动派工 Worker 挂载的 agent preset；留空跟随项目默认。
// DSH-6 交互优化：
//   1. 表单字段与 App.onCreate 对齐（desc/pri/st；此前 description/priority/startStatus 键名不匹配，
//      描述/优先级/初始状态被 JSON 序列化静默丢弃、永远落到默认值）；
//   2. 打开自动聚焦标题；Esc 关闭；标题/新分类 Enter 提交、描述 Ctrl/⌘+Enter 提交（IME 组合中不触发）；
//   3. 标题为空 / 新分类名为空时禁用「创建」并在按钮行就地提示（此前静默无响应）；
//   4. 提交中防重复：按钮禁用 + 「创建中…」，Esc/遮罩取消也一并忽略；
//   5. 创建失败错误就地显示（此前错误写在弹窗遮罩后面的 .tb-err 上，用户看不见）。
// DSH-8 优化：描述 textarea → MdEditor（Markdown 编辑/预览 + ⛶ 全屏输入）；
//   编辑器不包 <label>（label 会把内部按钮点击转发给第一个可标注控件，见 DSH-7 Sel 教训），改用 .tb-field。
// DSH-19 草稿：标题/描述按「项目（+ 子任务上下文）」作用域存 localStorage 草稿——
//   取消/Esc/遮罩关闭不丢，重开静默恢复（无任何「恢复」提示），描述框内容非空时右上角 × 一键清空；
//   创建成功才清除（失败保持打开，草稿留着便于重试）。
import { useState, useEffect } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Sel } from './Sel'
import { MdEditor } from './MdEditor'
import { clearDraft, loadDraft, saveDraft } from '../draft'
import { errorMessage } from '../util'
import { PRIORITY_LABELS, STATUS_LABELS } from '../state'
import type { CategoryInfo, PresetInfo, PublicTask, RelatedTaskInfo, SelectOption, TaskFormValues } from '../types'

/** 「＋ 新建分类…」选项的特殊取值 */
export const NEW_CATEGORY = '__new'

export function TModal(props: {
  categories: CategoryInfo[]
  presets: PresetInfo[]
  /** 项目内全部任务（DSH-14：主任务候选） */
  tasks: PublicTask[]
  /** DSH-14：从父任务抽屉「＋ 新建子任务」进入时固定的主任务（不可更改） */
  fixedParent: RelatedTaskInfo | null
  /** 项目默认执行模式名（「跟随项目（standard）」提示用） */
  followName: string
  /** DSH-19：新建草稿的作用域键前缀（App 按「项目 + 主任务上下文」生成；标题/描述各拼 /title /desc） */
  draftKey: string
  /** AI工作面板 对话「变成任务」预填（优先于草稿；提交/取消后由 App 清除，不改变草稿作用域语义） */
  prefill?: { title: string; desc: string } | null
  onCancel: () => void
  /** 创建：成功 resolve 关窗；失败 reject 保持打开并就地显示错误 */
  onCreate: (values: TaskFormValues) => Promise<unknown>
}) {
  const { categories, presets, tasks, fixedParent, followName, draftKey, prefill, onCancel, onCreate } = props
  // DSH-19：挂载即恢复该作用域的标题/描述草稿（弹窗每次打开都是全新挂载，懒初始化恰好读一次）；
  // AI工作面板 对话「变成任务」时 App 传 prefill，优先于草稿
  const [title, setTitle] = useState(() => prefill?.title ?? loadDraft(`${draftKey}title`))
  const [desc, setDesc] = useState(() => prefill?.desc ?? loadDraft(`${draftKey}desc`))
  const [pri, setPri] = useState('medium')
  const [st, setSt] = useState('backlog')
  const [catId, setCatId] = useState('')
  const [catNew, setCatNew] = useState('')
  const [preId, setPreId] = useState('')
  // DSH-14：主任务（从父任务抽屉进入时固定为该任务）
  const [parentId, setParentId] = useState(fixedParent !== null ? fixedParent.id : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const titleOk = title.trim() !== ''
  const catOk = catId !== NEW_CATEGORY || catNew.trim() !== ''
  const valid = titleOk && catOk
  const hint = titleOk ? (catOk ? '' : '请先输入新分类名称') : '请先输入标题'
  const clearError = () => { if (error !== '') setError('') }

  function submit(): void {
    if (busy || !valid) return
    setError('')
    setBusy(true)
    // App.onCreate 成功时自行关窗；失败时返回 rejected promise → 就地显示并保持打开
    Promise.resolve()
      .then(() => onCreate({
        title: title.trim(), desc: desc.trim(), pri: pri as TaskFormValues['pri'], st: st as TaskFormValues['st'],
        catId, catNew: catNew.trim(), preId,
        parentId: fixedParent !== null ? fixedParent.id : parentId,
      }))
      .then(() => {
        // DSH-19：创建成功 → 清除草稿；失败保持打开，草稿留着便于重试
        clearDraft(`${draftKey}title`)
        clearDraft(`${draftKey}desc`)
      })
      .catch((e: unknown) => { setBusy(false); setError(errorMessage(e)) })
  }

  function cancel(): void {
    if (!busy) onCancel()
  }

  // Esc 关闭：捕获阶段独占处理（stopPropagation 防止同一次按键穿透到看板浮层的关闭逻辑）；提交中忽略
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape' || busy) return
      event.preventDefault()
      event.stopPropagation()
      onCancel()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [busy])

  // 输入框 Enter 提交；textarea 仅 Ctrl/⌘+Enter 提交（保留换行）；IME 组合输入中的 Enter 不触发
  function keySubmit(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return
    if (event.nativeEvent.isComposing) return
    event.preventDefault()
    submit()
  }

  const priorityOptions: SelectOption[] = (['low', 'medium', 'high', 'urgent'] as const).map((p) => ({ value: p, label: PRIORITY_LABELS[p] }))
  const startStatusOptions: SelectOption[] = (['backlog', 'todo'] as const).map((s) => ({ value: s, label: STATUS_LABELS[s] }))
  const categoryOptions: SelectOption[] = [
    { value: '', label: '不分类' },
    ...categories.map((c) => ({ value: c.id, label: c.name })),
    { value: NEW_CATEGORY, label: '＋ 新建分类…' },
  ]
  const modeOptions: SelectOption[] = [
    { value: '', label: followName !== '' ? `跟随项目（${followName}）` : '跟随项目' },
    ...presets.map((p) => ({ value: p.id, label: p.name })),
  ]
  // DSH-14：主任务候选（新任务尚无后代，全部项目任务可选；host 侧 resolveParentId 兜底校验）
  const parentOptions: SelectOption[] = [
    { value: '', label: '无主任务（顶层任务）' },
    ...tasks.map((t) => ({ value: t.id, label: `${t.identifier} ${t.title}` })),
  ]

  return (
    <div
      className="tb-modal"
      onMouseDown={(e) => { if (e.target === e.currentTarget) cancel() }}
    >
      <div className="tb-form" role="dialog" aria-modal="true" aria-label="新建任务">
        <strong>新建任务</strong>
        {error !== '' && <div className="tb-form-err">{error}</div>}
        <label>
          标题
          <input
            value={title}
            autoFocus
            maxLength={200}
            placeholder="任务标题（必填）"
            onChange={(e) => { clearError(); setTitle(e.target.value); saveDraft(`${draftKey}title`, e.target.value) }}
            onKeyDown={keySubmit}
          />
        </label>
        <div className="tb-field">
          <span className="tb-flabel">描述（自动派工 Worker 会照此执行，支持 Markdown）</span>
          <MdEditor
            value={desc}
            onChange={(v) => { clearError(); setDesc(v); saveDraft(`${draftKey}desc`, v) }}
            clearable
            rows={5}
            maxLength={20000}
            placeholder="目标、背景、验收标准…（可留空，支持 Markdown）"
            title="任务描述 · 全屏输入"
            onSubmit={() => {
              if (busy) return Promise.reject(new Error('创建中，请稍候'))
              if (!valid) return Promise.reject(new Error(hint))
              submit()
              return Promise.resolve()
            }}
            submitLabel="创建"
          />
        </div>
        <div className="row">
          <label>优先级<Sel value={pri} options={priorityOptions} onChange={setPri} /></label>
          <label>初始状态<Sel value={st} options={startStatusOptions} onChange={setSt} /></label>
        </div>
        <div className="row">
          <label>
            分类（过滤器，可新建）
            <Sel value={catId} options={categoryOptions} onChange={(v) => { clearError(); setCatId(v); if (v !== NEW_CATEGORY) setCatNew('') }} />
            {catId === NEW_CATEGORY && (
              <input
                value={catNew}
                placeholder="输入新分类名称"
                autoFocus
                onChange={(e) => { clearError(); setCatNew(e.target.value) }}
                onKeyDown={keySubmit}
              />
            )}
          </label>
          <label>执行模式（自动派工 Worker 用）<Sel value={preId} options={modeOptions} onChange={setPreId} /></label>
        </div>
        {/* DSH-14：主任务关联（从父任务抽屉进入时固定显示，不提供选择器） */}
        {fixedParent !== null ? (
          <div className="tb-field">
            <span className="tb-flabel">主任务（新建子任务，创建后归属如下任务）</span>
            <div className="tb-fixedparent">↗ {fixedParent.identifier} · {fixedParent.title}</div>
          </div>
        ) : (
          <div className="tb-field">
            <span className="tb-flabel">主任务（可选，关联后作为其子任务）</span>
            <Sel value={parentId} options={parentOptions} onChange={(v) => { clearError(); setParentId(v) }} />
          </div>
        )}
        <div className="tb-act">
          {hint !== '' && <span className="tb-form-hint">{hint}</span>}
          <button onClick={cancel} disabled={busy}>取消</button>
          <button className="pri" disabled={busy || !valid} onClick={submit}>{busy ? '创建中…' : '创建'}</button>
        </div>
      </div>
    </div>
  )
}
