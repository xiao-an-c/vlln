# AI工作面板 · AI 任务清单

`@vlln/dsh-plugin-taskboard` —— 给 AI 的任务列表管理器（DSH-taskboard 复刻改造版，静态 bundle 插件）：
AI 像人类用待办清单一样，在这里看板领任务、干活、交验收，人类保留验收权威。

## 命名（DSH-12 起更名史）

- **展示名**：**AI工作面板**（曾用名 **AIDO／爱做**，取自 "AI Do"；因「爱做」谐音拗口，后应用户反馈弃用）。
  应用于看板头部标题、侧栏入口、Worker 指令开头（`你是 AI工作面板 自动化 Worker`）与本文档。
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
- **权威分离**：模型只能 claim/comment/submit_review/block/release_claim + 起草 backlog 任务（draft/draft_update，DSH-20）+ 写验收清单（plan_acceptance，DSH-49，仅规划助手会话）+ 验收裁决（accept/return，DSH-48，仅规划助手会话且任务已放权，三重守卫兜底）；approve / unblock / cancel / reopen / 编辑 / 删除 / 验收权放权与收回（taskboard.task.acceptance，DSH-47）仅人类在看板可操作，人类的验收通过/退回按钮照常保留（放权是加法不是转让）；放权任务交验即自动触发规划助手验收回合（DSH-51，投递失败降级留人兜底）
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
- **AI工作面板 规划助手（聊天面板）**：左栏顶部「助手」tab 展开聊天面板（DSH-25 返工：与分类二选一切换）——每个项目维护一个**规划会话列表**
  （DSH-20 验收反馈：可新建 AI 助手会话、切换/查看历史会话）。会话（ChatMeta）归插件所有并随 feed 落盘
  （`.dsh/taskboard-chat.json` v4，每项目上限 30 个；旧「按项目单会话」格式自动迁移为「历史会话」；
  v4 起随快照落盘项目级模型选择 `modelSelections`，DSH-45）；
  每个元会话背后挂一个真实 Agent 会话（cwd = 项目路径，钉住当前生效模型选择：项目级自定义 ?? Host 当前，DSH-45），**同一项目同时至多一个
  活 Agent**——新建/切换归档旧的（dispose Agent、feed 保留可回看），往归档会话发消息自动复活
  （优先 `agents.resume` 续聊原会话、上下文不丢，DSH-52；失败才新开，同一 feed 续写）；面板头部：会话下拉（`会话 N · 进行中` 标记）+「＋ 新建」。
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
  - **AI工作面板 数据定位注入（验收反馈两轮返工：先补注入，再改轻量）**：setup 注册 `aido:board` 运行时
    上下文（`systemPrompt.context`，text 为函数、**每次模型步重算**；complete persona 只压制
    sections、不压制 contexts——dsh-system-prompt assemble 源码核实）。**注入的是定位指针而非数据
    本体**：绑定项目（project_id/路径）、全部项目清单、分类（category_id）、任务统计一行计数、
    项目自动派工容量一行（DSH-39，`{enabled, maxConcurrent}` 实时值）——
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
  - **并发容量感知与超限告警（DSH-39）**：DSH-31~37 批次实证规划助手感知不到项目 `maxConcurrent`，
    在并发 1 的项目里起草「并行」任务被逐个执行且无提示。修法分两层：
    **容量事实**走 `aido:board` 实时注入行（`planner.automationCapacityLine`：开启 →
    `自动派工: 开启，并发上限 N`；关闭 → `自动派工: 关闭，并发上限 N`；未配置 →
    `自动派工: 未配置（默认关闭、并发上限 1）`，缺失/关闭即正确降级）——载体选 board 上下文而非
    `plannerPrompt`，因为后者是创建时注册的静态 complete 段，拼进去的配置会过期；board 的 text
    每模型步重算且天然持有 live store，人类中途调「并行 N」后助手起草时看到的就是新值。
    **容量规范**写进 `plannerPrompt` 起草标准与 `taskboard_draft` / `taskboard_draft_update`
    description：起草并行任务组前先对照项目并发上限，并行任务数 M > 上限 N 时**必须在主任务描述
    开头**写明「⚠ 当前项目并发上限 N < 并行任务数 M，请人类先在看板「并行 N」选择器调高，
    否则将逐个执行」；串行链（depends_on）按依赖逐个派工、不受容量影响，无需提示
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
- **规划助手模型配置（DSH-45）**：聊天面板头部新增「模型 + 推理等级」两个选择器（项目级，
  与 Worker 派工模型完全隔离——调度器每次派工仍读 Host 当前选择，插件自带一份配置，
  绝不调用官方 `agentDefaultModel.saveSelection` 进程级单例）：
  - **数据与落盘**：项目级「规划助手模型选择」`{ provider, model, reasoningEffort? }`（官方选择器
    同形态）随 `.dsh/taskboard-chat.json` **v4** 落盘（`modelSelections` 字段；v3 旧文件向后兼容——
    无该字段 = 全部「跟随主机」，坏数据 hydrate 逐条归一化丢弃不崩溃）；缺省 = 跟随 Host 当前
    模型选择，升级前行为完全不变
  - **生效语义**：会话创建/复活时钉住「项目级自定义 ?? Host 当前选择」；`chat.setmodel` 原地更新
    每项目稳定 ref（复用 auto.ts 的 `installModelSelection`），活 Agent 的下一次模型步即用新
    provider/model/effort（官方请求头瀑布语义：请求间替换并记录快照，KV cache 失效可接受、
    上下文不丢）；清除自定义时 ref 回退创建时钉住的值。报错路径改进：有自定义选择时 Host 缺失
    也创建成功，两者都缺才维持 `CHAT_UNAVAILABLE`
  - **模型目录**：`chat.models` 经 `ctx.get('llm')`（Cordis 契约：未列入 inject 的服务走 ctx.get）
    按官方 `buildModelCatalog` 同配方组装——`listProviders × listModels × resolveModelInfo`，
    每模型带 `reasoning.efforts` + `defaultEffort`；单 provider 失败进 `failures` 不拖垮其余分组，
    llm 缺失/整体失败目录降级为空、`effective/custom` 照常返回
  - **设置语义**：`chat.setmodel` provider/model **缺省** = 清除自定义恢复「跟随主机」（返回值含
    生效选择与 custom 标记，`chat.status` 也顺带携带）；提供了则须非空串（空串视为非法输入拒绝，
    与「缺省=清除」区分防呆）+ trim + 限长；`reasoningEffort` 整体替换——新选择不带 effort
    （选无推理档位的模型）即清除旧档位，官方同款清除语义
  - **UI**：模型选择器首项「跟随主机（默认）」、其余按 provider 分组（optgroup）；等级选择器仅当
    选中模型带 `efforts` 时出现（默认 `defaultEffort`，无则首项）；目录外自定义选择照官方口径
    （membership 是 advisory）回显实际值；目录不可用降级为只读文本 + 失败提示 title，不崩溃；
    改动即调 `chat.setmodel` 保存并即时生效（→ `src/chat.ts`、RPC `chat.models/setmodel`、
    `src/client/components/ChatPanel.tsx`）
- **会话上下文存活（DSH-52）**：**web 重启（或插件重载）后首次发言自动续原会话，失败才新开**——
  此前复活路径永远 `agents.create` 全新会话（新 session id、空上下文），每次部署「host 半边待
  web 重启生效」触发 disposeAll 后下一句话失忆开局：
  - **续聊目标落盘**：元会话持久化最近一次 DSH 会话 id（`.dsh/taskboard-chat.json` v4 会话条目
    `dshSessionId` 字段；v3 存量无此字段视为「待创建」，首句发言走 create 并补记 id，不迁移报错）
  - **复活改走 `agents.resume`**（与 auto.ts 打回返工续聊同一条链路）：有续聊目标且 host 支持
    即恢复原会话（完整历史回载），setup 与 create 完全同款（同一构造函数：挂执行模式预设 +
    `installModelSelection` + `composePlanner` 规划师组合，避免两份漂移）；续聊保持同一 DSH
    会话 id（路由表不再一号一换）、feed 同一序列续写 + 「会话已恢复（上下文完整回载）」notice、
    工作区分组幂等重挂、标题沿用
  - **回落路径**：resume 抛错（会话已被持久化层清理等）→ create 全新会话 + feed 补
    「原会话上下文无法恢复（原因），已新开会话继续」notice，新 id 写回元会话并落盘；旧 host
    无 `agents.resume` → 静默回落 create（升级前行为，不发「无法恢复」）。feed 结构、RPC 与
    client 交互零改动（→ `src/chat.ts`）
- **乐观版本并发控制**：所有写入带 `expected_version` CAS，冲突返回 `TASK_STALE_VERSION` 要求重读
- **自动派工**：按工作区开关；每 10s 扫描 todo 任务，自动创建真实 Agent 会话执行
  （**执行模式按需选择**：任务级覆盖 > 项目级默认 > `standard` 兜底，挂载前经 `agentPresets.resolve()`
  校验、不可用回落 standard；**cwd = 任务所属工作区路径**，模型跟随 Host 当前选择），
  **依赖序过滤**（DSH-14/29：有未完成依赖——子任务或 dependsOn 前置——的任务不派工），
  完成后提交人工验收
- **项目级并发派工**（DSH-28）：并发度是项目配置 `maxConcurrent`（1-8，默认 1 = 串行，行为与
  配置前完全一致）——看板头部自动派工开关旁的「并行 N」选择器即改即调 `automation.set`
  （关闭自动派工时选择器禁用；开关切换不带并发，配置保持）。调度器每轮按
  「**容量 = maxConcurrent − 活跃 Worker 数 − 派工中未认领数**」的差额，一轮取等额个最旧
  todo 任务**并行 spawn 独立 Worker 会话**（各会话独立 cwd 任务，互不干扰；依赖序过滤、
  autoPending 去重、打回续聊宽限逻辑不变）；容量满不派，任务交验收（活跃数回落）后下一轮
  补派。落盘配置 `.dsh/taskboard-dynamic.json` 的 `automation` 由旧版 boolean 无缝升级为
  `{ enabled, maxConcurrent }`（旧数据加载即归一化，非法 `maxConcurrent` 回落 1、越界 clamp
  到 1-8）。本任务不做任务间文件锁，依赖编排由 dependsOn 子任务依赖承担
  （→ `src/types.ts` `AutomationConfig`、`src/store.ts` `automationConfigOf`、`src/auto.ts`）
- **显式任务依赖 dependsOn**（DSH-29）：任务可声明**前置依赖**，与主/子关系（parentTaskId）正交的
  调度约束——**并行 = 不声明依赖**（在 maxConcurrent 容量内并行派工），**串行 = depends_on 链**
  （前置全部 done/canceled 才解除阻塞）：
  - **存储与校验**：任务新增 `dependsOn?: string[] | null`（存任务 id；null/缺省 = 无前置；
    创建/更新时元素支持 id 或 identifier，落库归一为 id 并去重保序）。前置必须存在且同项目，
    自环/成环一律 `TASK_CYCLE`——**环检测覆盖 parentTaskId 与 dependsOn 两类边的并集**
    （`assertNoUnionCycle`：混环会让调度器互相等待死锁，改父任务或改前置任一侧都做并集断言）；
    `resolveDependsOn` 是唯一校验点，跨项目拒 `TASK_INVALID_INPUT`、未知 id 沿 findTask 抛 `TASK_NOT_FOUND`
  - **依赖闸门与派工过滤**：`hasOpenSubtasks` 扩展为 `hasOpenDependencies`（未完成子任务 ∪ 未完成
    前置依赖，解除判定复用 done/canceled）——`taskboard_claim` / `taskboard_submit_review` 与自动
    派工过滤谓词自动获得新语义，错误分列「未完成子任务」「未完成前置依赖」编号（code 仍为
    `TASK_BLOCKED_BY_SUBTASKS`）；前置未完成时后继任务不进派工候选（前置自身照常可派，串行链靠它推进）
  - **规划助手动态编排**：`taskboard_draft` / `taskboard_draft_update` 新增 `depends_on` 参数
    （string 数组；draft_update 整表替换，传 `[]` = 清空全部前置）——backlog 阶段即可配置
    哪些任务串行、哪些并行，批准后由调度器按依赖执行；`plannerPrompt` 起草标准同步说明
  - **看板可视化**：快照任务视图带 `dependsOn`（id 清单）与 `dependsOnOpen`（未解除计数），
    卡片角标 `↤ 前置 1/2`（进度）与 `⛔ 前置未完成×N`（告警，与子任务 ⛔ 分列）；
    详情抽屉「关联任务」区新增 `↤ 前置依赖` 行（与主任务/子任务同层）——清单带状态标记、
    点击互跳（onOpenTask）、✕ 移除 / 选择器新增就地增删（增删整表调 `taskboard.task.update`
    带 dependsOn）；`taskDetail` 返回前置 RelatedTaskView 清单（未完成排前）
  - **派工指令**：Worker 指令「关联上下文」段增加前置依赖清单（编号 + 状态标记 +
    「先做前置，后做本任务」要求）；`taskDelete` 自动清理其他任务 dependsOn 里的引用（清空归一 null）
  - **旧数据兼容**：存量任务无 dependsOn 字段按 null 处理，行为与升级前完全一致；client 侧对
    缺字段容错（`?? []` / `?? 0` 防御，DSH-24 旧 host 响应兼容同款）
  - 人类看板编辑弹窗（EModal/TModal）暂不暴露 dependsOn 编辑（详情抽屉就地增删已覆盖）
- **主任务一键批准（DSH-30）**：对主任务执行批准（backlog → todo）时支持**级联**——主任务与其全部
  仍处 backlog 的后代任务（沿 parentTaskId 向下展开，含孙代）一并迁移到待认领；非 backlog 的后代
  （已批准/进行中/已完成/已取消）跳过并列明细：
  - **领域逻辑**：`humanTransition` 新增可选 `cascade`（DSH-30 起随 `approve` 生效，DSH-41 泛化到
    cancel / reopen / accept；不支持级联的动作携带 cascade 拒 `TASK_INVALID_INPUT`，不静默忽略）。
    后代收集沿 parentTaskId BFS + visited 防环
    （client 侧 `descendantIdsOf` 同款先例，host 侧 `descendantsOf` 独立实现）；每个迁移后代
    `claimedBy` 清空、版本 +1、附系统评论「随主任务 X-XX 一键批准 → 待认领」；迁移目标固定 todo
    （与 HUMAN_ACTIONS.approve 一致，不随并发/依赖配置变化）；一次 `persist()` 收口。返回值恒含
    `cascade`（`{ id, identifier, title, from, to }[]`）与 `skipped`（`{ id, identifier, title,
    status }[]`）明细——未触发级联时为空数组（字段保持返回，client 兼容旧 host 响应）
  - **只级联从属树**：只沿 parentTaskId 展开，**不级联 dependsOn 前置**（依赖是调度语义不是从属
    关系，前置任务的批准由人类另行决定）；批准权仍在人类——级联只由人类在看板触发，模型工具不提供
  - **看板 UI**：详情抽屉里 backlog 任务持有 backlog 后代时，主按钮升级为「一键批准 → 待认领
    （含 N 个子任务）」（N 由前端沿 parentTaskId 展开计数，只数 backlog 后代）；点击携带
    `cascade: true`，返回后 skipped 非空时 toast 列出跳过任务（如「已批准 3 个，跳过 2 个
    （非草稿状态）：DSH-A、DSH-B」）；无后代（或后代均已非 backlog）的任务保持原「批准 → 待认领」，
    子任务自己的批准按钮行为不变（级联只从持有草稿后代的一方发起）
  （→ `src/domain.ts` `humanTransition` / `descendantsOf`、`src/client/components/TaskDetail.tsx`）
- **一键批准容量提示（DSH-40）**：一键批准触发级联时，「本次进入待认领的任务数」（主任务 1 +
  backlog 后代数）超过项目并发上限 `maxConcurrent`，toast 在既有文案后追加「；当前并发上限 N，
  并行任务将逐个派发，可在看板头部「并行 N」调高」——调度器按容量差额逐个派工是正确行为，这里
  只补批准时刻的容量告知，纯前端提示、绝不阻塞批准：
  - **配置可用性**：App 把 `taskboard.automation` 快照投影成 `{ enabled, maxConcurrent }` 传入
    TaskDetail；host 响应缺 `maxConcurrent` 字段（旧 host 混合窗口）或拉取失败时传 null——容量
    提示静默跳过，批准动作照常（文案与 DSH-30 现状完全一致）
  - **边界不变**：容量足够（待认领数 ≤ 上限）文案不变；无级联的普通批准与其它 action 完全不变
  （→ `src/client/components/App.tsx` automation 可用性投影、`src/client/components/TaskDetail.tsx`）
- **主任务级联泛化（DSH-41）**：批量操作从一键批准扩展为一键批量——`cascade: true` 现随
  **approve / cancel / reopen / accept** 四个动作生效，主任务迁移后沿 parentTaskId 展开全部后代
  （含孙代），其中状态仍属该动作 `HUMAN_ACTIONS.from` 的后代执行与主任务相同的迁移
  （claimedBy 清空、版本 +1、逐条系统评论「随主任务 X-XX 一键<动作中文>」），不匹配的后代进
  `skipped`（记录原状态，不写评论、不动版本）：
  - **各动作语义**：cancel 取消全部活跃后代（backlog/todo/in_progress/in_review/blocked → canceled，
    一键下线整棵从属树，替代逐张取消）；reopen 重开 done/canceled 后代为 todo（整批返工/重派）；
    accept 验收 in_review 后代为 done（整批通过）；approve 保持 DSH-30 现状（只迁 backlog 后代）。
    in_progress 后代被级联取消即终态：其 Worker 会话后续 `submit_review` 会被状态机拒绝、nudge 检测
    `findOwnedTask=null` 自行停止——与单任务取消行为一致，不新增会话管理逻辑
  - **边界不变**：主任务自身迁移规则与不级联时完全一致（from 不匹配照旧报状态机错）；`unblock` /
    `return_todo` 仍不支持级联（批量场景弱），携带时拒 `TASK_INVALID_INPUT` 且错误信息列出支持动作；
    只级联 parentTaskId 从属树、不级联 dependsOn 前置；visited 防环、一次 `persist()` 收口；
    返回 `{ cascade[], skipped[] }` 形态不变（client 零改动兼容，看板批量按钮由 DSH-42 跟进）
  （→ `src/domain.ts` `humanTransition` / `CASCADE_ACTIONS`）
- **看板批量操作按钮（DSH-42）**：把 host 级联泛化（DSH-41）暴露到看板——详情抽屉里 cancel /
  reopen / accept 与 approve 同款一键批量：任务的后代中存在 status ∈ 该动作 from 集合的任务时，
  按钮升级批量语义「一键取消（含 N 个子任务）/ 一键重开（含 N 个子任务）/ 一键验收（含 N 个
  子任务）」并携带 `cascade: true`；无后代或后代无可迁移任务时文案与调用同现状（不带 cascade 键）：
  - **前端计数**：沿 parentTaskId 前端展开（`descendantIdsOf` 同款 BFS，与主任务候选过滤共用同一
    结果集），按动作 from 集合统计可随迁后代数——from 集合建在 client 侧常量表
    （`TaskDetail.tsx` 的 `CASCADE_BATCH`，与 host `types.ts` `HUMAN_ACTIONS` 对齐，注释注明
    同步来源），approve 的计数即 DSH-30/40 的 backlog 后代数，容量提示逻辑不变
  - **toast 泛化**：按 action 显示中文动作名并复用 moved/skipped 组合明细（如「已取消 4 个，
    跳过 1 个（状态不符）：DSH-XX」；approve 保持「非草稿状态」原文案与 DSH-40 容量提示，
    逐字不回归）；旧 host 响应缺 cascade/skipped 字段按空数组防御（现状保持）
  - **级联发起方**：与现状一致——只有持有可迁移后代的一方升级批量按钮，叶子子任务/无后代
    任务的按钮文案与调用完全不变
  （→ `src/client/components/TaskDetail.tsx`）
- **项目设置入口 + 可扩展设置面板（DSH-44）**：左栏顶部「分类 | 助手」切换行（`.tb-left-tabs`）
  右侧新增 ⚙ 齿轮设置按钮（`margin-left:auto` 推到行最右，无有效项目时禁用——设置是项目级的）；
  点开**轻量设置弹层**（挂在按钮下方的小 popover：铺视口透明背板承接「点弹层外关闭」，面板
  本体 z 更高可交互、看板浮层不关），**渲染由设置项清单驱动**（数组配置 key/标题/说明/控件，
  追加设置项只需在 `App.tsx` 的 `SETTING_ITEMS` 清单追加条目，弹层结构零改动，本期仅一项）：
  首项「自动派工并发」为 1-8 选择器（复用 `Sel` + `setConcurrency`，说明文案含
  「项目级，N 个任务同一轮并行派工」），自动派工关闭时控件禁用并提示先开启（与头部选择器
  同规则）；与头部「并行 N」选择器共用同一 `auto` 状态源、改动即时互相同步（头部选择器
  保留，双入口是否收编由人类后续决定）；旧 host 响应缺 `maxConcurrent` 时面板降级显示
  「—」不崩溃（DSH-40 可用性口径）；Esc 只关设置弹层（面板级最上层，先退它且只退它），
  再按 Esc 走既有分层
  （→ `src/client/components/App.tsx` `SETTING_ITEMS` / Esc 分层、`src/client/styles.ts` tb-set-* / tb-left-gear）
- **验收权放权（DSH-47）**：人类可把单个任务的验收权放给规划助手（`acceptanceBy` 放权标记），
  其余子任务（助手验收工具 / 自动触发 / 徽标 UI）消费本标记与解析——**默认值规则：根任务默认
  人类验收，子任务默认放权给规划助手**（显式设置永远优先）：
  - **数据模型**：`Task` 新增可选字段 `acceptanceBy?: 'human' | 'planner'`（显式设置才落字段，
    缺省 = 未显式设置）——存量数据零迁移；store hydrate 时逐任务归一化，非
    'human'/'planner' 的脏值丢弃视同未设置（`normalizeAcceptanceBy` 一处收口，persist
    按干净形态回写）
  - **有效验收人三级解析**（`domain.effectiveAcceptanceBy` 纯函数，tasks 快照 + task 入参，
    便于单测；domain 方法同供调度器/视图复用）：① 本任务显式值直接生效；② 无显式值沿
    `parentTaskId` 向上取**最近显式祖先**的值（`inheritedFrom` = 该祖先 id+identifier，
    就近优先——子任务显式值会遮蔽更上层主任务的值）；③ 链上无任何显式值回落默认：
    根任务 = 'human'、子任务 = 'planner'（`inheritedFrom=null` = 默认而非继承，UI 不标
    「继承自」）。语义：主任务放权 → 整棵子树继承放权；主任务**显式**收回 → 整棵子树
    继承人类验收（覆盖子任务默认放权 =「主任务一键收回」）；单个子任务可显式设回
    'human' 或 'planner'（逃生门双向可用）
  - **写入口 = 人类专属 RPC**：`taskboard.task.acceptance`，入参
    `{ taskId, acceptanceBy: 'human' | 'planner', version }`，CAS 乐观版本（旧版本拒
    `TASK_STALE_VERSION`）；成功后留系统评论「验收权已放权给规划助手」/「验收权已收回，
    恢复人类验收」。模型工具刻意不提供对应工具（rpc.ts 方法路由照常挂，client 专用）
  - **白名单排除**：`acceptanceBy` 刻意不走 `taskUpdate` / 助手 `taskboard_draft_update`
    ——字段白名单出现该键即整体拒绝 `TASK_INVALID_INPUT`（编辑弹窗与助手草稿更新都不得
    间接改动放权标记，批准权/验收权的权威分离保持干净）
  - **读出口**：详情与列表视图（`publicTask`）返回 `effectiveAcceptanceBy` 与
    `inheritedFrom`（默认场景 null），供徽标（DSH-50）与自动验收触发（DSH-51）判定
  - **人类权威不减**：放权是加法不是转让——人类按钮（验收通过/退回等 HUMAN_ACTIONS）
    行为零改动，默认放权的子任务人类同样随时可亲自验收或一键收回
  （→ `src/types.ts` `AcceptanceBy`/`normalizeAcceptanceBy`、`src/store.ts` hydrate 归一化、
  `src/domain.ts` `effectiveAcceptanceBy`/`taskAcceptance`、`src/rpc.ts` `taskboard.task.acceptance`）
- **助手验收裁决（DSH-48）**：验收权放权（DSH-47）的消费端——放权给规划助手任务的裁决由助手
  执行，新增 `taskboard_accept`（in_review → done）与 `taskboard_return`（in_review → todo
  打回返工）两个模型工具，配三重守卫，Worker 与未放权场景一律拒绝：
  - **三重守卫**（任一不过即拒且零副作用）：① **身份**——调用者会话 id 必须带
    `CHAT_SESSION_PREFIX`（`aido-chat-`）前缀，Worker 会话与未署名调用拒 `TASK_FORBIDDEN`
    （与 plan_acceptance 复用同一鉴权机制，先鉴权后办事）；② **放权**——必须
    `effectiveAcceptanceBy(task) === 'planner'`（import 复用 DSH-47 的 domain 解析函数，
    不复制实现），未放权拒 `TASK_FORBIDDEN` 且错误消息指引「请人类先在看板详情放权」
    （不做一次性授权，人类在对话里点名验收同样不放行，助手据错误消息提示人类先放权）；
    ③ **状态 + CAS**——任务须处于 `in_review`（否则 `TASK_INVALID_TRANSITION`）且
    `expected_version` 精确匹配（否则 `TASK_STALE_VERSION`）
  - **裁决评论**：`comment` 必填——accept 写对照「📋 验收清单」逐项核对的结论 + 证据引用，
    return 写具体缺陷（哪一步清单没过、期望 vs 实际，Worker 不用猜就能返工）；以助手会话
    身份落**普通评论**（非系统评论）；迁移语义与人类 accept / return_todo 对齐（清空认领）
  - **逐任务裁决、无级联**：两工具 schema 无 `cascade` 参数——只逐任务验收，主任务收尾仍归
    人类（或放权后助手逐个验完子任务、人类收尾）；打回后任务回 todo，返工派工**复用既有
    自动派工调度器**（sessionId 保留/续聊机制已存在，不新做）
  - **提示面与围栏**：`plannerPrompt` 固化裁决时机（任务交验后 `taskboard_get` 读最新清单
    逐项核对、必须人类亲验的步骤注明「待人类复核」）、accept/return 评论要求与守卫被拒
    话术（提示人类先放权，不重试不绕过）；`composePlanner` 屏蔽名单刻意不含两工具
    （验收裁决是规划助手的职责，不是执行类工具，不得误伤）
  - **人类权威零改动**：HUMAN_ACTIONS 与人类按钮不动，放权任务人类同样随时可亲自验收
  （→ `src/agent.ts` `agentAccept`/`agentReturn`/`agentVerdict`、`src/tools.ts`、`src/planner.ts`）
- **自动验收回合（DSH-51）**：放权语义的**自动触发端**——放权任务（`effectiveAcceptanceBy='planner'`，
  含**默认放权**的子任务）的 Worker 交验进入 `in_review` 时，host 自动给该项目的规划助手投一个
  **结构化验收回合**，助手真正「把控进程」而不是等人类在对话里喊：
  - **触发与接线**：`agentSubmitReview` 成功落 in_review 且放权生效即触发；index.ts 装配时把 chat
    advisor 的 `notifySubmittedForReview(task)` 作为可选依赖注入 agentOps（服务缺失 = no-op），
    domain 不直接依赖 chat，模块边界保持干净；Worker 侧 submit_review 的入参/行为零变化
    （只是交验后多了宿主侧的后续动作）
  - **结构化回合**（chat.ts `buildReviewTurnMessage` 构造）：任务编号/task_id/标题/描述摘要（超长
    描述截断前 12 行并注明完整获取方式）+ 该任务最新「📋 验收清单」（没有则注明「无清单，请先按
    任务描述自行拟定核对点」）+ Worker 的 verification 与 result_comment **全文**（提交说明优先按
    Worker 会话 id 署名匹配，清单类评论不算提交说明）+ 明确指令：对照清单逐步核对（可用只读
    工具/读代码复核，`taskboard_get` 实读版本），完成后 `taskboard_accept`（附逐项证据结论）或
    `taskboard_return`（附具体缺陷：期望 vs 实际）；守卫被拒（人类收回放权、CAS 过期）时向人类
    说明情况，**不得重试轰炸**
  - **降级红线**：项目无活规划会话（**绝不懒创建**，创建中视为未就绪——占位句柄投了即丢）/
    agents 服务缺失 / followup 抛错——一律降级：任务留在 in_review、记日志、补系统评论
    「自动验收回合投递失败（原因），请人类验收」（作者 `taskboard:auto-review`）；submit_review
    路径绝不因投递抛错（回调内部收口 + agentOps 再兜一层 try/catch）、绝不丢任务
  - **去重**：内存登记 `taskId:version`——每次进入 in_review 只投一轮（登记先行防并发重复投递；
    打回再交验版本变化自然再触发）；重复通知同版本静默跳过
  - **人类兜底零改动**：in_review 任务人类随时可亲自验收/退回，自动触发失败不影响任何人类操作
  （→ `src/chat.ts` `notifySubmittedForReview`/`buildReviewTurnMessage`、`src/agent.ts`
  `agentSubmitReview`、`src/index.ts` 装配）
- **验收权可见化（DSH-50）**：让人类在看板上随时看得见「这个任务的验收权在谁手里」，并对
  host 放权 RPC（`taskboard.task.acceptance`，DSH-47 提供）做 UI 封装——人类专属操作，模型
  工具刻意不提供：
  - **验收人徽标**：详情抽屉固定头 chips 追加「验收：人类 / 验收：规划助手 / 验收：规划助手
    （继承自 DSH-XX）」——文案由 `acceptanceBadgeText` 一处收口，XX 为 host 三级解析
    （本任务显式值 → 最近显式祖先 → 默认根 human/子 planner）返回的继承来源 identifier，
    `inheritedFrom=null`（默认值场景）不标「继承自」；放权态徽标加业务色高亮，人类态中性灰
  - **放权/收回按钮**：人工权威操作区内，`effective='human'` 显示「放权给规划助手验收」、
    `'planner'` 显示「收回验收权」；调用 `taskboard.task.acceptance` 携带当前 CAS version，
    成功 toast「已放权/已收回」并刷新详情（version/徽标/按钮随新响应更新）；`TASK_STALE_VERSION`
    走既有顶栏错误就地显示惯例（与迁移按钮同一 `onActionError` 路径）；按钮 title 注明
    「模型无权执行」口径
  - **待助手验收提示**：任务 in_review 且验收权在规划助手手里时，详情滚动区顶部显示信息行
    「待规划助手验收（你仍可亲自验收）」（业务蓝 `.tb-acchint`，区别于 ⛔ 依赖告警）——
    人类验收按钮不隐藏不降级，人类随时可亲自验收
  - **卡片轻角标**：放权任务的看板卡片显示「🤝 助手验收」小角标，不必点开详情就知道验收归属；
    in_review 角标按有效验收人分流——放权任务显示「待规划助手验收」（与抽屉提示行同文案），
    未放权保持「等待人工验收」（DSH-46 聚合核对修正，一张卡片不再出现两者并存的矛盾组合）
  - **防御降级**：旧 host 响应缺 `effectiveAcceptanceBy`/`inheritedFrom` 字段时经
    `acceptanceViewOf` 按 `'human'` 归一（兼容 string 形状的继承来源、脏值一律丢弃），
    徽标显示「验收：人类」、不崩溃、不误导
  （→ `src/client/components/TaskDetail.tsx` / `TaskCard.tsx`、`src/client/util.ts` `acceptanceViewOf` / `acceptanceBadgeText`、
  `src/client/styles.ts` tb-acchint）
- **验收清单工具（DSH-49）**：规划助手起草主任务后可对任务写「验收清单」评论，让验收从「做什么」
  落到「怎么一步步验」——人类验收、助手把控进程共用同一份可执行清单：
  - **工具与 upsert 语义**：`taskboard_plan_acceptance`（入参 `task_id` + `expected_version` CAS +
    `checklist` Markdown 正文，长度上限与既有评论一致 20000）。评论记录带专用 `kind`
    标记（`acceptance-checklist`，host 内部识别用，不用脆弱的标题字符串匹配；详情视图不透出，
    client 零感知），同一任务上同类评论**只保留最新一份**——已有则原位替换正文
    （id/位置/创建时间不变，不新增行、不刷屏，最后写入者署名），没有则追加；展示标题固定
    「📋 验收清单」（写在正文首行，按普通 Markdown 评论渲染）。CAS/版本语义与
    `taskboard_comment` 同款（expected_version 不符拒 `TASK_STALE_VERSION`，写入 bump 任务版本）
  - **守卫**：仅规划助手会话可调——调用者会话 id 必须带 `CHAT_SESSION_PREFIX`（`aido-chat-`）
    前缀；Worker 会话与未署名调用一律拒 `TASK_FORBIDDEN`（先鉴权后办事，被拒不产生任何副作用）
  - **清单固定三段**（写进 `plannerPrompt` 验收清单标准与工具 description）：
    ① 最终产物想象——做完后用户看到什么、怎么用；② 分步验收流程——每步的操作/命令、
    预期结果、检查点；③ 分工——哪些步规划助手可自验（只读检查、读代码核对、构建/静态检查），
    哪些步必须人类亲验（真机、视觉、账号、线上环境）
  - **起草规则**（plannerPrompt 固化）：起草主任务（会派生子任务、需要收尾验收的）通过
    `taskboard_draft` 创建后**立即**调用 `taskboard_plan_acceptance` 写清单；执行过程中可随时
    再次调用更新（同任务只留最新一份，是助手把控进程的载体）；审查裁决以最新清单为基准
  - **围栏不误伤**：`composePlanner` 的执行工具围栏屏蔽 Worker 生命周期工具
    （claim/comment/submit_review/block/release_claim），`taskboard_plan_acceptance` 刻意不在
    屏蔽名单内——助手被禁执行类工具但必须可见本工具
  （→ `src/agent.ts` `agentPlanAcceptance`、`src/tools.ts`、`src/planner.ts`、`src/types.ts`
  `ACCEPTANCE_CHECKLIST_KIND/TITLE`）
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
- **模型工具**：`taskboard_list / get / draft / draft_update / plan_acceptance / accept / return / claim / comment / submit_review / block / release_claim`
  （`draft`/`draft_update` 为规划助手起草链路：只进/改 backlog，todo 后的修改归人类与 Worker 流程；
  `draft`/`draft_update` 支持 `depends_on` 声明/调整前置依赖，DSH-29；
  `plan_acceptance` 为规划助手专用验收清单 upsert，DSH-49，见下；
  `accept`/`return` 为助手验收裁决，DSH-48，仅规划助手会话 + 已放权任务，见下）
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
| `domain.ts` | 任务/分类领域操作：CRUD、人类权威迁移、列表过滤、详情、依赖编排（parentTaskId + dependsOn 两类边的校验与环检测，DSH-29）、验收权放权与有效验收人三级解析（DSH-47） |
| `agent.ts` | agent 侧操作（claim/comment/submit_review/block/release_claim + 规划助手专用 plan_acceptance 验收清单 upsert，CAS） |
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
| `state.ts` | 品牌常量（AI工作面板）/ 状态与优先级文案 / 完成列折叠阈值 + 浮层开关状态（EntryBtn ↔ App 共享） |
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
node memtest.client.cjs            # 260 项：真实 client 产物 + RPC mock（jsdom 进程内渲染，含 DSH-19 草稿、DSH-20 对话面板、DSH-25 左右布局/分类助手二选一 tab 切换/双栏拖拽调宽记忆、DSH-28 并发选择器、DSH-29 前置依赖区/角标/增删 RPC、DSH-30 一键批准按钮/级联调用/skipped toast、DSH-40 一键批准容量提示/缺字段静默跳过、DSH-42 批量操作按钮（一键取消/重开/验收的批量文案/cascade 调用/动作名 toast/现状兜底）、DSH-44 项目设置入口/清单驱动设置面板/双入口同步/Esc 分层/缺字段降级、DSH-50 验收权可见化（徽标三组合/放权收回 RPC 参数与 CAS/已放权已收回 toast/详情刷新/stale 顶栏报错/待助手验收提示行与人类按钮并存/卡片「🤝 助手验收」角标/in_review 角标按验收人分流：放权卡片「待规划助手验收」、未放权保持「等待人工验收」/缺放权字段防御降级）、DSH-45 规划助手模型配置（头部模型/等级选择器与 optgroup 分组/跟随主机默认态/setmodel 参数与清除不传 provider/默认档位/无档位隐藏/目录外回显/目录不可用与 llm 缺失只读降级）、DSH-43 整链行为证据（并发 1 下一键批准 2 并行子任务：批准照常携带 cascade + toast 容量告警））
node memtest.host.cjs              # 378 项：RPC 安全栅栏 + 任务域 CAS + agent 操作 + 任务关联/依赖序 + 会话查看层 + 对话事件契约/官方工具展示/落盘 + 打回返工续聊调度 + 项目级并发派工/容量差额/归一化 + 显式前置依赖 dependsOn/并集环检测/串行链派工 + 主任务一键批准级联迁移/跳过明细/visited 防环 + 级联泛化 cancel/reopen/accept + 整链行为证据（一键批准 2 并行子任务 × 容量 1：批准成功、调度器每轮至多 1 派、主任务依赖序收尾）+ 规划助手模型配置（v4 落盘 modelSelections/v3 兼容/坏数据归一化、setmodel 保存/清除/非法输入、活 ref 原地更新与清除回退、官方清除语义、Host 缺失自定义兜底创建与 CHAT_UNAVAILABLE 不回归、chat.models 三形态、Worker 派工隔离回归）+ 验收清单工具（DSH-49 taskboard_plan_acceptance：规划助手专用 upsert 首次追加/二次原位替换不刷屏、kind 标记、Worker/未署名拒 TASK_FORBIDDEN、空 checklist 拒 TASK_INVALID_INPUT、CAS 对齐、既有评论回归、围栏可见性、plannerPrompt 三段结构）+ 验收权放权（DSH-47 acceptanceBy：根/子默认值、显式放权整棵子树继承含孙代上溯、主任务一键收回、子任务逃生门双向、就近显式祖先、放权 RPC CAS/系统评论/非法入参、快照与详情读出口、taskUpdate/draft_update 白名单整体排除、存量脏值 hydrate 归一化、人类 accept/return 零改动）+ 助手验收裁决（DSH-48 taskboard_accept/taskboard_return：放权任务 in_review 的 accept→done / return→todo、裁决评论以助手身份落普通评论、Worker/未署名/未放权拒 TASK_FORBIDDEN 含放权指引且零副作用、comment 缺失/空串拒 TASK_INVALID_INPUT、旧 version 拒 TASK_STALE_VERSION、非 in_review 拒 TASK_INVALID_TRANSITION、schema 无 cascade 参数、围栏可见性、plannerPrompt 裁决指引、人类 accept/return 按钮路径回归不变）+ 自动验收回合（DSH-51：默认放权子任务交验自动投递结构化验收回合、回合内容含任务坐标/描述摘要/验收清单/verification 与 result_comment 全文/accept-return 指令/守卫被拒不重试指引、未放权不触发、taskId+version 去重与打回再交验再触发、无活规划会话不懒创建降级、followup 抛错降级留系统评论、人类 accept/return 按钮回归、超长描述截断与无清单注明）+ 会话上下文存活（DSH-52：复活优先 agents.resume 续原会话、resume 携 agentOptions 钉 DSH-45 选择且 setup 与 create 同款、feed 续写与恢复 notice、路由表/落盘 id/分组标题保持、resume 抛错回落 create 含「无法恢复」notice 与新 id 写回、旧 host 静默回落、v3 存量无 dshSessionId 待创建、项目级自定义选择创建/复活同语义钉住）（DSH-14/15/20/21/28/29/30/41/43/45/47/48/49/51/52）
```
