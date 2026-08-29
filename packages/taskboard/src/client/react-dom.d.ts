// @vlln/dsh-plugin-taskboard 浏览器 half：react-dom 的最小 ambient 类型。
// react-dom 是 client 模块表 seed（esbuild external，运行时由宿主解析），仓库没有
// @types/react-dom 依赖；这里只声明本插件实际用到的 API（createPortal）。
// 类型面与 @types/react-dom 的同名签名对齐，后续如引入完整类型包可直接删除本文件。
declare module 'react-dom' {
  import type { ReactElement, ReactNode } from 'react'

  export function createPortal(
    node: ReactNode,
    container: Element | DocumentFragment,
    key?: string,
  ): ReactElement | null
}
