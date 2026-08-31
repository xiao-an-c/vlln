/*
 * AIDO taskboard client —— 内存浏览器（jsdom）冒烟测试。
 * 用法：node test/memtest.client.cjs
 * 加载真实构建产物 .dsh-plugin/client.js，mock /taskboard-rpc，
 * 断言：入口按钮 / 看板渲染 / 列折叠 / Markdown / 详情抽屉 / CAS RPC / 新建弹窗 / Esc 分层 /
 *       草稿记录（DSH-19：评论按任务、新建按项目/子任务上下文，关闭不丢、成功即清）/
 *       AIDO 对话面板（DSH-20：官方工具标题、toolend 状态、发送回显、关闭重开历史回放）。
 * 全程进程内完成，不需要真实浏览器。
 *
 * 测试依赖（react / react-dom / jsdom）刻意不入仓库主依赖（官方 bundle 包从简）：
 *   cd packages/taskboard/test && npm install --no-audit --no-fund --loglevel=error
 * 或用 TB_TEST_MODULES 指向已装好这三个包的 node_modules 目录。
 */
'use strict'
const fs = require('fs')
const path = require('path')
const BUNDLE = process.argv[2] || path.join(__dirname, '../.dsh-plugin/client.js')
const VENDOR = process.env.TB_TEST_MODULES
const vendorRequire = (id) => require(VENDOR !== undefined ? path.join(VENDOR, id) : id)
const { JSDOM } = vendorRequire('jsdom')


// ---------- 1. DOM bootstrap ----------
const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
  url: 'http://127.0.0.1:3080',
  pretendToBeVisual: true,
})
global.window = dom.window
global.document = dom.window.document
Object.defineProperty(global, 'navigator', { value: dom.window.navigator, configurable: true })
global.HTMLElement = dom.window.HTMLElement
global.HTMLInputElement = dom.window.HTMLInputElement
global.HTMLTextAreaElement = dom.window.HTMLTextAreaElement
global.SVGElement = dom.window.SVGElement
global.KeyboardEvent = dom.window.KeyboardEvent
global.MouseEvent = dom.window.MouseEvent
global.Event = dom.window.Event
global.Node = dom.window.Node
global.localStorage = dom.window.localStorage
global.getComputedStyle = dom.window.getComputedStyle
global.requestAnimationFrame = (cb) => setTimeout(cb, 0)
global.cancelAnimationFrame = (id) => clearTimeout(id)

// ---------- 2. module table (what the dsh client runtime provides) ----------
const react = vendorRequire('react')
const jsxRuntime = vendorRequire('react/jsx-runtime')
const reactDom = vendorRequire('react-dom')
const reactDomClient = vendorRequire('react-dom/client')
const moduleTable = {
  react,
  'react/jsx-runtime': jsxRuntime,
  'react-dom': Object.assign({}, reactDom, { default: reactDom }),
}
const loaded = {}
dom.window.__ModuleLoader__ = {
  load({ id, factory }) {
    loaded[id] = factory((mod) => {
      if (!(mod in moduleTable)) throw new Error(`module not in table: ${mod}`)
      return moduleTable[mod]
    })
  },
}
// 加载真实构建产物（window.__ModuleLoader__.load 包装的 CJS bundle）
const bundleCode = fs.readFileSync(path.resolve(BUNDLE), 'utf8')
;(0, eval)(bundleCode)

// ---------- 3. RPC mock ----------
const rpcCalls = []
let doneCount = 8
const doneTasks = []
for (let i = 0; i < doneCount; i++) {
  doneTasks.push({
    id: `task-d${i}`, identifier: `DSH-D${i}`, projectId: 'ws-1', title: `已完成的任务 ${i}`,
    description: '', status: 'done', priority: 'low', labels: [], version: 3, claimedBy: null,
    reviewResult: '', createdAt: '2026-08-28T01:00:00.000Z', updatedAt: `2026-08-28T0${i % 10}:30:00.000Z`,
    categoryId: null, presetId: null, sessionId: null, parentTaskId: null,
    subtaskTotal: 0, subtaskDone: 0, subtaskOpen: 0,
  })
}
const tasks = [
  {
    id: 'task-1', identifier: 'DSH-1', projectId: 'ws-1', title: '修复登录 bug',
    description: '**加粗** 与 `code`', status: 'backlog', priority: 'high', labels: [], version: 1,
    claimedBy: null, reviewResult: '', createdAt: '2026-08-28T08:00:00.000Z', updatedAt: '2026-08-28T08:00:00.000Z',
    categoryId: 'cat-a', presetId: null, sessionId: null, parentTaskId: null,
    // DSH-14 依赖序：3 个子任务（DSH-8 已取消 / DSH-2、DSH-3 未完成）→ 进度 1/3，2 个未完成依赖
    subtaskTotal: 3, subtaskDone: 1, subtaskOpen: 2,
  },
  {
    // 已取消的依赖子任务：依赖解除（canceled），但仍挂在 DSH-1 下；排在 DSH-2 之前以验证依赖序展示
    id: 'task-8', identifier: 'DSH-8', projectId: 'ws-1', title: '已取消的依赖子任务', description: '',
    status: 'canceled', priority: 'low', labels: [], version: 2, claimedBy: null, reviewResult: '',
    createdAt: '2026-08-28T07:30:00.000Z', updatedAt: '2026-08-28T07:40:00.000Z',
    categoryId: null, presetId: null, sessionId: null, parentTaskId: 'task-1',
    subtaskTotal: 0, subtaskDone: 0, subtaskOpen: 0,
  },
  {
    id: 'task-2', identifier: 'DSH-2', projectId: 'ws-1', title: '实现导出功能', description: '',
    status: 'todo', priority: 'medium', labels: [], version: 1, claimedBy: null, reviewResult: '',
    createdAt: '2026-08-28T07:00:00.000Z', updatedAt: '2026-08-28T07:00:00.000Z',
    categoryId: null, presetId: 'code', sessionId: null, parentTaskId: 'task-1',
    subtaskTotal: 0, subtaskDone: 0, subtaskOpen: 0,
  },
  {
    id: 'task-3', identifier: 'DSH-3', projectId: 'ws-1', title: '性能优化', description: '',
    status: 'in_progress', priority: 'urgent', labels: [], version: 2, claimedBy: 'taskboard-auto-abc',
    reviewResult: '', createdAt: '2026-08-28T06:00:00.000Z', updatedAt: '2026-08-28T06:30:00.000Z',
    categoryId: null, presetId: null, sessionId: 'sess-1', parentTaskId: 'task-1',
    subtaskTotal: 0, subtaskDone: 0, subtaskOpen: 0,
  },
  {
    id: 'task-6', identifier: 'DSH-6', projectId: 'ws-1', title: '已结束的会话任务', description: '',
    status: 'in_review', priority: 'medium', labels: [], version: 5, claimedBy: null,
    reviewResult: '已完成', createdAt: '2026-08-28T05:00:00.000Z', updatedAt: '2026-08-28T05:30:00.000Z',
    categoryId: null, presetId: null, sessionId: 'sess-gone', parentTaskId: null,
    subtaskTotal: 0, subtaskDone: 0, subtaskOpen: 0,
  },
  {
    id: 'task-7', identifier: 'DSH-7', projectId: 'ws-1', title: '历史无 cwd 会话任务', description: '',
    status: 'backlog', priority: 'low', labels: [], version: 1, claimedBy: null,
    reviewResult: '', createdAt: '2026-08-28T04:00:00.000Z', updatedAt: '2026-08-28T04:00:00.000Z',
    categoryId: null, presetId: null, sessionId: 'sess-legacy', parentTaskId: null,
    subtaskTotal: 0, subtaskDone: 0, subtaskOpen: 0,
  },
  ...doneTasks,
]
const snapshotData = {
  projects: [{
    id: 'ws-1', key: 'DSH', name: 'dsh', path: '/tmp/dsh', categories: [{ id: 'cat-a', name: '后端' }],
    presetId: 'standard',
  }],
  tasks,
  statuses: ['backlog', 'todo', 'in_progress', 'in_review', 'blocked', 'done', 'canceled'],
}
// DSH-20：AIDO 对话面板的 host feed double（含官方工具标题 / toolend 配对 / 回落工具名）
const chatState = {
  pollCalls: 0,
  busy: false,
  feed: [
    { seq: 1, kind: 'notice', text: 'AIDO 规划助手已就绪 · 只研究不执行 · 工作目录 /tmp/dsh' },
    { seq: 2, kind: 'user', text: '看看这个项目是做什么的' },
    { seq: 3, kind: 'delta', text: '它在' },
    { seq: 4, kind: 'delta', text: '做插件。' },
    { seq: 5, kind: 'tool', name: 'bash', callId: 'c1', title: 'ls -la /tmp/dsh', card: 'terminal' },
    { seq: 6, kind: 'toolend', callId: 'c1', name: 'bash', error: false, title: '命令完成' },
    { seq: 7, kind: 'tool', name: 'mystery_tool', callId: 'c2' },
    { seq: 8, kind: 'toolend', callId: 'c2', name: 'mystery_tool', error: true },
    { seq: 9, kind: 'assistant', text: '**DSH 插件仓库**，看板是对话的主要话题。' },
    { seq: 10, kind: 'turn', phase: 'end' },
  ],
}
function rpcHandle(body) {
  rpcCalls.push({ method: body.method, args: body.args })
  switch (body.method) {
    case 'taskboard.snapshot': return { ok: true, data: snapshotData }
    case 'taskboard.presets': return { ok: true, data: { presets: [
      { id: 'standard', name: '标准', description: '' }, { id: 'code', name: 'Code PTC', description: '' },
    ], defaultId: 'standard' } }
    case 'taskboard.automation': return { ok: true, data: { enabled: true, active: 1, ended: ['sess-gone'] } }
    case 'taskboard.task': {
      const t = tasks.find((x) => x.id === body.args.taskId) || tasks[0]
      // DSH-14 回归口：DSH-D0 返回旧版 host 形状（无 parent/subtasks/sessionRunning 字段），
      // 模拟「web 进程未重启、内存中 host 还是旧代码」的混合版本窗口
      if (t.id === 'task-d0') {
        return { ok: true, data: { task: t, comments: [
          { author: 'human:web-client', body: '请尽快处理', system: false, at: '2026-08-28T09:00:00.000Z' },
        ] } }
      }
      const taskView = (x) => ({ id: x.id, identifier: x.identifier, title: x.title, status: x.status })
      const parent = t.parentTaskId ? tasks.find((x) => x.id === t.parentTaskId) || null : null
      const subtasks = tasks.filter((x) => x.parentTaskId === t.id)
      return { ok: true, data: { task: t, parent: parent !== null ? taskView(parent) : null, subtasks: subtasks.map(taskView), comments: [
        { author: 'human:web-client', body: '请尽快处理', system: false, at: '2026-08-28T09:00:00.000Z' },
      ], sessionRunning: t.sessionId === 'sess-1' } }
    }
    case 'taskboard.task.transition': return { ok: true, data: { task: tasks[0] } }
    case 'taskboard.task.comment': return { ok: true, data: { task: tasks[0] } }
    case 'taskboard.task.update': return { ok: true, data: { task: tasks[0] } }
    case 'taskboard.task.create': return { ok: true, data: { task: tasks[0], categories: [] } }
    case 'taskboard.category.create': return { ok: true, data: { categories: [], created: { id: 'c', name: 'n' } } }
    case 'taskboard.category.rename': return { ok: true, data: { categories: [] } }
    case 'taskboard.category.delete': return { ok: true, data: { categories: [], unassigned: 0 } }
    case 'taskboard.automation.set': return { ok: true, data: { enabled: body.args.enabled === true, active: 0, ended: [] } }
    case 'taskboard.project.preset': return { ok: true, data: { projectId: body.args.projectId, presetId: body.args.presetId } }
    // DSH-20：AIDO 对话面板（ChatPanel）
    case 'chat.status': return { ok: true, data: { ready: true, busy: chatState.busy, sessionId: 'aido-chat-ws-1-1-deadbeef' } }
    case 'chat.poll': {
      chatState.pollCalls++
      const since = typeof body.args.since === 'number' ? body.args.since : 0
      return { ok: true, data: { items: chatState.feed.filter((i) => i.seq > since), busy: chatState.busy } }
    }
    case 'chat.send': {
      chatState.feed.push({ seq: chatState.feed.length + 1, kind: 'user', text: body.args.text })
      return { ok: true, data: { ok: true, sessionId: 'aido-chat-ws-1-1-deadbeef' } }
    }
    case 'chat.cancel': return { ok: true, data: { ok: true } }
    // DSH-15：会话查看层
    case 'taskboard.session.view': {
      const info = {
        'sess-1': { found: true, running: true, openable: true },
        'sess-gone': { found: true, running: false, openable: true },
        'sess-legacy': { found: true, running: false, openable: false },
      }[body.args.sessionId] || { found: false, running: false, openable: false }
      return { ok: true, data: info }
    }
    case 'taskboard.session.transcript': return { ok: true, data: { found: true, running: false, entries: [
      { k: 'user', text: '你是 Taskboard 自动化 Worker，独立完成下面这个任务。' },
      { k: 'assistant', text: '开始认领任务并完成工作。' },
      { k: 'tool', name: 'taskboard_claim', args: '{"task_id":"t1"}' },
      { k: 'tool-result', text: '{"task":{"id":"t1","status":"in_progress"}}' },
    ] } }
    default: return { ok: false, code: 'NO_METHOD', message: `unknown method: ${body.method}` }
  }
}
global.fetch = async (url, opts) => {
  const body = JSON.parse(opts.body)
  return { json: async () => rpcHandle(body) }
}

// ---------- 4. fake client ctx + slots ----------
const registered = new Map()
let openedSessions = []
const sessionsState = {
  ids: ['sess-1'],
  refreshCalls: 0,
}
const slotsService = {
  inject(_name, register) { register() },
  register(options, component) { registered.set(options.id, { options, component }); return options },
}
const ctx = {
  inject(_deps, fn) { fn({ slots: slotsService }) },
  interval(fn, ms) {
    const t = setInterval(fn, ms)
    return () => clearInterval(t)
  },
  sessions: {
    list: { getSnapshot: () => ({ ids: sessionsState.ids }) },
    open(id) { openedSessions.push(id) },
    // DSH-15：模拟基线刷新——把已结束会话带回清单
    refresh() {
      sessionsState.refreshCalls++
      if (!sessionsState.ids.includes('sess-gone')) sessionsState.ids.push('sess-gone')
      return Promise.resolve()
    },
  },
}

// ---------- 5. mount ----------
const plugin = loaded['@vlln/dsh-plugin-taskboard']
plugin.apply(ctx)
const containers = new Map()
for (const [id, slot] of registered) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = reactDomClient.createRoot(container)
  root.render(slot.component())
  containers.set(id, root)
}

// ---------- helpers ----------
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function waitFor(predicate, label, timeout = 3000) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    try {
      const v = predicate()
      if (v) return v
    } catch { /* keep waiting */ }
    await sleep(25)
  }
  throw new Error(`waitFor timeout: ${label}`)
}
const all = (selector) => [...document.querySelectorAll(selector)]
const text = (selector) => all(selector).map((el) => el.textContent).join('|')
function click(el) {
  el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }))
}
function type(el, value) {
  const proto = el.tagName === 'TEXTAREA' ? dom.window.HTMLTextAreaElement.prototype : dom.window.HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value)
  el.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
}
function pressEscape() {
  document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
}
/** 在某个元素上派发 Escape（真实浏览器里事件目标是内部元素：捕获层先于气泡层，弹窗独占按键） */
function pressEscapeOn(el) {
  el.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
}
const results = []
function check(name, cond) {
  results.push({ name, ok: Boolean(cond) })
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`)
}
function rpc(name) {
  return rpcCalls.filter((c) => c.method === name)
}

// ---------- 6. assertions ----------
;(async () => {
  // 入口按钮
  const entry = await waitFor(() => document.querySelector('.tb-entry-btn'), 'entry button')
  check('入口按钮渲染且文案 AIDO', entry !== null && entry.textContent.includes('AIDO'))

  // 打开看板
  click(entry)
  await waitFor(() => document.querySelector('.tb-panel'), 'panel')
  check('看板浮层打开（.tb-panel portal 到 body）', document.body.querySelector(':scope > .tb-backdrop') !== null)
  await waitFor(() => all('.tb-col').length === 7, '7 columns')
  check('七个状态列齐全', all('.tb-ch-tog, .tb-ch span').some((el) => el.textContent === '待批准'))
  check('头部标题 AIDO / AI 任务清单', text('.tb-title') === 'AIDO' && text('.tb-sub').includes('AI 任务清单'))
  await waitFor(() => text('.tb-card').includes('DSH-1 · v1'), 'DSH-1 card')
  check('任务卡片渲染（编号 · 版本）', text('.tb-card').includes('DSH-1 · v1'))
  check('卡片角标：分类 #后端 与 ⚡Code PTC', text('.tb-card .tb-cp').includes('#后端') && text('.tb-card .tb-cp').includes('⚡Code PTC'))
  // DSH-14：卡片关联角标（子任务 ↗ 主任务编号；主任务 ↳ 子任务计数）
  check('卡片角标：子任务显示 ↗DSH-1 主任务编号', all('.tb-card').some((el) => el.textContent.includes('DSH-2 · v1') && el.textContent.includes('↗DSH-1')))
  // DSH-14 返工（依赖序）：主任务卡片显示完成进度 + 未完成依赖 ⛔ 告警
  check('卡片角标：主任务显示依赖进度 ↳ 子任务 1/3', all('.tb-card').some((el) => el.textContent.includes('DSH-1 · v1') && el.textContent.includes('↳ 子任务 1/3')))
  check('卡片角标：未完成依赖显示 ⛔ 依赖未完成×2', all('.tb-card').some((el) => el.textContent.includes('DSH-1 · v1') && el.textContent.includes('⛔ 依赖未完成×2')))
  check('卡片角标：无未完成依赖的子任务卡片无 ⛔ 告警', all('.tb-card').every((el) => !(el.textContent.includes('DSH-2 · v1') && el.textContent.includes('⛔'))))
  check('分类侧栏：全部/未分类/后端', text('.tb-cati .nm').includes('全部') && text('.tb-cati .nm').includes('未分类') && text('.tb-cati .nm').includes('后端'))

  // done 列折叠（8 > 6 自动折叠）
  await waitFor(() => text('.tb-fold').includes('已折叠 8 个任务'), 'fold summary')
  check('完成列超阈值自动折叠', text('.tb-fold').includes('已折叠 8 个任务'))
  check('折叠摘要显示最近任务标题', text('.tb-fold-sub').includes('已完成的任务'))
  click(document.querySelector('.tb-fold'))
  await waitFor(() => all('.tb-card').some((el) => el.textContent.includes('DSH-D0')), 'unfolded done cards')
  check('点击摘要手动展开完成列', all('.tb-card').some((el) => el.textContent.includes('DSH-D0')))

  // Markdown 渲染（详情抽屉）
  const card1 = all('.tb-card').find((el) => el.textContent.includes('DSH-1'))
  click(card1)
  await waitFor(() => document.querySelector('.tb-detail'), 'drawer')
  await waitFor(() => document.querySelector('.tb-detail .tb-md strong'), 'md strong')
  check('描述 Markdown 渲染 **加粗** → <strong>', document.querySelector('.tb-detail .tb-md strong').textContent === '加粗')
  check('行内代码渲染为 <code>', document.querySelector('.tb-detail .tb-md code.tb-md-code') !== null)
  check('人工权威操作区 + 批准按钮', text('.tb-sec').includes('人工权威操作') && all('.tb-act button').some((b) => b.textContent === '批准 → 待认领'))
  check('评论列表渲染', text('.tb-cm').includes('human:web-client') && text('.tb-cm').includes('请尽快处理'))

  // DSH-14：抽屉关联任务区（DSH-1 是主任务：无主任务 + 3 个子任务，其中 2 个未完成依赖）+ 双向链接导航
  check('抽屉头部：主任务选择器行', all('.tb-dcat').some((el) => el.textContent.includes('主任务')))
  check('关联任务区：主任务显示「无（顶层任务）」', all('.tb-linkrow').some((row) => row.textContent.includes('↗ 主任务') && row.textContent.includes('无（顶层任务）')))
  check('关联任务区：子任务计数显示完成进度 1/3', text('.tb-linkrow').includes('↳ 子任务（1/3）'))
  check('关联任务区：列出 DSH-2 与 DSH-3', all('.tb-link').some((b) => b.textContent.includes('DSH-2 · 实现导出功能'))
    && all('.tb-link').some((b) => b.textContent.includes('DSH-3 · 性能优化')))
  // DSH-14 返工（依赖序）：未完成依赖告警横幅 + 子任务列表未完成排前（DSH-8 已取消沉底）
  check('详情：未完成依赖显示告警横幅（列出 DSH-2、DSH-3）', (() => {
    const warn = document.querySelector('.tb-depwarn')
    return warn !== null && warn.textContent.includes('子任务是依赖项') && warn.textContent.includes('DSH-2、DSH-3') && warn.textContent.includes('认领 / 提交验收')
  })())
  check('详情：子任务列表按依赖序排列（未完成排前，已取消 DSH-8 沉底）', (() => {
    const rows = all('.tb-linkrow.sub')
    return rows.length === 3 && rows[0].textContent.includes('DSH-2') && rows[1].textContent.includes('DSH-3') && rows[2].textContent.includes('DSH-8')
  })())
  click(all('.tb-link').find((b) => b.textContent.includes('DSH-2')))
  await waitFor(() => text('.tb-dh').includes('DSH-2 · 版本'), 'drawer switched to DSH-2')
  check('双向链接：点子任务跳转到子任务抽屉', text('.tb-dh').includes('DSH-2 · 版本'))
  check('详情：无未完成依赖的子任务抽屉无告警横幅', document.querySelector('.tb-depwarn') === null)
  await waitFor(() => all('.tb-linkrow').some((row) => row.textContent.includes('↗ 主任务') && row.textContent.includes('DSH-1 · 修复登录 bug')), 'parent link row in DSH-2 drawer')
  check('双向链接：子任务抽屉反向显示主任务', all('.tb-linkrow').some((row) => row.textContent.includes('↗ 主任务') && row.textContent.includes('DSH-1 · 修复登录 bug')))
  click(all('.tb-link').find((b) => b.textContent.includes('DSH-1 · 修复登录 bug')))
  await waitFor(() => text('.tb-dh').includes('DSH-1 · 版本'), 'drawer switched back to DSH-1')
  check('双向链接：点主任务跳回主任务抽屉', text('.tb-dh').includes('DSH-1 · 版本'))

  // DSH-14：从抽屉新建子任务（主任务固定）
  click(all('.tb-act button').find((b) => b.textContent === '＋ 新建子任务'))
  await waitFor(() => document.querySelector('.tb-form'), 'subtask create modal')
  check('新建子任务弹窗：固定主任务展示行', text('.tb-form .tb-fixedparent').includes('DSH-1 · 修复登录 bug'))
  type(document.querySelector('.tb-form input'), '登录页子任务')
  await waitFor(() => all('.tb-form button').find((b) => b.textContent === '创建')?.disabled === false, 'subtask create enabled')
  click(all('.tb-form button').find((b) => b.textContent === '创建'))
  await waitFor(() => rpc('taskboard.task.create').length > 0, 'subtask create rpc')
  check('新建子任务 RPC 携带 parentTaskId', rpc('taskboard.task.create')[0].args.parentTaskId === 'task-1')
  await waitFor(() => document.querySelector('.tb-form') === null, 'subtask modal closed')
  check('子任务创建成功后弹窗关闭且抽屉保持', document.querySelector('.tb-form') === null && document.querySelector('.tb-detail') !== null)

  // 权威操作 → transition RPC
  click(all('.tb-act button').find((b) => b.textContent === '批准 → 待认领'))
  await waitFor(() => rpc('taskboard.task.transition').length > 0, 'transition rpc')
  check('状态迁移 RPC（approve, CAS 版本）', rpc('taskboard.task.transition')[0].args.action === 'approve'
    && rpc('taskboard.task.transition')[0].args.taskId === 'task-1' && rpc('taskboard.task.transition')[0].args.version === 1)

  // 评论输入（Ctrl+Enter 提交）
  const cmt = document.querySelector('.tb-cmtwrap textarea')
  type(cmt, '新评论内容')
  cmt.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }))
  await waitFor(() => rpc('taskboard.task.comment').length > 0, 'comment rpc')
  check('评论 RPC（Markdown 正文）', rpc('taskboard.task.comment')[0].args.body === '新评论内容')

  // ---- DSH-19：评论草稿（按任务隔离；关闭抽屉/切换任务不丢，发送成功才清除；静默恢复 + × 清空） ----
  const draftsRaw = () => localStorage.getItem('dsh-taskboard-drafts-v1') || ''
  await waitFor(() => document.querySelector('.tb-cmtwrap textarea').value === '', 'cmt cleared after first send')
  check('评论发送成功后输入框清空', document.querySelector('.tb-cmtwrap textarea').value === '')
  check('评论发送成功后草稿条目清除', !draftsRaw().includes('cmt:task-1'))
  check('无「恢复」提示元素（静默恢复）', document.querySelector('.tb-drafthint') === null)
  // 输入但不发送 → 即时落 localStorage；内容非空出现 × 清空按钮
  type(document.querySelector('.tb-cmtwrap textarea'), '这是 DSH-1 的待发草稿')
  await waitFor(() => draftsRaw().includes('cmt:task-1') && draftsRaw().includes('待发草稿'), 'cmt draft saved')
  check('评论输入即时保存草稿（cmt:<taskId>）', draftsRaw().includes('cmt:task-1') && draftsRaw().includes('待发草稿'))
  check('输入后评论框出现 × 清空按钮', document.querySelector('.tb-cmtwrap .tb-mde-clr') !== null)
  // 关抽屉 → 重开 → 草稿静默恢复（关闭不丢）
  pressEscape()
  await waitFor(() => document.querySelector('.tb-detail') === null, 'drawer closed for cmt draft')
  click(all('.tb-card').find((el) => el.textContent.includes('DSH-1')))
  await waitFor(() => document.querySelector('.tb-cmtwrap textarea')?.value === '这是 DSH-1 的待发草稿', 'cmt draft restored')
  check('关闭抽屉后重开：评论草稿静默恢复', document.querySelector('.tb-cmtwrap textarea').value === '这是 DSH-1 的待发草稿')
  // 草稿按任务隔离：DSH-2 为空（无 × 按钮）、DSH-1 保留
  click(all('.tb-link').find((b) => b.textContent.includes('DSH-2')))
  await waitFor(() => text('.tb-dh').includes('DSH-2 · 版本'), 'drawer at DSH-2 for isolation')
  await waitFor(() => document.querySelector('.tb-cmtwrap textarea') !== null, 'DSH-2 cmtbox mounted')
  check('切换任务：DSH-2 评论框为空且无 ×（草稿互不串扰）', document.querySelector('.tb-cmtwrap textarea').value === '' && document.querySelector('.tb-cmtwrap .tb-mde-clr') === null)
  click(all('.tb-link').find((b) => b.textContent.includes('DSH-1 · 修复登录 bug')))
  await waitFor(() => document.querySelector('.tb-cmtwrap textarea')?.value === '这是 DSH-1 的待发草稿', 'draft survives switch back')
  check('切回 DSH-1：草稿仍在', document.querySelector('.tb-cmtwrap textarea').value === '这是 DSH-1 的待发草稿')
  // × 清空：一键清空内容并同步移除草稿，随后按钮隐藏
  click(document.querySelector('.tb-cmtwrap .tb-mde-clr'))
  await waitFor(() => document.querySelector('.tb-cmtwrap textarea').value === '' && !draftsRaw().includes('cmt:task-1'), 'cmt cleared by x')
  check('× 清空按钮：点击后评论框清空且草稿移除', document.querySelector('.tb-cmtwrap textarea').value === '' && !draftsRaw().includes('cmt:task-1'))
  check('清空后 × 按钮隐藏', document.querySelector('.tb-cmtwrap .tb-mde-clr') === null)
  // 重新输入草稿，供下方发送用例使用
  type(document.querySelector('.tb-cmtwrap textarea'), '这是 DSH-1 的待发草稿')
  await waitFor(() => draftsRaw().includes('cmt:task-1'), 'cmt draft retyped')
  // 发送恢复的草稿 → RPC 正文正确 + 草稿清除
  document.querySelector('.tb-cmtwrap textarea').dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }))
  await waitFor(() => rpc('taskboard.task.comment').length >= 2, 'restored comment sent')
  check('恢复草稿发送 RPC 正文正确', rpc('taskboard.task.comment')[1].args.body === '这是 DSH-1 的待发草稿')
  await waitFor(() => document.querySelector('.tb-cmtwrap textarea').value === '', 'cmt box cleared after restored send')
  await waitFor(() => !draftsRaw().includes('cmt:task-1'), 'cmt draft removed after send')
  check('发送成功后评论框与草稿一并清除', document.querySelector('.tb-cmtwrap textarea').value === '' && !draftsRaw().includes('cmt:task-1'))

  // 编辑弹窗（面板级）→ 保存 → update RPC
  click(all('.tb-act button').find((b) => b.textContent.includes('编辑信息')))
  await waitFor(() => document.querySelector('.tb-form'), 'edit modal')
  check('编辑弹窗打开（编辑任务 DSH-1）', text('.tb-form strong').includes('编辑任务 DSH-1'))
  check('编辑弹窗含主任务选择（DSH-14）', text('.tb-form').includes('主任务'))
  click(all('.tb-form button').find((b) => b.textContent === '保存'))
  await waitFor(() => rpc('taskboard.task.update').length > 0, 'update rpc')
  check('编辑保存 RPC（CAS 版本 1）', rpc('taskboard.task.update')[0].args.taskId === 'task-1' && rpc('taskboard.task.update')[0].args.version === 1)
  check('编辑保存 RPC 携带 parentTaskId（null = 顶层）', rpc('taskboard.task.update')[0].args.parentTaskId === null)
  await waitFor(() => document.querySelector('.tb-form') === null, 'edit modal closed')
  check('保存成功后编辑弹窗关闭', document.querySelector('.tb-form') === null)

  // Esc 分层退出：抽屉开着 → 先关抽屉；再按 → 关看板
  check('抽屉仍打开', document.querySelector('.tb-detail') !== null)
  pressEscape()
  await waitFor(() => document.querySelector('.tb-detail') === null, 'drawer closed by esc')
  check('Esc 第一层：关详情抽屉，看板保持', document.querySelector('.tb-detail') === null && document.querySelector('.tb-panel') !== null)
  pressEscape()
  await waitFor(() => document.querySelector('.tb-panel') === null, 'panel closed by esc')
  check('Esc 第二层：关闭看板浮层', document.querySelector('.tb-panel') === null)

  // 重新打开 → 新建任务弹窗
  click(document.querySelector('.tb-entry-btn'))
  await waitFor(() => document.querySelector('.tb-panel'), 'panel reopen')
  click(all('.tb-head button').find((b) => b.textContent === '＋ 任务'))
  await waitFor(() => document.querySelector('.tb-form'), 'create modal')
  const createBtn = all('.tb-form button').find((b) => b.textContent === '创建')
  check('新建弹窗打开且空标题禁用创建', createBtn !== null && createBtn.disabled === true)
  const titleInput = document.querySelector('.tb-form input')
  type(titleInput, '全新任务')
  await waitFor(() => createBtn.disabled === false, 'create enabled')
  const createCountBefore = rpc('taskboard.task.create').length
  click(createBtn)
  await waitFor(() => rpc('taskboard.task.create').length > createCountBefore, 'create rpc')
  const createCalls = rpc('taskboard.task.create')
  const createArgs = createCalls[createCalls.length - 1].args
  check('新建任务 RPC（标题/默认优先级/初始状态，无主任务）', createArgs.title === '全新任务' && createArgs.priority === 'medium' && createArgs.startStatus === 'backlog' && createArgs.parentTaskId === undefined)
  await waitFor(() => document.querySelector('.tb-form') === null, 'create modal closed')
  check('创建成功后弹窗关闭', document.querySelector('.tb-form') === null)

  // ---- DSH-19：新建任务草稿（按项目作用域；Esc/取消不丢，创建成功即清；子任务上下文独立） ----
  click(all('.tb-head button').find((b) => b.textContent === '＋ 任务'))
  await waitFor(() => document.querySelector('.tb-form'), 'create modal for draft')
  type(document.querySelector('.tb-form input'), '草稿任务标题')
  type(document.querySelector('.tb-form textarea'), '草稿任务描述')
  await waitFor(() => draftsRaw().includes('new:ws-1/title') && draftsRaw().includes('new:ws-1/desc'), 'task draft saved')
  check('新建任务：标题/描述草稿即时保存', draftsRaw().includes('草稿任务标题') && draftsRaw().includes('草稿任务描述'))
  // Esc（事件目标=内部元素）只关弹窗不落面板层；取消语义保留草稿
  pressEscapeOn(document.body)
  await waitFor(() => document.querySelector('.tb-form') === null, 'create modal esc closed')
  check('Esc/取消关闭新建弹窗后草稿保留', draftsRaw().includes('new:ws-1/title'))
  click(all('.tb-head button').find((b) => b.textContent === '＋ 任务'))
  await waitFor(() => document.querySelector('.tb-form input')?.value === '草稿任务标题', 'title draft restored')
  await waitFor(() => document.querySelector('.tb-form textarea')?.value === '草稿任务描述', 'desc draft restored')
  check('重开新建弹窗：标题/描述静默恢复且描述框出现 ×', document.querySelector('.tb-form input').value === '草稿任务标题'
    && document.querySelector('.tb-form textarea').value === '草稿任务描述'
    && document.querySelector('.tb-form .tb-mde-clr') !== null)
  // × 清空描述：内容与 new:ws-1/desc 草稿同步移除，标题草稿不受影响
  click(document.querySelector('.tb-form .tb-mde-clr'))
  await waitFor(() => document.querySelector('.tb-form textarea').value === '' && !draftsRaw().includes('new:ws-1/desc'), 'desc cleared by x')
  check('× 清空按钮：描述清空且草稿移除（标题草稿保留）', document.querySelector('.tb-form textarea').value === ''
    && !draftsRaw().includes('new:ws-1/desc') && draftsRaw().includes('new:ws-1/title'))
  check('清空后 × 按钮隐藏', document.querySelector('.tb-form .tb-mde-clr') === null)
  // 创建成功 → 草稿清除
  click(all('.tb-form button').find((b) => b.textContent === '创建'))
  await waitFor(() => document.querySelector('.tb-form') === null, 'modal closed after draft create')
  await waitFor(() => !draftsRaw().includes('new:ws-1/'), 'task drafts cleared after create')
  check('创建成功后标题/描述草稿清除', !draftsRaw().includes('new:ws-1/'))
  click(all('.tb-head button').find((b) => b.textContent === '＋ 任务'))
  await waitFor(() => document.querySelector('.tb-form'), 'create modal reopen empty')
  check('草稿清除后再开弹窗为空且无 ×', document.querySelector('.tb-form input').value === '' && document.querySelector('.tb-form .tb-mde-clr') === null)
  pressEscapeOn(document.body)
  await waitFor(() => document.querySelector('.tb-form') === null, 'create modal closed (cleanup)')
  // 子任务上下文草稿独立：new:<project> ≠ new:<project>|sub:<parent>
  click(all('.tb-head button').find((b) => b.textContent === '＋ 任务'))
  await waitFor(() => document.querySelector('.tb-form'), 'generic create for isolation')
  type(document.querySelector('.tb-form input'), '普通新建草稿')
  await waitFor(() => draftsRaw().includes('普通新建草稿'), 'generic draft saved')
  pressEscapeOn(document.body)
  await waitFor(() => document.querySelector('.tb-form') === null, 'generic modal closed')
  click(all('.tb-card').find((el) => el.textContent.includes('DSH-1')))
  await waitFor(() => document.querySelector('.tb-detail'), 'drawer for isolation')
  click(all('.tb-act button').find((b) => b.textContent === '＋ 新建子任务'))
  await waitFor(() => document.querySelector('.tb-form'), 'subtask modal for isolation')
  check('子任务草稿独立：普通新建草稿不出现在子任务弹窗', document.querySelector('.tb-form input').value === '' && document.querySelector('.tb-form .tb-mde-clr') === null)
  pressEscapeOn(document.body)
  await waitFor(() => document.querySelector('.tb-form') === null, 'subtask modal closed (isolation cleanup)')
  pressEscape()
  await waitFor(() => document.querySelector('.tb-detail') === null, 'drawer closed (isolation cleanup)')

  // DSH-15：会话结束可见性——运行中/已结束会话都能打开；历史无 cwd 会话走内置回放
  // （自动化轮询带 ended → 触发一次基线刷新）
  await waitFor(() => sessionsState.refreshCalls >= 1, 'ended sessions baseline refresh')
  check('自动化轮询感知 ended 会话并刷新会话基线', sessionsState.refreshCalls >= 1)

  // 运行中会话（DSH-3 · sess-1）
  const card3 = all('.tb-card').find((el) => el.textContent.includes('DSH-3'))
  click(card3)
  await waitFor(() => text('.tb-dh').includes('DSH-3 · 版本'), 'DSH-3 drawer')
  await waitFor(() => all('.tb-dcat .tb-cp').some((el) => el.textContent === '运行中'), 'running chip')
  check('会话行显示「运行中」状态', all('.tb-dcat .tb-cp').some((el) => el.textContent === '运行中'))
  click(all('.tb-dcat button').find((b) => b.textContent === '查看会话'))
  await waitFor(() => openedSessions.includes('sess-1'), 'open sess-1')
  await waitFor(() => document.querySelector('.tb-panel') === null, 'board closed after open')
  check('运行中会话经主界面打开并关闭看板', openedSessions.includes('sess-1') && document.querySelector('.tb-panel') === null)

  // 已结束会话（DSH-6 · sess-gone）：不在清单 → 先刷新基线再打开
  click(document.querySelector('.tb-entry-btn'))
  await waitFor(() => document.querySelector('.tb-panel'), 'panel reopen for sess-gone')
  const card6 = all('.tb-card').find((el) => el.textContent.includes('DSH-6'))
  click(card6)
  await waitFor(() => text('.tb-dh').includes('DSH-6 · 版本'), 'DSH-6 drawer')
  await waitFor(() => all('.tb-dcat .tb-cp').some((el) => el.textContent === '已结束'), 'ended chip')
  check('会话行显示「已结束」状态', all('.tb-dcat .tb-cp').some((el) => el.textContent === '已结束'))
  const openCountBefore = openedSessions.length
  click(all('.tb-dcat button').find((b) => b.textContent === '查看会话'))
  await waitFor(() => openedSessions.length > openCountBefore && openedSessions.includes('sess-gone'), 'open sess-gone')
  await waitFor(() => document.querySelector('.tb-panel') === null, 'board closed after ended open')
  check('已结束会话刷新基线后经主界面打开并关闭看板', openedSessions.includes('sess-gone') && document.querySelector('.tb-panel') === null)

  // 历史无 cwd 会话（DSH-7 · sess-legacy）：主界面打不开 → 内置回放查看器
  click(document.querySelector('.tb-entry-btn'))
  await waitFor(() => document.querySelector('.tb-panel'), 'panel reopen for sess-legacy')
  const card7 = all('.tb-card').find((el) => el.textContent.includes('DSH-7'))
  click(card7)
  await waitFor(() => text('.tb-dh').includes('DSH-7 · 版本'), 'DSH-7 drawer')
  click(all('.tb-dcat button').find((b) => b.textContent === '查看会话'))
  await waitFor(() => document.querySelector('.tb-sv'), 'replay modal')
  await waitFor(() => text('.tb-sv-body').includes('开始认领任务'), 'transcript rendered')
  check('回放查看器渲染持久化事件条目（指令/Worker/工具）', text('.tb-sv-body').includes('自动化 Worker')
    && text('.tb-sv-body').includes('开始认领任务')
    && text('.tb-sv-body').includes('taskboard_claim'))
  check('历史无 cwd 会话未走主界面 open', !openedSessions.includes('sess-legacy'))
  check('回放查看器头部显示会话 id 与已结束状态', text('.tb-sv-h').includes('sess-legacy') && text('.tb-sv-h').includes('已结束'))
  // Esc（目标 = 内部元素，捕获层先命中弹窗）只关查看器，抽屉保留
  pressEscapeOn(document.body)
  await waitFor(() => document.querySelector('.tb-sv') === null, 'replay modal closed by esc')
  check('Esc 只关回放查看器，详情抽屉保留', document.querySelector('.tb-sv') === null && document.querySelector('.tb-detail') !== null)
  pressEscape()
  await waitFor(() => document.querySelector('.tb-detail') === null, 'drawer closed after modal esc')
  check('Esc 再关详情抽屉（一次一层）', document.querySelector('.tb-detail') === null && document.querySelector('.tb-panel') !== null)

  // DSH-14 回归：旧版 host 详情响应（无 parent/subtasks 字段）不再崩溃——
  // 修复前：undefined !== null 误入主任务分支，渲染解引用抛错，React 整树卸载（浮层消失）
  const legacyCard = await waitFor(() => all('.tb-card').find((el) => el.textContent.includes('DSH-D0')), 'legacy card visible')
  click(legacyCard)
  await waitFor(() => document.querySelector('.tb-detail'), 'legacy-shape drawer')
  await waitFor(() => text('.tb-dh').includes('DSH-D0 · 版本'), 'legacy-shape drawer content')
  check('旧形状详情响应：抽屉正常打开不崩溃', document.querySelector('.tb-detail') !== null)
  check('旧形状详情响应：关联区降级显示 无（顶层任务）/ 子任务（0）',
    all('.tb-linkrow').some((row) => row.textContent.includes('↗ 主任务') && row.textContent.includes('无（顶层任务）'))
    && text('.tb-linkrow').includes('↳ 子任务（0）'))
  check('旧形状详情响应：依赖进度缺省按 0 处理，无告警横幅不崩溃', document.querySelector('.tb-depwarn') === null)
  pressEscape()
  await waitFor(() => document.querySelector('.tb-detail') === null, 'legacy-shape drawer closed')
  check('旧形状详情响应：Esc 正常关闭抽屉', document.querySelector('.tb-detail') === null && document.querySelector('.tb-panel') !== null)

  // DSH-20：AIDO 对话面板（ChatPanel）——官方工具标题 / toolend 状态 / 发送 / 关闭重开回放
  click(all('.tb-head button').find((b) => b.textContent === '○ 对话'))
  await waitFor(() => document.querySelector('.tbcc'), 'chat panel open')
  await waitFor(() => text('.tbcc-bubble') === '看看这个项目是做什么的', 'user bubble')
  check('chat：面板定位为规划助手（标题 + 就绪通知只研究不执行）', text('.tbcc-title').includes('规划助手')
    && all('.tbcc-notice').some((el) => el.textContent.includes('只研究不执行')))
  check('chat：人类消息右对齐气泡非空（修复前空事件读法渲染空泡）', text('.tbcc-bubble') === '看看这个项目是做什么的')
  check('chat：助手消息 Markdown 渲染', text('.tbcc-assistant').includes('DSH 插件仓库') && document.querySelector('.tbcc-assistant strong') !== null)
  const toolTitles = all('.tbcc-toolRow .tbcc-toolTitle').map((el) => el.textContent)
  check('chat：工具行展示官方 presenter 标题（bash → 命令）', toolTitles[0] === 'ls -la /tmp/dsh')
  check('chat：无官方视图的工具回落工具名（不再显示字面量 tool）', toolTitles[1] === 'mystery_tool')
  check('chat：toolend 配对回填 完成✓ / 出错✕ 状态徽标', all('.tbcc-toolMark')[0].textContent === '✓'
    && all('.tbcc-toolMark')[1].textContent === '✕' && all('.tbcc-toolRow')[1].className.includes('err'))
  check('chat：统计 caption 计数', text('.tbcc-stats').includes('1 问'))
  // 发送：Enter 提交 → chat.send 进 mock feed → 下一轮 poll 拉回气泡
  type(document.querySelector('.tbcc-input'), '再讲讲 taskboard')
  click(document.querySelector('.tbcc-card .tbcc-primary'))
  await waitFor(() => rpc('chat.send').length === 1, 'chat.send rpc')
  await waitFor(() => all('.tbcc-bubble').some((el) => el.textContent === '再讲讲 taskboard'), 'sent bubble echoed')
  check('chat：发送后消息经 feed 回显为气泡', all('.tbcc-bubble').some((el) => el.textContent === '再讲讲 taskboard'))
  // 关闭 → 重开：面板从 since=0 全量回放 host feed，历史不丢（DSH-20 问题 2 的进程内回归口）
  click(all('.tb-head button').find((b) => b.textContent === '● 对话：开'))
  await waitFor(() => document.querySelector('.tbcc') === null, 'chat panel closed')
  check('chat：面板可收起', document.querySelector('.tbcc') === null)
  click(all('.tb-head button').find((b) => b.textContent === '○ 对话'))
  await waitFor(() => text('.tbcc-bubble').includes('看看这个项目是做什么的'), 'history replayed after reopen')
  check('chat：重开面板历史完整回放（气泡/工具官方标题仍在）', all('.tbcc-toolRow .tbcc-toolTitle').some((el) => el.textContent === 'ls -la /tmp/dsh')
    && all('.tbcc-bubble').some((el) => el.textContent === '再讲讲 taskboard'))
  // 「变成任务」：最后一条助手回复预填新建任务弹窗
  click(document.querySelector('.tbcc-composeBtn'))
  await waitFor(() => document.querySelector('.tb-form'), 'create modal from chat')
  check('chat：变成任务把助手回复预填进新建弹窗', document.querySelector('.tb-form input').value.includes('DSH 插件仓库'))
  pressEscapeOn(document.body)
  await waitFor(() => document.querySelector('.tb-form') === null, 'create modal closed after compose')
  click(all('.tb-head button').find((b) => b.textContent === '● 对话：开'))
  await waitFor(() => document.querySelector('.tbcc') === null, 'chat panel closed at end')

  // toast（会话打开）
  // 摘要
  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length > 0) process.exit(1)
  process.exit(0)
})().catch((e) => {
  console.error('TEST ERROR:', e)
  process.exit(1)
})
