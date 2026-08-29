// @vlln/dsh-plugin-taskboard 浏览器 half：RPC 客户端。
// 同源 fetch POST /taskboard-rpc（host half 的 webServer 前缀路由）；ok:false 时抛带 code 的错误。

/** 结构化 RPC 错误（code 来自 host fail()，调用方可据此分支，如 TASK_STALE_VERSION） */
export class RpcError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

interface RpcEnvelope {
  ok?: boolean
  code?: string
  message?: string
  data?: unknown
}

/** 调用 host half 的 taskboard-rpc 方法；失败 reject RpcError */
export async function call<T = unknown>(method: string, args?: unknown): Promise<T> {
  const body = JSON.stringify({ method, args: (args === null || args === undefined || typeof args !== 'object') ? {} : args })
  const response = await fetch('/taskboard-rpc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  })
  const envelope = (await response.json()) as RpcEnvelope
  if (envelope !== null && typeof envelope === 'object' && envelope.ok === false) {
    throw new RpcError(envelope.code ?? 'TASKBOARD_ERROR', envelope.message ?? 'err')
  }
  return (envelope !== null && envelope.ok === true ? envelope.data : envelope) as T
}
