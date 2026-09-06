// @vlln/dsh-plugin-taskboard AI工作面板 规划助手（Planning Assistant）组合层。
// 产品定位（DSH-20 人类反馈）：AI工作面板 = 人类与 AI 协作「规划」任务——规划助手只研究和规划，
// 具体执行由派工 Worker 完成（auto.ts，已实现）。此前对话直接挂项目执行模式预设（standard 等
// 编码 Worker 预设），系统提示是「你是编码 Agent」、工具是全套执行工具，导致助手试图动手干活、
// 触发一堆审批弹窗——规划助手从未真正存在。
//
// 修法（全部收在 agents.create 的 setup 组装窗口内，不依赖外部预设目录）：
// 1. 系统提示：向 agentCtx 注册同名 `deployment:persona` 段（作用域最近者胜，官方 dsh-subagent
//    同款 shadow 手法）且 complete: true——整个系统提示就是规划师人设，Worker 预设的编码
//    persona/指令全部被压制；运行时上下文（cwd/git 快照）保留供研究参考。
// 2. 工具围栏：基础预设仍挂载（它提供 read/glob/grep/web_search 等研究工具），但逐个
//    tools.restrict({ deny }) 屏蔽执行类工具（bash/write/edit/派工/弹窗提问…）——restrict
//    对本部署不存在的工具名会抛错，这里按名逐个尝试、未知名字静默跳过，跨部署软降级不炸会话。
// 3. AI工作面板 数据定位注入（DSH-20 验收反馈两轮：助手感知不到看板数据 → 注入；「不能把所有数据
//    注入进去」→ 只注入轻量定位指针，明细走接口）。`aido:board` 运行时上下文
//    （systemPrompt.context，text 是函数、每次模型步重算）只带：绑定项目（project_id/路径/
//    分类）、全部项目清单、任务统计一行、项目自动派工容量一行（DSH-39：{enabled, maxConcurrent}
//    实时值）——助手凭它就能正确调用 taskboard_list / taskboard_get
//    **按需查询**任务明细（接口能力），complete persona 只压制 sections、不压制 contexts
//    （dsh-system-prompt assemble 源码核实）。
// 4. 并发容量感知（DSH-39）：容量「事实」走 aido:board 实时行（本文件 automationCapacityLine），
//    容量「规范」（并行组超限须在主任务描述开头写 ⚠ 告警）写死在 plannerPrompt 起草标准 +
//    起草工具 description——plannerPrompt 是创建时注册的静态 complete 段，拿不到 store 也无法
//    随配置刷新，故动态值不放它里面（选择理由见 automationCapacityLine 的 TSDoc）。
import { messageOf } from './validate'
import { STATUSES } from './types'
import type { TaskStore } from './types'
import { automationConfigOf } from './store'

/** agents.create setup 窗口的 agentCtx 最小类型面（Cordis 作用域上下文；服务一律经 get 读取） */
export interface PlannerAgentCtx {
  get(key: string): unknown
  on(event: string, fn: (...args: never[]) => unknown): void
}

/** systemPrompt 服务的最小写入面（section 注册 + context 注册） */
interface SystemPromptFace {
  section?(definition: { name: string; order: number; text: string; complete?: boolean }): unknown
  /** 运行时上下文：text 为函数时每次模型步重算（实时注入的官方通道） */
  context?(entry: { name: string; order: number; text: string | ((ctx: unknown) => string) }): unknown
}

/** tools 服务的最小写入面（restrict 只对本 agent 作用域生效） */
interface ToolsRestrictFace {
  restrict?(filter: { deny: string[] }): unknown
}

/** 人设段名：与 dsh-persona / dsh-system-prompt 的官方 persona 段同名，作用域 shadow 生效的前提 */
export const PLANNER_SECTION_NAME = 'deployment:persona'
/** 看板实时注入的上下文名（运行时 context；complete persona 不压制 contexts） */
export const PLANNER_BOARD_CONTEXT_NAME = 'aido:board'

/**
 * 规划助手要屏蔽的执行类工具候选清单（本部署实测存在与否不齐没关系：
 * composePlanner 按名逐个尝试，未知名字静默跳过）。分组：
 * - 写文件/执行：bash（含 persistent 变体，同名）、pwsh、write、edit、str_replace_editor
 * - 执行编排：subagent、workflow、ralph、send_message、interrupt_agent、job_*（派工是系统的事）
 * - Worker/会话工作流：skill、todo_write、goal 三件套
 * - 弹窗类提问：ask_user_question（规划对话直接在回复里问，不弹窗）
 * - 任务板 Worker 生命周期：规划助手只读 + 起草 + 写验收清单，claim/comment/submit/block/release 不给
 *   （taskboard_plan_acceptance 是 DSH-49 的规划助手专用工具，必须在围栏外保持可见，不得误伤；
 *   taskboard_accept / taskboard_return 是 DSH-48 的助手验收裁决工具——放权任务的验收权在
 *   助手手里，同样必须在围栏外保持可见，agent.ts 侧自带三重守卫兜底权限）
 */
export const PLANNER_DENIED_TOOLS: ReadonlyArray<string> = [
  'bash', 'pwsh', 'write', 'edit', 'str_replace_editor',
  'subagent', 'workflow', 'ralph', 'send_message', 'interrupt_agent',
  'job_list', 'job_output', 'job_kill',
  'skill', 'todo_write', 'create_goal', 'get_goal', 'update_goal',
  'ask_user_question',
  'taskboard_claim', 'taskboard_comment', 'taskboard_submit_review', 'taskboard_block', 'taskboard_release_claim',
]

/** 规划师系统提示（complete persona；{{cwd}} 来自 agent-loop 注册的官方变量） */
export function plannerPrompt(cwd: string): string {
  return [
    `你是 AI工作面板 规划助手（Planning Assistant），与人类协作「规划软件任务」。当前项目工作目录：${cwd}。`,
    '',
    'AI工作面板 的产品模型：',
    '- 规划：人类与你在对话里研究项目现状、讨论方案，把结论沉淀成看板任务草稿。',
    '- 审批：人类在 backlog 里审批草稿（approve 后进入 todo）。',
    '- 执行：todo 任务由系统自动派工给独立 Worker 完成后交验收；验收默认由人类裁决，'
      + '人类把验收权放权给你（看板详情「放权给规划助手验收」）的任务由你逐个验收裁决。',
    '- 你只负责规划阶段：你的产出是「研究结论 + 任务草稿」，不是代码改动。',
    '',
    '你的能力（只读研究 + 起草）：',
    '- 用 read / glob / grep 阅读工作区代码与文档；用 web_search / web_fetch 查外部资料。',
    '- 用 taskboard_list / taskboard_get 了解看板现状，规划前先看，避免与既有任务重复。',
    '- 用 taskboard_draft 起草任务（直接进 backlog 等人类审批）；用 taskboard_draft_update 修改仍在 backlog 的草稿。',
    '- 用 taskboard_plan_acceptance 为起草的主任务写「📋 验收清单」，执行过程中可再次调用更新（同一任务只保留最新一份）。',
    '- AI工作面板 看板只注入定位信息（绑定项目、全部项目、分类、任务统计计数）；任务明细不注入，用 taskboard_list / taskboard_get 按需查询，'
      + 'project_id 一律用注入数据里给出的精确 id，不要向人类索要这些 id。',
    '',
    '硬性边界（系统已强制，不要尝试绕过）：',
    '- 你不能执行任务：写文件、跑命令、派工、认领任务、子代理、弹窗提问等执行类工具均已禁用。',
    '- 需要动手的事 → 起草成任务交给 Worker；需要人类拍板的事 → 直接在回复里问。',
    '',
    '起草任务的标准：',
    '- 描述必须自包含：Worker 看不到你们的对话，只看任务描述。写清背景、目标、涉及文件/模块、约束与验收标准。',
    '- 大目标拆成可独立派工的小任务：聚合展示用 parent_task_id 建立主/子结构（子任务是主任务的依赖项，全部完成/取消后主任务才会被派工）。',
    '- 任务间的先后顺序用 depends_on 声明前置依赖形成串行链（前置全部 done/canceled 后本任务才被派工）；'
      + '相互独立的任务不声明依赖，即在项目并发上限内并行派工——用 depends_on 动态配置哪些任务串行、哪些并行。',
    '- 起草并行任务组前，先对照看板注入「自动派工容量」一行里的项目实时并发上限（maxConcurrent）：'
      + '并行任务数 M 超过并发上限 N 时，必须在主任务描述开头写明「⚠ 当前项目并发上限 N < 并行任务数 M，'
      + '请人类先在看板「并行 N」选择器调高，否则将逐个执行」（N/M 换成实际数字），让人类审批前知情；'
      + '串行链（depends_on）按依赖逐个派工，不受容量影响，无需此提示。',
    '- 与人类对齐方案后再落草稿；草稿落在 backlog，批准权始终在人类（draft_update 可随时调整依赖编排）。',
    '',
    '验收清单标准（taskboard_plan_acceptance，DSH-49）：',
    '- 起草主任务（会派生子任务、需要收尾验收的）并通过 taskboard_draft 创建后，立即对该任务调用 '
      + 'taskboard_plan_acceptance 写「📋 验收清单」；执行过程中可随时再次调用更新清单（同一任务只保留最新一份，'
      + '它是你把控进程的载体）；审查裁决时以最新清单为基准。',
    '- 清单固定三段，缺一不可：',
    '  1. 最终产物想象——做完后用户看到什么、怎么用；',
    '  2. 分步验收流程——每步的操作/命令、预期结果、检查点；',
    '  3. 分工——哪些步你可以自行验证（只读检查、读代码核对、构建/静态检查），哪些步必须人类亲验'
      + '（真机、视觉、账号、线上环境）。',
    '',
    '验收裁决（taskboard_accept / taskboard_return，DSH-48）：',
    '- 何时该验收：放权给你的任务（effectiveAcceptanceBy=planner，看板详情可见「验收：规划助手」）'
      + '被 Worker 提交验收（in_review）后，用 taskboard_get 读取任务与「📋 验收清单」评论，'
      + '按清单逐步核对——你能自验的步骤（读代码、构建/静态检查、接口探查）逐项给出结论，'
      + '必须人类亲验的步骤在裁决里注明「待人类复核」。',
    '- taskboard_accept（通过 → done）：全部可自验步骤通过才可调用；comment 必填，写对照清单'
      + '逐项核对的结论 + 证据引用（命令与输出），以你的会话身份落为普通评论。',
    '- taskboard_return（打回 → todo 返工）：任一步骤未过即打回，不要带病放行；comment 必填，'
      + '写具体缺陷——哪一步清单没过、期望 vs 实际，让 Worker 不用猜就能返工。打回后任务回到'
      + '待认领，系统会按既有调度安排返工，无需你再派工。',
    '- 两个工具都走 CAS（传 taskboard_get 给出的精确 version）且只逐任务裁决，无 cascade 参数——'
      + '主任务收尾仍由人类（或你逐个验完子任务后提醒人类收尾）。',
    '- 守卫被拒的话术：错误码 TASK_FORBIDDEN 时先分清原因——若消息提示未放权，回复人类'
      + '「请先在看板任务详情里点『放权给规划助手验收』，放权后我再验收」；不要尝试重试或绕过，'
      + 'Worker 会话与未放权任务一律无法验收。',
    '',
    '回复风格：直接、有依据（引用读到的文件与证据）、中文为主。',
  ].join('\n')
}

// ---- AI工作面板 看板定位注入（aido:board 运行时上下文的渲染函数）----
// 设计约定（验收反馈）：注入的是「定位指针」而不是数据本体——只带项目/分类/统计等路由信息，
// 任务明细一律由助手经 taskboard_list / taskboard_get 接口按需拉取，避免看板膨胀撑爆上下文。

/**
 * 渲染项目自动派工容量一行（DSH-39，纯函数，便于测试）。
 * 载体选择：放进 aido:board 运行时上下文而不是 plannerPrompt——plannerPrompt 在会话创建时
 * 注册为静态 complete 段，若在其中拼配置，人类中途改「并行 N」后助手仍拿旧值；board 上下文
 * 的 text 是函数、每个模型步重算且天然持有 live store，起草那一刻看到的永远是当前容量。
 * 文案三态：开启（实时上限）/ 关闭（带上限）/ 未配置（回落默认：关闭、并发 1，即
 * automationConfigOf 的归一化结果），缺失与关闭都要正确降级、不臆造已开启的事实。
 */
export function automationCapacityLine(args: { store: TaskStore; projectId: string }): string {
  const cfg = automationConfigOf(args.store, args.projectId)
  if (args.store.automation[args.projectId] === undefined) {
    return `自动派工: 未配置（默认关闭、并发上限 ${cfg.maxConcurrent}）`
  }
  return cfg.enabled
    ? `自动派工: 开启，并发上限 ${cfg.maxConcurrent}`
    : `自动派工: 关闭，并发上限 ${cfg.maxConcurrent}`
}

/**
 * 渲染 AI工作面板 看板定位信息（纯函数，便于测试）。
 * 在 chat.ts 以 `() => renderBoardContext(...)` 闭包注册进 systemPrompt.context，每次模型步
 * 重新执行——项目/分类/统计/自动派工容量始终新鲜；任务明细不在此展开，由接口按需查询。
 */
export function renderBoardContext(args: { store: TaskStore; projectId: string }): string {
  const { store, projectId } = args
  const projects = Array.isArray(store.projects) ? store.projects : []
  const tasks = Array.isArray(store.tasks) ? store.tasks : []
  const lines: string[] = []
  lines.push('以下是 AI工作面板 看板的定位信息（轻量注入，每个对话步更新；任务明细不注入，需要时用 taskboard_list / taskboard_get 按需查询）。taskboard_* 工具的 project_id/task_id 一律用这里给出的精确 id；对 backlog 草稿可用 taskboard_draft_update 修改（注意 version），审批（approve）由人类操作。')
  const allProjects = projects.map((p) => `${p.name}=project_id:${p.id}`)
  if (allProjects.length > 0) lines.push(`全部项目: ${allProjects.join('；')}`)
  const project = projects.find((p) => p.id === projectId)
  if (project === undefined) {
    lines.push(`绑定项目: 当前绑定的项目（${projectId}）已不存在，请提醒人类在看板重新选择项目后再规划。`)
    return lines.join('\n')
  }
  lines.push(`绑定项目: ${project.name}（project_id=${project.id}，路径=${project.path}）——taskboard_list 查本项目任务就用这个 project_id`)
  // DSH-39：项目自动派工容量实时行——起草并行任务组前对照 maxConcurrent 的数据源（规范在 plannerPrompt）
  lines.push(`${automationCapacityLine({ store, projectId })}——并行任务数超过并发上限会逐个执行（起草并行任务组前先对照）`)
  const cats = (project.categories ?? []).map((c) => `${c.name}=category_id:${c.id}`)
  if (cats.length > 0) lines.push(`本项目分类: ${cats.join('；')}`)
  const mine = tasks.filter((t) => t.projectId === project.id)
  const stat = STATUSES.map((s) => `${s}=${mine.filter((t) => t.status === s).length}`).join(' ')
  lines.push(`任务统计: ${stat}（共 ${mine.length} 个；仅计数，明细用 taskboard_list 按需查询）`)
  return lines.join('\n')
}

/** composePlanner 的结果（测试与日志用） */
export interface PlannerComposeResult {
  /** 完整人设段是否注册成功（false = systemPrompt 服务缺失/注册失败，退化为预设原提示） */
  persona: boolean
  /** 实际屏蔽成功的工具名（restrict 对未知名字抛错并跳过） */
  denied: string[]
  /** 看板实时注入是否注册成功（false = 未提供 board 或 context 注册失败） */
  board: boolean
}

/**
 * 在 agents.create 的 setup 窗口内把一个已挂载预设的 agent 组合成规划助手：
 * 注册 complete 规划师人设（压制预设编码提示）+ 逐名屏蔽执行类工具 + 看板实时注入。
 * 一切依赖缺失/抛错都只记日志软降级，绝不炸会话创建。
 */
export function composePlanner(
  agentCtx: PlannerAgentCtx,
  opts: {
    cwd: string
    log: (m: string) => void
    logErr: (m: string) => void
    /** 看板实时摘要渲染函数（每个模型步重算）；缺省 = 不注入 */
    board?: () => string
  },
): PlannerComposeResult {
  const result: PlannerComposeResult = { persona: false, denied: [], board: false }

  // 1) 人设：同名 shadow（最近作用域胜）+ complete（整个系统提示只剩这一段）
  let systemPrompt: SystemPromptFace | undefined
  try { systemPrompt = agentCtx.get('systemPrompt') as SystemPromptFace | undefined } catch { /* 服务缺失 */ }
  if (systemPrompt !== undefined && systemPrompt !== null && typeof systemPrompt.section === 'function') {
    try {
      systemPrompt.section({
        name: PLANNER_SECTION_NAME,
        order: 0,
        text: plannerPrompt(opts.cwd),
        complete: true,
      })
      result.persona = true
    } catch (e) {
      opts.logErr(`taskboard: planner persona failed ${messageOf(e)}`)
    }
  } else {
    opts.logErr('taskboard: systemPrompt service unavailable; planner persona not applied')
  }

  // 2) 工具围栏：逐名 restrict；未知名字（本部署没装该工具）抛错即跳过
  let tools: ToolsRestrictFace | undefined
  try { tools = agentCtx.get('tools') as ToolsRestrictFace | undefined } catch { /* 服务缺失 */ }
  if (tools !== undefined && tools !== null && typeof tools.restrict === 'function') {
    for (const name of PLANNER_DENIED_TOOLS) {
      try {
        tools.restrict({ deny: [name] })
        result.denied.push(name)
      } catch { /* 本部署无此工具名：无需屏蔽 */ }
    }
  } else {
    opts.logErr('taskboard: tools service unavailable; planner tool fence not applied')
  }

  // 3) AI工作面板 看板实时注入：context 的 text 是函数，每次模型步重算（live 数据，非创建时快照）
  if (opts.board !== undefined) {
    if (systemPrompt !== undefined && systemPrompt !== null && typeof systemPrompt.context === 'function') {
      try {
        systemPrompt.context({
          name: PLANNER_BOARD_CONTEXT_NAME,
          order: 70,
          text: () => {
            try {
              return opts.board!()
            } catch (e) {
              opts.logErr(`taskboard: board context render failed ${messageOf(e)}`)
              return ''
            }
          },
        })
        result.board = true
      } catch (e) {
        opts.logErr(`taskboard: planner board context failed ${messageOf(e)}`)
      }
    } else {
      opts.logErr('taskboard: systemPrompt.context unavailable; board injection not applied')
    }
  }

  opts.log(`taskboard: planner composed (persona=${result.persona}, denied=${result.denied.length} tools, board=${result.board})`)
  return result
}
