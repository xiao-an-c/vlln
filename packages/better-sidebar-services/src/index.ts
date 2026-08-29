// @vlln/dsh-plugin-better-sidebar-services Node half（host 侧）。
// 契约：TS 模块导出 name / inject / apply（官方 bundle 插件，见 packages/hello 的 README）。
//
// 职责：
// - 服务发现：根目录 → 项目 → 启动目标 的两级浅扫描（不扫依赖树，见 detectors/）
// - 进程管理：node:child_process 独立进程组 spawn + 日志环形缓冲（process.ts）
// - RPC：webServer 前缀路由 /services/api/rpc（回环 + 同源 Origin 双栅栏，rpc.ts）
// - 配置：~/.dsh/better-sidebar-services/config.json（config.ts）
// 零配置主流程：会话工作区（客户端 scope.cwd / 宿主 sandboxPolicy）自动作为扫描根，
// config.roots 只是可选的「额外根目录」。面板 UI 在 client half（better-sidebar tab）。
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import { ConfigStore, type PluginConfig } from './config'
import { DETECTORS } from './detectors'
import { scanAll } from './detectors/scan'
import type { RunTarget, ServiceRoot } from './detectors/types'
import { ProcessManager } from './process'
import { createRpcHandler, type ServiceIndex } from './rpc'

export const name = '@vlln/dsh-plugin-better-sidebar-services'
export const inject: string[] = ['webServer']

/** 只依赖运行时真正用到的 webServer 面，避免再装类型包（vscode-open 同款收敛）。 */
interface WebServerFace {
  register(route: {
    kind: 'exact' | 'prefix'
    path: string
    handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
  }): () => void
}

interface LoggerFace {
  info(msg: string): void
  warn(msg: string): void
  error(msg: string): void
}

interface HostFace {
  webServer: WebServerFace
  logger: LoggerFace
  get(key: string): unknown
}

/** 树缓存 + targetId 索引 + 配置；生效根集合变化才重扫（轮询零成本），扫描请求合并。 */
class ServiceIndexImpl implements ServiceIndex {
  private cfg: PluginConfig
  private roots: ServiceRoot[] = []
  private map = new Map<string, RunTarget>()
  private autoRoot: string | null = null
  private lastKey: string | null = null
  private pending: Promise<void> | null = null

  constructor(
    private readonly store: ConfigStore,
    private readonly log: LoggerFace,
  ) {
    this.cfg = store.load()
  }

  tree(): ServiceRoot[] {
    return this.roots
  }

  targets(): Map<string, RunTarget> {
    return this.map
  }

  lastAutoRoot(): string | null {
    return this.autoRoot
  }

  config(): PluginConfig {
    return this.cfg
  }

  /** 生效根 = 自动根（会话工作区）∪ 配置的额外根目录，保序去重。 */
  private effective(autoRoots: string[]): string[] {
    const seen = new Set<string>()
    const out: string[] = []
    for (const r of [...autoRoots, ...this.cfg.roots]) {
      if (!r || seen.has(r)) continue
      seen.add(r)
      out.push(r)
    }
    return out
  }

  async ensure(autoRoots: string[]): Promise<void> {
    const effective = this.effective(autoRoots)
    const key = effective.join('\n')
    if (key === this.lastKey) {
      if (this.pending) await this.pending
      return
    }
    this.lastKey = key
    this.autoRoot = autoRoots[0] ?? null
    await this.doScan(effective)
  }

  async rescan(autoRoots: string[]): Promise<void> {
    const effective = this.effective(autoRoots)
    this.lastKey = effective.join('\n')
    this.autoRoot = autoRoots[0] ?? null
    await this.doScan(effective)
  }

  private doScan(roots: string[]): Promise<void> {
    this.pending = scanAll(roots, this.cfg.customTargets, DETECTORS)
      .then(({ roots: next, targets }) => {
        this.roots = next
        this.map = targets
      })
      .catch((e: unknown) => {
        this.log.error(`[services] 扫描失败: ${e instanceof Error ? e.message : String(e)}`)
      })
      .finally(() => {
        this.pending = null
      })
    return this.pending
  }

  async saveConfig(cfg: PluginConfig): Promise<void> {
    this.cfg = this.store.save(cfg)
  }
}

export function apply(ctx: Context): void {
  const host = ctx as unknown as HostFace
  const index = new ServiceIndexImpl(new ConfigStore(), host.logger)
  const manager = new ProcessManager()

  host.logger.info('[services] Node half activated；会话工作区将作为自动扫描根')
  void index.rescan([])

  const disposeRoute = host.webServer.register({
    kind: 'prefix',
    path: '/services/api',
    handler: createRpcHandler({
      manager,
      index,
      currentWorkspace() {
        const sp = host.get('sandboxPolicy') as { workspaceRoot?: string } | undefined
        const root = sp && typeof sp.workspaceRoot === 'string' ? sp.workspaceRoot : ''
        return root || null
      },
    }),
  })
  ctx.effect(() => disposeRoute)
  ctx.effect(() => () => {
    void manager.disposeAll()
  })
}
