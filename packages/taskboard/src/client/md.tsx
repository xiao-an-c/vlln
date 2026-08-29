// @vlln/dsh-plugin-taskboard 浏览器 half：自包含 Markdown 解析器（DSH-8）。
//
// 设计约束：
// - 零依赖、无 dangerouslySetInnerHTML：全部输出 React 元素/文本节点，天然转义，富文本安全；
// - 覆盖任务看板实际会出现的语法：标题、段落（段内单换行渲染为 <br>，贴合评论/描述习惯）、
//   有序/无序列表（按缩进嵌套）、围栏代码块、行内代码、引用、分隔线、表格、图片、链接、
//   自动链接、粗体、斜体、删除线；
// - 原始 HTML 一律按纯文本渲染（React 转义），不做白名单；
// - 链接/图片仅放行 http(s)/mailto 与相对路径，防 javascript: 等伪协议。

import { isValidElement, cloneElement } from 'react'
import type { ReactNode } from 'react'

type Node = ReactNode

/** 给 children 数组统一补 key（cloneElement 保序），字符串无需 key */
function keyed(nodes: Node[]): Node[] {
  return nodes.map((node, index) => (isValidElement(node) ? cloneElement(node, { key: `k${index}` }) : node))
}

function leadingSpaces(line: string): number {
  let i = 0
  while (i < line.length && (line[i] === ' ' || line[i] === '\t')) {
    if (line[i] === '\t') i++
    i++
  }
  return i
}

/** 链接目标白名单：http(s)/mailto 与无协议相对路径；其余（javascript: 等）拒绝 */
function safeUrl(url: string): string | null {
  const trimmed = url.trim()
  if (/^https?:\/\//i.test(trimmed) || /^mailto:/i.test(trimmed)) return trimmed
  if (!/^[a-zA-Z][a-zA-Z0-9+.\-]*:/.test(trimmed) && !trimmed.startsWith('//')) return trimmed
  return null
}

/** 去掉自动链接尾部被标点吞掉的部分（句末标点、未配对的右括号） */
function trimAutoUrl(url: string): string {
  let s = url
  for (;;) {
    const last = s.charAt(s.length - 1)
    if (last === '') break
    if ('.,;:!?'.includes(last)) { s = s.slice(0, -1); continue }
    if (last === ')') {
      const opens = (s.match(/\(/g) ?? []).length
      const closes = (s.match(/\)/g) ?? []).length
      if (closes > opens) { s = s.slice(0, -1); continue }
    }
    break
  }
  return s
}

/** 链接统一新标签页打开并切断 opener（防被链页面反向操纵本页） */
function linkProps(href: string) {
  return { href, target: '_blank', rel: 'noreferrer noopener' }
}

// 行内规则：sticky 正则从当前下标尝试匹配，先到先得（顺序即优先级）
interface InlineRule { re: RegExp; make: (m: RegExpExecArray) => Node }
const INLINE_RULES: InlineRule[] = [
  // 行内代码（优先级最高，内部不再解析）
  {
    re: /(`+)([\s\S]*?)\1/y,
    make(m) {
      let code = m[2]
      if (code.length >= 2 && code[0] === ' ' && code[code.length - 1] === ' ' && code.trim() !== '') code = code.slice(1, -1)
      return <code className="tb-md-code">{code}</code>
    },
  },
  // 图片
  {
    re: /!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/y,
    make(m) {
      const href = safeUrl(m[2])
      if (href === null) return m[0]
      return <img src={href} alt={m[1]} loading="lazy" />
    },
  },
  // 链接
  {
    re: /\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/y,
    make(m) {
      const href = safeUrl(m[2])
      if (href === null) return m[0]
      return <a {...linkProps(href)}>{keyed(inlineNodes(m[1]))}</a>
    },
  },
  // 自动链接（尾部标点不吞进链接：make 可返回节点数组，末尾补回剩余文本）
  {
    re: /https?:\/\/[^\s<>()[\]]+/y,
    make(m) {
      const href = trimAutoUrl(m[0])
      const tail = m[0].slice(href.length)
      const nodes: Node[] = [<a {...linkProps(href)}>{href}</a>]
      if (tail !== '') nodes.push(tail)
      return nodes
    },
  },
  // 粗体
  { re: /\*\*(\S(?:[\s\S]*?\S)?)\*\*/y, make: (m) => <strong>{keyed(inlineNodes(m[1]))}</strong> },
  { re: /__(\S(?:[\s\S]*?\S)?)__/y, make: (m) => <strong>{keyed(inlineNodes(m[1]))}</strong> },
  // 删除线
  { re: /~~(\S(?:[\s\S]*?\S)?)~~/y, make: (m) => <del>{keyed(inlineNodes(m[1]))}</del> },
  // 斜体（单星号；首尾不能是空白，避免误伤 "a * b * c"）
  { re: /\*(\S(?:[^*\n]*?\S)?)\*/y, make: (m) => <em>{keyed(inlineNodes(m[1]))}</em> },
]

/** 行内解析：逐字符扫描，任意规则命中即消费；其余字符进文本缓冲。make 可返回节点数组（展开） */
export function inlineNodes(text: string): Node[] {
  const out: Node[] = []
  let buffer = ''
  let i = 0
  const flush = () => {
    if (buffer !== '') {
      out.push(buffer)
      buffer = ''
    }
  }
  while (i < text.length) {
    let hit: InlineRule | null = null
    let match: RegExpExecArray | null = null
    for (const rule of INLINE_RULES) {
      rule.re.lastIndex = i
      const m = rule.re.exec(text)
      if (m !== null) {
        hit = rule
        match = m
        break
      }
    }
    if (hit !== null && match !== null) {
      flush()
      const made = hit.make(match)
      for (const node of Array.isArray(made) ? made : [made]) out.push(node)
      i += match[0].length
    } else {
      buffer += text[i]
      i++
    }
  }
  flush()
  return out
}

const HR_RE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})[ \t]*([^`\s]*)[^`]*$/
const MARKER_RE = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+)(.*)$/
const HEADING_RE = /^(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$/
const QUOTE_RE = /^ {0,3}>/

/** 表格行拆格：去首尾竖线后按 | 切分并 trim */
function splitRow(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  return s.split('|').map((cell) => cell.trim())
}

/** 是否表格分隔行（如 `--- | :--: | ---`，须至少含一个 `-`） */
function isSepRow(line: string): boolean {
  if (!line.includes('-')) return false
  const cells = splitRow(line)
  return cells.length > 0 && cells.every((c) => /^:?-{1,}:?$/.test(c))
}

/** 行首是否列表标记；返回标记种类（true=有序 / false=无序），非标记行返回 null */
function markerKind(line: string): boolean | null {
  const m = MARKER_RE.exec(line)
  if (m === null) return null
  return /\d/.test(m[2])
}

/** 单元格对齐（表格分隔行 → CSS textAlign） */
function cellAlign(sepCell: string): 'left' | 'center' | 'right' {
  const left = sepCell.startsWith(':')
  const right = sepCell.endsWith(':')
  return left && right ? 'center' : right ? 'right' : 'left'
}

type HeadingTag = 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'
function headingTag(level: number): HeadingTag {
  return `h${level}` as HeadingTag
}

/** 块级解析（lines 为已按 \n 切分的行数组；递归可用于引用与列表项内容） */
export function blocksOf(lines: string[]): Node[] {
  const out: Node[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (line.trim() === '') { i++; continue }

    // 围栏代码块
    const fence = FENCE_RE.exec(line)
    if (fence) {
      const closeRe = new RegExp(`^ {0,3}${fence[1][0]}{${fence[1].length},}[ \\t]*$`)
      const body: string[] = []
      i++
      while (i < lines.length) {
        if (closeRe.test(lines[i])) { i++; break }
        body.push(lines[i])
        i++
      }
      out.push(
        <pre key={`b${out.length}`}>
          <code className={fence[2] !== '' ? `language-${fence[2]}` : undefined}>{body.join('\n')}</code>
        </pre>,
      )
      continue
    }

    // 标题
    const heading = HEADING_RE.exec(line)
    if (heading) {
      const Tag = headingTag(heading[1].length)
      out.push(<Tag key={`b${out.length}`}>{keyed(inlineNodes(heading[2]))}</Tag>)
      i++
      continue
    }

    // 分隔线
    if (HR_RE.test(line)) {
      out.push(<hr key={`b${out.length}`} />)
      i++
      continue
    }

    // 引用（连续 > 行剥掉标记后递归）
    if (QUOTE_RE.test(line)) {
      const inner: string[] = []
      while (i < lines.length && QUOTE_RE.test(lines[i])) {
        inner.push(lines[i].replace(/^ {0,3}> ?/, ''))
        i++
      }
      out.push(<blockquote key={`b${out.length}`}>{blocksOf(inner)}</blockquote>)
      continue
    }

    // 表格：当前行含 | 且下一行是分隔行
    if (line.includes('|') && i + 1 < lines.length && isSepRow(lines[i + 1])) {
      const aligns = splitRow(lines[i + 1]).map(cellAlign)
      const headCells = splitRow(line)
      const rows: string[][] = []
      i += 2
      while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) {
        rows.push(splitRow(lines[i]))
        i++
      }
      const headRow = headCells.map((cell, index) => (
        <th style={{ textAlign: aligns[index] ?? 'left' }}>{keyed(inlineNodes(cell))}</th>
      ))
      const bodyRows = rows.map((row, rowIndex) => (
        <tr key={rowIndex}>
          {row.map((cell, index) => (
            <td style={{ textAlign: aligns[index] ?? 'left' }}>{keyed(inlineNodes(cell))}</td>
          ))}
        </tr>
      ))
      out.push(
        <table key={`b${out.length}`}>
          <thead><tr>{keyed(headRow)}</tr></thead>
          <tbody>{keyed(bodyRows)}</tbody>
        </table>,
      )
      continue
    }

    // 列表（有序/无序，按缩进嵌套）
    const marker = MARKER_RE.exec(line)
    if (marker) {
      out.push(parseList(lines, i, out.length, (next) => { i = next }))
      continue
    }

    // 段落：吃到空行或下一个块级结构；段内单换行渲染为 <br>
    const paragraphLines: string[] = []
    while (i < lines.length) {
      const current = lines[i]
      if (current.trim() === '') break
      const startsBlock = paragraphLines.length > 0
        && (FENCE_RE.test(current) || HEADING_RE.test(current) || QUOTE_RE.test(current) || HR_RE.test(current) || MARKER_RE.test(current))
      if (startsBlock) break
      paragraphLines.push(current)
      i++
    }
    const kids: Node[] = []
    for (const [index, pline] of paragraphLines.entries()) {
      if (index > 0) kids.push(<br />)
      kids.push(...inlineNodes(pline))
    }
    out.push(<p key={`b${out.length}`}>{keyed(kids)}</p>)
  }
  return out
}

/**
 * 列表解析（消费 lines 中从 startIndex 起的连续列表行，返回解析结果并经 setIndex 回写游标）：
 * 项首行（缩进落在 [base, 当前项内容缩进) 视为同级新项，更深缩进属于上一项内容），
 * 缩进/懒延续行归入当前项，空行视后继行归属决定。
 */
function parseList(lines: string[], startIndex: number, blockIndex: number, setIndex: (next: number) => void): Node {
  const first = MARKER_RE.exec(lines[startIndex])!
  const baseIndent = leadingSpaces(lines[startIndex])
  const ordered = /\d/.test(first[2])
  const startNumber = ordered ? parseInt(first[2], 10) : 1

  const items: string[][] = []
  let current: string[] | null = null
  let currentContentIndent = 0
  let i = startIndex
  while (i < lines.length) {
    const line = lines[i]
    if (line.trim() === '') {
      let next = i + 1
      while (next < lines.length && lines[next].trim() === '') next++
      if (next >= lines.length) break
      const follower = lines[next]
      const followerKind = markerKind(follower)
      const followerIndent = leadingSpaces(follower)
      const belongs = followerKind !== null
        ? followerIndent >= currentContentIndent || (followerIndent >= baseIndent && followerKind === ordered)
        : followerIndent > baseIndent
      if (!belongs) break
      if (current !== null) for (let blank = i; blank < next; blank++) current.push('')
      i = next
      continue
    }
    const indent = leadingSpaces(line)
    const hasMarker = MARKER_RE.test(line)
    const continuesItem = current !== null && (!hasMarker || indent >= currentContentIndent) && (hasMarker || indent > baseIndent)
    if (continuesItem) {
      // 上一项的延续（缩进内容、嵌套列表标记、段落懒延续）
      current!.push(line)
      i++
      continue
    }
    const startsSibling = hasMarker && indent >= baseIndent
      && indent < (current !== null ? currentContentIndent : Infinity)
      && (current === null || markerKind(line) === ordered)
    if (startsSibling) {
      // 同级新项（首个标记任意；后续须与列表种类一致——有序后跟无序应另起新列表）
      current = [line]
      items.push(current)
      const m = MARKER_RE.exec(line)!
      currentContentIndent = m[1].length + m[2].length + m[3].length
      i++
      continue
    }
    // 其余（外层块级结构、换种类的同级标记、无缩进普通行）→ 列表结束
    break
  }
  setIndex(i)

  const itemNodes = items.map((raw) => {
    const m = MARKER_RE.exec(raw[0])!
    const contentIndent = m[1].length + m[2].length + m[3].length
    const rest = raw.slice(1).map((line) => {
      if (line.trim() === '') return ''
      let cut = 0
      while (cut < line.length && cut < contentIndent && line[cut] === ' ') cut++
      return line.slice(cut)
    })
    return <li>{blocksOf([raw[0].slice(contentIndent), ...rest])}</li>
  })
  const listProps: { key: string; start?: number } = { key: `b${blockIndex}` }
  if (ordered && startNumber !== 1) listProps.start = startNumber
  const Tag = ordered ? 'ol' : 'ul'
  return <Tag {...listProps}>{keyed(itemNodes)}</Tag>
}

/** 入口：markdown 源文本 → React 元素数组 */
export function mdBlocks(src: string): Node[] {
  const lines = String(src ?? '').replace(/\r\n?/g, '\n').split('\n')
  return blocksOf(lines)
}
