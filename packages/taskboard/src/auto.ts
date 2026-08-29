// @vlln/dsh-plugin-taskboard 自动派工调度器。
// 开启后每 10s（AUTO_INTERVAL_MS，见 index.ts 的 interval effect）扫描 todo 任务，自动创建真实
// Agent 会话执行：挂载按需选择的 Agent 模式预设（任务 presetId > 项目 presetId > standard 兜底，
// resolve 校验不可用则回落 standard），cwd = 任务所属工作区路径，模型跟随 Host 当前选择
// （installModelSelection 拦截 system-prompt/assemble 与 agent/request 注入）。
// Worker 结束仍未提交验收时补一轮 nudge；dispose 统一在 index.ts 的 effect 中收口。
import { uuid, messageOf } from './validate'
import { findProject } from './store'
import { AUTO_MAX_PER_WORKSPACE, AUTO_CLAIM_PREFIX, WORKER_PRESET } from './types'
import type { HostFace, Task, TaskStore, WorkerAgentFace } from './types'
import type { PresetRegistry } from './presets'
import type { SessionLinker } from './sessions'
import type { SessionView } from './sessionview'

/** 调度器对外能力：活跃 Worker 统计 / 调度一轮 / 停止时回收全部 Worker 会话 */
export interface TaskScheduler {
  /** 某工作区当前处于 in_progress 且由 auto 会话认领的任务数（看板展示用） */
  autoActiveCount(projectId: string): number
  /** 调度一轮：同步工作区与预设缓存，为开启自动派工的工作区挑选最旧 todo 派工 */
  autoTick(): void
  /** dispose 全部活跃 Worker 会话（插件停止时由 index.ts 的 effect 调用） */
  disposeAll(): void
}

/** Worker 完成一轮但未交验收时的提醒指令 */
function buildNudge(task: Task): string {
  return `你的回合结束了，但任务 ${task.identifier} 仍是 in_progress 且未提交验收。请立即：先 taskboard_get 确认当前版本与你的工作成果，然后 taskboard_submit_review（附 verification 与 result_comment）；若确实无法完成则 taskboard_block 附原因。这是最后一步，不要做其他事。`
}

/** 派工指令（Worker 会话的第一条 user 消息） */
export function buildInstruction(task: Task, cwd: string): string {
  return [
    `你是 AIDO 自动化 Worker，独立完成下面这个任务。工作目录是 ${cwd}，请在该目录内完成所有文件操作。`,
    '',
    `任务编号: ${task.identifier}`,
    `task_id（认领与提交必须用这个 opaque id）: ${task.id}`,
    `当前版本: ${task.version}`,
    `标题: ${task.title}`,
    '描述:',
    task.description === '' ? '（无描述）' : task.description,
    '',
    '执行规则：',
    '1. 先调用 taskboard_claim 认领（task_id 用上面的 opaque id，expected_version 用上面的当前版本）。',
    '2. 按「描述」实际完成工作。你可以使用 bash、read、write、edit 等全部工具。',
    '3. 完成并自检后，调用 taskboard_submit_review 提交验收，必须附 verification（验证证据）与 result_comment（给人类的简洁说明）。',
    '4. 无法完成时调用 taskboard_block 附上原因阻塞。',
    '',
    '注意：',
    '- 你的回合结束前必须已调用 taskboard_submit_review 或 taskboard_block 之一，这是硬性要求。',
    '- 文件写入等副作用必须真正执行完成后再报告，禁止先报告后执行。',
    '- 只有人类能在看板上验收，任务不会被你置为 done；不要修改任务标题与描述；不要认领其他任务。',
    '- 评论、verification、result_comment 一律用 Markdown 书写（看板按 Markdown 渲染）：',
    '  用小标题/列表/粗体/表格组织内容，命令与输出放进代码块；禁止纯文本大段落糊成一团。',
  ].join('\n')
}

/** agent 默认模型选择的最小读取面 */
interface ModelSelection { provider: string; model: string; reasoningEffort?: string }

interface AgentCtxEvents {
  on(event: string, fn: (...args: never[]) => unknown): void
}

/** WorkerAgentHandle：agents.create 返回的最小面 */
interface WorkerHandle {
  dispose(): void
  agent: WorkerAgentFace
}

/**
 * 创建自动派工调度器。每个 autoTick 周期扫描开启自动派工的工作区，为最旧的未认领 todo
 * 任务 spawn 一个真实 Worker 会话；同一时刻派工中的任务用 autoPending 去重，活跃 Worker
 * 数受 AUTO_MAX_PER_WORKSPACE 限制。Worker 结束后统一 dispose 并向 sessionView 登记结束。
 */
export function createScheduler(deps: {
  g: HostFace
  log: (m: string) => void
  logErr: (m: string) => void
  store: TaskStore
  syncWorkspaces(): void
  projectPath(projectId: string): string
  presets: PresetRegistry
  linker: SessionLinker
  sessionView: SessionView
  persist(): void
}): TaskScheduler {
  const { g, log, logErr, store, syncWorkspaces, projectPath, presets, linker, sessionView, persist } = deps
  const autoHandles = new Map<string, WorkerHandle>()
  const autoPending = new Set<string>()
  const agentsService = g.agents
  const presetsService = g.agentPresets

  /** 读取 Host 当前模型选择并归一化（provider/model 必填非空，reasoningEffort 可选）；无有效选择时返回 undefined */
  function currentModelSelection(): ModelSelection | undefined {
    const sel = g.agentDefaultModel?.currentSelection() ?? undefined
    if (sel === undefined || sel === null) return undefined
    const provider = typeof sel.provider === 'string' ? sel.provider.trim() : ''
    const model = typeof sel.model === 'string' ? sel.model.trim() : ''
    if (provider === '' || model === '') return undefined
    const out: ModelSelection = { provider, model }
    if (typeof sel.reasoningEffort === 'string' && sel.reasoningEffort.trim() !== '') out.reasoningEffort = sel.reasoningEffort
    return out
  }

  /** Worker 会话内钉住 Host 当前模型选择（装配期记 variables，请求期覆写 provider/model） */
  function installModelSelection(agentCtx: AgentCtxEvents, ref: { current: ModelSelection | undefined; assembled?: ModelSelection }): void {
    agentCtx.on('system-prompt/assemble', (...args: never[]) => {
      const next = args[2] as () => Promise<{ variables?: Record<string, unknown> } & Record<string, unknown>>
      const selected = ref.current
      return next().then((assembled) => {
        ref.assembled = selected
        if (selected === undefined) return assembled
        const vars = { ...assembled.variables, provider: selected.provider, model: selected.model }
        return { ...assembled, variables: vars }
      })
    })
    agentCtx.on('agent/request', (...args: never[]) => {
      const next = args[1] as () => Promise<Record<string, unknown>>
      return next().then((resolved) => {
        const selected = ref.assembled
        if (selected === undefined) return resolved
        const out = { ...resolved }
        delete out.reasoningEffort
        out.provider = selected.provider
        out.model = selected.model
        if (selected.reasoningEffort !== undefined) out.reasoningEffort = selected.reasoningEffort
        return out
      })
    })
  }

  function autoActiveCount(projectId: string): number {
    return store.tasks.filter((t) =>
      t.projectId === projectId && t.status === 'in_progress'
      && t.claimedBy !== null && t.claimedBy.startsWith(AUTO_CLAIM_PREFIX),
    ).length
  }

  /** 挑选本项目最旧的未认领 todo 任务（先到先派）；没有则返回 null */
  function autoEligibleTask(projectId: string): Task | null {
    const eligible = store.tasks.filter((t) => t.projectId === projectId && t.status === 'todo' && t.claimedBy === null)
    if (eligible.length === 0) return null
    return eligible.reduce((oldest, t) => (t.createdAt < oldest.createdAt ? t : oldest))
  }

  /** 执行模式优先级：任务 presetId > 项目 presetId > standard（resolve 校验失败再兜底） */
  function wantedPreset(task: Task): string {
    if (task.presetId !== undefined && task.presetId !== null && task.presetId !== '') return task.presetId
    try {
      const presetId = findProject(store, task.projectId).presetId
      if (typeof presetId === 'string' && presetId !== '') return presetId
    } catch {
      // 项目缺失时保持默认
    }
    return WORKER_PRESET
  }

  /** 确认任务仍处于本 auto 会话认领下的 in_progress（nudge 前防已被人类接管/改状态） */
  function findOwnedTask(taskId: string, sessionId: string): Task | null {
    return store.tasks.find((t) => t.id === taskId && t.status === 'in_progress' && t.claimedBy === sessionId) ?? null
  }

  /** 跑一轮 Worker 回合；回合结束仍未交验收则补一轮 nudge */
  async function runWorkerTurns(handle: WorkerHandle, task: Task, sessionId: string): Promise<void> {
    handle.agent.followup({
      id: uuid(), role: 'user',
      content: [{ type: 'text', text: buildInstruction(task, projectPath(task.projectId)) }],
      source: { kind: 'taskboard', taskId: task.id },
    })
    await handle.agent.whenIdle()
    if (findOwnedTask(task.id, sessionId) === null) return
    log(`taskboard: worker ended without review; nudging ${task.identifier}`)
    handle.agent.followup({
      id: uuid(), role: 'user',
      content: [{ type: 'text', text: buildNudge(task) }],
      source: { kind: 'taskboard', taskId: task.id },
    })
    await handle.agent.whenIdle()
  }

  /** 派工全流程：解析预设与模型 → spawn Worker 会话 → 跑回合 → 无论成败 dispose 并登记结束 */
  async function spawnWorker(task: Task): Promise<void> {
    const selection = currentModelSelection()
    if (selection === undefined || agentsService === undefined) {
      logErr(`taskboard: no host model selection or agents service available; skip worker for ${task.identifier}`)
      return
    }
    const cwd = projectPath(task.projectId)
    const presetId = await presets.resolveWorkerPreset(wantedPreset(task))
    const sessionId = AUTO_CLAIM_PREFIX + uuid()
    // DSH-10：派工即记下 Worker 会话 id（不 bump 版本，避免破坏 Worker 按 buildInstruction
    // 里版本号做的 CAS 认领；Worker 自己 claim 时也会经 agentClaim 记录同一 id）
    task.sessionId = sessionId
    persist()
    let handle: WorkerHandle
    try {
      handle = await agentsService.create({
        sessionId,
        meta: { cwd, agentPreset: presetId },
        agentOptions: { provider: selection.provider, model: selection.model },
        setup: async (agentCtx: AgentCtxEvents) => {
          if (presetsService !== undefined) await presetsService.mount(agentCtx, presetId)
          installModelSelection(agentCtx, { current: selection })
        },
      })
    } catch (e) {
      logErr(`taskboard: worker spawn failed ${messageOf(e)}`)
      return
    }
    autoHandles.set(task.id, handle)
    // DSH-10：会话按任务内容命名（user 源钉住标题）+ 挂进 cwd 对应的工作区分组；
    // 两者都只记日志不抛错，绝不影响派工主流程
    linker.nameWorkerSession(handle, task)
    linker.attachWorkerSession(sessionId, cwd)
    log(`taskboard: worker session created ${sessionId} for ${task.identifier} cwd=${cwd} preset=${presetId} on ${selection.provider}/${selection.model}`)
    try {
      await runWorkerTurns(handle, task, sessionId)
    } catch (e) {
      logErr(`taskboard: worker turn failed ${messageOf(e)}`)
    } finally {
      autoHandles.delete(task.id)
      try { handle.dispose() } catch (e) { logErr(`taskboard: worker dispose failed ${String(e)}`) }
      // DSH-15：dispose 会把会话从活动清单移除（浏览器随即删除侧栏条目）。登记结束后，
      // 看板轮询到 recentlyEnded() 即刷新浏览器会话基线，已结束会话立刻以冷会话身份
      // 回到侧栏工作区分组，而不是等页面重载。
      sessionView.noteEnded(sessionId)
    }
  }

  /** 单轮调度：只对开启自动派工且项目仍存在的生效；容量满或任务派工中（autoPending）则跳过 */
  function autoTick(): void {
    syncWorkspaces()
    presets.refresh()
    for (const projectId of Object.keys(store.automation)) {
      if (store.automation[projectId] !== true) continue
      const known = store.projects.some((p) => p.id === projectId)
      if (!known) continue
      if (autoActiveCount(projectId) >= AUTO_MAX_PER_WORKSPACE) continue
      const task = autoEligibleTask(projectId)
      if (task === null || autoPending.has(task.id)) continue
      autoPending.add(task.id)
      log(`taskboard: automation spawning worker for ${task.identifier} in ${projectPath(projectId)}`)
      spawnWorker(task).then(
        () => { autoPending.delete(task.id) },
        () => { autoPending.delete(task.id) },
      )
    }
  }

  /** 停止时回收全部活跃 Worker 会话（单个 dispose 失败只记日志，不阻断其余） */
  function disposeAll(): void {
    for (const handle of autoHandles.values()) {
      try { handle.dispose() } catch (e) { logErr(`taskboard: worker dispose failed ${String(e)}`) }
    }
    autoHandles.clear()
  }

  return { autoActiveCount, autoTick, disposeAll }
}

// ---- host（重）启动恢复：释放僵尸认领 ----
// Worker 会话随进程消亡，但任务侧 claimedBy 仍指向上一进程的 auto 会话，任务会永久卡死在
// in_progress（调度器只认领 todo 且未认领的任务，无人回收）。加载完成后调用本函数：把仍在
// in_progress 且 claimedBy 为 auto 前缀的任务释放回待认领并留系统评论；若该工作区自动派工
// 仍开启，下一个调度周期会重新接手。in_review 等已交验收的状态不受影响（claimedBy 已清空）。
export function releaseStaleAutoClaims(
  store: TaskStore,
  touch: (t: Task) => void,
  addComment: (t: Task, author: string, body: string, isSystem: boolean) => unknown,
  log: (m: string) => void,
): number {
  const stale = store.tasks.filter((t) =>
    t.status === 'in_progress'
    && typeof t.claimedBy === 'string' && t.claimedBy.startsWith(AUTO_CLAIM_PREFIX))
  for (const t of stale) {
    t.status = 'todo'
    t.claimedBy = null
    touch(t)
    addComment(t, 'taskboard:auto-recovery', '检测到主机（重）启动时 Worker 会话已不存在，自动释放回待认领；若该工作区自动派工开启，将被重新接手。', true)
    log(`taskboard: released stale auto claim on ${t.identifier} (worker session gone)`)
  }
  return stale.length
}
