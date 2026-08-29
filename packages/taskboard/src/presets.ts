// @vlln/dsh-plugin-taskboard Agent 模式（agent preset）注册表。
// - 缓存 agentPresets.list()（5s 节流），供 RPC 列出可选模式与同步校验 presetId
// - resolveWorkerPreset：自动派工 Worker 挂载前用 agentPresets.resolve() 确认预设真实可用，
//   想要的模式不可用时兜底回 WORKER_PRESET（standard）
// - agentPresets 服务缺失时降级：known() 放行任意 id，resolve 直接返回原 id
import { WORKER_PRESET } from './types'
import { messageOf } from './validate'
import type { HostFace } from './types'

/** 可选执行模式的展示行（已过滤 broken 与空 id 行） */
export interface PresetRow { id: string; name: string; description: string }

export interface PresetRegistry {
  /** 兜底/项目默认模式 id（standard） */
  defaultId: string
  /** 节流拉取一次 list()（autoTick 与 taskboard.presets RPC 各自触发） */
  refresh(): void
  /** 当前缓存的可用模式（不含 broken 行） */
  list(): PresetRow[]
  /** 同步校验：缓存为空（服务缺失/未取到）时放行，否则要求命中 */
  known(id: string): boolean
  /** 解析 Worker 实际挂载的预设 id（resolve 验证 → 兜底 WORKER_PRESET → 原样返回） */
  resolveWorkerPreset(wanted: string): Promise<string>
}

/** list() 节流间隔（autoTick 每 10s、RPC 每次开板都会触发 refresh，避免打爆服务） */
const REFRESH_THROTTLE_MS = 5000

/** agentPresets.list() 行的最小读取面 */
interface RawPresetRow { id?: unknown; name?: unknown; description?: unknown; broken?: unknown }

/** 把 agentPresets.list() 原始返回裁剪为 PresetRow（非对象/空 id/broken 行丢弃，name 缺省用 id） */
function normalizeRows(list: unknown): PresetRow[] {
  if (!Array.isArray(list)) return []
  return (list as RawPresetRow[])
    .filter((r) => r !== null && typeof r === 'object' && typeof r.id === 'string' && r.id !== '' && r.broken !== true)
    .map((r) => ({
      id: r.id as string,
      name: typeof r.name === 'string' && r.name !== '' ? r.name : String(r.id),
      description: typeof r.description === 'string' ? r.description : '',
    }))
}

/** 创建预设注册表：构造时先刷新一次缓存，之后由 autoTick / RPC 按节流触发 */
export function createPresetRegistry(g: HostFace, logErr: (m: string) => void): PresetRegistry {
  let rows: PresetRow[] = []
  let fetchedAt = 0
  let inflight = false

  function refresh(): void {
    const svc = g.agentPresets
    if (svc?.list === undefined) return
    const now = Date.now()
    if (inflight || now - fetchedAt < REFRESH_THROTTLE_MS) return
    fetchedAt = now
    inflight = true
    Promise.resolve()
      .then(async () => { rows = normalizeRows(await svc.list!()) })
      .catch((e: unknown) => { logErr(`taskboard: preset list failed ${messageOf(e)}`) })
      .then(() => { inflight = false })
  }

  function known(id: string): boolean {
    return rows.length === 0 || rows.some((row) => row.id === id)
  }

  async function tryResolve(id: string): Promise<string | null> {
    const svc = g.agentPresets
    if (svc?.resolve === undefined) return null
    try {
      const r = await svc.resolve(id)
      return r !== undefined && r !== null && typeof r.id === 'string' && r.id !== '' ? r.id : null
    } catch {
      return null
    }
  }

  async function resolveWorkerPreset(wanted: string): Promise<string> {
    const hit = await tryResolve(wanted)
    if (hit !== null) return hit
    if (wanted !== WORKER_PRESET) {
      const fallback = await tryResolve(WORKER_PRESET)
      if (fallback !== null) {
        logErr(`taskboard: preset "${wanted}" unavailable; falling back to "${WORKER_PRESET}"`)
        return fallback
      }
    }
    return wanted
  }

  refresh()
  return { defaultId: WORKER_PRESET, refresh, list: () => rows, known, resolveWorkerPreset }
}
