/*
 * AIDO taskboard client —— 内存浏览器（jsdom）冒烟测试。
 * 用法：node test/memtest.client.cjs
 * 加载真实构建产物 .dsh-plugin/client.js，mock /taskboard-rpc，
 * 断言：入口按钮 / 看板渲染 / 列折叠 / Markdown / 详情抽屉 / CAS RPC / 新建弹窗 / Esc 分层。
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
  })
}
const tasks = [
  {
    id: 'task-1', identifier: 'DSH-1', projectId: 'ws-1', title: '修复登录 bug',
    description: '**加粗** 与 `code`', status: 'backlog', priority: 'high', labels: [], version: 1,
    claimedBy: null, reviewResult: '', createdAt: '2026-08-28T08:00:00.000Z', updatedAt: '2026-08-28T08:00:00.000Z',
    categoryId: 'cat-a', presetId: null, sessionId: null, parentTaskId: null,
  },
  {
    id: 'task-2', identifier: 'DSH-2', projectId: 'ws-1', title: '实现导出功能', description: '',
    status: 'todo', priority: 'medium', labels: [], version: 1, claimedBy: null, reviewResult: '',
    createdAt: '2026-08-28T07:00:00.000Z', updatedAt: '2026-08-28T07:00:00.000Z',
    categoryId: null, presetId: 'code', sessionId: null, parentTaskId: 'task-1',
  },
  {
    id: 'task-3', identifier: 'DSH-3', projectId: 'ws-1', title: '性能优化', description: '',
    status: 'in_progress', priority: 'urgent', labels: [], version: 2, claimedBy: 'taskboard-auto-abc',
    reviewResult: '', createdAt: '2026-08-28T06:00:00.000Z', updatedAt: '2026-08-28T06:30:00.000Z',
    categoryId: null, presetId: null, sessionId: 'sess-1', parentTaskId: 'task-1',
  },
  {
    id: 'task-6', identifier: 'DSH-6', projectId: 'ws-1', title: '已结束的会话任务', description: '',
    status: 'in_review', priority: 'medium', labels: [], version: 5, claimedBy: null,
    reviewResult: '已完成', createdAt: '2026-08-28T05:00:00.000Z', updatedAt: '2026-08-28T05:30:00.000Z',
    categoryId: null, presetId: null, sessionId: 'sess-gone', parentTaskId: null,
  },
  {
    id: 'task-7', identifier: 'DSH-7', projectId: 'ws-1', title: '历史无 cwd 会话任务', description: '',
    status: 'backlog', priority: 'low', labels: [], version: 1, claimedBy: null,
    reviewResult: '', createdAt: '2026-08-28T04:00:00.000Z', updatedAt: '2026-08-28T04:00:00.000Z',
    categoryId: null, presetId: null, sessionId: 'sess-legacy', parentTaskId: null,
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
  check('卡片角标：主任务显示 ↳ 子任务×2', all('.tb-card').some((el) => el.textContent.includes('DSH-1 · v1') && el.textContent.includes('↳ 子任务×2')))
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

  // DSH-14：抽屉关联任务区（DSH-1 是主任务：无主任务 + 2 个子任务）+ 双向链接导航
  check('抽屉头部：主任务选择器行', all('.tb-dcat').some((el) => el.textContent.includes('主任务')))
  check('关联任务区：主任务显示「无（顶层任务）」', all('.tb-linkrow').some((row) => row.textContent.includes('↗ 主任务') && row.textContent.includes('无（顶层任务）')))
  check('关联任务区：子任务列表计数 ×2', text('.tb-linkrow').includes('↳ 子任务（2）'))
  check('关联任务区：列出 DSH-2 与 DSH-3', all('.tb-link').some((b) => b.textContent.includes('DSH-2 · 实现导出功能'))
    && all('.tb-link').some((b) => b.textContent.includes('DSH-3 · 性能优化')))
  click(all('.tb-link').find((b) => b.textContent.includes('DSH-2')))
  await waitFor(() => text('.tb-dh').includes('DSH-2 · 版本'), 'drawer switched to DSH-2')
  check('双向链接：点子任务跳转到子任务抽屉', text('.tb-dh').includes('DSH-2 · 版本'))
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
  pressEscape()
  await waitFor(() => document.querySelector('.tb-detail') === null, 'legacy-shape drawer closed')
  check('旧形状详情响应：Esc 正常关闭抽屉', document.querySelector('.tb-detail') === null && document.querySelector('.tb-panel') !== null)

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
