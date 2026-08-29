// @vlln/dsh-plugin-better-sidebar-services Node 服务探测器。
// 浅层规则（需求 2：先支持 Node）：只读目录顶层 package.json + lockfile；
// 不进入 node_modules，不做依赖树分析。
import { existsSync } from 'node:fs'
import { readFile, access } from 'node:fs/promises'
import { join } from 'node:path'
import { makeTarget, type RunTarget, type ServiceDetector } from './types'

/** 名字像「起服务」的 script：dev / start / serve / preview / debug 及其 : - _ 变体 */
const STARTABLE_NAME = /(^|[:_-])(dev|serve|server|start|preview|debug)([:_-]|$)/
/** 明确不是服务的常用 script（精确名匹配） */
const NON_SERVICE_NAME =
  /^(test|tests|lint|build|compile|typecheck|type-check|check|format|docs|doc|clean|prepare|publish|pack|coverage|audit|login|logout|release|bump|version|pretest|posttest|prebuild|postbuild|prepublish|postinstall)$/
/** 每项目最多产出的目标数（防多 script 项目刷屏）。 */
const MAX_TARGETS_PER_PROJECT = 6

/** 异步 exists（避免在 detect 主流程里混用大量同步 IO）。 */
async function fileExists(p: string): Promise<boolean> {
  try {
    await access(p)
    return true
  } catch {
    return false
  }
}

interface PmChoice {
  command: string
  label: string
}

/** 按 lockfile 推断包管理器（无锁文件时回落 npm）。 */
async function pickPackageManager(dir: string): Promise<PmChoice> {
  if (existsSync(join(dir, 'pnpm-lock.yaml'))) return { command: 'pnpm', label: 'pnpm' }
  if (existsSync(join(dir, 'yarn.lock'))) return { command: 'yarn', label: 'yarn' }
  return { command: 'npm', label: 'npm' }
}

/** script 排序分：dev/start 优先于其他 startable。 */
function scoreScript(name: string): number {
  if (name === 'dev' || name === 'start') return 2
  return 1
}

/** Node 探测器：package.json 的 startable scripts（dev/start/serve/…）→ `<pm> run <name>`；无则回落 node <main>。 */
export const nodeDetector: ServiceDetector = {
  kind: 'node',

  hasMarker(dir: string): boolean {
    return existsSync(join(dir, 'package.json'))
  },

  async detect(dir: string): Promise<RunTarget[]> {
    const raw = await readFile(join(dir, 'package.json'), 'utf8').catch(() => null)
    if (!raw) return []
    let pkg: Record<string, unknown>
    try {
      pkg = JSON.parse(raw) as Record<string, unknown>
    } catch {
      return []
    }
    const pm = await pickPackageManager(dir)
    const scripts = pkg.scripts && typeof pkg.scripts === 'object'
      ? (pkg.scripts as Record<string, unknown>)
      : {}
    const names = Object.keys(scripts).filter((n) => typeof scripts[n] === 'string')
    const startable = names
      .filter((n) => STARTABLE_NAME.test(n) && !NON_SERVICE_NAME.test(n))
      .sort((a, b) => scoreScript(b) - scoreScript(a) || a.localeCompare(b))
      .slice(0, MAX_TARGETS_PER_PROJECT)

    const targets: RunTarget[] = startable.map((name) =>
      makeTarget(dir, 'node', name, pm.command, ['run', name], `${pm.label} run ${name}`),
    )

    // 兜底：无 startable script 但声明了 main（或存在 index.js）→ node <main>
    if (!targets.length) {
      const declared = typeof pkg.main === 'string' && pkg.main ? pkg.main : ''
      const main = declared && existsSync(join(dir, declared))
        ? declared
        : ((await fileExists(join(dir, 'index.js'))) ? 'index.js' : '')
      if (main) {
        targets.push(makeTarget(dir, 'node', 'main', 'node', [main], `node ${main}`))
      }
    }
    return targets
  },
}
