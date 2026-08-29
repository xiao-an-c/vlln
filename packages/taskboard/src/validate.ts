// @vlln/dsh-plugin-taskboard 输入校验与 id 生成（纯函数，无状态）。
// fail 抛出的错误带 code（TASK_INVALID_INPUT / TASK_STALE_VERSION / …），RPC guard 与
// 工具 execute 依赖该 code 回传结构化错误。

/** fail 抛出的错误形态（带机器可读 code，供调用方分支） */
export interface CodedError extends Error {
  code: string
}

/** 抛出带 code 的结构化错误（调用方按 code 分支处理，而不是解析文案） */
export function fail(code: string, message: string): never {
  const e = new Error(`${code}: ${message}`) as CodedError
  e.code = code
  throw e
}

/** 提取错误文案（统一「Error 优先，退化为 String」的兜底） */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** 必填字符串：非空、trim 后可选限长 */
export function str(value: unknown, label: string, max?: number): string {
  if (typeof value !== 'string' || value.trim() === '') fail('TASK_INVALID_INPUT', `${label} must be a non-empty string`)
  const v = value.trim()
  if (max !== undefined && v.length > max) fail('TASK_INVALID_INPUT', `${label} exceeds ${max} characters`)
  return v
}

/** 可选字符串：undefined/null 归一为 ''，其余同 str */
export function optStr(value: unknown, label: string, max?: number): string {
  if (value === undefined || value === null) return ''
  return str(value, label, max)
}

/** 乐观版本号：必须是当前版本的精确值（CAS） */
export function version(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    fail('TASK_STALE_VERSION', 'expected_version must be the exact current task version')
  }
  return value
}

/** 读取第一个有定义的字段（兼容 camelCase / snake_case 双写法） */
export function field(args: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    if (args[key] !== undefined) return args[key]
  }
  return undefined
}

/** 领域实体 id：`<前缀>-<时间戳36进制>-<随机段>`（同毫秒靠随机段区分） */
export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/** RFC 4122 v4 随机 UUID（自动派工 Worker 会话 id 用；Math.random 非加密安全，此处够用） */
export function uuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}
