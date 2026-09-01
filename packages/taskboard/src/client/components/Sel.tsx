// @vlln/dsh-plugin-taskboard 浏览器 half：下拉选择组件（头部项目切换 / 优先级 / 分类等复用）。
// DSH-7 修复：
//   1. 选中选项后菜单不收起 —— 根因：弹窗把 <Sel> 包在 <label> 里，浏览器的 label 激活行为会把
//      选项（普通 div）收到的 click 再转发给 label 内第一个可标注控件（触发按钮），菜单刚关闭
//      就被这次转发点击重新打开。修复：选项 onClick 里 preventDefault() 取消该默认转发
//      （不影响点击「说明文字」转发打开下拉的体验）。
//   2. 触发按钮的下拉箭头由 CSS ::after 的 "▾" 文本字符改为内联 SVG —— 该字符在部分系统字体下
//      会被渲染成 emoji 彩色字形，观感差且不可控。
import { useState } from 'react'
import type { SelectOption } from '../types'

function ArrowIcon() {
  return (
    <svg className="tb-dd-a" viewBox="0 0 10 6" width={10} height={6} aria-hidden="true">
      <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function Sel(props: {
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
  /** 禁用态：触发按钮不可点（DSH-28：自动派工关闭时并发选择器置灰） */
  disabled?: boolean
}) {
  const { value, options, onChange, disabled } = props
  const [open, setOpen] = useState(false)
  const current = options.find((option) => option.value === value)
  const trigger = (
    <button
      type="button"
      disabled={disabled === true}
      className={open ? 'tb-dd-t tb-o' : 'tb-dd-t'}
      onClick={() => setOpen(!open)}
    >
      {current !== undefined ? current.label : '…'}
      <ArrowIcon />
    </button>
  )
  if (!open) return <span className="tb-dd">{trigger}</span>
  return (
    <span className="tb-dd">
      {trigger}
      <div className="tb-dd-bk" onMouseDown={() => setOpen(false)} />
      <div className="tb-dd-m">
        {options.map((option) => {
          const selected = option.value === value
          return (
            <div
              key={option.value}
              className={selected ? 'tb-dd-o sel' : 'tb-dd-o'}
              onClick={(event) => {
                // preventDefault：取消 <label> 把选项点击转发给触发按钮的默认行为（否则菜单会立即被重新打开）
                event.preventDefault()
                setOpen(false)
                if (!selected) onChange(option.value)
              }}
            >
              {option.label}
            </div>
          )
        })}
      </div>
    </span>
  )
}
