// @vlln/dsh-plugin-taskboard 浏览器 half：会话回放查看器（DSH-15）。
// 已结束 Worker 会话在主界面打不开时的内置兜底：经 taskboard.session.transcript 拉取
// 持久化事件流（含核心 session.list 永久过滤的无 cwd 历史会话），按 指令/Worker/工具
// 三类条目只读展示。定位与 Esc 语义同 TModal/EModal（面板级 .tb-modal，捕获阶段独占
// Esc，防止同一次按键穿透关掉看板）。
import { useEffect, useState } from 'react'
import { call } from '../rpc'
import { truncate } from '../util'
import type { TranscriptData, TranscriptEntry } from '../types'

/** 条目角色文案 */
const ROLE_LABELS: Record<TranscriptEntry['k'], string> = {
  user: '指令',
  assistant: 'Worker',
  tool: '工具调用',
  'tool-result': '工具结果',
}

export function SModal(props: { sessionId: string; onClose: () => void }) {
  const { sessionId, onClose } = props
  const [data, setData] = useState<TranscriptData | null>(null)
  const [error, setError] = useState('')

  useEffect(function () {
    let alive = true
    call<TranscriptData>('taskboard.session.transcript', { sessionId })
      .then(function (d) { if (alive) setData(d) })
      .catch(function (e: unknown) { if (alive) setError(e instanceof Error ? e.message : String(e)) })
    return function () { alive = false }
  }, [sessionId])

  // Esc 关闭：捕获阶段独占处理（stopPropagation 防止同一次按键穿透到看板浮层）
  useEffect(function () {
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
    document.addEventListener('keydown', onKey, true)
    return function () { document.removeEventListener('keydown', onKey, true) }
  }, [onClose])

  return (
    <div className="tb-modal" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="tb-sv" role="dialog" aria-modal="true" aria-label="会话回放">
        <div className="tb-sv-h">
          <strong>会话回放</strong>
          <span
            className="tb-sub"
            style={{ fontFamily: 'var(--dsh-font-mono,ui-monospace,monospace)' }}
          >
            {truncate(sessionId, 34)}{data?.running === true ? ' · 运行中' : ' · 已结束'}
          </span>
          <span className="tb-spacer" />
          <button className="tb-x" onClick={onClose} aria-label="关闭">✕</button>
        </div>
        <div className="tb-sv-body tb-scroll">
          {error !== '' ? (
            <div className="tb-sv-empty">会话不存在或已被删除（{error}）</div>
          ) : data === null ? (
            <div className="tb-sv-empty">加载中…</div>
          ) : data.found !== true ? (
            <div className="tb-sv-empty">会话不存在或已被删除</div>
          ) : data.entries.length === 0 ? (
            <div className="tb-sv-empty">（无可展示的会话内容）</div>
          ) : (
            data.entries.map((entry, index) => (
              <div className={`tb-sv-row tb-sv-${entry.k}`} key={index}>
                <span className={`tb-sv-role tb-sv-r-${entry.k}`}>{ROLE_LABELS[entry.k]}</span>
                <span className="tb-sv-txt">
                  {entry.k === 'tool' ? (
                    <>
                      <code>{entry.name}</code>
                      {entry.args !== undefined && entry.args !== '' && (
                        <span className="tb-sv-args">{entry.args}</span>
                      )}
                    </>
                  ) : (
                    entry.text
                  )}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
