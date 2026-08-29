// @vlln/dsh-plugin-taskboard 浏览器 half：详情抽屉底部的评论输入框（人类回复）。
// DSH-8 四轮反馈（与「新建任务」弹窗的编辑器认真比对、完全统一）：
//   评论框 = MdEditor 本体，不再有任何额外包装：行内只有 textarea + 右上角内部悬浮 ⛶，
//   没有 行内「发送」按钮、没有 编辑/预览 seg（同创建任务弹窗）；
//   提交走 Ctrl/⌘+Enter 或全屏头部「发送」，失败由 MdEditor 就地显示、成功才清空输入。
import { useState } from 'react'
import { MdEditor } from './MdEditor'

export function CmtBox(props: { onSend: (body: string) => Promise<unknown> }) {
  const [value, setValue] = useState('')
  // 空/失败 reject 给 MdEditor 就地显示；成功才清空输入（全屏由 MdEditor 的 onSubmit resolve 后自关）
  function send(): Promise<void> {
    const body = value.trim()
    if (body === '') return Promise.reject(new Error('评论内容为空'))
    return Promise.resolve(props.onSend(body)).then(() => { setValue('') })
  }
  return (
    <div className="tb-cmtwrap">
      <MdEditor
        value={value}
        onChange={setValue}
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
