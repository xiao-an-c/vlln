// @vlln/dsh-plugin-taskboard 存储层。
// - 内存 store（TaskStore 形态）+ fs 服务落盘 .dsh/taskboard-dynamic.json（写链串行，与动态插件版同一文件，数据无缝延续）
// - 工作区自动同步：DSH workspaceRegistry 的每个工作区自动成为看板项目（无需手动创建）
// - 按 id/identifier 查找（findProject/findTask，仓储层原语，domain/agent 复用）
// - 自动化配置读取（automationConfigOf，DSH-28）：项目级 maxConcurrent 的统一出口，旧形态即读即归一
import type { AutomationConfig, FsFace, HostFace, Project, Task, TaskStore } from './types'
import { normalizeAutomationConfig, normalizeAcceptanceBy, DEFAULT_AUTO_MAX_PER_WORKSPACE } from './types'
import { fail, messageOf } from './validate'

/** 落盘文件路径（相对 sandbox 工作区根，fs 服务解析） */
const STORE_PATH = '.dsh/taskboard-dynamic.json'

/** 按 id 查项目（仓储层原语：domain/agent/rpc 复用；找不到抛 PROJECT_NOT_FOUND） */
export function findProject(store: TaskStore, projectId: string): Project {
  const project = store.projects.find((p) => p.id === projectId)
  if (project === undefined) fail('PROJECT_NOT_FOUND', `project not found: ${String(projectId)}`)
  return project
}

/** 按 id 或 identifier 查任务（找不到抛 TASK_NOT_FOUND） */
export function findTask(store: TaskStore, idOrIdentifier: string): Task {
  const task = store.tasks.find((t) => t.id === idOrIdentifier || t.identifier === idOrIdentifier)
  if (task === undefined) fail('TASK_NOT_FOUND', `task not found: ${String(idOrIdentifier)}`)
  return task
}

/**
 * 读取项目的自动派工配置（DSH-28 统一出口，调度器/RPC 共用）。
 * 归一化经 normalizeAutomationConfig：配置缺失回落默认（关、并发 1），内存里残留的
 * 旧 boolean 形态（未走 loadOnce 的测试 fixture 等）同样即读即归一，调用方无需分支。
 */
export function automationConfigOf(store: TaskStore, projectId: string): AutomationConfig {
  return normalizeAutomationConfig(store.automation[projectId])
}

/** 全默认自动化配置（关、并发 = DEFAULT_AUTO_MAX_PER_WORKSPACE） */
export function defaultAutomationConfig(): AutomationConfig {
  return { enabled: false, maxConcurrent: DEFAULT_AUTO_MAX_PER_WORKSPACE }
}

/** 存储层对外能力：内存 store、首次加载完成信号、串行落盘、工作区同步与路径解析 */
export interface TaskStorage {
  store: TaskStore
  loaded: Promise<void>
  persist(): void
  syncWorkspaces(): void
  projectPath(projectId: string): string
}

/** 创建存储层：有 fs 服务则先异步加载落盘数据（loaded），无则空库起步、persist 变空操作 */
export function createStore(g: HostFace, log: (m: string) => void, logErr: (m: string) => void): TaskStorage {
  const fallbackCwd = g.sandboxPolicy?.workspaceRoot ?? ''
  const store: TaskStore = { projects: [], tasks: [], comments: [], seq: {}, automation: {} }
  const fsService: FsFace | undefined = g.get('fs') as FsFace | undefined

  // ---- 持久化：读一次（loaded）+ 写链串行（persist 排队，避免并发交错写坏文件） ----
  let writeChain: Promise<void> = Promise.resolve()
  const loaded: Promise<void> = fsService === undefined ? Promise.resolve() : loadOnce()

  /** 加载一次落盘数据（字段逐个校验，坏文件退化为空库），随后做首轮工作区同步并回写 */
  async function loadOnce(): Promise<void> {
    try {
      const target = await fsService!.resolve(STORE_PATH)
      const data = JSON.parse(await fsService!.readText(target)) as Partial<TaskStore>
      if (data !== null && typeof data === 'object') {
        if (Array.isArray(data.projects)) store.projects = data.projects
        if (Array.isArray(data.tasks)) store.tasks = data.tasks
        // DSH-47：acceptanceBy 逐任务归一化——仅认 'human'/'planner'，非合法值的脏值
        // 丢弃（删字段 = 视同未设置，三级解析回落默认），存量数据零迁移；
        // 合法值原样保留，随后的 persist 按干净形态写出（老数据无缝升级）
        if (Array.isArray(store.tasks)) {
          for (const t of store.tasks) {
            if (normalizeAcceptanceBy(t.acceptanceBy) === undefined) delete t.acceptanceBy
          }
        }
        if (Array.isArray(data.comments)) store.comments = data.comments
        if (data.seq !== null && typeof data.seq === 'object') store.seq = data.seq
        // DSH-28：automation 逐项归一化——旧 boolean 形态（{ "ws-x": true }）与新对象形态
        // （{ "ws-x": { enabled, maxConcurrent } }）统一收敛为 AutomationConfig；
        // maxConcurrent 缺失/非法在此处即被拉回合法值，persist 按新形态写出（老数据无缝升级）
        if (data.automation !== null && typeof data.automation === 'object') {
          const normalized: Record<string, AutomationConfig> = {}
          for (const [key, value] of Object.entries(data.automation as Record<string, unknown>)) {
            normalized[key] = normalizeAutomationConfig(value)
          }
          store.automation = normalized
        }
      }
      syncWorkspaces()
      persist()
    } catch (error) {
      log(`taskboard: starting with an empty store (${messageOf(error)})`)
      syncWorkspaces()
    }
  }

  /** 排队一次全量快照写入（writeChain 串行，且排在 loaded 之后，避免首写覆盖加载中的数据） */
  function persist(): void {
    if (fsService === undefined) return
    writeChain = writeChain.then(async () => {
      await loaded
      try {
        const snapshot = JSON.stringify({
          projects: store.projects, tasks: store.tasks, comments: store.comments,
          seq: store.seq, automation: store.automation,
        })
        const target = await fsService!.resolve(STORE_PATH)
        await fsService!.writeText(target, snapshot)
      } catch (error) {
        logErr(`taskboard: persist failed ${messageOf(error)}`)
      }
    })
  }

  // ---- workspace sync: DSH workspaces become projects automatically ----

  /** 从工作区路径派生唯一项目 key（大写字母数字，冲突加 -2/-3… 后缀） */
  function deriveKey(path: string, used: Set<string>): string {
    const base = path.split('/').filter(Boolean).pop() ?? 'WS'
    let key = base.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15)
    if (key.length < 2) key = `WS${Math.random().toString(36).slice(2, 6).toUpperCase()}`
    let candidate = key
    let n = 2
    while (used.has(candidate)) {
      candidate = `${key.slice(0, 12)}-${n}`
      n++
    }
    used.add(candidate)
    return candidate
  }

  /** 幂等同步：已有项目（ws-<id>）只更新名称/路径，新工作区建项目并初始化编号 seq */
  function syncWorkspaces(): void {
    const workspaces = g.workspaceRegistry?.list() ?? []
    const used = new Set(store.projects.map((p) => p.key))
    for (const ws of workspaces) {
      const projectId = `ws-${String(ws.id)}`
      const existing = store.projects.find((p) => p.id === projectId)
      if (existing !== undefined) {
        existing.name = ws.title ?? existing.name
        existing.path = ws.path
        if (!Array.isArray(existing.categories)) existing.categories = []
        continue
      }
      const key = deriveKey(ws.path, used)
      store.projects.push({
        id: projectId, key, name: ws.title ?? key, path: ws.path,
        workspaceId: String(ws.id), categories: [], createdAt: new Date().toISOString(),
      })
      if (store.seq[key] === undefined) store.seq[key] = 0
    }
  }

  /** 项目对应的工作区路径（缺失时回落 sandbox 根目录，作为 Worker 的 cwd 兜底） */
  function projectPath(projectId: string): string {
    const path = findProject(store, projectId).path
    return typeof path === 'string' && path !== '' ? path : fallbackCwd
  }

  return { store, loaded, persist, syncWorkspaces, projectPath }
}
