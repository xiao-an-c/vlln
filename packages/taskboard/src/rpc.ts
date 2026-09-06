// @vlln/dsh-plugin-taskboard RPC 层。
// webServer 前缀路由 /taskboard-rpc（client 同源 fetch POST）。安全栅栏（better-sidebar-services
// rpc.ts 同款）：Host 必须回环 + 浏览器同源 Origin，请求体 1MB 上限。
// guard 统一等待持久化 loaded 后执行领域方法，错误按 code 结构化回传。
import type { IncomingMessage, ServerResponse } from 'node:http'
import { fail, str, messageOf } from './validate'
import { findProject, automationConfigOf } from './store'
import { clampMaxConcurrent, STATUSES } from './types'
import type { TaskStore } from './types'
import type { TaskDomain } from './domain'
import type { TaskScheduler } from './auto'
import type { PresetRegistry } from './presets'
import type { SessionView } from './sessionview'
import type { ChatAdvisor } from './chat'

/** 请求体大小上限（超限直接断开连接，防大包打爆 host） */
const MAX_BODY = 1024 * 1024

export interface RpcDeps {
  loaded: Promise<void>
  store: TaskStore
  persist(): void
  syncWorkspaces(): void
  domain: TaskDomain
  scheduler: TaskScheduler
  presets: PresetRegistry
  /** DSH-15：会话查看层（存活/结束登记/回放），看板「查看会话」的 host 数据源 */
  sessionView: SessionView
  /** AI工作面板 对话（聊天面板）：按项目常驻会话 + 流式 feed */
  chat: ChatAdvisor
}

/** 统一响应壳：方法异常按 code 结构化回传，客户端据此分支（方法可同步可异步，统一 await） */
function guard(loaded: Promise<void>, fn: (a: Record<string, unknown>) => unknown) {
  return async (args: unknown): Promise<unknown> => {
    try {
      const a = (args !== null && typeof args === 'object') ? (args as Record<string, unknown>) : {}
      await loaded
      return { ok: true, data: await fn(a) }
    } catch (error) {
      const code = (error as { code?: string })?.code
      return { ok: false, code: code ?? 'TASKBOARD_ERROR', message: messageOf(error) }
    }
  }
}

/** Host 头必须是回环地址（strip 端口后比较） */
function isLoopbackHost(hostHeader: string): boolean {
  const host = hostHeader.replace(/:\d+$/, '')
  return host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '::1'
}

/** 读完整请求体（累计长度超过 max 即 reject 并销毁连接，不等对端发完） */
function readBody(req: IncomingMessage, max: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > max) {
        reject(new Error('body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

/** 写 JSON 响应并结束连接 */
function json(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(payload))
}

/**
 * 创建 RPC 处理器：请求经 安全栅栏 → POST/JSON/方法存在性 三道前置校验后，交给对应领域方法
 * （guard 内统一等待持久化 loaded 并捕获结构化错误）。
 */
export function createRpcHandler(deps: RpcDeps): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const { loaded, store, persist, syncWorkspaces, domain, scheduler, presets, sessionView, chat } = deps

  const rpcMethods: Record<string, (a: Record<string, unknown>) => unknown> = {
    'taskboard.snapshot': () => {
      syncWorkspaces()
      return {
        projects: store.projects.map((p) => ({
          id: p.id, key: p.key, name: p.name, path: p.path || null,
          categories: domain.publicCats(p), presetId: p.presetId ?? presets.defaultId,
        })),
        tasks: store.tasks.map(domain.publicTask),
        statuses: STATUSES,
      }
    },
    // 可选执行模式（agent preset 清单）+ 默认模式；服务缺失时返回空清单（客户端隐藏选择器）
    'taskboard.presets': () => {
      presets.refresh()
      return { presets: presets.list(), defaultId: presets.defaultId }
    },
    // 项目默认执行模式；presetId 空值 = 回落默认（standard）
    'taskboard.project.preset': (a) => {
      const projectId = str(a.projectId, 'projectId', 64)
      const project = findProject(store, projectId)
      const wanted = (a.presetId === undefined || a.presetId === null || a.presetId === '') ? presets.defaultId : str(a.presetId, 'presetId', 64)
      if (!presets.known(wanted)) fail('TASK_INVALID_INPUT', `unknown presetId: ${wanted}`)
      project.presetId = wanted
      persist()
      return { projectId: project.id, presetId: wanted }
    },
    'taskboard.task.create': domain.createTask,
    // DSH-30/41：args 原样透传 domain.humanTransition（无字段白名单）——cascade 级联参数自动可达，无需新方法
    'taskboard.task.transition': domain.humanTransition,
    'taskboard.task.comment': domain.humanComment,
    // 详情：叠加 sessionRunning（DSH-15）——详情抽屉据此显示 运行中/已结束
    'taskboard.task': (a) => {
      const data = domain.taskDetail(a) as Record<string, unknown>
      const task = data.task as { sessionId?: string | null }
      const sessionId = typeof task?.sessionId === 'string' ? task.sessionId : ''
      data.sessionRunning = sessionId !== '' && sessionView.isLive(sessionId)
      return data
    },
    'taskboard.task.update': domain.taskUpdate,
    // DSH-47：验收权放权/收回（人类专属；client 专用路由，模型工具刻意不提供——权威分离）
    'taskboard.task.acceptance': domain.taskAcceptance,
    'taskboard.task.delete': domain.taskDelete,
    'taskboard.category.create': domain.categoryCreate,
    'taskboard.category.rename': domain.categoryRename,
    'taskboard.category.delete': domain.categoryDelete,
    // DSH-28：响应携带 maxConcurrent（项目级并发配置），看板并发选择器据此回显
    'taskboard.automation': (a) => {
      const projectId = str(a.projectId, 'projectId', 64)
      findProject(store, projectId)
      const config = automationConfigOf(store, projectId)
      // ended（DSH-15）：最近结束的 Worker 会话 id，看板轮询到即刷新浏览器会话基线
      return { enabled: config.enabled, maxConcurrent: config.maxConcurrent, active: scheduler.autoActiveCount(projectId), ended: sessionView.recentlyEnded() }
    },
    // DSH-28：maxConcurrent 可选——缺省沿用现值，非法值经 clampMaxConcurrent 拉回 1-8（完全非法回落 1）
    'taskboard.automation.set': (a) => {
      const projectId = str(a.projectId, 'projectId', 64)
      findProject(store, projectId)
      const enabled = a.enabled === true
      const maxConcurrent = a.maxConcurrent === undefined
        ? automationConfigOf(store, projectId).maxConcurrent
        : clampMaxConcurrent(a.maxConcurrent)
      store.automation[projectId] = { enabled, maxConcurrent }
      persist()
      if (enabled) scheduler.autoTick()
      return { enabled, maxConcurrent, active: scheduler.autoActiveCount(projectId), ended: sessionView.recentlyEnded() }
    },
    // DSH-15：会话存在性/运行态/可打开性——详情抽屉「查看会话」点击时先问询
    'taskboard.session.view': (a) => {
      const sessionId = str(a.sessionId, 'sessionId', 80)
      return sessionView.sessionInfo(sessionId)
    },
    // DSH-15：已结束会话的内置回放（含核心 session.list 永久过滤的无 cwd 历史会话）
    'taskboard.session.transcript': (a) => {
      const sessionId = str(a.sessionId, 'sessionId', 80)
      return sessionView.transcript(sessionId)
    },
    // ---- AI工作面板 规划助手（聊天面板）：按项目维护会话列表（新建/切换/查看历史） ----
    'chat.status': (a) => {
      findProject(store, str(a.projectId, 'projectId', 64))
      return chat.status(a)
    },
    // 新建会话（归档旧活 Agent，feed 保留可回看）
    'chat.new': (a) => {
      findProject(store, str(a.projectId, 'projectId', 64))
      return chat.new(a)
    },
    'chat.send': (a) => {
      findProject(store, str(a.projectId, 'projectId', 64))
      return chat.send(a)
    },
    'chat.poll': (a) => {
      findProject(store, str(a.projectId, 'projectId', 64))
      return chat.poll(a)
    },
    'chat.cancel': (a) => {
      findProject(store, str(a.projectId, 'projectId', 64))
      return chat.cancel(a)
    },
    // DSH-45：规划助手模型目录（llm 服务按官方 buildModelCatalog 配方）+ 当前生效选择
    'chat.models': (a) => {
      findProject(store, str(a.projectId, 'projectId', 64))
      return chat.models(a)
    },
    // DSH-45：设置/清除项目级规划助手模型选择（provider/model 缺省 = 清除恢复「跟随主机」）
    'chat.setmodel': (a) => {
      findProject(store, str(a.projectId, 'projectId', 64))
      return chat.setmodel(a)
    },
  }

  // 安全栅栏（better-sidebar-services rpc.ts 同款）：Host 必须回环 + 浏览器同源 Origin
  return async function rpcHandler(req, res) {
    if (!isLoopbackHost(String(req.headers.host ?? ''))) {
      return json(res, 403, { ok: false, code: 'FORBIDDEN', message: 'forbidden' })
    }
    const hostHeader = String(req.headers.host ?? '')
    const origin = req.headers.origin !== undefined ? String(req.headers.origin) : ''
    if (origin !== '' && origin !== `http://${hostHeader}` && origin !== `https://${hostHeader}`) {
      return json(res, 403, { ok: false, code: 'FORBIDDEN', message: 'cross-origin refused' })
    }
    if (req.method !== 'POST') {
      return json(res, 405, { ok: false, code: 'METHOD', message: 'POST only' })
    }
    let parsed: { method?: unknown; args?: unknown }
    try {
      parsed = JSON.parse(await readBody(req, MAX_BODY))
    } catch {
      return json(res, 400, { ok: false, code: 'BAD_JSON', message: 'invalid JSON body' })
    }
    const method = typeof parsed.method === 'string' ? parsed.method : ''
    const fn = rpcMethods[method]
    if (fn === undefined) {
      return json(res, 404, { ok: false, code: 'NO_METHOD', message: `unknown method: ${method}` })
    }
    return json(res, 200, await guard(loaded, fn)(parsed.args))
  }
}
