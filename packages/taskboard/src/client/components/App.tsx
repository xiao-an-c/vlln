// @vlln/dsh-plugin-taskboard 浏览器 half：全屏看板浮层（shell.overlay 槽位）。
// 组合：左侧分类栏（纯过滤器）+ 七状态看板列 + 详情列（人类权威操作/编辑/删除/评论）+ 弹窗。
// 数据：5s 轮询 snapshot + 详情按需拉取；ctx 由入口经 props 注入（仅用 ctx.interval 轮询）。
// 本组件只做状态编排与装配：RPC 动作分属各子组件（CategorySidebar/TaskDetail/TModal/EModal），
// 列渲染在 BoardColumn，卡片与角标在 TaskCard，展示工具在 util.ts。
//
// DSH-8 优化：看板可全屏（头部 ⛶）、Markdown 渲染、body 级 Portal 浮动窗口语义；
// DSH-12 优化：更名 AI工作面板、done/canceled 列折叠、Esc 分层退出（全屏 → 详情 → 关板，一次一层）。
// DSH-14 优化：任务关联（子任务 ↔ 主任务，Obsidian 式双向链接）—— 关联派生数据（卡片角标）、
// 详情双向链接区（主任务/子任务互访）、新建/编辑弹窗与详情的主任务选择、从父任务新建子任务；
// 返工补依赖序：子任务是依赖项——快照归一带依赖进度，卡片 ⛔ 依赖未完成角标，详情依赖告警横幅。
// DSH-15 优化：会话结束可见——host 报告的最近结束 Worker 会话触发浏览器会话基线刷新（侧栏
// 立即恢复显示）；详情「查看会话」打不开时挂内置会话回放查看器（SModal）。
// DSH-22 优化：详情不再是浮动抽屉，作为 tb-layout 流内右区列，列左缘 Splitter 拖拽调宽
// （clamp）+ localStorage 宽度记忆。
// DSH-24 优化：工作空间选择记忆——projId 惰性读 localStorage、变更统一落盘，
// 刷新浏览器/重开看板后自动恢复上次选中的工作空间（记忆失效时走既有回落并回写修正）。
// DSH-25 优化：左右布局——左栏「分类 | 助手」二选一面板切换，切换行放在原分类标题位置
// （返工反馈：上下堆叠太占空间），左栏整体拖拽调宽（记忆 tb:width:left）；右栏只剩详情
// （键 tb:width:right 沿用，语义收窄为详情列宽），DSH-22 的 z 轴层叠特例删除。
// DSH-28 优化：自动派工开关旁「并行 N」并发选择器（1-8，项目级 maxConcurrent），
// 改选即调 automation.set；关闭自动派工时选择器禁用。
// DSH-40 优化：automation 快照带可用性（host 响应缺 maxConcurrent 字段 → 配置不可用），
// 可用时把 { enabled, maxConcurrent } 传入 TaskDetail 供一键批准容量提示，不可用传 null 静默跳过。
// DSH-44 优化：左栏「分类 | 助手」行右侧 ⚙ 项目设置入口（margin-left:auto 推到最右，无有效项目
// 禁用）+ 清单驱动的轻量设置弹层（首项：自动派工并发，复用 Sel + setConcurrency 与头部同一
// auto 状态源；旧 host 缺 maxConcurrent 降级显示「—」；Esc 只关设置层、点弹层外关闭，
// 看板浮层与其余层级保持）。
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { call } from '../rpc'
import { newTaskDraftPrefix } from '../draft'
import { errorMessage } from '../util'
import { APP_NAME, APP_SUB, APP_TITLE, STATUS_ORDER, FOLD_STATUSES, FOLD_THRESHOLD, setOpen, useOpen } from '../state'
import { MAX_AUTO_CONCURRENT } from '../../types'
import { Sel } from './Sel'
import { TModal } from './TModal'
import { EModal } from './EModal'
import { SModal } from './SModal'
import { BoardColumn } from './BoardColumn'
import { CategorySidebar } from './CategorySidebar'
import { ChatPanel } from './ChatPanel'
import { TaskDetail, type SessionsFace } from './TaskDetail'
import { Splitter } from './Splitter'
import { BodyPortal } from './Portal'
import { descendantIdsOf } from '../util'
import type { AutomationStatus, PresetInfo, PublicTask, RelatedTaskInfo, Snapshot, TaskDetailData, TaskEditValues, TaskFormValues } from '../types'

/** App 需要的宿主 ctx 最小面（interval 轮询 + 会话服务透传给抽屉） */
export interface BoardClientContext {
  interval(fn: () => void, ms: number): () => void
  sessions?: SessionsFace
}

const POLL_MS = 5000
/** 「＋ 新建分类」之外的两个固定过滤行 */
const UNCATEGORIZED = 'none'

// ---- DSH-28：自动派工并发选择器的选项（1-8，与 host MAX_AUTO_CONCURRENT 对齐）----
const CONCURRENCY_OPTIONS = Array.from({ length: MAX_AUTO_CONCURRENT }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))

/** DSH-28：并发上限客户端兜底收敛——旧 host 响应缺省/非法按 1 处理，越界值收敛到 1-8 边界 */
function clampConcurrency(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return 1
  return Math.min(MAX_AUTO_CONCURRENT, Math.max(1, Math.round(n)))
}

/**
 * DSH-40：host 响应是否携带有效的 maxConcurrent——旧 host 缺字段时 Number(undefined) 为 NaN，
 * 据此判定 automation 配置不可用（TaskDetail 的容量提示静默跳过），与 clampConcurrency 的
 * 「缺省按 1」兜底口径互补：显示可兜底，提示不臆造。
 */
function hasMaxConcurrent(value: unknown): boolean {
  return Number.isFinite(typeof value === 'number' ? value : Number(value))
}

/**
 * DSH-44：设置项清单条目——设置弹层的渲染由数组驱动（SETTING_ITEMS），面板结构固定为
 * 「标题 + 控件 + 说明」，追加设置项只需在组件内清单里追加一个条目，弹层 JSX 不用改。
 * 控件是渲染闭包（读 App 状态源、调既有动作），所以清单在组件体内组装而非模块常量。
 */
interface SettingItem {
  /** 稳定键（React 列表 key；也是未来扩展时的稳定标识） */
  key: string
  /** 条目标题（一行短语） */
  title: string
  /** 条目说明（小字灰字；含取值语义与操作指引） */
  desc: string
  /** 控件渲染闭包：优先复用既有组件与动作（如 Sel + setConcurrency） */
  render(): ReactNode
}

// ---- DSH-25：左右布局尺寸规格与本地记忆 ----
// 左栏（分类+对话上下堆叠）与右栏（详情列）各自拖拽调宽（320–720）；键与 draft.ts 草稿
// 记忆同风格（读写全部 try/catch 静默降级）——尺寸记忆只是体验增强，存取失败绝不影响布局。
// tb:width:right 沿用 DSH-22 起的键：语义收窄为「详情列宽」，存量记忆直接生效、无需清理。
const LEFT_WIDTH = { min: 320, max: 720, def: 460 }
const LEFT_WIDTH_KEY = 'tb:width:left'
const RIGHT_WIDTH = { min: 320, max: 720, def: 460 }
const RIGHT_WIDTH_KEY = 'tb:width:right'
// 旧「双列布局 / 上下分层」的遗留键：结构已改，启动时顺手清掉，避免僵尸数据
const LEGACY_WIDTH_KEYS = ['tb:width:chat', 'tb:width:detail', 'tb:height:chat']

interface SizeSpec { min: number; max: number; def: number }

/** 尺寸 clamp：非法值（越界/NaN）一律拉回 [min, max] 区间 */
function clampSize(size: number, spec: SizeSpec): number {
  return Math.min(spec.max, Math.max(spec.min, size))
}

/** 读记忆尺寸：无记录/解析失败按默认值；历史越界值按当前 clamp 规格收敛 */
function loadSize(key: string, spec: SizeSpec): number {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) return spec.def
    const parsed = Number(raw)
    return Number.isFinite(parsed) ? clampSize(parsed, spec) : spec.def
  } catch { return spec.def }
}

/** 写记忆尺寸：配额满/隐私模式等异常静默放弃 */
function saveSize(key: string, size: number): void {
  try { localStorage.setItem(key, String(size)) } catch { /* 记忆丢弃，尺寸仍即时生效 */ }
}

// ---- DSH-24：工作空间选择记忆（键风格对齐 tb:width:right；读写对齐 loadSize/saveSize）----
// 记忆只是体验增强：localStorage 不可用/配额满/隐私模式一律静默降级，选择功能本身不受影响。
// 读出的值不做客户端格式校验——project id 是 host 发的不透明字符串，客户端无法区分
// 「损坏值」与「合法但已失效的 id」，两者统一交给快照回落逻辑兜底（不在列表 → 回落 + 回写修正）。
const PROJ_LAST_KEY = 'tb:proj:last'

/** 读记忆的工作空间 id：无记录/空值/读取抛错一律返回空串（按无记忆处理，走既有回落） */
function loadProjLast(): string {
  try {
    const raw = localStorage.getItem(PROJ_LAST_KEY)
    return typeof raw === 'string' ? raw : ''
  } catch { return '' }
}

/** 写记忆的工作空间 id：配额满/隐私模式等异常静默放弃（选择仍即时生效） */
function saveProjLast(id: string): void {
  try { localStorage.setItem(PROJ_LAST_KEY, id) } catch { /* 记忆丢弃，选择仍即时生效 */ }
}

function FullscreenIcon({ active }: { active: boolean }) {
  return (
    <svg width={12} height={12} viewBox="0 0 12 12" fill="none" aria-hidden="true" style={{ marginRight: 4 }}>
      {active
        ? <path d="M4.5 1v3.5H1M7.5 11V7.5H11M11 4.5H7.5V1M1 7.5h3.5V11" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        : <path d="M4.2 1H1v3.2M7.8 1H11v3.2M11 7.8V11H7.8M1 7.8V11h3.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  )
}

/** DSH-44：设置齿轮图标——inline SVG 而非 ⚙ 字符（部分系统字体下会渲染成 emoji 彩色字形，观感不可控） */
function GearIcon() {
  return (
    <svg width={12} height={12} viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <circle cx="6" cy="6" r="1.8" stroke="currentColor" strokeWidth="1.2" />
      <path
        d="M6 1v1.6M6 9.4V11M1 6h1.6M9.4 6H11M2.5 2.5l1.1 1.1M8.4 8.4l1.1 1.1M9.5 2.5L8.4 3.6M3.6 8.4l-1.1 1.1"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  )
}

/** 项目内任务按分类聚合计数（未归属或已删分类计入「未分类」） */
function countByCategory(tasks: PublicTask[], knownCategoryIds: Record<string, string>): Record<string, number> {
  const counts: Record<string, number> = { none: 0 }
  for (const task of tasks) {
    const categoryId = task.categoryId
    if (categoryId !== null && knownCategoryIds[categoryId] !== undefined) {
      counts[categoryId] = (counts[categoryId] ?? 0) + 1
    } else {
      counts.none++
    }
  }
  return counts
}

/** DSH-14：项目内任务关联派生数据 —— id 索引 / 每任务子任务数 / 子任务→主任务编号（卡片角标用） */
function buildTaskLinks(tasks: PublicTask[]): {
  taskById: Record<string, PublicTask>
  subtaskCounts: Record<string, number>
  parentRefs: Record<string, string>
} {
  const taskById: Record<string, PublicTask> = {}
  for (const t of tasks) taskById[t.id] = t
  const subtaskCounts: Record<string, number> = {}
  const parentRefs: Record<string, string> = {}
  for (const t of tasks) {
    const parentId = t.parentTaskId ?? null
    if (parentId === null) continue
    subtaskCounts[parentId] = (subtaskCounts[parentId] ?? 0) + 1
    const parent = taskById[parentId]
    if (parent !== undefined) parentRefs[t.id] = parent.identifier
  }
  return { taskById, subtaskCounts, parentRefs }
}

/**
 * DSH-14：详情响应形状归一 —— 容忍旧版 host 不带 parent/subtasks 字段
 * （web 进程未重启时「client 新 / 内存中 host 旧」的混合窗口）。不归一会在 TaskDetail
 * 渲染时对 undefined 解引用抛错，React 整树卸载导致看板浮层消失。
 * 展开优先：只覆写 DSH-14 已知字段，其余字段（如 DSH-15 sessionRunning）原样保留。
 */
function normalizeDetail(detail: TaskDetailData): TaskDetailData {
  return {
    ...detail,
    task: normalizeTask(detail.task),
    parent: detail.parent ?? null,
    subtasks: Array.isArray(detail.subtasks) ? detail.subtasks : [],
    // DSH-29：前置依赖清单缺省空数组（旧 host 响应兼容，绝不解引用 undefined）
    dependsOn: Array.isArray(detail.dependsOn) ? detail.dependsOn : [],
    comments: Array.isArray(detail.comments) ? detail.comments : [],
  }
}

/**
 * DSH-14 依赖序 + DSH-29 前置依赖：任务视图归一 —— parentTaskId null 归一 + 依赖进度缺省 0
 * + dependsOn 缺省空数组（旧 host 快照无这些字段的混合窗口按空处理，渲染端再 ?? 双保险）。
 */
function normalizeTask(t: PublicTask): PublicTask {
  return {
    ...t,
    parentTaskId: t.parentTaskId ?? null,
    dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn : [],
    dependsOnOpen: t.dependsOnOpen ?? 0,
    subtaskTotal: t.subtaskTotal ?? 0,
    subtaskDone: t.subtaskDone ?? 0,
    subtaskOpen: t.subtaskOpen ?? 0,
  }
}

export function App({ ctx }: { ctx: BoardClientContext }) {
  const [isOpen] = useOpen()
  const [snap, setSnap] = useState<Snapshot | null>(null)
  // DSH-24：projId 初值惰性读 localStorage 记忆（对齐 stackW 的 useState(() => load) 写法）——
  // 刷新浏览器后重挂组件，从记忆恢复上次选中的工作空间，而不是回落第一个项目
  const [projId, setProjId] = useState(() => loadProjLast())
  const [catSel, setCatSel] = useState('')
  const [error, setError] = useState('')
  const [modal, setModal] = useState<'' | 'task'>('')
  // AI工作面板 对话：助手面板开关（绑定当前选中项目；DSH-25 返工起与分类在左栏二选一切换，
  // chatOpen=true = 左栏显示助手面板、分类面板让位；头部不再另设对话开关）
  const [chatOpen, setChatOpen] = useState(false)
  // 新建弹窗重挂计数：对话「变成任务」预填草稿后强制 TModal 重读草稿（弹窗已开时也生效）
  const [modalNonce, setModalNonce] = useState(0)
  // DSH-14：从父任务抽屉「＋ 新建子任务」进入时固定的新任务主任务（null = 头部「＋ 任务」普通入口）
  const [newParent, setNewParent] = useState<RelatedTaskInfo | null>(null)
  // DSH-28：mc = 项目级自动派工并发上限（maxConcurrent，1-8；host 缺省 1 = 串行）
  // DSH-40：ok = host 响应携带有效 maxConcurrent（automation 配置可用性；false = 容量提示静默跳过）
  const [auto, setAuto] = useState({ en: false, ac: 0, mc: 1, ok: false })
  const [detId, setDetId] = useState<string | null>(null)
  const [detD, setDetD] = useState<TaskDetailData | null>(null)
  const [tk, setTk] = useState(0)
  const [editOpen, setEditOpen] = useState(false)
  // DSH-15：内置会话回放查看器（null = 关闭；详情抽屉「查看会话」主界面打不开时挂出）
  const [sessId, setSessId] = useState<string | null>(null)
  const [fs, setFs] = useState(false)
  const [presets, setPresets] = useState<PresetInfo[]>([])
  const [presetDef, setPresetDef] = useState('standard')
  // DSH-12：done/canceled 列折叠记忆（undefined = 未手动操作，按 FOLD_THRESHOLD 自动判定）
  const [folds, setFolds] = useState<Record<string, boolean>>({})
  // DSH-15：已处理过的「最近结束会话」去重（避免同一会话反复触发基线刷新）
  const endedSeen = useRef<Set<string>>(new Set())
  // 对话「变成任务」的预填内容（null = 普通新建；仅作用于下一次打开的 TModal）
  const [chatPrefill, setChatPrefill] = useState<{ title: string; desc: string } | null>(null)
  // DSH-44：左栏「分类 | 助手」行右侧的项目设置弹层开关（设置是项目级的；点外/Esc 关闭）
  const [settingsOpen, setSettingsOpen] = useState(false)
  // ---- DSH-25：左栏（分类+对话）与右栏（详情列）各自的宽度状态 + ref 镜像 ----
  // 初值读 localStorage 记忆，改动即写回。两栏共用同一套机制（规格/键不同），
  // 拖拽换算差异只在方向：左栏分隔条在其右缘（base + totalDx），右栏分隔条在其左缘（base - totalDx）。
  const [leftW, setLeftW] = useState(() => loadSize(LEFT_WIDTH_KEY, LEFT_WIDTH))
  const [stackW, setStackW] = useState(() => loadSize(RIGHT_WIDTH_KEY, RIGHT_WIDTH))
  // 尺寸基准的 ref 镜像：拖拽是连续事件（pointermove），React 18 下相邻 move 的重渲染
  // 会被合并/延后——从渲染闭包读值会丢事件，整板重渲染变慢时肉眼可见地「不跟手」。
  // 事件内先同步推进 ref 再入 state，相邻 move 互不依赖重渲染。
  const leftWRef = useRef(leftW)
  const stackWRef = useRef(stackW)
  // 拖拽换算基准：Splitter 的 onDragStart（pointerdown）时刻的尺寸快照。
  // 尺寸 = 快照 ± 指针累计位移，是指针位置的纯函数——事件丢失/重复都不漂移，
  // 反向拖动立即重新贴合指针（修复「指针悬空一段后猛跳」）。
  const leftDragBase = useRef(0)
  const stackDragBase = useRef(0)
  // 旧「双列布局」遗留键一次性清理（尽力而为；结构已改，避免僵尸数据常驻）
  useEffect(function () {
    for (const key of LEGACY_WIDTH_KEYS) {
      try { localStorage.removeItem(key) } catch { /* 忽略 */ }
    }
  }, [])

  /** 打开新建任务弹窗（parent 非空 = 从父任务抽屉进入，主任务固定不可改） */
  function openCreate(parent: RelatedTaskInfo | null = null): void {
    setNewParent(parent)
    setChatPrefill(null)
    setModal('task')
  }

  /** AI工作面板 对话「变成任务」：建议预填进当前项目的新建弹窗（prefill prop + bump nonce 强制重挂） */
  function composeTaskFromChat(title: string, desc: string): void {
    setChatPrefill({ title, desc })
    setNewParent(null)
    setModalNonce((n) => n + 1)
    setModal('task')
  }

  // ---- DSH-25：左栏宽度变更统一入口（clamp + 即时落盘）；值以 ref 为准（见上方 ref 镜像注释）----
  function applyLeftWidth(width: number): void {
    const next = clampSize(width, LEFT_WIDTH)
    leftWRef.current = next
    setLeftW(next)
    saveSize(LEFT_WIDTH_KEY, next)
  }

  // ---- 右栏（详情列）宽度变更统一入口：机制同 applyLeftWidth，键/规格不同 ----
  function applyStackWidth(width: number): void {
    const next = clampSize(width, RIGHT_WIDTH)
    stackWRef.current = next
    setStackW(next)
    saveSize(RIGHT_WIDTH_KEY, next)
  }

  // ---- DSH-24：项目选择统一入口（setState 即时生效 + localStorage 落盘）----
  // projId 的全部变更路径（头部 Sel、快照回落）都从这里走，避免某条路径忘记落盘
  // 导致「看起来选中了、刷新又丢」的记忆缺口；写入失败静默，不影响本次选择。
  function selectProj(id: string): void {
    setProjId(id)
    saveProjLast(id)
  }

  // ---- 数据获取：快照轮询 / 自动化状态 / 任务详情（全部依赖 isOpen 与 tk） ----
  function refresh(): void {
    call<Snapshot>('taskboard.snapshot')
      .then((s) => setSnap({ ...s, tasks: Array.isArray(s.tasks) ? s.tasks.map(normalizeTask) : [] }))
      .catch(() => {})
  }
  function bump(): void {
    setTk((t) => t + 1)
    refresh()
  }
  function reportError(e: unknown): void {
    setError(errorMessage(e))
    bump()
  }

  useEffect(function () {
    if (!isOpen) return
    refresh()
    call<{ presets: PresetInfo[]; defaultId: string }>('taskboard.presets').then(function (r) {
      setPresets(Array.isArray(r.presets) ? r.presets : [])
      if (typeof r.defaultId === 'string' && r.defaultId !== '') setPresetDef(r.defaultId)
    }).catch(() => {})
    return ctx.interval(refresh, POLL_MS)
  }, [isOpen])

  useEffect(function () {
    if (snap === null || snap.projects.length === 0) return
    const found = snap.projects.some((p) => p.id === projId)
    // DSH-24：回落走 selectProj 统一落盘——记忆的 id 不在快照项目列表（store 被重置/
    // 换浏览器 profile 等）时，除回落第一个项目外，还要把存储值同步修正为回落后
    // 的 id，不留僵尸 id（下次刷新又拿失效 id 走一遍回落）。项目列表为空时上面已
    // 提前返回：保持 projId 原值、不写存储。
    if (!found) selectProj(snap.projects[0].id)
  }, [snap])

  useEffect(function () {
    setCatSel('')
  }, [projId])

  /** DSH-15：host 报告的最近结束 Worker 会话 → 刷新浏览器会话基线，让已结束会话
   *  立刻回到侧栏工作区分组（dispose 即被从清单移除，不刷新要等页面重载） */
  function noteEndedSessions(ids: unknown): void {
    if (!Array.isArray(ids)) return
    const fresh: string[] = []
    for (const id of ids) {
      if (typeof id !== 'string' || id === '' || endedSeen.current.has(id)) continue
      endedSeen.current.add(id)
      fresh.push(id)
    }
    if (fresh.length === 0) return
    try { ctx.sessions?.refresh?.() } catch { /* 基线刷新失败静默：详情内查看会话还有回放兜底 */ }
  }

  useEffect(function () {
    if (projId === '') return
    call<AutomationStatus>('taskboard.automation', { projectId: projId })
      .then((r) => {
        setAuto({ en: r.enabled === true, ac: r.active || 0, mc: clampConcurrency(r.maxConcurrent), ok: hasMaxConcurrent(r.maxConcurrent) })
        noteEndedSessions(r.ended)
      })
      .catch(() => {})
  }, [projId, tk])

  useEffect(function () {
    if (detId === null) { setDetD(null); return }
    let alive = true
    call<TaskDetailData>('taskboard.task', { taskId: detId })
      .then((r) => { if (alive) setDetD(normalizeDetail(r)) })
      .catch(() => { if (alive) setDetD(null) })
    return function () { alive = false }
  }, [detId, tk])

  useEffect(function () {
    setEditOpen(false)
  }, [detId])

  // DSH-15：切换详情任务时收起会话回放查看器
  useEffect(function () {
    setSessId(null)
  }, [detId])

  // DSH-12：Esc 分层退出——一次按键只退一层。编辑器/Markdown 全屏与弹窗（TModal/EModal）
  // 都在捕获阶段 stopPropagation 独占 Esc 并优先关自己，不会落到这里；能落到面板层说明
  // 上层弹窗已清空，此时按「设置弹层（DSH-44）→ 面板全屏 → 详情抽屉 → 看板浮层」从上往下
  // 退一层——设置层是最晚打开的面板级浮层，先退它且只退它（看板与其余层级保持），再按
  // 才轮到既有分层。IME 组合中的 Esc（候选窗消键）忽略，避免中文输入时被误关。
  useEffect(function () {
    if (!isOpen) return
    function onKey(ev: KeyboardEvent) {
      if (ev.key !== 'Escape') return
      if (ev.isComposing || ev.keyCode === 229) return
      if (settingsOpen) { setSettingsOpen(false); return }
      if (fs) { setFs(false); return }
      if (detId !== null) { setDetId(null); return }
      setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return function () { document.removeEventListener('keydown', onKey) }
  }, [isOpen, fs, detId, settingsOpen])

  // ---- 派生数据（每次渲染重算的小看板，量级有限；保持纯函数便于阅读） ----
  const projects = snap?.projects ?? []
  const project = projects.find((p) => p.id === projId) ?? null
  const categories = project !== null && Array.isArray(project.categories) ? project.categories : []
  const categoryNames: Record<string, string> = {}
  for (const c of categories) categoryNames[c.id] = c.name
  const presetNames: Record<string, string> = {}
  for (const p of presets) presetNames[p.id] = p.name
  const projTasks = (snap?.tasks ?? []).filter((t) => t.projectId === projId)
  const counts = countByCategory(projTasks, categoryNames)
  // DSH-14：主任务/子任务关联派生数据（卡片角标 + 抽屉链接导航）
  const { subtaskCounts, parentRefs } = buildTaskLinks(projTasks)
  const effCat = (catSel !== '' && catSel !== UNCATEGORIZED && categoryNames[catSel] === undefined) ? '' : catSel
  const tasks = projTasks.filter((t) => {
    if (effCat === '') return true
    if (effCat === UNCATEGORIZED) return t.categoryId === null || categoryNames[t.categoryId] === undefined
    return t.categoryId === effCat
  })
  const defaultPresetName = presetNames[presetDef] ?? presetDef
  // DSH-25：助手面板显示条件（开关打开且当前项目有效）——tab 高亮与面板渲染同源，
  // 项目失效的瞬态自动落回分类面板，不会出现「助手 tab 亮着、显示的却是分类」
  const chatVisible = chatOpen && project !== null

  function isFolded(status: string, count: number): boolean {
    if (!(FOLD_STATUSES as string[]).includes(status)) return false
    if (folds[status] !== undefined) return folds[status]
    return count >= FOLD_THRESHOLD
  }
  function toggleFold(status: string, count: number): void {
    setFolds(function (f) {
      const next = { ...f }
      next[status] = !isFolded(status, count)
      return next
    })
  }

  // ---- 动作：创建 / 编辑保存 / 分类管理 / 自动派工开关 / 项目默认模式 ----
  function createTask(values: TaskFormValues): Promise<unknown> {
    // 描述为空时省略键：host optStr('') 会抛 TASK_INVALID_INPUT（空描述应允许）
    const payload: Record<string, unknown> = {
      projectId: projId, title: values.title, priority: values.pri, startStatus: values.st,
    }
    if (values.desc !== '') payload.description = values.desc
    if (values.catNew !== '') payload.newCategory = values.catNew
    else if (values.catId !== '') payload.categoryId = values.catId
    if (values.preId !== '') payload.presetId = values.preId
    if (values.parentId !== '') payload.parentTaskId = values.parentId
    // 返回 promise 给 TModal：成功关窗；失败保持打开并在弹窗内就地显示错误（弹窗遮罩会挡住顶部 .tb-err）
    return call('taskboard.task.create', payload).then(function () { setModal(''); setChatPrefill(null); bump() })
  }

  function saveEdit(values: TaskEditValues): Promise<unknown> {
    if (detD === null) return Promise.reject(new Error('任务详情已关闭，请重新打开后再编辑'))
    return call('taskboard.task.update', {
      taskId: detD.task.id, version: detD.task.version,
      title: values.title, description: values.desc, priority: values.pri,
      categoryId: values.catId === '' ? null : values.catId,
      presetId: values.preId === '' ? null : values.preId,
      parentTaskId: values.parentId === '' ? null : values.parentId,
    }).then(function () { setEditOpen(false); bump() })
  }

  function categoryCreate(name: string): Promise<unknown> {
    return call('taskboard.category.create', { projectId: projId, name }).then(bump)
  }
  function categoryRename(categoryId: string, name: string): Promise<unknown> {
    return call('taskboard.category.rename', { projectId: projId, categoryId, name }).then(bump)
  }
  function categoryDelete(categoryId: string): Promise<unknown> {
    return call('taskboard.category.delete', { projectId: projId, categoryId })
      .then(function () { if (catSel === categoryId) setCatSel(''); bump() })
  }

  function toggleAutomation(): void {
    call<AutomationStatus>('taskboard.automation.set', { projectId: projId, enabled: !auto.en })
      .then(function (r) {
        setAuto({ en: r.enabled === true, ac: r.active || 0, mc: clampConcurrency(r.maxConcurrent), ok: hasMaxConcurrent(r.maxConcurrent) })
        noteEndedSessions(r.ended); bump()
      })
      .catch(reportError)
  }

  /** DSH-28：改项目并发上限——即调 automation.set（enabled 带现值，只改 maxConcurrent） */
  function setConcurrency(maxConcurrent: number): void {
    call<AutomationStatus>('taskboard.automation.set', { projectId: projId, enabled: auto.en, maxConcurrent })
      .then(function (r) {
        setAuto({ en: r.enabled === true, ac: r.active || 0, mc: clampConcurrency(r.maxConcurrent), ok: hasMaxConcurrent(r.maxConcurrent) })
        noteEndedSessions(r.ended); bump()
      })
      .catch(reportError)
  }

  function setProjectPreset(presetId: string): void {
    call('taskboard.project.preset', { projectId: projId, presetId }).then(bump).catch(reportError)
  }

  function openTask(taskId: string): void {
    setDetId(taskId)
    setError('')
  }

  if (!isOpen) return null

  // ---- 头部控件 ----
  const projectOptions = projects.length === 0
    ? [{ value: '', label: '无工作区' }]
    : projects.map((p) => ({ value: p.id, label: p.name }))
  const modeSelector = projects.length > 0 && presets.length > 0 ? (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
      <span className="tb-sub">模式</span>
      <Sel
        value={(project !== null && project.presetId !== undefined && project.presetId !== '') ? project.presetId : presetDef}
        options={presets.map((p) => ({ value: p.id, label: p.name }))}
        onChange={setProjectPreset}
      />
    </span>
  ) : null
  const automationButton = projects.length > 0 ? (
    <button className={auto.en ? 'tb-btn on' : 'tb-btn'} onClick={toggleAutomation}>
      {auto.en ? '● 自动派工：开' : '○ 自动派工：关'}
    </button>
  ) : null
  // DSH-28：并发选择器（「并行 N」，1-8）——改选即调 automation.set；关闭自动派工时禁用
  const concurrencySelector = projects.length > 0 ? (
    <span
      style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}
      title="自动派工并发 Worker 数（项目级）：N 个任务同一轮并行派工"
    >
      <span className="tb-sub">并行</span>
      <Sel
        value={String(auto.mc)}
        options={CONCURRENCY_OPTIONS}
        onChange={(v) => setConcurrency(Number(v))}
        disabled={!auto.en}
      />
    </span>
  ) : null

  // ---- DSH-44：项目设置项清单（设置弹层渲染由本数组驱动）----
  // 追加设置项的方式：在此数组追加一个 { key, title, desc, render } 条目即可——弹层按序渲染
  // 标题/控件/说明，结构零改动；控件优先复用既有组件与动作（如 Sel + setConcurrency），
  // 与头部控件共享同一状态源（auto），双入口天然同步。
  const SETTING_ITEMS: SettingItem[] = [
    {
      key: 'autoConcurrency',
      title: '自动派工并发',
      // 说明固定含「项目级，N 个任务同一轮并行派工」；关闭时追加先开启指引（与头部选择器同规则）
      desc: '项目级，N 个任务同一轮并行派工' + (auto.en ? '' : '；自动派工已关闭，请先在头部开启'),
      render: () => {
        // DSH-40 口径：旧 host 响应缺 maxConcurrent（配置不可用）→ 面板降级显示「—」不渲染控件
        if (!auto.ok) return <span className="tb-sub">—</span>
        return (
          <Sel
            value={String(auto.mc)}
            options={CONCURRENCY_OPTIONS}
            onChange={(v) => setConcurrency(Number(v))}
            disabled={!auto.en}
          />
        )
      },
    },
  ]

  // ---- 看板列 / 侧栏 / 抽屉 / 弹窗 ----
  const board = projects.length === 0 ? (
    <div className="tb-empty">尚未发现 DSH 工作区。</div>
  ) : (
    <div className="tb-board">
      {STATUS_ORDER.map(function (status) {
        const columnTasks = tasks.filter((t) => t.status === status)
        return (
          <BoardColumn
            key={status}
            status={status}
            tasks={columnTasks}
            folded={isFolded(status, columnTasks.length)}
            onToggleFold={() => toggleFold(status, columnTasks.length)}
            onOpenTask={openTask}
            categoryNames={categoryNames}
            presetNames={presetNames}
            parentRefs={parentRefs}
            subtaskCounts={subtaskCounts}
          />
        )
      })}
    </div>
  )

  const sidebar = projects.length > 0 ? (
    // key=projId：切换项目时重置侧栏内部的新建/重命名/确认删除状态（原 App 行为）
    <CategorySidebar
      key={projId}
      totalCount={projTasks.length}
      uncategorizedCount={counts.none}
      categories={categories}
      counts={counts}
      selectedId={catSel}
      onSelect={setCatSel}
      onCreate={categoryCreate}
      onRename={categoryRename}
      onDelete={categoryDelete}
      onActionError={reportError}
    />
  ) : null

  let modalEl = null
  if (modal === 'task') {
    // DSH-19：新建草稿作用域 = 项目（从父任务「＋ 新建子任务」进入时再按父任务区分）；
    // key = 作用域键 + nonce：弹窗开着时切项目/切上下文 → 重挂并恢复对应作用域的草稿；
    // 对话「变成任务」预填后 bump nonce 强制重挂重读 prefill（draftKey 本身保持纯净作用域）
    const taskDraftKey = newTaskDraftPrefix(projId, newParent !== null ? newParent.id : null)
    modalEl = (
      <TModal
        key={`${taskDraftKey}#${modalNonce}`}
        draftKey={taskDraftKey}
        prefill={chatPrefill}
        categories={categories}
        presets={presets}
        tasks={projTasks}
        fixedParent={newParent}
        followName={defaultPresetName}
        onCancel={() => { setModal(''); setChatPrefill(null) }}
        onCreate={createTask}
      />
    )
  } else if (editOpen && detD !== null) {
    // DSH-12：编辑弹窗与创建同款全字段 —— 传入 cats/presets（分类、执行模式不再隐藏）
    modalEl = (
      <EModal
        task={detD.task}
        categories={categories}
        presets={presets}
        tasks={projTasks}
        followName={defaultPresetName}
        onCancel={() => setEditOpen(false)}
        onSave={saveEdit}
      />
    )
  } else if (sessId !== null) {
    // DSH-15：会话回放查看器（已结束会话在主界面打不开时的内置兜底）
    modalEl = <SModal sessionId={sessId} onClose={() => setSessId(null)} />
  }

  // 根浮层 portal 到 body（层级契约见 Portal.tsx：z:26，盖过 better-sidebar 25、让出 cordis 面板 30）。
  // 六轮反馈：backdrop pointer-events:none 且无 onMouseDown 关闭——面板外点击全部穿透
  // （点侧栏/主界面都直达下层），不再出现「点看板外把点击吞掉」的情况。
  return (
    <BodyPortal>
      <div className="tb-backdrop">
        <div className={fs ? 'tb-panel tb-full' : 'tb-panel'}>
          <div className="tb-head">
            <h2 className="tb-title" title={APP_TITLE}>{APP_NAME}</h2>
            <span className="tb-sub">
              {`${APP_SUB} · ${snap === null ? '…' : `${project !== null ? `${project.name} · ` : ''}${tasks.length} 个任务`}`}
            </span>
            <Sel value={projId} options={projectOptions} onChange={selectProj} />
            <button className="tb-btn" onClick={() => openCreate()}>＋ 任务</button>
            {modeSelector}
            {automationButton}
            {concurrencySelector}
            <span className="tb-spacer" />
            <button
              className="tb-btn"
              title={fs ? '还原窗口大小（Esc 退出全屏）' : '全屏显示（Esc 退出全屏）'}
              onClick={() => setFs(!fs)}
            >
              <FullscreenIcon active={fs} />
              {fs ? '还原' : '全屏'}
            </button>
            <button className="tb-btn" onClick={() => setOpen(false)}>关闭</button>
          </div>
          {error !== '' && <div className="tb-err">{error}</div>}
          {/* DSH-25 返工：左右布局——左栏「分类 | 助手」二选一面板（切换行在原分类标题位置）
              | 看板 | [详情时] 分隔条 + 右栏（只剩详情，DSH-22 的 z 轴层叠已删） */}
          <div className="tb-layout">
            {projects.length > 0 && (
              <div className="tb-left" style={{ width: leftW }}>
                {/* 切换行取代分类自带标题（CategorySidebar 不再渲染 .tb-side-h）；
                    chatOpen 即「助手面板打开」的唯一状态源，头部不再另设对话开关 */}
                <div className="tb-left-tabs">
                  <button
                    className={chatVisible ? 'tb-left-tab' : 'tb-left-tab on'}
                    onClick={() => setChatOpen(false)}
                  >
                    分类
                  </button>
                  <button
                    className={chatVisible ? 'tb-left-tab on' : 'tb-left-tab'}
                    title="规划助手（绑定当前项目；只研究规划，不执行工作）"
                    disabled={project === null}
                    onClick={() => setChatOpen(true)}
                  >
                    助手
                  </button>
                  {/* DSH-44：行右侧项目设置入口（margin-left:auto 推到最右）；设置是项目级的，
                      无有效项目时禁用；再点一次收起 */}
                  <button
                    className={settingsOpen ? 'tb-left-gear on' : 'tb-left-gear'}
                    title="项目设置"
                    aria-label="项目设置"
                    disabled={project === null}
                    onClick={() => setSettingsOpen(!settingsOpen)}
                  >
                    <GearIcon />
                  </button>
                  {/* DSH-44：轻量设置弹层（挂在按钮下方的小 popover，看板浮层不关）——
                      tb-set-bk 铺满视口承接「点弹层外关闭」，tb-setpanel z 更高保证面板内可交互；
                      条目渲染由 SETTING_ITEMS 清单驱动（key/标题/控件/说明） */}
                  {settingsOpen && project !== null && (
                    <div className="tb-setwrap">
                      <div className="tb-set-bk" onMouseDown={() => setSettingsOpen(false)} />
                      <div className="tb-setpanel">
                        <strong className="tb-set-h">项目设置</strong>
                        {SETTING_ITEMS.map(function (item) {
                          return (
                            <div className="tb-set-item" key={item.key}>
                              <div className="tb-set-row">
                                <span className="tb-set-t">{item.title}</span>
                                {item.render()}
                              </div>
                              <div className="tb-set-d">{item.desc}</div>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </div>
                {chatVisible ? (
                  <ChatPanel
                    ctx={ctx}
                    projectId={projId}
                    projectName={project.name}
                    onClose={() => setChatOpen(false)}
                    onComposeTask={composeTaskFromChat}
                  />
                ) : (
                  sidebar
                )}
                {/* 分隔条钉在左栏右缘（absolute 定位见样式）：向右拖=加宽，双击重置 */}
                <Splitter
                  title="拖拽调宽左栏（双击重置默认）"
                  onDragStart={() => { leftDragBase.current = leftWRef.current }}
                  onResize={(totalDx) => applyLeftWidth(leftDragBase.current + totalDx)}
                  onReset={() => applyLeftWidth(LEFT_WIDTH.def)}
                />
              </div>
            )}
            <div className="tb-main tb-scroll">{board}</div>
            {detD !== null && (
              <>
                <Splitter
                  title="拖拽调宽详情列（双击重置默认）"
                  onDragStart={() => { stackDragBase.current = stackWRef.current }}
                  onResize={(totalDx) => applyStackWidth(stackDragBase.current - totalDx)}
                  onReset={() => applyStackWidth(RIGHT_WIDTH.def)}
                />
                <div className="tb-right" style={{ width: stackW }}>
                  <TaskDetail
                    detail={detD}
                    categories={categories}
                    presets={presets}
                    tasks={projTasks}
                    defaultPresetName={defaultPresetName}
                    sessions={ctx.sessions}
                    // DSH-40：项目 automation 配置投影（一键批准容量提示）；不可用（缺字段/拉取失败）传 null 静默跳过
                    automation={auto.ok ? { enabled: auto.en, maxConcurrent: auto.mc } : null}
                    onClose={() => setDetId(null)}
                    onChanged={bump}
                    onActionError={reportError}
                    onEdit={() => setEditOpen(true)}
                    onOpenTask={openTask}
                    onAddSubtask={() => openCreate({ id: detD.task.id, identifier: detD.task.identifier, title: detD.task.title, status: detD.task.status })}
                    onReplay={(id) => setSessId(id)}
                    onBoardClose={() => setOpen(false)}
                  />
                </div>
              </>
            )}
          </div>
          {modalEl}
        </div>
      </div>
    </BodyPortal>
  )
}
