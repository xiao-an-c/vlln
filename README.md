# README.md

本仓库是 @vlln 的 **dsh 插件 monorepo**（**TypeScript 主语言**）：`packages/*` 下每个
目录是一个独立的官方 bundle 插件包（host 组合行 + Node half + 浏览器 half），各自可
独立安装、移除、分发。

## 插件清单

| 包 | 说明 | 状态 |
| --- | --- | --- |
| `packages/hello`（`@vlln/dsh-plugin-hello`） | 最小双半示例：验证「安装 → 生效 → 浏览器渲染」全链路 | 已安装已激活 |
| `packages/vscode-open`（`@vlln/dsh-plugin-vscode-open`） | 会话头部「VSCode」按钮：用本机 VSCode 打开当前会话所属工作区 | 未安装 |
| `packages/frontend-slides`（`@vlln/dsh-plugin-frontend-slides`） | Frontend Slides 幻灯片制作（纯 skill，无 Web UI）：注册 `frontend-slides` skill + `frontend_slides` 工具（skill 内容取自工作区 `frontend-slides/` 仓库） | 已安装（重启 web 生效） |
| `packages/noiz-voice`（`@vlln/dsh-plugin-noiz-voice`） | NoizAI 语音套件（纯 skill，无 Web UI）：注册 tts/characteristic-voice/sound-fx/speech-to-text/video-translation/daily-news-caster/chat-with-anyone 七个 skill + `noiz_voice` 工具（本地 Kokoro 免费合成，模型在 `voice-output/`） | 已安装（重启 web 生效） |
| `packages/better-sidebar-services`（`@vlln/dsh-plugin-better-sidebar-services`） | 服务启动器 better-sidebar 页签：自动扫描当前会话工作区发现 NodeJS/Java 服务（浅层，不扫依赖树），树形快捷方式一键启停 + 实时日志查看 + 可选额外根目录/自定义命令 | 已安装（重启 web 生效） |
| `packages/taskboard`（`@vlln/dsh-plugin-taskboard`） | AIDO（爱做）· AI 任务清单看板：工作区自动同步为项目 + 分类过滤 + 七状态任务生命周期 + 乐观版本 CAS + 人类专属验收 + 自动派工 Worker（执行模式按需选择，cwd 跟随工作区）+ Worker 会话分组/命名；浏览器 half 为 TSX 声明式 UI（严格类型，附 jsdom 内存浏览器冒烟测试） | 已安装（重启 web 生效） |

## 快速开始

### 开发安装（live link，源码改动即时可见）

```sh
# 在 monorepo 根执行；`link:` 使 profile 的 node_modules 与源码保持符号链接
dsh plugin --profile web add link:./packages/hello
```

安装后 `dsh` 会自动把带 `dsh.bundle` 声明的包并入 `dsh.profile.bundles` 层栈
（见 `~/.dsh/profiles/web/package.json`），无需手改组合文件。

### 常用命令

```sh
pnpm install        # 安装 devDependencies（typescript / @deepseek-ai/cordis / @types 等）
pnpm typecheck      # tsc --noEmit 类型检查
pnpm build          # 编译所有包：src/ → .dsh-plugin/ 产物（node + client 两个 half）
pnpm build:node     # 只编译 Node half
pnpm build:client   # 只编译 client half
pnpm check          # 产物新鲜度校验（CI 用，手改生成物会被拒绝）
```

### 生效规则（见 docs/bundle-contract.md）

| 改动面 | 生效方式 |
| --- | --- |
| Node half（`src/index.ts`） | `pnpm build` + **重启 web**（ESM 缓存） |
| client 源码（`src/client/`） | `pnpm build` + **刷新页面**即可（assets 路由按请求读盘） |
| 新增/移除插件 | 重跑 `dsh plugin ... add/remove` 后**重启 web** |

### 移除

```sh
dsh plugin --profile web remove @vlln/dsh-plugin-hello
```

### 分发（发布到 GitHub 后，与 whale-girl 同款）

```sh
dsh plugin --profile web add github:vlln/dsh-plugins#main
```

产物已提交入库，git 安装无需 prepare 构建授权。git 托管依赖若有 prepare 脚本，pnpm
首次安装会拦截构建，需在 profile 的 `pnpm-workspace.yaml` 加 `allowBuilds` 白名单
（CLI 会打印具体指引）。

## 文档

- [docs/bundle-contract.md](docs/bundle-contract.md) —— 官方 bundle 插件契约 + TS 约定（已核实）
- [docs/AGENTS.md](docs/AGENTS.md) —— 本仓库开发约定
