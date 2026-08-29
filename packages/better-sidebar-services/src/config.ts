// @vlln/dsh-plugin-better-sidebar-services 配置存储：~/.dsh/better-sidebar-services/config.json。
// 机器级全局（不随会话工作区漂移）。内容 = 扫描根目录列表 + 自定义命令条目。
// 读端规范化、写端 sanitize（钳制 + 去重）。
import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isAbsolute, resolve } from 'node:path'

/** 自定义命令条目（设置页手工维护，不受探测器限制的任意可执行命令）。 */
export interface CustomTarget {
  id: string
  name: string
  cwd: string
  command: string
  args: string[]
}

/** 插件持久化配置：额外扫描根目录 + 自定义命令条目（会话工作区是自动根，不在此列）。 */
export interface PluginConfig {
  roots: string[]
  customTargets: CustomTarget[]
}

const MAX_ROOTS = 20
const MAX_CUSTOM = 30

/** 配置文件读写器：load 容错（坏文件回空配置），save 原子落盘并返回 sanitize 后的生效值。 */
export class ConfigStore {
  readonly dir: string
  private readonly file: string

  constructor(dir?: string) {
    this.dir = dir ?? join(homedir(), '.dsh', 'better-sidebar-services')
    this.file = join(this.dir, 'config.json')
  }

  /** 读取配置：文件缺失/损坏一律回退空配置（首次运行零配置可用）。 */
  load(): PluginConfig {
    try {
      const raw = readFileSync(this.file, 'utf8')
      return sanitize(JSON.parse(raw))
    } catch {
      return { roots: [], customTargets: [] }
    }
  }

  /** 原子落盘（tmp + rename），写入前 sanitize。 */
  save(cfg: PluginConfig): PluginConfig {
    const clean = sanitize(cfg)
    mkdirSync(this.dir, { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, `${JSON.stringify(clean, null, 2)}\n`, 'utf8')
    renameSync(tmp, this.file)
    return clean
  }
}

/** 任意来源（磁盘 / RPC）→ 合法配置：绝对路径化、去重、钳制数量、补默认 id。 */
export function sanitize(raw: unknown): PluginConfig {
  const out: PluginConfig = { roots: [], customTargets: [] }
  if (!raw || typeof raw !== 'object') return out
  const obj = raw as Record<string, unknown>

  if (Array.isArray(obj.roots)) {
    const seen = new Set<string>()
    for (const r of obj.roots) {
      if (typeof r !== 'string' || !r.trim()) continue
      const abs = isAbsolute(r) ? r : resolve(r)
      const norm = abs.replace(/\/+$/, '') || '/'
      if (seen.has(norm)) continue
      seen.add(norm)
      out.roots.push(norm)
      if (out.roots.length >= MAX_ROOTS) break
    }
  }

  if (Array.isArray(obj.customTargets)) {
    const seenIds = new Set<string>()
    for (const c of obj.customTargets) {
      if (!c || typeof c !== 'object') continue
      const o = c as Record<string, unknown>
      const name = typeof o.name === 'string' ? o.name.trim() : ''
      const cwd = typeof o.cwd === 'string' && o.cwd.trim() ? o.cwd.trim() : homedir()
      const command = typeof o.command === 'string' ? o.command.trim() : ''
      if (!name || !command) continue
      let id = slugify(name)
      let n = 2
      while (seenIds.has(id)) id = `${slugify(name)}-${n++}`
      seenIds.add(id)
      const args = Array.isArray(o.args)
        ? o.args.filter((a): a is string => typeof a === 'string')
        : []
      out.customTargets.push({ id, name, cwd, command, args })
      if (out.customTargets.length >= MAX_CUSTOM) break
    }
  }
  return out
}

/** slug 化自定义条目名作为 id 基底（非法字符折叠为 -，空则 'target'）。 */
function slugify(s: string): string {
  const base = s.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
  return base || 'target'
}
