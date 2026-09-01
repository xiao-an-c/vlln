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
// DSH-29：前置依赖（dependsOn 串行约束）区——清单可点击互跳 + 状态标记，✕ 移除 / 选择器新增
// 就地增删（增删整表调 taskboard.task.update 带 dependsOn）；告警横幅与卡片 ⛔ 前置未完成 同源。
// DSH-30：主任务一键批准——backlog 任务持有 backlog 后代时批准按钮升级为「一键批准 → 待认领
// （含 N 个子任务）」（后代数由 props.tasks 沿 parentTaskId 前端展开，N 只数 backlog 后代），
// 点击携带 cascade:true；响应 skipped 非空时 toast 列出跳过任务（非草稿状态）。级联只由人类
// 在看板发起，模型工具不提供；叶子子任务/无后代任务保持原「批准 → 待认领」，行为不变。
// DSH-40：一键批准容量提示——级联批准时「本次进入待认领的任务数」（主任务 1 + backlog 后代数）
// 超过项目并发上限（App 传入的 automation.maxConcurrent）即 toast 追加「并发上限 N / 逐个派发 /
// 「并行 N」调高」提醒；automation 配置不可用（旧 host 缺字段 / 拉取失败）静默跳过，绝不阻塞批准。
// DSH-42：批量操作按钮泛化——DSH-41 已把 host 级联泛化到 cancel/reopen/accept，看板按钮跟进：
// 任务的后代中存在 status ∈ 该动作 from 集合的任务时，cancel/reopen/accept 与 approve 同款升级
// 批量语义「一键<动词>（含 N 个子任务）」并携带 cascade:true（N 按同款 from 集合前端统计，
// 集合表同步自 host types.ts 的 HUMAN_ACTIONS）；无可迁移后代保持原文案与原调用。toast 按
// action 显示中文动作名（已批准/已取消/已重开/已验收），approve 的 DSH-40 容量提示保持不变。
// DSH-15：会话行显示 运行中/已结束；「查看会话」先问询 host——已结束会话刷新基线后经主界面
// 打开，打不开（历史无 cwd 会话等）交 onReplay 由 App 挂内置回放查看器。
// DSH-50：验收权可见化——固定头追加「验收：人类 / 规划助手（继承自 DSH-XX）」徽标；
// 人工权威操作区追加放权/收回按钮（人类专属 RPC taskboard.task.acceptance，CAS version 随调用，
// 成功 toast「已放权/已收回」后 onChanged 刷新详情含 version，失败走 onActionError 顶栏就地显示，
// TASK_STALE_VERSION 同惯例）；in_review 且放权时滚动区顶部提示「待规划助手验收（你仍可亲自验收）」，
// 人类验收按钮不隐藏不降级。旧 host 响应缺放权字段经 acceptanceViewOf 按 'human' 防御降级。
import { useState } from 'react'
import { call } from '../rpc'
import { showToast } from '../toast'
import { Sel } from './Sel'
import { CmtBox } from './CmtBox'
import { MdView } from './MdView'
import { TaskChips } from './TaskCard'
import { acceptanceBadgeText, acceptanceViewOf, descendantIdsOf, formatDateTime } from '../util'
import { STATUS_LABELS, PRIORITY_LABELS } from '../state'
import type { AuthorityAction, AutomationConfig, CascadeRowInfo, CategoryInfo, PresetInfo, PublicTask, SelectOption, SessionViewInfo, TaskDetailData, TaskEditValues, TransitionResult } from '../types'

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

/**
 * DSH-42：批量级联动作表（client 侧展示用）。`from` = 后代可随迁的状态集合，**同步来源：
 * host `src/types.ts` 的 `HUMAN_ACTIONS` 表**（approve/cancel/reopen/accept 各自的 from 数组；
 * host 侧调整时本表必须同步，前端计数才与 host 实际级联迁移集合一致）。其余字段均为文案：
 * `batchLabel` = 按钮批量语义（命中时追加「（含 N 个子任务）」，approve 沿用 DSH-30 文案）；
 * `verb` / `target` = toast 动作名与完成短语；`skipReason` = skipped 行的原因短语
 * （approve 保持 DSH-30 的「非草稿状态」，其余动作用通用的「状态不符」）。
 * unblock / return_todo 不支持级联（host 对携带 cascade 直接拒绝），不入表。
 */
const CASCADE_BATCH: Record<string, { from: string[]; batchLabel: string; verb: string; target: string; skipReason: string }> = {
  approve: { from: ['backlog'], batchLabel: '一键批准 → 待认领', verb: '批准', target: ' → 待认领', skipReason: '非草稿状态' },
  cancel: { from: ['backlog', 'todo', 'in_progress', 'in_review', 'blocked'], batchLabel: '一键取消', verb: '取消', target: '', skipReason: '状态不符' },
  reopen: { from: ['done', 'canceled'], batchLabel: '一键重开', verb: '重开', target: ' → 待认领', skipReason: '状态不符' },
  accept: { from: ['in_review'], batchLabel: '一键验收', verb: '验收', target: ' → 已完成', skipReason: '状态不符' },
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
  /**
   * DSH-40：项目 automation 配置（App 的 taskboard.automation 快照投影），一键批准容量提示用。
   * null/缺省 = 配置不可用（旧 host 响应缺字段 / 拉取失败）——容量提示静默跳过，批准动作不受影响。
   */
  automation?: AutomationConfig | null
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
  const { detail, categories, presets, tasks, defaultPresetName, sessions, automation, onClose, onChanged, onActionError, onEdit, onOpenTask, onAddSubtask, onReplay, onBoardClose } = props
  const task = detail.task
  // DSH-50：验收人视图（acceptanceViewOf 内部防御归一，旧 host 缺字段按 'human'）——
  // 徽标文案 / 放权收回按钮 / in_review 提示行共用同一份，三处渲染不会互相打架
  const acceptance = acceptanceViewOf(task)
  const [confirmDelete, setConfirmDelete] = useState(false)
  // ---- DSH-30/42：批量操作的后代统计——沿 parentTaskId 前端展开（descendantIdsOf：与「主任务候选
  // 过滤」同款 BFS，visited 防脏数据成环；同一结果集复用于主任务候选过滤）。cascadeCountOf：按动作
  // from 集合统计「可随迁后代数」（不含主任务自身），N>0 时按钮升级批量语义、调用携带 cascade:true；
  // N=0 时按钮与调用完全同现状。approve 的计数即 DSH-30/40 的 backlogDescendantCount（只数 backlog
  // 后代），容量提示沿用。
  const descendantSet = descendantIdsOf(tasks, task.id)
  const cascadeCountOf = (action: string): number => {
    const spec = CASCADE_BATCH[action]
    if (spec === undefined) return 0
    return tasks.filter((t) => t.id !== task.id && descendantSet.has(t.id) && spec.from.includes(t.status)).length
  }
  const backlogDescendantCount = cascadeCountOf('approve')

  function transition(action: string): void {
    // DSH-30/42：批量操作（有可随迁后代的 approve/cancel/reopen/accept）携带 cascade:true；
    // 其余调用不带该键，与现状一致
    const cascading = cascadeCountOf(action) > 0
    call<TransitionResult>('taskboard.task.transition', {
      taskId: task.id, version: task.version, action,
      ...(cascading ? { cascade: true } : {}),
    })
      .then((res) => {
        // 响应明细（旧 host 响应缺省按空数组防御）：moved = 随迁后代数（+1 计主任务），
        // skipped = 状态不符被跳过的后代——toast 列明细（approve 如「已批准 3 个，跳过 2 个
        // （非草稿状态）」，cancel 如「已取消 4 个，跳过 1 个（状态不符）」）
        const moved = Array.isArray(res.cascade) ? res.cascade.length : 0
        const skippedList: CascadeRowInfo[] = Array.isArray(res.skipped) ? res.skipped : []
        // DSH-42：toast 按 action 取中文动作名/完成短语/跳过原因（approve 行与 DSH-30 文案逐字一致；
        // 不级联动作不会有明细行，兜底短语仅防御脏数据）
        const spec = CASCADE_BATCH[action]
        const verb = spec?.verb ?? '更新'
        const target = spec?.target ?? ''
        const skipReason = spec?.skipReason ?? '状态不符'
        const skippedNames = skippedList.map((s) => s.identifier).join('、')
        // DSH-40：一键批准容量提示（仅 approve）——本次进入待认领的任务数（主任务 1 + backlog 后代）
        // 超过项目并发上限时，调度器按容量差额只能逐个派工，toast 在既有文案后追加提醒（纯前端提示，
        // 不阻塞批准）；automation 配置不可用（App 传 null）时静默跳过，文案与现状完全一致。
        let capacityHint = ''
        if (cascading && action === 'approve' && automation != null) {
          const pendingCount = 1 + backlogDescendantCount
          if (pendingCount > automation.maxConcurrent) {
            capacityHint = `；当前并发上限 ${automation.maxConcurrent}，并行任务将逐个派发，可在看板头部「并行 ${automation.maxConcurrent}」调高`
          }
        }
        if (moved > 0 && skippedList.length > 0) showToast(`已${verb} ${moved + 1} 个，跳过 ${skippedList.length} 个（${skipReason}）：${skippedNames}${capacityHint}`)
        else if (moved > 0) showToast(`已一键${verb} ${moved + 1} 个${target}${capacityHint}`)
        else if (skippedList.length > 0) showToast(`已${verb}，跳过 ${skippedList.length} 个（${skipReason}）：${skippedNames}${capacityHint}`)
        onChanged()
      })
      .catch(onActionError)
  }

  function deleteTask(): void {
    call('taskboard.task.delete', { taskId: task.id, version: task.version })
      .then(() => { onClose(); onChanged() })
      .catch(onActionError)
  }

  // DSH-50：验收权放权/收回（人类专属 RPC taskboard.task.acceptance；模型工具刻意不提供）——
  // effective='human' → acceptanceBy:'planner'（放权），'planner' → 'human'（收回）；CAS version
  // 随调用（过期拒 TASK_STALE_VERSION）。成功 toast「已放权/已收回」后 onChanged() 刷新快照与详情
  // （version/徽标/按钮随新响应更新）；失败走 onActionError 顶栏就地显示，与既有权威操作同惯例。
  function toggleAcceptance(): void {
    const toPlanner = acceptance.effective !== 'planner'
    call('taskboard.task.acceptance', {
      taskId: task.id,
      acceptanceBy: toPlanner ? 'planner' : 'human',
      version: task.version,
    })
      .then(() => {
        showToast(toPlanner ? '已放权' : '已收回')
        onChanged()
      })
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

  // ---- DSH-29：就地增删前置依赖（整表提交 dependsOn；空数组由 host 归一 null = 清空全部前置）。
  // 环（含与 parentTaskId 混环）与跨项目由 host resolveDependsOn 校验兜底，失败走 onActionError 顶栏报错
  function updateDependsOn(next: string[]): void {
    call('taskboard.task.update', { taskId: task.id, version: task.version, dependsOn: next })
      .then(onChanged)
      .catch(onActionError)
  }
  function addDependsOn(predecessorId: string): void {
    if (predecessorId === '' || depIds.includes(predecessorId)) return
    updateDependsOn([...depIds, predecessorId])
  }
  function removeDependsOn(predecessorId: string): void {
    updateDependsOn(depIds.filter((id) => id !== predecessorId))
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
  // （DSH-42：复用上方 cascadeCountOf 的同一份后代统计，不再重复 BFS）
  const forbidden = descendantSet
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
  // ---- DSH-29：前置依赖（串行约束）——清单按依赖序展示（未完成排前），进度与告警同子任务区。
  // 旧 host 响应缺 dependsOn/dependsOnOpen 时按空清单/客户端计数降级，绝不解引用 undefined
  const depList = (Array.isArray(detail.dependsOn) ? detail.dependsOn : []).slice()
    .sort((a, b) => depsRank(a) - depsRank(b))
  const depIds = Array.isArray(task.dependsOn) ? task.dependsOn : []
  const depOpenCount = task.dependsOnOpen ?? depList.filter((d) => depsRank(d) === 0).length
  const depTotal = Math.max(depIds.length, depList.length)
  const depOpenIdentifiers = depList.filter((d) => depsRank(d) === 0).map((d) => d.identifier).join('、')
  // 新增前置的候选 = 同项目任务排除「自己 + 已声明前置」；（与 parentTaskId/dependsOn 混）成环由 host 校验兜底
  const dependsOptions: SelectOption[] = [
    { value: '', label: '选择前置任务…' },
    ...tasks.filter((t) => t.id !== task.id && !depIds.includes(t.id)).map((t) => ({ value: t.id, label: `${t.identifier} ${t.title}` })),
  ]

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
            // DSH-50：验收人徽标——「验收：人类 / 规划助手 / 规划助手（继承自 DSH-XX）」
            // （文案收口在 acceptanceBadgeText；放权态加 ip 高亮，人类态中性灰不误导）
            { className: acceptance.effective === 'planner' ? 'ip' : '', text: acceptanceBadgeText(acceptance) },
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
            {authorityActionsOf(task.status).map((action) => {
              // DSH-30/42：批量操作——后代中存在 status ∈ 该动作 from 集合的任务时，按钮升级批量
              // 语义「一键<动词>（含 N 个子任务）」（approve 保持 DSH-30 文案）；叶子任务/无可迁移
              // 后代保持原文案，点击与调用同现状。子任务自身的按钮同样只在它有自己的可迁移后代时
              // 才批量——级联只从持有可迁移后代的一方发起，与现状语义一致。
              const batchCount = cascadeCountOf(action.action)
              const batchSpec = CASCADE_BATCH[action.action]
              const label = batchSpec !== undefined && batchCount > 0
                ? `${batchSpec.batchLabel}（含 ${batchCount} 个子任务）`
                : action.label
              return (
                <button
                  key={action.action}
                  className={action.primary === true ? 'pri' : (action.danger === true ? 'dng' : '')}
                  onClick={() => transition(action.action)}
                >
                  {label}
                </button>
              )
            })}
            {/* DSH-50：放权/收回按钮（人类专属，与迁移按钮同一权威区、同一 title 口径）——
                放权后由规划助手执行验收，收回恢复人类验收；详情抽屉随时可双向切换 */}
            <button
              title={acceptance.effective === 'planner'
                ? '收回后恢复人类亲自验收（人工权威操作，模型无权执行）'
                : '放权后由规划助手执行验收，可随时收回（人工权威操作，模型无权执行）'}
              onClick={toggleAcceptance}
            >
              {acceptance.effective === 'planner' ? '收回验收权' : '放权给规划助手验收'}
            </button>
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
        {/* DSH-50：待助手验收提示（in_review 且验收权在规划助手手里时）——信息性提示行，
            说明人类按钮不隐藏不降级：上方权威区的验收通过/退回按钮照常可用 */}
        {task.status === 'in_review' && acceptance.effective === 'planner' && (
          <div className="tb-acchint" role="note">待规划助手验收（你仍可亲自验收）</div>
        )}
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
        {/* DSH-29：前置依赖（串行约束，与主/子关系正交）——清单可点击互跳、✕ 就地移除、
            选择器就地新增（增删整表提交 taskboard.task.update 带 dependsOn） */}
        <div className="tb-linkrow">
          <span className="tb-sub">↤ 前置依赖（{depTotal > 0 ? `${depTotal - depOpenCount}/${depTotal}` : '0'}）</span>
        </div>
        {depOpenCount > 0 && (
          <div className="tb-depwarn" role="note">
            ⛔ 前置依赖是串行约束：还有 {depOpenCount} 个未完成（{depOpenIdentifiers}）。需先完成全部前置依赖，本任务才能被认领 / 提交验收。
          </div>
        )}
        {depList.map((dep) => (
          <div className="tb-linkrow sub" key={`dep-${dep.id}`}>
            <button className="tb-link" title="打开前置任务" onClick={() => onOpenTask(dep.id)}>
              {dep.identifier} · {dep.title}
            </button>
            <span className={`tb-cp tb-${dep.status}`}>{STATUS_LABELS[dep.status] ?? dep.status}</span>
            <button className="tb-depdel" title="移除前置依赖" onClick={() => removeDependsOn(dep.id)}>✕</button>
          </div>
        ))}
        <div className="tb-linkrow">
          <span className="tb-sub">＋ 添加前置</span>
          <Sel value="" options={dependsOptions} onChange={addDependsOn} />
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
