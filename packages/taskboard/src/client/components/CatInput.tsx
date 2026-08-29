// @vlln/dsh-plugin-taskboard 浏览器 half：分类行内输入框（新建 / 重命名共用，Enter 确认 Esc 取消）。
import { useState, useRef, useEffect } from 'react'

export function CatInput(props: {
  initial?: string
  placeholder?: string
  onOk: (name: string) => void
  onCancel: () => void
}) {
  const { initial = '', placeholder = '分类名称', onOk, onCancel } = props
  const [value, setValue] = useState(initial)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  function confirm() {
    const trimmed = value.trim()
    if (trimmed !== '') onOk(trimmed)
  }

  return (
    <div className="tb-newcat">
      <input
        ref={inputRef}
        value={value}
        placeholder={placeholder}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') confirm()
          if (e.key === 'Escape') {
            // Esc 取消只收自己：stopPropagation 防止冒泡到看板浮层的 Esc 关闭（六轮反馈起看板有 Esc 关闭）
            e.stopPropagation()
            onCancel()
          }
        }}
      />
      <button className="tb-mini" title="确定" onClick={confirm}>✓</button>
      <button className="tb-mini" title="取消" onClick={onCancel}>✕</button>
    </div>
  )
}
