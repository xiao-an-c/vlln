# AGENTS.md — 本仓库开发约定

<!-- 常驻层：每个 session 都必须进入上下文的规则。每条自包含、链接它的家。 -->

## 契约（硬规则）

- 每个 `packages/*` 目录是一个**官方 bundle 插件包**：包根 `package.json` 必须带
  `dsh.bundle.patch`（→ 自己的 `cordis.patch.yml`）与 `main`/`exports`；有浏览器半边
  的包必须声明 `dsh.client.platform: "web"` 且 `exports["./client"]` 指向构建产物。
  权威契约见 [docs/bundle-contract.md](docs/bundle-contract.md)。
- **TypeScript 是唯一源码语言**：Node half 写 `src/index.ts`，浏览器 half 写
  `src/client/index.tsx`；`type` 导入必须用 `import type`（verbatimModuleSyntax）。
- **生成物一律不手改**：`.dsh-plugin/index.js` 与 `.dsh-plugin/client.js` 由
  [scripts/build.mjs](../scripts/build.mjs) 生成，改 `src/`；新鲜度由 `pnpm check`
  守护。产物提交入库（分发免 prepare）。
- **行 name = 包名**：`cordis.patch.yml` 的 insert 行 `name:` 必须是包名
  （client-modules 按 Loader entry 的包名扫描 `dsh.client`）；`__ModuleLoader__.load`
  的 id 也必须是包名。
- **浏览器 half 只能 import 模块表内的东西**（seed word `react` 等 / 壳模块 / 其他行）；
  第三方库必须 esbuild 打进自己的 bundle（build.mjs 已处理 externals，勿自行追加
  external 除非确知目标在模块表内）。
- 每个非平凡改动在同一提交内更新对应 README/文档。

## 注释规范

- **文件头**：每个 `src/` 源码文件顶部用 `//` 行块注明 `// @vlln/dsh-plugin-<包短名>
  <half/模块名>：<一句话职责>。`，需要时再补 1~4 行（职责边界 / 协作关系 / 关键约定）。
- **导出符号**：`export` 的 function/interface/type/const/class 补 `/** 中文 TSDoc */`
  （职责、参数、返回值、副作用）；简单自明的（如一行 re-export）不硬凑。
- **复杂内部逻辑**：给「为什么」而不是复述代码；分节用 `// ---- xxx ----` 横幅。
- **全中文**、简洁、信息密度高；注释必须与代码实际行为一致，禁止臆测。
- 生成物（`.dsh-plugin/*.js`）与测试脚本不按此规范回填注释。

## 生效规则

| 改动面 | 生效方式 |
| --- | --- |
| Node half 源码（`src/index.ts`） | `pnpm build` + 重启 web（ESM 缓存） |
| client 源码（`src/client/`） | `pnpm build` + 刷新页面 |
| 组合行/安装 | `dsh plugin --profile web add/remove` + 重启 web |

## 流程

- `pnpm typecheck` 必须通过再提交（tsc --noEmit）。
- `git status` 有未暂存改动时禁用 `git add -A`——显式路径 add。
- 未被明确要求时不推送、不合并、不发布。
- 安装/移除写 `~/.dsh/profiles/web/`（工作区外），Agent 执行需沙箱审批，属正常现象。
