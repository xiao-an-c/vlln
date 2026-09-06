/*
 * AI工作面板 taskboard client —— 内存浏览器（jsdom）冒烟测试。
 * 用法：node test/memtest.client.cjs
 * 加载真实构建产物 .dsh-plugin/client.js，mock /taskboard-rpc，
 * 断言：入口按钮 / 看板渲染 / 列折叠 / Markdown / 详情抽屉 / CAS RPC / 新建弹窗 / Esc 分层 /
 *       草稿记录（DSH-19：评论按任务、新建按项目/子任务上下文，关闭不丢、成功即清）/
 *       AI工作面板 对话面板（DSH-20：官方工具标题、toolend 状态、发送回显、关闭重开历史回放）/
 *       左右布局（DSH-25 返工：左栏=分类/助手二选一面板切换 + 拖拽调宽记忆、右栏=详情流内列；
 *       DSH-22 的 z 轴层叠特例已删）/
 *       一键批准容量提示（DSH-40：级联批准待认领数超并发上限时 toast 追加提醒；容量足够或
 *       automation 缺字段时静默跳过、批准照常）/
 *       批量操作按钮（DSH-42：cancel/reopen/accept 有可随迁后代时升级「一键<动词>（含 N 个子任务）」
 *       文案并携带 cascade:true、toast 含中文动作名与跳过明细；无可迁移后代保持原文案原调用）/
 *       项目设置入口（DSH-44：「分类 | 助手」行右侧齿轮 + 清单驱动设置面板，首项自动派工并发
 *       与头部选择器同源同步；Esc 只关面板、点外关闭、缺字段降级「—」）/
 *       验收权可见化（DSH-50：详情徽标「验收：人类 / 规划助手 / 规划助手（继承自 DSH-XX）」三组合、
 *       放权/收回按钮调 taskboard.task.acceptance 携 CAS version、成功 toast「已放权/已收回」且详情
 *       刷新含新版本、TASK_STALE_VERSION 顶栏就地报错、in_review+放权的待助手验收提示行与人类验收
 *       按钮并存、卡片「🤝 助手验收」轻角标与 in_review 角标按验收人分流（放权卡片「待规划助手验收」、
 *       未放权保持「等待人工验收」，DSH-46 聚合核对修正）、旧 host 缺放权字段按 human 防御降级不崩溃）/
 *       整链行为证据（DSH-43：并发 1 下一键批准含 2 个并行子任务——批准照常携带 cascade:true、
 *       toast 含「当前并发上限 1」容量告警与「并行 1」调高指引；host 侧批准与调度链路见
 *       memtest.host.cjs 的 DSH-43 段）。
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
  {
    // DSH-29：显式前置依赖（dependsOn [task-2 未完成, task-8 已取消] → 进度 1/2，未解除 1）
    id: 'task-9', identifier: 'DSH-9', projectId: 'ws-1', title: '带前置依赖的任务', description: '',
    status: 'backlog', priority: 'high', labels: [], version: 1, claimedBy: null,
    reviewResult: '', createdAt: '2026-08-28T03:30:00.000Z', updatedAt: '2026-08-28T03:30:00.000Z',
    categoryId: null, presetId: null, sessionId: null, parentTaskId: null,
    subtaskTotal: 0, subtaskDone: 0, subtaskOpen: 0,
    dependsOn: ['task-2', 'task-8'], dependsOnOpen: 1,
  },
  // DSH-30：一键批准 fixture——主任务 DSH-C0（backlog）带 2 个 backlog 子任务（DSH-C1/C2）
  // + 1 个 todo 子任务（DSH-C3，级联时由 host 跳过并列 skipped）。编号刻意避开既有断言的
  // 子串检索（DSH-1~9 / DSH-D0 / MINE-1），不干扰 .tb-card find/includes 类既有断言。
  {
    id: 'task-c0', identifier: 'DSH-C0', projectId: 'ws-1', title: '带草稿子任务的主任务', description: '',
    status: 'backlog', priority: 'high', labels: [], version: 1, claimedBy: null, reviewResult: '',
    createdAt: '2026-08-28T02:00:00.000Z', updatedAt: '2026-08-28T02:00:00.000Z',
    categoryId: null, presetId: null, sessionId: null, parentTaskId: null,
    subtaskTotal: 3, subtaskDone: 0, subtaskOpen: 3,
  },
  {
    id: 'task-c1', identifier: 'DSH-C1', projectId: 'ws-1', title: '草稿子任务一', description: '',
    status: 'backlog', priority: 'medium', labels: [], version: 1, claimedBy: null, reviewResult: '',
    createdAt: '2026-08-28T02:01:00.000Z', updatedAt: '2026-08-28T02:01:00.000Z',
    categoryId: null, presetId: null, sessionId: null, parentTaskId: 'task-c0',
    subtaskTotal: 0, subtaskDone: 0, subtaskOpen: 0,
  },
  {
    id: 'task-c2', identifier: 'DSH-C2', projectId: 'ws-1', title: '草稿子任务二', description: '',
    status: 'backlog', priority: 'medium', labels: [], version: 1, claimedBy: null, reviewResult: '',
    createdAt: '2026-08-28T02:02:00.000Z', updatedAt: '2026-08-28T02:02:00.000Z',
    categoryId: null, presetId: null, sessionId: null, parentTaskId: 'task-c0',
    subtaskTotal: 0, subtaskDone: 0, subtaskOpen: 0,
  },
  {
    id: 'task-c3', identifier: 'DSH-C3', projectId: 'ws-1', title: '已批准的子任务', description: '',
    status: 'todo', priority: 'medium', labels: [], version: 2, claimedBy: null, reviewResult: '',
    createdAt: '2026-08-28T02:03:00.000Z', updatedAt: '2026-08-28T02:03:00.000Z',
    categoryId: null, presetId: null, sessionId: null, parentTaskId: 'task-c0',
    subtaskTotal: 0, subtaskDone: 0, subtaskOpen: 0,
  },
  // DSH-42：批量取消/重开/验收 fixture——DSH-R0（canceled）带 2 个 canceled 子任务（DSH-R1/R2，
  // ∈ reopen.from）+ 1 个 todo 子任务（DSH-R3，不在 reopen.from 内）；DSH-A0（in_review）带 1 个
  // in_review 子任务（DSH-A1，∈ accept.from）+ 1 个 todo 子任务（DSH-A2，不在 accept.from 内）。
  // 编号避开既有断言的子串检索（DSH-1~9 / DSH-C* / DSH-D* / MINE-1）；R 族不进 done 列，
  // 不改变完成列折叠计数（已折叠 8 个任务）等既有断言。
  {
    id: 'task-r0', identifier: 'DSH-R0', projectId: 'ws-1', title: '已取消的主任务', description: '',
    status: 'canceled', priority: 'medium', labels: [], version: 4, claimedBy: null, reviewResult: '',
    createdAt: '2026-08-28T01:40:00.000Z', updatedAt: '2026-08-28T01:50:00.000Z',
    categoryId: null, presetId: null, sessionId: null, parentTaskId: null,
    subtaskTotal: 3, subtaskDone: 2, subtaskOpen: 1,
  },
  {
    id: 'task-r1', identifier: 'DSH-R1', projectId: 'ws-1', title: '已取消的子任务一', description: '',
    status: 'canceled', priority: 'low', labels: [], version: 3, claimedBy: null, reviewResult: '',
    createdAt: '2026-08-28T01:41:00.000Z', updatedAt: '2026-08-28T01:45:00.000Z',
    categoryId: null, presetId: null, sessionId: null, parentTaskId: 'task-r0',
    subtaskTotal: 0, subtaskDone: 0, subtaskOpen: 0,
  },
  {
    id: 'task-r2', identifier: 'DSH-R2', projectId: 'ws-1', title: '已取消的子任务二', description: '',
    status: 'canceled', priority: 'low', labels: [], version: 3, claimedBy: null, reviewResult: '',
    createdAt: '2026-08-28T01:42:00.000Z', updatedAt: '2026-08-28T01:46:00.000Z',
    categoryId: null, presetId: null, sessionId: null, parentTaskId: 'task-r0',
    subtaskTotal: 0, subtaskDone: 0, subtaskOpen: 0,
  },
  {
    id: 'task-r3', identifier: 'DSH-R3', projectId: 'ws-1', title: '待认领的子任务', description: '',
    status: 'todo', priority: 'low', labels: [], version: 1, claimedBy: null, reviewResult: '',
    createdAt: '2026-08-28T01:43:00.000Z', updatedAt: '2026-08-28T01:43:00.000Z',
    categoryId: null, presetId: null, sessionId: null, parentTaskId: 'task-r0',
    subtaskTotal: 0, subtaskDone: 0, subtaskOpen: 0,
  },
  {
    id: 'task-a0', identifier: 'DSH-A0', projectId: 'ws-1', title: '待验收的主任务', description: '',
    status: 'in_review', priority: 'high', labels: [], version: 6, claimedBy: null, reviewResult: '',
    createdAt: '2026-08-28T01:30:00.000Z', updatedAt: '2026-08-28T01:35:00.000Z',
    categoryId: null, presetId: null, sessionId: null, parentTaskId: null,
    subtaskTotal: 2, subtaskDone: 0, subtaskOpen: 2,
  },
  {
    id: 'task-a1', identifier: 'DSH-A1', projectId: 'ws-1', title: '待验收的子任务', description: '',
    status: 'in_review', priority: 'medium', labels: [], version: 5, claimedBy: null, reviewResult: '',
    createdAt: '2026-08-28T01:31:00.000Z', updatedAt: '2026-08-28T01:33:00.000Z',
    categoryId: null, presetId: null, sessionId: null, parentTaskId: 'task-a0',
    subtaskTotal: 0, subtaskDone: 0, subtaskOpen: 0,
  },
  {
    id: 'task-a2', identifier: 'DSH-A2', projectId: 'ws-1', title: '待认领的验收外子任务', description: '',
    status: 'todo', priority: 'medium', labels: [], version: 2, claimedBy: null, reviewResult: '',
    createdAt: '2026-08-28T01:32:00.000Z', updatedAt: '2026-08-28T01:32:00.000Z',
    categoryId: null, presetId: null, sessionId: null, parentTaskId: 'task-a0',
    subtaskTotal: 0, subtaskDone: 0, subtaskOpen: 0,
  },
  // DSH-50：验收权 fixture——DSH-P0（根，显式放权 planner，无继承来源）/ DSH-P1（子，继承放权，
  // inheritedFrom 指向主任务 DSH-P0）/ DSH-P2（根，无放权字段 = 默认人类验收，放权/收回全链路用）
  // / DSH-P3（根，in_review + 显式放权，待助手验收提示行用）。编号避开既有断言的子串检索
  // （DSH-1~9 / DSH-C* / DSH-R* / DSH-A* / DSH-D* / MINE-1）；不进 done 列，不改变完成列折叠计数。
  {
    id: 'task-p0', identifier: 'DSH-P0', projectId: 'ws-1', title: '已放权的主任务', description: '',
    status: 'backlog', priority: 'medium', labels: [], version: 1, claimedBy: null, reviewResult: '',
    createdAt: '2026-08-28T01:20:00.000Z', updatedAt: '2026-08-28T01:20:00.000Z',
    categoryId: null, presetId: null, sessionId: null, parentTaskId: null,
    subtaskTotal: 1, subtaskDone: 0, subtaskOpen: 1,
    effectiveAcceptanceBy: 'planner', inheritedFrom: null,
  },
  {
    id: 'task-p1', identifier: 'DSH-P1', projectId: 'ws-1', title: '继承放权的子任务', description: '',
    status: 'backlog', priority: 'medium', labels: [], version: 1, claimedBy: null, reviewResult: '',
    createdAt: '2026-08-28T01:21:00.000Z', updatedAt: '2026-08-28T01:21:00.000Z',
    categoryId: null, presetId: null, sessionId: null, parentTaskId: 'task-p0',
    subtaskTotal: 0, subtaskDone: 0, subtaskOpen: 0,
    effectiveAcceptanceBy: 'planner', inheritedFrom: { id: 'task-p0', identifier: 'DSH-P0' },
  },
  {
    id: 'task-p2', identifier: 'DSH-P2', projectId: 'ws-1', title: '未放权的普通任务', description: '',
    status: 'todo', priority: 'medium', labels: [], version: 1, claimedBy: null, reviewResult: '',
    createdAt: '2026-08-28T01:22:00.000Z', updatedAt: '2026-08-28T01:22:00.000Z',
    categoryId: null, presetId: null, sessionId: null, parentTaskId: null,
    subtaskTotal: 0, subtaskDone: 0, subtaskOpen: 0,
  },
  {
    id: 'task-p3', identifier: 'DSH-P3', projectId: 'ws-1', title: '放权待验收的任务', description: '',
    status: 'in_review', priority: 'high', labels: [], version: 7, claimedBy: null, reviewResult: '已完成',
    createdAt: '2026-08-28T01:23:00.000Z', updatedAt: '2026-08-28T01:24:00.000Z',
    categoryId: null, presetId: null, sessionId: null, parentTaskId: null,
    subtaskTotal: 0, subtaskDone: 0, subtaskOpen: 0,
    effectiveAcceptanceBy: 'planner', inheritedFrom: null,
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
// DSH-20：AI工作面板 对话面板的 host feed double（含官方工具标题 / toolend 配对 / 回落工具名）
const chatState = {
  pollCalls: 0,
  newCalls: 0,
  busy: false,
  sessions: [
    { id: 'sess-1', title: '会话 1', createdAt: '', lastActiveAt: '2026-08-31T00:02:00.000Z', live: true },
    { id: 'sess-0', title: '历史会话', createdAt: '', lastActiveAt: '2026-08-31T00:01:00.000Z', live: false },
  ],
  feed: [
    { seq: 1, kind: 'notice', text: 'AI工作面板 规划助手已就绪 · 只研究不执行 · 看板数据已实时注入 · 工作目录 /tmp/dsh' },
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
// DSH-28：自动化配置（有状态 mock——set 真实改写状态，读回校验选择器回显与禁用联动）
// DSH-40：omitMaxConcurrent=true 模拟旧 host 响应缺 maxConcurrent 字段（配置不可用 → 容量提示静默跳过）
const automationState = { enabled: true, maxConcurrent: 2, omitMaxConcurrent: false }
/** automation 响应视图：并入 active/ended 等额外字段；omitMaxConcurrent 时剥掉 maxConcurrent 字段 */
function automationView(extra) {
  const view = { ...automationState, ...extra }
  if (automationState.omitMaxConcurrent) delete view.maxConcurrent
  delete view.omitMaxConcurrent
  return view
}
// DSH-45：规划助手模型配置（有状态 mock——setmodel 真实改写状态，读回校验选择器回显）
// mode：ok=正常目录 / failures=单 provider 失败（groups 空 + failures 非空）/ nollm=llm 缺失（全空）
const chatModelState = {
  mode: 'ok',
  effective: null,
  custom: false,
  hostSelection: { provider: 'host-p', model: 'host-m' },
  groups: [
    { id: 'prov-a', name: 'Provider A', models: [
      { id: 'model-efforts', name: 'Efforts 模型', reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'max', name: 'Max' }], defaultEffort: 'max' } },
      { id: 'model-plain', name: 'Plain 模型' },
    ] },
    { id: 'prov-b', name: 'Provider B', models: [{ id: 'model-b', name: 'B 模型' }] },
  ],
}
/** chat.models 响应视图：按 mode 投影目录三形态，effective/custom 恒回 */
function chatModelsView() {
  if (chatModelState.mode === 'nollm') return { groups: [], failures: [], effective: chatModelState.effective, custom: chatModelState.custom }
  if (chatModelState.mode === 'failures') {
    return { groups: [], failures: [{ id: 'prov-x', name: 'Provider X', message: 'catalog boom' }], effective: chatModelState.effective, custom: chatModelState.custom }
  }
  return { groups: chatModelState.groups, failures: [], effective: chatModelState.effective, custom: chatModelState.custom }
}
function rpcHandle(body) {
  rpcCalls.push({ method: body.method, args: body.args })
  switch (body.method) {
    case 'taskboard.snapshot': return { ok: true, data: snapshotData }
    case 'taskboard.presets': return { ok: true, data: { presets: [
      { id: 'standard', name: '标准', description: '' }, { id: 'code', name: 'Code PTC', description: '' },
    ], defaultId: 'standard' } }
    case 'taskboard.automation': return { ok: true, data: automationView({ active: 1, ended: ['sess-gone'] }) }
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
      // DSH-29：dependsOn 前置清单视图（未完成排前，与 host taskDetail 同序）
      const rank = (x) => (x.status === 'done' || x.status === 'canceled' ? 1 : 0)
      const dependsOn = (Array.isArray(t.dependsOn) ? t.dependsOn : [])
        .map((id) => tasks.find((x) => x.id === id))
        .filter((x) => x !== undefined)
        .sort((a, b) => rank(a) - rank(b))
      return { ok: true, data: { task: t, parent: parent !== null ? taskView(parent) : null, subtasks: subtasks.map(taskView), dependsOn: dependsOn.map(taskView), comments: [
        { author: 'human:web-client', body: '请尽快处理', system: false, at: '2026-08-28T09:00:00.000Z' },
      ], sessionRunning: t.sessionId === 'sess-1' } }
    }
    case 'taskboard.task.transition': {
      // DSH-30：级联批准响应——cascade=随迁后代明细、skipped=非草稿跳过明细；
      // 无 cascade 参数时保持旧形状（与现状调用完全一致）
      if (body.args.cascade === true) {
        return { ok: true, data: { task: tasks[0], cascade: [
          { id: 'task-c1', identifier: 'DSH-C1', title: '草稿子任务一', from: 'backlog', to: 'todo' },
          { id: 'task-c2', identifier: 'DSH-C2', title: '草稿子任务二', from: 'backlog', to: 'todo' },
        ], skipped: [
          { id: 'task-c3', identifier: 'DSH-C3', title: '已批准的子任务', status: 'todo' },
        ] } }
      }
      return { ok: true, data: { task: tasks[0] } }
    }
    case 'taskboard.task.comment': return { ok: true, data: { task: tasks[0] } }
    case 'taskboard.task.update': return { ok: true, data: { task: tasks[0] } }
    // DSH-50：验收权放权/收回（有状态 mock——CAS version 校验 + 真实落到 fixture），
    // 供「成功后详情刷新（含 version）/ 徽标与按钮切换 / stale 报错」断言
    case 'taskboard.task.acceptance': {
      const t = tasks.find((x) => x.id === body.args.taskId)
      if (t === undefined) return { ok: false, code: 'TASK_NOT_FOUND', message: 'task not found' }
      if (t.version !== body.args.version) {
        return { ok: false, code: 'TASK_STALE_VERSION', message: `${t.identifier} 已被其他人修改（版本过期），请刷新后重试` }
      }
      t.effectiveAcceptanceBy = body.args.acceptanceBy === 'planner' ? 'planner' : 'human'
      t.inheritedFrom = null
      t.version += 1
      return { ok: true, data: { task: t } }
    }
    case 'taskboard.task.create': return { ok: true, data: { task: tasks[0], categories: [] } }
    case 'taskboard.category.create': return { ok: true, data: { categories: [], created: { id: 'c', name: 'n' } } }
    case 'taskboard.category.rename': return { ok: true, data: { categories: [] } }
    case 'taskboard.category.delete': return { ok: true, data: { categories: [], unassigned: 0 } }
    case 'taskboard.automation.set': {
      automationState.enabled = body.args.enabled === true
      // DSH-28：maxConcurrent 缺省沿用现值（开关切换不带并发，配置不丢）
      if (body.args.maxConcurrent !== undefined) automationState.maxConcurrent = body.args.maxConcurrent
      return { ok: true, data: automationView({ active: 0, ended: [] }) }
    }
    case 'taskboard.project.preset': return { ok: true, data: { projectId: body.args.projectId, presetId: body.args.presetId } }
    // DSH-20：AI工作面板 对话面板（ChatPanel）——会话列表（按项目多会话）
    case 'chat.status': {
      return { ok: true, data: {
        ready: chatState.sessions.some((s) => s.live),
        busy: chatState.busy,
        sessionId: chatState.sessions.slice().sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt))[0]?.id ?? null,
        sessions: chatState.sessions,
      } }
    }
    case 'chat.new': {
      chatState.newCount = (chatState.newCount ?? 0) + 1
      const id = `sess-${1 + chatState.newCount}` // 新会话从 sess-2 起编（sess-0 历史 / sess-1 当前）
      for (const s of chatState.sessions) s.live = false
      chatState.sessions.push({ id, title: `会话 ${chatState.sessions.length}`, createdAt: '', lastActiveAt: new Date().toISOString(), live: true })
      chatState.newCalls++
      return { ok: true, data: { ok: true, sessionId: id } }
    }
    case 'chat.poll': {
      chatState.pollCalls++
      const since = typeof body.args.since === 'number' ? body.args.since : 0
      // 只有「会话 1」有历史 feed；其他会话（新开的/空的）返回空
      if (body.args.sessionId !== undefined && body.args.sessionId !== 'sess-1') {
        return { ok: true, data: { items: [], busy: false } }
      }
      return { ok: true, data: { items: chatState.feed.filter((i) => i.seq > since), busy: chatState.busy } }
    }
    case 'chat.send': {
      chatState.feed.push({ seq: chatState.feed.length + 1, kind: 'user', text: body.args.text })
      return { ok: true, data: { ok: true, sessionId: body.args.sessionId ?? 'sess-1' } }
    }
    case 'chat.cancel': return { ok: true, data: { ok: true } }
    // DSH-45：模型目录 + 项目级模型选择（setmodel 真实改写状态——含 effort 保留/清除语义）
    case 'chat.models': return { ok: true, data: chatModelsView() }
    case 'chat.setmodel': {
      const a = body.args
      if (a.provider === undefined && a.model === undefined) {
        // 清除自定义：恢复「跟随主机」（模拟 Host 当前选择）
        chatModelState.custom = false
        chatModelState.effective = { ...chatModelState.hostSelection }
      } else {
        // 保存：整体替换（不带 effort = 无档位，旧 effort 不保留——官方清除语义）
        chatModelState.custom = true
        chatModelState.effective = { provider: a.provider, model: a.model }
        if (a.reasoningEffort !== undefined) chatModelState.effective.reasoningEffort = a.reasoningEffort
      }
      return { ok: true, data: { effective: { ...chatModelState.effective }, custom: chatModelState.custom } }
    }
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
const containerEls = new Map()
for (const [id, slot] of registered) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = reactDomClient.createRoot(container)
  root.render(slot.component())
  containers.set(id, root)
  containerEls.set(id, container)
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
/** DSH-25 返工：左栏「分类 | 助手」面板切换 tab（按文案定位） */
const leftTab = (label) => [...document.querySelectorAll('.tb-left-tab')].find((b) => b.textContent === label)
const results = []
function check(name, cond) {
  results.push({ name, ok: Boolean(cond) })
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`)
}
function rpc(name) {
  return rpcCalls.filter((c) => c.method === name)
}
/** DSH-24：卸载全部插件组件再重挂（jsdom localStorage 保留）——等价于刷新浏览器后页面重载 */
async function remountAll() {
  for (const [, root] of containers) root.unmount()
  await sleep(50)
  for (const [id, slot] of registered) {
    const root = reactDomClient.createRoot(containerEls.get(id))
    root.render(slot.component())
    containers.set(id, root)
  }
  await sleep(50)
}

// ---------- 6. assertions ----------
;(async () => {
  // 入口按钮
  const entry = await waitFor(() => document.querySelector('.tb-entry-btn'), 'entry button')
  check('入口按钮渲染且文案 AI工作面板', entry !== null && entry.textContent.includes('AI工作面板'))

  // 打开看板
  click(entry)
  await waitFor(() => document.querySelector('.tb-panel'), 'panel')
  check('看板浮层打开（.tb-panel portal 到 body）', document.body.querySelector(':scope > .tb-backdrop') !== null)
  await waitFor(() => all('.tb-col').length === 7, '7 columns')
  check('七个状态列齐全', all('.tb-ch-tog, .tb-ch span').some((el) => el.textContent === '待批准'))
  check('头部标题 AI工作面板 / AI 任务清单', text('.tb-title') === 'AI工作面板' && text('.tb-sub').includes('AI 任务清单'))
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
  check('人工权威操作区 + 批准按钮（DSH-23 固定头内，不在滚动区）', all('.tb-act button').some((b) => b.textContent === '批准 → 待认领')
    && document.querySelector('.tb-dh .tb-act') !== null && document.querySelector('.tb-db .tb-dops') === null)
  // DSH-23：固定头 6 行布局——行1 编号+时间两端对齐
  check('DSH-23 头部行1：编号·版本与创建/更新时间同一行（key 左、时间右）', (() => {
    const row = document.querySelector('.tb-dh .tb-dtop')
    if (row === null) return false
    const kids = [...row.children]
    return kids.length === 2 && kids[0].classList.contains('tb-key') && kids[0].textContent.includes('DSH-1 · 版本')
      && kids[1].classList.contains('tb-ml') && kids[1].textContent.includes('创建') && kids[1].textContent.includes('更新')
  })())
  // DSH-23 二次返工：字段区 2×2 网格——行 A 分类+主任务（第一列 分类、第二列 主任务）
  check('DSH-23 头部行A：分类与主任务同一行两列', (() => {
    const row = all('.tb-dh .tb-drow').find((el) => el.children.length === 2)
    return row !== undefined && row.children[0].textContent.includes('分类') && row.children[1].textContent.includes('主任务')
  })())
  // DSH-23 二次返工：行 B 模式+会话——DSH-1 无会话时模式独占行
  check('DSH-23 头部行B：无会话时模式独占一行（DSH-1）', (() => {
    const row = all('.tb-dh .tb-drow').find((el) => el.children.length === 1)
    return row !== undefined && row.children[0].textContent.includes('模式') && !row.textContent.includes('会话')
  })())
  // DSH-23：行6 固定操作条——.tb-dh 内、.tb-db 之前的兄弟结构，滚动区外常驻
  check('DSH-23 操作条：位于 .tb-dh 内且 .tb-db 之前（滚动区外兄弟节点）', (() => {
    const detail = document.querySelector('.tb-detail')
    const dh = detail?.querySelector('.tb-dh')
    const db = detail?.querySelector('.tb-db')
    const ops = detail?.querySelector('.tb-dops')
    return dh != null && db != null && ops != null && dh.contains(ops) && dh.nextElementSibling === db && !db.contains(ops)
  })())
  check('DSH-23 操作条：人工权威操作 + 编辑/删除按钮齐全且分组带 title 提示', (() => {
    const labels = all('.tb-dops button').map((b) => b.textContent)
    const groups = all('.tb-dops .tb-act')
    return labels.includes('批准 → 待认领') && labels.some((t) => t.includes('编辑信息')) && labels.some((t) => t.includes('删除任务'))
      && groups.length === 2 && (groups[0].getAttribute('title') || '').includes('人工权威操作')
      && (groups[1].getAttribute('title') || '').includes('任务管理')
  })())
  check('DSH-23：滚动区不再重复人工权威操作/任务管理节标题', !text('.tb-db .tb-sec').includes('人工权威操作') && !text('.tb-db .tb-sec').includes('任务管理'))
  // DSH-23 返工：评论框为 .tb-db 的兄弟节点——详情列 flex 列底常驻，不随内容滚动
  check('DSH-23 返工：评论框固定详情列底部（.tb-db 兄弟节点，滚动区外）', (() => {
    const detail = document.querySelector('.tb-detail')
    const db = detail?.querySelector('.tb-db')
    const cmt = detail?.querySelector('.tb-cmtwrap')
    return db != null && cmt != null && !db.contains(cmt) && db.nextElementSibling === cmt
  })())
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
  // DSH-23 二次返工：行 B 模式+会话同行（有会话时，DSH-3）
  check('DSH-23 头部行B：模式与会话控件同行（有会话时）', (() => {
    const row = all('.tb-dh .tb-drow').find((el) => el.textContent.includes('查看会话'))
    return row !== undefined && row.children.length === 2
      && row.children[0].textContent.includes('模式') && row.children[1].textContent.includes('会话')
  })())
  // DSH-23 返工4：会话格只留「查看会话」按钮 + 运行状态 chip，不再展示会话 id（sess-* 不出现）
  check('DSH-23 返工4：会话格无会话 id 文本（仅 查看会话 + 状态 chip）', (() => {
    const cell = document.querySelector('.tb-detail .tb-dsess')
    return cell !== null && cell.querySelector('.tb-sub') === null
      && !cell.textContent.includes('sess-')
      && [...cell.querySelectorAll('button')].some((b) => b.textContent === '查看会话')
      && cell.querySelector('.tb-cp') !== null
  })())
  // DSH-23 二次返工：2×2 网格同列位——第一列 分类/模式、第二列 主任务/会话；
  // 列对齐由固定两列 grid 保证（.tb-dsess 兜底会话独占行 B 时归位第二列）
  check('DSH-23 返工2：2×2 网格同列位（第一列 分类/模式、第二列 主任务/会话）', (() => {
    const rows = all('.tb-dh .tb-drow').filter((el) => el.children.length === 2)
    return rows.length === 2
      && rows[0].children[0].textContent.includes('分类') && rows[1].children[0].textContent.includes('模式')
      && rows[0].children[1].textContent.includes('主任务') && rows[1].children[1].textContent.includes('会话')
      && document.querySelector('.tb-detail .tb-dsess') !== null
  })())
  // DSH-23 三次返工根因修复：字段行必须是 grid——此前 flex-wrap+50% 基准在真实浏览器里
  // 按「基准尺寸」贪心换行（50%+50%+列间距 > 行宽 → 每项各占一行再 grow 拉满），
  // jsdom 不算布局抓不到，这里用 getComputedStyle 的级联解析直接锁死 display:grid
  check('DSH-23 返工3：字段行 computed display=grid（确定性两列并排）', (() => {
    const row = document.querySelector('.tb-dh .tb-drow')
    const ops = document.querySelector('.tb-detail .tb-dops')
    return row !== null && getComputedStyle(row).display === 'grid'
      && ops !== null && getComputedStyle(ops).display === 'flex'
  })())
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
  check('DSH-29 旧形状详情响应：前置依赖区降级为空清单（0）且不崩溃', all('.tb-linkrow').some((row) => row.textContent.includes('↤ 前置依赖（0）'))
    && document.querySelector('.tb-depwarn') === null)
  pressEscape()
  await waitFor(() => document.querySelector('.tb-detail') === null, 'legacy-shape drawer closed')
  check('旧形状详情响应：Esc 正常关闭抽屉', document.querySelector('.tb-detail') === null && document.querySelector('.tb-panel') !== null)

  // DSH-20：AI工作面板 对话面板（ChatPanel）——官方工具标题 / toolend 状态 / 发送 / 关闭重开回放
  click(leftTab('助手'))
  await waitFor(() => document.querySelector('.tbcc'), 'chat panel open')
  await waitFor(() => text('.tbcc-bubble') === '看看这个项目是做什么的', 'user bubble')
  check('chat：面板定位为规划助手（标题 + 就绪通知只研究不执行/看板注入）', text('.tbcc-title').includes('规划助手')
    && all('.tbcc-notice').some((el) => el.textContent.includes('只研究不执行') && el.textContent.includes('实时注入')))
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
  click(leftTab('分类'))
  await waitFor(() => document.querySelector('.tbcc') === null, 'chat panel closed')
  check('chat：面板可收起（切回分类 tab）', document.querySelector('.tbcc') === null)
  click(leftTab('助手'))
  await waitFor(() => text('.tbcc-bubble').includes('看看这个项目是做什么的'), 'history replayed after reopen')
  check('chat：重开面板历史完整回放（气泡/工具官方标题仍在）', all('.tbcc-toolRow .tbcc-toolTitle').some((el) => el.textContent === 'ls -la /tmp/dsh')
    && all('.tbcc-bubble').some((el) => el.textContent === '再讲讲 taskboard'))
  // 「变成任务」：最后一条助手回复预填新建任务弹窗
  click(document.querySelector('.tbcc-composeBtn'))
  await waitFor(() => document.querySelector('.tb-form'), 'create modal from chat')
  check('chat：变成任务把助手回复预填进新建弹窗', document.querySelector('.tb-form input').value.includes('DSH 插件仓库'))
  pressEscapeOn(document.body)
  await waitFor(() => document.querySelector('.tb-form') === null, 'create modal closed after compose')

  // DSH-20 会话列表：头部下拉（历史会话可切换）+ ＋ 新建 AI 助手会话
  const sessSel = () => document.querySelector('.tbcc-sessSel')
  check('chat：会话列表下拉渲染（会话 1 + 历史会话）', sessSel() !== null
    && all('.tbcc-sessSel option').some((o) => o.textContent === '会话 1 · 进行中')
    && all('.tbcc-sessSel option').some((o) => o.textContent === '历史会话')
    && sessSel().value === 'sess-1')
  // ＋ 新建：host 返回新会话 id → 当前查看切换、行视图清空
  click(document.querySelector('.tbcc-sessNew'))
  await waitFor(() => rpc('chat.new').length === 1, 'chat.new rpc')
  await waitFor(() => sessSel().value === 'sess-2', 'view switched to new session')
  check('chat：新建会话后视图切到新会话且行视图清空', sessSel().value === 'sess-2'
    && all('.tbcc-sessSel option').some((o) => o.textContent === '会话 2 · 进行中'))
  // 切换到历史会话：poll 带 sessionId，回放该会话（空 → hero）
  document.querySelector('.tbcc-sessSel').value = 'sess-0'
  document.querySelector('.tbcc-sessSel').dispatchEvent(new Event('change', { bubbles: true }))
  await waitFor(() => rpc('chat.poll').some((c) => c.args.sessionId === 'sess-0'), 'poll switched to sess-0')
  await waitFor(() => document.querySelector('.tbcc-hero') !== null, 'history session empty view')
  check('chat：切换到历史会话后 poll 带 sessionId 且行视图重置', document.querySelector('.tbcc-hero') !== null)
  // 切回会话 1：历史回放仍在（关闭重开/切换会话都不丢）
  document.querySelector('.tbcc-sessSel').value = 'sess-1'
  document.querySelector('.tbcc-sessSel').dispatchEvent(new Event('change', { bubbles: true }))
  await waitFor(() => rpc('chat.poll').some((c) => c.args.sessionId === 'sess-1' && c.args.since === 0), 'poll back to sess-1')
  await waitFor(() => all('.tbcc-bubble').some((el) => el.textContent === '再讲讲 taskboard'), 'sess-1 history replayed after switch back')
  check('chat：切回会话 1 历史完整回放', all('.tbcc-bubble').some((el) => el.textContent === '再讲讲 taskboard'))
  click(leftTab('分类'))
  await waitFor(() => document.querySelector('.tbcc') === null, 'chat panel closed at end')

  // ---- DSH-25 返工：左右布局——左栏「分类 | 助手」二选一面板切换（切换在原分类标题位置）+ 右栏（只剩详情）----
  // 注：jsdom 无 PointerEvent/setPointerCapture，用 MouseEvent 按 type 派发（React 按 type 委派，等效）
  click(leftTab('助手'))
  await waitFor(() => document.querySelector('.tbcc'), 'chat reopen for dsh25')
  check('布局：左栏默认宽 460px（受控）', document.querySelector('.tb-left').style.width === '460px')
  // 切换行占原分类标题位置；CategorySidebar 自带标题行已移除（避免「分类」文字重复）
  check('布局：切换行在左栏顶部原分类标题位置（分类/助手两枚 tab，无 .tb-side-h 残留）', (() => {
    const tabs = [...document.querySelectorAll('.tb-left-tabs .tb-left-tab')].map((b) => b.textContent)
    const kids = [...document.querySelector('.tb-left').children].map((el) => el.className)
    return tabs.join(',') === '分类,助手' && kids[0].includes('tb-left-tabs')
      && document.querySelector('.tb-side-h') === null
  })())
  check('布局：助手 tab 点亮且面板二选一（分类面板让位、不堆叠）', (() => {
    const chatTab = [...document.querySelectorAll('.tb-left-tab')].find((b) => b.textContent === '助手')
    return chatTab.className.includes('on') && document.querySelector('.tb-left > .tbcc') !== null
      && document.querySelector('.tb-left > .tb-side') === null
  })())
  // 样式回归：DSH-22 的 z 轴层叠特例已删——详情/对话都是流内列，无 absolute 层叠残留
  const styleText = [...document.querySelectorAll('style[data-plugin]')].map((s) => s.textContent).join('')
  check('布局：.tb-right 的 z 轴层叠特例已删除（无 absolute 层叠残留）',
    !styleText.includes('.tb-right>.tb-detail') && !styleText.includes('.tb-right>.tbcc'))
  check('布局：对话为左栏流内列（flex:1 占剩余高度，无 absolute）',
    styleText.includes('.tbcc{flex:1;min-height:0;') && !styleText.includes('.tbcc{position:absolute'))
  check('布局：详情为右栏流内列（position:relative 铺满容器）',
    styleText.includes('.tb-detail{position:relative;flex:1;') && !styleText.includes('.tb-detail{position:absolute'))
  check('布局：上下堆叠比例规则已删（tb-withchat / .tb-side-h 均不存在），切换行样式落地',
    !styleText.includes('tb-withchat') && !styleText.includes('.tb-side-h{')
    && styleText.includes('.tb-left-tabs{') && styleText.includes('.tb-left-tab.on{'))
  check('对话：保留不透明底色（bg-base，透底是 DSH-22 验收打回的真实缺陷）',
    styleText.includes('.tbcc{flex:1;min-height:0;min-width:0;display:flex;flex-direction:column;background:var(--dsw-alias-bg-base)'))
  check('布局：.tb-dwide 与全屏详情加宽特例已删除', !styleText.includes('tb-dwide') && !styleText.includes('.tb-panel.tb-full .tb-detail'))
  // DSH-23：顶部紧凑化样式落地（.tb-dh padding 收紧、操作按钮 28px 高、固定操作条样式存在）
  check('布局：DSH-23 紧凑样式落地（.tb-dh 10px 12px、操作按钮 28px、.tb-dops 操作条）',
    styleText.includes('.tb-dh{padding:10px 12px') && styleText.includes('height:28px;padding:0 12px')
    && styleText.includes('.tb-dops{') && styleText.includes('.tb-dops-sep{'))
  // DSH-23 返工样式：字段行固定两列 grid（列对齐确定性来源）+ 评论框钉底（flex:none + 顶部分隔线）
  check('布局：DSH-23 返工样式落地（字段行 grid 两列、.tb-cmtwrap 钉底）',
    styleText.includes('.tb-drow{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr)')
    && styleText.includes('.tb-drow .tb-dsess{grid-column:2') && styleText.includes('.tb-cmtwrap{flex:none'))
  // 返工第 3 点：对话右上角 ✕（与详情同款 tb-x，位于会话新建按钮之后）
  check('对话：头部右上角有 ✕ 关闭按钮（tb-x，会话新建按钮之后）', (() => {
    const kids = [...document.querySelector('.tbcc-head').children]
    const xIdx = kids.findIndex((el) => el.classList.contains('tb-x'))
    const newIdx = kids.findIndex((el) => el.classList.contains('tbcc-sessNew'))
    return xIdx > newIdx && kids[xIdx].textContent === '✕'
  })())
  // 结构：tb-layout = 左栏 | 看板（对话开、详情关——右栏整体不存在）
  check('布局：tb-layout 子元素 = 左栏+看板（对话开、详情关时无右栏）', (() => {
    const kids = [...document.querySelector('.tb-layout').children].map((el) => el.className)
    return kids.length === 2 && kids[0].includes('tb-left') && kids[1].includes('tb-main')
      && document.querySelector('.tb-right') === null
  })())
  // 左栏内部：切换行 + 助手面板 + 右缘分隔条（面板互斥独占，不再上下堆叠）
  check('布局：左栏内为 切换行+助手面板+右缘分隔条（面板互斥独占）', (() => {
    const kids = [...document.querySelector('.tb-left').children].map((el) => el.className)
    return kids.length === 3 && kids[0].includes('tb-left-tabs') && kids[1].includes('tbcc') && kids[2].includes('tb-split')
  })())
  // 面板吃掉切换行以下全部高度（级联解析后的 flex 长手属性断言；jsdom 不算布局，声明值即计算值）
  check('布局：助手面板吃掉切换行以下全部高度（flexGrow=1）',
    getComputedStyle(document.querySelector('.tbcc')).flexGrow === '1')
  // 打开任务详情 → 右栏只剩详情（流内列），左栏结构不受影响
  click(all('.tb-card').find((el) => el.textContent.includes('DSH-1')))
  await waitFor(() => document.querySelector('.tb-detail'), 'detail open for dsh25')
  check('布局：tb-layout 子元素 = 左栏|看板|分隔条|详情列（详情开）', (() => {
    const kids = [...document.querySelector('.tb-layout').children].map((el) => el.className)
    return kids.length === 4 && kids[0].includes('tb-left') && kids[1].includes('tb-main')
      && kids[2].includes('tb-split') && kids[3].includes('tb-right')
  })())
  check('布局：详情列只剩详情（无对话层、无层叠）', [...document.querySelector('.tb-right').children].length === 1
    && document.querySelector('.tb-right > .tb-detail') !== null)
  check('布局：对话留在左栏、详情独占右栏（不共容器）',
    document.querySelector('.tb-left > .tbcc') !== null && document.querySelector('.tb-right > .tbcc') === null)
  /** 横向拖拽分隔条：pointerdown/move/up 三连（dx 向右为正） */
  function drag(el, dx) {
    const x0 = 300
    el.dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: x0 }))
    if (dx !== 0) el.dispatchEvent(new dom.window.MouseEvent('pointermove', { bubbles: true, cancelable: true, clientX: x0 + dx }))
    el.dispatchEvent(new dom.window.MouseEvent('pointerup', { bubbles: true, cancelable: true, clientX: x0 + dx }))
  }
  // 左栏分隔条钉在其右缘（.tb-left 内、absolute）；右栏分隔条是 tb-layout 直接子级（详情开时才挂载）
  const leftSplit = () => document.querySelector('.tb-left > .tb-split')
  const rightSplit = () => document.querySelector('.tb-layout > .tb-split')
  // 左栏宽：向右拖加宽 → clamp 上限 720；向左拖收窄 → clamp 下限 320
  drag(leftSplit(), 3000)
  await waitFor(() => document.querySelector('.tb-left').style.width === '720px', 'left width clamp max')
  check('拖拽：左栏向右拖加宽并 clamp 到 720px', document.querySelector('.tb-left').style.width === '720px')
  check('宽度记忆：左栏宽 720 已落 localStorage（tb:width:left）', localStorage.getItem('tb:width:left') === '720')
  drag(leftSplit(), -3000)
  await waitFor(() => document.querySelector('.tb-left').style.width === '320px', 'left width clamp min')
  check('拖拽：左栏向左拖收窄并 clamp 到 320px', document.querySelector('.tb-left').style.width === '320px')
  // 拖拽中的防选中与松手恢复（顺带验证 320 → 340 小步实时生效）
  leftSplit().dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 300 }))
  leftSplit().dispatchEvent(new dom.window.MouseEvent('pointermove', { bubbles: true, cancelable: true, clientX: 320 }))
  check('拖拽中 body.user-select:none 防选中文本', document.body.style.userSelect === 'none')
  await waitFor(() => document.querySelector('.tb-left').style.width === '340px', 'left small drag applied')
  leftSplit().dispatchEvent(new dom.window.MouseEvent('pointerup', { bubbles: true, cancelable: true, clientX: 320 }))
  check('松手后 user-select 恢复且左栏宽保持', document.body.style.userSelect === '' && document.querySelector('.tb-left').style.width === '340px')
  // 双击重置默认 460
  leftSplit().dispatchEvent(new dom.window.MouseEvent('dblclick', { bubbles: true, cancelable: true }))
  await waitFor(() => document.querySelector('.tb-left').style.width === '460px', 'left reset by dblclick')
  check('双击分隔条：左栏重置默认宽 460px', document.querySelector('.tb-left').style.width === '460px')
  check('双击重置同步 localStorage', localStorage.getItem('tb:width:left') === '460')
  // 悬空/跳动修复：move/up 不落在分隔条元素上（指针离区/捕获失效）也持续跟随；
  // 尺寸按「按下点绝对位移」换算——460+100=560 一步到位；向右为加宽（与右栏分隔条方向相反）
  leftSplit().dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 300 }))
  document.dispatchEvent(new dom.window.MouseEvent('pointermove', { bubbles: true, cancelable: true, clientX: 400 }))
  await waitFor(() => document.querySelector('.tb-left').style.width === '560px', 'left window fallback move applied')
  document.dispatchEvent(new dom.window.MouseEvent('pointerup', { bubbles: true, cancelable: true, clientX: 400 }))
  check('拖拽：左栏指针离区仍跟手（绝对位移+window 兜底）且松手收尾', document.querySelector('.tb-left').style.width === '560px' && document.body.style.userSelect === '')
  leftSplit().dispatchEvent(new dom.window.MouseEvent('dblclick', { bubbles: true, cancelable: true }))
  await waitFor(() => document.querySelector('.tb-left').style.width === '460px', 'left reset after fallback drag')
  // 右栏=详情列：向左拖加宽（语义沿用 DSH-22），clamp/双击重置/宽度记忆不回归
  check('布局：详情列默认宽 460px（tb:width:right 存量记忆沿用）', document.querySelector('.tb-right').style.width === '460px')
  drag(rightSplit(), -3000)
  await waitFor(() => document.querySelector('.tb-right').style.width === '720px', 'right width clamp max')
  check('拖拽：详情列向左拖加宽并 clamp 到 720px', document.querySelector('.tb-right').style.width === '720px')
  drag(rightSplit(), 3000)
  await waitFor(() => document.querySelector('.tb-right').style.width === '320px', 'right width clamp min')
  check('拖拽：详情列向右拖收窄并 clamp 到 320px', document.querySelector('.tb-right').style.width === '320px')
  rightSplit().dispatchEvent(new dom.window.MouseEvent('dblclick', { bubbles: true, cancelable: true }))
  await waitFor(() => document.querySelector('.tb-right').style.width === '460px', 'right reset by dblclick')
  check('双击分隔条：详情列重置默认宽 460px', document.querySelector('.tb-right').style.width === '460px')
  // 尺寸记忆：改左栏宽 → 关板重开保持（state 即时保留，localStorage 兜底页面刷新）
  drag(leftSplit(), 60)
  await waitFor(() => document.querySelector('.tb-left').style.width === '520px', 'left width memory set')
  check('宽度记忆：左栏 520 已落 localStorage', localStorage.getItem('tb:width:left') === '520')
  click(all('.tb-head button').find((b) => b.textContent === '关闭'))
  await waitFor(() => document.querySelector('.tb-panel') === null, 'board closed for size memory')
  click(document.querySelector('.tb-entry-btn'))
  await waitFor(() => document.querySelector('.tb-panel'), 'board reopen for size memory')
  await waitFor(() => document.querySelector('.tbcc'), 'chat remounted after reopen')
  check('宽度记忆：重开看板后左栏宽保持 520px', document.querySelector('.tb-left').style.width === '520px')
  check('宽度记忆：重开后详情列仍在且宽保持 460px', document.querySelector('.tb-right') !== null && document.querySelector('.tb-right').style.width === '460px')
  check('宽度记忆：重开后详情渲染在右栏（流内列）', document.querySelector('.tb-right > .tb-detail') !== null)
  // 对话右上角 ✕：关闭助手面板 → 自动切回分类 tab（面板互斥）；右栏详情不受影响
  click(document.querySelector('.tbcc-head .tb-x'))
  await waitFor(() => document.querySelector('.tbcc') === null, 'chat closed by its own x')
  check('对话：✕ 收起助手面板后切回分类面板（分类 tab 点亮、二选一）', (() => {
    const kids = [...document.querySelector('.tb-left').children].map((el) => el.className)
    const catTab = [...document.querySelectorAll('.tb-left-tab')].find((b) => b.textContent === '分类')
    return document.querySelector('.tbcc') === null && kids.length === 3
      && kids[1].includes('tb-side') && catTab.className.includes('on')
  })())
  check('对话：分类面板吃掉切换行以下全部高度（flexGrow=1）',
    getComputedStyle(document.querySelector('.tb-left .tb-side')).flexGrow === '1')
  check('对话：收起后右栏详情保留', document.querySelector('.tb-right > .tb-detail') !== null)
  // 「助手」tab 重开面板
  click(leftTab('助手'))
  await waitFor(() => document.querySelector('.tbcc'), 'chat reopened after x close')
  check('对话：重开后面板独占切换行以下全部高度（flexGrow=1）',
    getComputedStyle(document.querySelector('.tbcc')).flexGrow === '1')
  // 全屏/还原：左右栏结构与宽度不变（比例样式无全屏特例，全屏下同样按面板高生效）
  click(all('.tb-head button').find((b) => b.textContent === '全屏'))
  await waitFor(() => document.querySelector('.tb-panel').className.includes('tb-full'), 'panel fullscreen')
  check('全屏：左右栏结构与宽度不变', document.querySelector('.tb-left').style.width === '520px'
    && document.querySelector('.tb-right').style.width === '460px' && document.querySelector('.tbcc') !== null)
  click(all('.tb-head button').find((b) => b.textContent === '还原'))
  await waitFor(() => !document.querySelector('.tb-panel').className.includes('tb-full'), 'panel restored')
  check('还原：面板退出全屏且布局不变', !document.querySelector('.tb-panel').className.includes('tb-full') && document.querySelector('.tb-detail') !== null)
  // 清理：Esc 先关详情再关板（一次一层回归）
  pressEscape()
  await waitFor(() => document.querySelector('.tb-detail') === null, 'detail closed after dsh25 block')
  pressEscape()
  await waitFor(() => document.querySelector('.tb-panel') === null, 'board closed after dsh25 block')

  // ---- DSH-24：工作空间选择记忆 ----
  // 覆盖：选中非第一个工作区 → localStorage 写入；卸载重挂（模拟刷新）→ 自动恢复；
  // 记忆 id 不在快照 → 回落第一个项目并修正存储（无僵尸值）；存储损坏 → 优雅回落；
  // localStorage 读写抛错（隐私模式/安全策略）→ 静默降级，选择功能不受影响。
  // 头部项目下拉 = .tb-head 的唯一直接子级 .tb-dd（「模式」下拉包在样式 span 里，不算直接子级）
  const projDd = () => document.querySelector('.tb-head > .tb-dd')
  const projSelLabel = () => projDd()?.querySelector('.tb-dd-t')?.textContent ?? ''
  /** 打开头部项目下拉并点选指定名称的工作区 */
  async function pickProject(label) {
    click(projDd().querySelector('.tb-dd-t'))
    await waitFor(() => projDd().querySelector('.tb-dd-o') !== null, `proj dropdown open (${label})`)
    const option = [...projDd().querySelectorAll('.tb-dd-o')].find((o) => o.textContent === label)
    if (option === undefined) throw new Error(`proj option not found: ${label}`)
    click(option)
  }
  // 快照追加第二个工作空间 ws-2（含独立任务），重开看板让 isOpen effect 拉到新快照
  const ws2Project = { id: 'ws-2', key: 'MINE', name: 'mine', path: '/tmp/mine', categories: [], presetId: 'standard' }
  snapshotData.projects.push(ws2Project)
  snapshotData.tasks.push({
    id: 'task-w2a', identifier: 'MINE-1', projectId: 'ws-2', title: '另一个工作区的任务', description: '',
    status: 'todo', priority: 'medium', labels: [], version: 1, claimedBy: null, reviewResult: '',
    createdAt: '2026-08-30T08:00:00.000Z', updatedAt: '2026-08-30T08:00:00.000Z',
    categoryId: null, presetId: null, sessionId: null, parentTaskId: null,
    subtaskTotal: 0, subtaskDone: 0, subtaskOpen: 0,
  })
  click(document.querySelector('.tb-entry-btn'))
  await waitFor(() => document.querySelector('.tb-panel'), 'panel open for dsh24')
  await waitFor(() => projSelLabel() === 'dsh', 'project sel ready')
  await pickProject('mine')
  await waitFor(() => localStorage.getItem('tb:proj:last') === 'ws-2', 'proj last saved')
  check('DSH-24 选中非第一个工作区：localStorage 写入该 id', localStorage.getItem('tb:proj:last') === 'ws-2')
  check('DSH-24 头部 Sel 显示新选中的工作区', projSelLabel() === 'mine')
  await waitFor(() => all('.tb-card').some((el) => el.textContent.includes('MINE-1')), 'ws-2 task shown')
  check('DSH-24 切换后任务列表为该项目（MINE-1 可见、ws-1 卡片消失）',
    all('.tb-card').some((el) => el.textContent.includes('MINE-1')) && !all('.tb-card').some((el) => el.textContent.includes('DSH-1 · v1')))

  // 刷新恢复：卸载重挂 App（jsdom localStorage 保留）→ projId 从记忆恢复，不回落第一个项目
  await remountAll()
  await waitFor(() => document.querySelector('.tb-panel'), 'panel restored after remount')
  await waitFor(() => projSelLabel() === 'mine', 'sel restored from memory')
  check('DSH-24 重挂（模拟刷新）后自动恢复上次选中的工作区', projSelLabel() === 'mine')
  await waitFor(() => all('.tb-card').some((el) => el.textContent.includes('MINE-1')), 'ws-2 task list restored')
  check('DSH-24 恢复后任务列表为该项目（MINE-1）', all('.tb-card').some((el) => el.textContent.includes('MINE-1')))

  // 僵尸 id 回落：快照中该项目消失（模拟 store 重置/项目被清）→ 回落第一个项目 + 存储同步修正
  snapshotData.projects = snapshotData.projects.filter((p) => p.id !== 'ws-2')
  await remountAll()
  await waitFor(() => document.querySelector('.tb-panel'), 'panel after stale-id remount')
  await waitFor(() => localStorage.getItem('tb:proj:last') === 'ws-1', 'stale id corrected in storage')
  check('DSH-24 记忆 id 不在快照：回落第一个工作区', projSelLabel() === 'dsh')
  check('DSH-24 回落后存储修正为回落 id（无僵尸值）', localStorage.getItem('tb:proj:last') === 'ws-1')
  await waitFor(() => all('.tb-card').some((el) => el.textContent.includes('DSH-1 · v1')), 'ws-1 cards after fallback')
  check('DSH-24 回落后任务列表为第一个工作区（DSH-1 可见）',
    all('.tb-card').some((el) => el.textContent.includes('DSH-1 · v1')) && !all('.tb-card').some((el) => el.textContent.includes('MINE-1')))

  // 存储损坏：乱串 id 不在快照 → 走同一回落路径，优雅降级不崩溃
  localStorage.setItem('tb:proj:last', 'garbage-###乱串不是id')
  await remountAll()
  await waitFor(() => document.querySelector('.tb-panel'), 'panel after corrupt-id remount')
  await waitFor(() => localStorage.getItem('tb:proj:last') === 'ws-1', 'corrupt id overwritten by fallback')
  check('DSH-24 存储损坏值：优雅回落第一个工作区不崩溃', projSelLabel() === 'dsh' && document.querySelector('.tb-panel') !== null)
  check('DSH-24 存储损坏值被回落 id 覆盖（不留僵尸值）', localStorage.getItem('tb:proj:last') === 'ws-1')

  // 读写抛错（隐私模式/安全策略）：把 Storage 原型方法整体换成抛错版——jsdom 的 Storage
  // 实例是异体对象（defineProperty 自有属性被静默忽略），只能改原型；恢复后校验存储值
  snapshotData.projects.push(ws2Project) // 恢复两个工作区：抛错期间仍可正常切换
  const storageProto = Object.getPrototypeOf(localStorage)
  const realGetItem = storageProto.getItem
  const realSetItem = storageProto.setItem
  const realRemoveItem = storageProto.removeItem
  const denyStorage = () => { throw new Error('storage denied') }
  storageProto.getItem = denyStorage
  storageProto.setItem = denyStorage
  storageProto.removeItem = denyStorage
  await remountAll()
  await waitFor(() => document.querySelector('.tb-panel'), 'panel with storage throwing')
  await waitFor(() => projSelLabel() === 'dsh', 'fallback without storage read')
  check('DSH-24 localStorage 抛错：看板照常打开并回落第一个工作区', projSelLabel() === 'dsh' && all('.tb-col').length === 7)
  await pickProject('mine')
  await waitFor(() => projSelLabel() === 'mine', 'switch works without storage write')
  check('DSH-24 localStorage 抛错：切换工作区仍即时生效', projSelLabel() === 'mine')
  await waitFor(() => all('.tb-card').some((el) => el.textContent.includes('MINE-1')), 'ws-2 task list after throwing switch')
  check('DSH-24 localStorage 抛错：任务列表跟随切换，功能不受影响', all('.tb-card').some((el) => el.textContent.includes('MINE-1')))
  storageProto.getItem = realGetItem
  storageProto.setItem = realSetItem
  storageProto.removeItem = realRemoveItem
  check('DSH-24 抛错期间写入静默丢弃：存储保持上一次成功值', localStorage.getItem('tb:proj:last') === 'ws-1')

  // ---- DSH-28：自动派工并发选择器（「并行 N」，1-8；关闭自动派工时禁用）----
  // 先切回第一个工作区，让 projectId 断言确定（DSH-24 抛错用例结束时停在 ws-2）
  await pickProject('dsh')
  await waitFor(() => all('.tb-card').some((el) => el.textContent.includes('DSH-1')), 'back on dsh for dsh28')
  const concSpan = () => [...document.querySelectorAll('.tb-head span')].find((s) => s.querySelector('.tb-sub')?.textContent === '并行')
  const concTrigger = () => concSpan()?.querySelector('.tb-dd-t')
  await waitFor(() => concTrigger()?.textContent.trim() === '2', 'concurrency selector shows host value')
  check('DSH-28 并发选择器：渲染在开关旁并回显 host 配置（并行 2）', concTrigger() !== null && concTrigger().textContent.trim() === '2')
  check('DSH-28 并发选择器：自动派工开启时可用', concTrigger().disabled === false)
  click(concTrigger())
  await waitFor(() => concSpan().querySelectorAll('.tb-dd-o').length === 8, 'concurrency options open')
  check('DSH-28 并发选择器：选项 1-8 共 8 个', [...concSpan().querySelectorAll('.tb-dd-o')].map((o) => o.textContent).join(',') === '1,2,3,4,5,6,7,8')
  click([...concSpan().querySelectorAll('.tb-dd-o')].find((o) => o.textContent === '5'))
  await waitFor(() => rpc('taskboard.automation.set').some((c) => c.args.maxConcurrent === 5), 'set maxConcurrent rpc')
  const setCall5 = rpc('taskboard.automation.set').find((c) => c.args.maxConcurrent === 5)
  check('DSH-28 改并发即调 automation.set（projectId + enabled + 新 maxConcurrent）',
    setCall5.args.projectId === 'ws-1' && setCall5.args.enabled === true && setCall5.args.maxConcurrent === 5)
  await waitFor(() => concTrigger().textContent.trim() === '5', 'selector echoes 5')
  check('DSH-28 改并发后选择器回显新值（并行 5）', concTrigger().textContent.trim() === '5')
  // 关闭自动派工 → 选择器禁用；重新开启 → 恢复且并发配置保持（开关切换不带 maxConcurrent）
  click(all('.tb-head button').find((b) => b.textContent.includes('自动派工')))
  await waitFor(() => concTrigger().disabled === true, 'selector disabled when automation off')
  check('DSH-28 关闭自动派工：并发选择器禁用', concTrigger().disabled === true)
  click(all('.tb-head button').find((b) => b.textContent.includes('自动派工')))
  await waitFor(() => concTrigger().disabled === false, 'selector re-enabled')
  check('DSH-28 重新开启自动派工：选择器恢复可用且并发配置保持 5',
    concTrigger().disabled === false && concTrigger().textContent.trim() === '5')

  // ---- DSH-44：「分类 | 助手」行右侧设置入口 + 可扩展设置面板（首项：自动派工并发）----
  {
    const gearBtn = () => document.querySelector('.tb-left-tabs .tb-left-gear')
    const setPanel = () => document.querySelector('.tb-setpanel')
    const setSelTrigger = () => setPanel()?.querySelector('.tb-dd-t') ?? null
    // 入口：切换行 = 分类 tab + 助手 tab + 齿轮按钮（有项目时渲染，margin-left:auto 推最右）
    check('DSH-44 齿轮按钮：渲染在「分类 | 助手」行右侧（两枚 tab 之后）', (() => {
      const kids = [...document.querySelectorAll('.tb-left-tabs > *')]
      return kids.length === 3 && kids[0].textContent === '分类' && kids[1].textContent === '助手'
        && kids[2].classList.contains('tb-left-gear') && gearBtn() !== null
    })())
    check('DSH-44 齿轮按钮样式：margin-left:auto 推到最右（规则落地）',
      styleText.includes('.tb-left-gear{margin-left:auto;'))
    // 打开面板：清单驱动渲染（标题/说明/控件）+ 当前值回显（承接 DSH-28 段的并发 5）
    click(gearBtn())
    await waitFor(() => setPanel() !== null, 'settings panel open')
    check('DSH-44 设置面板：点齿轮打开且含「项目设置」标题', setPanel() !== null && text('.tb-setpanel').includes('项目设置'))
    check('DSH-44 设置面板：含「自动派工并发」项与说明「项目级，N 个任务同一轮并行派工」',
      text('.tb-setpanel').includes('自动派工并发') && text('.tb-setpanel').includes('项目级，N 个任务同一轮并行派工'))
    check('DSH-44 设置面板：当前值回显 5（与头部「并行」选择器一致，同源）',
      setSelTrigger()?.textContent.trim() === '5' && concTrigger().textContent.trim() === '5')
    // 面板改并发 → automation.set（enabled 现值 + 新 maxConcurrent）；头部选择器同步回显
    click(setSelTrigger())
    await waitFor(() => setPanel().querySelectorAll('.tb-dd-o').length === 8, 'panel sel options open')
    click([...setPanel().querySelectorAll('.tb-dd-o')].find((o) => o.textContent === '7'))
    await waitFor(() => rpc('taskboard.automation.set').some((c) => c.args.maxConcurrent === 7), 'panel set rpc mc=7')
    const panelSet7 = rpc('taskboard.automation.set').find((c) => c.args.maxConcurrent === 7)
    check('DSH-44 面板改并发：automation.set 参数含 enabled 现值 + 新 maxConcurrent（7）',
      panelSet7.args.projectId === 'ws-1' && panelSet7.args.enabled === true && panelSet7.args.maxConcurrent === 7)
    await waitFor(() => concTrigger().textContent.trim() === '7', 'head selector synced to 7')
    check('DSH-44 改并发后：头部「并行 N」选择器同步回显 7（同一 auto 状态源）', concTrigger().textContent.trim() === '7')
    check('DSH-44 改并发后：面板回显同步为 7', setSelTrigger().textContent.trim() === '7')
    // 自动派工关闭 → 面板控件禁用 + 提示先开启（与头部选择器同规则）
    click(all('.tb-head button').find((b) => b.textContent.includes('自动派工')))
    await waitFor(() => setSelTrigger().disabled === true, 'panel sel disabled when auto off')
    check('DSH-44 自动派工关闭：面板并发控件禁用', setSelTrigger().disabled === true)
    check('DSH-44 自动派工关闭：面板提示先开启', text('.tb-setpanel').includes('自动派工已关闭，请先在头部开启'))
    click(all('.tb-head button').find((b) => b.textContent.includes('自动派工')))
    await waitFor(() => setSelTrigger().disabled === false, 'panel sel re-enabled')
    check('DSH-44 重新开启自动派工：面板控件恢复且并发配置保持 7',
      setSelTrigger().disabled === false && setSelTrigger().textContent.trim() === '7')
    // 点弹层外区域关闭：看板浮层保持
    document.querySelector('.tb-set-bk').dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true }))
    await waitFor(() => setPanel() === null, 'settings closed by outside mousedown')
    check('DSH-44 点弹层外：设置面板关闭且看板浮层保持', setPanel() === null && document.querySelector('.tb-panel') !== null)
    // Esc 只关设置面板（看板保留）；再按 Esc 走既有分层（关板）
    click(gearBtn())
    await waitFor(() => setPanel() !== null, 'settings reopened for esc')
    pressEscape()
    await waitFor(() => setPanel() === null, 'settings closed by esc')
    check('DSH-44 Esc：只关设置面板，看板浮层与其余层级保持', setPanel() === null && document.querySelector('.tb-panel') !== null)
    pressEscape()
    await waitFor(() => document.querySelector('.tb-panel') === null, 'board closed by next esc')
    check('DSH-44 Esc 再按：走既有分层关闭看板（设置层已让位）', document.querySelector('.tb-panel') === null)
    click(document.querySelector('.tb-entry-btn'))
    await waitFor(() => document.querySelector('.tb-panel'), 'board reopen after dsh44 esc')
    // 旧 host 响应缺 maxConcurrent：面板降级显示「—」且控件不渲染，不崩溃
    click(gearBtn())
    await waitFor(() => setPanel() !== null, 'settings reopened for legacy host')
    automationState.omitMaxConcurrent = true
    click(all('.tb-head button').find((b) => b.textContent.includes('自动派工')))
    await waitFor(() => setSelTrigger() === null, 'panel degraded with missing mc')
    check('DSH-44 缺字段：面板降级显示「—」且控件不渲染（不崩溃）',
      setSelTrigger() === null && text('.tb-setpanel').includes('—') && document.querySelector('.tb-panel') !== null)
    automationState.omitMaxConcurrent = false
    click(all('.tb-head button').find((b) => b.textContent.includes('自动派工')))
    await waitFor(() => setSelTrigger() !== null && setSelTrigger().disabled === false, 'panel restored after omit off')
    check('DSH-44 恢复字段：面板控件回来且回显并发配置 7', setSelTrigger() !== null && setSelTrigger().textContent.trim() === '7')
    click(gearBtn())
    await waitFor(() => setPanel() === null, 'settings closed (cleanup)')
  }

  // ---- DSH-29：前置依赖可视化（卡片角标 / 详情抽屉前置区 / 增删 RPC 参数 / 双向导航 / 旧数据容错）----
  {
    // 卡片角标：task-9 dependsOn [task-2（todo 未解除）, task-8（canceled 已解除）] → 进度 1/2 + ⛔×1
    const card9 = all('.tb-card').find((el) => el.textContent.includes('DSH-9'))
    check('DSH-29 卡片角标：前置任务显示 ↤ 前置 1/2 进度', card9 !== undefined && card9.textContent.includes('↤ 前置 1/2'))
    check('DSH-29 卡片角标：未解除前置显示 ⛔ 前置未完成×1', card9 !== undefined && card9.textContent.includes('⛔ 前置未完成×1'))
    check('DSH-29 卡片角标：无前置的任务不显示前置角标', all('.tb-card').every((el) => !(el.textContent.includes('DSH-2 · v1') && el.textContent.includes('↤ 前置'))))
    // 详情抽屉：前置依赖行（进度 + 未完成排前 + 状态标记 + 告警横幅）
    click(card9)
    await waitFor(() => text('.tb-dh').includes('DSH-9 · 版本'), 'DSH-9 drawer')
    check('DSH-29 详情：前置依赖行显示完成进度（1/2）', all('.tb-linkrow').some((row) => row.textContent.includes('↤ 前置依赖（1/2）')))
    check('DSH-29 详情：前置清单未完成排前（DSH-2 前、已取消 DSH-8 沉底）且带状态标记', (() => {
      const rows = all('.tb-linkrow.sub').filter((row) => row.querySelector('.tb-depdel') !== null)
      return rows.length === 2 && rows[0].textContent.includes('DSH-2') && rows[0].textContent.includes('待认领')
        && rows[1].textContent.includes('DSH-8') && rows[1].textContent.includes('已取消')
    })())
    check('DSH-29 详情：前置未完成显示串行约束告警横幅', (() => {
      const warn = all('.tb-depwarn').find((w) => w.textContent.includes('前置依赖是串行约束'))
      return warn !== undefined && warn.textContent.includes('DSH-2') && warn.textContent.includes('认领 / 提交验收')
    })())
    // 双向导航：点前置任务跳转到该任务抽屉
    click(all('.tb-linkrow.sub .tb-link').find((b) => b.textContent.includes('DSH-2 · 实现导出功能')))
    await waitFor(() => text('.tb-dh').includes('DSH-2 · 版本'), 'drawer switched to DSH-2 via dep link')
    check('DSH-29 双向导航：点前置任务跳转到该任务抽屉', text('.tb-dh').includes('DSH-2 · 版本'))
    // 回到 DSH-9：就地新增前置 → taskboard.task.update 携带整表 dependsOn
    click(all('.tb-card').find((el) => el.textContent.includes('DSH-9')))
    await waitFor(() => text('.tb-dh').includes('DSH-9 · 版本'), 'back to DSH-9 drawer')
    const updCount0 = rpc('taskboard.task.update').length
    click(all('.tb-linkrow .tb-dd-t').find((b) => b.textContent === '选择前置任务…'))
    await waitFor(() => all('.tb-linkrow .tb-dd-o').length > 1, 'dep selector open')
    click(all('.tb-linkrow .tb-dd-o').find((o) => o.textContent.includes('DSH-3 性能优化')))
    await waitFor(() => rpc('taskboard.task.update').length > updCount0, 'dep add rpc')
    const addCall = rpc('taskboard.task.update')[rpc('taskboard.task.update').length - 1]
    check('DSH-29 新增前置 RPC：taskboard.task.update 携带整表 dependsOn（追加 DSH-3）',
      addCall.args.taskId === 'task-9' && JSON.stringify(addCall.args.dependsOn) === JSON.stringify(['task-2', 'task-8', 'task-3']))
    // 就地移除已取消的前置 DSH-8 → dependsOn 过滤（传空数组 = 清空，由 host 归一 null）
    const updCount1 = rpc('taskboard.task.update').length
    const depRow8 = all('.tb-linkrow.sub').find((row) => row.textContent.includes('DSH-8') && row.querySelector('.tb-depdel') !== null)
    click(depRow8.querySelector('.tb-depdel'))
    await waitFor(() => rpc('taskboard.task.update').length > updCount1, 'dep remove rpc')
    const rmCall = rpc('taskboard.task.update')[rpc('taskboard.task.update').length - 1]
    check('DSH-29 移除前置 RPC：dependsOn 过滤掉 DSH-8', rmCall.args.taskId === 'task-9' && JSON.stringify(rmCall.args.dependsOn) === JSON.stringify(['task-2']))
    pressEscape()
    await waitFor(() => document.querySelector('.tb-detail') === null, 'DSH-9 drawer closed')
  }

  // ---- DSH-30：主任务一键批准（级联迁移 backlog 后代 → 待认领：按钮文案 / cascade 参数 / skipped toast）----
  {
    // 主任务 DSH-C0：backlog，2 个 backlog 子任务（DSH-C1/C2）+ 1 个 todo 子任务（DSH-C3）
    const cardC0 = all('.tb-card').find((el) => el.textContent.includes('DSH-C0'))
    click(cardC0)
    await waitFor(() => text('.tb-dh').includes('DSH-C0 · 版本'), 'DSH-C0 drawer')
    const cascadeBtn = () => all('.tb-act button').find((b) => b.textContent.includes('一键批准'))
    await waitFor(() => cascadeBtn() !== undefined, 'cascade approve button')
    check('DSH-30 按钮：backlog 主任务有 backlog 后代时文案含子任务数（一键批准 → 待认领（含 2 个子任务））',
      cascadeBtn().textContent === '一键批准 → 待认领（含 2 个子任务）')
    check('DSH-30 按钮：N 只数 backlog 后代（todo 子任务 DSH-C3 不计入）', !cascadeBtn().textContent.includes('3 个子任务'))
    // 清掉历史 toast 再点击，断言不会吃到旧节点
    all('.tb-toast').forEach((el) => el.remove())
    click(cascadeBtn())
    await waitFor(() => rpc('taskboard.task.transition').some((c) => c.args.cascade === true), 'cascade transition rpc')
    const cascCall = rpc('taskboard.task.transition').find((c) => c.args.cascade === true)
    check('DSH-30 调用：approve 携带 cascade:true（CAS 版本 + taskId 正确）',
      cascCall.args.action === 'approve' && cascCall.args.taskId === 'task-c0' && typeof cascCall.args.version === 'number')
    await waitFor(() => document.querySelector('.tb-toast') !== null, 'skipped toast')
    const toastText = all('.tb-toast').map((el) => el.textContent).join('|')
    check('DSH-30 toast：skipped 非空列出跳过任务（已批准 3 个，跳过 1 个（非草稿状态）：DSH-C3）',
      toastText.includes('已批准 3 个') && toastText.includes('跳过 1 个') && toastText.includes('非草稿状态') && toastText.includes('DSH-C3'))
    // 无后代主任务（DSH-7）：按钮与调用同现状（原「批准 → 待认领」，不带 cascade 键）
    click(all('.tb-card').find((el) => el.textContent.includes('DSH-7')))
    await waitFor(() => text('.tb-dh').includes('DSH-7 · 版本'), 'DSH-7 drawer')
    const plainBtn = all('.tb-act button').find((b) => b.textContent === '批准 → 待认领')
    check('DSH-30 按钮：无后代 backlog 任务保持原「批准 → 待认领」', plainBtn !== undefined)
    const plainCount0 = rpc('taskboard.task.transition').length
    click(plainBtn)
    await waitFor(() => rpc('taskboard.task.transition').length > plainCount0, 'plain approve rpc')
    const plainCall = rpc('taskboard.task.transition')[rpc('taskboard.task.transition').length - 1]
    check('DSH-30 调用：无后代任务的 approve 不携带 cascade 键（args 与现状完全一致）',
      plainCall.args.taskId === 'task-7' && plainCall.args.action === 'approve' && !('cascade' in plainCall.args))
    pressEscape()
    await waitFor(() => document.querySelector('.tb-detail') === null, 'DSH-7 drawer closed')
  }

  // ---- DSH-40：一键批准容量提示（级联批准的待认领数 > maxConcurrent 时 toast 追加并发上限提醒）----
  {
    // 前置：DSH-28 段把并发上限改到了 5，先经头部选择器（真实 automation.set 流程）调回 2，
    // 使 DSH-C0 级联批准的待认领数 3（主任务 1 + backlog 后代 2）> 2 = 容量不足
    click(concTrigger())
    await waitFor(() => concSpan().querySelectorAll('.tb-dd-o').length === 8, 'dsh40 options open (to 2)')
    click([...concSpan().querySelectorAll('.tb-dd-o')].find((o) => o.textContent === '2'))
    await waitFor(() => concTrigger().textContent.trim() === '2', 'dsh40 mc=2 echoed')
    check('DSH-40 前置：并发上限经选择器调回 2（待认领数 3 将超容量）', concTrigger().textContent.trim() === '2')
    // 容量不足：一键批准 → toast 在既有 skipped 文案后追加「当前并发上限 2 …「并行 2」调高」
    click(all('.tb-card').find((el) => el.textContent.includes('DSH-C0')))
    await waitFor(() => text('.tb-dh').includes('DSH-C0 · 版本'), 'DSH-C0 drawer (dsh40 low capacity)')
    all('.tb-toast').forEach((el) => el.remove())
    click(all('.tb-act button').find((b) => b.textContent.includes('一键批准')))
    await waitFor(() => document.querySelector('.tb-toast') !== null, 'dsh40 capacity toast')
    const capToast = all('.tb-toast').map((el) => el.textContent).join('|')
    check('DSH-40 容量不足：toast 含「并发上限」提示与数值（当前并发上限 2，逐个派发）',
      capToast.includes('当前并发上限 2') && capToast.includes('并行任务将逐个派发'))
    check('DSH-40 容量不足：提示含看板头部「并行 2」调高指引', capToast.includes('「并行 2」调高'))
    check('DSH-40 容量不足：既有 skipped 文案保留（追加而非替换）',
      capToast.includes('已批准 3 个') && capToast.includes('跳过 1 个') && capToast.includes('DSH-C3'))
    pressEscape()
    await waitFor(() => document.querySelector('.tb-detail') === null, 'DSH-C0 drawer closed (dsh40 low capacity)')
    // 容量足够：上限调到 8 → 待认领数 3 ≤ 8 → toast 文案不变（无并发上限提示）
    click(concTrigger())
    await waitFor(() => concSpan().querySelectorAll('.tb-dd-o').length === 8, 'dsh40 options open (to 8)')
    click([...concSpan().querySelectorAll('.tb-dd-o')].find((o) => o.textContent === '8'))
    await waitFor(() => concTrigger().textContent.trim() === '8', 'dsh40 mc=8 echoed')
    click(all('.tb-card').find((el) => el.textContent.includes('DSH-C0')))
    await waitFor(() => text('.tb-dh').includes('DSH-C0 · 版本'), 'DSH-C0 drawer (dsh40 enough capacity)')
    all('.tb-toast').forEach((el) => el.remove())
    click(all('.tb-act button').find((b) => b.textContent.includes('一键批准')))
    await waitFor(() => document.querySelector('.tb-toast') !== null, 'dsh40 enough-capacity toast')
    const okToast = all('.tb-toast').map((el) => el.textContent).join('|')
    check('DSH-40 容量足够：toast 无并发上限提示（文案与现状一致）', !okToast.includes('并发上限'))
    check('DSH-40 容量足够：既有 skipped 文案照常', okToast.includes('已批准 3 个') && okToast.includes('跳过 1 个'))
    pressEscape()
    await waitFor(() => document.querySelector('.tb-detail') === null, 'DSH-C0 drawer closed (dsh40 enough capacity)')
    // automation 缺字段：模拟旧 host 响应缺 maxConcurrent → 配置不可用 → 不提示且批准照常
    automationState.omitMaxConcurrent = true
    // 开关往返强制按 set 响应刷新 automation 状态（响应同样缺字段 → 配置不可用），上限按 1 兜底显示
    click(all('.tb-head button').find((b) => b.textContent.includes('自动派工')))
    await waitFor(() => concTrigger().disabled === true, 'dsh40 missing mc: automation off')
    click(all('.tb-head button').find((b) => b.textContent.includes('自动派工')))
    await waitFor(() => concTrigger().disabled === false, 'dsh40 missing mc: automation on')
    check('DSH-40 缺字段：maxConcurrent 缺省按 1 兜底显示，但配置视为不可用', concTrigger().textContent.trim() === '1')
    click(all('.tb-card').find((el) => el.textContent.includes('DSH-C0')))
    await waitFor(() => text('.tb-dh').includes('DSH-C0 · 版本'), 'DSH-C0 drawer (dsh40 missing mc)')
    all('.tb-toast').forEach((el) => el.remove())
    const missCount0 = rpc('taskboard.task.transition').length
    click(all('.tb-act button').find((b) => b.textContent.includes('一键批准')))
    await waitFor(() => rpc('taskboard.task.transition').length > missCount0, 'dsh40 missing mc approve rpc')
    const missCall = rpc('taskboard.task.transition')[rpc('taskboard.task.transition').length - 1]
    check('DSH-40 缺字段：批准照常携带 cascade:true（动作不受影响）',
      missCall.args.action === 'approve' && missCall.args.taskId === 'task-c0' && missCall.args.cascade === true)
    await waitFor(() => document.querySelector('.tb-toast') !== null, 'dsh40 missing mc toast')
    const missToast = all('.tb-toast').map((el) => el.textContent).join('|')
    check('DSH-40 缺字段：toast 不含并发上限提示（静默跳过）', !missToast.includes('并发上限'))
    check('DSH-40 缺字段：既有 skipped 文案照常', missToast.includes('已批准 3 个') && missToast.includes('DSH-C3'))
    pressEscape()
    await waitFor(() => document.querySelector('.tb-detail') === null, 'DSH-C0 drawer closed (dsh40 missing mc)')
    automationState.omitMaxConcurrent = false
  }

  // ---- DSH-42：批量操作按钮（一键取消/重开/验收——批量文案 / cascade 调用 / 动作名 toast / 现状兜底）----
  {
    // 一键取消：DSH-C0 的后代 C1(backlog)/C2(backlog)/C3(todo) 全部 ∈ cancel.from → 计数 3
    click(all('.tb-card').find((el) => el.textContent.includes('DSH-C0 · v')))
    await waitFor(() => text('.tb-dh').includes('DSH-C0 · 版本'), 'DSH-C0 drawer (dsh42)')
    const cancelBtn = () => all('.tb-act button').find((b) => b.textContent.includes('一键取消'))
    await waitFor(() => cancelBtn() !== undefined, 'batch cancel button')
    check('DSH-42 按钮：cancel 有 3 个可取消后代时文案含计数（一键取消（含 3 个子任务））',
      cancelBtn().textContent === '一键取消（含 3 个子任务）')
    check('DSH-42 按钮：approve 批量文案不回归（一键批准 → 待认领（含 2 个子任务））',
      all('.tb-act button').find((b) => b.textContent.includes('一键批准'))?.textContent === '一键批准 → 待认领（含 2 个子任务）')
    all('.tb-toast').forEach((el) => el.remove())
    const transCountC = rpc('taskboard.task.transition').length
    click(cancelBtn())
    await waitFor(() => rpc('taskboard.task.transition').length > transCountC, 'batch cancel rpc')
    const cancelCall = rpc('taskboard.task.transition')[rpc('taskboard.task.transition').length - 1]
    check('DSH-42 调用：cancel 携带 cascade:true（CAS 版本 + taskId 正确）',
      cancelCall.args.action === 'cancel' && cancelCall.args.taskId === 'task-c0' && cancelCall.args.cascade === true)
    await waitFor(() => document.querySelector('.tb-toast') !== null, 'batch cancel toast')
    const cancelToast = all('.tb-toast').map((el) => el.textContent).join('|')
    check('DSH-42 toast：skipped 文案含动作名（已取消 3 个）与跳过明细（状态不符：DSH-C3）',
      cancelToast.includes('已取消 3 个') && cancelToast.includes('跳过 1 个')
      && cancelToast.includes('状态不符') && cancelToast.includes('DSH-C3'))
    pressEscape()
    await waitFor(() => document.querySelector('.tb-detail') === null, 'DSH-C0 drawer closed (dsh42)')

    // 一键重开：DSH-R0（canceled）的后代 R1/R2（canceled）∈ reopen.from → 计数 2（todo 子任务 R3 不计入）
    click(all('.tb-card').find((el) => el.textContent.includes('DSH-R0 · v')))
    await waitFor(() => text('.tb-dh').includes('DSH-R0 · 版本'), 'DSH-R0 drawer (dsh42)')
    const reopenBtn = () => all('.tb-act button').find((b) => b.textContent.includes('一键重开'))
    await waitFor(() => reopenBtn() !== undefined, 'batch reopen button')
    check('DSH-42 按钮：reopen 有 2 个可重开后代时文案含计数（一键重开（含 2 个子任务））',
      reopenBtn().textContent === '一键重开（含 2 个子任务）')
    all('.tb-toast').forEach((el) => el.remove())
    const transCountR = rpc('taskboard.task.transition').length
    click(reopenBtn())
    await waitFor(() => rpc('taskboard.task.transition').length > transCountR, 'batch reopen rpc')
    const reopenCall = rpc('taskboard.task.transition')[rpc('taskboard.task.transition').length - 1]
    check('DSH-42 调用：reopen 携带 cascade:true（taskId 正确）',
      reopenCall.args.action === 'reopen' && reopenCall.args.taskId === 'task-r0' && reopenCall.args.cascade === true)
    await waitFor(() => document.querySelector('.tb-toast') !== null, 'batch reopen toast')
    check('DSH-42 toast：reopen 文案含动作名（已重开）', all('.tb-toast').some((el) => el.textContent.includes('已重开')))
    pressEscape()
    await waitFor(() => document.querySelector('.tb-detail') === null, 'DSH-R0 drawer closed (dsh42)')

    // 一键验收：DSH-A0（in_review）的后代 A1（in_review）∈ accept.from → 计数 1（todo 子任务 A2 不计入）
    click(all('.tb-card').find((el) => el.textContent.includes('DSH-A0 · v')))
    await waitFor(() => text('.tb-dh').includes('DSH-A0 · 版本'), 'DSH-A0 drawer (dsh42)')
    const acceptBtn = () => all('.tb-act button').find((b) => b.textContent.includes('一键验收'))
    await waitFor(() => acceptBtn() !== undefined, 'batch accept button')
    check('DSH-42 按钮：accept 有可验收后代时文案含计数（一键验收（含 1 个子任务））',
      acceptBtn().textContent === '一键验收（含 1 个子任务）')
    all('.tb-toast').forEach((el) => el.remove())
    const transCountA = rpc('taskboard.task.transition').length
    click(acceptBtn())
    await waitFor(() => rpc('taskboard.task.transition').length > transCountA, 'batch accept rpc')
    const acceptCall = rpc('taskboard.task.transition')[rpc('taskboard.task.transition').length - 1]
    check('DSH-42 调用：accept 携带 cascade:true（taskId 正确）',
      acceptCall.args.action === 'accept' && acceptCall.args.taskId === 'task-a0' && acceptCall.args.cascade === true)
    await waitFor(() => document.querySelector('.tb-toast') !== null, 'batch accept toast')
    check('DSH-42 toast：accept 文案含动作名（已验收）', all('.tb-toast').some((el) => el.textContent.includes('已验收')))
    pressEscape()
    await waitFor(() => document.querySelector('.tb-detail') === null, 'DSH-A0 drawer closed (dsh42)')

    // 无可迁移后代：DSH-7（backlog 无后代）的 cancel 按钮与调用同现状（原「取消任务」，无 cascade 键）
    click(all('.tb-card').find((el) => el.textContent.includes('DSH-7 · v')))
    await waitFor(() => text('.tb-dh').includes('DSH-7 · 版本'), 'DSH-7 drawer (dsh42)')
    const plainCancel = all('.tb-act button').find((b) => b.textContent === '取消任务')
    check('DSH-42 按钮：无可迁移后代的 cancel 保持原「取消任务」文案', plainCancel !== undefined)
    const transCountP = rpc('taskboard.task.transition').length
    click(plainCancel)
    await waitFor(() => rpc('taskboard.task.transition').length > transCountP, 'plain cancel rpc')
    const plainCancelCall = rpc('taskboard.task.transition')[rpc('taskboard.task.transition').length - 1]
    check('DSH-42 调用：无可迁移后代的 cancel 不携带 cascade 键（args 与现状一致）',
      plainCancelCall.args.action === 'cancel' && plainCancelCall.args.taskId === 'task-7'
      && !('cascade' in plainCancelCall.args))
    pressEscape()
    await waitFor(() => document.querySelector('.tb-detail') === null, 'DSH-7 drawer closed (dsh42)')
  }

  // ---- DSH-43：整链行为证据（client 环节）——maxConcurrent=1 + 主任务一键批准含 2 个并行子任务：
  // 批准照常成功（cascade:true，容量不足绝不阻塞批准），toast 含容量告警（当前并发上限 1 /
  // 并行任务将逐个派发 /「并行 1」调高）。host 侧的批准级联与容量 1 调度行为由 memtest.host.cjs
  // 的 DSH-43 段断言（真实 domain + 真实调度器），两半拼出全链路证据。----
  {
    // 经头部选择器真实流程把并发上限调到 1（DSH-40 段结束时为 8）
    click(concTrigger())
    await waitFor(() => concSpan().querySelectorAll('.tb-dd-o').length === 8, 'dsh43 options open (to 1)')
    click([...concSpan().querySelectorAll('.tb-dd-o')].find((o) => o.textContent === '1'))
    await waitFor(() => concTrigger().textContent.trim() === '1', 'dsh43 mc=1 echoed')
    check('DSH-43 前置：并发上限经头部选择器调到 1（待认领数 3 将超容量）', concTrigger().textContent.trim() === '1')
    click(all('.tb-card').find((el) => el.textContent.includes('DSH-C0 · v')))
    await waitFor(() => text('.tb-dh').includes('DSH-C0 · 版本'), 'DSH-C0 drawer (dsh43)')
    const chainApprove = () => all('.tb-act button').find((b) => b.textContent.includes('一键批准'))
    await waitFor(() => chainApprove() !== undefined, 'dsh43 batch approve button')
    all('.tb-toast').forEach((el) => el.remove())
    const chainCount0 = rpc('taskboard.task.transition').length
    click(chainApprove())
    await waitFor(() => rpc('taskboard.task.transition').length > chainCount0, 'dsh43 approve rpc')
    const chainCall = rpc('taskboard.task.transition')[rpc('taskboard.task.transition').length - 1]
    check('DSH-43 批准成功：一键批准照常携带 cascade:true（容量不足不阻塞批准）',
      chainCall.args.action === 'approve' && chainCall.args.taskId === 'task-c0' && chainCall.args.cascade === true)
    await waitFor(() => document.querySelector('.tb-toast') !== null, 'dsh43 capacity toast')
    const chainToast = all('.tb-toast').map((el) => el.textContent).join('|')
    check('DSH-43 容量告警：toast 含「当前并发上限 1」与「并行任务将逐个派发」提醒',
      chainToast.includes('当前并发上限 1') && chainToast.includes('并行任务将逐个派发'))
    check('DSH-43 容量告警：toast 含「并行 1」调高指引且既有批准文案保留（追加而非替换）',
      chainToast.includes('「并行 1」调高') && chainToast.includes('已批准 3 个'))
    pressEscape()
    await waitFor(() => document.querySelector('.tb-detail') === null, 'DSH-C0 drawer closed (dsh43)')
  }

  // ---- DSH-50：验收权可见化（徽标三组合 / 放权收回全链路 / 待助手验收提示 / 卡片轻角标 / 旧 host 防御）----
  {
    // 卡片轻角标（无需开抽屉）：放权任务卡片出现「🤝 助手验收」，未放权任务不出现
    const cardP0 = all('.tb-card').find((el) => el.textContent.includes('DSH-P0 · v'))
    const card1 = all('.tb-card').find((el) => el.textContent.includes('DSH-1 · v'))
    check('DSH-50 卡片：放权任务（DSH-P0）卡片含「🤝 助手验收」角标',
      cardP0 !== undefined && cardP0.textContent.includes('🤝 助手验收'))
    check('DSH-50 卡片：未放权任务（DSH-1）卡片无助手角标',
      card1 !== undefined && !card1.textContent.includes('助手验收'))
    // DSH-46 聚合核对修正：in_review 角标按验收人分流——放权卡片「待规划助手验收」（与抽屉提示行
    // 同文案、不再与「🤝 助手验收」自相矛盾），未放权 in_review 卡片保持「等待人工验收」
    const cardP3 = all('.tb-card').find((el) => el.textContent.includes('DSH-P3 · v'))
    const cardA0 = all('.tb-card').find((el) => el.textContent.includes('DSH-A0 · v'))
    check('DSH-50 卡片：in_review 放权任务（DSH-P3）角标「待规划助手验收」且无「等待人工验收」',
      cardP3 !== undefined && cardP3.textContent.includes('待规划助手验收')
      && !cardP3.textContent.includes('等待人工验收'))
    check('DSH-50 卡片：in_review 未放权任务（DSH-A0）角标保持「等待人工验收」',
      cardA0 !== undefined && cardA0.textContent.includes('等待人工验收')
      && !cardA0.textContent.includes('待规划助手验收'))

    // 徽标组合 a（防御降级）：DSH-1 无 effectiveAcceptanceBy/inheritedFrom 字段（旧 host 响应形状）
    // → 按 human 降级显示「验收：人类」，抽屉照常渲染不崩溃
    click(all('.tb-card').find((el) => el.textContent.includes('DSH-1 · v')))
    await waitFor(() => text('.tb-dh').includes('DSH-1 · 版本'), 'DSH-1 drawer (dsh50)')
    check('DSH-50 防御：旧 host 响应缺放权字段不崩溃，徽标降级「验收：人类」', text('.tb-dh').includes('验收：人类'))
    check('DSH-50 防御：缺字段抽屉照常渲染（未放权态显示「放权给规划助手验收」按钮）',
      all('.tb-act button').some((b) => b.textContent === '放权给规划助手验收'))
    check('DSH-50 防御：缺字段无「继承自」文案与助手提示行',
      !text('.tb-dh').includes('继承自') && document.querySelector('.tb-acchint') === null)
    pressEscape()
    await waitFor(() => document.querySelector('.tb-detail') === null, 'DSH-1 drawer closed (dsh50)')

    // 徽标组合 b（显式放权）：planner + inheritedFrom=null →「验收：规划助手」（不标「继承自」）
    click(all('.tb-card').find((el) => el.textContent.includes('DSH-P0 · v')))
    await waitFor(() => text('.tb-dh').includes('DSH-P0 · 版本'), 'DSH-P0 drawer (dsh50)')
    check('DSH-50 徽标：显式放权显示「验收：规划助手」', text('.tb-dh').includes('验收：规划助手'))
    check('DSH-50 徽标：无继承来源时不标「继承自」', !text('.tb-dh').includes('继承自'))
    check('DSH-50 按钮：放权任务显示「收回验收权」', all('.tb-act button').some((b) => b.textContent === '收回验收权'))
    pressEscape()
    await waitFor(() => document.querySelector('.tb-detail') === null, 'DSH-P0 drawer closed (dsh50)')

    // 徽标组合 c（继承放权）：planner + inheritedFrom 指向主任务 →「验收：规划助手（继承自 DSH-P0）」
    click(all('.tb-card').find((el) => el.textContent.includes('DSH-P1 · v')))
    await waitFor(() => text('.tb-dh').includes('DSH-P1 · 版本'), 'DSH-P1 drawer (dsh50)')
    check('DSH-50 徽标：继承放权显示「验收：规划助手（继承自 DSH-P0）」',
      text('.tb-dh').includes('验收：规划助手（继承自 DSH-P0）'))
    pressEscape()
    await waitFor(() => document.querySelector('.tb-detail') === null, 'DSH-P1 drawer closed (dsh50)')

    // 放权/收回全链路：DSH-P2（todo 根任务，无放权字段 = 默认人类验收，v1）
    click(all('.tb-card').find((el) => el.textContent.includes('DSH-P2 · v')))
    await waitFor(() => text('.tb-dh').includes('DSH-P2 · 版本'), 'DSH-P2 drawer (dsh50)')
    const grantBtn = () => all('.tb-act button').find((b) => b.textContent === '放权给规划助手验收')
    const revokeBtn = () => all('.tb-act button').find((b) => b.textContent === '收回验收权')
    check('DSH-50 按钮：未放权任务显示「放权给规划助手验收」', grantBtn() !== undefined)
    // CAS 过期演练：直接把 fixture 推到 v6（模拟他处已修改），客户端仍持 v1 调用 → TASK_STALE_VERSION
    tasks.find((x) => x.id === 'task-p2').version = 6
    all('.tb-toast').forEach((el) => el.remove())
    const accCount0 = rpc('taskboard.task.acceptance').length
    click(grantBtn())
    await waitFor(() => rpc('taskboard.task.acceptance').length > accCount0, 'dsh50 stale rpc')
    const staleCall = rpc('taskboard.task.acceptance')[rpc('taskboard.task.acceptance').length - 1]
    check('DSH-50 调用：放权携带 taskId/acceptanceBy/version（planner + 客户端当前版本 1）',
      staleCall.args.taskId === 'task-p2' && staleCall.args.acceptanceBy === 'planner' && staleCall.args.version === 1)
    await waitFor(() => text('.tb-err').includes('版本过期'), 'dsh50 stale error shown')
    check('DSH-50 CAS：TASK_STALE_VERSION 走既有顶栏错误就地显示（.tb-err 含「版本过期」）',
      text('.tb-err').includes('版本过期'))
    // 错误路径同样触发 bump 重取详情：抽屉版本跟随 fixture 到 v6，按钮保持放权态
    await waitFor(() => text('.tb-dh').includes('DSH-P2 · 版本 v6'), 'dsh50 drawer refreshed to v6')
    check('DSH-50 CAS：报错后详情随 bump 刷新（版本 v6），未放权态不被破坏',
      grantBtn() !== undefined && text('.tb-dh').includes('验收：人类'))

    // 用刷新后的版本放权成功 → toast「已放权」+ 详情刷新（v7、徽标转规划助手、按钮转收回）
    all('.tb-toast').forEach((el) => el.remove())
    const accCount1 = rpc('taskboard.task.acceptance').length
    click(grantBtn())
    await waitFor(() => rpc('taskboard.task.acceptance').length > accCount1, 'dsh50 grant rpc')
    const grantCall = rpc('taskboard.task.acceptance')[rpc('taskboard.task.acceptance').length - 1]
    check('DSH-50 调用：重试放权携带刷新后的 version 6（CAS 命中）',
      grantCall.args.taskId === 'task-p2' && grantCall.args.acceptanceBy === 'planner' && grantCall.args.version === 6)
    await waitFor(() => all('.tb-toast').some((el) => el.textContent.includes('已放权')), 'dsh50 grant toast')
    check('DSH-50 toast：放权成功出现「已放权」', all('.tb-toast').some((el) => el.textContent.includes('已放权')))
    await waitFor(() => text('.tb-dh').includes('DSH-P2 · 版本 v7'), 'dsh50 drawer refreshed to v7')
    check('DSH-50 刷新：放权后详情刷新含新版本 v7 且徽标转「验收：规划助手」',
      text('.tb-dh').includes('DSH-P2 · 版本 v7') && text('.tb-dh').includes('验收：规划助手'))
    check('DSH-50 按钮：放权后按钮转「收回验收权」', revokeBtn() !== undefined)

    // 收回 → toast「已收回」+ 详情刷新（徽标回「验收：人类」、按钮转回放权）
    all('.tb-toast').forEach((el) => el.remove())
    const accCount2 = rpc('taskboard.task.acceptance').length
    click(revokeBtn())
    await waitFor(() => rpc('taskboard.task.acceptance').length > accCount2, 'dsh50 revoke rpc')
    const revokeCall = rpc('taskboard.task.acceptance')[rpc('taskboard.task.acceptance').length - 1]
    check('DSH-50 调用：收回携带 acceptanceBy=human 与最新 version 7',
      revokeCall.args.taskId === 'task-p2' && revokeCall.args.acceptanceBy === 'human' && revokeCall.args.version === 7)
    await waitFor(() => all('.tb-toast').some((el) => el.textContent.includes('已收回')), 'dsh50 revoke toast')
    check('DSH-50 toast：收回成功出现「已收回」', all('.tb-toast').some((el) => el.textContent.includes('已收回')))
    await waitFor(() => text('.tb-dh').includes('DSH-P2 · 版本 v8'), 'dsh50 drawer refreshed to v8')
    check('DSH-50 刷新：收回后徽标回「验收：人类」、按钮转回「放权给规划助手验收」',
      text('.tb-dh').includes('验收：人类') && grantBtn() !== undefined)
    pressEscape()
    await waitFor(() => document.querySelector('.tb-detail') === null, 'DSH-P2 drawer closed (dsh50)')

    // 待助手验收提示：in_review + 放权（DSH-P3）→ 提示行出现，人类验收按钮不隐藏不降级
    click(all('.tb-card').find((el) => el.textContent.includes('DSH-P3 · v')))
    await waitFor(() => text('.tb-dh').includes('DSH-P3 · 版本'), 'DSH-P3 drawer (dsh50)')
    check('DSH-50 提示：in_review 且放权显示「待规划助手验收（你仍可亲自验收）」',
      text('.tb-acchint') === '待规划助手验收（你仍可亲自验收）')
    check('DSH-50 提示：人类验收按钮仍在（验收通过 → 已完成 / 退回 → 待认领）',
      all('.tb-act button').some((b) => b.textContent === '验收通过 → 已完成')
      && all('.tb-act button').some((b) => b.textContent === '退回 → 待认领'))
    pressEscape()
    await waitFor(() => document.querySelector('.tb-detail') === null, 'DSH-P3 drawer closed (dsh50)')

    // 对照：in_review + 未放权（DSH-6，旧 host 形状）→ 无提示行
    click(all('.tb-card').find((el) => el.textContent.includes('DSH-6 · v')))
    await waitFor(() => text('.tb-dh').includes('DSH-6 · 版本'), 'DSH-6 drawer (dsh50)')
    check('DSH-50 提示：in_review 未放权不显示助手验收提示行', document.querySelector('.tb-acchint') === null)
    pressEscape()
    await waitFor(() => document.querySelector('.tb-detail') === null, 'DSH-6 drawer closed (dsh50)')
  }

  // ---- DSH-45：规划助手模型配置（模型 + Max 推理等级，项目级；host 数据侧见 memtest.host.cjs 的 DSH-45 段）----
  {
    /** 重挂面板（切 tab）触发 chat.models 重拉： scenarios 间切换 mock 状态后用它刷新视图 */
    async function reopenChat45() {
      click(leftTab('分类'))
      await waitFor(() => document.querySelector('.tbcc') === null, 'dsh45 chat closed for remount')
      click(leftTab('助手'))
      await waitFor(() => document.querySelector('.tbcc') !== null, 'dsh45 chat reopened')
    }
    const modelSel = () => document.querySelector('.tbcc-modelSel')
    const effortSel = () => document.querySelector('.tbcc-effortSel')
    const modelRo = () => document.querySelector('.tbcc-modelRo')

    // 0) 重置 mock 状态（先前块/场景可能改写过）
    chatModelState.mode = 'ok'
    chatModelState.custom = false
    chatModelState.effective = null
    await reopenChat45()
    await waitFor(() => modelSel() !== null, 'dsh45 model selector rendered')

    // 1) 默认态：跟随主机选中 + optgroup 分组 + 无等级选择器
    check('DSH-45 头部：模型选择器渲染且首项「跟随主机（默认）」选中', modelSel() !== null
      && modelSel().value === '' && modelSel().querySelectorAll('option')[0].textContent === '跟随主机（默认）')
    check('DSH-45 头部：目录按 provider 分组（optgroup × 2，组内模型齐全）',
      [...modelSel().querySelectorAll('optgroup')].map((g) => g.label).join(',') === 'Provider A,Provider B'
      && modelSel().querySelectorAll('optgroup')[0].querySelectorAll('option').length === 2)
    check('DSH-45 头部：跟随主机时无等级选择器（隐藏）', effortSel() === null)

    // 2) 选带档位模型 → setmodel 带 provider/model + 默认档位（defaultEffort）→ 等级选择器出现
    const smBase = rpc('chat.setmodel').length
    const effOption = [...modelSel().querySelectorAll('option')].find((o) => o.textContent === 'Efforts 模型')
    modelSel().value = effOption.value
    modelSel().dispatchEvent(new Event('change', { bubbles: true }))
    await waitFor(() => rpc('chat.setmodel').length === smBase + 1, 'dsh45 setmodel rpc (efforts model)')
    const smCall = rpc('chat.setmodel')[smBase]
    check('DSH-45 调用：选带档位模型携带 provider/model + 默认档位 defaultEffort（max）',
      smCall.args.projectId === 'ws-1' && smCall.args.provider === 'prov-a' && smCall.args.model === 'model-efforts'
      && smCall.args.reasoningEffort === 'max')
    await waitFor(() => effortSel() !== null, 'dsh45 effort selector appears')
    check('DSH-45 头部：带档位模型出现等级选择器且默认回显 defaultEffort',
      effortSel() !== null && effortSel().value === 'max' && effortSel().querySelectorAll('option').length === 2)

    // 3) 改档位 → setmodel 沿用当前 provider/model 只换 effort
    const smBase2 = rpc('chat.setmodel').length
    effortSel().value = 'low'
    effortSel().dispatchEvent(new Event('change', { bubbles: true }))
    await waitFor(() => rpc('chat.setmodel').length === smBase2 + 1, 'dsh45 setmodel rpc (effort change)')
    const smCall2 = rpc('chat.setmodel')[smBase2]
    check('DSH-45 调用：改档位沿用当前 provider/model 且携带新 effort（low）',
      smCall2.args.provider === 'prov-a' && smCall2.args.model === 'model-efforts' && smCall2.args.reasoningEffort === 'low')
    await waitFor(() => effortSel() !== null && effortSel().value === 'low', 'dsh45 effort value updated')

    // 4) 选无档位模型 → setmodel 不带 reasoningEffort 键（官方清除语义）→ 等级选择器隐藏
    const plainOption = [...modelSel().querySelectorAll('option')].find((o) => o.textContent === 'Plain 模型')
    modelSel().value = plainOption.value
    modelSel().dispatchEvent(new Event('change', { bubbles: true }))
    await waitFor(() => effortSel() === null, 'dsh45 effort selector hidden for plain model')
    const smCall3 = rpc('chat.setmodel')[rpc('chat.setmodel').length - 1]
    check('DSH-45 调用：选无档位模型不带 reasoningEffort 键（旧 effort 清除）',
      smCall3.args.provider === 'prov-a' && smCall3.args.model === 'model-plain' && !('reasoningEffort' in smCall3.args))

    // 5) 跟随主机 → 清除调用不传 provider → 恢复默认态
    const smBase4 = rpc('chat.setmodel').length
    modelSel().value = ''
    modelSel().dispatchEvent(new Event('change', { bubbles: true }))
    await waitFor(() => rpc('chat.setmodel').length === smBase4 + 1, 'dsh45 setmodel rpc (follow host)')
    const smCall4 = rpc('chat.setmodel')[smBase4]
    check('DSH-45 调用：跟随主机恢复默认（仅 projectId，不传 provider/model/effort）',
      smCall4.args.projectId === 'ws-1' && !('provider' in smCall4.args) && !('model' in smCall4.args)
      && !('reasoningEffort' in smCall4.args))
    await waitFor(() => modelSel().value === '' && effortSel() === null, 'dsh45 back to default state')
    check('DSH-45 头部：「跟随主机」项恢复默认态（首项选中、无等级选择器）',
      modelSel().value === '' && effortSel() === null)

    // 6) 目录外自定义选择：catalog membership 是 advisory，照官方口径回显实际值
    chatModelState.custom = true
    chatModelState.effective = { provider: 'out-cat', model: 'ghost-model', reasoningEffort: 'max' }
    await reopenChat45()
    await waitFor(() => modelSel() !== null && modelSel().value !== '', 'dsh45 custom echo rendered')
    check('DSH-45 回显：目录外自定义选择照实回显（合成 option「out-cat / ghost-model」选中）',
      modelSel() !== null && [...modelSel().querySelectorAll('option')]
        .some((o) => o.textContent === 'out-cat / ghost-model' && o.selected))

    // 7) 目录不可用（groups 空 + failures 非空）：只读文本回显生效选择 + 失败提示 title，不崩溃
    chatModelState.mode = 'failures'
    await reopenChat45()
    await waitFor(() => modelRo() !== null, 'dsh45 readonly degraded rendered')
    check('DSH-45 降级：目录不可用时只读回显生效选择 + title 含失败原因',
      modelRo() !== null && modelRo().textContent.includes('out-cat / ghost-model')
      && (modelRo().title || '').includes('catalog boom') && modelSel() === null)

    // 8) llm 缺失（groups/failures 全空）：只读降级显示「跟随主机」，不崩溃
    chatModelState.mode = 'nollm'
    chatModelState.custom = false
    chatModelState.effective = null
    await reopenChat45()
    await waitFor(() => modelRo() !== null, 'dsh45 readonly rendered for nollm')
    check('DSH-45 降级：llm 缺失时只读显示「跟随主机」且不崩溃',
      modelRo() !== null && modelRo().textContent.includes('跟随主机') && modelSel() === null)

    click(leftTab('分类'))
    await waitFor(() => document.querySelector('.tbcc') === null, 'dsh45 chat closed at end')
  }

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
