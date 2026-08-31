// @vlln/dsh-plugin-taskboard 浏览器 half（DSH-19）：输入草稿的本地持久化（localStorage）。
// 「新建任务」与「评论」的未提交内容按作用域键落 localStorage：关闭弹窗/抽屉（含取消、Esc）、
// 重开看板乃至刷新页面后草稿仍在；评论发送成功、任务创建成功才清除。
//   - 评论草稿键：`cmt:<taskId>` —— 每个任务一份，互不串扰
//   - 新建任务草稿键前缀：`new:<projectId>/`，标题/描述各拼 `/title` `/desc`；从父任务
//     抽屉「＋ 新建子任务」进入时为 `new:<projectId>|sub:<parentTaskId>/` —— 子任务草稿
//     不与普通新建互串
// 存储形态：单根键一张 `键 → { text, at }` 映射；读写时清理过期条目（TTL）并限量。
// localStorage 不可用（隐私模式 / 配额满 / 非浏览器环境）时全部静默降级为「无草稿」——
// 草稿只是体验增强，绝不影响输入与提交本身。
/** localStorage 根键：所有草稿条目收敛在一个 JSON 对象下，便于整体清理与限额 */
const ROOT_KEY = 'dsh-taskboard-drafts-v1'

/** 草稿保留时长：超过即读写时顺手清理（草稿是短期暂存，不是档案） */
const TTL_MS = 14 * 24 * 60 * 60 * 1000

/** 条目上限：超出时按写入时间只保留最新的（防长期膨胀撑爆配额） */
const MAX_ENTRIES = 100

/** 单条草稿：text = 内容，at = 最近写入时间戳（TTL 与限量排序用） */
interface DraftEntry { text: string; at: number }

type DraftMap = Record<string, DraftEntry>

/** localStorage 可用性探测：访问本身都可能抛错（安全策略），统一 try/catch */
function storageAvailable(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage !== null
  } catch {
    return false
  }
}

/** 读全量草稿：解析失败 / 形状不对 / 已过期 / 空文本的条目一律丢弃（过期即隐式清除） */
function readAll(): DraftMap {
  if (!storageAvailable()) return {}
  try {
    const raw = localStorage.getItem(ROOT_KEY)
    if (raw === null) return {}
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object') return {}
    const map: DraftMap = {}
    const now = Date.now()
    for (const [key, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (key === '') continue
      if (entry === null || typeof entry !== 'object') continue
      const record = entry as Record<string, unknown>
      if (typeof record.text !== 'string' || record.text === '') continue
      if (typeof record.at !== 'number' || !Number.isFinite(record.at)) continue
      if (now - record.at > TTL_MS) continue
      map[key] = { text: record.text, at: record.at }
    }
    return map
  } catch {
    return {}
  }
}

/** 写全量草稿：限量保留最新 MAX_ENTRIES 条；写入失败（配额满等）静默放弃本次保存 */
function writeAll(map: DraftMap): void {
  if (!storageAvailable()) return
  const trimmed: DraftMap = {}
  const entries = Object.entries(map).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_ENTRIES)
  for (const [key, entry] of entries) trimmed[key] = entry
  try {
    localStorage.setItem(ROOT_KEY, JSON.stringify(trimmed))
  } catch { /* 配额满 / 隐私模式：草稿丢弃，输入功能不受影响 */ }
}

/** 读一条草稿；不存在返回空串 */
export function loadDraft(key: string): string {
  if (key === '') return ''
  return readAll()[key]?.text ?? ''
}

/** 存一条草稿（每次输入即存）；text 为空串 = 用户已清空，移除该条 */
export function saveDraft(key: string, text: string): void {
  if (key === '') return
  const map = readAll()
  if (text === '') delete map[key]
  else map[key] = { text, at: Date.now() }
  writeAll(map)
}

/** 清除一条草稿（提交成功后调用）；不存在时不产生写入 */
export function clearDraft(key: string): void {
  if (key === '') return
  const map = readAll()
  if (map[key] === undefined) return
  delete map[key]
  writeAll(map)
}

/** 评论草稿键：每个任务独立一份，互不串扰 */
export function commentDraftKey(taskId: string): string {
  return `cmt:${taskId}`
}

/**
 * 新建任务草稿键前缀（标题/描述分别拼 `/title` `/desc`）：普通新建按项目区分；
 * 从父任务「＋ 新建子任务」进入时再按父任务区分，子任务草稿与普通新建互不覆盖
 */
export function newTaskDraftPrefix(projectId: string, parentTaskId?: string | null): string {
  return parentTaskId ? `new:${projectId}|sub:${parentTaskId}/` : `new:${projectId}/`
}
