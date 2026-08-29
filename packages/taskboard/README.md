# AIDO（爱做）· AI 任务清单

`@vlln/dsh-plugin-taskboard` —— 给 AI 的任务列表管理器（DSH-taskboard 复刻改造版，静态 bundle 插件）：
AI 像人类用待办清单一样，在这里看板领任务、干活、交验收，人类保留验收权威。

## 命名（DSH-12）

- **展示名**：**AIDO**（英文，取自 "AI Do"——AI 领任务动手做）/** 爱做**（中文名，谐音 AIDO）。
  应用于看板头部标题、侧栏入口、Worker 指令开头（`你是 AIDO 自动化 Worker`）与本文档。
- **内部标识保留 taskboard 词干**：包名 `@vlln/dsh-plugin-taskboard`、模型工具名 `taskboard_*`、
  RPC 路由 `/taskboard-rpc`、存储文件 `.dsh/taskboard-dynamic.json`、CSS 前缀 `tb-` 均不变——
  包名是已安装的插件身份（改名需重装 profile），工具名是既有 preset prompt 的调用契约；
  单纯品牌更名没有理由破坏它们。

## 功能

- **工作区即项目**：DSH 工作区注册表里的每个工作区自动成为看板项目，项目名 = 工作区原名，无需手动创建
- **左侧分类栏**：每个工作区可新建/重命名/删除任务分类；分类是**纯过滤器**（不拆分工作区），创建任务时可选已有分类或输入新名称，详情抽屉可随时修改任务分类
- **任务内容管理**（人类专属）：详情抽屉可编辑任务的标题/描述/优先级，可硬删除任务（连同其评论一并清除，删除需二次确认）；两者走 CAS 乐观版本，模型工具刻意不提供
- **Markdown 编辑与查看**（DSH-8）：新建任务/编辑任务的描述与评论输入共用同一套 Markdown 编辑器
  （三轮反馈：输入组件统一，以创建任务的形式为准——行内 编辑/预览 seg + ⛶ 全屏按钮，
  全屏整屏双栏输入 + 头部提交按钮，Ctrl/⌘+Enter 提交、Enter 换行，Esc 只关全屏不关外层弹窗）；
  描述、验收材料、评论展示（AI 回复与人类回复）渲染 Markdown（零依赖自包含解析器，React 元素输出天然转义，
  支持 标题/列表/围栏代码/行内代码/引用/表格/链接（放行 http(s)/mailto 与相对路径，
  `javascript:` 等伪协议按纯文本渲染）/图片/粗斜体/删除线），块右上角 ⛶ 可全屏只读查看
- **AI 回复一律 Markdown**（DSH-12）：`taskboard_comment` / `taskboard_submit_review` /
  `taskboard_block` / `taskboard_release_claim` 的工具描述与自动派工 Worker 指令都明确要求
  用 Markdown 书写（小标题/列表/粗体/表格 + 代码块包命令输出），看板按 Markdown 渲染
- **编辑 = 创建同款全字段**（DSH-12）：编辑任务弹窗补齐 分类 / 执行模式（此前只在详情抽屉能改），
  与新建弹窗字段对齐（初始状态除外——状态迁移走人类权威操作，不进表单）；
  编辑弹窗错误就地显示、提交中防重复、Esc/遮罩取消在提交中忽略
- **完成列折叠**（DSH-12）：done / canceled 列支持折叠——超过 6 个自动折叠成紧凑摘要
  （数量 + 最近一条标题），列头 ▸/▾ 或点摘要手动展开/收起，浮层存续期间记忆手动选择
- **Esc 分层退出**（DSH-12）：一次按键只退一层，从最上层开始——Markdown 查看/编辑器全屏与
  任务弹窗在捕获阶段各自独占 Esc 优先关自己；落到面板层后：面板全屏 → 退出全屏 →
  详情抽屉 → 关抽屉 → 关闭看板浮层（IME 组合中的 Esc 始终忽略）
- **权威分离**：模型只能 claim/comment/submit_review/block/release_claim；approve / accept / return / unblock / cancel / reopen / 编辑 / 删除仅人类在看板可操作
- **看板面板全屏**（DSH-8）：头部 ⛶ 一键铺满视口/还原，全屏时详情抽屉自动加宽，抽屉亦可一键加宽到整幅面板
- **乐观版本并发控制**：所有写入带 `expected_version` CAS，冲突返回 `TASK_STALE_VERSION` 要求重读
- **自动派工**：按工作区开关；每 10s 扫描 todo 任务，自动创建真实 Agent 会话执行
  （**执行模式按需选择**：任务级覆盖 > 项目级默认 > `standard` 兜底，挂载前经 `agentPresets.resolve()`
  校验、不可用回落 standard；**cwd = 任务所属工作区路径**，模型跟随 Host 当前选择），完成后提交人工验收
- **执行模式选择**：可选模式 = `agentPresets.list()` 全集（standard 标准 / code PTC / minimal 极简 /
  cordis 创造 / liangshen 梁神…）；头部「模式」下拉设置**项目默认**，新建任务弹窗与详情抽屉可对单个任务
  **覆盖**（选「跟随项目」即清除覆盖）；任务卡片以 `⚡模式名` 角标显示覆盖
- **模型工具**：`taskboard_list / get / claim / comment / submit_review / block / release_claim`
- **任务关联（DSH-14）**：子任务 ↔ 主任务双向链接（Obsidian 式）——
  - **存储与校验**：任务新增 `parentTaskId`（null = 顶层任务）；关联必须同工作区（项目），
    沿主任务祖先链上溯检测环（`TASK_CYCLE`），自环/挂到自己后代/跨项目一律被拒；host
    `resolveParentId` 是唯一校验点，客户端候选过滤只是体验层防御
  - **看板卡片角标**：子任务显示 `↗主任务编号`，主任务显示 `↳ 子任务×N`
  - **详情抽屉**：头部新增「主任务」下拉（就地改挂/解除关联）；「关联任务」区双向链接——
    `↗ 主任务` 与 `↳ 子任务` 均可点击互跳（反向发现主任务、正向展开子任务），
    `＋ 新建子任务` 以当前任务为主任务打开新建弹窗（主任务固定）
  - **新建/编辑弹窗**：主任务选择字段（编辑时候选排除自身与后代，防成环）
  - **删除不级联**：删除主任务时其子任务自动解除关联（回到顶层），子任务本身保留
  - **模型工具**：`taskboard_list` 新增 `parent_id` 过滤（精确 id/identifier，字面量 `none` = 只看顶层）；
    `taskboard_get` 返回 `parent` / `subtasks` 双向视图，AI 可发现任务上下文；
    关联的写入仍是人类专属（`taskboard.task.update`，模型工具刻意不提供）
- **会话关联**（DSH-10）：
  - **自动分组**：自动派工创建的 Worker 会话按 cwd 挂进 DSH 对应工作区分组（`workspaceRegistry.resolveByPath` →
    `attachSession`），不再显示为「未分组」；插件启动时扫描 `sessionPersistence` 头清单，把历史
    `taskboard-auto-*` 会话按 cwd 一次性回填（attach 幂等，已挂载不产生写入）
  - **标题规则**：Worker 会话创建即用 `sessionTitle.rename` 按任务内容命名为 `<任务编号> <任务标题>`
    （例：`DSH-10 优化会话`；UTF-8 字节安全截断，整体 ≤ 80 字节，对齐 dsh-base `session-title.maxTitleBytes`；
    user 源钉住标题、停用自动生成），不再显示工作组名
  - **打开会话**：任务详情抽屉新增「会话 · 查看会话」入口（认领过即出现）。任务记录最近一次认领会话 id
    （`sessionId`，claim 时写入、交验收后保留）；点击时若会话已删除则 toast 提示，存在则打开该会话并
    关闭看板浮层
- **会话结束可见**（DSH-15）：Worker 会话随回合结束被 dispose，浏览器随即把它从侧栏与清单删除
  （全量 `session.list` 只在重载/重连时拉取），点「查看会话」也会得到「会话不存在」。三层修复：
  - **结束登记 + 基线刷新**：调度器在 Worker dispose 后登记会话 id（`sessionview.noteEnded`，2 分钟
    窗口），`taskboard.automation` 响应携带 `ended` 数组；看板轮询到新结束的会话即调用浏览器
    `sessions.refresh()` 拉全量基线——已结束会话以冷会话身份**立刻回到侧栏工作区分组**，不必重载页面
  - **详情会话行状态**：`taskboard.task` 响应新增 `sessionRunning`，会话行显示「运行中 / 已结束」
  - **查看会话兜底链**：点击「查看会话」先经 `taskboard.session.view` 问询（found/running/openable，
    仅开放任务关联的会话）——运行中或有 cwd 的已结束会话刷新基线后经主界面打开；打不开的
    （历史遗留的无 cwd 会话：核心 `session.list` 永久过滤它们）打开**内置会话回放查看器**
    （`taskboard.session.transcript` 经 `sessionPersistence.inspect` 读持久化事件流，裁剪为
    指令/Worker/工具 三类条目只读展示；面板级弹窗，Esc 独占、一次一层）

## 代码风格（DSH-13 重构）

早期版本是从已验证的动态插件（JS 鸭子类型）1:1 移植的：全部源码带 `@ts-nocheck`，
浏览器 half 用 `React.createElement` 手写元素树。DSH-13 按《代码整洁之道》《重构》完成迁移与重构：

- **TSX 已落地**：浏览器 half 全部改为声明式 JSX（构建链 `esbuild --jsx=automatic` +
  tsconfig `jsx: react-jsx` 本就支持，此前只是没迁移）；所有 `@ts-nocheck` 已移除，
  严格模式类型检查全绿。宿主 ctx、slots 服务按 hello 包同款收敛为最小结构类型面
  （`BoardClientContext` / `SlotsService` / `SessionsFace`）。
- **领域类型打通两端**：`TaskStatus` / `TaskPriority` 联合类型与状态/优先级常量定义在
  host `src/types.ts`，client 直接复用（type-only 导入，零运行时开销）；RPC 返回视图
  （`PublicTask` / `Snapshot` / `TaskDetailData`…）收敛在 `src/client/types.ts`。
- **小函数小组件**（《整洁之道》第 3 章）：407 行的 `App` 拆为
  `BoardColumn`（看板列+折叠）、`TaskCard`（卡片+角标）、`CategorySidebar`（分类栏）、
  `TaskDetail`（详情抽屉）四个职责单一的组件；`App` 只做状态编排与装配。
- **消除重复**（《重构》第 3/6 章）：host 端 4 处复制粘贴的「读任务 + 校验版本」收敛为
  `casTask` 原语；`args.taskId ?? args.task_id` 的双写法读取统一走 `field()`；
  `auto.ts` 深嵌套 promise 链改为扁平 async/await；手写下标循环全部换成
  `find/filter/some/includes`；日期格式化、错误文案提取等收敛到 `client/util.ts`。
- **有意义的命名**：`SZ`/`SO`/`PZ` 更名为 `STATUS_LABELS`/`STATUS_ORDER`/`PRIORITY_LABELS`，
  `Sel` 的 `v/o/cb` props 更名为 `value/options/onChange`；行为与样式类名 1:1 保持。

## 架构

| 半边 | 入口 | 说明 |
| --- | --- | --- |
| Host | `src/index.ts` → `.dsh-plugin/index.js` | 薄入口：按依赖顺序组装各模块 + `ctx.effect` 接线 |
| Client | `src/client/index.tsx` → `.dsh-plugin/client.js` | 薄入口：注入样式 + 注册侧栏入口按钮与全屏看板浮层（slots） |

源码按职责归类（单文件移植版已拆分，行为 1:1）：

| Node half（`src/`） | 职责 |
| --- | --- |
| `types.ts` | host 服务最小类型面 + 任务域实体 + 领域常量（状态表/优先级/人类迁移表） |
| `validate.ts` | 输入校验（带 code 的结构化错误）与 id 生成 |
| `store.ts` | 内存 store + fs 落盘 + 工作区自动同步为项目 + findProject/findTask |
| `domain.ts` | 任务/分类领域操作：CRUD、人类权威迁移、列表过滤、详情 |
| `agent.ts` | agent 侧操作（claim/comment/submit_review/block/release_claim，CAS） |
| `presets.ts` | Agent 模式注册表：缓存 `agentPresets.list()`（5s 节流）、同步校验、Worker 预设解析（resolve 验证 + standard 兜底） |
| `rpc.ts` | `/taskboard-rpc` 前缀路由 + 方法表（回环 + 同源 Origin 双栅栏，1MB 上限） |
| `tools.ts` | 模型工具 plain spec 定义与注册（权威分离，无人类专属操作） |
| `auto.ts` | 自动派工调度器（模式按需选择、cwd = 所属工作区、模型跟随 Host 选择） |
| `sessions.ts` | Worker 会话关联（DSH-10）：标题规则 `buildSessionTitle`、工作区挂载、历史会话回填 |
| `sessionview.ts` | 会话查看层（DSH-15）：存活检测、结束登记、`sessionInfo`/`transcript`（含无 cwd 历史会话回放） |

| Client half（`src/client/`） | 职责 |
| --- | --- |
| `types.ts` | RPC 返回视图与组件 props 类型（`PublicTask`/`Snapshot`/`TaskDetailData`/表单值…） |
| `util.ts` | 展示工具函数（日期格式化 / 错误文案 / 会话 id 截断） |
| `styles.ts` | 自管 `<style>` 标签（全部 `--dsw-alias-*` 设计令牌） |
| `rpc.ts` | `call()`：同源 fetch POST 封装（`RpcError` 带 code，结构化分支） |
| `state.ts` | 品牌常量（AIDO）/ 状态与优先级文案 / 完成列折叠阈值 + 浮层开关状态（EntryBtn ↔ App 共享） |
| `md.tsx` | 零依赖 Markdown 解析器（JSX 元素输出、转义安全；DSH-8） |
| `toast.ts` | 轻量 toast（DSH-10：body 级单例容器 + 自动消失，会话已删除提示） |
| `react-dom.d.ts` | react-dom 最小 ambient 类型（模块表 seed，仓库无 @types/react-dom） |
| `components/` | 装配层：`EntryBtn`（侧栏入口）`App`（看板编排）`BoardColumn`（列+折叠）`TaskCard`（卡片+角标）`CategorySidebar`（分类栏）`TaskDetail`（详情抽屉）`Sel` `CatInput` `CmtBox` `TModal` `EModal` `SModal`（会话回放查看器，DSH-15）`MdView` `MdEditor` `Portal`（body 级 portal） |

- RPC：同源 `fetch POST /taskboard-rpc`（webServer 前缀路由；回环 + 同源 Origin 双栅栏，1MB 上限）
- 持久化：fs 服务落盘 `.dsh/taskboard-dynamic.json`（继承自动态插件版的全部数据）
- 模型工具：`tools` 服务注册 plain spec（JSON Schema 根）

## 开发

```sh
pnpm build taskboard   # 构建两半到 .dsh-plugin/
pnpm typecheck         # 类型检查（严格模式，无 @ts-nocheck 豁免）
pnpm check             # 产物新鲜度校验（CI 同款）
dsh plugin --profile web add ./packages/taskboard   # 安装进 web profile
# 重启 web 后生效
```

### 冒烟测试（内存浏览器，不占真实浏览器）

```sh
cd packages/taskboard/test
npm install --no-audit --no-fund   # 一次性：react / react-dom / jsdom（仅测试用，不入主依赖）
node memtest.client.cjs            # 49 项：真实 client 产物 + RPC mock（jsdom 进程内渲染）
node memtest.host.cjs              # 50 项：RPC 安全栅栏 + 任务域 CAS + agent 操作 + 任务关联 + 会话查看层（DSH-14/15）
```
