// @vlln/dsh-plugin-vscode-open Node half（host 侧）。
// 契约：TS 模块导出 name / inject / apply（官方 bundle 插件，见 packages/hello 的 README）。
// 本 half 通过 webServer 注册一个 POST /vscode/open 路由：接收 { path }，
// 用本机 VSCode（code → open -a → code-insiders 兜底）打开该目录。
import type { Context } from '@deepseek-ai/cordis'

/** 插件唯一标识：host 用它去重、记录插件来源。 */
export const name = '@vlln/dsh-plugin-vscode-open'
/** 依赖 webServer 注册路由、subprocess 拉起本机 VSCode。 */
export const inject = ['webServer', 'subprocess']

/** 只依赖运行时真正用到的 subprocess 面，避免在 monorepo 里再装类型包。 */
interface SubprocessFace {
  resolveExecutable(
    command: string,
    env?: Readonly<Record<string, string>>,
    signal?: AbortSignal,
  ): Promise<string>
  spawn(spec: {
    argv: readonly string[]
    cwd: string
    stdio: { stdin: string; stdout: { maxBytes: number }; stderr: { maxBytes: number } }
    graceMs: number
  }): {
    done: Promise<{ exitCode: number | null; signal: string | null }>
    terminate(): void
  }
}

/** webServer 的最小面：注册精确/前缀路由，返回解绑函数。 */
interface WebServerFace {
  register(route: {
    kind: 'exact' | 'prefix'
    path: string
    handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void | Promise<void>
  }): () => void
}

/** 本插件实际依赖的宿主服务面（Context 断言目标）。 */
interface HostCtx {
  subprocess: SubprocessFace
  webServer: WebServerFace
}

/** 打开结果：ok=false 时 message 携带可直接展示的失败原因。 */
type OpenResult = { ok: boolean; message: string }

/**
 * 依序尝试各 VSCode 启动器打开目录，任一成功即返回。
 * 启动器顺序故意是 code → open -a → code-insiders → open -a Insiders：
 * 先走 CLI 再走 AppleScript 式兜底，稳定版优先于 Insiders。
 * 单次尝试 15s 超时（ graceMs 5s 只约束 spawn 收尾）；exitCode≠0 或
 * resolveExecutable 抛错都静默换下一个，全部失败才返回汇总错误。
 */
async function openInVscode(host: HostCtx, path: string): Promise<OpenResult> {
  const attempts: Array<[string, (exe: string, p: string) => string[]]> = [
    ['code', (exe, p) => [exe, '--reuse-window', p]],
    ['open', (exe, p) => [exe, '-a', 'Visual Studio Code', p]],
    ['code-insiders', (exe, p) => [exe, '--reuse-window', p]],
    ['open', (exe, p) => [exe, '-a', 'Visual Studio Code - Insiders', p]],
  ]
  for (const [exe, buildArgv] of attempts) {
    try {
      const resolved = await host.subprocess.resolveExecutable(exe)
      const proc = host.subprocess.spawn({
        argv: buildArgv(resolved, path),
        cwd: path,
        stdio: { stdin: 'ignore', stdout: { maxBytes: 8192 }, stderr: { maxBytes: 8192 } },
        graceMs: 5000,
      })
      const outcome = await Promise.race([
        proc.done,
        new Promise<'timeout'>((resolve) => {
          setTimeout(() => {
            proc.terminate()
            resolve('timeout')
          }, 15000)
        }),
      ])
      if (outcome === 'timeout') return { ok: false, message: `启动 ${exe} 超时` }
      if (outcome.exitCode !== 0) continue
      return { ok: true, message: `已在 VSCode 中打开 ${path}` }
    } catch {
      // 该启动器不可用，尝试下一个
    }
  }
  return { ok: false, message: '未找到可用的 VSCode 启动器（code / open / code-insiders）' }
}

/**
 * 插件激活入口：注册 POST /vscode/open 路由。
 * 请求体 { path: 目录路径 }；非 POST 405、path 缺失/非法 JSON 400、
 * 打开失败 500，成功 200 并回传 OpenResult JSON。
 */
export function apply(ctx: Context): void {
  const host = ctx as unknown as HostCtx
  host.webServer.register({
    kind: 'exact',
    path: '/vscode/open',
    handler: async (req, res) => {
      if (req.method !== 'POST') {
        res.statusCode = 405
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ ok: false, message: 'method not allowed' }))
        return
      }
      const chunks: Buffer[] = []
      for await (const chunk of req) chunks.push(chunk as Buffer)
      let path = ''
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (parsed && typeof parsed.path === 'string') path = parsed.path.trim()
      } catch {
        // 非法 JSON → 走下面的空 path 分支
      }
      res.setHeader('content-type', 'application/json')
      if (!path) {
        res.statusCode = 400
        res.end(JSON.stringify({ ok: false, message: '缺少目录路径' }))
        return
      }
      const result = await openInVscode(host, path)
      res.statusCode = result.ok ? 200 : 500
      res.end(JSON.stringify(result))
    },
  })
}
