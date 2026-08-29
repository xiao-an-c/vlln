// 共享 bundle 构建器（TypeScript 主语言）：packages/* 的 src/ 编译为 .dsh-plugin/ 产物。
//
//   Node half：  src/index.ts            → .dsh-plugin/index.js   （ESM，platform=node，
//                node: 内置模块与 @deepseek-ai/* 保持 external，由运行环境解析）
//   Client half：src/client/index.ts(x)  → .dsh-plugin/client.js （CJS + __ModuleLoader__.load
//                包装；react / react/jsx-runtime / react-dom 保持 external——client 模块表
//                seed word / shell 基线模块（一方 bundle 同样 require('react-dom') 用 createPortal）
//
// 用法：
//   node scripts/build.mjs            # 全部包、两个 half
//   node scripts/build.mjs hello      # 只构建 hello
//   node scripts/build.mjs --node     # 只构建 Node half
//   node scripts/build.mjs --client   # 只构建 client half
//   node scripts/build.mjs --check    # 新鲜度校验（手改生成物会被拒绝）
//
// 依赖：esbuild。解析顺序：PATH → 仓库 node_modules/.bin → $DSH_CHECKOUT → /tmp/dsh-0808；
// 全部缺失时明确跳过并说明。
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, statSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, relative } from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = resolve(import.meta.dirname, '..')
const PACKAGES_DIR = join(ROOT, 'packages')
const NODE_SRC = 'src/index.ts'
const NODE_OUT = '.dsh-plugin/index.js'
const CLIENT_SRC = ['src/client/index.tsx', 'src/client/index.ts']
const CLIENT_OUT = '.dsh-plugin/client.js'
const NODE_EXTERNALS = ['@deepseek-ai/*']
const CLIENT_EXTERNALS = ['react', 'react/jsx-runtime', 'react-dom']

/**
 * 定位 esbuild 可执行文件：先探测 PATH，再按候选路径回退
 * （仓库 node_modules/.bin → $DSH_CHECKOUT → /tmp/dsh-0808）。
 * @returns {string} 可用的 esbuild 路径；全部缺失时返回 null（调用方据此明确跳过）
 */
function resolveEsbuildBin() {
  const probe = spawnSync('esbuild', ['--version'], { encoding: 'utf8' })
  if (probe.status === 0) return 'esbuild'
  const candidates = [
    join(ROOT, 'node_modules/.bin/esbuild'),
    ...(process.env.DSH_CHECKOUT ? [join(process.env.DSH_CHECKOUT, 'node_modules/.bin/esbuild')] : []),
    '/tmp/dsh-0808/node_modules/.bin/esbuild',
  ]
  for (const p of candidates) {
    try {
      if (statSync(p).isFile()) return p
    } catch {
      // 下一个候选
    }
  }
  return null
}

/** 枚举 packages/ 下含 package.json 的插件包目录（目录不存在返回空数组） */
function listPackages() {
  if (!existsSync(PACKAGES_DIR)) return []
  return readdirSync(PACKAGES_DIR)
    .map((name) => join(PACKAGES_DIR, name))
    .filter((dir) => existsSync(join(dir, 'package.json')))
}

/** 读取包目录 package.json 的 name 字段；解析失败返回 null（调用方回退为相对路径名） */
function packageNameOf(pkgDir) {
  try {
    return JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')).name
  } catch {
    return null
  }
}

/**
 * 构建一个包的 Node half（src/index.ts → .dsh-plugin/index.js）。
 * @param {string} pkgDir
 * @param {{ check?: boolean, esbuildBin: string }} opts
 */
function buildNodeHalf(pkgDir, { check, esbuildBin }) {
  const pkgName = packageNameOf(pkgDir)
  const entry = join(pkgDir, NODE_SRC)
  if (!existsSync(entry)) return { skipped: `${pkgName}: 无 ${NODE_SRC}` }
  const tmpDir = mkdtempSync(join(tmpdir(), 'dsh-mine-node-'))
  const tmpOut = join(tmpDir, 'index.js')
  const args = [
    entry,
    '--bundle',
    '--format=esm',
    '--platform=node',
    '--target=node20',
    ...NODE_EXTERNALS.flatMap((e) => ['--external:' + e]),
    `--outfile=${tmpOut}`,
  ]
  const res = spawnSync(esbuildBin, args, { cwd: pkgDir, encoding: 'utf8' })
  if (res.status !== 0) return { errors: [`${pkgName}: Node half esbuild 失败：${res.stderr.trim()}`] }
  const code = readFileSync(tmpOut, 'utf8')
  return writeArtifact(pkgName, join(pkgDir, NODE_OUT), code, check)
}

/**
 * 构建一个包的 client half（src/client/index.tsx|ts → .dsh-plugin/client.js）。
 * 产物契约（与官方包一致）：__ModuleLoader__.load({ id: 包名, factory })，
 * factory 返回 { name, apply }。
 */
function buildClientHalf(pkgDir, { check, esbuildBin }) {
  const pkgName = packageNameOf(pkgDir)
  const entry = CLIENT_SRC.map((p) => join(pkgDir, p)).find((p) => existsSync(p))
  if (entry === undefined) return { skipped: `${pkgName}: 无 client 半边（src/client/index.ts(x)）` }
  const tmpDir = mkdtempSync(join(tmpdir(), 'dsh-mine-client-'))
  const tmpOut = join(tmpDir, 'client.js')
  const args = [
    entry,
    '--bundle',
    '--format=cjs',
    '--platform=browser',
    '--target=es2020',
    '--jsx=automatic',
    ...CLIENT_EXTERNALS.flatMap((e) => ['--external:' + e]),
    `--outfile=${tmpOut}`,
  ]
  const res = spawnSync(esbuildBin, args, { cwd: pkgDir, encoding: 'utf8' })
  if (res.status !== 0) return { errors: [`${pkgName}: client esbuild 失败：${res.stderr.trim()}`] }
  const body = readFileSync(tmpOut, 'utf8')
  const code = Buffer.from(
    `window.__ModuleLoader__.load({\n`
    + `\tid: ${JSON.stringify(pkgName)},\n`
    + `\tfactory: (require) => {\n`
    + `\t\tvar module = { exports: {} };\n`
    + `\t\tvar exports = module.exports;\n`
    + body.replace(/\n$/, '')
    + `\n\t\treturn module.exports;\n`
    + `\t}\n`
    + `});\n`,
  )
  return writeArtifact(pkgName, join(pkgDir, CLIENT_OUT), code, check)
}

/**
 * 写入（或校验）产物。构建模式直接落盘；--check 模式不写盘，逐字节比对
 * 已提交产物与本构建输出，不一致即报错（守护「生成物一律不手改」契约）。
 * @param {string} pkgName 包名（报错信息用）
 * @param {string} outputPath 产物路径
 * @param {Buffer|string} code 构建输出
 * @param {boolean|undefined} check true = 新鲜度校验模式
 */
function writeArtifact(pkgName, outputPath, code, check) {
  const buf = Buffer.isBuffer(code) ? code : Buffer.from(code)
  if (!check) {
    writeFileSync(outputPath, buf)
    return { ok: true }
  }
  let committed = null
  try {
    committed = readFileSync(outputPath)
  } catch {
    return { errors: [`${pkgName}: ${relative(ROOT, outputPath)} 不存在：运行 node scripts/build.mjs 生成`] }
  }
  if (Buffer.compare(committed, buf) !== 0) {
    return { errors: [`${pkgName}: 产物与源码不一致：重新生成（手改生成物禁止）`] }
  }
  return { ok: true }
}

/**
 * 构建（或校验）全部（或指定）包。
 * @param {{ check?: boolean, node?: boolean, client?: boolean, only?: string[] }} opts
 */
export function generate({ check = false, node = true, client = true, only = [] } = {}) {
  const esbuildBin = resolveEsbuildBin()
  if (esbuildBin === null) {
    return { ok: true, skipped: 'esbuild 不可用：安装 esbuild 或设置 DSH_CHECKOUT 指向 dsh checkout' }
  }
  const pkgDirs = only.length > 0
    ? only.map((name) => join(PACKAGES_DIR, name)).filter((dir) => existsSync(dir))
    : listPackages()
  const results = []
  for (const dir of pkgDirs) {
    const pkgName = packageNameOf(dir) ?? relative(ROOT, dir)
    const entry = { name: pkgName, ok: true, skipped: [], errors: [] }
    if (node) {
      const r = buildNodeHalf(dir, { check, esbuildBin })
      if (r.skipped !== undefined) entry.skipped.push(r.skipped)
      if (r.errors !== undefined) entry.errors.push(...r.errors)
      if (r.ok === false) entry.ok = false
    }
    if (client) {
      const r = buildClientHalf(dir, { check, esbuildBin })
      if (r.skipped !== undefined) entry.skipped.push(r.skipped)
      if (r.errors !== undefined) entry.errors.push(...r.errors)
      if (r.ok === false) entry.ok = false
    }
    results.push(entry)
  }
  return { ok: results.every((r) => r.ok), results }
}

// CLI 入口（被 import 时不执行）。
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const argv = process.argv.slice(2)
  const check = argv.includes('--check')
  const nodeOnly = argv.includes('--node')
  const clientOnly = argv.includes('--client')
  const only = argv.filter((a) => !a.startsWith('--'))
  const result = generate({
    check,
    node: !clientOnly,
    client: !nodeOnly,
    only,
  })
  if (result.skipped !== undefined) {
    console.log(`[build] SKIP：${result.skipped}`)
    process.exit(0)
  }
  for (const r of result.results) {
    for (const s of r.skipped) console.log(`[build] SKIP ${r.name}：${s}`)
    for (const e of r.errors) console.error(`[build] ${e}`)
    if (r.ok && r.skipped.length === 0) console.log(`[build] ${check ? 'OK（新鲜）' : '已生成'} ${r.name}`)
  }
  if (!result.ok) process.exit(1)
  console.log(check ? '[build] 全部新鲜' : '[build] 完成')
}
