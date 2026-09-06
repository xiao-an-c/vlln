// @vlln/dsh-plugin-taskboard Node half（host 侧）入口。
// 契约：TS 模块导出 name / inject / apply（官方 bundle 插件，见 docs/bundle-contract.md）。
//
// 职责（复刻 DSH-taskboard 并按本机改造）：
// - 工作区自动同步：DSH workspaceRegistry 的每个工作区自动成为看板项目（无需手动创建）→ store.ts
// - 任务域：七状态生命周期、乐观版本 CAS、人类专属权威操作 → domain.ts
// - agent 侧操作：claim/comment/submit_review/block/release_claim（模型工具执行体）→ agent.ts
// - 自动派工调度器：每 10s 扫描 todo，自动创建真实 Agent 会话（模式按需选择：任务 > 项目 > standard，cwd = 所属工作区）→ auto.ts / presets.ts
// - Worker 会话关联（DSH-10）：按任务内容命名会话标题 + 挂进工作区分组 + 历史会话回填 → sessions.ts
// - 会话查看层（DSH-15）：Worker 结束登记 + 存活检测 + 已结束会话回放（看板「查看会话」兜底）→ sessionview.ts
// - AI工作面板 规划助手（聊天面板）：每项目一个常驻 Agent 会话（cwd=项目路径，规划师人设 + 只读研究/起草围栏）+ session/event 流式 feed → chat.ts / planner.ts
// - 自动验收回合（DSH-51）：放权任务交验进入 in_review 时自动给活规划助手投结构化验收回合（失败降级留人兜底）→ agent.ts / chat.ts
// - 模型工具：taskboard_list/get/claim/comment/submit_review/block/release_claim → tools.ts
// - RPC：webServer 前缀路由 /taskboard-rpc（回环 + 同源 Origin 双栅栏）→ rpc.ts
// - 持久化：fs 服务落盘 .dsh/taskboard-dynamic.json（与动态插件版同一文件，数据无缝延续）→ store.ts
// - 类型与常量 → types.ts；输入校验与 id 生成 → validate.ts
//
// 本文件只做组装：按依赖顺序构建各模块，并用 ctx.effect 接线（RPC 路由 / 工具注册 /
// 调度 interval / Worker 会话清理）。
import type { Context } from '@deepseek-ai/cordis'
import { createStore } from './store'
import { createDomain } from './domain'
import { createAgentOps } from './agent'
import { createRpcHandler } from './rpc'
import { buildToolDefs, registerTools } from './tools'
import { createScheduler, releaseStaleAutoClaims } from './auto'
import { createPresetRegistry } from './presets'
import { createSessionLinker } from './sessions'
import { createSessionView } from './sessionview'
import { createChatAdvisor } from './chat'
import { AUTO_INTERVAL_MS, CHAT_SAVE_INTERVAL_MS, type HostFace } from './types'

export const name = '@vlln/dsh-plugin-taskboard'

export const inject = [
  'timer', 'agents', 'agentDefaultModel', 'sandboxPolicy', 'workspaceRegistry', 'agentPresets',
  'sessionPersistence', 'sessionTitle',
  'webServer', 'tools',
]

/** 插件装配入口：按依赖顺序构建各模块，并用 effect 接线 RPC 路由、模型工具与调度/恢复任务 */
export function apply(ctx: Context): void {
  const g = ctx as unknown as HostFace
  const log = (m: string) => { try { g.logger?.info(m) } catch { /* 日志永不致命 */ } }
  const logErr = (m: string) => { try { g.logger?.error(m) } catch { /* 日志永不致命 */ } }

  // 依赖顺序：store → presets → domain → chat → agent/scheduler → rpc/tools → effect 接线
  const storage = createStore(g, log, logErr)
  const presets = createPresetRegistry(g, logErr)
  const domain = createDomain({ store: storage.store, persist: storage.persist, presets })
  const linker = createSessionLinker({ g, log, logErr })
  // DSH-15 会话查看层：存活检测 / 结束登记 / 已结束会话回放（可选服务缺失只记日志）
  const sessionView = createSessionView({ g, logErr, store: storage.store })
  // DSH-51：规划助手先于 agentOps 创建（chat 不依赖 agentOps，仅依赖 linker/presets）——
  // 其验收回合投递回调作为可选依赖注入 agentOps；投递失败降级的系统评论经 domain.addComment
  // 落库并 persist（人类兜底路径可见原因）。domain 不直接依赖 chat，模块边界保持干净。
  const chat = createChatAdvisor({
    g, log, logErr, store: storage.store, projectPath: storage.projectPath,
    presets, linker,
    addComment: domain.addComment,
    persist: storage.persist,
  })
  const agentOps = createAgentOps({
    store: storage.store, persist: storage.persist, domain,
    // DSH-51：放权任务（effectiveAcceptanceBy='planner'，含默认放权的子任务）交验 →
    // 自动给该项目的活规划助手投结构化验收回合（无活会话/异常在 chat 侧降级，不影响交验）
    notifySubmittedForReview: chat.notifySubmittedForReview,
    logErr,
  })
  const scheduler = createScheduler({
    g, log, logErr, store: storage.store, syncWorkspaces: storage.syncWorkspaces, projectPath: storage.projectPath,
    presets, linker, sessionView, persist: storage.persist,
    // DSH-14/29：依赖序——先派依赖项（未完成子任务与 dependsOn 前置），依赖全部解除后才派本任务；
    // 指令带关联上下文（主任务归属 + 子任务/前置依赖清单）
    hasOpenDependencies: domain.hasOpenDependencies,
    relatedOf: domain.relatedOf,
    // DSH-21 修复：返工续聊目标会话 live 宽限超窗回落全新会话时，在任务上留系统评论
    addComment: domain.addComment,
  })
  const rpcHandler = createRpcHandler({
    loaded: storage.loaded, store: storage.store, persist: storage.persist,
    syncWorkspaces: storage.syncWorkspaces, domain, scheduler, presets, sessionView, chat,
  })

  g.effect(
    () => g.webServer.register({ kind: 'prefix', path: '/taskboard-rpc', handler: rpcHandler }),
    'taskboard: rpc route',
  )

  registerTools(g, buildToolDefs(domain, agentOps))

  g.effect(function () {
    const stop = g.interval(() => { storage.loaded.then(scheduler.autoTick, () => {}) }, AUTO_INTERVAL_MS)
    return () => { stop() }
  }, 'taskboard: automation scheduler')
  g.effect(() => () => { scheduler.disposeAll() }, 'taskboard: dispose automation workers')
  g.effect(() => () => { chat.disposeAll() }, 'taskboard: dispose chat sessions')
  // DSH-20：对话 feed 周期落盘（dirty 才写）；disposeAll 里另有停止时冲洗
  g.effect(function () {
    const stop = g.interval(() => { chat.saveTick() }, CHAT_SAVE_INTERVAL_MS)
    return () => { stop() }
  }, 'taskboard: chat feed persistence')

  // 启动恢复：上一进程的 Worker 会话已消亡，释放其遗留的 in_progress 僵尸认领（loaded 后跑一次）
  g.effect(function () {
    storage.loaded.then(function () {
      const released = releaseStaleAutoClaims(storage.store, domain.touch, domain.addComment, log)
      if (released > 0) storage.persist()
    }, () => {})
  }, 'taskboard: stale auto-claim recovery')
  // DSH-10 启动回填：把历史 taskboard-auto-* 会话按 cwd 补挂到对应工作区分组（attach 幂等）
  g.effect(function () {
    storage.loaded.then(function () {
      return linker.backfillWorkerSessions().then(function (n) {
        if (n > 0) log(`taskboard: backfilled ${n} worker session(s) into workspace groups`)
      })
    }, () => {})
  }, 'taskboard: worker session group backfill')

  log(`taskboard: static bundle ready (${storage.store.projects.length} projects, ${storage.store.tasks.length} tasks)`)
}
