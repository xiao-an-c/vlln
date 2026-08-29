// @vlln/dsh-plugin-vscode-open 浏览器 half（构建前源码）。
// 契约：TS 模块命名导出 name / inject / apply；由 scripts/build.mjs 打包为
// .dsh-plugin/client.js（__ModuleLoader__.load 包装）。
// 交互（版本 1）：在会话头部操作区（conversation.session.header.actions）放一个
// "VSCode" 按钮，点击后用本机 VSCode 打开当前会话所属工作区的文件夹：
// 通过 fetch POST /vscode/open 让 host 半启用执行。
//
// 可用性策略：按钮永远可点（仅 busy 时禁用），路径未解析时点击给出可见错误反馈，
// 避免"按钮存在但点了没反应"的观感问题。
import { useEffect, useState } from 'react'
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'

/** 插件唯一标识：需与 Node half 的 name 一致，宿主按它配对两个 half。 */
export const name = '@vlln/dsh-plugin-vscode-open'
/** 声明依赖宿主的 slots 服务（槽位注册表）。 */
export const inject = ['slots']

/**
 * slots 服务的本地结构类型。官方发布类型里的 SlotMap 只声明了 'root'，实际槽位名是
 * 开放字符串（以 Slots.listSubTree 实测为准）；这里按运行时契约收敛出最小类型面。
 */
interface SlotsService {
  inject(name: string, register: () => unknown): () => void
  register(options: { name: string; id: string; order?: number }, component: unknown): unknown
}

type SnapshotSelector<T> = <S>(sel: (s: T) => S, eq?: (a: S, b: S) => boolean) => S
interface WorkspaceView {
  workspaceId: string
  path: string
  title: string
  sessionIds: string[]
}
interface SessionSummary {
  sessionId: string
  cwd?: string
}
interface SessionListState {
  byId: Record<string, SessionSummary | undefined>
}

const CSS = `
.ovs-open-vscode {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 26px;
  padding: 0 10px;
  font-size: 12px;
  line-height: 1;
  white-space: nowrap;
  color: var(--dsw-alias-label-secondary);
  background: transparent;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 6px;
  cursor: pointer;
}
.ovs-open-vscode:hover:not(:disabled) {
  color: var(--dsw-alias-brand-primary);
  border-color: var(--dsw-alias-brand-primary);
  background: var(--dsw-alias-bg-layer-1);
}
.ovs-open-vscode:disabled { opacity: 0.5; cursor: default; }
.ovs-open-vscode[data-kind='ok'] { color: var(--dsw-alias-state-success-primary); }
.ovs-open-vscode[data-kind='err'] { color: var(--dsw-alias-state-error-primary); }
`

/**
 * 会话头「VSCode」按钮：解析当前会话目录 → fetch Node half 打开。
 * 路径解析两级兜底：先在工作区列表找包含本会话的工作区 path，
 * 找不到再退回会话自身的 cwd；都取不到则点击时提示错误。
 * 按钮文案三态：空闲 VSCode / busy 打开中 / 结果 ✓ 已打开 或 ✕ 失败，
 * 结果 4 秒后自动清除（见下方 useEffect）。
 */
function OpenInVscodeAction(props: {
  sessionId: string
  useWorkspaces?: SnapshotSelector<{ items: WorkspaceView[] }>
  useSessions?: SnapshotSelector<SessionListState>
}) {
  const { sessionId, useWorkspaces, useSessions } = props
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; detail?: string } | null>(null)

  // 容错：hook 未注入时不崩溃（理论上有，但防御性处理）。
  const items: WorkspaceView[] =
    typeof useWorkspaces === 'function' ? useWorkspaces((s) => s.items) : []
  const session: SessionSummary | undefined =
    typeof useSessions === 'function' ? useSessions((s) => s.byId[sessionId]) : undefined

  const path: string | null = (() => {
    if (Array.isArray(items)) {
      const ws = items.find((w) => Array.isArray(w.sessionIds) && w.sessionIds.includes(sessionId))
      if (ws && typeof ws.path === 'string' && ws.path.length > 0) return ws.path
    }
    if (session && typeof session.cwd === 'string' && session.cwd.length > 0) return session.cwd
    return null
  })()

  useEffect(() => {
    if (!status) return
    const t = setTimeout(() => setStatus(null), 4000)
    return () => clearTimeout(t)
  }, [status])

  const onClick = async () => {
    if (busy) return
    if (!path) {
      console.log('[vscode-open] no path', { sessionId, workspaceCount: items.length, cwd: session?.cwd })
      setStatus({ kind: 'err', detail: '无法确定当前会话的工作区目录' })
      return
    }
    setBusy(true)
    setStatus(null)
    try {
      const res = await fetch('/vscode/open', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path }),
      })
      const data = await res.json().catch(() => null)
      setStatus({ kind: data && data.ok ? 'ok' : 'err' })
    } catch (err) {
      console.error('[vscode-open] fetch failed', err)
      setStatus({ kind: 'err' })
    } finally {
      setBusy(false)
    }
  }

  const label = busy
    ? '打开中…'
    : status
      ? status.kind === 'ok'
        ? '✓ 已打开'
        : '✕ 失败'
      : 'VSCode'
  return (
    <button
      type="button"
      className="ovs-open-vscode"
      data-kind={status ? status.kind : undefined}
      title={
        path
          ? `用 VSCode 打开 ${path}`
          : `当前会话无法确定目录（工作区 ${items.length} 个${session?.cwd ? `，会话 cwd ${session.cwd}` : '，无 cwd'}）`
      }
      disabled={busy}
      onClick={onClick}
    >
      {label}
    </button>
  )
}

/**
 * 插件激活入口：注入按钮样式表 + 向 conversation.session.header.actions
 * 槽位注册 OpenInVscodeAction。样式随插件卸载自动移除。
 */
export function apply(ctx: ClientContext): void {
  console.log('[vscode-open] client half loaded')
  // 按钮样式：本包自己的样式表，随插件卸载清理。
  ctx.effect(() => {
    const style = document.createElement('style')
    style.textContent = CSS
    document.head.appendChild(style)
    return () => {
      style.remove()
    }
  })

  const slots = ctx.slots as unknown as SlotsService
  slots.inject('conversation.session.header.actions', () =>
    slots.register(
      { name: 'conversation.session.header.actions', id: 'open-in-vscode', order: 30 },
      OpenInVscodeAction,
    ),
  )
}
