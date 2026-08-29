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
const OUT = { rpc: bundleToTmp('rpc.ts', path.join(tmpdir, 'host-rpc.cjs')), domain: bundleToTmp('domain.ts', path.join(tmpdir, 'host-domain.cjs')), agent: bundleToTmp('agent.ts', path.join(tmpdir, 'host-agent.cjs')), sessionview: bundleToTmp('sessionview.ts', path.join(tmpdir, 'host-sessionview.cjs')) }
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

  const failed = results.filter((x) => !x).length
  console.log(`\n${results.length - failed}/${results.length} checks passed`)
  process.exit(failed > 0 ? 1 : 0)
})().catch((e) => { console.error('TEST ERROR:', e); process.exit(1) })
