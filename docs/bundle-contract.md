# docs/bundle-contract.md

DSH 官方 bundle 插件契约（基于 dsh rc.6 源码、官方文档与 whale-girl 迁移实践核实，2026-08）。
官方开发文档：<https://deepseek-harness.github.io/deepseek-harness/develop/basic/>（第一个插件）、
<https://deepseek-harness.github.io/deepseek-harness/develop/basic/publish>（打包与安装）。

## 一句话

**一个 bundle 插件 = 一个 npm 包**：包根的 `package.json` 声明
`dsh.bundle.patch`（host 组合行）与 `dsh.client`（浏览器半边存在性），Node half 走
包 `main`，浏览器 half 走 `exports["./client"]` 指向的构建产物。

## TypeScript 主语言（本仓库约定）

- **源码一律在 `src/`**：Node half = `src/index.ts`；浏览器 half = `src/client/index.tsx`
  （TSX 经 esbuild `--jsx=automatic`，运行时走 `react/jsx-runtime` seed word）。
- **产物在 `.dsh-plugin/`**：`index.js`（Node half，ESM）+ `client.js`（浏览器 half，
  `__ModuleLoader__.load` 包装），**提交入库**——因此本地 `link:` 安装与 git/npm/tarball
  分发都不需要构建权限。改源码 → `node scripts/build.mjs`（或 `pnpm build`）重新生成。
- **类型**（根 devDependencies，版本与本地 dsh 安装对齐）：
  - `@deepseek-ai/cordis` → `import type { Context }`（Node half）
  - `@deepseek-ai/dsh-client-runtime/client` → `ClientContext`（= 增强后的 Context，
    已注入 `slots: SlotRegistry` 等浏览器服务）
- **已知类型缺口**：官方发布的 `SlotMap` 类型只声明了 `'root'` 一个槽位，实际槽位名是
  开放字符串。当前做法：插件内用本地结构类型收敛 `slots` 的最小类型面（单点断言）；
  插件变多后可在仓库内 `declare module '@deepseek-ai/dsh-client-ui-slots'` 增强
  `SlotMap` 获得完整 props 类型。
- **编译检查**：`pnpm typecheck`（tsc --noEmit，`verbatimModuleSyntax` 强制类型导入
  写 `import type`）；`pnpm check`（产物新鲜度，手改生成物被拒绝）。

### 分发形态（官方文档要点）

- git 安装拉的是**源码**：若产物不提交入库，作者必须提供自包含的 `prepare` 脚本
  （如 turtle-ui 用 tsdown 直接转译 src/），且用户需在 profile 的
  `pnpm-workspace.yaml` `allowBuilds` 白名单放行构建并锁定 commit。
- 本仓库选择**提交产物**，因此无 prepare、无构建授权要求；npm 发布时 `files` 字段
  携带 `.dsh-plugin` 与 `cordis.patch.yml`。
- 安装后可用 `dsh --profile web --dump-config` 验证层（会打印 `# == <包名>` 分层）。

## 包结构

```jsonc
// packages/<name>/package.json
{
  "name": "@vlln/dsh-plugin-hello",   // 包名即插件身份
  "type": "module",
  "main": "./.dsh-plugin/index.js",                // Node half（host 侧，构建产物）
  "exports": {
    ".": "./.dsh-plugin/index.js",
    "./client": "./.dsh-plugin/client.js",       // 浏览器 half（构建产物，随包分发）
    "./cordis.patch.yml": "./cordis.patch.yml",
    "./package.json": "./package.json"
  },
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" }, // host 组合补丁层
    "client": { "platform": "web" }              // 声明浏览器半边 → 进 __DSH_BOOT__
  }
}
```

```yaml
# cordis.patch.yml —— 把自己挂进组合（Loader entry）
- insert:
    - id: hello
      name: '@vlln/dsh-plugin-hello'
```

```ts
// src/index.ts —— Node half（host；构建为 .dsh-plugin/index.js）
import type { Context } from '@deepseek-ai/cordis'

export const name = '@vlln/dsh-plugin-hello'
export const inject: string[] = []
export function apply(ctx: Context): void { /* ctx.logger.info(...) */ }
```

```tsx
// src/client/index.tsx —— 浏览器 half 源码（构建为 .dsh-plugin/client.js）
// react / react/jsx-runtime 是 seed word，esbuild 标记 external，运行时由 client 模块表解析
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'

export const name = '@vlln/dsh-plugin-hello'

function View() {
  return <span>hello</span>
}

export const inject = ['slots']
export function apply(ctx: ClientContext): void {
  ctx.inject(['slots'], (scope) => {
    const slots = scope.slots as unknown as SlotsService  // 结构类型见 packages/hello
    slots.inject('conversation.composer.dock', () => slots.register(
      { name: 'conversation.composer.dock', id: 'hello', order: 10 },
      View,
    ))
  })
}
```

## 关键机制（源码核实）

### 安装与层栈

- `dsh plugin --profile web add <spec>` = 在 profile 目录跑 `pnpm add <spec>`，
  然后把解析到 `dsh.bundle.patch` 声明的依赖**自动并入 `dsh.profile.bundles`**
  层栈（按依赖顺序追加）；被移除或失去声明的依赖自动离开层栈。
  （实现：`dsh/lib/plugin-*.js` 的 `reconcilePlugins`。）
- 相对路径（`./packages/x`、`file:`/`link:`）会锚定到**执行命令的目录**。
- 组合顺序：`dsh.profile.bundles` 各 bundle 的 patch → profile 的
  `cordis.patch.yml` → `--patch` 覆盖。后写覆盖先写（按行 id）。
- 层栈之外：host 行也可以直接插进 profile 的 `cordis.patch.yml`
  （`- insert: - {id, name}`），适用于不进 bundle 的临时行。

### 浏览器 half 的发现与装载

- `@deepseek-ai/dsh-client-modules`（Node half）扫描**已启用的 Loader entry**
  （按 `entry.options.name` = 包名），对声明 `dsh.client.platform: "web"` 的包
  解析 `exports["./client"]`，把 bundle 内容哈希进 `window.__DSH_BOOT__` 图，
  经 `/plugins/<id>/client.js` 提供（id = 包名）。
- 浏览器侧 `__ModuleLoader__` 物化 factory，Cordis Loader 挂载 entry 并调用
  `apply(ctx)`。
- 构建产物契约（与官方包一致）：

```js
window.__ModuleLoader__.load({
  id: '<包名>',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    /* esbuild CJS 输出；react 等 seed word 保持 require 调用 */
    return module.exports   // { name, apply }
  },
})
```

### 浏览器 half 能 import 什么

运行时模块表（`@deepseek-ai/dsh-client-modules/client`）解析顺序：
**seed word → 壳自有模块 → 其他 graph 行**。已确认的 seed word 至少包括
`react`（`dsh-client-web` 的 `staticModules`：`"react": React`）。官方插件还
import `@deepseek-ai/cordis`、`@deepseek-ai/dsh-client-runtime/client`、
`@deepseek-ai/dsh-client-ui-primitives` 等（壳模块或他行）。**第三方库（如
Monaco）不在表内，必须 esbuild 打进自己的 bundle**（`--bundle`，不标 external）。

### UI 注册

静态 client 插件与动态插件同 API：`ctx.inject([...], scope => ...)` 声明硬依赖，
`scope.slots.inject(slot, () => scope.slots.register({name, id, order}, Component))`。
Slot 名/注册键/owner props 以 `Slots.listSubTree` 实时查询为准。注册 renderer 返回
React 元素。

## 生效规则

| 改动面 | 生效方式 | 原因 |
| --- | --- | --- |
| Node half 源码 | 重启 web | ESM 缓存：同 URL 二次 import 返回旧模块 |
| client 源码 | 重跑构建 + 刷新页面 | bundle 路由按请求读盘；改的是 client.js 内容 |
| 组合行/包安装 | 重启 web | 组合在 boot 时装载 |
| 纯静态资产 | 刷新页面即可 | 路由按请求读盘 |

`pnpm run dev:web`（dsh 源码仓库内的 watcher）运行时 client 改动可经
`dsh-client-hmr` 热更，无需手动重建。

## 已知环境事实

- 安装/移除写入 `~/.dsh/profiles/web/`，在会话工作区之外，Agent 执行需沙箱审批。
- git 托管依赖若带 prepare 脚本，需在 profile `pnpm-workspace.yaml` 的
  `allowBuilds` 白名单放行（CLI 会打印所需 key）。
- 浏览器 half 的 `dsh.client.inject` 边是信息性的（非强制约束）。
