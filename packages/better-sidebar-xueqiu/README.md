# @vlln/dsh-plugin-better-sidebar-xueqiu

雪球行情 better-sidebar 页签（fork 自 [kangjinghang/dsh-xueqiu](https://github.com/kangjinghang/dsh-xueqiu) v1.22.10，按本仓库规范重制）。

## 命名规则

本仓库内依赖 `dsh-better-sidebar` 的插件以 `better-sidebar-` 前缀开头，如 `@vlln/dsh-plugin-better-sidebar-xueqiu`。
```
packages/
  better-sidebar-xueqiu/   # 依赖 better-sidebar 的 tab 系统
  vscode-open/             # 不依赖 better-sidebar
  noiz-voice/              # 不依赖 better-sidebar
```

## 形态

- **面板 = better-sidebar 侧栏页签**（`ctx.betterSidebar.registerTab('xueqiu:market')`）：
  开合动画 / 拖宽 / 分屏 / 浮窗 / 会话隔离 / 持久化全部复用宿主能力。
  入口通过 better-sidebar 的 **+ 菜单**「雪球行情」打开（single 实例，重复打开聚焦）。
- 面板内容：四大指数 + 自选行情（表头排序/价格闪烁）、热榜、搜索（股票/帖子）、
  7×24 快讯、个股详情（K线蜡烛图 KLineChart v10 / 分时 / 财务 / 热议用户）、登录。
- **关注时间线 + 留言**（第五个子页签「关注」，需登录）：拉取雪球首页关注流
  （`v4/statuses/home_timeline.json`），点击帖子查看留言（`statuses/v3/comments.json`），
  均支持 `max_id` 向下翻页；帖子关联个股时 `$代码` 按钮直达详情；
  轮询跟随设置页内容间隔，翻页读历史时不自动重置。
  这两个接口被雪球 WAF 按 URL 盯防（curl/Node 的 TLS 指纹一律吃 JS 挑战，浏览器完整
  Cookie 也救不了；GUI 页面直接跨域 fetch 会被按 Origin 识别同样挑战）：curl 直连先试，
  被挑战后自动回落**浏览器通道**——host 进程内维持**单条持久 CDP 连接**（懒建立、
  30s 心跳保活、断线自动重连；Chrome 的「允许远程调试」确认因此每次浏览器会话最多
  弹一次，而不是每次轮询都弹），连本机日常 Chrome（CDP `127.0.0.1:9222`，可用环境
  变量 `XQ_CDP_PORT` 覆盖）的浏览器级 WebSocket（新版 Chrome 免 GUID 的
  `/devtools/browser`），在已登录的雪球标签页上下文执行同源 `fetch` 取数；无雪球
  标签页时**后台静默**开一个（`background:true` 不抢焦点）并持续复用，attach 会话按
  target 缓存。**不经 shell 服务、不触发 DSH 命令审批弹窗**；结果照常进 TTL 缓存与
  in-flight 去重，被挑战过的路径自动记忆、后续跳过 curl 直走浏览器。宿主缺 node:http
  的极端环境才回落 shell 子进程（会走审批）。
- **设置页（⚙）**：自动刷新开关、行情/热榜快讯刷新间隔（盘中节奏，休市自动放缓 3 倍）、
  价格闪烁动画；改动即时保存到 `.xueqiu-ui-state.json`，重启后仍生效。
- **一键获取 Cookie**：host 半启动独立 headful Chrome（CDP 随机端口），用户在弹出窗口
  登录雪球后，内联 stdlib WebSocket worker 抓请求头里的 `xq_a_token` 自动校验落盘
  （全程 `shell` 服务，零新依赖；手动粘贴仍保留）。
- **Agent 工具 6 个**：`xueqiu_quote` / `xueqiu_kline` / `xueqiu_search` / `xueqiu_hot` /
  `xueqiu_news` / `xueqiu_kol`，四种结果渲染为对话内卡片。

## 数据层（Node half）

请求闸门（并发 2 + 100ms 间隔 + 30s 看门狗）· TTL 缓存 + in-flight 去重
（缓存时长随设置页间隔自适应：行情 2–10s / 热榜 ≥30s / 快讯 ≥15s / 关注时间线 ≥30s，未配置时用默认值）·
错误分类重试（匿名 Cookie 自愈 / 限频指数退避 / **WAF 挑战自动回落浏览器通道**）·
登录态云端自选 10 分钟同步 · RPC 路由 `POST /xq-rpc`（回环 + 同源 Origin 双栅栏，1MB 上限）。

## 安装

```sh
# 从 monorepo 根（live link）
dsh plugin --profile web add link:./packages/better-sidebar-xueqiu
```

依赖 [dsh-better-sidebar](https://github.com/omdsh-dev/DSH-better-sidebar) ≥0.12（`ctx.betterSidebar` 服务）；
未安装时面板不出现，但 Agent 工具与 RPC 仍可用。

## 开发

```sh
pnpm typecheck                          # 类型检查（根目录执行）
node scripts/build.mjs better-sidebar-xueqiu   # src/ → .dsh-plugin/ 产物
pnpm check                              # 产物新鲜度校验
```

改动生效：Node half → build + 重启 web；client half → build + 刷新页面。

## 验证

1. better-sidebar 的 **+ 菜单** →「雪球行情」→ 右面板展开并激活页签
2. 数据渲染（指数卡 + 自选行情），子页签（行情/热榜/搜索/快讯）可切换，页签栏滚动时置顶
3. 详情页 K线/分时正常
4. 登录框「一键获取 Cookie」→ 弹出 Chrome → 登录 → 自动完成
5. 页签行「⚙ 设置」→ 关闭自动刷新后不再有周期性 `/xq-rpc` 轮询（手动「刷新」仍可用）；
   行情间隔改 10 秒（盘中）后约每 10 秒轮询；刷新页面后设置保留
6. 登录后切「关注」页签 → 关注流帖子列表；滚动/「加载更早」翻页；
   点帖子 → 留言列表（可翻页）→ Esc 或「← 返回」；未登录时显示登录引导
7. 对话内问「茅台现在多少钱」→ `xueqiu_quote` 卡片

## 移除

```sh
dsh plugin --profile web remove @vlln/dsh-plugin-better-sidebar-xueqiu
```