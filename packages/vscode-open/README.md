# @vlln/dsh-plugin-vscode-open

双半 dsh 插件（版本 1）：在会话头部操作区加一个「VSCode」按钮，点击后用本机 VSCode 打开当前会话所属工作区的文件夹。

- **Node half**（`src/index.ts`）：通过 `webServer` 注册 `POST /vscode/open` 路由，接收 `{ path }`，依次尝试 `code`、`open -a "Visual Studio Code"`、`code-insiders`、`open -a "Visual Studio Code - Insiders"` 打开目录。
- **浏览器 half**（`src/client/index.tsx`）：在 `conversation.session.header.actions` 注册「VSCode」按钮，解析当前会话所属工作区路径（`useWorkspaces` 反查 `sessionIds`，回退到会话 `cwd`），点击后 `fetch('/vscode/open')` 调用 Node half。

## 安装

```sh
# 从 monorepo 根（live link）
dsh plugin --profile web add link:/Users/denglian/mine/dsh/packages/vscode-open
```

## 开发

```sh
pnpm build         # src/ → .dsh-plugin/ 产物（node + client 两个 half）
pnpm typecheck     # 类型检查（根目录执行）
pnpm check         # 产物新鲜度校验
```

## 验证

1. 重启 web 后 Node half 生效（注册 `/vscode/open`）
2. 刷新页面，打开任意会话，会话标题栏右侧出现「VSCode」按钮
3. 点击 → 本机 VSCode 打开该会话所属工作区文件夹（按钮短暂显示 ✓ 已打开 / ✕ 失败）

## 改动生效

| 改动 | 生效方式 |
| --- | --- |
| `src/index.ts` | `pnpm build` + 重启 web（ESM 缓存） |
| `src/client/` | `pnpm build` + 刷新页面 |

## 移除

```sh
dsh plugin --profile web remove @vlln/dsh-plugin-vscode-open
```
