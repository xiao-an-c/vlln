// @vlln/dsh-plugin-taskboard agent 侧任务操作（模型工具的执行体）。
// 权威分离：模型只能 claim/comment/submit_review/block/release_claim；全部走 CAS 乐观版本
// （casTask：expected_version 不一致即 TASK_STALE_VERSION 要求重读），且只能操作自己认领的
// in_progress 任务（TASK_FOREIGN_CLAIM）。DSH-14 返工：子任务是依赖项——claim/submit_review
// 在存在未完成依赖子任务时以 TASK_BLOCKED_BY_SUBTASKS 拒绝（先执行子任务）。
import { fail, str, version, field } from './validate'
import { findTask } from './store'
import type { Task, TaskStore } from './types'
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
  /** 提交验收：in_progress → in_review，清空认领，verification 存 reviewResult、result 落评论 */
  agentSubmitReview(args: Record<string, unknown>, exec?: Record<string, unknown>): Record<string, unknown>
  /** 阻塞：in_progress → blocked，清空认领并留系统评论 */
  agentBlock(args: Record<string, unknown>, exec?: Record<string, unknown>): Record<string, unknown>
  /** 释放认领：in_progress → todo，清空认领并留系统评论 */
  agentRelease(args: Record<string, unknown>, exec?: Record<string, unknown>): Record<string, unknown>
  /** 追加评论（不迁移状态，仅 bump 版本） */
  agentComment(args: Record<string, unknown>, exec?: Record<string, unknown>): Record<string, unknown>
}

/** 构建各任务板模型工具共用的执行体（闭包持有 store/domain，写后统一 persist） */
export function createAgentOps({ store, persist, domain }: { store: TaskStore; persist: () => void; domain: TaskDomain }): AgentOps {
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

  return { toolActor, casTask, agentClaim, agentSubmitReview, agentBlock, agentRelease, agentComment }
}
