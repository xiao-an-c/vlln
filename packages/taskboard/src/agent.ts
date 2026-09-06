// @vlln/dsh-plugin-taskboard agent 侧任务操作（模型工具的执行体）。
// 权威分离：模型只能 claim/comment/submit_review/block/release_claim + 规划助手专用的
// plan_acceptance（验收清单 upsert，DSH-49）与 accept/return（验收裁决，DSH-48）；全部走
// CAS 乐观版本（casTask：expected_version 不一致即 TASK_STALE_VERSION 要求重读），claim/
// submit_review/block/release_claim 只能操作自己认领的 in_progress 任务（TASK_FOREIGN_CLAIM）。
// DSH-14 返工：子任务是依赖项——claim/submit_review 在存在未完成依赖子任务时以
// TASK_BLOCKED_BY_SUBTASKS 拒绝（先执行子任务）。
// DSH-29：依赖语义扩展为「子任务 ∪ dependsOn 前置依赖」（guardDependencies 内统一分列报错），
// 本文件的闸门调用点无需改动即自动获得前置依赖拦截。
// DSH-51：放权任务（effectiveAcceptanceBy='planner'，含默认放权的子任务）交验进入 in_review 时，
// agentSubmitReview 经可选注入的 notifySubmittedForReview 回调触发规划助手自动验收回合（chat.ts
// 投递与降级）；回调缺失 = no-op，回调异常在此兜底吞掉——submit_review 路径绝不因通知抛错。
import { fail, str, version, field, newId } from './validate'
import { findTask } from './store'
import { ACCEPTANCE_CHECKLIST_KIND, ACCEPTANCE_CHECKLIST_TITLE, CHAT_SESSION_PREFIX } from './types'
import type { Comment, Task, TaskStore } from './types'
import type { TaskDomain } from './domain'

/** 未带 agent 身份执行工具时的兜底 actor */
const UNATTRIBUTED = 'agent:unattributed'

/**
 * agent 侧操作面（tools.ts 的任务板模型工具全部委托到这里）。
 * 返回值统一为 `{ task: publicTask(...) }` 形态，异常以带 code 的结构化错误抛出。
 */
export interface AgentOps {
  /** 从工具执行上下文提取 agent 身份（exec.agent.id），无上下文时归为 UNATTRIBUTED */
  toolActor(exec: Record<string, unknown> | undefined | null): string
  /** CAS 原语：读任务并校验 expected_version，不一致抛 TASK_STALE_VERSION */
  casTask(args: Record<string, unknown>): Task
  /** 认领 todo 任务 → in_progress（独占，已被认领抛 TASK_ALREADY_CLAIMED） */
  agentClaim(args: Record<string, unknown>, exec?: Record<string, unknown>): Record<string, unknown>
  /** 提交验收：in_progress → in_review，清空认领，verification 存 reviewResult、result 落评论；
   *  放权任务另触发规划助手自动验收回合（DSH-51，宿主侧后续动作，Worker 无感知） */
  agentSubmitReview(args: Record<string, unknown>, exec?: Record<string, unknown>): Record<string, unknown>
  /** 阻塞：in_progress → blocked，清空认领并留系统评论 */
  agentBlock(args: Record<string, unknown>, exec?: Record<string, unknown>): Record<string, unknown>
  /** 释放认领：in_progress → todo，清空认领并留系统评论 */
  agentRelease(args: Record<string, unknown>, exec?: Record<string, unknown>): Record<string, unknown>
  /** 追加评论（不迁移状态，仅 bump 版本） */
  agentComment(args: Record<string, unknown>, exec?: Record<string, unknown>): Record<string, unknown>
  /** 验收清单 upsert（DSH-49，仅规划助手会话）：同任务同类评论只保留最新一份，原位替换不刷屏 */
  agentPlanAcceptance(args: Record<string, unknown>, exec?: Record<string, unknown>): Record<string, unknown>
  /** 验收通过（DSH-48，仅规划助手会话 + 已放权任务）：in_review → done，裁决评论落普通评论 */
  agentAccept(args: Record<string, unknown>, exec?: Record<string, unknown>): Record<string, unknown>
  /** 验收打回（DSH-48，仅规划助手会话 + 已放权任务）：in_review → todo 返工，缺陷评论落普通评论 */
  agentReturn(args: Record<string, unknown>, exec?: Record<string, unknown>): Record<string, unknown>
}

/** 构建各任务板模型工具共用的执行体（闭包持有 store/domain，写后统一 persist） */
export function createAgentOps({ store, persist, domain, notifySubmittedForReview, logErr }: {
  store: TaskStore
  persist: () => void
  domain: TaskDomain
  /** DSH-51：放权任务交验后的规划助手验收回合投递回调（可选；index.ts 注入 chat 能力，缺失 = no-op） */
  notifySubmittedForReview?: (task: Task) => void
  /** DSH-51：投递兜底日志（可选；回调异常时记一条，任务已安全落在 in_review） */
  logErr?: (m: string) => void
}): AgentOps {
  // ---- agent-side operations ----
  function toolActor(exec: Record<string, unknown> | undefined | null): string {
    const agent = exec?.agent
    return agent === undefined || agent === null ? UNATTRIBUTED : String((agent as { id?: unknown }).id)
  }
  function casTask(args: Record<string, unknown>): Task {
    const task = findTask(store, str(field(args, 'taskId', 'task_id'), 'task_id', 64))
    const expected = version(field(args, 'expectedVersion', 'expected_version'))
    if (task.version !== expected) {
      fail('TASK_STALE_VERSION', `${task.identifier} moved on (current version ${task.version}); reread with taskboard_get and reconcile, do not blind-retry`)
    }
    return task
  }
  /** 校验「任务处于 in_progress 且由本 actor 认领」，不满足即抛结构化错误 */
  function requireOwnInProgress(task: Task, actor: string, verb: string): void {
    if (task.status !== 'in_progress') {
      fail('TASK_INVALID_TRANSITION', `${verb} requires an in_progress task; ${task.identifier} is ${task.status}`)
    }
    if (task.claimedBy !== actor) {
      fail('TASK_FOREIGN_CLAIM', `${task.identifier} is claimed by ${String(task.claimedBy)}, not by you`)
    }
  }

  function agentClaim(args: Record<string, unknown>, exec?: Record<string, unknown>) {
    const actor = toolActor(exec)
    const task = casTask(args)
    if (task.status !== 'todo') fail('TASK_INVALID_TRANSITION', `only todo tasks can be claimed; ${task.identifier} is ${task.status}`)
    if (task.claimedBy !== null) fail('TASK_ALREADY_CLAIMED', `${task.identifier} is already claimed by ${task.claimedBy}`)
    // DSH-14 返工：子任务是依赖项——未完成依赖子任务时拒绝认领（先执行子任务）
    domain.guardDependencies(task, '认领')
    task.status = 'in_progress'
    task.claimedBy = actor
    // DSH-10：记录认领会话 id（详情抽屉「打开会话」入口）；claimedBy 在交验收后清空，此字段保留
    if (actor !== UNATTRIBUTED) task.sessionId = actor
    domain.touch(task)
    persist()
    return { task: domain.publicTask(task), claim: { taskId: task.id, owner: actor } }
  }

  function agentSubmitReview(args: Record<string, unknown>, exec?: Record<string, unknown>) {
    const actor = toolActor(exec)
    const task = casTask(args)
    const verification = str(args.verification, 'verification', 20000)
    const result = str(field(args, 'resultComment', 'result_comment'), 'result_comment', 20000)
    requireOwnInProgress(task, actor, 'submit_review')
    // DSH-14 返工：依赖未全部解除（done/canceled）时主任务不能提交验收
    domain.guardDependencies(task, '提交验收')
    task.status = 'in_review'
    task.reviewResult = verification
    task.claimedBy = null
    domain.addComment(task, actor, result, false)
    domain.touch(task)
    persist()
    // DSH-51：放权任务（含默认放权的子任务）交验即自动触发规划助手验收回合——宿主侧后续动作，
    // Worker 侧入参/行为不变；回调缺失 = no-op，回调内部已降级不抛，这里再兜一层 try/catch，
    // 保证 submit_review 路径绝不因通知失败而抛错（降级红线）
    if (domain.effectiveAcceptanceBy(task).effective === 'planner') {
      try {
        notifySubmittedForReview?.(task)
      } catch (e) {
        logErr?.(`taskboard: review-turn notify failed for ${task.identifier}: ${String(e)}; task stays in_review for human acceptance`)
      }
    }
    return { task: domain.publicTask(task) }
  }

  function agentBlock(args: Record<string, unknown>, exec?: Record<string, unknown>) {
    const actor = toolActor(exec)
    const task = casTask(args)
    const reason = str(args.reason, 'reason', 2000)
    requireOwnInProgress(task, actor, 'block')
    task.status = 'blocked'
    task.claimedBy = null
    domain.addComment(task, actor, `Blocked: ${reason}`, true)
    domain.touch(task)
    persist()
    return { task: domain.publicTask(task) }
  }

  function agentRelease(args: Record<string, unknown>, exec?: Record<string, unknown>) {
    const actor = toolActor(exec)
    const task = casTask(args)
    const reason = str(args.reason, 'reason', 2000)
    requireOwnInProgress(task, actor, 'release')
    task.status = 'todo'
    task.claimedBy = null
    domain.addComment(task, actor, `Claim released: ${reason}`, true)
    domain.touch(task)
    persist()
    return { task: domain.publicTask(task) }
  }

  function agentComment(args: Record<string, unknown>, exec?: Record<string, unknown>) {
    const actor = toolActor(exec)
    const task = casTask(args)
    const body = str(args.body, 'body', 20000)
    domain.addComment(task, actor, body, false)
    domain.touch(task)
    persist()
    return { task: domain.publicTask(task) }
  }

  /**
   * 验收清单 upsert（DSH-49，规划助手专用）：对任务写「📋 验收清单」评论，同一任务上同类
   * 评论只保留最新一份——已有则原位替换正文（id/位置/创建时间不变，不新增行、不刷屏），
   * 没有则追加。评论的 CAS 语义与 agentComment 同款（expected_version + touch + persist）。
   * 守卫：仅规划助手会话可调——调用者会话 id 必须带 CHAT_SESSION_PREFIX 前缀（chat.ts
   * 创建规划会话的统一前缀），Worker 会话（taskboard-auto-*）与未署名调用一律拒 TASK_FORBIDDEN；
   * 授权守卫放在 CAS 与入参校验之前（先鉴权后办事）。
   */
  function agentPlanAcceptance(args: Record<string, unknown>, exec?: Record<string, unknown>) {
    const actor = toolActor(exec)
    if (!actor.startsWith(CHAT_SESSION_PREFIX)) {
      fail('TASK_FORBIDDEN', 'taskboard_plan_acceptance is restricted to AI工作面板 planning assistant sessions')
    }
    const task = casTask(args)
    // 长度上限与既有评论一致（str 20000）；空/纯空白 checklist 走 str 的 TASK_INVALID_INPUT
    const checklist = str(args.checklist, 'checklist', 20000)
    // 展示标题固定写进正文首行（client 按普通 Markdown 评论渲染，零改动）；识别只认 kind
    const body = `## ${ACCEPTANCE_CHECKLIST_TITLE}\n\n${checklist}`
    // upsert：取该任务上 kind 匹配的最新一条（遍历取末位，防御存量脏数据出现多条）
    let existing: Comment | undefined
    for (const c of store.comments) {
      if (c.taskId === task.id && c.kind === ACCEPTANCE_CHECKLIST_KIND) existing = c
    }
    let updated = false
    if (existing !== undefined) {
      existing.body = body
      existing.author = actor // 最后写入者署名（规划会话可新建，会话轮换后清单归新会话名下）
      updated = true
    } else {
      const comment: Comment = {
        id: newId('comment'), taskId: task.id, author: actor, body,
        system: false, at: new Date().toISOString(), kind: ACCEPTANCE_CHECKLIST_KIND,
      }
      store.comments.push(comment)
    }
    domain.touch(task)
    persist()
    return { task: domain.publicTask(task), checklist: { kind: ACCEPTANCE_CHECKLIST_KIND, updated } }
  }

  /**
   * 验收裁决共用体（DSH-48）：taskboard_accept（in_review → done）与 taskboard_return
   * （in_review → todo 打回返工）的执行体，三重守卫任一不过即拒且零副作用：
   * ① 身份——调用者会话 id 必须带 CHAT_SESSION_PREFIX 前缀（chat.ts 创建规划会话的统一
   *    前缀；exec.agent.id 即 DSH 会话 id，与 agentPlanAcceptance 复用同一获取机制），
   *    Worker 会话与未署名调用一律拒 TASK_FORBIDDEN（先鉴权后办事）；
   * ② 放权——import 复用 domain.effectiveAcceptanceBy（DSH-47 三级解析，不复制实现），
   *    有效验收人不是 planner 拒 TASK_FORBIDDEN，消息指引「请人类先在看板详情放权」；
   *    未放权时人类在对话里点名验收同样不放行（不做一次性授权）；
   * ③ 状态 + CAS——casTask 校验 expected_version（不符拒 TASK_STALE_VERSION），任务必须
   *    处于 in_review（否则 TASK_INVALID_TRANSITION）。
   * comment 必填（accept = 对照验收清单逐项核对的结论 + 证据引用；return = 具体缺陷：
   * 哪一步清单没过、期望 vs 实际），以助手身份落普通评论（system=false，非系统评论）。
   * 迁移语义与人类 HUMAN_ACTIONS 的 accept / return_todo 对齐：清空认领，不动其他字段；
   * 无 cascade——只逐任务裁决，主任务收尾仍归人类。打回后任务回 todo，返工派工由既有
   * 自动派工调度器按现状处理（sessionId 保留/续聊机制已存在，这里不新做）。
   */
  function agentVerdict(args: Record<string, unknown>, exec: Record<string, unknown> | undefined, verb: 'accept' | 'return') {
    const actor = toolActor(exec)
    if (!actor.startsWith(CHAT_SESSION_PREFIX)) {
      fail('TASK_FORBIDDEN', 'taskboard_accept / taskboard_return are restricted to AI工作面板 planning assistant sessions')
    }
    const task = casTask(args)
    if (domain.effectiveAcceptanceBy(task).effective !== 'planner') {
      fail('TASK_FORBIDDEN', `${task.identifier} 的验收权在人类手里：请人类先在看板详情放权（验收权放权给规划助手），助手才能验收裁决`)
    }
    const comment = str(args.comment, 'comment', 20000)
    if (task.status !== 'in_review') {
      fail('TASK_INVALID_TRANSITION', `${verb} requires an in_review task; ${task.identifier} is ${task.status}`)
    }
    task.status = verb === 'accept' ? 'done' : 'todo'
    task.claimedBy = null
    domain.addComment(task, actor, comment, false)
    domain.touch(task)
    persist()
    return { task: domain.publicTask(task) }
  }

  /** 验收通过（in_review → done）：见 agentVerdict 的守卫与落库语义 */
  function agentAccept(args: Record<string, unknown>, exec?: Record<string, unknown>) {
    return agentVerdict(args, exec, 'accept')
  }

  /** 验收打回（in_review → todo 返工）：见 agentVerdict 的守卫与落库语义 */
  function agentReturn(args: Record<string, unknown>, exec?: Record<string, unknown>) {
    return agentVerdict(args, exec, 'return')
  }

  return { toolActor, casTask, agentClaim, agentSubmitReview, agentBlock, agentRelease, agentComment, agentPlanAcceptance, agentAccept, agentReturn }
}
