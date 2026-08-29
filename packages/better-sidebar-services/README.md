# @vlln/dsh-plugin-better-sidebar-services

服务启动器 better-sidebar 页签：把「翻终端、敲命令、开窗口看日志」变成侧栏里一键点按。
**零配置**：自动扫描当前会话工作区（页签 `scope.cwd`，缺省回落宿主
`sandboxPolicy.workspaceRoot`）发现 NodeJS / Java 服务（浅层，**不扫依赖树**），以
**树形快捷方式**（根目录 → 项目 → 启动目标）呈现，支持一键启停与实时日志查看；
设置页仅用于可选的额外根目录与自定义命令。

## 命名规则

本仓库内依赖 `dsh-better-sidebar` 的插件以 `better-sidebar-` 前缀开头（如
`@vlln/dsh-plugin-better-sidebar-xueqiu`）。

## 形态

- **面板 = better-sidebar 侧栏页签**（`services:panel`，single 实例，+ 菜单「服务」）：
  开合/拖宽/浮窗/持久化全部复用宿主能力；better-sidebar 未安装时页签不出现，
  RPC 与自定义命令仍可用。
- **树形快捷方式**：根目录分组折叠 → 项目节点（node / java 徽标）→ 启动目标叶子；
  状态点（绿=运行 / 黄=启动中 / 灰=停止 / 红=异常退出）+ ▶/■ 按钮 + 运行时长。
  单项目根目录与多项目文件夹天然通吃（根自身是项目 → 单项目树；否则看一级子目录）。
- **自动扫描根（零配置）**：会话工作区 = 自动扫描根；切换会话/工作区自动跟随
  （生效根集合变化才重扫，轮询零成本）；标题栏显示当前工作区名。
- **日志查看器**：点选目标 → 下方日志面板；1s 增量轮询（`since=seq` 断点续传），
  页签切走自动暂停（`props.visible`），自动滚动 / 暂停 / 清空；stdout/stderr 分色，
  自动剥离 ANSI 色码。
- **设置页（可选）**：额外扫描根目录（当前工作区之外还想管的目录）、
  自定义命令条目（任意 `{ 名称, 工作目录, 命令, 参数 }`，不受探测器限制）。

## 发现规则（浅层，不做依赖树分析）

- **标记制递归浅扫**：从根向下最多 3 层，只认目录里的项目标志文件
  （package.json / pom.xml / build.gradle）；命中即停 —— 已识别的可启动项目不再向内
  递归；依赖/产物目录（node_modules / target / build / dist / .git / .idea …）
  任何层级都不进入。
- **多模块工程下钻**：Maven 聚合 pom（含 `<module>`）与 Gradle 多模块
  （settings.gradle 含 include）继续向下找可启动的子模块；Maven 父 pom 不生成
  spring-boot:run（在父上必然找不到主类）。如 `wx/guanzou-sms/SMS4J`（12+ 模块）
  能直达其中的 spring-boot example 模块。
- **node**：读 `package.json` → 名字像起服务的 scripts（`dev/start/serve/preview/debug`
  及 `:` `-` `_` 变体；排除 test/lint/build 等精确名），每项目至多 6 个；
  包管理器按 lockfile 推断（pnpm-lock → pnpm，yarn.lock → yarn，否则 npm）；
  无可启动 script 时回落 `main` 字段（或 `index.js`）→ `node <main>`。
- **java**：`pom.xml` 含 spring-boot-maven-plugin → `mvn spring-boot:run`（有可执行的
  `./mvnw` 优先）；`build.gradle(.kts)` 含 Spring Boot/bootRun → `./gradlew bootRun`；
  已构建产物 `target/*.jar`、`build/libs/*.jar`（跳过 sources/javadoc/tests/original，
  取最新两个）→ `java -jar`。**不碰 ~/.m2，不跑 dependency:tree。**
- **java 弱信号推断**：pom 声明 spring-boot-starter + 存在 `src/main/resources/application.*`
  的非容器工程（IDE 运行型，插件未声明/未被父 pom 管理）→ `mvn spring-boot:run（推断）`；
  插件确实无法解析时启动日志会给出明确报错，可用自定义命令兜底。
- 保护栏：根目录顶层条目 > 300 拒扫（防误加 `~`）；每根至多 100 个项目、
  4000 次目录访问。

## 项目描述文件（复杂项目：dsh.services.json）

自动探测覆盖不了的复杂项目（微服务多模块、特殊 flags、环境变量、组合启动），在项目根放一个
**`dsh.services.json`** 即可——清单是权威来源：命中后该项目只用清单目标（不再叠加自动探测、
不再向内递归），并在项目行显示**按组一键启动**按钮（列出顺序 = 启动顺序）。纯 JSON，无注释：

```json
{
  "name": "项目显示名",
  "targets": [
    {
      "name": "system",
      "cwd": "cloudglobal-platform",
      "command": "mvn",
      "args": ["-s", "settings.xml", "-o", "-pl", "cloudglobal-module-system/cloudglobal-module-system-server", "spring-boot:run", "-Dspring-boot.run.profiles=local"],
      "env": { "JAVA_HOME": "/opt/homebrew/opt/openjdk@17" },
      "port": 48081,
      "desc": "system 微服务"
    }
  ],
  "groups": [
    { "name": "全部", "targets": ["system", "frontend"] }
  ]
}
```

- `targets[].cwd` 相对清单目录；`env` 覆盖继承环境变量；`port` 仅展示；`desc` 显示在目标行
- `groups` 可选；未声明但目标 >1 时合成「全部」组；组启动 = 按列出顺序逐个 start（失败即中断并在头部报错）
- 实例见 `/Users/denglian/wx/项目评估/code/dsh.services.json`（11 个目标 + 全部/后端/前端三组）
- 校验：name 项目内唯一、command 必填；清单无效（JSON 坏 / 无有效目标）时目录按普通目录处理
- 上限：30 目标 / 10 组

## 扩展点

新语言/运行时（Python、Docker、Makefile…）只需实现 `ServiceDetector`
（`src/detectors/types.ts`）并加入 `DETECTORS` 数组——扫描器、进程管理、UI 全自动跟随。

## 数据层（Node half）

- **进程管理**（`process.ts`）：`node:child_process.spawn`（独立进程组，`FORCE_COLOR=0`）；
  状态机 `starting → running → stopped|exited`；停止 = SIGTERM 进程组 → 3s 宽限 →
  SIGKILL（可端掉 npm/maven 拉起的整棵子树）；process exit 钩子兜底强杀。
  子进程生命周期绑定 DSH web（重启即回收）；detached 模式见「未来扩展」。
- **日志环形缓冲**：每目标 seq 单调递增，上限 2000 行 / 256KB，超出裁最旧
  （客户端以 `trimmed` 标记感知丢段）。
- **RPC**：`POST /services/api/rpc`（webServer 前缀路由，回环 + 同源 Origin 双栅栏，
  1MB 上限）。actions：`tree / scan / start / stop / logs / logs.clear / config.get /
  config.put / workspace`。
- **配置**：`~/.dsh/better-sidebar-services/config.json`（机器级全局，原子落盘，
  只存可选的额外根目录与自定义命令；读端规范化写端 sanitize：绝对路径化、去重、
  数量钳制 20 根 / 30 自定义）。会话工作区自动根不落盘，随会话实时解析。

## 安装

```sh
# 从 monorepo 根（live link）
dsh plugin --profile web add link:./packages/better-sidebar-services
```

依赖 [dsh-better-sidebar](https://github.com/omdsh-dev/DSH-better-sidebar) ≥0.12
（`ctx.betterSidebar` 服务）；未安装时面板不出现，但 RPC 仍可用。
改动生效：Node half → build + 重启 web；client half → build + 刷新页面。

## 开发

```sh
pnpm typecheck                                # 类型检查（根目录执行）
node scripts/build.mjs better-sidebar-services # src/ → .dsh-plugin/ 产物
pnpm check                                    # 产物新鲜度校验
```

## 验证

1. better-sidebar **+ 菜单** →「服务」→ 树面板出现，自动显示当前工作区，
   层级 = 工作区 → 项目 → 目标，依赖包目录不出现（零配置，无需先开设置）
2. 启动一个 Node `dev` 服务 → 状态变绿、日志实时滚动；■ 停止 → 进程组退出、状态变灰
3. Java 项目（spring-boot:run / java -jar）同样跑通
4. 日志：切走页签暂停轮询、清空生效；重启 web 后旧子进程被回收
5. 设置页增删根目录 / 自定义命令 → 「保存并重新扫描」即时生效；
   `~/.dsh/better-sidebar-services/config.json` 落盘、重启保留
6. 本机裸调被栅栏拒绝：`curl -X POST http://127.0.0.1:3080/services/api/rpc`（无 Origin）→ 403

## 移除

```sh
dsh plugin --profile web remove @vlln/dsh-plugin-better-sidebar-services
```

## 未来扩展

- 更多探测器：Python（venv/uvicorn）、Docker Compose、Makefile
- Agent 工具（`service_ctl`：让 AI 查树 / 启停 / 拉日志）
- 开机恢复上次运行集合、detached 模式（脱离 DSH 生命周期）、日志落盘与检索、
  页签 badge 显示运行数
