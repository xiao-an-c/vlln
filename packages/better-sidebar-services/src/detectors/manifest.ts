// @vlln/dsh-plugin-better-sidebar-services 项目描述文件探测器（dsh.services.json）。
// 复杂项目的显式启动声明。清单是权威来源：目录里存在有效清单时，扫描器只用清单目标
// （不再叠加自动探测），且不再向内递归（子目录里的重复项目不再出现）。
//
// 格式（JSON，UTF-8）：
// {
//   "name":   "可选项目显示名",
//   "targets": [{
//     "name":   "必填，项目内唯一",
//     "command": "必填，可执行文件",
//     "args":   ["可选参数数组"],
//     "cwd":    "可选，相对清单目录（默认清单所在目录）",
//     "env":    { "可选附加环境变量": "值" },
//     "port":   48080,                    // 可选，仅展示
//     "desc":   "可选说明"
//   }],
//   "groups": [{ "name": "全部", "targets": ["a", "b"] }]  // 可选，按列出顺序逐个启动
// }
import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { makeTarget, type RunTarget, type ServiceDetector } from './types'

/** 清单文件名（项目目录顶层）。 */
export const MANIFEST_FILE = 'dsh.services.json'
const MAX_TARGETS = 30
const MAX_GROUPS = 10

/** 清单声明的启动组（targetIds 已解析为完整 targetId）。 */
export interface ManifestGroup {
  name: string
  targetIds: string[]
}

interface RawTarget {
  name: string
  command: string
  args: string[]
  cwd: string
  env: Record<string, string>
  port: number
  desc: string
}

interface RawManifest {
  name: string
  targets: RawTarget[]
  groups: Array<{ name: string; targets: string[] }>
}

/** 解析并校验清单（字段级容错：非法条目跳过、cwd 相对路径解析、去重、数量钳制）；无清单/坏 JSON 返回 null。 */
function parseManifest(dir: string): RawManifest | null {
  const file = join(dir, MANIFEST_FILE)
  if (!existsSync(file)) return null
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    const out: RawManifest = { name: '', targets: [], groups: [] }
    if (typeof raw.name === 'string') out.name = raw.name.trim()
    if (Array.isArray(raw.targets)) {
      const seen = new Set<string>()
      for (const t of raw.targets) {
        if (!t || typeof t !== 'object') continue
        const o = t as Record<string, unknown>
        const name = typeof o.name === 'string' ? o.name.trim() : ''
        const command = typeof o.command === 'string' ? o.command.trim() : ''
        if (!name || !command || seen.has(name)) continue
        seen.add(name)
        const cwd = typeof o.cwd === 'string' && o.cwd.trim() ? o.cwd.trim() : '.'
        const env: Record<string, string> = {}
        if (o.env && typeof o.env === 'object') {
          for (const [k, v] of Object.entries(o.env as Record<string, unknown>)) {
            if (typeof v === 'string' || typeof v === 'number') env[k] = String(v)
          }
        }
        out.targets.push({
          name,
          command,
          args: Array.isArray(o.args) ? o.args.filter((a): a is string => typeof a === 'string') : [],
          cwd: isAbsolute(cwd) ? cwd : resolve(dir, cwd),
          env,
          port: typeof o.port === 'number' && Number.isFinite(o.port) ? o.port : 0,
          desc: typeof o.desc === 'string' ? o.desc : '',
        })
        if (out.targets.length >= MAX_TARGETS) break
      }
    }
    if (Array.isArray(raw.groups)) {
      const valid = new Set(out.targets.map((t) => t.name))
      const seenGroups = new Set<string>()
      for (const g of raw.groups) {
        if (!g || typeof g !== 'object') continue
        const o = g as Record<string, unknown>
        const gname = typeof o.name === 'string' ? o.name.trim() : ''
        if (!gname || seenGroups.has(gname) || !Array.isArray(o.targets)) continue
        const members = o.targets
          .filter((m): m is string => typeof m === 'string' && valid.has(m))
          .slice(0, MAX_TARGETS)
        if (!members.length) continue
        seenGroups.add(gname)
        out.groups.push({ name: gname, targets: members })
        if (out.groups.length >= MAX_GROUPS) break
      }
    }
    return out
  } catch {
    return null
  }
}

/** 清单探测器：hasMarker 看文件存在，detect 输出 kind='custom' 的清单目标（env/port 附加）。 */
export const manifestDetector: ServiceDetector = {
  kind: 'manifest',

  hasMarker(dir: string): boolean {
    return existsSync(join(dir, MANIFEST_FILE))
  },

  async detect(dir: string): Promise<RunTarget[]> {
    const m = parseManifest(dir)
    if (!m) return []
    return m.targets.map((t) => {
      const target = makeTarget(
        dir,
        'custom',
        t.name,
        t.command,
        t.args,
        [t.command, ...t.args].join(' ') + (t.desc ? `  · ${t.desc}` : ''),
      )
      const fixed: RunTarget = { ...target, kind: 'custom' }
      if (Object.keys(t.env).length) fixed.env = t.env
      if (t.port > 0) fixed.port = t.port
      return fixed
    })
  },
}

/** 清单的 name 字段（项目显示名），无效/未声明返回 null。 */
export async function readManifestName(dir: string): Promise<string | null> {
  const m = parseManifest(dir)
  return m && m.name ? m.name : null
}

/**
 * 读取清单声明的启动组（成员名 → targetId）。清单未声明 groups 但有多个目标时，
 * 合成一个「全部」组。清单无效或无目标 → 空数组。
 */
export async function readManifestGroups(dir: string): Promise<ManifestGroup[]> {
  const m = parseManifest(dir)
  if (!m || !m.targets.length) return []
  const idOf = new Map(m.targets.map((t) => [t.name, `${dir}#custom#${t.name}`]))
  let groups = m.groups.map((g) => ({ name: g.name, targetIds: g.targets.map((n) => idOf.get(n) ?? '').filter(Boolean) }))
  groups = groups.filter((g) => g.targetIds.length > 0)
  if (!groups.length && m.targets.length > 1) {
    groups = [{ name: '全部', targetIds: m.targets.map((t) => idOf.get(t.name)!).filter(Boolean) }]
  }
  return groups
}
