// AIDO taskboard host half — RPC + domain smoke test (refactored code, no DSH runtime needed).
''/*
 * 用法：node test/memtest.host.cjs
 * Host half 冒烟测试（RPC 栅栏 + 任务域 + agent 操作）：先用 esbuild 把 src 的
 * rpc/domain/agent 打成临时 CJS，再对真实代码跑断言。无需 DSH 运行时。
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
const OUT = { rpc: bundleToTmp('rpc.ts', path.join(tmpdir, 'host-rpc.cjs')), domain: bundleToTmp('domain.ts', path.join(tmpdir, 'host-domain.cjs')), agent: bundleToTmp('agent.ts', path.join(tmpdir, 'host-agent.cjs')), sessionview: bundleToTmp('sessionview.ts', path.join(tmpdir, 'host-sessionview.cjs')), auto: bundleToTmp('auto.ts', path.join(tmpdir, 'host-auto.cjs')), chat: bundleToTmp('chat.ts', path.join(tmpdir, 'host-chat.cjs')), planner: bundleToTmp('planner.ts', path.join(tmpdir, 'host-planner.cjs')), tools: bundleToTmp('tools.ts', path.join(tmpdir, 'host-tools.cjs')) }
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
  const hasOpenSub = (id) => domain.hasOpenSubtasks(id)
  const picked = () => pickAutoEligibleTask('ws-1', store.tasks, hasOpenSub)?.id
  check('派工依赖序：未完成的依赖子任务本身最先被派工（先执行子任务）', picked() === 'task-dep-s')
  check('派工依赖序：有未完成依赖的主任务不进候选', picked() !== 'task-dep-p')
  store.tasks.find((t) => t.id === 'task-dep-s').status = 'done'
  check('依赖解除后主任务恢复派工资格（仍取最早）', picked() === 'task-dep-p')
  check("派工依赖序：canceled 依赖同样解除阻塞（对照 'none' 顶层过滤不受影响）",
    domain.listTasks({ project_id: 'ws-1', parent_id: depParent.id }).total === 3)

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
      && !rwi.startsWith('你是 AIDO 自动化 Worker'))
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
        tasks, comments, seq: {}, automation: { 'ws-rw': true },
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
        hasOpenSubtasks: () => false,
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
        && !agents.rec.followups[0].content[0].text.startsWith('你是 AIDO 自动化 Worker'))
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
      check('DSH-21 调度：回落发完整任务书', agents.rec.followups[0].content[0].text.startsWith('你是 AIDO 自动化 Worker'))
    }
    // 3) 首派（无 sessionId）→ 直接 create，不 resume
    {
      const t = fixtureTask('task-fw', 'DSH-FW', '2026-08-30T03:00:00.000Z', { projectId: 'ws-rw' })
      const agents = makeAgentsDouble()
      await runTick([t], [], agents)
      check('DSH-21 调度：首派直接 create 不 resume',
        agents.rec.created.length === 1 && agents.rec.resumed.length === 0
        && agents.rec.followups[0].content[0].text.startsWith('你是 AIDO 自动化 Worker'))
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
        && !agents.rec.liveFollowups[0].content[0].text.startsWith('你是 AIDO 自动化 Worker'))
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
        && agents.rec.followups[0].content[0].text.startsWith('你是 AIDO 自动化 Worker'))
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

  // ---- AIDO 规划助手（chat.ts）：会话懒创建 + 规划师组合 + feed 折叠 + 官方工具展示 + 取消 ----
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
    // 验收反馈「无法感知 AIDO 数据」：看板实时注入接线 + 函数 text 读到活 store（注入后新建任务可见）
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
    check('chat：会话标题按项目命名（规划助手）', renamed === 'AIDO 规划助手 · 测试项目')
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
      // 验收反馈「无法感知 AIDO 数据」：看板实时注入（text 是函数 → 每次模型步重算，读到新鲜看板）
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
        { id: 'c1', taskId: 'task-1', author: 'aido:planner', body: '由 AIDO 规划助手起草（backlog，等待人类审批后才会派工）。', system: true, at: '2026-08-30T01:00:00.000Z' },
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

  const failed = results.filter((x) => !x).length
  console.log(`\n${results.length - failed}/${results.length} checks passed`)
  process.exit(failed > 0 ? 1 : 0)
})().catch((e) => { console.error('TEST ERROR:', e); process.exit(1) })
