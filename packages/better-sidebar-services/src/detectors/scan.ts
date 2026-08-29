// @vlln/dsh-plugin-better-sidebar-services 服务扫描器。
// 根目录 → 项目 → 启动目标 的浅扫描（需求 1：单项目 / 多项目文件夹通吃）。
//
// 深度：从根向下最多 MAX_DEPTH 层（标记制：有项目标志文件才算项目，非全量遍历观感）；
// 命中即停 —— 已识别为可启动项目的目录不再向内递归（node 工作区嵌套交给它自己的 scripts）；
// 例外：多模块容器（Maven <module> / Gradle include）继续下钻找可启动的子模块，
// 且 Maven 容器父 pom 不再生成 spring-boot:run（在父上必然找不到主类）。
// 依赖/产物目录（node_modules / target / build / .git …）任何层级都不进入（需求 3）。
import { existsSync } from 'node:fs'
import { readFile, readdir, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { CustomTarget } from '../config'
import { readManifestGroups, readManifestName } from './manifest'
import type { RunTarget, ServiceDetector, ServiceProject, ServiceRoot } from './types'

/** 任何层级都不进入的目录：依赖包、构建产物、IDE/VCS */
const SKIP_NAMES = new Set([
  'node_modules', 'target', 'build', 'dist', 'out', 'bin', 'vendor',
  'logs', 'log', 'tmp', 'coverage', '__pycache__',
  '.git', '.svn', '.hg', '.idea', '.vscode', '.gradle', '.next', '.nuxt', '.output', '.pnpm-store',
])
const MAX_DEPTH = 3                 // 根算第 0 层，最多下钻 3 层（如 wx → 项目 → 工程 → 子模块）
const MAX_ROOT_ENTRIES = 300        // 仅根层护栏：防误加 ~ 这类巨型目录
const MAX_PROJECTS_PER_ROOT = 100
const MAX_VISITED = 4000            // 目录访问总数护栏（readdir 级别，开销很小）

/** 多模块容器：Maven pom.xml 含 <module>，或 Gradle settings.gradle 含 include。 */
async function isMultiModuleContainer(dir: string): Promise<boolean> {
  const pom = join(dir, 'pom.xml')
  if (existsSync(pom)) {
    const text = await readFile(pom, 'utf8').catch(() => '')
    if (/<module\s*>/.test(text)) return true
  }
  for (const sg of ['settings.gradle', 'settings.gradle.kts']) {
    const p = join(dir, sg)
    if (existsSync(p)) {
      const text = await readFile(p, 'utf8').catch(() => '')
      if (/^\s*include(\s|\()(['"]|\ssubproject)/m.test(text)) return true
    }
  }
  return false
}

/** 扫描单个根目录：递归标记制浅扫（≤3 层），产出项目列表。 */
export async function scanRoot(rootDir: string, detectors: ServiceDetector[]): Promise<ServiceRoot> {
  const root: ServiceRoot = { rootId: rootDir, dir: rootDir, name: basename(rootDir) || rootDir, projects: [] }

  let st
  try {
    st = await stat(rootDir)
  } catch {
    root.error = '目录不存在或不可访问'
    return root
  }
  if (!st.isDirectory()) {
    root.error = '路径不是目录'
    return root
  }

  const projects: ServiceProject[] = []
  let visited = 0

  const walk = async (dir: string, depth: number): Promise<void> => {
    if (visited >= MAX_VISITED || projects.length >= MAX_PROJECTS_PER_ROOT) return
    visited++

    let hasMarker = false
    let hasTargets = false
    let container = false
    if (detectors.some((d) => d.hasMarker(dir))) {
      hasMarker = true
      const proj = await detectProject(dir, root.rootId, detectors)
      hasTargets = proj.targets.length > 0
      container = await isMultiModuleContainer(dir)
      if (hasTargets) projects.push(proj)
    }

    if (depth >= MAX_DEPTH) return
    // 已识别的可启动项目不再向内递归；多模块容器（哪怕已有目标）继续下钻找子模块
    if (hasMarker && hasTargets && !container) return

    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    if (dir === rootDir && entries.length > MAX_ROOT_ENTRIES) {
      root.error = `顶层条目过多（${entries.length} > ${MAX_ROOT_ENTRIES}），请选择更精确的项目目录`
      return
    }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue
      if (ent.name.startsWith('.') || SKIP_NAMES.has(ent.name)) continue
      if (visited >= MAX_VISITED) return
      await walk(join(dir, ent.name), depth + 1)
    }
  }

  await walk(rootDir, 0)
  root.projects = projects.filter((p) => p.targets.length > 0)
  return root
}

/** 对单个项目目录跑探测器并合并目标；命中有效清单（dsh.services.json）时清单独占（权威来源）。 */
async function detectProject(dir: string, rootId: string, detectors: ServiceDetector[]): Promise<ServiceProject> {
  const project: ServiceProject = {
    projectId: dir,
    rootId,
    dir,
    name: basename(dir),
    kinds: [],
    targets: [],
  }
  const seen = new Set<string>()
  let manifestOnly = false
  for (const d of detectors) {
    if (manifestOnly) break
    if (!d.hasMarker(dir)) continue
    let found: RunTarget[] = []
    try {
      found = await d.detect(dir)
    } catch {
      found = []
    }
    if (d.kind === 'manifest' && found.length) {
      // 清单有效：独占本项目（不再叠加自动探测），项目名/启动组来自清单
      manifestOnly = true
      project.targets = []
      seen.clear()
      project.kinds = []
      const manifestName = await readManifestName(dir)
      if (manifestName) project.name = manifestName
      project.groups = await readManifestGroups(dir)
    }
    if (found.length) project.kinds.push(d.kind)
    for (const t of found) {
      if (seen.has(t.targetId)) continue
      seen.add(t.targetId)
      project.targets.push({ ...t, rootId })
    }
  }
  return project
}

/** scanAll 的返回：树（含合成根）+ 扁平目标索引。 */
export interface ScanResult {
  roots: ServiceRoot[]
  /** targetId → 目标完整描述，供 start 派生进程 */
  targets: Map<string, RunTarget>
}

/** 扫描全部配置根目录 + 自定义命令条目，产出树与目标索引。 */
export async function scanAll(roots: string[], custom: CustomTarget[], detectors: ServiceDetector[]): Promise<ScanResult> {
  const outRoots: ServiceRoot[] = []
  const map = new Map<string, RunTarget>()

  for (const r of roots) {
    const root = await scanRoot(r, detectors)
    outRoots.push(root)
    for (const p of root.projects) {
      for (const t of p.targets) map.set(t.targetId, t)
    }
  }

  // 自定义命令条目 → 合成根「自定义命令」，按 cwd 分组成项目节点
  if (custom.length) {
    const synthRoot: ServiceRoot = { rootId: '__custom__', dir: '', name: '自定义命令', projects: [] }
    const byCwd = new Map<string, ServiceProject>()
    for (const c of custom) {
      const target: RunTarget = {
        targetId: `custom:${c.id}`,
        kind: 'custom',
        projectId: c.cwd,
        rootId: '__custom__',
        name: c.name,
        command: c.command,
        args: c.args.slice(),
        cwd: c.cwd,
        description: [c.command, ...c.args].join(' '),
      }
      let proj = byCwd.get(c.cwd)
      if (!proj) {
        proj = {
          projectId: c.cwd,
          rootId: '__custom__',
          dir: c.cwd,
          name: basename(c.cwd) || c.cwd,
          kinds: ['custom'],
          targets: [],
        }
        byCwd.set(c.cwd, proj)
        synthRoot.projects.push(proj)
      }
      proj.targets.push(target)
      map.set(target.targetId, target)
    }
    outRoots.push(synthRoot)
  }

  return { roots: outRoots, targets: map }
}
