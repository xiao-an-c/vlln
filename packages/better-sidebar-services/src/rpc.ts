// @vlln/dsh-plugin-better-sidebar-services RPC 路由（webServer 前缀路由 /services/api/rpc）。
// 客户端同源 fetch POST。安全栅栏沿用 xq-rpc 同款：Host 必须回环 + 浏览器 POST 必带同源
// Origin（防 DNS rebinding / CSRF / 跨进程裸调），请求体 1MB 上限。
//
// 根目录解析（零配置主流程）：客户端每次请求带 `cwd`（tab props 的会话工作区），
// 缺省回落宿主 sandboxPolicy.workspaceRoot；会话工作区自动扫描，config.roots 为可选的
// 额外根目录。生效根集合变化（切换会话/工作区）时自动重扫，轮询零成本。
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ProcSnapshot, ProcessManager } from './process'
import { sanitize, type PluginConfig } from './config'
import type { RunTarget, ServiceRoot } from './detectors/types'

/** index（ServiceIndex）的最小类型面：树缓存 + 目标索引 + 配置。 */
export interface ServiceIndex {
  tree(): ServiceRoot[]
  targets(): Map<string, RunTarget>
  /** 会话工作区未变时幂等：集合变化才重扫（轮询零成本） */
  ensure(autoRoots: string[]): Promise<void>
  /** 强制重扫 */
  rescan(autoRoots: string[]): Promise<void>
  /** 最近一次请求的自动根（= 会话工作区），无则 null */
  lastAutoRoot(): string | null
  config(): PluginConfig
  saveConfig(cfg: PluginConfig): Promise<void>
}

/** RPC 处理器的依赖面：进程管理器 + 服务索引 + 宿主工作区回落。 */
export interface RpcDeps {
  manager: ProcessManager
  index: ServiceIndex
  /** 当前宿主会话工作区根（客户端 cwd 缺省时的回落），无则 null */
  currentWorkspace(): string | null
}

const MAX_BODY = 1024 * 1024

type JsonArgs = Record<string, unknown>

/** 构造 /services/api/rpc 处理器：先过安全栅栏（回环 Host + 同源 Origin + POST + 1MB），再分发 action。 */
export function createRpcHandler(
  deps: RpcDeps,
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  return async (req, res) => {
    const hostHeader = String(req.headers.host || '')
    const origin = req.headers.origin ? String(req.headers.origin) : ''
    const hostAuth = hostHeader.replace(/:\d+$/, '')
    const loopback =
      hostAuth === '127.0.0.1' || hostAuth === 'localhost' || hostAuth === '[::1]' || hostAuth === '::1'
    if (!loopback) return fail(res, 403, 'forbidden')
    if (!origin || (origin !== `http://${hostHeader}` && origin !== `https://${hostHeader}`)) {
      return fail(res, 403, 'forbidden')
    }
    if (req.method !== 'POST') return fail(res, 405, 'method not allowed')

    let body: Record<string, unknown> = {}
    try {
      const chunks: Buffer[] = []
      let received = 0
      for await (const c of req) {
        received += (c as Buffer).length
        if (received > MAX_BODY) return fail(res, 413, 'payload too large')
        chunks.push(c as Buffer)
      }
      body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>
    } catch {
      body = {}
    }

    const action = typeof body.action === 'string' ? body.action : ''
    const args = (body.args && typeof body.args === 'object' ? body.args : {}) as JsonArgs
    try {
      const data = await dispatch(deps, action, args)
      writeJson(res, 200, { ok: true, data })
    } catch (e) {
      writeJson(res, 200, { ok: false, error: e instanceof Error ? e.message : String(e) })
    }
  }
}

/** 本次请求的自动根：客户端会话工作区 cwd 优先，缺省回落宿主 sandboxPolicy。 */
function autoRoots(deps: RpcDeps, args: JsonArgs): string[] {
  const argCwd = typeof args.cwd === 'string' ? args.cwd.trim() : ''
  const cwd = argCwd || deps.currentWorkspace()
  return cwd ? [cwd] : []
}

/** action 分发：tree/scan/start/stop/logs/config 等；错误以 Error 抛出由外层包装为 {ok:false}。 */
async function dispatch(deps: RpcDeps, action: string, args: JsonArgs): Promise<unknown> {
  switch (action) {
    case 'tree': {
      await deps.index.ensure(autoRoots(deps, args))
      return treePayload(deps)
    }

    case 'scan': {
      await deps.index.rescan(autoRoots(deps, args))
      return treePayload(deps)
    }

    case 'start': {
      const targetId = String(args.targetId || '')
      await deps.index.ensure(autoRoots(deps, args))
      let spec = deps.index.targets().get(targetId)
      if (!spec) {
        // 目标索引过期（新项目未扫过）→ 强制重扫一次再找
        await deps.index.rescan(autoRoots(deps, args))
        spec = deps.index.targets().get(targetId)
      }
      if (!spec) throw new Error(`未知服务目标: ${targetId || '(空)'}（请先扫描或检查设置）`)
      const snapshot = deps.manager.start({
        targetId: spec.targetId,
        command: spec.command,
        args: spec.args.slice(),
        cwd: spec.cwd,
        env: spec.env ? { ...spec.env } : undefined,
      })
      return { snapshot }
    }

    case 'stop': {
      const targetId = String(args.targetId || '')
      if (!targetId) throw new Error('缺少 targetId')
      return { snapshot: await deps.manager.stop(targetId) }
    }

    case 'logs': {
      const targetId = String(args.targetId || '')
      const raw = Number(args.since)
      const since = Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0
      return deps.manager.logsSince(targetId, since)
    }

    case 'logs.clear': {
      const targetId = String(args.targetId || '')
      if (!targetId) throw new Error('缺少 targetId')
      deps.manager.clearLogs(targetId)
      return { cleared: true }
    }

    case 'config.get':
      return { config: deps.index.config() }

    case 'config.put': {
      const clean = sanitize(args.config)
      // 允许全空：会话工作区是自动根，额外根目录与自定义命令都是可选项
      await deps.index.saveConfig(clean)
      await deps.index.rescan(autoRoots(deps, args))
      return { config: clean }
    }

    case 'workspace':
      return { root: deps.currentWorkspace() }

    default:
      throw new Error(`未知 action: ${action}`)
  }
}

/** tree/scan 共用载荷：树 + 全量状态 + 当前自动根。 */
function treePayload(deps: RpcDeps): {
  roots: ServiceRoot[]
  statuses: Record<string, ProcSnapshot>
  workspaceRoot: string | null
  generatedAt: number
} {
  return {
    roots: deps.index.tree(),
    statuses: deps.manager.statuses(),
    workspaceRoot: deps.index.lastAutoRoot(),
    generatedAt: Date.now(),
  }
}

function writeJson(res: ServerResponse, code: number, payload: unknown): void {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(JSON.stringify(payload))
}

function fail(res: ServerResponse, code: number, message: string): void {
  res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' })
  res.end(message)
}
