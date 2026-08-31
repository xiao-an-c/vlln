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
- **草稿记录**（DSH-19）：新建任务弹窗与评论输入框的未提交内容**按作用域自动存草稿**
  （浏览器 localStorage，`src/client/draft.ts`）——关闭弹窗/抽屉（含取消、Esc）、切换任务、
  重开看板乃至刷新页面后草稿仍在：
  - **评论草稿按任务隔离**（`cmt:<taskId>`）：每个任务一份，抽屉里切换任务互不串扰；评论**发送成功**才清除
  - **新建任务草稿按项目隔离**（`new:<projectId>/title` `/desc`）：从父任务「＋ 新建子任务」进入时
    再按父任务隔离（`new:<projectId>|sub:<parentTaskId>/`），子任务草稿与普通新建互不覆盖；
    任务**创建成功**才清除（创建失败保持打开，草稿留着便于重试）
  - **静默恢复 + × 清空**：草稿自动恢复，不显示任何「恢复」提示；新建任务描述框与评论框
    内容非空时右上角出现 **× 清空按钮**（⛶ 全屏按钮左侧），点击一键清空并同步移除草稿；
    草稿保留 14 天、上限 100 条；localStorage 不可用（隐私模式 / 配额满）时静默降级，不影响输入与提交
- **完成列折叠**（DSH-12）：done / canceled 列支持折叠——超过 6 个自动折叠成紧凑摘要
  （数量 + 最近一条标题），列头 ▸/▾ 或点摘要手动展开/收起，浮层存续期间记忆手动选择
- **Esc 分层退出**（DSH-12）：一次按键只退一层，从最上层开始——Markdown 查看/编辑器全屏与
  任务弹窗在捕获阶段各自独占 Esc 优先关自己；落到面板层后：面板全屏 → 退出全屏 →
  详情列 → 关详情 → 关闭看板浮层（IME 组合中的 Esc 始终忽略）
- **权威分离**：模型只能 claim/comment/submit_review/block/release_claim + 起草 backlog 任务（draft/draft_update，DSH-20）；approve / accept / return / unblock / cancel / reopen / 编辑 / 删除仅人类在看板可操作
- **看板面板全屏**（DSH-8）：头部 ⛶ 一键铺满视口/还原；全屏与窗口态布局一致（流内列布局，无详情加宽特例）
- **左右布局 + 面板切换 + 拖拽调宽**（DSH-25）：左栏（`.tb-left`，宽 320–720 默认 460，右缘竖向分隔条）
  = **分类 / 规划助手二选一面板**，顶部「分类 | 助手」切换行占原分类标题位置（返工反馈：上下堆叠太占空间；
  切换行取代分类自带标题行，ChatPanel 内 ✕ 收起助手即切回分类）；右栏（`.tb-right`）只剩任务详情
  （流内列，宽 320–720 默认 460，左缘竖向分隔条），DSH-22 的 z 轴层叠特例已删；
  分隔条（`components/Splitter.tsx`，原生 pointer events + setPointerCapture + window 兜底监听）
  拖拽按「按下点绝对位移」换算——事件丢失/重复不漂移、反向拖动立即贴合指针（左栏向右拖=加宽、
  右栏向左拖=加宽）；双击重置默认、拖拽中 `user-select:none` 防选中文本；
  宽度记忆 localStorage（左栏 `tb:width:left`、详情列沿用 DSH-22 的 `tb:width:right`，风格同
  draft.ts，读写失败静默降级），重开看板/刷新后恢复
- **工作空间选择记忆**（DSH-24）：头部工作区下拉的选择落 localStorage（`tb:proj:last`，风格同
  `tb:width:right`，读写失败静默降级），刷新浏览器/重开看板后自动恢复上次选中的工作空间；
  记忆 id 不在快照项目列表（store 重置等）时回落第一个项目，并把存储值同步修正为回落 id（不留僵尸值）
- **AIDO 规划助手（聊天面板）**：左栏顶部「助手」tab 展开聊天面板（DSH-25 返工：与分类二选一切换）——每个项目维护一个**规划会话列表**
  （DSH-20 验收反馈：可新建 AI 助手会话、切换/查看历史会话）。会话（ChatMeta）归插件所有并随 feed 落盘
  （`.dsh/taskboard-chat.json` v3，每项目上限 30 个；旧「按项目单会话」格式自动迁移为「历史会话」）；
  每个元会话背后挂一个真实 Agent 会话（cwd = 项目路径，钉住 Host 当前模型选择），**同一项目同时至多一个
  活 Agent**——新建/切换归档旧的（dispose Agent、feed 保留可回看），往归档会话发消息自动复活
  （新 Agent 实例、同一 feed 续写）；面板头部：会话下拉（`会话 N · 进行中` 标记）+「＋ 新建」。
  **定位是规划助手（DSH-20）**：只研究和规划任务，不执行工作——执行由自动派工 Worker 完成；
  host 订阅 `session/event` 折叠成紧凑 feed（按元会话分键，DSH 会话 id → 元会话 id 路由），
  client 1.2s 增量轮询当前查看的会话；
  **交互与视觉完全对齐 DSH 原生对话**（类名/样式实测自运行页面）：助手消息无气泡平文（Markdown 渲染）、
  人类消息右对齐 22px 圆角气泡（`--dsw-specific-bubble`）、24px 工具行（图标 + 二级色工具名）、
  composer 22px 圆角卡片（`input-major` 底 + lv2 阴影）+ 底部工具行（「变成任务」/ 34px 圆形发送键，
  忙时切白色方块停止键）+ 统计 caption；
  「变成任务」一键把最后一条助手回复预填进当前项目的新建任务弹窗（prefill 优先于 DSH-19 草稿，字段仍可编辑），
  会话挂进对应工作区分组、按项目命名标题，插件停止时统一 dispose（→ `src/chat.ts`、RPC `chat.status/new/send/poll/cancel`）
- **规划助手组合与起草工具（DSH-20 反馈返工）**：
  - **系统提示修正**：此前对话直接挂项目执行模式预设（standard 等编码 Worker 预设），系统提示是
    「你是编码 Agent」、工具是全套执行工具——助手试图动手干活、触发一堆审批弹窗。现在 `agents.create`
    的 setup 窗口内由 `planner.composePlanner` 组合规划助手：注册同名 `deployment:persona` 段且
    `complete: true`（作用域最近者胜，官方 dsh-subagent 同款 shadow 手法），整个系统提示就是规划师人设；
    预设仍挂载但只作「研究工具载体」（read/glob/grep/web_search…）
  - **AIDO 数据定位注入（验收反馈两轮返工：先补注入，再改轻量）**：setup 注册 `aido:board` 运行时
    上下文（`systemPrompt.context`，text 为函数、**每次模型步重算**；complete persona 只压制
    sections、不压制 contexts——dsh-system-prompt assemble 源码核实）。**注入的是定位指针而非数据
    本体**：绑定项目（project_id/路径）、全部项目清单、分类（category_id）、任务统计一行计数——
    此前助手既不知道绑定项目的 project_id（`taskboard_list` 必填参数）也没有项目发现工具；
    **任务明细不注入**，由助手经 `taskboard_list` / `taskboard_get` 接口按需查询，看板再大也不
    撑爆上下文；统计计数随 live store 每步刷新
  - **执行工具围栏**：setup 内逐名 `tools.restrict({ deny })` 屏蔽执行类工具（bash/pwsh/write/edit/
    str_replace_editor、subagent/workflow/ralph、jobs、skill/todo/goal、ask_user_question 弹窗提问、
    taskboard_claim/comment/submit_review/block/release_claim）——restrict 对本部署不存在的工具名抛错，
    按名逐个尝试、未知名静默跳过，跨部署软降级；服务缺失/抛错只记日志，绝不炸会话创建
  - **起草工具（规划落点）**：`taskboard_draft` 起草任务直接进 backlog（approve 进入 todo 仍是人类专属，
    人类不批准就不会派工），附 `aido:planner` 系统评论留痕；`taskboard_draft_update` 以 CAS 修改仍在
    backlog 的草稿（approve 后拒绝再改）；参数走 snake_case（project_id/title/...），工具层映射领域字段
  - **事件契约修正**：`session/event` 监听器的载荷在 `event.data` 里（与 dsh-session 发射路径、
    核心消费方 dsh-session-stats、真实持久化日志三方核对）——修复前读的是 `event.content/chunk/message/name`，
    全部 `undefined`，导致用户气泡为空、流式丢失、回复空白、工具行全部显示字面量 `tool`；
    顺带跳过空 user/纯 reasoning 成稿，避免空泡与截断流式行
  - **工具行走官方展示链**：与 apiproxy `viewFor` 同源的 presenter 调用
    （`ctx.tools.get(name).presentCall/presentResult`）——官方视图（card/title）可用就显示官方标题
    （如 bash 直接显示命令本身；全部 taskboard_* 工具自带中文官方调用视图），未注册 presenter 的工具回落工具名；
    `tool/result` 按 callId 配对回填行尾状态徽标（运行 ⋯ / 完成 ✓ / 出错 ✕，错行转错误色），回合结束兜底清运行态
  - **对话不丢（重开/重启）**：feed 按项目落盘 `.dsh/taskboard-chat.json`（dirty 才写，1s 周期扫描 +
    dispose 冲洗，坏文件静默起步），host 重启后恢复——面板关闭再打开、页面刷新、web 重启都能看到
    完整历史（老会话保留在侧栏作冷会话，下一条消息起新会话继续聊）
- **乐观版本并发控制**：所有写入带 `expected_version` CAS，冲突返回 `TASK_STALE_VERSION` 要求重读
- **自动派工**：按工作区开关；每 10s 扫描 todo 任务，自动创建真实 Agent 会话执行
  （**执行模式按需选择**：任务级覆盖 > 项目级默认 > `standard` 兜底，挂载前经 `agentPresets.resolve()`
  校验、不可用回落 standard；**cwd = 任务所属工作区路径**，模型跟随 Host 当前选择），
  **依赖序过滤**（DSH-14 返工：有未完成依赖子任务的主任务不派工），完成后提交人工验收
- **打回返工续聊**（DSH-21）：验收打回（`return_todo`）/ 解除受阻 / 重新打开的任务再次派工时，
  **不再重开全新会话**——调度器发现任务记录着上一次 Worker 会话 id（`task.sessionId`）即改走
  **原会话续工**（完整历史回载）：此前读过的文件、已做的修改和结论都还在上下文里，只下发
  「**验收反馈 + 增量返工**」指令（反馈 = 上一会话最后一次发言之后的评论，含打回原因系统留痕；
  无反馈时提示 Worker 先 `taskboard_get` 自查），不再重发完整任务书、不再重读大量文件，会话标题
  保持不变。**填入对话**（v3）：目标会话正开着（人类在主界面打开，live Agent 可查）时，不再
  resume、不再等待——直接把返工指令作为一条对话消息投进打开的会话（followup 入 inbox 并唤醒），
  人类当场看到 Worker 在同一对话里返工；该会话不归调度器所有，绝不 dispose、不登记结束。
  **竞态兜底**（v2）：仅当取不到 live Agent、而 resume 又撞上 `cannot prepare session while it
  is live` 时进入宽限窗口（默认 10 分钟）重试，同工作区其余任务照常先行，超窗才回落全新会话
  并留系统评论说明。`resume` 失败（宿主过旧无此方法 / 会话数据已清理）或首次派工回落
  `agents.create` 全新会话，行为与此前完全一致；host 重启释放僵尸认领后同样优先续聊
  （→ `src/auto.ts`：`buildReworkInstruction` / `collectReviewFeedback` / `deferReworkOnLive`）
- **执行模式选择**：可选模式 = `agentPresets.list()` 全集（standard 标准 / code PTC / minimal 极简 /
  cordis 创造 / liangshen 梁神…）；头部「模式」下拉设置**项目默认**，新建任务弹窗与详情抽屉可对单个任务
  **覆盖**（选「跟随项目」即清除覆盖）；任务卡片以 `⚡模式名` 角标显示覆盖
- **模型工具**：`taskboard_list / get / draft / draft_update / claim / comment / submit_review / block / release_claim`
  （`draft`/`draft_update` 为规划助手起草链路：只进/改 backlog，todo 后的修改归人类与 Worker 流程）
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
  - **依赖序（返工）**：子任务是依赖项，**先执行子任务，再执行主任务**——
    - **依赖解除判定**：子任务到达 `done`（依赖已交付）或 `canceled`（人类取消该依赖）即解除阻塞，
      其余状态（backlog/todo/in_progress/in_review/blocked）均视为未完成依赖
    - **依赖闸门（模型侧）**：`taskboard_claim` / `taskboard_submit_review` 在任务仍有未完成依赖
      子任务时以 `TASK_BLOCKED_BY_SUBTASKS` 拒绝，错误列出未完成依赖的编号；人类操作不受限
      （人类保留统筹权威，可取消/解除关联子任务来放行）
    - **自动派工依赖序**：调度器只派「无未完成依赖」的 todo 任务——依赖子任务先被派工，
      全部解除后主任务才进入候选（仍按最早创建优先）
    - **依赖进度可视化**：任务视图携带 `subtaskTotal / subtaskDone / subtaskOpen`；看板卡片角标
      `↳ 子任务 1/3`（进度）与 `⛔ 依赖未完成×N`（告警）；详情抽屉「关联任务」区显示同样进度、
      未完成依赖排前并给出告警横幅
    - **派工指令关联上下文**：Worker 指令附带主任务归属（子任务反向可见）与子任务依赖清单
      （含状态标记），并明确「先完成全部子任务再收尾本任务」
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
| `auto.ts` | 自动派工调度器（模式按需选择、cwd = 所属工作区、模型跟随 Host 选择；DSH-21 打回返工 resume 原会话续聊） |
| `sessions.ts` | Worker 会话关联（DSH-10）：标题规则 `buildSessionTitle`、工作区挂载、历史会话回填 |
| `sessionview.ts` | 会话查看层（DSH-15）：存活检测、结束登记、`sessionInfo`/`transcript`（含无 cwd 历史会话回放） |

| Client half（`src/client/`） | 职责 |
| --- | --- |
| `types.ts` | RPC 返回视图与组件 props 类型（`PublicTask`/`Snapshot`/`TaskDetailData`/表单值…） |
| `util.ts` | 展示工具函数（日期格式化 / 错误文案 / 会话 id 截断） |
| `draft.ts` | 输入草稿本地持久化（DSH-19）：localStorage 单根键映射（TTL 14 天 / 上限 100 条），评论按任务、新建按项目(+父任务)作用域；存储不可用时静默降级 |
| `styles.ts` | 自管 `<style>` 标签（全部 `--dsw-alias-*` 设计令牌） |
| `rpc.ts` | `call()`：同源 fetch POST 封装（`RpcError` 带 code，结构化分支） |
| `state.ts` | 品牌常量（AIDO）/ 状态与优先级文案 / 完成列折叠阈值 + 浮层开关状态（EntryBtn ↔ App 共享） |
| `md.tsx` | 零依赖 Markdown 解析器（JSX 元素输出、转义安全；DSH-8） |
| `toast.ts` | 轻量 toast（DSH-10：body 级单例容器 + 自动消失，会话已删除提示） |
| `react-dom.d.ts` | react-dom 最小 ambient 类型（模块表 seed，仓库无 @types/react-dom） |
| `components/` | 装配层：`EntryBtn`（侧栏入口）`App`（看板编排）`BoardColumn`（列+折叠）`TaskCard`（卡片+角标）`CategorySidebar`（分类栏）`TaskDetail`（详情列）`ChatPanel`（规划助手）`Splitter`（拖拽分隔条，DSH-22）`Sel` `CatInput` `CmtBox` `TModal` `EModal` `SModal`（会话回放查看器，DSH-15）`MdView` `MdEditor` `Portal`（body 级 portal） |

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
node memtest.client.cjs            # 158 项：真实 client 产物 + RPC mock（jsdom 进程内渲染，含 DSH-19 草稿、DSH-20 对话面板、DSH-25 左右布局/分类助手二选一 tab 切换/双栏拖拽调宽记忆）
node memtest.host.cjs              # 147 项：RPC 安全栅栏 + 任务域 CAS + agent 操作 + 任务关联/依赖序 + 会话查看层 + 对话事件契约/官方工具展示/落盘 + 打回返工续聊调度（DSH-14/15/20/21）
```
