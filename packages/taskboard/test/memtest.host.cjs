// AI工作面板 taskboard host half — RPC + domain smoke test (refactored code, no DSH runtime needed).
''/*
 * 用法：node test/memtest.host.cjs
 * Host half 冒烟测试（RPC 栅栏 + 任务域 + agent 操作）：先用 esbuild 把 src 的
 * rpc/domain/agent 打成临时 CJS，再对真实代码跑断言。无需 DSH 运行时。
 * DSH-43 整链行为证据：maxConcurrent=1 + 主任务一键批准含 2 个并行子任务——级联批准成功 +
 * 真实调度器（createScheduler）每轮至多 1 个派工、主任务按依赖序最后派（client 侧 toast
 * 容量告警在 memtest.client.cjs 的 DSH-43 段用真实构建产物断言）。
 *
 * 依赖：PATH 里有 esbuild（构建脚本同款解析顺序）。
 */
const fs = require('fs')
const path = require('path')
'use strict'
const assert = require('assert')
const { EventEmitter } = require('events')
const { spawnSync } = require('child_process')
const os = require('os')

function resolveEsbuild() {
  const probe = spawnSync('esbuild', ['--version'], { encoding: 'utf8' })
  if (probe.status === 0) return 'esbuild'
  for (const p of [
    process.env.DSH_CHECKOUT && join(process.env.DSH_CHECKOUT, 'node_modules/.bin/esbuild'),
    '/tmp/dsh-0808/node_modules/.bin/esbuild',
  ]) {
    if (p && existsSync(p)) return p
  }
  throw new Error('esbuild 不可用：安装 esbuild 或设置 DSH_CHECKOUT')
}

function bundleToTmp(entry, outfile) {
  const pkg = path.join(__dirname, '..')
  const res = spawnSync(resolveEsbuild(), [
    path.join(pkg, 'src', entry), '--bundle', '--format=cjs', '--platform=node',
    '--target=node20', '--external:@deepseek-ai/*', `--outfile=${outfile}`,
  ], { encoding: 'utf8' })
  if (res.status !== 0) throw new Error(`esbuild ${entry} 失败：${res.stderr}`)
  return outfile
}

const tmpdir = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-host-test-'))
const OUT = { rpc: bundleToTmp('rpc.ts', path.join(tmpdir, 'host-rpc.cjs')), domain: bundleToTmp('domain.ts', path.join(tmpdir, 'host-domain.cjs')), agent: bundleToTmp('agent.ts', path.join(tmpdir, 'host-agent.cjs')), sessionview: bundleToTmp('sessionview.ts', path.join(tmpdir, 'host-sessionview.cjs')), auto: bundleToTmp('auto.ts', path.join(tmpdir, 'host-auto.cjs')), store: bundleToTmp('store.ts', path.join(tmpdir, 'host-store.cjs')), chat: bundleToTmp('chat.ts', path.join(tmpdir, 'host-chat.cjs')), planner: bundleToTmp('planner.ts', path.join(tmpdir, 'host-planner.cjs')), tools: bundleToTmp('tools.ts', path.join(tmpdir, 'host-tools.cjs')) }
const { createRpcHandler } = require(OUT.rpc)
const { createSessionView, shapeTranscript } = require(OUT.sessionview)

// ---- fixtures: minimal TaskStore + presets registry ----
const store = {
  projects: [{ id: 'ws-1', key: 'DSH', name: 'dsh', path: '/tmp/dsh', workspaceId: '1', categories: [], createdAt: '2026-08-28T00:00:00.000Z' }],
  tasks: [],
  comments: [],
  seq: { DSH: 0 },
  automation: {},
}
const presets = { defaultId: 'standard', known: () => true, list: () => [], refresh() {} }
const domain = require(OUT.domain).createDomain({
  store,
  persist() {},
  presets,
})

// ---- DSH-15：会话查看层 fixtures（假活动会话服务 + 假持久化）----
const LIVE_SESSION = 'taskboard-auto-live'
const GONE_SESSION = 'taskboard-auto-gone'   // 持久化有 cwd → 主界面可打开
const LEGACY_SESSION = 'taskboard-auto-legacy' // 持久化无 cwd → 只能回放
const MISSING_SESSION = 'taskboard-auto-missing' // 哪都没有
const INJECTED_SERVICES = {
  sessions: { list: () => [{ id: LIVE_SESSION }] },
  sessionPersistence: {
    list: async () => [
      { id: GONE_SESSION, cwd: '/tmp/dsh' },
      { id: LEGACY_SESSION },
    ],
    inspect: async (id) => {
      if (id === MISSING_SESSION) throw new Error(`session "${id}" not found`)
      return {
        meta: { id, cwd: id === GONE_SESSION ? '/tmp/dsh' : undefined },
        events: [
          { type: 'session/title', seq: 3, data: { title: 'DSH-15 fix' } },
          { type: 'user/message', seq: 8, data: { id: 'm1', role: 'user', content: [{ type: 'text', text: '你是 Taskboard 自动化 Worker' }] } },
          { type: 'assistant/message', seq: 30, data: { turn: 1, step: 1, message: { role: 'assistant', content: [
            { type: 'reasoning', text: 'thinking…' },
            { type: 'tool-call', id: 'c1', name: 'taskboard_claim', arguments: '{"task_id":"t1"}' },
            { type: 'text', text: '开始认领任务' },
          ] } } },
          { type: 'tool/call', seq: 31, data: { turn: 1, step: 1, callId: 'c1', name: 'taskboard_claim', arguments: '{"task_id":"t1"}' } },
          { type: 'tool/result', seq: 32, data: { turn: 1, step: 1, message: { source: { kind: 'tool', callId: 'c1' }, content: [
            { type: 'tool-result', toolCallId: 'c1', content: [{ type: 'text', text: '{"task":{"id":"t1"}}' }] },
          ] } } },
          { type: 'assistant/chunk', seq: 33, data: { text: 'noise' } },
        ],
      }
    },
  },
}
// Cordis 契约回归（线上事故）：真实运行时对「未声明 inject」的服务做属性访问会抛
// `cannot get property "X" without inject`；已声明 inject 的服务属性访问合法，且一切服务
// 都可经 ctx.get(key) 读取。本 double 忠实模拟该契约——sessionview 若改回 g.sessions
// 属性访问（sessions 不在下方 inject 清单），下方 isLive 等断言会当场失败。
const DECLARED_INJECT = new Set([
  'timer', 'agents', 'agentDefaultModel', 'sandboxPolicy', 'workspaceRegistry', 'agentPresets',
  'sessionPersistence', 'sessionTitle', 'webServer', 'tools',
])
const hostG = new Proxy({}, {
  get(_target, prop) {
    if (typeof prop !== 'string') return undefined
    if (prop === 'get') return (key) => INJECTED_SERVICES[key]
    if (prop in INJECTED_SERVICES && !DECLARED_INJECT.has(prop)) {
      throw new Error(`cannot get property "${prop}" without inject`)
    }
    return INJECTED_SERVICES[prop]
  },
})
const sessionView = createSessionView({ g: hostG, logErr: () => {}, store })
const scheduler = { autoActiveCount: () => 0, autoTick() {}, disposeAll() {} }
const handler = createRpcHandler({
  loaded: Promise.resolve(),
  store,
  persist() {},
  syncWorkspaces() {},
  domain,
  scheduler,
  presets,
  sessionView,
})

// ---- minimal req/res doubles ----
function makeReq(body, headers = { host: '127.0.0.1:3080', origin: 'http://127.0.0.1:3080' }) {
  const req = new EventEmitter()
  req.method = 'POST'
  req.headers = headers
  req.destroy = () => {}
  process.nextTick(() => {
    req.emit('data', Buffer.from(JSON.stringify(body)))
    req.emit('end')
  })
  return req
}
function makeRes() {
  const res = { statusCode: 0, headers: {}, body: null, setHeader(k, v) { this.headers[k] = v }, end(payload) { this.body = payload } }
  return res
}
async function rpc(method, args) {
  const res = makeRes()
  await handler(makeReq({ method, args }), res)
  return { status: res.statusCode, body: JSON.parse(res.body) }
}

;(async () => {
  const results = []
  const check = (name, cond) => { results.push(cond); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`) }

  // 创建（带新分类）
  let r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '  重构任务  ', description: 'desc', newCategory: '后端', priority: 'high', startStatus: 'todo' })
  check('创建任务成功 v1（trim 标题）', r.body.ok === true && r.body.data.task.version === 1 && r.body.data.task.title === '重构任务')
  const taskId = r.body.data.task.id
  check('新分类已建', r.body.data.categories.some((c) => c.name === '后端'))

  // 快照
  r = await rpc('taskboard.snapshot', {})
  check('快照返回项目与任务', r.body.ok === true && r.body.data.projects.length === 1 && r.body.data.tasks.length === 1 && r.body.data.statuses.length === 7)

  // CAS：旧版本更新被拒
  r = await rpc('taskboard.task.update', { taskId, version: 99, title: 'stale' })
  check('CAS 旧版本更新被拒 TASK_STALE_VERSION', r.body.ok === false && r.body.code === 'TASK_STALE_VERSION')

  // 正确版本更新
  r = await rpc('taskboard.task.update', { taskId, version: 1, priority: 'urgent', categoryId: null, presetId: 'standard' })
  check('CAS 命中更新成功 v2', r.body.ok === true && r.body.data.task.version === 2 && r.body.data.task.priority === 'urgent')

  // 空更新被拒
  r = await rpc('taskboard.task.update', { taskId, version: 2 })
  check('无字段更新被拒 TASK_INVALID_INPUT', r.body.ok === false && r.body.code === 'TASK_INVALID_INPUT')

  // 人类权威迁移
  r = await rpc('taskboard.task.transition', { taskId, version: 2, action: 'cancel', reason: '不需要了' })
  check('cancel 迁移成功 + 系统评论', r.body.ok === true && r.body.data.task.status === 'canceled')
  r = await rpc('taskboard.task', { taskId })
  check('迁移原因作为系统评论落库', r.body.data.comments.some((c) => c.system === true && c.body.includes('不需要了')))

  // 非法迁移
  r = await rpc('taskboard.task.transition', { taskId, version: 3, action: 'approve' })
  check('canceled 不能 approve', r.body.ok === false && r.body.code === 'TASK_INVALID_TRANSITION')

  // reopen → 评论 → 删除
  await rpc('taskboard.task.transition', { taskId, version: 3, action: 'reopen' })
  r = await rpc('taskboard.task.comment', { taskId, version: 4, body: '重新跟进' })
  check('人工评论成功 v5', r.body.ok === true && r.body.data.task.version === 5)
  r = await rpc('taskboard.task.delete', { taskId, version: 5 })
  check('删除任务成功（含评论清理）', r.body.ok === true && r.body.data.deleted === true && r.body.data.removedComments === 2)
  check('store 内任务与评论已清空', store.tasks.length === 0 && store.comments.length === 0)

  // agent 侧操作（模型工具执行体）
  const agentOps = require(OUT.agent).createAgentOps({ store, persist() {}, domain })
  r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: 'agent 任务', startStatus: 'todo' })
  const t2 = r.body.data.task
  const claim = agentOps.agentClaim({ task_id: t2.id, expected_version: t2.version }, { agent: { id: 'taskboard-auto-x' } })
  check('agent 认领成功并记 sessionId', claim.task.status === 'in_progress' && claim.task.claimedBy === 'taskboard-auto-x' && claim.task.sessionId === 'taskboard-auto-x')
  let threw = 'no'
  try { agentOps.agentClaim({ task_id: t2.id, expected_version: 2 }, { agent: { id: 'taskboard-auto-y' } }) } catch (e) { threw = e.code }
  check('重复认领被拒（in_progress 非法迁移）', threw === 'TASK_INVALID_TRANSITION')
  threw = 'no'
  try {
    // 构造「todo 但已有 claimedBy」的防御分支 → TASK_ALREADY_CLAIMED
    const ghost = { id: 'task-ghost', identifier: 'DSH-G', projectId: 'ws-1', title: 'ghost', description: '', status: 'todo', priority: 'medium', labels: [], version: 1, claimedBy: 'someone', reviewResult: '', createdAt: '2026-08-28T00:00:00.000Z', updatedAt: '2026-08-28T00:00:00.000Z', categoryId: null, presetId: null }
    store.tasks.push(ghost)
    agentOps.agentClaim({ task_id: 'task-ghost', expected_version: 1 }, { agent: { id: 'taskboard-auto-y' } })
  } catch (e) { threw = e.code }
  check('已认领 todo 被拒 TASK_ALREADY_CLAIMED', threw === 'TASK_ALREADY_CLAIMED')
  threw = 'no'
  try { agentOps.agentSubmitReview({ task_id: t2.id, expected_version: 2, verification: 'v', result_comment: 'done' }, { agent: { id: 'taskboard-auto-other' } }) } catch (e) { threw = e.code }
  check('他人操作被拒 TASK_FOREIGN_CLAIM', threw === 'TASK_FOREIGN_CLAIM')
  const review = agentOps.agentSubmitReview({ task_id: t2.id, expected_version: 2, verification: '证据', result_comment: '完成' }, { agent: { id: 'taskboard-auto-x' } })
  check('交验收成功 in_review + 清认领', review.task.status === 'in_review' && review.task.claimedBy === null && review.task.reviewResult === '证据')

  // ---- DSH-14 任务关联（子任务 ↔ 主任务，Obsidian 式双向链接）----
  r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '主任务：打通登录链路' })
  const parentTask = r.body.data.task
  r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '子任务A', parentTaskId: parentTask.id })
  check('创建时直接关联主任务', r.body.ok === true && r.body.data.task.parentTaskId === parentTask.id)
  const childA = r.body.data.task
  r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '孙任务', parentTaskId: childA.id })
  const grand = r.body.data.task
  check('嵌套关联（孙任务挂子任务）', r.body.ok === true && r.body.data.task.parentTaskId === childA.id)

  r = await rpc('taskboard.task', { taskId: parentTask.id })
  check('详情：主任务列出子任务（正向）', r.body.ok === true && r.body.data.parent === null
    && r.body.data.subtasks.length === 1 && r.body.data.subtasks[0].id === childA.id)
  r = await rpc('taskboard.task', { taskId: childA.id })
  check('详情：子任务反向发现主任务', r.body.data.parent !== null && r.body.data.parent.id === parentTask.id)
  check('详情：关联视图含编号/标题/状态', r.body.data.parent.identifier === parentTask.identifier
    && r.body.data.parent.title === parentTask.title && typeof r.body.data.subtasks[0].status === 'string')

  r = await rpc('taskboard.snapshot', {})
  const snapChild = r.body.data.tasks.find((t) => t.id === childA.id)
  check('快照任务带 parentTaskId 字段', snapChild !== undefined && snapChild.parentTaskId === parentTask.id)

  // 非法关联：自环 / 成环 / 跨项目
  r = await rpc('taskboard.task.update', { taskId: parentTask.id, version: parentTask.version, parentTaskId: parentTask.id })
  check('把自己设为主任务被拒 TASK_CYCLE', r.body.ok === false && r.body.code === 'TASK_CYCLE')
  r = await rpc('taskboard.task.update', { taskId: parentTask.id, version: parentTask.version, parentTaskId: grand.id })
  check('挂到自己后代（成环）被拒 TASK_CYCLE', r.body.ok === false && r.body.code === 'TASK_CYCLE')
  store.projects.push({ id: 'ws-2', key: 'OTHER', name: 'other', path: '/tmp/other', workspaceId: '2', categories: [], createdAt: '2026-08-28T00:00:00.000Z' })
  store.seq.OTHER = 0
  r = await rpc('taskboard.task.create', { projectId: 'ws-2', title: '别家任务' })
  const foreign = r.body.data.task
  r = await rpc('taskboard.task.update', { taskId: childA.id, version: childA.version, parentTaskId: foreign.id })
  check('跨项目关联被拒 TASK_INVALID_INPUT', r.body.ok === false && r.body.code === 'TASK_INVALID_INPUT')

  // 就地改挂 / 解除关联
  r = await rpc('taskboard.task.update', { taskId: grand.id, version: grand.version, parentTaskId: null })
  check('解除关联 → 顶层任务', r.body.ok === true && r.body.data.task.parentTaskId === null)
  const grandV2 = r.body.data.task.version
  r = await rpc('taskboard.task.update', { taskId: grand.id, version: grandV2, parentTaskId: parentTask.id })
  check('改挂到另一主任务', r.body.ok === true && r.body.data.task.parentTaskId === parentTask.id)

  // list parent_id 过滤（模型工具 taskboard_list 的执行体）
  let listed = domain.listTasks({ project_id: 'ws-1', parent_id: parentTask.id })
  check('list parent_id 过滤出子任务', listed.total === 2 && listed.tasks.every((t) => t.parentTaskId === parentTask.id))
  listed = domain.listTasks({ project_id: 'ws-1', parent_id: 'none' })
  check("list parent_id='none' 只看顶层任务", listed.tasks.length > 0 && listed.tasks.every((t) => t.parentTaskId == null)
    && listed.tasks.some((t) => t.id === parentTask.id))

  // 删除主任务 → 子任务自动解除关联（不级联删除）
  r = await rpc('taskboard.task.delete', { taskId: parentTask.id, version: parentTask.version })
  check('删除主任务成功', r.body.ok === true && r.body.data.deleted === true)
  check('子任务自动解除关联（回到顶层，任务保留）', store.tasks.find((t) => t.id === childA.id)?.parentTaskId === null
    && store.tasks.find((t) => t.id === grand.id)?.parentTaskId === null)

  // ---- DSH-14 返工：依赖序（子任务是依赖项，先执行子任务）----
  // 依赖解除判定：done = 依赖已交付；canceled = 人类取消依赖；其余状态阻塞主任务的认领/提交验收/派工
  r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '主任务：依赖序验证', startStatus: 'todo' })
  const depParent = r.body.data.task
  r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '依赖B（先建，已完成）', startStatus: 'todo', parentTaskId: depParent.id })
  const depDone = r.body.data.task
  r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '依赖A（后建，未完成）', startStatus: 'todo', parentTaskId: depParent.id })
  const depOpen = r.body.data.task
  store.tasks.find((t) => t.id === depDone.id).status = 'done' // fixture：直接置 done（真实路径走人工验收）

  r = await rpc('taskboard.snapshot', {})
  const snapDep = r.body.data.tasks.find((t) => t.id === depParent.id)
  check('快照携带依赖进度 subtaskTotal/Done/Open', snapDep.subtaskTotal === 2 && snapDep.subtaskDone === 1 && snapDep.subtaskOpen === 1)
  check('子任务自身依赖进度为 0', r.body.data.tasks.find((t) => t.id === depOpen.id).subtaskOpen === 0)

  r = await rpc('taskboard.task', { taskId: depParent.id })
  check('详情：子任务按依赖序排列（未完成排前）', r.body.data.subtasks.length === 2 && r.body.data.subtasks[0].id === depOpen.id && r.body.data.subtasks[1].id === depDone.id)

  let depErr = 'no'
  try { agentOps.agentClaim({ task_id: depParent.id, expected_version: depParent.version }, { agent: { id: 'taskboard-auto-dep' } }) } catch (e) { depErr = e }
  check('依赖未完成时认领被拒 TASK_BLOCKED_BY_SUBTASKS', depErr.code === 'TASK_BLOCKED_BY_SUBTASKS' && depErr.message.includes(depOpen.identifier))
  check('认领被拒不消耗乐观版本', store.tasks.find((t) => t.id === depParent.id).version === depParent.version)

  store.tasks.find((t) => t.id === depOpen.id).status = 'canceled' // 人类取消该依赖
  const depClaim = agentOps.agentClaim({ task_id: depParent.id, expected_version: depParent.version }, { agent: { id: 'taskboard-auto-dep' } })
  check('依赖全部解除（done/canceled）后认领成功', depClaim.task.status === 'in_progress' && depClaim.task.claimedBy === 'taskboard-auto-dep')
  const depSubmit = agentOps.agentSubmitReview({ task_id: depParent.id, expected_version: depClaim.task.version, verification: '证据', result_comment: '完成' }, { agent: { id: 'taskboard-auto-dep' } })
  check('无未完成依赖时提交验收成功', depSubmit.task.status === 'in_review')

  r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '依赖C（提交前新增）', startStatus: 'todo', parentTaskId: depParent.id })
  const depLate = r.body.data.task
  store.tasks.find((t) => t.id === depParent.id).status = 'in_progress' // fixture：人类把验收退回进行中
  store.tasks.find((t) => t.id === depParent.id).claimedBy = 'taskboard-auto-dep' // fixture：认领同步还原（submit 已清空）
  depErr = 'no'
  try { agentOps.agentSubmitReview({ task_id: depParent.id, expected_version: depSubmit.task.version, verification: '证据', result_comment: '完成' }, { agent: { id: 'taskboard-auto-dep' } }) } catch (e) { depErr = e }
  check('新增未完成依赖后提交验收被拒 TASK_BLOCKED_BY_SUBTASKS', depErr.code === 'TASK_BLOCKED_BY_SUBTASKS')
  store.tasks.find((t) => t.id === depLate.id).status = 'in_review' // fixture：退出派工候选池，保证后续断言确定性

  // 自动派工依赖序：pickAutoEligibleTask 跳过有未完成依赖的主任务
  const { pickAutoEligibleTask, buildInstruction, buildLinksSection, createScheduler, buildReworkInstruction, collectReviewFeedback } = require(OUT.auto)
  const fixtureTask = (id, identifier, createdAt, extra = {}) => ({
    id, identifier, projectId: 'ws-1', title: `t-${identifier}`, description: '', status: 'todo', priority: 'medium',
    labels: [], version: 1, claimedBy: null, reviewResult: '', createdAt, updatedAt: createdAt,
    categoryId: null, presetId: null, sessionId: null, parentTaskId: null, ...extra,
  })
  store.tasks.push(
    fixtureTask('task-dep-p', 'DSH-DP', '2026-08-29T00:00:00.000Z'),
    fixtureTask('task-dep-s', 'DSH-DS', '2026-08-29T00:01:00.000Z', { parentTaskId: 'task-dep-p' }),
    fixtureTask('task-dep-f', 'DSH-DF', '2026-08-29T00:02:00.000Z'),
  )
  const hasOpenSub = (id) => domain.hasOpenDependencies(id)
  const picked = () => pickAutoEligibleTask('ws-1', store.tasks, hasOpenSub).map((t) => t.id)
  check('派工依赖序：未完成的依赖子任务本身最先被派工（先执行子任务）', picked()[0] === 'task-dep-s')
  check('派工依赖序：有未完成依赖的主任务不进候选', !picked().includes('task-dep-p'))
  store.tasks.find((t) => t.id === 'task-dep-s').status = 'done'
  check('依赖解除后主任务恢复派工资格（仍取最早）', picked()[0] === 'task-dep-p')
  check("派工依赖序：canceled 依赖同样解除阻塞（对照 'none' 顶层过滤不受影响）",
    domain.listTasks({ project_id: 'ws-1', parent_id: depParent.id }).total === 3)

  // DSH-28：pickAutoEligibleTask 的 limit 参数——一轮可取 N 个最旧候选（默认 1 = 原行为）
  store.tasks.push(
    { ...fixtureTask('task-lim-1', 'DSH-L1', '2026-08-29T10:00:00.000Z'), projectId: 'ws-lim' },
    { ...fixtureTask('task-lim-2', 'DSH-L2', '2026-08-29T10:01:00.000Z'), projectId: 'ws-lim' },
    { ...fixtureTask('task-lim-3', 'DSH-L3', '2026-08-29T10:02:00.000Z'), projectId: 'ws-lim' },
  )
  check('DSH-28 候选：默认 limit=1 只取最旧一个（行为兼容）',
    pickAutoEligibleTask('ws-lim', store.tasks, hasOpenSub).map((t) => t.id).join(',') === 'task-lim-1')
  check('DSH-28 候选：limit=2 按 createdAt 升序取最旧两个',
    JSON.stringify(pickAutoEligibleTask('ws-lim', store.tasks, hasOpenSub, undefined, 2).map((t) => t.id)) === '["task-lim-1","task-lim-2"]')
  check('DSH-28 候选：limit 超过候选数返回全部',
    pickAutoEligibleTask('ws-lim', store.tasks, hasOpenSub, undefined, 99).length === 3)

  const depBlockedTask = store.tasks.find((t) => t.id === 'task-dep-p')
  const instr = buildInstruction({ ...depBlockedTask, status: 'todo' }, '/tmp', domain.relatedOf(depBlockedTask))
  check('派工指令：依赖未完成时包含依赖序提示与子任务清单',
    instr.includes('关联上下文') && instr.includes('子任务（依赖项，共 1 个）') && instr.includes('DSH-DS［已完成］') && instr.includes('先完成它们'))
  const instrParent = buildInstruction({ ...depBlockedTask, parentTaskId: 'task-dep-x' }, '/tmp', { parent: { id: 'task-dep-x', identifier: 'DSH-DX', title: '上层主任务', status: 'todo' }, subtasks: [] })
  check('派工指令：子任务反向带出主任务归属', instrParent.includes('- 主任务: DSH-DX 上层主任务') && !instrParent.includes('依赖项'))
  check('派工指令：无关联任务时不追加关联上下文段', !buildInstruction(depBlockedTask, '/tmp', { parent: null, subtasks: [] }).includes('关联上下文'))
  check('buildLinksSection：空上下文输出空行数组', buildLinksSection({ parent: null, subtasks: [] }).length === 0)

  // ---- DSH-21：打回返工续聊（resume 原会话，上下文不丢）----
  {
    // 纯函数：collectReviewFeedback —— 取上一 Worker 会话最后一次发言之后的评论（含系统留痕）
    const mkCmt = (id, author, body, system = false) => ({ id, taskId: 'task-rw', author, body, system, at: `2026-08-30T00:00:0${id}Z` })
    const cmts = [
      mkCmt('1', 'human:web-client', '早期评论'),
      mkCmt('2', 'taskboard-auto-prev', '上一轮完成'), // Worker 最后一次发言（提交验收的 result 评论）
      mkCmt('3', 'human:web-client', '边界处理错了'),
      mkCmt('4', 'human:web-client', '另外 XX 也修一下'),
      mkCmt('5', 'human:web-client', '打回原因：验收不通过', true),
    ]
    check('DSH-21 feedback：取上一会话最后一次发言之后的评论（正序、含系统留痕）',
      JSON.stringify(collectReviewFeedback(cmts, 'taskboard-auto-prev').map((c) => c.id)) === '["3","4","5"]')
    check('DSH-21 feedback：找不到上一会话发言（被裁剪）回落人类评论',
      JSON.stringify(collectReviewFeedback(cmts.filter((c) => c.id !== '2'), 'taskboard-auto-prev').map((c) => c.id)) === '["1","3","4","5"]')
    check('DSH-21 feedback：无会话 id（null）同样回落人类评论',
      collectReviewFeedback(cmts, null).length === 4 && collectReviewFeedback(cmts, null).every((c) => c.author === 'human:web-client'))
    check('DSH-21 feedback：反馈上限 10 条（取最近）',
      collectReviewFeedback(Array.from({ length: 30 }, (_, i) => mkCmt(String(i), 'human:web-client', `c${i}`)), null).length === 10)

    // 返工指令：带任务坐标 + 反馈 + 增量要求，不含完整任务书
    const rwTask = fixtureTask('task-rwi', 'DSH-RI', '2026-08-30T05:00:00.000Z')
    const rwi = buildReworkInstruction(rwTask, '/tmp/rw', [
      { author: 'human:web-client', body: '边界错了' },
      { author: 'human:web-client', body: '打回原因：验收不通过', system: true },
    ])
    check('DSH-21 返工指令：任务坐标/反馈/系统标记/增量要求齐备且非完整任务书',
      rwi.includes(`task_id（认领与提交必须用这个 opaque id）: ${rwTask.id}`)
      && rwi.includes('- [human:web-client] 边界错了')
      && rwi.includes('（系统）') && rwi.includes('继续返工') && rwi.includes('不要重新读取大量文件')
      && !rwi.startsWith('你是 AI工作面板 自动化 Worker'))
    check('DSH-21 返工指令：无反馈时提示 taskboard_get 自查',
      buildReworkInstruction(rwTask, '/tmp/rw', []).includes('没有附带评论'))

    // 调度器级：打回任务 → resume 续聊；resume 失败/首派/宿主无 resume → create 回落
    const makeAgentsDouble = (opts = {}) => {
      const rec = { created: [], resumed: [], followups: [], liveFollowups: [], disposed: 0, setups: 0 }
      const agentOf = () => ({ followup(m) { rec.followups.push(m) }, whenIdle: async () => {} })
      const liveAgent = opts.liveAgentId !== undefined
        ? { followup(m) { rec.liveFollowups.push(m) }, whenIdle: async () => {} }
        : undefined
      let resumeFailLeft = opts.resumeFails ? (opts.resumeFailTimes ?? Infinity) : 0
      const runSetup = async (setup) => { if (typeof setup === 'function') { rec.setups++; await setup({ on() {} }) } }
      const double = {
        rec,
        // DSH-21 v3 填入对话：宿主 agents 服务按 id 取 live Agent
        get(id) { return opts.liveAgentId !== undefined && id === opts.liveAgentId ? liveAgent : undefined },
        async create(o) {
          rec.created.push({ sessionId: o.sessionId, meta: o.meta, agentOptions: o.agentOptions })
          await runSetup(o.setup)
          return { dispose() { rec.disposed++ }, agent: agentOf() }
        },
        async resume(o) {
          rec.resumed.push({ resumeSessionId: o.resumeSessionId, agentOptions: o.agentOptions })
          if (resumeFailLeft > 0) { resumeFailLeft--; throw new Error(opts.resumeErrorMessage ?? 'persisted session gone') }
          await runSetup(o.setup)
          return { dispose() { rec.disposed++ }, agent: agentOf() }
        },
      }
      if (opts.noResume) delete double.resume
      return double
    }
    const makeRwScheduler = (tasks, comments, agentsDouble, opts = {}) => {
      const rwStore = {
        projects: [{ id: 'ws-rw', key: 'RW', name: 'rw', path: '/tmp/rw', workspaceId: 'rw', categories: [], createdAt: '' }],
        tasks, comments, seq: {}, automation: { 'ws-rw': { enabled: true, maxConcurrent: 1 } },
      }
      const liveIds = opts.liveIds ?? null
      const commentRec = opts.commentRec ?? null
      return createScheduler({
        g: {
          agents: agentsDouble,
          agentDefaultModel: { currentSelection: () => ({ provider: 'deepseek', model: 'm1' }) },
          agentPresets: { async mount() {} },
        },
        log: () => {}, logErr: () => {}, store: rwStore,
        syncWorkspaces() {}, projectPath: () => '/tmp/rw',
        presets: { defaultId: 'standard', known: () => true, list: () => [], refresh() {}, resolveWorkerPreset: async (w) => w || 'standard' },
        linker: { attachWorkerSession() {}, nameWorkerSession() {}, backfillWorkerSessions: async () => 0 },
        sessionView: { isLive: (id) => liveIds !== null && liveIds.has(id), noteEnded() {}, recentlyEnded: () => [], owns: () => true, sessionInfo: async () => ({ found: true, running: false, openable: false }), transcript: async () => ({ found: false, running: false, entries: [] }) },
        persist() {},
        hasOpenDependencies: () => false,
        relatedOf: () => ({ parent: null, subtasks: [] }),
        // DSH-21 修复：live 宽限 —— 系统评论记录 + 测试注入小窗口
        addComment: commentRec !== null ? (t, author, body, system) => { commentRec.push({ taskId: t.id, author, body, system }) } : undefined,
        liveDeferMs: opts.liveDeferMs,
      })
    }
    const settleRw = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms))
    const runTick = async (tasks, comments, agentsDouble, opts = {}) => {
      const scheduler = makeRwScheduler(tasks, comments, agentsDouble, opts)
      scheduler.autoTick()
      await settleRw()
    }

    // 1) 打回任务带上一会话 id → resume 续聊 + 返工指令（不 create、sessionId 不变）
    {
      const t = fixtureTask('task-rw', 'DSH-RW', '2026-08-30T01:00:00.000Z', { projectId: 'ws-rw', sessionId: 'taskboard-auto-prev' })
      const comments = [
        mkCmt('a', 'taskboard-auto-prev', '已修复 X'),
        mkCmt('b', 'human:web-client', '边界处理错了'),
        mkCmt('c', 'human:web-client', '打回原因：验收不通过', true),
      ]
      const agents = makeAgentsDouble()
      await runTick([t], comments, agents)
      check('DSH-21 调度：打回任务优先 resume 原会话（不 create）',
        agents.rec.created.length === 0 && agents.rec.resumed.length === 1
        && agents.rec.resumed[0].resumeSessionId === 'taskboard-auto-prev')
      check('DSH-21 调度：resume 挂 setup（预设+模型钉住）且带 agentOptions',
        agents.rec.setups >= 1 && agents.rec.resumed[0].agentOptions.model === 'm1')
      check('DSH-21 调度：续聊只发返工指令（反馈评论 + 增量要求，非完整任务书）',
        agents.rec.followups.length === 1
        && agents.rec.followups[0].content[0].text.includes('打回相关评论')
        && agents.rec.followups[0].content[0].text.includes('[human:web-client] 边界处理错了')
        && agents.rec.followups[0].content[0].text.includes('（系统）')
        && !agents.rec.followups[0].content[0].text.startsWith('你是 AI工作面板 自动化 Worker'))
      check('DSH-21 调度：续聊 sessionId 保持不变，回合结束 dispose',
        t.sessionId === 'taskboard-auto-prev' && agents.rec.disposed === 1)
    }
    // 2) resume 失败（会话数据已清理）→ 回落全新 create + 完整任务书，任务换新 id
    {
      const t = fixtureTask('task-rw2', 'DSH-R2', '2026-08-30T02:00:00.000Z', { projectId: 'ws-rw', sessionId: 'taskboard-auto-lost' })
      const agents = makeAgentsDouble({ resumeFails: true })
      await runTick([t], [], agents)
      check('DSH-21 调度：resume 失败回落全新 create', agents.rec.resumed.length === 1 && agents.rec.created.length === 1)
      check('DSH-21 调度：回落会话换新 auto id 并回写任务',
        t.sessionId !== 'taskboard-auto-lost' && t.sessionId.startsWith('taskboard-auto-')
        && agents.rec.created[0].sessionId === t.sessionId)
      check('DSH-21 调度：回落发完整任务书', agents.rec.followups[0].content[0].text.startsWith('你是 AI工作面板 自动化 Worker'))
    }
    // 3) 首派（无 sessionId）→ 直接 create，不 resume
    {
      const t = fixtureTask('task-fw', 'DSH-FW', '2026-08-30T03:00:00.000Z', { projectId: 'ws-rw' })
      const agents = makeAgentsDouble()
      await runTick([t], [], agents)
      check('DSH-21 调度：首派直接 create 不 resume',
        agents.rec.created.length === 1 && agents.rec.resumed.length === 0
        && agents.rec.followups[0].content[0].text.startsWith('你是 AI工作面板 自动化 Worker'))
    }
    // 4) 宿主过旧（agents 服务无 resume）→ 回落 create
    {
      const t = fixtureTask('task-nr', 'DSH-NR', '2026-08-30T04:00:00.000Z', { projectId: 'ws-rw', sessionId: 'taskboard-auto-old2' })
      const agents = makeAgentsDouble({ noResume: true })
      await runTick([t], [], agents)
      check('DSH-21 调度：宿主无 resume 时回落 create（不抛错）',
        agents.rec.created.length === 1 && agents.rec.resumed.length === 0)
    }
    // 5) DSH-21 v3 填入对话：目标会话开着（live Agent 在）→ 返工指令直接投进对话，不 resume 不 create 不 dispose
    {
      const t = fixtureTask('task-live', 'DSH-LV', '2026-08-30T06:00:00.000Z', { projectId: 'ws-rw', sessionId: 'taskboard-auto-live' })
      const comments = [
        { id: 'a', taskId: 'task-live', author: 'taskboard-auto-live', body: '上一轮完成', system: false, at: '2026-08-30T00:00:01Z' },
        { id: 'b', taskId: 'task-live', author: 'human:web-client', body: '边界处理错了', system: false, at: '2026-08-30T00:00:02Z' },
      ]
      const agents = makeAgentsDouble({ liveAgentId: 'taskboard-auto-live' })
      const scheduler = makeRwScheduler([t], comments, agents, { liveIds: new Set(['taskboard-auto-live']), liveDeferMs: 60_000 })
      scheduler.autoTick()
      await settleRw()
      check('DSH-21 填入对话：目标会话开着时返工指令直接投进对话（不 resume 不 create）',
        agents.rec.resumed.length === 0 && agents.rec.created.length === 0
        && agents.rec.liveFollowups.length === 1
        && agents.rec.liveFollowups[0].content[0].text.includes('打回相关评论')
        && agents.rec.liveFollowups[0].content[0].text.includes('[human:web-client] 边界处理错了')
        && !agents.rec.liveFollowups[0].content[0].text.startsWith('你是 AI工作面板 自动化 Worker'))
      check('DSH-21 填入对话：借用会话不 dispose 不登记结束，任务坐标与 sessionId 保持不变',
        agents.rec.disposed === 0 && t.sessionId === 'taskboard-auto-live' && t.status === 'todo')
    }
    // 6) DSH-21 v2 兜底：resume 撞 live 且无 live Agent 可投递，持续超过宽限窗口 → 回落全新 create + 留系统评论
    {
      const t = fixtureTask('task-cap', 'DSH-CP', '2026-08-30T06:30:00.000Z', { projectId: 'ws-rw', sessionId: 'taskboard-auto-stubborn' })
      const agents = makeAgentsDouble({
        resumeFails: true,
        resumeErrorMessage: 'cannot prepare session "taskboard-auto-stubborn" while it is live',
      })
      const commentRec = []
      const live = new Set(['taskboard-auto-stubborn'])
      const scheduler = makeRwScheduler([t], [], agents, { liveIds: live, liveDeferMs: 30, commentRec })
      scheduler.autoTick()
      await settleRw()
      check('DSH-21 宽限兜底：无 Agent 可投递时窗口内跳过派工（不 create 不 resume 二次尝试）',
        agents.rec.created.length === 0 && agents.rec.resumed.length === 1 && t.status === 'todo')
      await new Promise((resolve) => setTimeout(resolve, 40)) // 越过 30ms 宽限窗
      scheduler.autoTick()
      await settleRw()
      check('DSH-21 宽限兜底：超窗仍 live 回落全新 create（任务换新会话 id）',
        agents.rec.resumed.length === 2 && agents.rec.created.length === 1
        && t.sessionId !== 'taskboard-auto-stubborn' && t.sessionId.startsWith('taskboard-auto-'))
      check('DSH-21 宽限兜底：回落时留系统评论（看板可见原因）',
        commentRec.length === 1 && commentRec[0].system === true
        && commentRec[0].author === 'taskboard:auto-rework'
        && commentRec[0].body.includes('taskboard-auto-stubborn'))
    }
    // 7) DSH-21 v2 兜底：get 不到 live Agent、resume 撞 live（竞态）→ 宽限一轮，下一轮 resume 成功
    {
      const t = fixtureTask('task-race', 'DSH-RC', '2026-08-30T07:00:00.000Z', { projectId: 'ws-rw', sessionId: 'taskboard-auto-race' })
      const agents = makeAgentsDouble({
        resumeFails: true,
        resumeFailTimes: 1,
        resumeErrorMessage: 'cannot prepare session "taskboard-auto-race" while it is live',
      })
      const scheduler = makeRwScheduler([t], [], agents, { liveDeferMs: 60_000 })
      scheduler.autoTick()
      await settleRw()
      check('DSH-21 宽限兜底：竞态 live 错误进宽限而非回落 create',
        agents.rec.resumed.length === 1 && agents.rec.created.length === 0 && t.status === 'todo')
      scheduler.autoTick() // 下一轮 resume 成功（一次性失败）
      await settleRw()
      check('DSH-21 宽限兜底：竞态宽限后下一轮续聊成功',
        agents.rec.resumed.length === 2 && agents.rec.created.length === 0
        && t.sessionId === 'taskboard-auto-race')
    }
    // 8) DSH-21 v2 兜底：竞态宽限中的打回任务被跳过时，同工作区其余任务照常派工（不互相饿死）
    {
      const tOld = fixtureTask('task-old', 'DSH-OD', '2026-08-30T08:00:00.000Z', { projectId: 'ws-rw', sessionId: 'taskboard-auto-live2' })
      const tNew = fixtureTask('task-new', 'DSH-NW', '2026-08-30T08:01:00.000Z', { projectId: 'ws-rw' })
      const agents = makeAgentsDouble({
        resumeFails: true,
        resumeFailTimes: 1,
        resumeErrorMessage: 'cannot prepare session "taskboard-auto-live2" while it is live',
      })
      const live = new Set(['taskboard-auto-live2'])
      const scheduler = makeRwScheduler([tOld, tNew], [], agents, { liveIds: live, liveDeferMs: 60_000 })
      scheduler.autoTick() // 第 1 轮：最旧的打回任务 resume 撞 live → 进宽限名单
      await settleRw()
      check('DSH-21 宽限兜底：打回任务竞态撞 live 即进宽限（本会话先不派其余任务）',
        agents.rec.created.length === 0 && agents.rec.resumed.length === 1 && tOld.status === 'todo')
      scheduler.autoTick() // 第 2 轮：打回任务被宽限名单跳过 → 其余任务照常派工
      await settleRw()
      check('DSH-21 宽限兜底：打回任务被跳过时同工作区其余任务正常派工',
        agents.rec.created.length === 1 && agents.rec.created[0].sessionId === tNew.sessionId
        && tOld.status === 'todo' && tOld.claimedBy === null
        && agents.rec.followups.length === 1
        && agents.rec.followups[0].content[0].text.startsWith('你是 AI工作面板 自动化 Worker'))
    }
  }

  // ---- DSH-28 并行派工：项目级 maxConcurrent，容量差额一轮多派 ----
  {
    // 独立项目 fixture：全新 store + 只会 create 的 agents double（followup 即成功，不认领）
    const capTask = (id, createdAt, extra = {}) => fixtureTask(id, id.toUpperCase(), createdAt, { projectId: 'ws-cap', ...extra })
    const makeCapAgents = () => {
      const rec = { created: [] }
      return {
        rec,
        async create(o) { rec.created.push(o.sessionId); return { dispose() {}, agent: { followup() {}, whenIdle: async () => {} } } },
      }
    }
    const makeCapScheduler = (automation, tasks, agents) => createScheduler({
      g: {
        agents,
        agentDefaultModel: { currentSelection: () => ({ provider: 'deepseek', model: 'm1' }) },
        agentPresets: { async mount() {} },
      },
      log: () => {}, logErr: () => {},
      store: {
        projects: [{ id: 'ws-cap', key: 'CAP', name: 'cap', path: '/tmp/cap', workspaceId: 'cap', categories: [], createdAt: '' }],
        tasks, comments: [], seq: {}, automation,
      },
      syncWorkspaces() {}, projectPath: () => '/tmp/cap',
      presets: { defaultId: 'standard', known: () => true, list: () => [], refresh() {}, resolveWorkerPreset: async (w) => w || 'standard' },
      linker: { attachWorkerSession() {}, nameWorkerSession() {}, backfillWorkerSessions: async () => 0 },
      sessionView: { isLive: () => false, noteEnded() {}, recentlyEnded: () => [] },
      persist() {},
      hasOpenDependencies: () => false,
      relatedOf: () => ({ parent: null, subtasks: [] }),
    })
    const settleCap = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms))
    const capOn = (n) => ({ 'ws-cap': { enabled: true, maxConcurrent: n } })

    // 1) 容量 2：一轮并行派 2 个（同一轮调度内各自 spawn 独立 Worker 会话），其余留待下轮
    {
      const tasks = [capTask('cap-a', '2026-08-31T00:00:01.000Z'), capTask('cap-b', '2026-08-31T00:00:02.000Z'), capTask('cap-c', '2026-08-31T00:00:03.000Z')]
      const agents = makeCapAgents()
      const scheduler = makeCapScheduler(capOn(2), tasks, agents)
      scheduler.autoTick()
      await settleCap()
      check('DSH-28 容量 2：一轮并行派 2 个（同轮两个独立 Worker 会话）',
        agents.rec.created.length === 2 && new Set(agents.rec.created).size === 2)
      check('DSH-28 容量 2：按 createdAt 升序先派最旧两个，第三个留待下轮',
        typeof tasks[0].sessionId === 'string' && typeof tasks[1].sessionId === 'string' && tasks[2].sessionId === null)
      // 2) 容量满：活跃数达上限（in_progress + auto 认领）→ 不派
      tasks[0].status = 'in_progress'; tasks[0].claimedBy = 'taskboard-auto-a'
      tasks[1].status = 'in_progress'; tasks[1].claimedBy = 'taskboard-auto-b'
      scheduler.autoTick()
      await settleCap()
      check('DSH-28 容量满：活跃数达 maxConcurrent 后一轮不派任何任务', agents.rec.created.length === 2 && tasks[2].sessionId === null)
      // 3) 一个完成（in_review 清认领 → 活跃数回落到 1）→ 下一轮按差额补派
      tasks[0].status = 'in_review'; tasks[0].claimedBy = null
      scheduler.autoTick()
      await settleCap()
      check('DSH-28 活跃回落：下一轮按差额补派剩余最旧任务', agents.rec.created.length === 3 && tasks[2].sessionId !== undefined)
    }
    // 4) 容量 1（默认语义）：恢复串行——一轮只派 1 个；活跃占满不派，完成后才补派下一个
    {
      const tasks = [capTask('cap-s1', '2026-08-31T01:00:01.000Z'), capTask('cap-s2', '2026-08-31T01:00:02.000Z'), capTask('cap-s3', '2026-08-31T01:00:03.000Z')]
      const agents = makeCapAgents()
      const scheduler = makeCapScheduler(capOn(1), tasks, agents)
      scheduler.autoTick()
      await settleCap()
      check('DSH-28 容量 1：一轮只派 1 个（与现状串行行为一致）',
        agents.rec.created.length === 1 && typeof tasks[0].sessionId === 'string' && tasks[1].sessionId === null)
      // Worker 认领后 in_progress（auto 认领）→ 容量占满
      tasks[0].status = 'in_progress'; tasks[0].claimedBy = 'taskboard-auto-s1'
      scheduler.autoTick()
      await settleCap()
      check('DSH-28 容量 1：Worker 进行中（容量满）时不派下一个', agents.rec.created.length === 1 && tasks[1].sessionId === null)
      // 完成交验收（in_review 清认领）→ 活跃回落 → 下一轮补派
      tasks[0].status = 'in_review'; tasks[0].claimedBy = null
      scheduler.autoTick()
      await settleCap()
      check('DSH-28 容量 1：完成后下一轮按序补派下一个（串行推进）',
        agents.rec.created.length === 2 && typeof tasks[1].sessionId === 'string' && tasks[2].sessionId === null)
    }
    // 5) 关闭开关：配置了并发也不派工
    {
      const tasks = [capTask('cap-off', '2026-08-31T02:00:01.000Z')]
      const agents = makeCapAgents()
      const scheduler = makeCapScheduler({ 'ws-cap': { enabled: false, maxConcurrent: 4 } }, tasks, agents)
      scheduler.autoTick()
      await settleCap()
      check('DSH-28 关闭自动派工：enabled=false 时不派工', agents.rec.created.length === 0)
    }
    // 6) 兼容：内存残留旧 boolean 形态（未走 loadOnce 的场景）即读即归一，开关仍生效且并发默认 1
    {
      const tasks = [capTask('cap-lg1', '2026-08-31T03:00:01.000Z'), capTask('cap-lg2', '2026-08-31T03:00:02.000Z')]
      const agents = makeCapAgents()
      const scheduler = makeCapScheduler({ 'ws-cap': true }, tasks, agents)
      scheduler.autoTick()
      await settleCap()
      check('DSH-28 兼容：旧 boolean 形态按开启处理且并发回落默认 1',
        agents.rec.created.length === 1 && typeof tasks[0].sessionId === 'string' && tasks[1].sessionId === null)
    }

    // ---- DSH-28 RPC：automation 携带 maxConcurrent；set 接受可选 maxConcurrent（clamp 1-8）----
    r = await rpc('taskboard.automation', { projectId: 'ws-1' })
    check('DSH-28 automation：未配置项目返回默认配置（关、并发 1）',
      r.body.ok === true && r.body.data.enabled === false && r.body.data.maxConcurrent === 1)
    r = await rpc('taskboard.automation.set', { projectId: 'ws-1', enabled: true, maxConcurrent: 99 })
    check('DSH-28 automation.set：越界 99 clamp 到 8', r.body.ok === true && r.body.data.enabled === true && r.body.data.maxConcurrent === 8)
    check('DSH-28 automation.set：配置真实落 store（新形态）',
      store.automation['ws-1'].enabled === true && store.automation['ws-1'].maxConcurrent === 8)
    r = await rpc('taskboard.automation.set', { projectId: 'ws-1', enabled: true, maxConcurrent: 'x' })
    check('DSH-28 automation.set：完全非法值（字符串）回落 1', r.body.ok === true && r.body.data.maxConcurrent === 1)
    r = await rpc('taskboard.automation.set', { projectId: 'ws-1', enabled: true, maxConcurrent: 0 })
    check('DSH-28 automation.set：下越界 0 clamp 到 1', r.body.ok === true && r.body.data.maxConcurrent === 1)
    r = await rpc('taskboard.automation.set', { projectId: 'ws-1', enabled: true })
    check('DSH-28 automation.set：maxConcurrent 缺省沿用现值（1）', r.body.ok === true && r.body.data.maxConcurrent === 1)
    r = await rpc('taskboard.automation.set', { projectId: 'ws-1', enabled: true, maxConcurrent: 2 })
    r = await rpc('taskboard.automation', { projectId: 'ws-1' })
    check('DSH-28 automation：配置后读回 maxConcurrent=2 且开启', r.body.ok === true && r.body.data.enabled === true && r.body.data.maxConcurrent === 2)
    await rpc('taskboard.automation.set', { projectId: 'ws-1', enabled: false }) // 还原：关闭 ws-1 自动派工，免影响后续断言

    // ---- DSH-28 store：旧 boolean / 非法 maxConcurrent 落盘数据加载即归一化，persist 按新形态写出 ----
    const { createStore } = require(OUT.store)
    const files = new Map()
    const fsDouble = {
      async resolve(p) { return `mem://${p}` },
      async readText(p) { if (!files.has(p)) throw new Error(`ENOENT: ${p}`); return files.get(p) },
      async writeText(p, content) { files.set(p, content) },
    }
    files.set('mem://.dsh/taskboard-dynamic.json', JSON.stringify({
      projects: [], tasks: [], comments: [], seq: {},
      automation: {
        'ws-legacy': true,
        'ws-clamp': { enabled: true, maxConcurrent: 99 },
        'ws-bad': { enabled: true, maxConcurrent: 'x' },
        'ws-miss': { enabled: true },
      },
    }))
    const storageG = {
      get: (key) => (key === 'fs' ? fsDouble : undefined),
      sandboxPolicy: { workspaceRoot: '/tmp/root' },
      workspaceRegistry: { list: () => [] },
    }
    const storage = createStore(storageG, () => {}, () => {})
    await storage.loaded
    const cfg = storage.store.automation
    check('DSH-28 store 归一化：旧 boolean → { enabled: true, maxConcurrent: 1 }',
      cfg['ws-legacy'].enabled === true && cfg['ws-legacy'].maxConcurrent === 1)
    check('DSH-28 store 归一化：越界 99 → 8、非法字符串 → 1、缺失 → 1',
      cfg['ws-clamp'].maxConcurrent === 8 && cfg['ws-bad'].maxConcurrent === 1 && cfg['ws-miss'].maxConcurrent === 1)
    await new Promise((resolve) => setTimeout(resolve, 10))
    const persisted = JSON.parse(files.get('mem://.dsh/taskboard-dynamic.json'))
    check('DSH-28 persist：按新对象形态写出（enabled + maxConcurrent）',
      typeof persisted.automation['ws-legacy'] === 'object'
      && persisted.automation['ws-legacy'].enabled === true && persisted.automation['ws-legacy'].maxConcurrent === 1
      && persisted.automation['ws-clamp'].maxConcurrent === 8)
  }

  // ---- DSH-29 显式前置依赖 dependsOn：串行编排 + 并集环检测 + 视图/指令/工具链路 ----
  {
    // 串行链 fixture：A（todo）← B（todo，dependsOn A）；另起草一条 backlog 草稿 D 依赖 B
    r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '前置A（串行链）', startStatus: 'todo' })
    const depA = r.body.data.task
    r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '后继B（串行链）', startStatus: 'todo', dependsOn: [depA.id] })
    const depB = r.body.data.task
    check('DSH-29 创建时声明 dependsOn（identifier/id 归一为 id 数组落库）',
      r.body.ok === true && JSON.stringify(r.body.data.task.dependsOn) === JSON.stringify([depA.id]))
    r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '草稿D（backlog 带前置）', dependsOn: [depB.identifier] })
    const depD = r.body.data.task
    check('DSH-29 dependsOn 元素支持 identifier 引用且去重保序',
      JSON.stringify(r.body.data.task.dependsOn) === JSON.stringify([depB.id]))

    // 视图：快照带 dependsOn/dependsOnOpen；详情返回前置 RelatedTaskView（未完成排前）
    r = await rpc('taskboard.snapshot', {})
    const snapB29 = r.body.data.tasks.find((t) => t.id === depB.id)
    check('DSH-29 快照任务带 dependsOn 与未解除计数 dependsOnOpen',
      JSON.stringify(snapB29.dependsOn) === JSON.stringify([depA.id]) && snapB29.dependsOnOpen === 1)
    // B 的前置 A 还是 todo（未解除）→ 详情清单 [A]；给 D 两个前置（一未完成一已取消）验证排序
    r = await rpc('taskboard.task', { taskId: depB.id })
    check('DSH-29 详情返回前置依赖 RelatedTaskView 清单',
      r.body.data.dependsOn.length === 1 && r.body.data.dependsOn[0].id === depA.id
      && r.body.data.dependsOn[0].identifier === depA.identifier && typeof r.body.data.dependsOn[0].status === 'string')
    store.tasks.find((t) => t.id === depA.id).status = 'canceled' // canceled 同样解除依赖
    r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '草稿E（两个前置，一未完成一已取消）', startStatus: 'todo', dependsOn: [depA.id, depB.id] })
    const depE = r.body.data.task
    r = await rpc('taskboard.task', { taskId: depE.id })
    check('DSH-29 详情前置清单按依赖序排列（未完成排前，canceled 沉底）',
      r.body.data.dependsOn.length === 2 && r.body.data.dependsOn[0].id === depB.id && r.body.data.dependsOn[1].id === depA.id)
    check('DSH-29 dependsOnOpen 计数 = 未解除前置数（canceled 不计入）',
      r.body.data.task.dependsOnOpen === 1 && r.body.data.task.dependsOn.length === 2)

    // 依赖闸门：前置未解除时认领/提交验收同拒 TASK_BLOCKED_BY_SUBTASKS（消息含前置编号）
    let err29 = 'no'
    try { agentOps.agentClaim({ task_id: depE.id, expected_version: depE.version }, { agent: { id: 'taskboard-auto-dep29' } }) } catch (e) { err29 = e }
    check('DSH-29 前置未解除时认领被拒 TASK_BLOCKED_BY_SUBTASKS（消息含前置编号）',
      err29.code === 'TASK_BLOCKED_BY_SUBTASKS' && err29.message.includes(depB.identifier) && err29.message.includes('前置依赖'))
    // 提交验收同拒：fixture 把 depE 置为已认领 in_progress（模拟「认领后前置又出现未完成」的窗口）
    const storeE = store.tasks.find((t) => t.id === depE.id)
    storeE.status = 'in_progress'
    storeE.claimedBy = 'taskboard-auto-dep29'
    err29 = 'no'
    try { agentOps.agentSubmitReview({ task_id: depE.id, expected_version: storeE.version, verification: 'v', result_comment: 'r' }, { agent: { id: 'taskboard-auto-dep29' } }) } catch (e) { err29 = e }
    check('DSH-29 前置未解除时提交验收同拒 TASK_BLOCKED_BY_SUBTASKS', err29.code === 'TASK_BLOCKED_BY_SUBTASKS')
    storeE.status = 'todo'
    storeE.claimedBy = null

    // 派工过滤：前置未解除的后继任务不进候选（前置自身照常可派——串行链靠它推进）；解除后恢复候选
    const picked29 = () => pickAutoEligibleTask('ws-1', store.tasks, (id) => domain.hasOpenDependencies(id), undefined, 99).map((t) => t.id)
    check('DSH-29 派工过滤：前置未解除的后继任务被跳过（前置 B 自身仍可派工）',
      !picked29().includes(depE.id) && picked29().includes(depB.id))
    store.tasks.find((t) => t.id === depB.id).status = 'done' // B 完成 → E 的全部前置解除（A canceled + B done）
    check('DSH-29 前置 done 后解除：后继任务进入派工候选', picked29().includes(depE.id))
    check('DSH-29 前置 canceled 同样解除阻塞（B done 后 E 无未完成依赖）', domain.hasOpenDependencies(depE.id) === false)

    // 环检测：自环 / 互相成环 / 与 parentTaskId 混合成环，均拒 TASK_CYCLE
    const vOf = (id) => store.tasks.find((t) => t.id === id).version
    r = await rpc('taskboard.task.update', { taskId: depE.id, version: vOf(depE.id), dependsOn: [depE.id] })
    check('DSH-29 dependsOn 自环被拒 TASK_CYCLE', r.body.ok === false && r.body.code === 'TASK_CYCLE')
    r = await rpc('taskboard.task.update', { taskId: depB.id, version: vOf(depB.id), dependsOn: [depE.id] })
    check('DSH-29 dependsOn 互相成环被拒 TASK_CYCLE', r.body.ok === false && r.body.code === 'TASK_CYCLE')
    // 混环①：S 的主任务是 P，再让 P dependsOn S —— 沿 dependsOn 边 + 父边绕回自身
    r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '混环P' })
    const cycP = r.body.data.task
    r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '混环S', parentTaskId: cycP.id })
    const cycS = r.body.data.task
    r = await rpc('taskboard.task.update', { taskId: cycP.id, version: vOf(cycP.id), dependsOn: [cycS.id] })
    check('DSH-29 混合成环（子任务指主任务 + 主任务 dependsOn 子任务）被拒 TASK_CYCLE',
      r.body.ok === false && r.body.code === 'TASK_CYCLE')
    // 混环②（反向）：X dependsOn Y，再把 Y 的主任务设为 X —— resolveParentId 只沿父链检测不到，
    // 由 applyFieldUpdate 的并集环断言兜底
    r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '混环X' })
    const cycX = r.body.data.task
    r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '混环Y' })
    const cycY = r.body.data.task
    await rpc('taskboard.task.update', { taskId: cycX.id, version: vOf(cycX.id), dependsOn: [cycY.id] })
    r = await rpc('taskboard.task.update', { taskId: cycY.id, version: vOf(cycY.id), parentTaskId: cycX.id })
    check('DSH-29 混合成环（X dependsOn Y + Y 挂 X 为主任务）被拒 TASK_CYCLE',
      r.body.ok === false && r.body.code === 'TASK_CYCLE')
    // 非法输入：跨项目 / 未知 id / 非数组
    r = await rpc('taskboard.task.update', { taskId: depE.id, version: vOf(depE.id), dependsOn: [foreign.id] })
    check('DSH-29 跨项目前置被拒 TASK_INVALID_INPUT', r.body.ok === false && r.body.code === 'TASK_INVALID_INPUT')
    r = await rpc('taskboard.task.update', { taskId: depE.id, version: vOf(depE.id), dependsOn: ['task-not-exist'] })
    check('DSH-29 未知前置 id 被拒（TASK_NOT_FOUND，与 parentTaskId 链路一致）',
      r.body.ok === false && r.body.code === 'TASK_NOT_FOUND')
    r = await rpc('taskboard.task.update', { taskId: depE.id, version: vOf(depE.id), dependsOn: 'oops' })
    check('DSH-29 非数组 dependsOn 被拒 TASK_INVALID_INPUT', r.body.ok === false && r.body.code === 'TASK_INVALID_INPUT')

    // taskDelete 清理引用：删除前置后，引用方的 dependsOn 自动移除（清空归一 null）
    r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '待删前置' })
    const delDep = r.body.data.task
    r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '引用方', dependsOn: [delDep.id, depB.id] })
    const refTask = r.body.data.task
    r = await rpc('taskboard.task.delete', { taskId: delDep.id, version: delDep.version })
    const refAfter = store.tasks.find((t) => t.id === refTask.id)
    check('DSH-29 taskDelete 清理其他任务的 dependsOn 引用（清空归一 null）',
      r.body.ok === true && refAfter.dependsOn.length === 1 && refAfter.dependsOn[0] === depB.id)

    // 派工指令：关联上下文含前置依赖清单（编号 + 状态标记 + 先做前置要求）
    store.tasks.find((t) => t.id === depB.id).status = 'done'
    const instrTask = store.tasks.find((t) => t.id === refTask.id)
    const instr29 = buildInstruction({ ...instrTask, status: 'todo' }, '/tmp', domain.relatedOf(instrTask))
    check('DSH-29 派工指令含前置依赖清单（编号 + 状态标记 + 先做前置要求）',
      instr29.includes('前置依赖（串行前置，共 1 个）') && instr29.includes(`${depB.identifier}［已完成］`)
      && instr29.includes('先做前置，后做本任务'))
    check('DSH-29 无前置时指令不追加前置清单段',
      !buildInstruction({ ...instrTask, dependsOn: null }, '/tmp', { parent: null, subtasks: [], dependsOn: [] }).includes('前置依赖'))

    // 行为证据：maxConcurrent=2 下串行链仍严格先派 A；独立任务 C 与 A 同轮并行派工
    {
      const store29 = {
        projects: [{ id: 'ws-29', key: 'DEP', name: 'dep', path: '/tmp/dep', workspaceId: '29', categories: [], createdAt: '' }],
        tasks: [
          fixtureTask('dep-a', 'DEP-A', '2026-08-31T10:00:00.000Z', { projectId: 'ws-29' }),
          fixtureTask('dep-b', 'DEP-B', '2026-08-31T10:01:00.000Z', { projectId: 'ws-29', dependsOn: ['dep-a'] }),
          fixtureTask('dep-c', 'DEP-C', '2026-08-31T10:02:00.000Z', { projectId: 'ws-29' }),
        ],
        comments: [], seq: {}, automation: { 'ws-29': { enabled: true, maxConcurrent: 2 } },
      }
      const domain29 = require(OUT.domain).createDomain({ store: store29, persist() {}, presets })
      const rec29 = { created: [] }
      const sched29 = createScheduler({
        g: {
          agents: { async create(o) { rec29.created.push(o.sessionId); return { dispose() {}, agent: { followup() {}, whenIdle: async () => {} } } } },
          agentDefaultModel: { currentSelection: () => ({ provider: 'deepseek', model: 'm1' }) },
          agentPresets: { async mount() {} },
        },
        log: () => {}, logErr: () => {}, store: store29,
        syncWorkspaces() {}, projectPath: () => '/tmp/dep',
        presets: { defaultId: 'standard', known: () => true, list: () => [], refresh() {}, resolveWorkerPreset: async (w) => w || 'standard' },
        linker: { attachWorkerSession() {}, nameWorkerSession() {}, backfillWorkerSessions: async () => 0 },
        sessionView: { isLive: () => false, noteEnded() {}, recentlyEnded: () => [] },
        persist() {},
        hasOpenDependencies: (id) => domain29.hasOpenDependencies(id),
        relatedOf: (t) => domain29.relatedOf(t),
      })
      const settle29 = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms))
      sched29.autoTick()
      await settle29()
      const bTask = store29.tasks.find((t) => t.id === 'dep-b')
      check('DSH-29 行为证据：maxConcurrent=2 下串行链仍严格先派 A，B 被依赖过滤跳过',
        rec29.created.length === 2 && bTask.sessionId === null && bTask.status === 'todo')
      check('DSH-29 行为证据：独立任务 C 与 A 同轮并行派工（两个独立 Worker 会话）',
        store29.tasks.find((t) => t.id === 'dep-a').sessionId !== undefined
        && store29.tasks.find((t) => t.id === 'dep-c').sessionId !== undefined
        && new Set(rec29.created).size === 2)
      // 模拟 A 验收完成（依赖解除 + 活跃数回落）、C 被 Worker 认领进行中（占 1 容量，且不再是候选）
      store29.tasks.find((t) => t.id === 'dep-a').status = 'done'
      store29.tasks.find((t) => t.id === 'dep-a').claimedBy = null
      store29.tasks.find((t) => t.id === 'dep-c').status = 'in_progress'
      store29.tasks.find((t) => t.id === 'dep-c').claimedBy = 'taskboard-auto-x'
      sched29.autoTick()
      await settle29()
      check('DSH-29 行为证据：前置 A 完成后下一轮补派 B（串行链推进）',
        rec29.created.length === 3 && bTask.sessionId !== null)
    }

    // 规划助手工具链路：taskboard_draft(_update) 的 depends_on 参数落库正确
    {
      const { buildToolDefs } = require(OUT.tools)
      const defs29 = buildToolDefs(domain, agentOps)
      const draft29 = defs29.find((d) => d.name === 'taskboard_draft')
      const draftUpd29 = defs29.find((d) => d.name === 'taskboard_draft_update')
      const created29 = draft29.execute({ project_id: 'ws-1', title: '规划草稿（串行）', depends_on: [depE.id] })
      check('DSH-29 taskboard_draft.depends_on 起草落库（backlog + id 数组）',
        created29.task.status === 'backlog' && JSON.stringify(created29.task.dependsOn) === JSON.stringify([depE.id]))
      store.tasks.find((t) => t.id === depB.id).status = 'todo' // 还原 B 为未完成，便于计数断言
      const grown = draftUpd29.execute({ task_id: created29.task.id, expected_version: created29.task.version, depends_on: [depE.id, depB.id] })
      check('DSH-29 draft_update 动态增前置（整表替换 + 未解除计数 2）',
        JSON.stringify(grown.task.dependsOn) === JSON.stringify([depE.id, depB.id]) && grown.task.dependsOnOpen === 2)
      const trimmed = draftUpd29.execute({ task_id: created29.task.id, expected_version: grown.task.version, depends_on: [depB.id] })
      check('DSH-29 draft_update 动态删前置（只留一个）',
        JSON.stringify(trimmed.task.dependsOn) === JSON.stringify([depB.id]) && trimmed.task.dependsOnOpen === 1)
      const cleared = draftUpd29.execute({ task_id: created29.task.id, expected_version: trimmed.task.version, depends_on: [] })
      check('DSH-29 draft_update 空数组清空全部前置（store 归一 null，视图为空清单计数 0）',
        store.tasks.find((t) => t.id === created29.task.id).dependsOn === null
        && Array.isArray(cleared.task.dependsOn) && cleared.task.dependsOn.length === 0
        && cleared.task.dependsOnOpen === 0)
    }
  }

  // ---- DSH-15 会话查看层：sessionview 单元 ----
  // 查询面只对任务关联的会话开放：先把三种形态的会话挂到任务上
  r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '运行中会话任务' })
  const liveTask = r.body.data.task
  store.tasks.find((t) => t.id === liveTask.id).sessionId = LIVE_SESSION
  r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '已结束会话任务' })
  const doneSessTask = r.body.data.task
  store.tasks.find((t) => t.id === doneSessTask.id).sessionId = GONE_SESSION
  r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '历史无 cwd 会话任务' })
  const legacySessTask = r.body.data.task
  store.tasks.find((t) => t.id === legacySessTask.id).sessionId = LEGACY_SESSION
  r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '已丢失会话任务' })
  const missingSessTask = r.body.data.task
  store.tasks.find((t) => t.id === missingSessTask.id).sessionId = MISSING_SESSION
  // owns：只有任务关联的会话可查（agentClaim 记录的 sessionId）
  check('sessionview.owns：任务关联会话可查，无关会话拒绝',
    sessionView.owns('taskboard-auto-x') === true && sessionView.owns('taskboard-auto-nolink') === false)
  // isLive：活动会话服务里能查到 = 运行中。
  // hostG double 会把属性访问直接抛错（Cordis inject 契约）——这条断言通过即证明
  // sessionview 走的是 ctx.get('sessions')，不会复发「带 sessionId 的任务详情打不开」线上事故。
  check('sessionview.isLive：经 ctx.get 读取，live 命中 / 其他未命中',
    sessionView.isLive(LIVE_SESSION) === true && sessionView.isLive(GONE_SESSION) === false)
  // noteEnded → recentlyEnded 短窗口登记（去重、新→旧）
  sessionView.noteEnded(GONE_SESSION)
  sessionView.noteEnded(LEGACY_SESSION)
  sessionView.noteEnded(GONE_SESSION)
  const endedNow = sessionView.recentlyEnded()
  check('sessionview.noteEnded/recentlyEnded：去重且最近的在前', endedNow[0] === GONE_SESSION && endedNow[1] === LEGACY_SESSION)
  // sessionInfo：四种存在形态
  let info = await sessionView.sessionInfo(LIVE_SESSION)
  check('sessionInfo：运行中 → found+running', info.found === true && info.running === true && info.openable === false)
  info = await sessionView.sessionInfo(GONE_SESSION)
  check('sessionInfo：已结束有 cwd → openable', info.found === true && info.running === false && info.openable === true)
  info = await sessionView.sessionInfo(LEGACY_SESSION)
  check('sessionInfo：历史无 cwd → found 但不可主界面打开', info.found === true && info.openable === false)
  // transcript：事件流裁剪（user/assistant 文本、tool 名称+参数、tool-result 输出；跳过 reasoning/chunk 噪声）
  let tr = await sessionView.transcript(LEGACY_SESSION)
  check('transcript：found 且五类条目齐备', tr.found === true && tr.entries.length === 4
    && tr.entries[0].k === 'user' && tr.entries[0].text.includes('自动化 Worker')
    && tr.entries[1].k === 'assistant' && tr.entries[1].text === '开始认领任务'
    && tr.entries[2].k === 'tool' && tr.entries[2].name === 'taskboard_claim' && tr.entries[2].args === '{"task_id":"t1"}'
    && tr.entries[3].k === 'tool-result' && tr.entries[3].text.includes('"id":"t1"'))
  tr = await sessionView.transcript(MISSING_SESSION)
  check('transcript：未持久化 → found:false', tr.found === false && tr.entries.length === 0)
  // shapeTranscript 纯函数：超过上限只保留最近 300 条
  const flood = Array.from({ length: 305 }, (_, i) => ({ type: 'user/message', data: { content: [{ type: 'text', text: `msg-${i}` }] } }))
  const shaped = shapeTranscript(flood)
  check('shapeTranscript：条目上限 300 且保留最近', shaped.length === 300 && shaped[299].text === 'msg-304' && shaped[0].text === 'msg-5')
  // 非任务会话的查询被拒
  r = await rpc('taskboard.session.view', { sessionId: 'taskboard-auto-stranger' })
  check('session.view：非任务关联会话 TASK_NOT_FOUND', r.body.ok === false && r.body.code === 'TASK_NOT_FOUND')

  // ---- DSH-15 RPC：task 关联会话 / automation ended / session.view / session.transcript ----
  // 认领后 task-2.sessionId = taskboard-auto-x；把 GONE_SESSION 关联到另一个任务上
  r = await rpc('taskboard.task.create', { projectId: 'ws-1', title: '会话查看任务' })
  const sessTask = r.body.data.task
  store.tasks.find((t) => t.id === sessTask.id).sessionId = GONE_SESSION
  r = await rpc('taskboard.task', { taskId: sessTask.id })
  check('task 详情：sessionRunning=false（已结束）', r.body.ok === true && r.body.data.sessionRunning === false)
  r = await rpc('taskboard.session.view', { sessionId: GONE_SESSION })
  check('session.view：已结束有 cwd → found/openable', r.body.ok === true && r.body.data.found === true && r.body.data.running === false && r.body.data.openable === true)
  r = await rpc('taskboard.session.view', { sessionId: LEGACY_SESSION })
  check('session.view：历史无 cwd → found 但不可打开', r.body.ok === true && r.body.data.found === true && r.body.data.openable === false)
  r = await rpc('taskboard.session.transcript', { sessionId: GONE_SESSION })
  check('session.transcript：返回裁剪条目', r.body.ok === true && r.body.data.found === true && r.body.data.entries.length === 4)
  r = await rpc('taskboard.automation', { projectId: 'ws-1' })
  check('automation：响应携带 ended 数组（含刚登记会话）', r.body.ok === true && Array.isArray(r.body.data.ended) && r.body.data.ended.includes(GONE_SESSION))

  // 安全栅栏
  let res = makeRes()
  await handler(makeReq({ method: 'taskboard.snapshot', args: {} }, { host: 'evil.example.com', origin: '' }), res)
  check('非回环 Host 403', res.statusCode === 403)
  res = makeRes()
  await handler(makeReq({ method: 'taskboard.snapshot', args: {} }, { host: '127.0.0.1:3080', origin: 'http://evil.example.com' }), res)
  check('跨域 Origin 403', res.statusCode === 403)
  res = makeRes()
  const getReq = new EventEmitter()
  getReq.method = 'GET'
  getReq.headers = { host: '127.0.0.1:3080' }
  getReq.destroy = () => {}
  await handler(getReq, res)
  check('GET 405', res.statusCode === 405)

  // ---- AI工作面板 规划助手（chat.ts）：会话懒创建 + 规划师组合 + feed 折叠 + 官方工具展示 + 取消 ----
  // DSH-20 回归口：事件载荷在 event.data 里（与 dsh-session 发射路径、真实持久化日志核对）；
  // 工具行走官方 presenter 链（ctx.tools.get(name).presentCall），无 presenter 回落工具名；
  // setup 窗口内挂规划师人设（complete persona）+ 执行工具围栏（restrict 逐名 deny）。
  {
    const { createChatAdvisor } = require(OUT.chat)
    const listeners = {}
    const created = []
    const composed = []
    const sent = []
    const cancelled = []
    let renamed = ''
    let disposed = 0
    const chatG = {
      get: () => undefined, // ctx.get('fs') 等可选服务：本块不启用落盘
      agents: { async create(opts) {
        created.push(opts)
        // setup 窗口 double：记录 systemPrompt.section 与 tools.restrict 的全部调用
        const rec = { sections: [], contexts: [], denied: [], unknown: [] }
        composed.push(rec)
        await opts.setup({
          get(key) {
            if (key === 'systemPrompt') return {
              section(def) { rec.sections.push(def) },
              context(def) { rec.contexts.push(def) },
            }
            if (key === 'tools') {
              return { restrict(filter) {
                if (filter.deny[0] === 'pwsh') throw new Error('tools.restrict() names unknown global tool "pwsh"') // 模拟本部署没有的工具
                rec.denied.push(filter.deny[0])
              } }
            }
            return undefined
          },
          on() { return () => {} },
        })
        return { dispose() { disposed++ }, agent: { session: {}, followup(m) { sent.push(m) }, cancel(cause) { cancelled.push(cause) } } }
      } },
      agentDefaultModel: { currentSelection: () => ({ provider: 'deepseek', model: 'test-model' }) },
      agentPresets: { async mount() {} },
      sessionTitle: { rename: (_s, t) => { renamed = t } },
      // 官方 presenter 链 double：bash 有官方视图（terminal/命令标题），read 没有（回落工具名）
      tools: { get(name) {
        if (name === 'bash') {
          return {
            presentCall: (args) => ({ card: 'terminal', title: args.command }),
            presentResult: (_args, result) => ({ card: 'terminal', title: result.isError === true ? '命令失败' : '命令完成' }),
          }
        }
        return undefined
      } },
      on(event, fn) { listeners[event] = fn; return () => {} },
      effect(fn) { const d = fn(); return typeof d === 'function' ? d : undefined },
    }
    const chatStore = { projects: [{ id: 'ws-1', key: 'TK', name: '测试项目', path: '/tmp/proj', categories: [], createdAt: '' }], tasks: [], comments: [], seq: {}, automation: {} }
    const chat = createChatAdvisor({
      g: chatG, log: () => {}, logErr: () => {}, store: chatStore,
      projectPath: () => '/tmp/proj',
      presets: { defaultId: 'standard', refresh() {}, list() { return [] }, known() { return true }, resolveWorkerPreset: async (w) => w || 'standard' },
      linker: { attachWorkerSession() {}, nameWorkerSession() {}, backfillWorkerSessions: async () => 0 },
    })
    const evt = (event) => listeners['session/event']({ id: created[0].sessionId }, event)
    let r = chat.status({ projectId: 'ws-1' })
    check('chat：未创建时 ready=false', r.ready === false && r.busy === false)
    await chat.send({ projectId: 'ws-1', text: '你好' })
    check('chat：send 创建会话并 followup 人类消息', created.length === 1 && sent.length === 1
      && sent[0].role === 'user' && sent[0].source.kind === 'user' && sent[0].content[0].text === '你好')
    check('chat：会话 id 前缀/cwd/预设/模型钉住', created[0].sessionId.startsWith('aido-chat-')
      && created[0].meta.cwd === '/tmp/proj' && created[0].meta.agentPreset === 'standard'
      && created[0].agentOptions.model === 'test-model')
    // DSH-20 规划助手组合：setup 内注册 complete 规划师人设 + 执行工具围栏
    check('chat：setup 注册 complete 规划师人设（同名 shadow + 提示含 cwd）',
      composed[0].sections.length === 1
      && composed[0].sections[0].name === 'deployment:persona'
      && composed[0].sections[0].complete === true
      && composed[0].sections[0].text.includes('规划助手')
      && composed[0].sections[0].text.includes('/tmp/proj'))
    check('chat：setup 屏蔽执行工具（bash/write/taskboard_claim 在围栏内，未知名 pwsh 软跳过）',
      composed[0].denied.includes('bash') && composed[0].denied.includes('write')
      && composed[0].denied.includes('ask_user_question') && composed[0].denied.includes('taskboard_claim')
      && !composed[0].denied.includes('pwsh') && !composed[0].denied.includes('taskboard_draft'))
    // 验收反馈「无法感知 AI工作面板 数据」：看板实时注入接线 + 函数 text 读到活 store（注入后新建任务可见）
    check('chat：aido:board 注入已接线且 text 渲染绑定项目',
      composed[0].contexts.length === 1 && composed[0].contexts[0].name === 'aido:board'
      && typeof composed[0].contexts[0].text === 'function'
      && composed[0].contexts[0].text().includes('project_id=ws-1')
      && composed[0].contexts[0].text().includes('测试项目'))
    chatStore.tasks.push({ id: 'task-live', identifier: 'TK-1', projectId: 'ws-1', title: '注入后新建的任务', description: '', status: 'backlog', priority: 'medium', labels: [], categoryId: null, version: 1, claimedBy: null, reviewResult: '', createdAt: '', updatedAt: '', parentTaskId: null })
    // 注入的是定位指针（统计计数），明细由接口按需查询——live 证明：push 后下一步计数即变
    check('chat：看板变化即刻可见（live store，每步重算）', composed[0].contexts[0].text().includes('backlog=1'))
    chatStore.tasks.length = 0
    const early = chat.poll({ projectId: 'ws-1', since: 0 })
    check('chat：就绪通知是规划助手定位（只研究不执行）', early.items.some((i) => i.kind === 'notice' && i.text.includes('规划助手') && i.text.includes('只研究不执行')))
    await chat.send({ projectId: 'ws-1', text: '第二条' })
    check('chat：再次 send 复用同一会话（不叠开）', created.length === 1 && sent.length === 2)
    // 真实事件形状（载荷嵌在 data 里，DSH-20 修正的核心回归口）
    evt({ type: 'user/message', data: { id: 'm1', role: 'user', content: [{ type: 'text', text: '你好' }], source: { kind: 'user' } } })
    evt({ type: 'user/message', data: { id: 'm2', role: 'user', content: [{ type: 'text', text: '' }], source: { kind: 'user' } } })
    evt({ type: 'assistant/chunk', data: { turn: 1, step: 1, chunk: { type: 'block-start', index: 0, blockType: 'reasoning' } } })
    evt({ type: 'assistant/chunk', data: { turn: 1, step: 1, chunk: { type: 'text-delta', index: 1, text: '第一' } } })
    evt({ type: 'assistant/chunk', data: { turn: 1, step: 1, chunk: { type: 'text-delta', index: 1, text: '句' } } })
    evt({ type: 'tool/call', data: { turn: 1, step: 1, callId: 'c1', name: 'bash', arguments: '{"command":"ls -la"}' } })
    evt({ type: 'tool/result', data: { turn: 1, step: 1, message: { source: { kind: 'tool', callId: 'c1' }, content: [{ type: 'tool-result', toolCallId: 'c1', content: [{ type: 'text', text: 'total 0' }], isError: false }] } } })
    evt({ type: 'tool/call', data: { turn: 1, step: 2, callId: 'c2', name: 'read', arguments: '{"file":"/tmp/a"}' } })
    evt({ type: 'tool/result', data: { turn: 1, step: 2, message: { source: { kind: 'tool', callId: 'c2' }, content: [{ type: 'tool-result', toolCallId: 'c2', content: [{ type: 'text', text: 'nope' }], isError: true }] } } })
    evt({ type: 'assistant/message', data: { turn: 1, step: 2, message: { role: 'assistant', content: [{ type: 'reasoning', text: 'thinking…' }, { type: 'text', text: '第一句' }] } } })
    evt({ type: 'assistant/message', data: { turn: 1, step: 3, message: { role: 'assistant', content: [{ type: 'tool-call', id: 'c3', name: 'glob', arguments: '{}' }] } } })
    evt({ type: 'turn/start', data: { turn: 1 } })
    evt({ type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
    r = chat.poll({ projectId: 'ws-1', since: 0 })
    const kinds = r.items.map((i) => `${i.kind}`).join(',')
    check('chat：feed 按事件折叠（空 user/纯 reasoning 成稿不进 feed）', kinds === 'notice,user,delta,delta,tool,toolend,tool,toolend,assistant,turn,turn')
    check('chat：user 文本取自 data.content（气泡非空）', r.items[1].text === '你好')
    check('chat：delta 取自 data.chunk（流式拼接）', r.items[2].text + r.items[3].text === '第一句')
    check('chat：工具行带官方 presenter 标题（bash → 命令本身）', r.items[4].name === 'bash' && r.items[4].title === 'ls -la'
      && r.items[4].callId === 'c1' && r.items[4].card === 'terminal')
    check('chat：toolend 按 callId 配对且无误报错误', r.items[5].callId === 'c1' && r.items[5].error === false && r.items[5].title === '命令完成')
    check('chat：无 presenter 工具回落工具名', r.items[6].name === 'read' && r.items[6].title === 'read' && r.items[6].card === undefined)
    check('chat：toolend 透传 isError', r.items[7].callId === 'c2' && r.items[7].error === true)
    check('chat：assistant 成稿取自 data.message（reasoning 不混入）', r.items[8].text === '第一句')
    const since = r.items[4].seq
    r = chat.poll({ projectId: 'ws-1', since })
    check('chat：since 增量拉取只回新条目且空闲', r.items.length === 6 && r.busy === false)
    r = chat.status({ projectId: 'ws-1' })
    check('chat：status ready=true', r.ready === true)
    r = chat.cancel({ projectId: 'ws-1' })
    check('chat：cancel 以 user 原因打断', r.ok === true && cancelled.length === 1 && cancelled[0].kind === 'user')
    check('chat：会话标题按项目命名（规划助手）', renamed === 'AI工作面板 规划助手 · 测试项目')
    chat.disposeAll()
    check('chat：disposeAll 回收会话', disposed === 1)
  }

  // ---- DSH-20：对话 feed 落盘（host 重启后恢复；坏文件静默起步） ----
  {
    const { createChatAdvisor } = require(OUT.chat)
    const files = new Map()
    const fsDouble = {
      async resolve(p) { return `mem://${p}` },
      async readText(p) { if (!files.has(p)) throw new Error(`ENOENT: ${p}`); return files.get(p) },
      async writeText(p, content) { files.set(p, content) },
    }
    const makeG = (fsSvc) => {
      const g = {
        get: (key) => (key === 'fs' ? fsSvc : undefined),
        agents: { async create(opts) { g.createdId = opts.sessionId; return { dispose() {}, agent: { session: {}, followup() {}, cancel() {} } } } },
        agentDefaultModel: { currentSelection: () => ({ provider: 'deepseek', model: 'm' }) },
        agentPresets: { async mount() {} },
        sessionTitle: { rename() {} },
        tools: { get: () => undefined },
        on(event, fn) { if (event === 'session/event') g.lastListener = fn; return () => {} },
        effect(fn) { const d = fn(); return typeof d === 'function' ? d : undefined },
      }
      return g
    }
    const chatStore = { projects: [{ id: 'ws-1', key: 'TK', name: '测试项目', path: '/tmp/proj', categories: [], createdAt: '' }], tasks: [], comments: [], seq: {}, automation: {} }
    const advisorDeps = (g) => ({
      g, log: () => {}, logErr: () => {}, store: chatStore,
      projectPath: () => '/tmp/proj',
      presets: { defaultId: 'standard', refresh() {}, list() { return [] }, known() { return true }, resolveWorkerPreset: async (w) => w || 'standard' },
      linker: { attachWorkerSession() {}, nameWorkerSession() {}, backfillWorkerSessions: async () => 0 },
    })
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
    // 1) 写入：产生 feed → saveTick 落盘
    const gA = makeG(fsDouble)
    const chatA = createChatAdvisor(advisorDeps(gA))
    await chatA.send({ projectId: 'ws-1', text: '重启前的问题' })
    const liveId = gA.createdId
    gA.lastListener({ id: liveId }, { type: 'user/message', data: { role: 'user', content: [{ type: 'text', text: '重启前的问题' }] } })
    gA.lastListener({ id: liveId }, { type: 'tool/call', data: { callId: 'c9', name: 'bash', arguments: '{"command":"pwd"}' } })
    gA.lastListener({ id: liveId }, { type: 'turn/start', data: { turn: 1 } })
    chatA.saveTick()
    await tick()
    check('chat 落盘：saveTick 写出快照（dirty 才写）', files.get('mem://.dsh/taskboard-chat.json') !== undefined)
    // 2) 恢复：全新 advisor（模拟 host 重启）读同一落盘文件
    const gB = makeG(fsDouble)
    const chatB = createChatAdvisor(advisorDeps(gB))
    await tick()
    const restored = chatB.poll({ projectId: 'ws-1', since: 0 })
    check('chat 落盘：重启后 feed 完整恢复且闲态', restored.items.length === 4
      && restored.items[1].text === '重启前的问题' && restored.items[2].title === 'bash'
      && restored.busy === false)
    // 3) 坏文件：静默空 feed 起步，不抛错
    files.set('mem://.dsh/taskboard-chat.json', '{not json')
    const gC = makeG(fsDouble)
    const chatC = createChatAdvisor(advisorDeps(gC))
    await tick()
    check('chat 落盘：坏文件静默起步', chatC.poll({ projectId: 'ws-1', since: 0 }).items.length === 0)
    // 4) 无 fs 服务：全部降级为空操作
    const chatD = createChatAdvisor(advisorDeps(makeG(undefined)))
    chatD.saveTick()
    check('chat 落盘：无 fs 服务时静默降级', chatD.poll({ projectId: 'ws-1', since: 0 }).items.length === 0)
    chatA.disposeAll(); chatB.disposeAll(); chatC.disposeAll(); chatD.disposeAll()
  }

  // ---- DSH-20 会话列表：新建（归档旧 Agent）/ 切换回看 / 复活 / 默认查看 ----
  {
    const { createChatAdvisor } = require(OUT.chat)
    const listeners = {}
    const created = []
    const disposedDsh = []
    const g = {
      get: () => undefined,
      agents: { async create(opts) {
        created.push(opts)
        return { dispose() { disposedDsh.push(opts.sessionId) }, agent: { session: {}, followup() {}, cancel() {} } }
      } },
      agentDefaultModel: { currentSelection: () => ({ provider: 'p', model: 'm' }) },
      agentPresets: { async mount() {} },
      sessionTitle: { rename() {} },
      tools: { get: () => undefined },
      on(event, fn) { listeners[event] = fn; return () => {} },
      effect(fn) { const d = fn(); return typeof d === 'function' ? d : undefined },
    }
    const listStore = { projects: [{ id: 'ws-1', key: 'TK', name: '测试项目', path: '/tmp/proj', categories: [], createdAt: '' }], tasks: [], comments: [], seq: {}, automation: {} }
    const chat = createChatAdvisor({
      g, log: () => {}, logErr: () => {}, store: listStore,
      projectPath: () => '/tmp/proj',
      presets: { defaultId: 'standard', refresh() {}, list() { return [] }, known() { return true }, resolveWorkerPreset: async (w) => w || 'standard' },
      linker: { attachWorkerSession() {}, nameWorkerSession() {}, backfillWorkerSessions: async () => 0 },
    })
    let st = chat.status({ projectId: 'ws-1' })
    check('sessions：无会话时列表为空、默认查看为 null', st.sessions.length === 0 && st.sessionId === null && st.ready === false)
    await chat.send({ projectId: 'ws-1', text: '第一段' })
    const dsh1 = created[0].sessionId
    listeners['session/event']({ id: dsh1 }, { type: 'user/message', data: { content: [{ type: 'text', text: '第一段' }] } })
    listeners['session/event']({ id: dsh1 }, { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '答一' }] } } })
    st = chat.status({ projectId: 'ws-1' })
    check('sessions：首条消息懒创建「会话 1」并在列表中标记进行中', st.sessions.length === 1
      && st.sessions[0].title === '会话 1' && st.sessions[0].live === true && st.sessionId === st.sessions[0].id)
    const s1 = st.sessionId
    // 新建：归档旧活 Agent（dispose），feed 保留可回看
    const r2 = await chat.new({ projectId: 'ws-1' })
    const s2 = r2.sessionId
    check('sessions：chat.new 创建新会话并归档旧 Agent（dispose 一次）', typeof s2 === 'string' && s2 !== s1 && disposedDsh.length === 1 && disposedDsh[0] === dsh1)
    st = chat.status({ projectId: 'ws-1' })
    check('sessions：列表两行，默认查看切到新会话', st.sessions.length === 2
      && st.sessions[0].title === '会话 1' && st.sessions[0].live === false
      && st.sessions[1].title === '会话 2' && st.sessions[1].live === true && st.sessionId === s2)
    const p1 = chat.poll({ projectId: 'ws-1', sessionId: s1, since: 0 })
    check('sessions：归档会话 feed 按 sessionId 完整回看', p1.items.some((i) => i.kind === 'user' && i.text === '第一段')
      && p1.items.some((i) => i.kind === 'assistant' && i.text === '答一'))
    const p2 = chat.poll({ projectId: 'ws-1', sessionId: s2, since: 0 })
    check('sessions：新会话是独立 feed（只有就绪通知）', p2.items.length === 1 && p2.items[0].kind === 'notice')
    // 往归档会话发消息：自动复活（新 Agent 实例、同一元会话 feed 续写）
    await chat.send({ projectId: 'ws-1', sessionId: s1, text: '回到旧会话' })
    const dsh3 = created[2].sessionId
    listeners['session/event']({ id: dsh3 }, { type: 'user/message', data: { content: [{ type: 'text', text: '回到旧会话' }] } })
    check('sessions：向归档会话发送即复活（第 3 个 Agent，旧 s2 Agent 被归档）', created.length === 3 && disposedDsh.length === 2)
    st = chat.status({ projectId: 'ws-1' })
    check('sessions：复活后默认查看回到被复活的会话', st.sessionId === s1 && st.sessions.find((s) => s.id === s1).live === true)
    const p1b = chat.poll({ projectId: 'ws-1', sessionId: s1, since: 0 })
    check('sessions：复活会话 feed 续写（新消息进入同一 feed）', p1b.items.some((i) => i.kind === 'user' && i.text === '回到旧会话'))
    chat.disposeAll()
    check('sessions：disposeAll 回收全部活 Agent', disposedDsh.length === 3)
  }

  // ---- DSH-20 会话列表：旧版按项目单会话格式自动迁移为「历史会话」 ----
  {
    const { createChatAdvisor } = require(OUT.chat)
    const files = new Map()
    const fsDouble = {
      async resolve(p) { return `mem://${p}` },
      async readText(p) { if (!files.has(p)) throw new Error(`ENOENT: ${p}`); return files.get(p) },
      async writeText(p, content) { files.set(p, content) },
    }
    files.set('mem://.dsh/taskboard-chat.json', JSON.stringify({
      projects: { 'ws-1': { seq: 2, items: [
        { seq: 1, kind: 'user', text: '旧问题' },
        { seq: 2, kind: 'assistant', text: '旧回答' },
      ] } },
    }))
    const g = {
      get: (key) => (key === 'fs' ? fsDouble : undefined),
      agents: { async create() { return { dispose() {}, agent: { session: {}, followup() {}, cancel() {} } } } },
      agentDefaultModel: { currentSelection: () => ({ provider: 'p', model: 'm' }) },
      agentPresets: { async mount() {} },
      sessionTitle: { rename() {} },
      tools: { get: () => undefined },
      on() { return () => {} },
      effect(fn) { const d = fn(); return typeof d === 'function' ? d : undefined },
    }
    const migStore = { projects: [{ id: 'ws-1', key: 'TK', name: '测试项目', path: '/tmp/proj', categories: [], createdAt: '' }], tasks: [], comments: [], seq: {}, automation: {} }
    const chat = createChatAdvisor({
      g, log: () => {}, logErr: () => {}, store: migStore,
      projectPath: () => '/tmp/proj',
      presets: { defaultId: 'standard', refresh() {}, list() { return [] }, known() { return true }, resolveWorkerPreset: async (w) => w || 'standard' },
      linker: { attachWorkerSession() {}, nameWorkerSession() {}, backfillWorkerSessions: async () => 0 },
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    const st = chat.status({ projectId: 'ws-1' })
    check('sessions：旧版格式迁移为「历史会话」并列于列表', st.sessions.length === 1 && st.sessions[0].title === '历史会话')
    const p = chat.poll({ projectId: 'ws-1', since: 0 })
    check('sessions：迁移会话 feed 完整可回放', p.items.length === 2 && p.items[0].text === '旧问题' && p.items[1].text === '旧回答')
    chat.disposeAll()
  }

  // ---- DSH-20：规划助手组合（planner.ts）——人设 shadow/complete + 工具围栏软降级 + 看板实时注入 ----
  {
    const { composePlanner, plannerPrompt, PLANNER_DENIED_TOOLS, PLANNER_SECTION_NAME, PLANNER_BOARD_CONTEXT_NAME } = require(OUT.planner)
    const logErrs = []
    const logErr = (m) => { logErrs.push(m) }
    // 1) 正常：注册 complete 人设 + 逐名 deny + aido:board 运行时上下文（text 为函数，每次模型步重算）
    {
      const sections = []
      const contexts = []
      const denied = []
      const ctx = {
        get(key) {
          if (key === 'systemPrompt') return {
            section(def) { sections.push(def) },
            context(def) { contexts.push(def) },
          }
          if (key === 'tools') return { restrict(f) {
            if (f.deny[0] === 'nonexistent_tool') throw new Error('tools.restrict() names unknown global tool "nonexistent_tool"')
            denied.push(f.deny[0])
          } }
          return undefined
        },
        on() { return () => {} },
      }
      let boardReads = 0
      const r = composePlanner(ctx, { cwd: '/tmp/proj', log: () => {}, logErr, board: () => `BOARD-DIGEST-${++boardReads}` })
      check('planner：complete 人设注册成功且提示含 cwd 与边界', r.persona === true
        && sections.length === 1 && sections[0].name === PLANNER_SECTION_NAME && sections[0].complete === true
        && plannerPrompt('/tmp/proj').includes('/tmp/proj') && plannerPrompt('/tmp/proj').includes('不能执行任务'))
      check('planner：执行工具全被屏蔽且未知名软跳过', denied.includes('bash') && denied.includes('write')
        && denied.includes('ask_user_question') && denied.includes('taskboard_claim')
        && denied.includes('subagent') && !denied.includes('nonexistent_tool')
        && r.denied.length === denied.length && !PLANNER_DENIED_TOOLS.includes('taskboard_draft')
        && !PLANNER_DENIED_TOOLS.includes('taskboard_draft_update')
        && !PLANNER_DENIED_TOOLS.includes('read') && !PLANNER_DENIED_TOOLS.includes('web_search'))
      check('planner：围栏不误伤研究/起草工具', PLANNER_DENIED_TOOLS.includes('edit') && PLANNER_DENIED_TOOLS.includes('str_replace_editor')
        && PLANNER_DENIED_TOOLS.includes('taskboard_submit_review') && PLANNER_DENIED_TOOLS.includes('taskboard_comment'))
      // 验收反馈「无法感知 AI工作面板 数据」：看板实时注入（text 是函数 → 每次模型步重算，读到新鲜看板）
      check('planner：aido:board 运行时上下文已注册（函数 text 每步重算）', r.board === true
        && contexts.length === 1 && contexts[0].name === PLANNER_BOARD_CONTEXT_NAME && contexts[0].order === 70
        && typeof contexts[0].text === 'function'
        && contexts[0].text() === 'BOARD-DIGEST-1' && contexts[0].text() === 'BOARD-DIGEST-2')
    }
    // 1b) 不传 board：不注册上下文
    {
      const contexts = []
      const r = composePlanner({
        get(key) {
          if (key === 'systemPrompt') return { section() {}, context(def) { contexts.push(def) } }
          if (key === 'tools') return { restrict() {} }
          return undefined
        },
        on() { return () => {} },
      }, { cwd: '/x', log: () => {}, logErr })
      check('planner：未提供 board 时不注册注入上下文', r.board === false && contexts.length === 0)
    }
    // 2) 降级：systemPrompt/tools 服务缺失 → 不抛错、记日志
    {
      logErrs.length = 0
      const r = composePlanner({ get: () => undefined, on() { return () => {} } }, { cwd: '/x', log: () => {}, logErr, board: () => 'b' })
      check('planner：服务缺失软降级（persona=false，无异常）', r.persona === false && r.denied.length === 0 && r.board === false && logErrs.length === 3)
    }
    // 3) 降级：section/context 注册抛错 → persona/board=false 但围栏照常
    {
      const denied = []
      const r = composePlanner({
        get(key) {
          if (key === 'systemPrompt') return { section() { throw new Error('boom') }, context() { throw new Error('ctx boom') } }
          if (key === 'tools') return { restrict(f) { denied.push(f.deny[0]) } }
          return undefined
        },
        on() { return () => {} },
      }, { cwd: '/x', log: () => {}, logErr, board: () => 'b' })
      check('planner：人设/注入注册失败不影响围栏', r.persona === false && r.board === false && denied.length === r.denied.length && denied.includes('bash'))
    }
  }

  // ---- DSH-20：看板实时摘要渲染（renderBoardContext）——注入精确 id，助手免猜 project_id ----
  {
    const { renderBoardContext } = require(OUT.planner)
    const boardStore = {
      projects: [
        { id: 'ws-a', key: 'A', name: '项目A', path: '/tmp/a', categories: [{ id: 'cat-1', name: '规划' }], createdAt: '' },
        { id: 'ws-b', key: 'B', name: '项目B', path: '/tmp/b', categories: [], createdAt: '' },
      ],
      tasks: [
        { id: 'task-1', identifier: 'A-1', projectId: 'ws-a', title: '重构登录模块', description: '', status: 'backlog', priority: 'high', labels: [], categoryId: 'cat-1', version: 2, claimedBy: null, reviewResult: '', createdAt: '2026-08-30T00:00:00.000Z', updatedAt: '2026-08-30T01:00:00.000Z', parentTaskId: null },
        { id: 'task-2', identifier: 'A-2', projectId: 'ws-a', title: '迁移存储层', description: '', status: 'backlog', priority: 'medium', labels: [], categoryId: null, version: 1, claimedBy: null, reviewResult: '', createdAt: '2026-08-30T00:00:00.000Z', updatedAt: '2026-08-30T02:00:00.000Z', parentTaskId: 'task-1' },
        { id: 'task-3', identifier: 'A-3', projectId: 'ws-a', title: '已完成的旧任务', description: '', status: 'done', priority: 'low', labels: [], categoryId: null, version: 5, claimedBy: null, reviewResult: '', createdAt: '2026-08-29T00:00:00.000Z', updatedAt: '2026-08-29T00:00:00.000Z', parentTaskId: null },
        { id: 'task-4', identifier: 'B-9', projectId: 'ws-b', title: '别的项目的任务', description: '', status: 'todo', priority: 'low', labels: [], categoryId: null, version: 1, claimedBy: null, reviewResult: '', createdAt: '2026-08-30T00:00:00.000Z', updatedAt: '2026-08-30T00:00:00.000Z', parentTaskId: null },
      ],
      comments: [
        { id: 'c1', taskId: 'task-1', author: 'aido:planner', body: '由 AI工作面板 规划助手起草（backlog，等待人类审批后才会派工）。', system: true, at: '2026-08-30T01:00:00.000Z' },
      ],
      seq: {}, automation: {},
    }
    const text = renderBoardContext({ store: boardStore, projectId: 'ws-a' })
    check('board：注入绑定项目/全部项目/分类（含精确 id 供工具调用）', text.includes('绑定项目: 项目A（project_id=ws-a，路径=/tmp/a）')
      && text.includes('项目B=project_id:ws-b')
      && text.includes('规划=category_id:cat-1')
      && text.includes('一律用这里给出的精确 id'))
    // 验收反馈「不能把所有数据注入进去」：任务明细/评论不进上下文，只留定位指针 + 接口指引
    check('board：轻量注入——只带统计计数，任务明细/评论一律不展开', text.includes('backlog=2') && text.includes('done=1')
      && text.includes('任务明细不注入') && text.includes('taskboard_list / taskboard_get 按需查询')
      && !text.includes('[A-1]') && !text.includes('version=') && !text.includes('最近动态')
      && !text.includes('aido:planner: 由') && !text.includes('已完成的旧任务'))
    check('board：只统计本项目，其他项目任务不出现', !text.includes('B-9') && !text.includes('别的项目的任务'))
    check('board：绑定项目不存在时给人类引导且不抛错', renderBoardContext({ store: boardStore, projectId: 'ws-gone' }).includes('已不存在'))
  }

  // ---- DSH-39：规划助手并发容量感知——board 实时注入 {enabled, maxConcurrent} + 起草标准容量告警规范 ----
  {
    const { plannerPrompt, renderBoardContext, automationCapacityLine } = require(OUT.planner)
    const { buildToolDefs } = require(OUT.tools)
    const mkCapStore = (automation) => ({
      projects: [{ id: 'ws-cap', key: 'CAP', name: '容量项目', path: '/tmp/cap', categories: [], createdAt: '' }],
      tasks: [], comments: [], seq: {}, automation,
    })
    // 1) 容量行注入：开启时携带实时并发上限
    const capStore = mkCapStore({ 'ws-cap': { enabled: true, maxConcurrent: 2 } })
    const capText = renderBoardContext({ store: capStore, projectId: 'ws-cap' })
    check('DSH-39 board：开启时注入「自动派工: 开启，并发上限 2」实时容量行',
      capText.includes('自动派工: 开启，并发上限 2')
      && capText.includes('并行任务数超过并发上限会逐个执行（起草并行任务组前先对照）'))
    // 2) 容量行注入：显式关闭 → 降级文案（关闭但保留上限事实，不臆造已开启）
    const offText = renderBoardContext({ store: mkCapStore({ 'ws-cap': { enabled: false, maxConcurrent: 3 } }), projectId: 'ws-cap' })
    check('DSH-39 board：关闭时降级为「自动派工: 关闭，并发上限 3」',
      offText.includes('自动派工: 关闭，并发上限 3') && !offText.includes('开启，并发上限'))
    // 3) 容量行注入：配置缺失 → 回落默认（关闭、并发 1）
    const missText = renderBoardContext({ store: mkCapStore({}), projectId: 'ws-cap' })
    check('DSH-39 board：配置缺失时降级为「自动派工: 未配置（默认关闭、并发上限 1）」',
      missText.includes('自动派工: 未配置（默认关闭、并发上限 1）'))
    // 4) automationCapacityLine 纯函数与 board 行一致；live store 改配置后同一步渲染即见新值
    //   （aido:board 的 text 每模型步重算 → 人类中途调「并行 N」，助手起草时看到的就是新容量）
    const before = automationCapacityLine({ store: capStore, projectId: 'ws-cap' })
    capStore.automation['ws-cap'].maxConcurrent = 4
    const after = renderBoardContext({ store: capStore, projectId: 'ws-cap' })
    check('DSH-39 board：容量行随 live store 每步刷新（2 → 4 立即可见）',
      before === '自动派工: 开启，并发上限 2' && after.includes('自动派工: 开启，并发上限 4'))
    // 5) 行为证据（模拟「并发 1 + 起草 2 个并行任务」）：规划助手可见文本 = 静态人设 + 实时注入，
    //   必须同时含「当前容量事实」与「并行组超限须在主任务描述开头写 ⚠ 告警」的起草规范，及串行链豁免
    const seen = plannerPrompt('/tmp/cap') + '\n' + renderBoardContext({ store: mkCapStore({ 'ws-cap': { enabled: true, maxConcurrent: 1 } }), projectId: 'ws-cap' })
    check('DSH-39 行为证据：并发 1 场景下助手可见文本含容量事实与并行组告警要求（⚠ 并发上限 N < 并行任务数 M）',
      seen.includes('自动派工: 开启，并发上限 1')
      && seen.includes('⚠ 当前项目并发上限 N < 并行任务数 M')
      && seen.includes('请人类先在看板「并行 N」选择器调高，否则将逐个执行')
      && seen.includes('必须在主任务描述开头')
      && seen.includes('串行链（depends_on）按依赖逐个派工，不受容量影响，无需此提示'))
    // 6) 起草工具 description 同步：draft 携带容量告警要求，draft_update 提及改编排时复查
    const defs = buildToolDefs({}, {})
    const draftDesc = defs.find((d) => d.name === 'taskboard_draft')?.description ?? ''
    const draftUpdateDesc = defs.find((d) => d.name === 'taskboard_draft_update')?.description ?? ''
    check('DSH-39 工具描述：taskboard_draft 含容量告警要求，draft_update 含改编排复查',
      draftDesc.includes('Capacity rule (DSH-39)') && draftDesc.includes('自动派工容量')
      && draftDesc.includes('⚠ 当前项目并发上限 N < 并行任务数 M') && draftDesc.includes('depends_on')
      && draftUpdateDesc.includes('capacity warning rule'))
  }

  // ---- DSH-20：规划助手起草工具（taskboard_draft / taskboard_draft_update）----
  {
    const { buildToolDefs } = require(OUT.tools)
    const { createAgentOps } = require(OUT.agent)
    const draftStore = {
      projects: [{ id: 'ws-1', key: 'TK', name: '测试项目', path: '/tmp/proj', categories: [{ id: 'cat-1', name: '规划' }], createdAt: '' }],
      tasks: [], comments: [], seq: {}, automation: {},
    }
    const draftDomain = require(OUT.domain).createDomain({ store: draftStore, persist() {}, presets })
    const agentOps = createAgentOps({ store: draftStore, persist() {}, domain: draftDomain })
    const defs = buildToolDefs(draftDomain, agentOps)
    const byName = (n) => defs.find((d) => d.name === n)
    const draft = byName('taskboard_draft')
    const draftUpdate = byName('taskboard_draft_update')
    check('draft：两个起草工具已注册且人设围栏不含它们', draft !== undefined && draftUpdate !== undefined)
    // 起草：进 backlog + 系统评论留痕 + 官方标题（ToolDef.execute 返回原始对象）
    const created = draft.execute({ project_id: 'ws-1', title: '重构登录模块', description: '自包含描述', priority: 'high', new_category: '规划' })
    const t0 = created.task
    check('draft：起草直接落 backlog（不进 todo，批准权归人类）', t0.status === 'backlog' && t0.priority === 'high' && t0.categoryId === 'cat-1')
    const comments0 = draftStore.comments.filter((c) => c.taskId === t0.id)
    check('draft：起草附规划助手系统评论', comments0.length === 1 && comments0[0].author === 'aido:planner' && comments0[0].system === true)
    check('draft：presentCall 官方标题', draft.presentCall({ title: '重构登录模块' }).title === '起草任务: 重构登录模块'
      && draft.presentCall({ title: 'x' }).card === 'generic')
    // 改草稿：CAS 生效 + 状态守门
    const stale = (() => { try { draftUpdate.execute({ task_id: t0.id, expected_version: t0.version + 3, title: 'x' }); return null } catch (e) { return e } })()
    check('draft：CAS 版本不符拒绝', stale !== null && stale.code === 'TASK_STALE_VERSION')
    const updated = draftUpdate.execute({ task_id: t0.id, expected_version: t0.version, description: '改后的自包含描述' })
    check('draft：backlog 内可 CAS 修改', updated.task.version === t0.version + 1 && updated.task.description === '改后的自包含描述')
    // 人类 approve（backlog → todo）后规划助手不得再改
    draftDomain.humanTransition({ taskId: t0.id, version: updated.task.version, action: 'approve' })
    const refused = (() => { try { draftUpdate.execute({ task_id: t0.id, expected_version: updated.task.version + 1, title: 'y' }); return null } catch (e) { return e } })()
    check('draft：approve 进入 todo 后拒绝再改（改权归人类/Worker 流程）', refused !== null && refused.code === 'TASK_INVALID_TRANSITION')
    // 官方 presentCall 覆盖既有任务板工具（DSH-20 工具官方面板）
    check('draft：既有任务板工具都有官方调用视图', defs.every((d) => d.name !== 'taskboard_list' || d.presentCall({}).title === '查看任务列表')
      && byName('taskboard_claim').presentCall({ task_id: 'T1' }).title === '认领任务 T1')
  }

  // ---- DSH-49：验收清单工具（taskboard_plan_acceptance）——规划助手专用 upsert 评论 + 提示固化 ----
  {
    const { createAgentOps } = require(OUT.agent)
    const { buildToolDefs } = require(OUT.tools)
    const { composePlanner, plannerPrompt, PLANNER_DENIED_TOOLS } = require(OUT.planner)
    const accStore = {
      projects: [{ id: 'ws-49', key: 'ACC', name: '验收项目', path: '/tmp/acc', categories: [], createdAt: '' }],
      tasks: [], comments: [], seq: {}, automation: {},
    }
    const accDomain = require(OUT.domain).createDomain({ store: accStore, persist() {}, presets })
    const accOps = createAgentOps({ store: accStore, persist() {}, domain: accDomain })
    const PLANNER = { agent: { id: 'aido-chat-ws49-1-abcd1234' } } // 规划助手会话身份（CHAT_SESSION_PREFIX 前缀）
    const WORKER = { agent: { id: 'taskboard-auto-worker-x' } }    // Worker 会话身份
    const commentsOf = (taskId) => accStore.comments.filter((c) => c.taskId === taskId)
    const row49 = (taskId) => accStore.tasks.find((t) => t.id === taskId)
    let threw49 = 'no'

    // fixture：起草主任务（backlog 即可写清单，与 taskboard_comment 同语义；起草自带 1 条系统评论）
    const t49 = accDomain.draftTask({ projectId: 'ws-49', title: '验收协同主任务', description: 'desc' }).task
    check('DSH-49 前置：起草任务 v1 且带 1 条系统评论', row49(t49.id).version === 1 && commentsOf(t49.id).length === 1)

    // 1) 首次调用：追加「📋 验收清单」评论（kind 标记正确，标题固定在正文首行）
    const r1 = accOps.agentPlanAcceptance({ task_id: t49.id, expected_version: row49(t49.id).version, checklist: 'v1 清单内容' }, PLANNER)
    const cmts1 = commentsOf(t49.id)
    const cl1 = cmts1.find((c) => c.kind === 'acceptance-checklist')
    check('DSH-49 首次调用追加「📋 验收清单」评论（kind 标记正确 + 作者署名会话 id + 非系统评论）',
      cl1 !== undefined && cl1.body.startsWith('## 📋 验收清单') && cl1.body.includes('v1 清单内容')
      && cl1.author === PLANNER.agent.id && cl1.system === false
      && cmts1.length === 2 && r1.checklist.updated === false && r1.task.version === 2)

    // 2) 二次调用：原位替换正文——评论总数不变、旧版本消失、id/位置/创建时间不变（更新走任务版本）
    const cl1Id = cl1.id
    const cl1At = cl1.at
    const cl1Pos = cmts1.indexOf(cl1)
    const r2 = accOps.agentPlanAcceptance({ task_id: t49.id, expected_version: r1.task.version, checklist: 'v2 清单内容（更新）' }, PLANNER)
    const cmts2 = commentsOf(t49.id)
    const cl2 = cmts2.find((c) => c.kind === 'acceptance-checklist')
    check('DSH-49 二次调用原位替换：总数不变、旧正文消失、id/位置/创建时间不变、updated=true',
      cmts2.length === 2 && !cmts2.some((c) => c.body.includes('v1 清单内容'))
      && cl2.body.includes('v2 清单内容（更新）') && cl2.id === cl1Id && cl2.at === cl1At
      && cmts2.indexOf(cl2) === cl1Pos && r2.checklist.updated === true && r2.task.version === 3)

    // 3) 守卫：Worker 会话 / 未署名调用拒 TASK_FORBIDDEN，且不产生任何副作用
    threw49 = 'no'
    try { accOps.agentPlanAcceptance({ task_id: t49.id, expected_version: 3, checklist: 'worker 乱写' }, WORKER) } catch (e) { threw49 = e.code }
    check('DSH-49 Worker 会话身份调用拒 TASK_FORBIDDEN', threw49 === 'TASK_FORBIDDEN')
    threw49 = 'no'
    try { accOps.agentPlanAcceptance({ task_id: t49.id, expected_version: 3, checklist: '匿名调用' }) } catch (e) { threw49 = e.code }
    check('DSH-49 未署名调用同样拒 TASK_FORBIDDEN', threw49 === 'TASK_FORBIDDEN')
    check('DSH-49 被拒调用零副作用（评论数与版本都不动）',
      commentsOf(t49.id).length === 2 && row49(t49.id).version === 3
      && commentsOf(t49.id).find((c) => c.kind === 'acceptance-checklist').body.includes('v2 清单内容（更新）'))

    // 4) 入参与 CAS：空 checklist 拒 TASK_INVALID_INPUT；旧版本拒 TASK_STALE_VERSION（与既有评论同款）
    threw49 = 'no'
    try { accOps.agentPlanAcceptance({ task_id: t49.id, expected_version: 3, checklist: '   ' }, PLANNER) } catch (e) { threw49 = e.code }
    check('DSH-49 空 checklist 拒 TASK_INVALID_INPUT', threw49 === 'TASK_INVALID_INPUT')
    threw49 = 'no'
    try { accOps.agentPlanAcceptance({ task_id: t49.id, expected_version: 1, checklist: '过期版本' }, PLANNER) } catch (e) { threw49 = e.code }
    check('DSH-49 旧版本 CAS 拒 TASK_STALE_VERSION（对齐既有 taskboard_comment）', threw49 === 'TASK_STALE_VERSION')

    // 5) 既有评论功能回归不变：agentComment 照常追加且不带 kind，upsert 只动清单评论
    accOps.agentComment({ task_id: t49.id, expected_version: 3, body: '普通评论回归' }, PLANNER)
    const cmts5 = commentsOf(t49.id)
    check('DSH-49 既有评论功能回归不变（agentComment 正常追加、kind 只在清单评论上）',
      cmts5.length === 3 && cmts5.some((c) => c.body === '普通评论回归' && c.kind === undefined)
      && cmts5.filter((c) => c.kind === 'acceptance-checklist').length === 1)

    // 6) upsert 按任务隔离：给另一任务写清单，互不影响
    const t49b = accDomain.draftTask({ projectId: 'ws-49', title: '另一主任务' }).task
    accOps.agentPlanAcceptance({ task_id: t49b.id, expected_version: row49(t49b.id).version, checklist: 'B 的清单' }, PLANNER)
    check('DSH-49 upsert 按任务隔离（A/B 各保留一份清单）',
      commentsOf(t49.id).filter((c) => c.kind === 'acceptance-checklist').length === 1
      && commentsOf(t49b.id).filter((c) => c.kind === 'acceptance-checklist').length === 1
      && commentsOf(t49b.id).find((c) => c.kind === 'acceptance-checklist').body.includes('B 的清单'))

    // 7) 工具层接线：taskboard_plan_acceptance 已注册、描述含三段结构、execute 走 agentOps
    const paTool = buildToolDefs(accDomain, accOps).find((d) => d.name === 'taskboard_plan_acceptance')
    check('DSH-49 工具已注册且描述含清单三段结构关键词与 upsert 语义',
      paTool !== undefined && paTool.description.includes('📋 验收清单')
      && paTool.description.includes('最终产物想象') && paTool.description.includes('分步验收流程') && paTool.description.includes('分工')
      && paTool.description.includes('acceptance-checklist') && paTool.description.includes('TASK_FORBIDDEN'))
    check('DSH-49 presentCall 官方标题「写验收清单」', paTool.presentCall({ task_id: 'T9' }).title === '写验收清单 T9')
    const viaTool = paTool.execute({ task_id: t49.id, expected_version: row49(t49.id).version, checklist: 'v3 经工具层写入' }, PLANNER)
    check('DSH-49 工具层 execute 生效且 upsert 幂等（同类评论仍只有一份）',
      viaTool.task.version === 5 && viaTool.checklist.updated === true
      && commentsOf(t49.id).filter((c) => c.kind === 'acceptance-checklist').length === 1
      && commentsOf(t49.id).find((c) => c.kind === 'acceptance-checklist').body.includes('v3 经工具层写入'))

    // 8) 助手可见性：composePlanner 围栏不屏蔽本工具（对照：taskboard_comment 在屏蔽名单内）
    const denied49 = []
    const composed49 = composePlanner({
      get(key) {
        if (key === 'systemPrompt') return { section() {}, context() {} }
        if (key === 'tools') return { restrict(f) { denied49.push(f.deny[0]) } }
        return undefined
      },
      on() { return () => {} },
    }, { cwd: '/tmp/acc', log: () => {}, logErr: () => {} })
    check('DSH-49 composePlanner 围栏不屏蔽本工具（助手可见性）',
      !PLANNER_DENIED_TOOLS.includes('taskboard_plan_acceptance')
      && !composed49.denied.includes('taskboard_plan_acceptance')
      && composed49.denied.includes('taskboard_comment'))

    // 9) plannerPrompt 固化清单三段结构与起草/更新/裁决规则
    const prompt49 = plannerPrompt('/tmp/acc')
    check('DSH-49 plannerPrompt 含清单三段结构关键词与起草/更新/裁决规则',
      prompt49.includes('最终产物想象') && prompt49.includes('分步验收流程') && prompt49.includes('分工')
      && prompt49.includes('taskboard_plan_acceptance') && prompt49.includes('📋 验收清单')
      && prompt49.includes('立即') && prompt49.includes('最新清单')
      && prompt49.includes('人类亲验') && prompt49.includes('构建/静态检查'))
  }

  // ---- DSH-30：主任务一键批准（approve 级联迁移全部 backlog 后代 → 待认领） ----
  {
    // 独立 store + 独立 rpc handler：级联断言不污染主 fixture；domain persist 计数验证「一次收口」
    const cascStore = {
      projects: [{ id: 'ws-1', key: 'TK', name: '测试项目', path: '/tmp/proj', categories: [], createdAt: '' }],
      tasks: [], comments: [], seq: {}, automation: {},
    }
    let domainPersists = 0
    const cascDomain = require(OUT.domain).createDomain({ store: cascStore, persist() { domainPersists += 1 }, presets })
    const cascHandler = createRpcHandler({ loaded: Promise.resolve(), store: cascStore, persist() {}, syncWorkspaces() {}, domain: cascDomain, scheduler, presets, sessionView })
    const cascRpc = async (method, args) => {
      const res = makeRes()
      await cascHandler(makeReq({ method, args }), res)
      return JSON.parse(res.body)
    }
    const mkTask = async (title, parentTaskId) => {
      const r = await cascRpc('taskboard.task.create', { projectId: 'ws-1', title, startStatus: 'backlog', ...(parentTaskId !== undefined ? { parentTaskId } : {}) })
      return r.data.task
    }
    const rowOf = (id) => cascStore.tasks.find((t) => t.id === id)

    // 结构：M → A、B（backlog）、G（A 的孙代，backlog）、S-todo / S-inreview / S-done（非 backlog 应跳过）
    const m = await mkTask('主任务 M')
    const a = await mkTask('子任务 A', m.id)
    const b = await mkTask('子任务 B', m.id)
    const g = await mkTask('孙任务 G', a.id)
    const sTodo = await mkTask('已批准子任务', m.id)
    const sInReview = await mkTask('验收中子任务', m.id)
    const sDone = await mkTask('已完成子任务', m.id)
    // 造非 backlog 后代（fixture 造数直接置状态；真实路径由人类权威迁移产生）
    rowOf(sTodo.id).status = 'todo'
    rowOf(sInReview.id).status = 'in_review'
    rowOf(sInReview.id).claimedBy = 'taskboard-auto-x'
    rowOf(sDone.id).status = 'done'

    const versionsBefore = new Map(cascStore.tasks.map((t) => [t.id, t.version]))
    const persistsBefore = domainPersists
    // RPC 全参透传（rpc.ts 无字段白名单）：cascade 经 taskboard.task.transition 直达 domain
    const resp = await cascRpc('taskboard.task.transition', { taskId: m.id, version: m.version, action: 'approve', cascade: true })
    const moved = resp.ok === true ? resp.data.cascade : []
    const skipped = resp.ok === true ? resp.data.skipped : []
    check('DSH-30 级联：主任务 approve 成功，返回恒含 cascade/skipped 明细字段',
      resp.ok === true && resp.data.task.status === 'todo' && Array.isArray(moved) && Array.isArray(skipped))
    check('DSH-30 级联：2 个 backlog 子任务 + 1 个 backlog 孙代全部迁移 todo（from/to 记录 + id/identifier/title）',
      moved.length === 3
      && moved.every((x) => typeof x.id === 'string' && typeof x.identifier === 'string' && typeof x.title === 'string')
      && moved.some((x) => x.id === a.id && x.from === 'backlog' && x.to === 'todo')
      && moved.some((x) => x.id === b.id && x.from === 'backlog' && x.to === 'todo')
      && moved.some((x) => x.id === g.id && x.from === 'backlog' && x.to === 'todo'))
    check('DSH-30 级联：todo/in_review/done 后代跳过且列于 skipped（原状态记录）',
      skipped.length === 3
      && skipped.every((x) => typeof x.identifier === 'string' && typeof x.title === 'string')
      && skipped.some((x) => x.id === sTodo.id && x.status === 'todo')
      && skipped.some((x) => x.id === sInReview.id && x.status === 'in_review')
      && skipped.some((x) => x.id === sDone.id && x.status === 'done'))
    check('DSH-30 级联：主任务与 3 个迁移后代各自 version+1，跳过后代版本不动',
      cascStore.tasks.every((t) => ([m.id, a.id, b.id, g.id].includes(t.id)
        ? t.version === versionsBefore.get(t.id) + 1
        : t.version === versionsBefore.get(t.id))))
    check('DSH-30 级联：迁移后代 claimedBy 清空（含孙代，落在待认领列即被任何会话可认领）',
      [a, b, g].every((t) => rowOf(t.id).claimedBy === null && rowOf(t.id).status === 'todo'))
    check('DSH-30 级联：每个迁移后代带系统评论「随主任务 … 一键批准 → 待认领」',
      [a, b, g].every((t) => cascStore.comments.some((c) => c.taskId === t.id && c.system === true
        && c.body.includes(`随主任务 ${m.identifier} 一键批准 → 待认领`))))
    check('DSH-30 级联：跳过的后代不写系统评论', [sTodo, sInReview, sDone].every((t) => !cascStore.comments.some((c) => c.taskId === t.id)))
    check('DSH-30 级联：一次 persist() 收口（整次级联迁移恰好落盘一次）', domainPersists === persistsBefore + 1)

    // 子任务自身 approve 不级联：不带 cascade 参数——即使自己有 backlog 后代也不动它们
    const m2 = await mkTask('主任务 N')
    const c2 = await mkTask('子任务 N1', m2.id)
    const g2 = await mkTask('孙任务 N2', c2.id)
    const resp2 = await cascRpc('taskboard.task.transition', { taskId: c2.id, version: c2.version, action: 'approve' })
    check('DSH-30 缺省 approve：仅自身迁移，主任务/孙代保持 backlog，cascade/skipped 为空数组（字段保持返回）',
      resp2.ok === true && resp2.data.task.status === 'todo'
      && rowOf(m2.id).status === 'backlog' && rowOf(g2.id).status === 'backlog'
      && Array.isArray(resp2.data.cascade) && resp2.data.cascade.length === 0
      && Array.isArray(resp2.data.skipped) && resp2.data.skipped.length === 0)
    // cascade=false 显式关闭：与缺省行为一致
    const resp2b = await cascRpc('taskboard.task.transition', { taskId: m2.id, version: rowOf(m2.id).version, action: 'approve', cascade: false })
    check('DSH-30 cascade=false：行为与缺省一致（主任务自身迁移，孙代不动）',
      resp2b.ok === true && resp2b.data.task.status === 'todo'
      && rowOf(g2.id).status === 'backlog' && resp2b.data.cascade.length === 0 && resp2b.data.skipped.length === 0)
    // DSH-41：cascade 仅随 approve/cancel/reopen/accept 生效——unblock/return_todo 携带直接拒绝
    //（实现取向：不静默忽略，与注释/README 一致；深层断言见下方 DSH-41 专段）
    const resp3 = await cascRpc('taskboard.task.transition', { taskId: m2.id, version: rowOf(m2.id).version, action: 'unblock', cascade: true })
    check('DSH-41 cascade 白名单：unblock 携带 cascade 拒 TASK_INVALID_INPUT（错误信息列出支持动作）',
      resp3.ok === false && resp3.code === 'TASK_INVALID_INPUT' && rowOf(m2.id).status === 'todo'
      && ['approve', 'cancel', 'reopen', 'accept'].every((k) => resp3.message.includes(k)))

    // 防御性 visited：存量脏数据 parentTaskId 成环（正常 domain 路径造不出，人类改挂/DSH-29 前的旧数据防御）
    // 造环：R 的 parent 指向 X、X 指向 Y、Y 指回 R——级联展开必须不挂死
    const r0 = await mkTask('环主任务 R')
    const x = await mkTask('环 X', r0.id)
    const y = await mkTask('环 Y', x.id)
    rowOf(r0.id).parentTaskId = x.id
    rowOf(x.id).parentTaskId = y.id
    rowOf(y.id).parentTaskId = r0.id
    const resp4 = await cascRpc('taskboard.task.transition', { taskId: r0.id, version: rowOf(r0.id).version, action: 'approve', cascade: true })
    check('DSH-30 防御性 visited：环数据级联不挂死，环上 backlog 后代正常迁移',
      resp4.ok === true && resp4.data.cascade.length === 2
      && rowOf(x.id).status === 'todo' && rowOf(y.id).status === 'todo')
  }

  // ---- DSH-41：级联泛化（cascade 扩展到 cancel / reopen / accept） ----
  {
    // 独立 store + 独立 rpc handler：persist 计数验证每个级联动作「一次收口」
    const cascStore = {
      projects: [{ id: 'ws-1', key: 'TK', name: '测试项目', path: '/tmp/proj', categories: [], createdAt: '' }],
      tasks: [], comments: [], seq: {}, automation: {},
    }
    let domainPersists = 0
    const cascDomain = require(OUT.domain).createDomain({ store: cascStore, persist() { domainPersists += 1 }, presets })
    const cascHandler = createRpcHandler({ loaded: Promise.resolve(), store: cascStore, persist() {}, syncWorkspaces() {}, domain: cascDomain, scheduler, presets, sessionView })
    const cascRpc = async (method, args) => {
      const res = makeRes()
      await cascHandler(makeReq({ method, args }), res)
      return JSON.parse(res.body)
    }
    // startStatus 直接建 todo（createTask 合法起始态）；非 todo 起始态由 fixture 直改（同 DSH-30 段约定）
    const mkTask = async (title, parentTaskId) => {
      const r = await cascRpc('taskboard.task.create', { projectId: 'ws-1', title, startStatus: 'todo', ...(parentTaskId !== undefined ? { parentTaskId } : {}) })
      return r.data.task
    }
    const rowOf = (id) => cascStore.tasks.find((t) => t.id === id)

    // 场景 1：级联 cancel——主任务(todo) + 2 todo 子任务 + 1 in_progress 孙代全部取消；done 后代跳过
    const mc = await mkTask('批量取消主任务 MC')
    const ca = await mkTask('取消子任务 CA', mc.id)
    const cb = await mkTask('取消子任务 CB', mc.id)
    const cg = await mkTask('取消孙任务 CG', ca.id)
    const cd = await mkTask('已完成后代 CD', cb.id)
    rowOf(cg.id).status = 'in_progress'
    rowOf(cg.id).claimedBy = 'taskboard-auto-w1'
    rowOf(cd.id).status = 'done'
    const versC = new Map(cascStore.tasks.map((t) => [t.id, t.version]))
    const persistsBefore = domainPersists
    const respCancel = await cascRpc('taskboard.task.transition', { taskId: mc.id, version: mc.version, action: 'cancel', cascade: true })
    const movedC = respCancel.ok === true ? respCancel.data.cascade : []
    check('DSH-41 级联 cancel：主任务 todo → canceled，返回恒含 cascade/skipped 明细字段',
      respCancel.ok === true && respCancel.data.task.status === 'canceled' && Array.isArray(movedC) && Array.isArray(respCancel.data.skipped))
    check('DSH-41 级联 cancel：2 个 todo 子任务 + 1 个 in_progress 孙代全部迁移 canceled（from 记录原状态）',
      movedC.length === 3
      && movedC.some((x) => x.id === ca.id && x.from === 'todo' && x.to === 'canceled')
      && movedC.some((x) => x.id === cb.id && x.from === 'todo' && x.to === 'canceled')
      && movedC.some((x) => x.id === cg.id && x.from === 'in_progress' && x.to === 'canceled'))
    check('DSH-41 级联 cancel：done 后代进 skipped（原状态记录，status 不变）',
      respCancel.data.skipped.length === 1
      && respCancel.data.skipped.some((x) => x.id === cd.id && x.status === 'done')
      && rowOf(cd.id).status === 'done')
    check('DSH-41 级联 cancel：主任务与 3 个迁移后代 status=canceled、version+1、claimedBy 清空（in_progress 后代取消即终态，与单任务取消一致）',
      [mc, ca, cb, cg].every((t) => rowOf(t.id).status === 'canceled'
        && rowOf(t.id).version === versC.get(t.id) + 1 && rowOf(t.id).claimedBy === null))
    check('DSH-41 级联 cancel：每个迁移后代带系统评论「随主任务 X-XX 一键取消」',
      [ca, cb, cg].every((t) => cascStore.comments.some((c) => c.taskId === t.id && c.system === true
        && c.body.includes(`随主任务 ${mc.identifier} 一键取消`))))
    check('DSH-41 级联 cancel：跳过后代不写评论、版本不动；整次级联恰一次 persist() 收口',
      !cascStore.comments.some((c) => c.taskId === cd.id)
      && rowOf(cd.id).version === versC.get(cd.id)
      && domainPersists === persistsBefore + 1)

    // 场景 2：级联 reopen——主任务(canceled) 与 done/canceled 后代全部重开为 todo；活跃后代跳过
    const mr = await mkTask('批量重开主任务 MR')
    const ra = await mkTask('已完成子任务 RA', mr.id)
    const rb = await mkTask('已取消子任务 RB', mr.id)
    const rt = await mkTask('进行中后代 RT', mr.id)
    rowOf(mr.id).status = 'canceled'
    rowOf(ra.id).status = 'done'
    rowOf(rb.id).status = 'canceled'
    rowOf(rt.id).status = 'in_progress'
    const versR = new Map(cascStore.tasks.map((t) => [t.id, t.version]))
    const respReopen = await cascRpc('taskboard.task.transition', { taskId: mr.id, version: rowOf(mr.id).version, action: 'reopen', cascade: true })
    const movedR = respReopen.ok === true ? respReopen.data.cascade : []
    check('DSH-41 级联 reopen：主任务 canceled → todo；done/canceled 后代全部重开 todo（from 原状态记录）',
      respReopen.ok === true && respReopen.data.task.status === 'todo'
      && movedR.length === 2
      && movedR.some((x) => x.id === ra.id && x.from === 'done' && x.to === 'todo')
      && movedR.some((x) => x.id === rb.id && x.from === 'canceled' && x.to === 'todo')
      && rowOf(ra.id).status === 'todo' && rowOf(rb.id).status === 'todo')
    check('DSH-41 级联 reopen：in_progress 后代进 skipped；重开迁移 version+1、带系统评论「一键重开」',
      respReopen.data.skipped.length === 1
      && respReopen.data.skipped.some((x) => x.id === rt.id && x.status === 'in_progress')
      && rowOf(rt.id).status === 'in_progress' && rowOf(rt.id).version === versR.get(rt.id)
      && [ra, rb].every((t) => rowOf(t.id).version === versR.get(t.id) + 1
        && cascStore.comments.some((c) => c.taskId === t.id && c.system === true
          && c.body.includes(`随主任务 ${mr.identifier} 一键重开`))))

    // 场景 3：级联 accept——主任务(in_review) 与 in_review 后代（含孙代）全部验收通过 → done；done 后代跳过
    const ma = await mkTask('批量验收主任务 MA')
    const aa = await mkTask('验收子任务 AA', ma.id)
    const ab = await mkTask('验收子任务 AB', ma.id)
    const ag = await mkTask('验收孙任务 AG', aa.id)
    const ad = await mkTask('已完成后代 AD', ab.id)
    rowOf(ma.id).status = 'in_review'
    rowOf(aa.id).status = 'in_review'
    rowOf(aa.id).claimedBy = 'taskboard-auto-w2'
    rowOf(ab.id).status = 'in_review'
    rowOf(ag.id).status = 'in_review'
    rowOf(ag.id).claimedBy = 'taskboard-auto-w3'
    rowOf(ad.id).status = 'done'
    const versA = new Map(cascStore.tasks.map((t) => [t.id, t.version]))
    const respAccept = await cascRpc('taskboard.task.transition', { taskId: ma.id, version: rowOf(ma.id).version, action: 'accept', cascade: true })
    const movedA = respAccept.ok === true ? respAccept.data.cascade : []
    check('DSH-41 级联 accept：主任务 in_review → done，in_review 后代（含孙代）全部验收通过',
      respAccept.ok === true && respAccept.data.task.status === 'done'
      && movedA.length === 3
      && movedA.some((x) => x.id === aa.id && x.from === 'in_review' && x.to === 'done')
      && movedA.some((x) => x.id === ab.id && x.from === 'in_review' && x.to === 'done')
      && movedA.some((x) => x.id === ag.id && x.from === 'in_review' && x.to === 'done'))
    check('DSH-41 级联 accept：done 后代跳过；验收迁移 version+1、claimedBy 清空（Worker 会话交还）',
      respAccept.data.skipped.length === 1 && respAccept.data.skipped.some((x) => x.id === ad.id && x.status === 'done')
      && [ma, aa, ab, ag].every((t) => rowOf(t.id).status === 'done'
        && rowOf(t.id).version === versA.get(t.id) + 1 && rowOf(t.id).claimedBy === null)
      && rowOf(ad.id).version === versA.get(ad.id) && rowOf(ad.id).status === 'done')
    check('DSH-41 级联 accept：每个迁移后代带系统评论「一键验收」',
      [aa, ab, ag].every((t) => cascStore.comments.some((c) => c.taskId === t.id && c.system === true
        && c.body.includes(`随主任务 ${ma.identifier} 一键验收`))))

    // 场景 4：unblock / return_todo 不支持级联——携带 cascade 拒 TASK_INVALID_INPUT（错误信息列支持动作），
    // 不带 cascade 的单任务操作行为不变
    const mb = await mkTask('受阻主任务 MB')
    rowOf(mb.id).status = 'blocked'
    const respUnblock = await cascRpc('taskboard.task.transition', { taskId: mb.id, version: rowOf(mb.id).version, action: 'unblock', cascade: true })
    check('DSH-41 cascade 白名单：unblock 携带 cascade 拒 TASK_INVALID_INPUT（错误信息列出 approve/cancel/reopen/accept，任务保持 blocked）',
      respUnblock.ok === false && respUnblock.code === 'TASK_INVALID_INPUT'
      && ['approve', 'cancel', 'reopen', 'accept'].every((k) => respUnblock.message.includes(k))
      && rowOf(mb.id).status === 'blocked')
    const respUnblockPlain = await cascRpc('taskboard.task.transition', { taskId: mb.id, version: rowOf(mb.id).version, action: 'unblock' })
    check('DSH-41 unblock 不带 cascade：行为不变（blocked → todo，cascade/skipped 为空数组）',
      respUnblockPlain.ok === true && respUnblockPlain.data.task.status === 'todo'
      && respUnblockPlain.data.cascade.length === 0 && respUnblockPlain.data.skipped.length === 0)
    const mr2 = await mkTask('验收中任务 MR2')
    rowOf(mr2.id).status = 'in_review'
    const respReturn = await cascRpc('taskboard.task.transition', { taskId: mr2.id, version: rowOf(mr2.id).version, action: 'return_todo', cascade: true })
    check('DSH-41 cascade 白名单：return_todo 携带 cascade 同样拒 TASK_INVALID_INPUT（任务保持 in_review）',
      respReturn.ok === false && respReturn.code === 'TASK_INVALID_INPUT' && rowOf(mr2.id).status === 'in_review')

    // 场景 5：环数据防御对泛化后的级联同样生效——cancel 级联在父链成环的存量脏数据上不挂死
    const r2 = await mkTask('环主任务 R2')
    const x2 = await mkTask('环 X2', r2.id)
    const y2 = await mkTask('环 Y2', x2.id)
    rowOf(r2.id).parentTaskId = x2.id
    rowOf(x2.id).parentTaskId = y2.id
    rowOf(y2.id).parentTaskId = r2.id
    const respCycle = await cascRpc('taskboard.task.transition', { taskId: r2.id, version: rowOf(r2.id).version, action: 'cancel', cascade: true })
    check('DSH-41 防御性 visited：cancel 级联遇环数据不挂死，环上 todo 后代正常取消',
      respCycle.ok === true && respCycle.data.cascade.length === 2
      && rowOf(x2.id).status === 'canceled' && rowOf(y2.id).status === 'canceled')
  }

  // ---- DSH-43：整链行为证据——maxConcurrent=1 + 主任务一键批准含 2 个并行子任务 ----
  // 全链路走真实代码：RPC 级联批准（domain.humanTransition cascade）→ 真实调度器（createScheduler
  // 容量差额派工）。断言：批准成功（主任务 + 2 个并行子任务全部迁到待认领）+ 调度器行为与容量一致
  // （容量 1 下每轮至多 1 个派工；主任务作为聚合收尾被依赖序闸门排到最后）。client 侧的容量告警
  // toast 由 memtest.client.cjs 的 DSH-43 段用真实构建产物断言，这里锁定 host 数据侧事实。
  {
    const chainStore = {
      projects: [{ id: 'ws-chain', key: 'CHN', name: 'chain', path: '/tmp/chain', categories: [], createdAt: '' }],
      tasks: [], comments: [], seq: {}, automation: { 'ws-chain': { enabled: true, maxConcurrent: 1 } },
    }
    const chainDomain = require(OUT.domain).createDomain({ store: chainStore, persist() {}, presets })
    const chainHandler = createRpcHandler({ loaded: Promise.resolve(), store: chainStore, persist() {}, syncWorkspaces() {}, domain: chainDomain, scheduler, presets, sessionView })
    const chainRpc = async (method, args) => {
      const res = makeRes()
      await chainHandler(makeReq({ method, args }), res)
      return JSON.parse(res.body)
    }
    const cmk = async (title, parentTaskId) => {
      const r = await chainRpc('taskboard.task.create', { projectId: 'ws-chain', title, startStatus: 'backlog', ...(parentTaskId !== undefined ? { parentTaskId } : {}) })
      return r.data.task
    }
    const crow = (id) => chainStore.tasks.find((t) => t.id === id)

    // 主任务 + 2 个并行子任务（不声明 dependsOn = 并行候选，同挂主任务）
    const m = await cmk('聚合主任务')
    const p1 = await cmk('并行子任务一', m.id)
    const p2 = await cmk('并行子任务二', m.id)
    check('DSH-43 链路前置：2 个并行子任务同挂主任务且均无 dependsOn（并行候选）',
      chainStore.tasks.filter((t) => t.parentTaskId === m.id).length === 2
      && [p1, p2].every((t) => crow(t.id).dependsOn === null && crow(t.id).status === 'backlog'))

    // 第 1 环：一键批准（cascade）——批准成功，主任务 + 2 个并行子任务全部进待认领
    const respA = await chainRpc('taskboard.task.transition', { taskId: m.id, version: m.version, action: 'approve', cascade: true })
    check('DSH-43 批准成功：cascade 批准把主任务与 2 个并行子任务全部迁到待认领（无跳过）',
      respA.ok === true && respA.data.task.status === 'todo'
      && respA.data.cascade.length === 2 && respA.data.skipped.length === 0
      && [p1, p2].every((t) => crow(t.id).status === 'todo' && crow(t.id).claimedBy === null))

    // 第 2 环：容量事实——待认领数 3（主任务 1 + 并行子任务 2）> 项目并发上限 1，
    // 即 client 容量告警（DSH-40 文案）的触发条件在真实 host 响应上成立
    check('DSH-43 容量事实：待认领任务数 3 > 项目并发上限 1（client 容量告警的触发条件成立）',
      1 + respA.data.cascade.length === 3 && chainStore.automation['ws-chain'].maxConcurrent === 1)

    // 第 3 环：真实调度器——容量 1 下每轮至多 1 个派工；主任务被依赖序闸门排到最后
    const chainAgents = { created: [] }
    const chainScheduler = createScheduler({
      g: {
        agents: { async create(o) { chainAgents.created.push(o.sessionId); return { dispose() {}, agent: { followup() {}, whenIdle: async () => {} } } } },
        agentDefaultModel: { currentSelection: () => ({ provider: 'deepseek', model: 'm1' }) },
        agentPresets: { async mount() {} },
      },
      log: () => {}, logErr: () => {},
      store: chainStore,
      syncWorkspaces() {}, projectPath: () => '/tmp/chain',
      presets: { defaultId: 'standard', known: () => true, list: () => [], refresh() {}, resolveWorkerPreset: async (w) => w || 'standard' },
      linker: { attachWorkerSession() {}, nameWorkerSession() {}, backfillWorkerSessions: async () => 0 },
      sessionView: { isLive: () => false, noteEnded() {}, recentlyEnded: () => [] },
      persist() {},
      hasOpenDependencies: (id) => chainDomain.hasOpenDependencies(id),
      relatedOf: (t) => chainDomain.relatedOf(t),
    })
    const settleChain = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms))
    chainScheduler.autoTick()
    await settleChain()
    check('DSH-43 调度：容量 1 第一轮只派 1 个（最旧的并行子任务一），不超发',
      chainAgents.created.length === 1 && typeof crow(p1.id).sessionId === 'string'
      && !crow(p2.id).sessionId && !crow(m.id).sessionId)
    // Worker 认领（in_progress + auto 认领）→ 容量占满，第二轮派工 0 个
    crow(p1.id).status = 'in_progress'
    crow(p1.id).claimedBy = crow(p1.id).sessionId
    chainScheduler.autoTick()
    await settleChain()
    check('DSH-43 调度：Worker 进行中容量占满，第二轮派工 0 个（每轮至多 1 个派工）',
      chainAgents.created.length === 1 && !crow(p2.id).sessionId)
    // 子任务一交验收（in_review 清认领）→ 活跃回落，第三轮按差额补派子任务二
    crow(p1.id).status = 'in_review'
    crow(p1.id).claimedBy = null
    chainScheduler.autoTick()
    await settleChain()
    check('DSH-43 调度：子任务一交验收后第三轮按差额补派子任务二（仍是每轮 1 个）',
      chainAgents.created.length === 2 && typeof crow(p2.id).sessionId === 'string')
    // 并行子任务二进行中 → 主任务（聚合收尾）仍被依赖序闸门挡住
    crow(p1.id).status = 'done'
    crow(p2.id).status = 'in_progress'
    crow(p2.id).claimedBy = crow(p2.id).sessionId
    check('DSH-43 依赖闸门：并行子任务未完成时主任务不进派工候选（聚合收尾语义）',
      !pickAutoEligibleTask('ws-chain', chainStore.tasks, (id) => chainDomain.hasOpenDependencies(id), undefined, 99).some((t) => t.id === m.id))
    crow(p2.id).status = 'done'
    crow(p2.id).claimedBy = null
    chainScheduler.autoTick()
    await settleChain()
    check('DSH-43 调度：两个并行子任务完成后主任务最后被派工（四轮累计 3 派，每轮至多 1 个）',
      chainAgents.created.length === 3 && typeof crow(m.id).sessionId === 'string'
      && crow(p1.id).status === 'done' && crow(p2.id).status === 'done')
  }

  // ---- DSH-45：规划助手模型配置——项目级「模型 + Max 推理等级」，独立于 Worker 派工模型 ----
  {
    const { createChatAdvisor, normalizeChatModelSelection } = require(OUT.chat)
    // 归一化纯函数：trim 采纳、effort 仅非空串保留（空串/非串视为无档位）、坏数据 undefined
    check('DSH-45 归一化：provider/model trim 采纳且 effort 非空串保留', (() => {
      const s = normalizeChatModelSelection({ provider: ' a ', model: ' b ', reasoningEffort: ' max ' })
      return s !== undefined && s.provider === 'a' && s.model === 'b' && s.reasoningEffort === 'max'
    })())
    check('DSH-45 归一化：effort 空串/非串视为无档位（不落字段）', (() => {
      const s1 = normalizeChatModelSelection({ provider: 'a', model: 'b', reasoningEffort: '  ' })
      const s2 = normalizeChatModelSelection({ provider: 'a', model: 'b', reasoningEffort: 3 })
      return s1 !== undefined && s1.reasoningEffort === undefined && s2 !== undefined && s2.reasoningEffort === undefined
    })())
    check('DSH-45 归一化：非对象/空 provider/缺 model 一律 undefined（hydrate 坏数据丢弃口径）',
      normalizeChatModelSelection(null) === undefined && normalizeChatModelSelection('junk') === undefined
      && normalizeChatModelSelection({ provider: '', model: 'b' }) === undefined
      && normalizeChatModelSelection({ provider: 'a' }) === undefined)

    // stub llm 服务（官方 buildModelCatalog 配方消费面）：prov-a 两模型（一带档位/一无档位），prov-b 拉取抛错
    const llmDouble = {
      async listProviders() { return [{ id: 'prov-a', name: 'Provider A' }, { id: 'prov-b', name: 'Provider B' }] },
      async listModels(pid) {
        if (pid === 'prov-a') return [{ id: 'model-efforts', name: 'Efforts 模型' }, { id: 'model-plain', name: 'Plain 模型' }]
        throw new Error('prov-b boom')
      },
      async resolveModelInfo(pid, mid) {
        if (pid === 'prov-a' && mid === 'model-efforts') {
          return { reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'max', name: 'Max' }], defaultEffort: 'max' } }
        }
        return {}
      },
    }
    /** host double：捕获 agents.create 入参与 setup 事件钩子；host/llm/fs 可按场景覆写 */
    const makeG = (opts = {}) => {
      const g = {
        created: [], disposed: 0, sent: [], handlers: null, lastListener: null,
        get(key) {
          if (key === 'fs') return 'fs' in opts ? opts.fs : undefined
          if (key === 'llm') return 'llm' in opts ? opts.llm : llmDouble
          return undefined
        },
        agents: { async create(o) {
          g.created.push(o)
          const handlers = {}
          g.handlers = handlers
          await o.setup({
            get(key) {
              if (key === 'systemPrompt') return { section() {}, context() {} }
              if (key === 'tools') return { restrict() {} }
              return undefined
            },
            on(event, fn) { handlers[event] = fn; return () => {} },
          })
          return { dispose() { g.disposed++ }, agent: { session: {}, followup(m) { g.sent.push(m) }, whenIdle: async () => {}, cancel() {} } }
        } },
        agentDefaultModel: { currentSelection: () => ('host' in opts ? opts.host : { provider: 'host-p', model: 'host-m' }) },
        agentPresets: { async mount() {} },
        sessionTitle: { rename() {} },
        tools: { get: () => undefined },
        on(event, fn) { if (event === 'session/event') g.lastListener = fn; return () => {} },
        effect(fn) { const d = fn(); return typeof d === 'function' ? d : undefined },
      }
      return g
    }
    const mkAdvisor = (g) => createChatAdvisor({
      g, log: () => {}, logErr: () => {},
      store: { projects: [{ id: 'ws-1', key: 'TK', name: '测试项目', path: '/tmp/proj', categories: [], createdAt: '' }], tasks: [], comments: [], seq: {}, automation: {} },
      projectPath: () => '/tmp/proj',
      presets: { defaultId: 'standard', refresh() {}, list() { return [] }, known() { return true }, resolveWorkerPreset: async (w) => w || 'standard' },
      linker: { attachWorkerSession() {}, nameWorkerSession() {}, backfillWorkerSessions: async () => 0 },
    })
    const settle = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms))
    /** 驱动 installModelSelection 注册的钩子：assemble（记快照）→ request（覆写请求头） */
    const drive = async (handlers) => {
      const assembled = await handlers['system-prompt/assemble']('e', 'c', async () => ({ variables: { old: 1 } }))
      const req = await handlers['agent/request']('e', async () => ({ provider: 'orig', model: 'orig' }))
      return { assembled, req }
    }

    // 1) chat.models 三形态：正常目录 / 单 provider 失败 / llm 缺失 / listProviders 失败
    {
      const g = makeG()
      const chat = mkAdvisor(g)
      let r = await chat.models({ projectId: 'ws-1' })
      const effortsModel = r.groups.length > 0 ? r.groups[0].models.find((m) => m.id === 'model-efforts') : null
      check('DSH-45 models：正常目录按 provider 分组且带推理档位（efforts + defaultEffort）',
        r.groups.length === 1 && r.groups[0].name === 'Provider A' && r.groups[0].models.length === 2
        && effortsModel !== null && effortsModel.reasoning.efforts.length === 2
        && effortsModel.reasoning.efforts[0].id === 'low' && effortsModel.reasoning.defaultEffort === 'max')
      check('DSH-45 models：无档位模型不带 reasoning 字段',
        r.groups[0].models.find((m) => m.id === 'model-plain').reasoning === undefined)
      check('DSH-45 models：单 provider 失败进 failures 不拖垮其余分组（不炸）',
        r.failures.length === 1 && r.failures[0].id === 'prov-b' && r.failures[0].message.includes('boom'))
      check('DSH-45 models：effective/custom 照常返回（未配置 = Host 选择 + custom false）',
        r.effective !== null && r.effective.provider === 'host-p' && r.effective.model === 'host-m' && r.custom === false)
      // 目录外自定义选择照实回显（catalog membership 是 advisory）
      await chat.setmodel({ projectId: 'ws-1', provider: 'out-cat', model: 'ghost-model', reasoningEffort: 'max' })
      r = await chat.models({ projectId: 'ws-1' })
      check('DSH-45 models：目录外自定义选择照实回显（advisory 口径）',
        r.custom === true && r.effective.provider === 'out-cat' && r.effective.model === 'ghost-model')
      // llm 服务缺失：目录降级为空，effective/custom 照常
      const chatNoLlm = mkAdvisor(makeG({ llm: undefined }))
      r = await chatNoLlm.models({ projectId: 'ws-1' })
      check('DSH-45 models：llm 缺失降级（groups/failures 空 + effective 照常）',
        r.groups.length === 0 && r.failures.length === 0 && r.effective !== null && r.effective.model === 'host-m' && r.custom === false)
      // listProviders 整体失败：同样降级为空、不抛错
      const chatBadLlm = mkAdvisor(makeG({ llm: { listProviders: async () => { throw new Error('llm down') }, listModels() { return [] }, resolveModelInfo() { return {} } } }))
      r = await chatBadLlm.models({ projectId: 'ws-1' })
      check('DSH-45 models：listProviders 失败整目录降级为空且不抛错',
        r.groups.length === 0 && r.failures.length === 0 && r.effective.provider === 'host-p')
    }

    // 2) 活 ref 原地更新 + 官方清除语义 + 创建钉住/清除回退 + status 生效回显
    {
      const g = makeG()
      const chat = mkAdvisor(g)
      await chat.send({ projectId: 'ws-1', text: '你好' })
      check('DSH-45 创建：未配置时跟随 Host（agentOptions 用 Host 选择，现状不变）',
        g.created.length === 1 && g.created[0].agentOptions.provider === 'host-p' && g.created[0].agentOptions.model === 'host-m')
      const sm = await chat.setmodel({ projectId: 'ws-1', provider: 'prov-a', model: 'model-efforts', reasoningEffort: 'max' })
      check('DSH-45 setmodel：保存含 effort 并返回生效选择与 custom',
        sm.custom === true && sm.effective.provider === 'prov-a' && sm.effective.model === 'model-efforts' && sm.effective.reasoningEffort === 'max')
      let view = await drive(g.handlers)
      check('DSH-45 活 ref：setmodel 后 assemble 钩子注入新 provider/model（不重启会话）',
        view.assembled.variables.provider === 'prov-a' && view.assembled.variables.model === 'model-efforts' && view.assembled.variables.old === 1)
      check('DSH-45 活 ref：setmodel 后 request 钩子覆写 provider/model/effort',
        view.req.provider === 'prov-a' && view.req.model === 'model-efforts' && view.req.reasoningEffort === 'max')
      // 官方清除语义：换到无档位模型、不带 effort → 旧 effort 被清除
      await chat.setmodel({ projectId: 'ws-1', provider: 'prov-a', model: 'model-plain' })
      view = await drive(g.handlers)
      check('DSH-45 官方清除语义：选无档位模型后旧 effort 被清除',
        view.req.model === 'model-plain' && view.req.reasoningEffort === undefined)
      // 清除自定义（缺省 provider/model）：活 ref 回退创建时钉住的 Host 选择
      const clr = await chat.setmodel({ projectId: 'ws-1' })
      check('DSH-45 setmodel：清除恢复「跟随主机」并返回 Host 生效值',
        clr.custom === false && clr.effective.provider === 'host-p' && clr.effective.model === 'host-m')
      view = await drive(g.handlers)
      check('DSH-45 活 ref：清除后回退创建时钉住的值',
        view.req.provider === 'host-p' && view.req.model === 'host-m' && view.req.reasoningEffort === undefined)
      const st = chat.status({ projectId: 'ws-1' })
      check('DSH-45 status：顺带返回 effective/custom（清除后 custom=false）',
        st.custom === false && st.effective.provider === 'host-p')
    }

    // 3) 创建路径：无 Host 无自定义维持 CHAT_UNAVAILABLE；有项目级自定义则 Host 缺失也创建成功
    {
      const g = makeG({ host: null })
      const chat = mkAdvisor(g)
      let err = null
      try { await chat.send({ projectId: 'ws-1', text: '两者都缺' }) } catch (e) { err = e }
      check('DSH-45 创建：无 Host 无自定义维持 CHAT_UNAVAILABLE（不回归）',
        err !== null && err.code === 'CHAT_UNAVAILABLE' && g.created.length === 0)
      await chat.setmodel({ projectId: 'ws-1', provider: 'prov-a', model: 'model-efforts', reasoningEffort: 'max' })
      await chat.send({ projectId: 'ws-1', text: '自定义兜底' })
      check('DSH-45 创建：Host 缺失但有项目级自定义选择时创建成功且用自定义',
        g.created.length === 1 && g.created[0].agentOptions.provider === 'prov-a' && g.created[0].agentOptions.model === 'model-efforts')
    }

    // 4) 落盘 v4：写出含 modelSelections；v3 旧文件全跟随主机；坏数据归一化丢弃
    {
      const files = new Map()
      const fsD = {
        async resolve(p) { return `mem://${p}` },
        async readText(p) { if (!files.has(p)) throw new Error(`ENOENT: ${p}`); return files.get(p) },
        async writeText(p, content) { files.set(p, content) },
      }
      const gA = makeG({ fs: fsD })
      const chatA = mkAdvisor(gA)
      await chatA.setmodel({ projectId: 'ws-1', provider: 'prov-a', model: 'model-efforts', reasoningEffort: 'max' })
      chatA.saveTick()
      await settle()
      const blob = JSON.parse(files.get('mem://.dsh/taskboard-chat.json'))
      check('DSH-45 落盘：v4 写出含 modelSelections（项目级选择含 effort 原样）',
        blob.version === 4 && blob.modelSelections !== undefined
        && blob.modelSelections['ws-1'].provider === 'prov-a' && blob.modelSelections['ws-1'].reasoningEffort === 'max')
      // v3 旧文件：无 modelSelections 字段 → 全部「跟随主机」，hydrate 不崩
      files.set('mem://.dsh/taskboard-chat.json', JSON.stringify({ version: 3, sessions: {} }))
      const chatB = mkAdvisor(makeG({ fs: fsD }))
      await settle()
      const stB = chatB.status({ projectId: 'ws-1' })
      check('DSH-45 落盘：v3 旧文件 hydrate 不崩且全部视为跟随主机',
        stB.custom === false && stB.effective.provider === 'host-p' && stB.effective.model === 'host-m')
      // 坏数据：非对象 / 空 provider / 缺 model 逐条丢弃，好数据照常恢复
      files.set('mem://.dsh/taskboard-chat.json', JSON.stringify({ version: 4, modelSelections: {
        bad1: 'junk', bad2: { provider: '', model: 'x' }, bad3: { provider: 'p' }, 'ws-1': { provider: 'ok', model: 'm2' },
      } }))
      const chatC = mkAdvisor(makeG({ fs: fsD }))
      await settle()
      const stC = chatC.status({ projectId: 'ws-1' })
      check('DSH-45 落盘：坏数据（非对象/空 provider/缺 model）归一化丢弃，好数据照常恢复',
        stC.custom === true && stC.effective.provider === 'ok' && stC.effective.model === 'm2'
        && chatC.status({ projectId: 'bad1' }).custom === false && chatC.status({ projectId: 'bad3' }).custom === false)
    }

    // 5) RPC 路由：chat.setmodel 保存/清除/非法输入拒绝（真实 createRpcHandler 全链）
    {
      const g = makeG()
      const rpcStore = { projects: [{ id: 'ws-1', key: 'TK', name: '测试项目', path: '/tmp/proj', categories: [], createdAt: '' }], tasks: [], comments: [], seq: {}, automation: {} }
      const rpcChat = createChatAdvisor({
        g, log: () => {}, logErr: () => {}, store: rpcStore, projectPath: () => '/tmp/proj',
        presets: { defaultId: 'standard', refresh() {}, list() { return [] }, known() { return true }, resolveWorkerPreset: async (w) => w || 'standard' },
        linker: { attachWorkerSession() {}, nameWorkerSession() {}, backfillWorkerSessions: async () => 0 },
      })
      const handler45 = createRpcHandler({
        loaded: Promise.resolve(), store: rpcStore, persist() {}, syncWorkspaces() {},
        domain, scheduler, presets, sessionView, chat: rpcChat,
      })
      const call45 = async (method, args) => {
        const res = makeRes()
        await handler45(makeReq({ method, args }), res)
        return JSON.parse(res.body)
      }
      let r = await call45('chat.setmodel', { projectId: 'ws-1', provider: ' prov-a ', model: 'model-efforts', reasoningEffort: 'max' })
      check('DSH-45 RPC setmodel：保存含 effort（非空串 trim 采纳）',
        r.ok === true && r.data.custom === true && r.data.effective.provider === 'prov-a' && r.data.effective.reasoningEffort === 'max')
      r = await call45('chat.setmodel', { projectId: 'ws-1' })
      check('DSH-45 RPC setmodel：清除不传 provider 恢复跟随主机', r.ok === true && r.data.custom === false && r.data.effective.provider === 'host-p')
      r = await call45('chat.setmodel', { projectId: 'ws-1', provider: '', model: 'x' })
      check('DSH-45 RPC setmodel：空 provider 拒 TASK_INVALID_INPUT', r.ok === false && r.code === 'TASK_INVALID_INPUT')
      r = await call45('chat.setmodel', { projectId: 'ws-1', provider: 'p' })
      check('DSH-45 RPC setmodel：只传 provider 缺 model 拒（不完整选择）', r.ok === false && r.code === 'TASK_INVALID_INPUT')
      r = await call45('chat.setmodel', { projectId: 'ws-1', provider: 'p'.repeat(201), model: 'x' })
      check('DSH-45 RPC setmodel：超长串拒 TASK_INVALID_INPUT', r.ok === false && r.code === 'TASK_INVALID_INPUT')
      r = await call45('chat.setmodel', { projectId: 'ws-1', provider: 'prov-a', model: 'model-efforts', reasoningEffort: 'x'.repeat(201) })
      check('DSH-45 RPC setmodel：effort 超长同样拒', r.ok === false && r.code === 'TASK_INVALID_INPUT')
      r = await call45('chat.models', { projectId: 'ws-1' })
      check('DSH-45 RPC models：路由可用（目录 + effective/custom 字段齐备）',
        r.ok === true && Array.isArray(r.data.groups) && Array.isArray(r.data.failures)
        && r.data.effective.provider === 'host-p' && r.data.custom === false)
    }

    // 6) 隔离回归：setmodel 后 Worker 派工仍读 Host 当前选择（同一 host double 下双消费方对照）
    {
      const g = makeG()
      const chat = mkAdvisor(g)
      await chat.setmodel({ projectId: 'ws-1', provider: 'prov-a', model: 'model-efforts', reasoningEffort: 'max' })
      const schedStore = {
        projects: [{ id: 'ws-sch', key: 'SC', name: 's', path: '/tmp/sch', workspaceId: 'sc', categories: [], createdAt: '' }],
        tasks: [fixtureTask('task-iso', 'DSH-ISO', '2026-08-30T08:00:00.000Z', { projectId: 'ws-sch' })],
        comments: [], seq: {}, automation: { 'ws-sch': { enabled: true, maxConcurrent: 1 } },
      }
      const sched = createScheduler({
        g, log: () => {}, logErr: () => {}, store: schedStore,
        syncWorkspaces() {}, projectPath: () => '/tmp/sch',
        presets: { defaultId: 'standard', known: () => true, list() { return [] }, refresh() {}, resolveWorkerPreset: async (w) => w || 'standard' },
        linker: { attachWorkerSession() {}, nameWorkerSession() {}, backfillWorkerSessions: async () => 0 },
        sessionView: { isLive: () => false, noteEnded() {}, recentlyEnded: () => [] },
        persist() {}, hasOpenDependencies: () => false, relatedOf: () => ({ parent: null, subtasks: [] }),
      })
      sched.autoTick()
      await settle()
      const worker = g.created.find((o) => String(o.sessionId).startsWith('taskboard-auto-'))
      check('DSH-45 隔离：setmodel 后 Worker 派工仍用 Host 当前选择（不经项目级配置，saveSelection 未被触碰）',
        worker !== undefined && worker.agentOptions.provider === 'host-p' && worker.agentOptions.model === 'host-m')
  }
  }

  // ---- DSH-47：验收放权（acceptanceBy 数据模型 + 三级解析 + 人类专属放权 RPC） ----
  // 独立 store + 独立 rpc handler，避免污染主 store 的既有计数断言。
  {
    const accStore = {
      projects: [{ id: 'ws-acc', key: 'ACC', name: 'acc', path: '/tmp/acc', categories: [], createdAt: '' }],
      tasks: [], comments: [], seq: {}, automation: {},
    }
    const accDomain = require(OUT.domain).createDomain({ store: accStore, persist() {}, presets })
    const accHandler = createRpcHandler({ loaded: Promise.resolve(), store: accStore, persist() {}, syncWorkspaces() {}, domain: accDomain, scheduler, presets, sessionView })
    const accRpc = async (method, args) => {
      const res = makeRes()
      await accHandler(makeReq({ method, args }), res)
      return JSON.parse(res.body)
    }
    const accRow = (id) => accStore.tasks.find((t) => t.id === id)
    const accTask = async (title, parentTaskId) => {
      const r = await accRpc('taskboard.task.create', { projectId: 'ws-acc', title, ...(parentTaskId !== undefined ? { parentTaskId } : {}) })
      if (!r.ok) throw new Error(`create failed: ${r.message}`)
      return r.data.task
    }
    const effOf = (id) => {
      const v = accDomain.publicTask(accRow(id))
      return { effective: v.effectiveAcceptanceBy, from: v.inheritedFrom }
    }

    // 1) 默认值：根任务缺省 human；子任务（主任务无显式值）缺省 planner 且 inheritedFrom=null（默认而非继承）
    const root = await accTask('放权根任务')
    check('DSH-47 默认：新建根任务缺省 effective=human（根任务默认人类验收）',
      effOf(root.id).effective === 'human' && effOf(root.id).from === null)
    const child = await accTask('放权子任务', root.id)
    check('DSH-47 默认：新建子任务（主任务无显式值）缺省 effective=planner 且 inheritedFrom=null（子任务默认放权）',
      effOf(child.id).effective === 'planner' && effOf(child.id).from === null)
    const solo = await accTask('独立根任务（对照）')
    check('DSH-47 默认：同一项目里根任务与子任务的默认值互不串扰',
      effOf(solo.id).effective === 'human' && effOf(root.id).effective === 'human' && effOf(child.id).effective === 'planner')

    // 2) 主任务显式放权 → 整棵子树继承（含孙代沿父链上溯）
    let r = await accRpc('taskboard.task.acceptance', { taskId: root.id, acceptanceBy: 'planner', version: accRow(root.id).version })
    check('DSH-47 RPC：主任务显式放权成功，响应回带 effective=planner（显式本任务值 inheritedFrom=null）',
      r.ok === true && r.data.task.effectiveAcceptanceBy === 'planner' && r.data.task.inheritedFrom === null)
    check('DSH-47 继承：子任务 effective=planner 且 inheritedFrom 指向主任务（id+identifier 双字段）',
      effOf(child.id).effective === 'planner' && effOf(child.id).from !== null
      && effOf(child.id).from.id === root.id && effOf(child.id).from.identifier === root.identifier)
    const grand = await accTask('放权孙任务', child.id)
    check('DSH-47 继承：孙任务沿父链上溯两级取主任务显式值（inheritedFrom 仍指主任务）',
      effOf(grand.id).effective === 'planner' && effOf(grand.id).from.id === root.id)

    // 3) 主任务显式收回 → 整棵子树继承 human（显式祖先值优先于子任务默认放权 =「主任务一键收回」）
    r = await accRpc('taskboard.task.acceptance', { taskId: root.id, acceptanceBy: 'human', version: accRow(root.id).version })
    check('DSH-47 一键收回：主任务显式 human 后子任务/孙任务继承 human（覆盖子任务默认放权）',
      r.ok === true && effOf(child.id).effective === 'human' && effOf(child.id).from.id === root.id
      && effOf(grand.id).effective === 'human')

    // 4) 逃生门：子任务显式值双向可用
    await accRpc('taskboard.task.acceptance', { taskId: root.id, acceptanceBy: 'planner', version: accRow(root.id).version })
    r = await accRpc('taskboard.task.acceptance', { taskId: child.id, acceptanceBy: 'human', version: accRow(child.id).version })
    check('DSH-47 逃生门：planner 主任务下子任务显式 human 生效（本任务显式值优先）',
      r.ok === true && effOf(child.id).effective === 'human' && effOf(child.id).from === null)
    check('DSH-47 就近祖先：孙任务取最近显式祖先（子任务显式 human 遮蔽更上层主任务的 planner）',
      effOf(grand.id).effective === 'human' && effOf(grand.id).from.id === child.id)
    const humanRoot = await accTask('人类根任务（对照）')
    const humanChild = await accTask('人类根的放权子任务', humanRoot.id)
    r = await accRpc('taskboard.task.acceptance', { taskId: humanChild.id, acceptanceBy: 'planner', version: accRow(humanChild.id).version })
    check('DSH-47 逃生门：human 主任务下子任务显式 planner 生效（双向可用）',
      r.ok === true && effOf(humanChild.id).effective === 'planner' && effOf(humanChild.id).from === null
      && effOf(humanRoot.id).effective === 'human')

    // 5) RPC CAS 与非法入参
    const casVersion = accRow(humanChild.id).version
    r = await accRpc('taskboard.task.acceptance', { taskId: humanChild.id, acceptanceBy: 'human', version: 99 })
    check('DSH-47 CAS：旧 version 拒 TASK_STALE_VERSION（写不发生、版本不动）',
      r.ok === false && r.code === 'TASK_STALE_VERSION' && accRow(humanChild.id).version === casVersion)
    r = await accRpc('taskboard.task.acceptance', { taskId: humanChild.id, acceptanceBy: 'human', version: casVersion })
    check('DSH-47 CAS：命中后写成功（version+1、effective 回 human）',
      r.ok === true && r.data.task.version === casVersion + 1 && r.data.task.effectiveAcceptanceBy === 'human')
    check('DSH-47 系统评论：放权/收回文案精确落库（human:web-client 系统评论）',
      accStore.comments.some((c) => c.taskId === humanChild.id && c.system === true && c.author === 'human:web-client' && c.body === '验收权已收回，恢复人类验收')
      && accStore.comments.some((c) => c.taskId === root.id && c.system === true && c.body === '验收权已放权给规划助手'))
    r = await accRpc('taskboard.task.acceptance', { taskId: root.id, acceptanceBy: 'assistant', version: accRow(root.id).version })
    check('DSH-47 非法 acceptanceBy 拒 TASK_INVALID_INPUT（原标记不变）',
      r.ok === false && r.code === 'TASK_INVALID_INPUT' && accRow(root.id).acceptanceBy === 'planner')
    r = await accRpc('taskboard.task.acceptance', { taskId: 'task-not-exist', acceptanceBy: 'human', version: 1 })
    check('DSH-47 未知任务拒 TASK_NOT_FOUND', r.ok === false && r.code === 'TASK_NOT_FOUND')

    // 6) 读出口：快照与详情都带 effectiveAcceptanceBy/inheritedFrom（子5 徽标/子4 自动触发的数据源）
    r = await accRpc('taskboard.snapshot', {})
    const snapAcc = r.data.tasks.find((t) => t.id === child.id)
    check('DSH-47 读出口：快照任务带 effectiveAcceptanceBy/inheritedFrom（显式本任务值不标继承）',
      snapAcc.effectiveAcceptanceBy === 'human' && snapAcc.inheritedFrom === null)
    r = await accRpc('taskboard.task', { taskId: grand.id })
    check('DSH-47 读出口：详情任务带 effectiveAcceptanceBy/inheritedFrom（继承态指向最近显式祖先）',
      r.data.task.effectiveAcceptanceBy === 'human' && r.data.task.inheritedFrom.id === child.id)

    // 7) 白名单排除：taskUpdate / draft_update 改不了 acceptanceBy（放权唯一写入口是专属 RPC）
    r = await accRpc('taskboard.task.update', { taskId: child.id, version: accRow(child.id).version, acceptanceBy: 'planner' })
    check('DSH-47 白名单：taskUpdate 只传 acceptanceBy 拒 TASK_INVALID_INPUT（无可更新字段）',
      r.ok === false && r.code === 'TASK_INVALID_INPUT' && accRow(child.id).acceptanceBy === 'human')
    r = await accRpc('taskboard.task.update', { taskId: child.id, version: accRow(child.id).version, acceptanceBy: 'planner', title: '放权子任务（改名）' })
    check('DSH-47 白名单：taskUpdate 混带 acceptanceBy 整体拒绝（不静默忽略，其余字段也不应用）',
      r.ok === false && r.code === 'TASK_INVALID_INPUT' && accRow(child.id).acceptanceBy === 'human'
      && accRow(child.id).title === '放权子任务')
    let threw47 = 'no'
    try { accDomain.draftUpdate({ taskId: child.id, version: accRow(child.id).version, acceptanceBy: 'planner' }) } catch (e) { threw47 = e.code }
    check('DSH-47 白名单：draftUpdate 直传 acceptanceBy 拒 TASK_INVALID_INPUT（助手草稿链路同口径）',
      threw47 === 'TASK_INVALID_INPUT' && accRow(child.id).acceptanceBy === 'human')
    {
      const { buildToolDefs } = require(OUT.tools)
      const defs47 = buildToolDefs(accDomain, agentOps)
      const draft47 = defs47.find((d) => d.name === 'taskboard_draft')
      const draftUpd47 = defs47.find((d) => d.name === 'taskboard_draft_update')
      check('DSH-47 权威分离：模型工具不提供放权工具、draft(_update) 参数表无 acceptance_by',
        !defs47.some((d) => d.name.includes('acceptance') && !d.name.includes('plan'))
        && draft47.parameters.properties.acceptance_by === undefined
        && draftUpd47.parameters.properties.acceptance_by === undefined)
      const created47 = draft47.execute({ project_id: 'ws-acc', title: '放权草稿' })
      const grown47 = draftUpd47.execute({ task_id: created47.task.id, expected_version: created47.task.version, acceptance_by: 'planner', title: '放权草稿（改名）' })
      check('DSH-47 白名单：draft_update 混带 acceptance_by 时改名生效、放权标记不受影响（草稿按根任务默认 human）',
        grown47.task.title === '放权草稿（改名）' && accRow(created47.task.id).acceptanceBy === undefined
        && grown47.task.effectiveAcceptanceBy === 'human')
    }

    // 8) 人类权威不减：放权任务的 accept / return 迁移行为零改动（HUMAN_ACTIONS 照旧）
    accRow(child.id).status = 'in_review' // fixture：直接置交验态（真实路径走 Worker submit_review）
    r = await accRpc('taskboard.task.transition', { taskId: child.id, version: accRow(child.id).version, action: 'accept' })
    check('DSH-47 人类权威不减：放权任务的人类 accept 照常生效（行为零改动）',
      r.ok === true && r.data.task.status === 'done')
    const retTask = await accTask('放权批次退回任务')
    accRow(retTask.id).status = 'in_review'
    r = await accRpc('taskboard.task.transition', { taskId: retTask.id, version: accRow(retTask.id).version, action: 'return_todo' })
    check('DSH-47 人类权威不减：return_todo 打回照常（既有 HUMAN_ACTIONS 断言不回归）',
      r.ok === true && r.data.task.status === 'todo')

    // 9) 纯函数导出：effectiveAcceptanceBy(tasks, task) 可脱离 domain 闭包独立调用
    const effPure = require(OUT.domain).effectiveAcceptanceBy
    const pureSelf = effPure(accStore.tasks, accRow(grand.id))
    check('DSH-47 纯函数：独立调用与视图同源同结果（继承态 inheritedFrom 指向最近显式祖先）',
      pureSelf.effective === 'human' && pureSelf.inheritedFrom.id === child.id)
    const pureChain = effPure(
      [{ id: 'p1', identifier: 'P-1', parentTaskId: null, acceptanceBy: 'planner' }, { id: 'p2', identifier: 'P-2', parentTaskId: 'p1' }],
      { id: 'p3', identifier: 'P-3', parentTaskId: 'p2' },
    )
    check('DSH-47 纯函数：两级链上溯取最近显式祖先（无显式的中间层被跳过）',
      pureChain.effective === 'planner' && pureChain.inheritedFrom.id === 'p1')

    // 10) 存量落盘数据 hydrate：无字段/脏值不崩、按默认值解析、persist 回写干净形态（存量零迁移）
    {
      const { createStore } = require(OUT.store)
      const files47 = new Map()
      const fs47 = {
        async resolve(p) { return `mem://${p}` },
        async readText(p) { if (!files47.has(p)) throw new Error(`ENOENT: ${p}`); return files47.get(p) },
        async writeText(p, content) { files47.set(p, content) },
      }
      const legTask = (id, identifier, extra = {}) => ({
        id, identifier, projectId: 'ws-leg', title: identifier, description: '', status: 'todo', priority: 'medium',
        labels: [], version: 1, claimedBy: null, reviewResult: '', createdAt: '2026-08-31T00:00:00.000Z',
        updatedAt: '2026-08-31T00:00:00.000Z', categoryId: null, presetId: null, parentTaskId: null, ...extra,
      })
      files47.set('mem://.dsh/taskboard-dynamic.json', JSON.stringify({
        projects: [{ id: 'ws-leg', key: 'LEG', name: 'legacy', path: '/tmp/legacy', workspaceId: 'leg', categories: [], createdAt: '' }],
        tasks: [
          legTask('leg-root', 'LEG-1'),
          legTask('leg-dirty', 'LEG-2', { parentTaskId: 'leg-root', acceptanceBy: 'assistant' }),
          legTask('leg-ok', 'LEG-3', { parentTaskId: 'leg-root', acceptanceBy: 'planner' }),
          legTask('leg-num', 'LEG-4', { acceptanceBy: 123 }),
          legTask('leg-inherit', 'LEG-5', { parentTaskId: 'leg-ok' }),
        ],
        comments: [], seq: { LEG: 5 }, automation: {},
      }))
      const storage47 = createStore(
        { get: (key) => (key === 'fs' ? fs47 : undefined), sandboxPolicy: { workspaceRoot: '/tmp/root' }, workspaceRegistry: { list: () => [] } },
        () => {}, () => {},
      )
      await storage47.loaded
      const legDomain = require(OUT.domain).createDomain({ store: storage47.store, persist() {}, presets })
      const legView = (id) => legDomain.publicTask(storage47.store.tasks.find((t) => t.id === id))
      check('DSH-47 hydrate：存量无字段任务不崩、根任务按默认 human 解析（inheritedFrom=null）',
        legView('leg-root').effectiveAcceptanceBy === 'human' && legView('leg-root').inheritedFrom === null)
      check('DSH-47 hydrate：脏值（assistant/123）丢弃视同未设置，子任务按默认 planner（inheritedFrom=null）',
        legView('leg-dirty').effectiveAcceptanceBy === 'planner' && legView('leg-dirty').inheritedFrom === null
        && storage47.store.tasks.find((t) => t.id === 'leg-dirty').acceptanceBy === undefined
        && storage47.store.tasks.find((t) => t.id === 'leg-num').acceptanceBy === undefined)
      check('DSH-47 hydrate：存量显式 planner 原样保留（显式值不丢）',
        legView('leg-ok').effectiveAcceptanceBy === 'planner' && legView('leg-ok').inheritedFrom === null
        && storage47.store.tasks.find((t) => t.id === 'leg-ok').acceptanceBy === 'planner')
      check('DSH-47 hydrate：无字段子任务沿链继承显式祖先（inheritedFrom 指向主任务）',
        legView('leg-inherit').effectiveAcceptanceBy === 'planner' && legView('leg-inherit').inheritedFrom.id === 'leg-ok')
      await new Promise((resolve) => setTimeout(resolve, 10))
      const persisted47 = JSON.parse(files47.get('mem://.dsh/taskboard-dynamic.json'))
      check('DSH-47 hydrate：persist 回写为干净形态（脏值消失、合法值保留）',
        persisted47.tasks.find((t) => t.id === 'leg-dirty').acceptanceBy === undefined
        && persisted47.tasks.find((t) => t.id === 'leg-ok').acceptanceBy === 'planner')
    }
  }

  // ---- DSH-48：助手验收裁决工具（taskboard_accept / taskboard_return）——三重守卫 + 人类权威零改动 ----
  // 独立 store + 独立 rpc handler：裁决断言不污染主 fixture；放权用 DSH-47 人类专属 RPC 真实链路。
  {
    const { createAgentOps } = require(OUT.agent)
    const { buildToolDefs } = require(OUT.tools)
    const { composePlanner, PLANNER_DENIED_TOOLS, plannerPrompt } = require(OUT.planner)
    const vStore = {
      projects: [{ id: 'ws-48', key: 'VD', name: 'vd', path: '/tmp/vd', categories: [], createdAt: '' }],
      tasks: [], comments: [], seq: {}, automation: {},
    }
    const vDomain = require(OUT.domain).createDomain({ store: vStore, persist() {}, presets })
    const vOps = createAgentOps({ store: vStore, persist() {}, domain: vDomain })
    const vHandler = createRpcHandler({ loaded: Promise.resolve(), store: vStore, persist() {}, syncWorkspaces() {}, domain: vDomain, scheduler, presets, sessionView })
    const vRpc = async (method, args) => {
      const res = makeRes()
      await vHandler(makeReq({ method, args }), res)
      return JSON.parse(res.body)
    }
    const row48 = (id) => vStore.tasks.find((t) => t.id === id)
    const commentsOf = (taskId) => vStore.comments.filter((c) => c.taskId === taskId)
    const PLANNER = { agent: { id: 'aido-chat-ws48-1-abcd1234' } } // 规划助手会话身份（CHAT_SESSION_PREFIX 前缀）
    const WORKER = { agent: { id: 'taskboard-auto-worker-48' } }    // Worker 会话身份
    let threw48 = 'no'
    /** fixture：建任务 → （放权时走人类专属 RPC）→ 直置 in_review（交验态，真实路径走 agentSubmitReview） */
    const mkReviewTask = async (title, delegate) => {
      const t = await vRpc('taskboard.task.create', { projectId: 'ws-48', title, startStatus: 'todo' })
      if (!t.ok) throw new Error(`create failed: ${t.message}`)
      const row = row48(t.data.task.id)
      if (delegate === 'planner') {
        const r = await vRpc('taskboard.task.acceptance', { taskId: row.id, acceptanceBy: 'planner', version: row.version })
        if (!r.ok) throw new Error(`放权失败: ${r.message}`)
      }
      row.status = 'in_review'
      row.claimedBy = null
      return row
    }

    // 1) 放权任务 + in_review：助手 accept 成功 → done + 裁决评论（助手署名普通评论）
    const tAccept = await mkReviewTask('放权验收通过任务', 'planner')
    const verdictAt = row48(tAccept.id).version
    const acc48 = vOps.agentAccept({ task_id: tAccept.id, expected_version: verdictAt, comment: '对照「📋 验收清单」逐项核对：构建/静态检查通过、模块导出符合清单预期（证据：pnpm typecheck 全绿）' }, PLANNER)
    check('DSH-48 accept：放权任务 in_review → done 且清空认领',
      acc48.task.status === 'done' && acc48.task.version === verdictAt + 1 && row48(tAccept.id).claimedBy === null)
    const accCmt = commentsOf(tAccept.id)[commentsOf(tAccept.id).length - 1]
    check('DSH-48 accept：裁决评论以助手会话身份落普通评论（system=false、无内部 kind）',
      accCmt.author === PLANNER.agent.id && accCmt.system === false && accCmt.kind === undefined
      && accCmt.body.includes('逐项核对') && accCmt.body.includes('pnpm typecheck'))

    // 2) 助手 return 成功 → todo 返工 + 缺陷评论（打回后回待认领池，复用既有派工链路）
    const tReturn = await mkReviewTask('放权验收打回任务', 'planner')
    const retVerdictAt = row48(tReturn.id).version
    const ret48 = vOps.agentReturn({ task_id: tReturn.id, expected_version: retVerdictAt, comment: '**缺陷**：清单第 2 步「空输入防御」未过——期望提示错误，实际抛未捕获异常' }, PLANNER)
    check('DSH-48 return：放权任务 in_review → todo（回待认领，返工走既有调度链路）且清空认领',
      ret48.task.status === 'todo' && ret48.task.version === retVerdictAt + 1 && row48(tReturn.id).claimedBy === null)
    const retCmt = commentsOf(tReturn.id)[commentsOf(tReturn.id).length - 1]
    check('DSH-48 return：缺陷评论落普通评论且写明期望 vs 实际',
      retCmt.author === PLANNER.agent.id && retCmt.system === false && retCmt.body.includes('第 2 步') && retCmt.body.includes('期望'))

    // 3) Worker 会话身份调用两工具 → TASK_FORBIDDEN，且零副作用（版本与评论不动）
    const tWorker = await mkReviewTask('放权任务（Worker 冒名调用对照）', 'planner')
    const workerV = row48(tWorker.id).version
    const workerCmts = commentsOf(tWorker.id).length
    threw48 = 'no'
    try { vOps.agentAccept({ task_id: tWorker.id, expected_version: workerV, comment: 'worker 冒名通过' }, WORKER) } catch (e) { threw48 = e.code }
    check('DSH-48 守卫①：Worker 会话身份调用 taskboard_accept 拒 TASK_FORBIDDEN', threw48 === 'TASK_FORBIDDEN')
    threw48 = 'no'
    try { vOps.agentReturn({ task_id: tWorker.id, expected_version: workerV, comment: 'worker 冒名打回' }, WORKER) } catch (e) { threw48 = e.code }
    check('DSH-48 守卫①：Worker 会话身份调用 taskboard_return 拒 TASK_FORBIDDEN', threw48 === 'TASK_FORBIDDEN')
    threw48 = 'no'
    try { vOps.agentAccept({ task_id: tWorker.id, expected_version: workerV, comment: '未署名调用' }) } catch (e) { threw48 = e.code }
    check('DSH-48 守卫①：未署名调用同样拒 TASK_FORBIDDEN', threw48 === 'TASK_FORBIDDEN')
    check('DSH-48 守卫①：被拒调用零副作用（任务保持 in_review、版本与评论数不动）',
      row48(tWorker.id).status === 'in_review' && row48(tWorker.id).version === workerV && commentsOf(tWorker.id).length === workerCmts)

    // 4) 未放权（effective='human'）任务 → TASK_FORBIDDEN 且消息含「放权」指引；同一任务人类照常验收（权威零改动）
    const tHuman = await mkReviewTask('未放权任务（默认人类验收）', undefined)
    const humanErr = (() => { try { vOps.agentAccept({ task_id: tHuman.id, expected_version: row48(tHuman.id).version, comment: '助手抢验' }, PLANNER); return null } catch (e) { return e } })()
    check('DSH-48 守卫②：未放权任务助手验收拒 TASK_FORBIDDEN（不做一次性授权）',
      humanErr !== null && humanErr.code === 'TASK_FORBIDDEN' && humanErr.message.includes('放权'))
    // DSH-47 语义：主任务显式收回 → 整棵子树继承 human（覆盖子任务默认放权）——
    // 对 human 主任务显式设 human 后，其子任务才走「继承 human」分支
    await vRpc('taskboard.task.acceptance', { taskId: tHuman.id, acceptanceBy: 'human', version: row48(tHuman.id).version })
    const tHumanChild = await vRpc('taskboard.task.create', { projectId: 'ws-48', title: '人类根的放权对照子任务', parentTaskId: tHuman.id, startStatus: 'todo' })
    row48(tHumanChild.data.task.id).status = 'in_review'
    const childErr = (() => { try { vOps.agentReturn({ task_id: tHumanChild.data.task.id, expected_version: row48(tHumanChild.data.task.id).version, comment: '助手抢退' }, PLANNER); return null } catch (e) { return e } })()
    check('DSH-48 守卫②：human 主任务下的子任务（继承 human）打回同样拒 TASK_FORBIDDEN 且消息含放权指引',
      childErr !== null && childErr.code === 'TASK_FORBIDDEN' && childErr.message.includes('放权'))
    const humanAcc = await vRpc('taskboard.task.transition', { taskId: tHuman.id, version: row48(tHuman.id).version, action: 'accept' })
    const humanRet = await vRpc('taskboard.task.transition', { taskId: tHumanChild.data.task.id, version: row48(tHumanChild.data.task.id).version, action: 'return_todo' })
    check('DSH-48 人类权威零改动：助手被拒的同一任务，人类 accept/return_todo 按钮路径照常生效（HUMAN_ACTIONS 不变）',
      humanAcc.ok === true && humanAcc.data.task.status === 'done'
      && humanRet.ok === true && humanRet.data.task.status === 'todo')

    // 5) 入参守卫：comment 缺失/空串 → TASK_INVALID_INPUT；旧 version → TASK_STALE_VERSION
    //（守卫次序：身份 → CAS → 放权 → 入参 → 状态，与 agentSubmitReview 的「先校验入参后校验状态」同款）
    const tArgs = await mkReviewTask('放权任务（入参守卫对照）', 'planner')
    const argsV = row48(tArgs.id).version
    threw48 = 'no'
    try { vOps.agentAccept({ task_id: tArgs.id, expected_version: argsV }, PLANNER) } catch (e) { threw48 = e.code }
    check('DSH-48 入参：accept 缺 comment 拒 TASK_INVALID_INPUT', threw48 === 'TASK_INVALID_INPUT')
    threw48 = 'no'
    try { vOps.agentReturn({ task_id: tArgs.id, expected_version: argsV, comment: '   ' }, PLANNER) } catch (e) { threw48 = e.code }
    check('DSH-48 入参：return 空 comment 拒 TASK_INVALID_INPUT', threw48 === 'TASK_INVALID_INPUT')
    threw48 = 'no'
    try { vOps.agentAccept({ task_id: tArgs.id, expected_version: 1, comment: '旧版本' }, PLANNER) } catch (e) { threw48 = e.code }
    check('DSH-48 CAS：accept 旧 version 拒 TASK_STALE_VERSION', threw48 === 'TASK_STALE_VERSION')
    threw48 = 'no'
    try { vOps.agentReturn({ task_id: tArgs.id, expected_version: 1, comment: '旧版本' }, PLANNER) } catch (e) { threw48 = e.code }
    check('DSH-48 CAS：return 旧 version 拒 TASK_STALE_VERSION', threw48 === 'TASK_STALE_VERSION')
    check('DSH-48 被拒调用不消耗乐观版本（四次被拒后版本不动、状态保持 in_review）',
      row48(tArgs.id).version === argsV && row48(tArgs.id).status === 'in_review')

    // 6) 状态守卫：非 in_review 调用被拒 TASK_INVALID_TRANSITION（放权任务才轮得到状态检查）
    const tTodo = await mkReviewTask('放权待办任务（状态守卫对照）', 'planner')
    row48(tTodo.id).status = 'todo'
    threw48 = 'no'
    try { vOps.agentAccept({ task_id: tTodo.id, expected_version: row48(tTodo.id).version, comment: '还没交验就想通过' }, PLANNER) } catch (e) { threw48 = e.code }
    check('DSH-48 状态：非 in_review 的放权任务 accept 拒 TASK_INVALID_TRANSITION', threw48 === 'TASK_INVALID_TRANSITION')
    const tDone = await mkReviewTask('放权已完成任务（状态守卫对照）', 'planner')
    row48(tDone.id).status = 'done'
    threw48 = 'no'
    try { vOps.agentReturn({ task_id: tDone.id, expected_version: row48(tDone.id).version, comment: 'done 不能再打回' }, PLANNER) } catch (e) { threw48 = e.code }
    check('DSH-48 状态：done 任务 return 拒 TASK_INVALID_TRANSITION', threw48 === 'TASK_INVALID_TRANSITION')

    // 7) 工具层：两工具已注册、无 cascade 参数（schema 断言）、execute 走 agentOps、官方标题
    const defs48 = buildToolDefs(vDomain, vOps)
    const accDef = defs48.find((d) => d.name === 'taskboard_accept')
    const retDef = defs48.find((d) => d.name === 'taskboard_return')
    check('DSH-48 schema：两工具已注册且必填 task_id/expected_version/comment',
      accDef !== undefined && retDef !== undefined
      && JSON.stringify(accDef.parameters.required) === JSON.stringify(['task_id', 'expected_version', 'comment'])
      && JSON.stringify(retDef.parameters.required) === JSON.stringify(['task_id', 'expected_version', 'comment']))
    check('DSH-48 schema：无 cascade 参数（只逐任务裁决，不给级联）',
      accDef.parameters.properties.cascade === undefined && retDef.parameters.properties.cascade === undefined
      && !accDef.parameters.required.includes('cascade') && !retDef.parameters.required.includes('cascade'))
    check('DSH-48 描述：accept 含清单核对/放权守卫要求，return 含期望 vs 实际与返工链路说明',
      accDef.description.includes('📋 验收清单') && accDef.description.includes('TASK_FORBIDDEN') && accDef.description.includes('放权')
      && retDef.description.includes('expected vs actual') && retDef.description.includes('auto-dispatch scheduler'))
    const tViaTool = await mkReviewTask('放权任务（工具层调用对照）', 'planner')
    const viaAcc = accDef.execute({ task_id: tViaTool.id, expected_version: row48(tViaTool.id).version, comment: '工具层裁决通过' }, PLANNER)
    check('DSH-48 工具层：execute 委托 agentOps 生效（in_review → done）', viaAcc.task.status === 'done')
    check('DSH-48 presentCall：官方调用标题（验收通过/验收打回 + 任务 id）',
      accDef.presentCall({ task_id: 'T48' }).title === '验收通过 T48' && retDef.presentCall({ task_id: 'T49' }).title === '验收打回 T49')

    // 8) 围栏可见性：composePlanner 屏蔽名单不包含两个裁决工具（对照 Worker 生命周期工具全在）
    const denied48 = []
    composePlanner({
      get(key) {
        if (key === 'systemPrompt') return { section() {}, context() {} }
        if (key === 'tools') return { restrict(f) { denied48.push(f.deny[0]) } }
        return undefined
      },
      on() { return () => {} },
    }, { cwd: '/tmp/vd', log: () => {}, logErr: () => {} })
    check('DSH-48 围栏：屏蔽名单不含 taskboard_accept / taskboard_return（助手可见性），对照 taskboard_claim 在名单',
      !PLANNER_DENIED_TOOLS.includes('taskboard_accept') && !PLANNER_DENIED_TOOLS.includes('taskboard_return')
      && !denied48.includes('taskboard_accept') && !denied48.includes('taskboard_return')
      && denied48.includes('taskboard_claim') && denied48.includes('taskboard_submit_review'))

    // 9) 提示面：plannerPrompt 固化验收裁决时机/评论要求/守卫话术
    const prompt48 = plannerPrompt('/tmp/vd')
    check('DSH-48 提示：plannerPrompt 含裁决时机/逐项核对/评论要求/打回期望 vs 实际/守卫放权话术',
      prompt48.includes('验收裁决') && prompt48.includes('taskboard_accept') && prompt48.includes('taskboard_return')
      && prompt48.includes('逐项') && prompt48.includes('期望 vs 实际') && prompt48.includes('无需你再派工')
      && prompt48.includes('放权给规划助手验收') && prompt48.includes('待人类复核'))
  }

  // ---- DSH-51：自动验收回合（放权任务交验 → 活规划助手收到结构化回合 + 失败降级 + 去重） ----
  // 全链路走真实代码：createAgentOps 注入 createChatAdvisor 的 notifySubmittedForReview（index.ts
  // 装配同款接线），Worker 交验（agentSubmitReview）→ host 自动给活规划助手投结构化验收回合。
  {
    const { createAgentOps } = require(OUT.agent)
    const { createChatAdvisor, buildReviewTurnMessage } = require(OUT.chat)
    const rvStore = {
      projects: [{ id: 'ws-51', key: 'RV', name: 'rv', path: '/tmp/rv', categories: [], createdAt: '' }],
      tasks: [], comments: [], seq: {}, automation: {},
    }
    const rvDomain = require(OUT.domain).createDomain({ store: rvStore, persist() {}, presets })
    const row51 = (id) => rvStore.tasks.find((t) => t.id === id)
    const commentsOf51 = (taskId) => rvStore.comments.filter((c) => c.taskId === taskId)
    const WORKER51 = { agent: { id: 'taskboard-auto-worker-51' } }
    const PLANNER51 = { agent: { id: 'aido-chat-ws51-1-abcd1234' } } // 规划助手会话身份（CHAT_SESSION_PREFIX 前缀）

    // chat host double：agents.create 记录会话创建（防懒创建断言用），followup 消息全部进 sent
    const chatG = {
      sent: [], created: [],
      get: () => undefined,
      agents: { async create(opts) {
        chatG.created.push(opts)
        return { dispose() {}, agent: { session: {}, followup(m) { chatG.sent.push(m) }, cancel() {} } }
      } },
      agentDefaultModel: { currentSelection: () => ({ provider: 'p', model: 'm' }) },
      agentPresets: { async mount() {} },
      sessionTitle: { rename() {} },
      tools: { get: () => undefined },
      on() { return () => {} },
      effect(fn) { const d = fn(); return typeof d === 'function' ? d : undefined },
    }
    const chatLogErrs = []
    const advisorDeps51 = (g, logErr) => ({
      g, log: () => {}, logErr: logErr ?? (() => {}), store: rvStore, projectPath: () => '/tmp/rv',
      presets: { defaultId: 'standard', refresh() {}, list() { return [] }, known() { return true }, resolveWorkerPreset: async (w) => w || 'standard' },
      linker: { attachWorkerSession() {}, nameWorkerSession() {}, backfillWorkerSessions: async () => 0 },
      // 投递失败降级的系统评论走真实 domain（index.ts 装配同款）
      addComment: rvDomain.addComment,
      persist: () => {},
    })
    const rvChat = createChatAdvisor(advisorDeps51(chatG, (m) => chatLogErrs.push(m)))
    const rvOps = createAgentOps({
      store: rvStore, persist() {}, domain: rvDomain,
      notifySubmittedForReview: (t) => rvChat.notifySubmittedForReview(t),
      logErr: () => {},
    })

    // 场景准备：根任务（默认 human）+ 子任务（无任何显式放权 → 默认 planner）
    const root51 = rvDomain.createTask({ projectId: 'ws-51', title: 'DSH-51 根任务（未放权）', startStatus: 'todo' }).task
    const child51 = rvDomain.createTask({ projectId: 'ws-51', title: 'DSH-51 子任务（默认放权）', startStatus: 'todo', parentTaskId: root51.id }).task
    check('DSH-51 前置：根任务默认 human、子任务无显式放权默认 planner（DSH-47 语义不回归）',
      rvDomain.publicTask(row51(root51.id)).effectiveAcceptanceBy === 'human'
      && rvDomain.publicTask(row51(child51.id)).effectiveAcceptanceBy === 'planner')

    // 1) 降级①：项目无活规划会话——交验不抛错、submit 正常返回、任务留在 in_review、不懒创建会话
    rvOps.agentClaim({ task_id: child51.id, expected_version: row51(child51.id).version }, WORKER51)
    const subNoLive = rvOps.agentSubmitReview({ task_id: child51.id, expected_version: row51(child51.id).version, verification: '首轮证据（无会话对照）', result_comment: '无会话降级对照' }, WORKER51)
    check('DSH-51 降级①：无活规划会话时交验正常返回、任务留在 in_review', subNoLive.task.status === 'in_review')
    check('DSH-51 降级①：不懒创建规划会话（agents.create 零调用）', chatG.created.length === 0)
    check('DSH-51 降级①：留系统评论「自动验收回合投递失败，请人类验收」+ 记降级日志',
      commentsOf51(child51.id).some((c) => c.system === true && c.author === 'taskboard:auto-review'
        && c.body.includes('自动验收回合投递失败') && c.body.includes('请人类验收'))
      && chatLogErrs.some((m) => m.includes('review turn not delivered')))

    // 2) 建立活规划会话后：子任务（默认放权）打回再交验 → 收到结构化回合
    await rvChat.send({ projectId: 'ws-51', text: '开工，准备验收' })
    check('DSH-51 前置：规划会话已创建（活规划助手在场）', chatG.created.length === 1 && chatG.sent.length === 1)
    const sentBefore = chatG.sent.length
    rvDomain.humanTransition({ taskId: child51.id, version: row51(child51.id).version, action: 'return_todo' })
    rvOps.agentClaim({ task_id: child51.id, expected_version: row51(child51.id).version }, WORKER51)
    // 规划助手先写验收清单（DSH-49 工具真实链路），交验回合应携带最新清单内容
    rvOps.agentPlanAcceptance({ task_id: child51.id, expected_version: row51(child51.id).version, checklist: '清单要点一：构建通过\n清单要点二：测试全绿' }, PLANNER51)
    const sub2 = rvOps.agentSubmitReview({ task_id: child51.id, expected_version: row51(child51.id).version, verification: 'VER-FULL-TEXT-51', result_comment: 'RESULT-FULL-TEXT-51' }, WORKER51)
    check('DSH-51 触发：默认放权子任务交验后规划助手收到一条 user 验收回合',
      sub2.task.status === 'in_review' && chatG.sent.length === sentBefore + 1
      && chatG.sent[chatG.sent.length - 1].role === 'user')
    const turn = chatG.sent[chatG.sent.length - 1].content[0].text
    check('DSH-51 回合内容：任务坐标（编号 + opaque id）+ 描述摘要齐备',
      turn.includes(child51.identifier) && turn.includes(`task_id（opaque id）: ${child51.id}`)
      && turn.includes('DSH-51 子任务（默认放权）'))
    check('DSH-51 回合内容：验收清单 + verification/result_comment 全文 + accept/return 指令齐备',
      turn.includes('清单要点一') && turn.includes('清单要点二')
      && turn.includes('VER-FULL-TEXT-51') && turn.includes('RESULT-FULL-TEXT-51')
      && turn.includes('taskboard_accept') && turn.includes('taskboard_return'))
    check('DSH-51 回合内容：守卫被拒不重试指引（向人类说明）',
      turn.includes('守卫拒绝') && turn.includes('不要重试轰炸') && turn.includes('向人类说明'))

    // 3) 不触发：未放权任务（effective=human 的独立根任务，无子任务依赖）交验不投回合
    const solo51 = rvDomain.createTask({ projectId: 'ws-51', title: 'DSH-51 独立根任务（未放权对照）', startStatus: 'todo' }).task
    rvOps.agentClaim({ task_id: solo51.id, expected_version: row51(solo51.id).version }, WORKER51)
    rvOps.agentSubmitReview({ task_id: solo51.id, expected_version: row51(solo51.id).version, verification: '根任务证据', result_comment: '根任务完成' }, WORKER51)
    check('DSH-51 不触发：未放权（effective=human）任务交验不投回合', chatG.sent.length === sentBefore + 1)

    // 4) 去重：同一次 in_review 内重复通知只投一轮
    rvChat.notifySubmittedForReview(row51(child51.id))
    rvChat.notifySubmittedForReview(row51(child51.id))
    check('DSH-51 去重：同一次 in_review 内重复通知不重复投递', chatG.sent.length === sentBefore + 1)

    // 5) 再触发：打回再交验（新版本 = 新进入 in_review）→ 再次投递
    rvDomain.humanTransition({ taskId: child51.id, version: row51(child51.id).version, action: 'return_todo' })
    rvOps.agentClaim({ task_id: child51.id, expected_version: row51(child51.id).version }, WORKER51)
    rvOps.agentSubmitReview({ task_id: child51.id, expected_version: row51(child51.id).version, verification: '二轮证据', result_comment: '二轮完成' }, WORKER51)
    check('DSH-51 再触发：打回再交验（新进入 in_review）再次投递一轮',
      chatG.sent.length === sentBefore + 2 && chatG.sent[chatG.sent.length - 1].content[0].text.includes('二轮证据'))

    // 6) 降级②：followup 抛错——同样降级不炸（submit 正常返回 + 系统评论 + 日志）
    rvChat.disposeAll() // 回收上一会话；去重登记保留（同版本不再投，新任务不受影响）
    const badG = {
      sent: [], followupCalls: 0,
      get: () => undefined,
      agents: { async create(opts) {
        return { dispose() {}, agent: { session: {}, followup(m) {
          badG.followupCalls++
          if (badG.followupCalls > 1) throw new Error('followup down') // 首条（人类 send）成功，第二条（验收回合）抛错
          badG.sent.push(m)
        }, cancel() {} } }
      } },
      agentDefaultModel: { currentSelection: () => ({ provider: 'p', model: 'm' }) },
      agentPresets: { async mount() {} },
      sessionTitle: { rename() {} },
      tools: { get: () => undefined },
      on() { return () => {} },
      effect(fn) { const d = fn(); return typeof d === 'function' ? d : undefined },
    }
    const badLogErrs = []
    const rvChatBad = createChatAdvisor(advisorDeps51(badG, (m) => badLogErrs.push(m)))
    const rvOpsBad = createAgentOps({
      store: rvStore, persist() {}, domain: rvDomain,
      notifySubmittedForReview: (t) => rvChatBad.notifySubmittedForReview(t),
      logErr: () => {},
    })
    await rvChatBad.send({ projectId: 'ws-51', text: '再开工' }) // 第 1 次 followup（成功，会话就绪）
    const child52 = rvDomain.createTask({ projectId: 'ws-51', title: 'DSH-51 子任务B（followup 抛错对照）', startStatus: 'todo', parentTaskId: root51.id }).task
    rvOpsBad.agentClaim({ task_id: child52.id, expected_version: row51(child52.id).version }, WORKER51)
    const subBad = rvOpsBad.agentSubmitReview({ task_id: child52.id, expected_version: row51(child52.id).version, verification: 'B 证据', result_comment: 'B 完成' }, WORKER51)
    check('DSH-51 降级②：followup 抛错不外抛、交验正常返回、任务留在 in_review',
      subBad.task.status === 'in_review' && badG.followupCalls === 2)
    check('DSH-51 降级②：留系统评论提示人类验收 + 记降级日志（与会话内投递失败共用同一收口）',
      commentsOf51(child52.id).some((c) => c.system === true && c.author === 'taskboard:auto-review' && c.body.includes('followup down') && c.body.includes('请人类验收'))
      && badLogErrs.some((m) => m.includes('followup down')))

    // 7) 回归：人类验收按钮（HUMAN_ACTIONS 迁移 RPC）对交验任务照常生效（非放权链路零改动）
    // child51 是「默认放权」子任务——人类照样可亲自验收（放权是加法不是转让）；child52 刚经历
    // 投递失败降级——人类兜底路径不受自动触发成败影响
    const rvHandler = createRpcHandler({ loaded: Promise.resolve(), store: rvStore, persist() {}, syncWorkspaces() {}, domain: rvDomain, scheduler, presets, sessionView })
    const rvRpc = async (method, args) => {
      const res = makeRes()
      await rvHandler(makeReq({ method, args }), res)
      return JSON.parse(res.body)
    }
    const humanAcc51 = await rvRpc('taskboard.task.transition', { taskId: child51.id, version: row51(child51.id).version, action: 'accept' })
    check('DSH-51 回归：人类 accept 按钮对（默认放权）交验任务照常生效（in_review → done）',
      humanAcc51.ok === true && humanAcc51.data.task.status === 'done')
    const humanRet51 = await rvRpc('taskboard.task.transition', { taskId: child52.id, version: row51(child52.id).version, action: 'return_todo' })
    check('DSH-51 回归：人类 return_todo 打回照常生效（不依赖自动投递成败）',
      humanRet51.ok === true && humanRet51.data.task.status === 'todo')

    // 8) 消息构造纯函数：无清单注明自拟核对点 / 超长描述截断 / 清单去固定标题
    const descTask51 = {
      id: 'task-desc-51', identifier: 'RV-99', projectId: 'ws-51', title: '长描述任务',
      description: Array.from({ length: 20 }, (_, i) => `第${i + 1}行`).join('\n'),
      status: 'in_review', priority: 'medium', labels: [], version: 2, claimedBy: null,
      reviewResult: '证据X', createdAt: '', updatedAt: '', parentTaskId: null,
    }
    const noListMsg = buildReviewTurnMessage({ comments: [] }, descTask51)
    check('DSH-51 消息构造：无清单注明「自行拟定核对点」',
      noListMsg.includes('无清单，请先按任务描述自行拟定核对点') && noListMsg.includes('证据X'))
    check('DSH-51 消息构造：超长描述截断到前 12 行并注明完整获取方式',
      noListMsg.includes('第1行') && noListMsg.includes('第12行') && !noListMsg.includes('第13行')
      && noListMsg.includes('描述过长已截断') && noListMsg.includes('taskboard_get'))
    const withListMsg = buildReviewTurnMessage({
      comments: [{ id: 'c1', taskId: 'task-desc-51', author: 'aido-chat-x', body: '## 📋 验收清单\n\n- 步骤一\n- 步骤二', system: false, at: '', kind: 'acceptance-checklist' }],
    }, descTask51)
    check('DSH-51 消息构造：清单取 kind 评论最新一份且去掉固定展示标题（不与节标题叠用）',
      withListMsg.includes('- 步骤一') && withListMsg.includes('- 步骤二') && !withListMsg.includes('## 📋 验收清单'))
    rvChatBad.disposeAll()
  }

  // ---- DSH-52：规划助手上下文存活——复活改走 agents.resume 续原会话（web 重启不失忆） ----
  // 全内存 stub：mem fs 落盘 + create/resume 双记录的 agents double，不占用真实浏览器。
  // 覆盖：重启模拟（resume 续聊 + setup 重挂 + feed 续写 + 恢复 notice + 落盘保持原 id）、
  // resume 抛错回落 create（新 id 写回落盘 + 「无法恢复」notice）、旧 host 无 resume 静默回落、
  // v3 存量 blob（无 dshSessionId）hydrate 后首句走 create 并补记 id、DSH-45 复活钉模型。
  {
    const { createChatAdvisor } = require(OUT.chat)
    const files52 = new Map()
    const fsD52 = {
      async resolve(p) { return `mem://${p}` },
      async readText(p) { if (!files52.has(p)) throw new Error(`ENOENT: ${p}`); return files52.get(p) },
      async writeText(p, content) { files52.set(p, content) },
    }
    const blob52 = () => JSON.parse(files52.get('mem://.dsh/taskboard-chat.json'))
    const store52 = { projects: [{ id: 'ws-1', key: 'TK', name: '测试项目', path: '/tmp/proj', categories: [], createdAt: '' }], tasks: [], comments: [], seq: {}, automation: {} }
    /** setup 窗口 ctx double：记录 section/context/deny 注册与事件钩子（断言规划师组合重挂 + 活 ref） */
    const setupCtx52 = (rec) => ({
      get(key) {
        if (key === 'systemPrompt') return { section(def) { rec.sections.push(def) }, context(def) { rec.contexts.push(def) } }
        if (key === 'tools') return { restrict(f) { rec.denied.push(f.deny[0]) } }
        return undefined
      },
      on(event, fn) { rec.handlers[event] = fn; return () => {} },
    })
    /** host double：create/resume 双记录且 setup 全跑真实内容；noResume=旧 host、resumeFails=续聊必败 */
    const mkG52 = (opts = {}) => {
      const g = {
        created: [], resumed: [], setups: [], disposed: 0, sent: [], attached: [], renamed: [], lastListener: null,
        resumeFailLeft: opts.resumeFails ? (opts.resumeFailTimes ?? Infinity) : 0,
        get: (key) => (key === 'fs' ? fsD52 : undefined),
        agents: {
          async create(o) {
            g.created.push(o)
            const rec = { sections: [], contexts: [], denied: [], handlers: {} }
            g.setups.push(rec)
            await o.setup(setupCtx52(rec))
            return { dispose() { g.disposed++ }, agent: { session: {}, followup(m) { g.sent.push(m) }, cancel() {} } }
          },
          ...(opts.noResume ? {} : {
            async resume(o) {
              g.resumed.push(o)
              if (g.resumeFailLeft > 0) { g.resumeFailLeft--; throw new Error('persisted session gone') }
              const rec = { sections: [], contexts: [], denied: [], handlers: {} }
              g.setups.push(rec)
              await o.setup(setupCtx52(rec))
              return { dispose() { g.disposed++ }, agent: { session: {}, followup(m) { g.sent.push(m) }, cancel() {} } }
            },
          }),
        },
        agentDefaultModel: { currentSelection: () => ({ provider: 'host-p', model: 'host-m' }) },
        agentPresets: { async mount() {} },
        sessionTitle: { rename: (_s, t) => { g.renamed.push(t) } },
        tools: { get: () => undefined },
        on(event, fn) { if (event === 'session/event') g.lastListener = fn; return () => {} },
        effect(fn) { const d = fn(); return typeof d === 'function' ? d : undefined },
      }
      return g
    }
    const advisor52 = (g) => createChatAdvisor({
      g, log: () => {}, logErr: () => {}, store: store52,
      projectPath: () => '/tmp/proj',
      presets: { defaultId: 'standard', refresh() {}, list() { return [] }, known() { return true }, resolveWorkerPreset: async (w) => w || 'standard' },
      linker: { attachWorkerSession(id) { g.attached.push(id) }, nameWorkerSession() {}, backfillWorkerSessions: async () => 0 },
    })
    const settle52 = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms))
    const notices52 = (chat, projectId) => chat.poll({ projectId, since: 0 }).items.filter((i) => i.kind === 'notice').map((i) => i.text)

    // 1) 重启模拟：创建 → send（会话 id=X 建立）→ disposeAll → 重建 advisor（hydrate）→ 再 send → resume 续聊
    {
      const gA = mkG52()
      const chatA = advisor52(gA)
      await chatA.send({ projectId: 'ws-1', text: '重启前' })
      const X = gA.created[0].sessionId
      const before = chatA.poll({ projectId: 'ws-1', since: 0 })
      const lastSeqBefore = before.items[before.items.length - 1].seq
      chatA.saveTick()
      await settle52()
      chatA.disposeAll()
      // 模拟 host 重启：全新 advisor 读同一落盘文件（feed 回看 + dshSessionId 恢复）
      const gB = mkG52()
      const chatB = advisor52(gB)
      await settle52()
      await chatB.send({ projectId: 'ws-1', text: '重启后第一句' })
      check('DSH-52 重启模拟：复活优先 agents.resume 且 resumeSessionId=原会话 id（不 create）',
        gB.resumed.length === 1 && gB.created.length === 0 && gB.resumed[0].resumeSessionId === X)
      check('DSH-52 重启模拟：resume 带 agentOptions（DSH-45 生效选择 = Host 当前）',
        gB.resumed[0].agentOptions.provider === 'host-p' && gB.resumed[0].agentOptions.model === 'host-m')
      const recB = gB.setups[gB.setups.length - 1]
      check('DSH-52 重启模拟：setup 重挂规划师组合（complete 人设 + 执行工具围栏 + board 注入）',
        recB.sections.length === 1 && recB.sections[0].complete === true && recB.sections[0].name === 'deployment:persona'
        && recB.denied.includes('bash') && recB.contexts.length === 1 && recB.contexts[0].name === 'aido:board')
      const after = chatB.poll({ projectId: 'ws-1', since: 0 })
      check('DSH-52 重启模拟：feed 连续（seq 续写）且恢复 notice 出现',
        after.items.length === before.items.length + 1 && after.items[after.items.length - 1].seq === lastSeqBefore + 1
        && after.items.some((i) => i.kind === 'notice' && i.text.includes('会话已恢复（上下文完整回载）')))
      // 路由表保持同一 id：原会话 id 的事件仍路由进同一 feed（不再一号一换）
      gB.lastListener({ id: X }, { type: 'user/message', data: { content: [{ type: 'text', text: '续聊消息' }] } })
      check('DSH-52 重启模拟：路由表保持原会话 id（事件仍路由进同一 feed）',
        chatB.poll({ projectId: 'ws-1', since: 0 }).items.some((i) => i.kind === 'user' && i.text === '续聊消息'))
      chatB.saveTick()
      await settle52()
      check('DSH-52 重启模拟：dshSessionId 保持 X 且随 v4 落盘',
        blob52().version === 4 && blob52().sessions[Object.keys(blob52().sessions)[0]].dshSessionId === X)
      check('DSH-52 重启模拟：linker 幂等重挂原会话 + 标题沿用',
        gB.attached.includes(X) && gB.renamed.includes('AI工作面板 规划助手 · 测试项目'))
      chatB.disposeAll()
    }

    // 2) resume 抛错 → 回落 create：新 id 写回 ChatMeta 并落盘、feed 含「无法恢复」notice、不抛出
    {
      files52.clear()
      const gC = mkG52()
      const chatC = advisor52(gC)
      await chatC.send({ projectId: 'ws-1', text: '第一句' }) // 干净起步：直接 create
      const oldId = gC.created[0].sessionId
      chatC.saveTick()
      await settle52()
      chatC.disposeAll()
      // 重启 + resume 必败（会话已被持久化层清理的模拟）
      const gD = mkG52({ resumeFails: true })
      const chatD = advisor52(gD)
      await settle52()
      await chatD.send({ projectId: 'ws-1', text: '重启后' }) // 不抛出即通过
      const newId = gD.created[0].sessionId
      check('DSH-52 回落：resume 抛错后回落 create（先 resume 后 create 各一次，不外抛）',
        gD.resumed.length === 1 && gD.created.length === 1 && gD.resumed[0].resumeSessionId === oldId && newId !== oldId)
      check('DSH-52 回落：feed 含「无法恢复」notice（带原因与新开会话说明）',
        notices52(chatD, 'ws-1').some((t) => t.includes('原会话上下文无法恢复') && t.includes('persisted session gone') && t.includes('已新开会话继续')))
      chatD.saveTick()
      await settle52()
      const metaIdD = Object.keys(blob52().sessions)[0]
      check('DSH-52 回落：新会话 id 写回 ChatMeta 并落盘',
        blob52().sessions[metaIdD].dshSessionId === newId)
      // 回落之后再复活：续聊目标是写回的新 id
      chatD.disposeAll()
      const gE = mkG52()
      const chatE = advisor52(gE)
      await settle52()
      await chatE.send({ projectId: 'ws-1', text: '再次重启后' })
      check('DSH-52 回落：下次复活续聊写回的新 id（写回生效）',
        gE.resumed.length === 1 && gE.created.length === 0 && gE.resumed[0].resumeSessionId === newId)
      chatE.disposeAll()
    }

    // 3) 旧 host 无 agents.resume（undefined）→ 静默回落 create（升级前行为，不发「无法恢复」）
    {
      files52.clear()
      const gF = mkG52({ noResume: true })
      const chatF = advisor52(gF)
      await chatF.send({ projectId: 'ws-1', text: '旧 host 第一句' })
      chatF.saveTick()
      await settle52()
      chatF.disposeAll()
      const gG2 = mkG52({ noResume: true })
      const chatG2 = advisor52(gG2)
      await settle52()
      await chatG2.send({ projectId: 'ws-1', text: '旧 host 重启后' })
      check('DSH-52 旧 host：无 agents.resume 静默回落 create（不尝试 resume、不抛错）',
        gG2.created.length === 1 && gG2.resumed.length === 0)
      const notes = notices52(chatG2, 'ws-1')
      check('DSH-52 旧 host：不发「无法恢复」notice（只有就绪通知，升级前行为）',
        !notes.some((t) => t.includes('无法恢复')) && notes.some((t) => t.includes('已就绪')))
      chatG2.disposeAll()
    }

    // 4) v3 存量 blob（sessions 无 dshSessionId 字段）hydrate 正常、首句发言走 create 并补记 id（v4 落盘）
    {
      files52.set('mem://.dsh/taskboard-chat.json', JSON.stringify({
        version: 3,
        sessions: { 'meta-v3': { projectId: 'ws-1', title: 'v3 旧会话', createdAt: '2026-08-30T00:00:00.000Z', lastActiveAt: '2026-08-30T00:00:00.000Z', seq: 2, items: [
          { seq: 1, kind: 'user', text: 'v3 旧问题' },
          { seq: 2, kind: 'assistant', text: 'v3 旧回答' },
        ] } },
      }))
      const gH = mkG52()
      const chatH = advisor52(gH)
      await settle52()
      const st = chatH.status({ projectId: 'ws-1' })
      check('DSH-52 v3 存量：hydrate 正常（会话列表 + feed 完整回放，不迁移报错）',
        st.sessions.length === 1 && st.sessions[0].title === 'v3 旧会话'
        && chatH.poll({ projectId: 'ws-1', sessionId: 'meta-v3', since: 0 }).items.length === 2)
      await chatH.send({ projectId: 'ws-1', sessionId: 'meta-v3', text: 'v3 会话的第一句新话' })
      check('DSH-52 v3 存量：无 dshSessionId 视为待创建——首句发言走 create（不 resume）',
        gH.created.length === 1 && gH.resumed.length === 0 && gH.created[0].sessionId.startsWith('aido-chat-'))
      chatH.saveTick()
      await settle52()
      check('DSH-52 v3 存量：新 id 补记进元会话并以 v4 落盘',
        blob52().version === 4 && blob52().sessions['meta-v3'].dshSessionId === gH.created[0].sessionId)
      chatH.disposeAll()
    }

    // 5) DSH-45 复活钉模型：resume 与 create 同语义——项目级自定义选择 + 活 ref 原地更新不回归
    {
      files52.clear()
      const gI = mkG52()
      const chatI = advisor52(gI)
      await chatI.setmodel({ projectId: 'ws-1', provider: 'prov-x', model: 'custom-m', reasoningEffort: 'max' })
      await chatI.send({ projectId: 'ws-1', text: '自定义模型首句' })
      const xid = gI.created[0].sessionId
      check('DSH-52 复活钉模型：create 用项目级自定义选择（现状）',
        gI.created.length === 1 && gI.created[0].agentOptions.provider === 'prov-x' && gI.created[0].agentOptions.model === 'custom-m')
      chatI.saveTick()
      await settle52()
      chatI.disposeAll()
      const gJ = mkG52()
      const chatJ = advisor52(gJ)
      await settle52()
      await chatJ.send({ projectId: 'ws-1', text: '自定义模型复活' })
      check('DSH-52 复活钉模型：resume 同样钉住项目级自定义选择（DSH-45 创建/复活同语义）',
        gJ.resumed.length === 1 && gJ.resumed[0].resumeSessionId === xid && gJ.created.length === 0
        && gJ.resumed[0].agentOptions.provider === 'prov-x' && gJ.resumed[0].agentOptions.model === 'custom-m')
      // resume setup 的活 ref 钩子照常注册：assemble 记快照、request 覆写请求头（DSH-45 语义不回归）
      const recJ = gJ.setups[gJ.setups.length - 1]
      const assembled = await recJ.handlers['system-prompt/assemble']('e', 'c', async () => ({ variables: {} }))
      const req = await recJ.handlers['agent/request']('e', async () => ({ provider: 'orig', model: 'orig' }))
      check('DSH-52 复活钉模型：resume 的活 ref 钩子注入自定义 provider/model/effort',
        assembled.variables.provider === 'prov-x' && assembled.variables.model === 'custom-m'
        && req.provider === 'prov-x' && req.model === 'custom-m' && req.reasoningEffort === 'max')
      chatJ.disposeAll()
    }
  }

  const failed = results.filter((x) => !x).length
  console.log(`\n${results.length - failed}/${results.length} checks passed`)
  process.exit(failed > 0 ? 1 : 0)
})().catch((e) => { console.error('TEST ERROR:', e); process.exit(1) })
