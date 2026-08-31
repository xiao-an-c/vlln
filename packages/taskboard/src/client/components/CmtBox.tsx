// @vlln/dsh-plugin-taskboard 浏览器 half：详情抽屉底部的评论输入框（人类回复）。
// DSH-8 四轮反馈（与「新建任务」弹窗的编辑器认真比对、完全统一）：
//   评论框 = MdEditor 本体，不再有任何额外包装：行内只有 textarea + 右上角内部悬浮 ⛶，
//   没有 行内「发送」按钮、没有 编辑/预览 seg（同创建任务弹窗）；
//   提交走 Ctrl/⌘+Enter 或全屏头部「发送」，失败由 MdEditor 就地显示、成功才清空输入。
// DSH-19：评论草稿按任务记录（localStorage，见 ../draft.ts）——未发送内容在关闭抽屉、
//   切换任务、重开看板乃至刷新页面后仍在；发送成功才清除。静默恢复（无任何「恢复」提示），
//   内容非空时用 × 清空按钮一键清空（同步移除草稿）。
import { useEffect, useState } from 'react'
import { MdEditor } from './MdEditor'
import { clearDraft, commentDraftKey, loadDraft, saveDraft } from '../draft'

export function CmtBox(props: { /** 所属任务 id：草稿作用域键（调用方宜再传 key=<taskKey> 让任务切换即重挂载） */ taskKey: string; onSend: (body: string) => Promise<unknown> }) {
  const { taskKey } = props
  // DSH-19：挂载即静默恢复该任务的评论草稿（无提示）
  const [value, setValue] = useState(() => loadDraft(commentDraftKey(taskKey)))

  // 兜底：调用方没传 key、组件未重挂而 taskKey 变化（切换任务）时，重读对应任务的草稿
  useEffect(function () {
    setValue(loadDraft(commentDraftKey(taskKey)))
  }, [taskKey])

  function change(next: string): void {
    setValue(next)
    // 每次输入即落盘：传空串（含 × 清空）即移除草稿条目
    saveDraft(commentDraftKey(taskKey), next)
  }

  // 空/失败 reject 给 MdEditor 就地显示；成功才清空输入与草稿（全屏由 MdEditor 的 onSubmit resolve 后自关）
  function send(): Promise<void> {
    const body = value.trim()
    if (body === '') return Promise.reject(new Error('评论内容为空'))
    return Promise.resolve(props.onSend(body)).then(function () {
      setValue('')
      clearDraft(commentDraftKey(taskKey))
    })
  }

  return (
    <div className="tb-cmtwrap">
      <MdEditor
        value={value}
        onChange={change}
        clearable
        rows={3}
        maxLength={20000}
        onSubmit={send}
        placeholder="追加评论…（支持 Markdown，Ctrl/⌘+Enter 发送）"
        title="评论 · 全屏输入"
        submitLabel="发送"
      />
    </div>
  )
}
