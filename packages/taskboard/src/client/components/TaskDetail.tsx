// @vlln/dsh-plugin-taskboard 浏览器 half：详情列（人类权威操作 / 编辑入口 / 删除 / 评论）。
// DSH-22 返工起右栏为上下两层（上对话/下详情）：详情是右栏下层，宽度随共用容器、
// 高度 flex:1 吸收对话层之外的剩余空间，调宽/调高走 Splitter 分隔条。
// DSH-23：固定头压成约 6 行（字段区 2×2 网格：分类+主任务 / 模式+会话），人工权威操作与
// 编辑/删除上移为 .tb-dh 内常驻操作条——滚动长描述/评论时验收按钮不再滚出视野。
// 状态迁移按钮、分类/执行模式/主任务就地修改、删除（二次确认）、评论输入的 RPC 都在本组件内完成，
// 成功后经 onChanged() 通知 App 刷新，失败经 onActionError() 上抛顶栏错误条。
// 「编辑」只发出意图（onEdit）——编辑弹窗铺满整个面板（.tb-modal 定位在 .tb-panel 上），
// 必须由 App 挂载，不能被困在详情列的 stacking context 里。
// DSH-14：关联任务双向链接区——主任务/子任务点击互跳（onOpenTask），＋ 新建子任务（onAddSubtask）。
// DSH-15：会话行显示 运行中/已结束；「查看会话」先问询 host——已结束会话刷新基线后经主界面
// 打开，打不开（历史无 cwd 会话等）交 onReplay 由 App 挂内置回放查看器。
import { useState } from 'react'
import { call } from '../rpc'
import { showToast } from '../toast'
import { Sel } from './Sel'
import { CmtBox } from './CmtBox'
import { MdView } from './MdView'
import { TaskChips } from './TaskCard'
import { descendantIdsOf, formatDateTime } from '../util'
import { STATUS_LABELS, PRIORITY_LABELS } from '../state'
import type { AuthorityAction, CategoryInfo, PresetInfo, PublicTask, SelectOption, SessionViewInfo, TaskDetailData, TaskEditValues } from '../types'

/** 会话服务的最小读取面（ctx.sessions 的结构子集，打开任务执行会话用） */
export interface SessionsFace {
  list: { getSnapshot(): { ids: string[] } }
  open(sessionId: string): void
  /** DSH-15：全量刷新会话基线（已结束会话以冷会话身份回到清单）；不可用时静默 */
  refresh?(): unknown
}

/** 各状态可用的人类权威操作（模型工具刻意不提供；人类 = 看板抽屉按钮） */
export function authorityActionsOf(status: string): AuthorityAction[] {
  switch (status) {
    case 'backlog':
      return [
        { action: 'approve', label: '批准 → 待认领', primary: true },
        { action: 'cancel', label: '取消任务', danger: true },
      ]
    case 'todo':
    case 'in_progress':
      return [{ action: 'cancel', label: '取消任务', danger: true }]
    case 'in_review':
      return [
        { action: 'accept', label: '验收通过 → 已完成', primary: true },
        { action: 'return_todo', label: '退回 → 待认领' },
      ]
    case 'blocked':
      return [{ action: 'unblock', label: '解除受阻 → 待认领', primary: true }]
    default:
      return [{ action: 'reopen', label: '重新打开 → 待认领' }]
  }
}

/** DSH-14 依赖序：依赖解除 = done/canceled（0 = 仍阻塞排前；1 = 已解除沉底） */
function depsRank(sub: { status: string }): number {
  return sub.status === 'done' || sub.status === 'canceled' ? 1 : 0
}

export function TaskDetail(props: {
  detail: TaskDetailData
  categories: CategoryInfo[]
  presets: PresetInfo[]
  /** 项目内全部任务（DSH-14：主任务候选列表；挂到自身/后代由候选过滤 + host 校验双重防御） */
  tasks: PublicTask[]
  /** 项目默认执行模式名（任务级「跟随项目」提示用） */
  defaultPresetName: string
  sessions?: SessionsFace
  onClose: () => void
  /** 任何写操作成功后调用（App 据此刷新快照与任务详情） */
  onChanged: () => void
  onActionError: (error: unknown) => void
  onEdit: () => void
  /** DSH-14：跳转打开另一任务（主任务/子任务双向链接导航） */
  onOpenTask: (taskId: string) => void
  /** DSH-14：以本任务为主任务打开新建子任务弹窗 */
  onAddSubtask: () => void
  /** DSH-15：主界面打不开的已结束会话 → App 挂内置会话回放查看器 */
  onReplay: (sessionId: string) => void
  /** 打开执行会话成功后关闭整个看板浮层（App 持有浮层开关） */
  onBoardClose: () => void
}) {
  const { detail, categories, presets, tasks, defaultPresetName, sessions, onClose, onChanged, onActionError, onEdit, onOpenTask, onAddSubtask, onReplay, onBoardClose } = props
  const task = detail.task
  const [confirmDelete, setConfirmDelete] = useState(false)

  function transition(action: string): void {
    call('taskboard.task.transition', { taskId: task.id, version: task.version, action })
      .then(onChanged)
      .catch(onActionError)
  }

  function deleteTask(): void {
    call('taskboard.task.delete', { taskId: task.id, version: task.version })
      .then(() => { onClose(); onChanged() })
      .catch(onActionError)
  }

  function saveEdit(values: TaskEditValues): Promise<unknown> {
    return call('taskboard.task.update', {
      taskId: task.id, version: task.version,
      title: values.title, description: values.desc, priority: values.pri,
      categoryId: values.catId === '' ? null : values.catId,
      presetId: values.preId === '' ? null : values.preId,
    }).then(onChanged)
  }

  function updateCategory(categoryId: string): void {
    call('taskboard.task.update', { taskId: task.id, version: task.version, categoryId: categoryId === '' ? null : categoryId })
      .then(onChanged)
      .catch(onActionError)
  }

  function updatePreset(presetId: string): void {
    call('taskboard.task.update', { taskId: task.id, version: task.version, presetId: presetId === '' ? null : presetId })
      .then(onChanged)
      .catch(onActionError)
  }

  // DSH-14：就地改挂/解除主任务（'' = 解除关联）；环与跨项目由 host 校验兜底
  function updateParent(parentId: string): void {
    call('taskboard.task.update', { taskId: task.id, version: task.version, parentTaskId: parentId === '' ? null : parentId })
      .then(onChanged)
      .catch(onActionError)
  }

  function comment(body: string): Promise<unknown> {
    return call('taskboard.task.comment', { taskId: task.id, version: task.version, body }).then(onChanged)
  }

  // DSH-15：按清单现状直接打开（存在且 open 不抛错 = 成功）
  function tryOpenSession(sessionId: string): boolean {
    let ids: unknown = null
    try { ids = sessions?.list.getSnapshot().ids ?? null } catch { ids = null }
    if (!(Array.isArray(ids) && (ids as string[]).indexOf(sessionId) !== -1)) return false
    try { sessions!.open(sessionId) } catch { return false }
    return true
  }

  /** 短轮询等基线刷新把会话带回清单（Notifier 落盘有微任务级延迟）；成功即已打开 */
  async function waitListedAndOpen(sessionId: string, tries: number): Promise<boolean> {
    for (let i = 0; i < tries; i++) {
      if (tryOpenSession(sessionId)) return true
      await new Promise((resolve) => { setTimeout(resolve, 60) })
    }
    return tryOpenSession(sessionId)
  }

  // DSH-15：打开任务对应的执行会话——结束的会话也能看。
  // 1) 先问询 host：不存在 → toast；运行中或有 cwd（基线刷新后主界面可打开）→ 刷新基线再打开；
  // 2) 打不开（历史无 cwd 会话 / 刷新超时 / RPC 失败）→ 主界面打开或内置回放兜底。
  function openTaskSession(sessionId: string): void {
    if (sessionId === '') return
    call<SessionViewInfo>('taskboard.session.view', { sessionId }).then((info) => {
      if (info.found !== true) { showToast('会话不存在或已被删除'); return }
      if (info.running !== true && info.openable !== true) { onReplay(sessionId); return }
      const refreshed = sessions?.refresh !== undefined
        ? Promise.resolve(sessions.refresh()).catch(() => {})
        : Promise.resolve()
      refreshed.then(() => {
        waitListedAndOpen(sessionId, 10).then((opened) => {
          if (opened) onBoardClose()
          else onReplay(sessionId)
        })
      })
    }).catch(() => {
      if (tryOpenSession(sessionId)) onBoardClose()
      else showToast('会话不存在或已被删除')
    })
  }

  const categoryOptions: SelectOption[] = [
    { value: '', label: '不分类' },
    ...categories.map((c) => ({ value: c.id, label: c.name })),
  ]
  const modeOptions: SelectOption[] = [
    { value: '', label: defaultPresetName !== '' ? `跟随项目（${defaultPresetName}）` : '跟随项目' },
    ...presets.map((p) => ({ value: p.id, label: p.name })),
  ]
  // DSH-14：主任务候选 = 同项目任务排除「自己 + 后代」（挂到后代会成环）；host 侧 resolveParentId 兜底校验
  const forbidden = descendantIdsOf(tasks, task.id)
  const parentId = task.parentTaskId ?? ''
  const parentOptions: SelectOption[] = [
    { value: '', label: '无主任务（顶层任务）' },
    ...tasks.filter((t) => !forbidden.has(t.id)).map((t) => ({ value: t.id, label: `${t.identifier} ${t.title}` })),
  ]
  // 组件本地形状防御：旧版 host 响应缺 parent/subtasks 时降级为「无/0」，绝不解引用 undefined
  // （undefined !== null 会误入主任务分支，渲染即抛错、整棵 React 树卸载——浮层消失的根因）
  const parent = detail.parent ?? null
  const subtaskList = Array.isArray(detail.subtasks) ? detail.subtasks : []
  // DSH-14 依赖序：进度计数（旧 host 响应缺字段按 0 防御）
  const subtaskTotal = task.subtaskTotal ?? subtaskList.length
  const subtaskDone = task.subtaskDone ?? 0
  const subtaskOpen = task.subtaskOpen ?? 0
  // 子任务列表按依赖序展示：未完成的依赖排前（先执行子任务），已解除依赖（done/canceled）沉底
  const subtasksByDeps = subtaskList.slice().sort((a, b) => depsRank(a) - depsRank(b))
  const openIdentifiers = subtaskList.filter((s) => depsRank(s) === 0).map((s) => s.identifier).join('、')
  // DSH-23 二次返工：会话字段渲染条件（行 B 的整行条件与字段条件共用，避免两处判断漂移）
  const hasSession = task.sessionId !== null && task.sessionId !== ''

  return (
    <div className="tb-detail">
      {/* DSH-23：固定头压成约 6 行——行1 编号+时间两端对齐；字段区 2×2 网格
          （行 A 分类+主任务、行 B 模式+会话）；行末固定操作条（人工权威操作 + 编辑/删除）。
          高频验收按钮原本在滚动区顶部，滚动长描述/评论即滚出视野，故上移为 .tb-dh 内常驻条。 */}
      <div className="tb-dh">
        <div className="tb-dtop">
          <div className="tb-key">{task.identifier} · 版本 v{task.version}</div>
          <div className="tb-ml">创建 {formatDateTime(task.createdAt)} · 更新 {formatDateTime(task.updatedAt)}</div>
        </div>
        <div className="tb-tb">
          <strong>{task.title}</strong>
          <button className="tb-x" onClick={onClose} aria-label="关闭">✕</button>
        </div>
        <TaskChips
          chips={[
            { className: `tb-${task.status}`, text: STATUS_LABELS[task.status] ?? task.status },
            { className: `p-${task.priority}`, text: `优先级 ${PRIORITY_LABELS[task.priority] ?? task.priority}` },
            task.claimedBy !== null ? { text: `认领: ${task.claimedBy}` } : { text: '未认领' },
          ]}
        />
        {/* DSH-23 二次返工：四字段 2×2 网格（.tb-drow = 固定两列 grid）——
            行 A 分类+主任务、行 B 模式+会话；列起点由 grid 天然对齐，确定性并排
            不依赖 flex 换行数学（此前 flex-wrap+50% 基准正是「一行一个」的根因）。
            模式/会话各自条件渲染；会话格挂 tb-dsess（样式里独占行 B 时归位第二列） */}
        <div className="tb-drow">
          <div className="tb-dcat">
            <span>分类</span>
            <Sel value={categoryOptions.some((o) => o.value === task.categoryId) ? (task.categoryId ?? '') : ''} options={categoryOptions} onChange={updateCategory} />
          </div>
          <div className="tb-dcat">
            <span>主任务</span>
            <Sel value={parentOptions.some((o) => o.value === parentId) ? parentId : ''} options={parentOptions} onChange={updateParent} />
          </div>
        </div>
        {(presets.length > 0 || hasSession) && (
          <div className="tb-drow">
            {presets.length > 0 && (
              <div className="tb-dcat">
                <span>模式</span>
                <Sel value={modeOptions.some((o) => o.value === task.presetId) ? (task.presetId ?? '') : ''} options={modeOptions} onChange={updatePreset} />
              </div>
            )}
            {hasSession && (
              <div className="tb-dcat tb-dsess">
                <span>会话</span>
                <button
                  className="tb-btn"
                  title={detail.sessionRunning === true ? '打开该任务的执行会话（正在运行）' : '查看该任务的执行会话（已结束也可回放）'}
                  onClick={() => openTaskSession(task.sessionId!)}
                >
                  查看会话
                </button>
                <span className={`tb-cp${detail.sessionRunning === true ? ' tb-in_progress' : ''}`}>
                  {detail.sessionRunning === true ? '运行中' : '已结束'}
                </span>
                {/* DSH-23 返工4：不再展示会话 id——会话格只留「查看会话」入口与运行状态
                    （id 对人类无操作价值且挤占第二列宽度；id 仍保留在 onClick/title 链路里） */}
              </div>
            )}
          </div>
        )}
        {/* 固定操作条：不放 uppercase 小节标题（信息收进按钮组 title），细分隔线与字段区分界 */}
        <div className="tb-dops">
          <div className="tb-act" title="人工权威操作（模型无权执行）">
            {authorityActionsOf(task.status).map((action) => (
              <button
                key={action.action}
                className={action.primary === true ? 'pri' : (action.danger === true ? 'dng' : '')}
                onClick={() => transition(action.action)}
              >
                {action.label}
              </button>
            ))}
          </div>
          <span className="tb-dops-sep" aria-hidden="true" />
          <div className="tb-act" title="任务管理（编辑 / 删除，模型无权执行）">
            <button onClick={() => { onEdit(); setConfirmDelete(false) }}>✎ 编辑信息</button>
            {confirmDelete ? (
              <button className="dng" onClick={deleteTask}>再次点击确认删除</button>
            ) : (
              <button className="dng" onClick={() => setConfirmDelete(true)}>删除任务（连同评论）</button>
            )}
          </div>
        </div>
      </div>
      <div className="tb-db tb-scroll">
        {/* DSH-14：Obsidian 式双向链接——子任务可反向跳主任务，主任务列出全部子任务；
            返工补依赖序：子任务是依赖项，未完成依赖排前并给出告警横幅 */}
        <div className="tb-sec">关联任务（子任务 ↔ 主任务）</div>
        <div className="tb-linkrow">
          <span className="tb-sub">↗ 主任务</span>
          {parent !== null ? (
            <button className="tb-link" title="打开主任务" onClick={() => onOpenTask(parent.id)}>
              {parent.identifier} · {parent.title}
            </button>
          ) : (
            <span className="tb-sub">无（顶层任务）</span>
          )}
        </div>
        <div className="tb-linkrow">
          <span className="tb-sub">↳ 子任务（{subtaskTotal > 0 ? `${subtaskDone}/${subtaskTotal}` : '0'}）</span>
        </div>
        {subtaskOpen > 0 && (
          <div className="tb-depwarn" role="note">
            ⛔ 子任务是依赖项：还有 {subtaskOpen} 个未完成（{openIdentifiers}）。需先完成全部子任务，本任务才能被认领 / 提交验收。
          </div>
        )}
        {subtasksByDeps.map((sub) => (
          <div className="tb-linkrow sub" key={sub.id}>
            <button className="tb-link" title="打开子任务" onClick={() => onOpenTask(sub.id)}>
              {sub.identifier} · {sub.title}
            </button>
            <span className={`tb-cp tb-${sub.status}`}>{STATUS_LABELS[sub.status] ?? sub.status}</span>
          </div>
        ))}
        <div className="tb-act">
          <button onClick={onAddSubtask}>＋ 新建子任务</button>
        </div>
        {task.status === 'in_review' && task.reviewResult !== '' && (
          <>
            <div className="tb-sec">验收材料（Agent 提交）</div>
            <MdView text={task.reviewResult} expandable title={`${task.identifier} · 验收材料`} className="tb-desc" />
          </>
        )}
        <div className="tb-sec">描述</div>
        <MdView text={task.description} expandable title={`${task.identifier} · 描述`} emptyText="（无描述）" className="tb-desc" />
        <div className="tb-sec">评论 ({detail.comments.length})</div>
        {detail.comments.map((entry, index) => (
          <div className="tb-cm" key={index}>
            <div className="mt">{entry.author} · {entry.at.slice(0, 19).replace('T', ' ')}</div>
            <div className="bd">
              <MdView text={entry.body} expandable title={`评论 · ${entry.author}`} emptyText="（空评论）" />
            </div>
          </div>
        ))}
        {/* DSH-19：key=任务 id——切换任务即重挂评论框，恢复/保存对应任务的草稿（互不串扰） */}
      </div>
      {/* DSH-23 返工：评论框是 .tb-db 的兄弟节点——详情列是 flex 列，评论输入框常驻底部，
          滚动长评论/描述时输入框不随之滚走（草稿恢复/重挂逻辑不变） */}
      <CmtBox key={task.id} taskKey={task.id} onSend={comment} />
    </div>
  )
}
