// @vlln/dsh-plugin-taskboard 浏览器 half：自管 <style> 标签。
// 静态 bundle 环境没有动态插件的 styles.insert，自行创建/替换带 data-plugin 标记的 style 节点。
// 设计令牌全部走 DSH 设计系统 --dsw-alias-*（见 DSH-2 皮肤对齐）。

const PLUGIN_ID = '@vlln/dsh-plugin-taskboard'

let styleTag: HTMLStyleElement | null = null
function insertStyle(css: string): void {
  if (typeof document === 'undefined' || document.head === null) return
  styleTag?.remove()
  styleTag = document.createElement('style')
  styleTag.setAttribute('data-plugin', PLUGIN_ID)
  styleTag.textContent = css
  document.head.appendChild(styleTag)
}

export function injectTaskboardStyles(): void {
  // ── z-index 层级契约（DSH-8 五轮起，配合 components/Portal.tsx 的 body 级 portal）──
  // 本插件的全视口浮层（tb-backdrop / tb-mde-full / tb-mdfull）经 portal 挂到 document.body，
  // 以 body 子元素身份参与 root stacking context。body 级既有层级：
  //   app 内浮层 shell.overlay（overlayLayer，z:20，app 树内）
  //   < better-sidebar 面板宿主 [data-dsh-panel-host]（z:25，body 直挂）
  //   < taskboard 浮层（26 / 28 / 29）
  //   < ui-cordis 动态插件面板（z:30，审批弹层的承载体，必须让出）
  // 夹在 25 与 30 之间 = 完全浮在 better-sidebar 上面、不挡 cordis 审批。
  // 六轮反馈：z-index 只决定「画在谁上面」，点击拦截交给 pointer-events——
  // tb-backdrop(pe:none) 不吃页面任何点击，只有 tb-panel(pe:auto) 可交互。
  // 弹窗内部相对层级（.tb-modal 20、.tb-detail 10、下拉 9400/9500 等）不变——它们都被
  // 困在各自的 portal 根（tb-backdrop 等）stacking context 内，值只用于内部排序。
  insertStyle([
    '[data-slot="sidebar.footer.action"]{display:flex!important;width:100%;flex-wrap:wrap;align-items:stretch;justify-content:stretch;row-gap:4px;}',
    '.tb-entry-btn{flex:1 1 auto;width:100%;height:42px;padding:0 10px 0 8px;display:flex;align-items:center;justify-content:flex-start;gap:8px;border:none;border-radius:12px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font:inherit;font-size:14px;transition:background .12s,color .12s;}',
    '.tb-entry-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}',
    '.tb-entry-ico{display:inline-flex;flex:0 0 auto;}',
    '.tb-entry-txt{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    '[class*="collapsed"] .tb-entry-txt{display:none;}',
    '[class*="collapsed"] [data-slot="sidebar.footer.action"]{justify-content:center;}',
    '[class*="collapsed"] .tb-entry-btn{flex:0 0 auto;width:36px;height:36px;padding:0;justify-content:center;border-radius:50%;}',
    // body 级 portal 根（层级契约见文件头注释）：26 = 盖过 better-sidebar 宿主(25)、让出 cordis 面板(30)
    // 六轮反馈：backdrop 本体 pointer-events:none、不再铺遮罩——看板改为「浮动窗口」语义
    // （与 better-sidebar 自己的 [data-dsh-panel-host](pe:none) + 面板(pe:auto) 同款）：
    // 面板外的所有点击（侧栏 tab 关闭、主界面输入框…）全部穿透到下层，看板不再影响任何人的点击。
    '.tb-backdrop{position:fixed;inset:0;z-index:26;display:flex;align-items:center;justify-content:center;pointer-events:none;}',
    '.tb-panel{position:relative;pointer-events:auto;width:min(1180px,94vw);height:min(760px,90vh);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:24px;box-shadow:0 24px 80px rgba(0,0,0,.45);display:flex;flex-direction:column;overflow:hidden;}',
    '.tb-head{display:flex;align-items:center;gap:8px;padding:10px 14px;border-bottom:1px solid var(--dsw-alias-border-l1);flex-wrap:wrap;}',
    '.tb-title{font-size:14px;font-weight:600;margin:0;}',
    '.tb-sub{font-size:12px;color:var(--dsw-alias-label-tertiary);}',
    '.tb-btn{display:inline-flex;align-items:center;background:transparent;color:var(--dsw-alias-label-primary);border:none;border-radius:999px;height:30px;padding:0 10px;font:inherit;font-size:13px;cursor:pointer;transition:background .12s;}',
    '.tb-btn:hover{background:var(--dsw-alias-interactive-bg-hover);}',
    '.tb-btn.on{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 12%,transparent);color:var(--dsw-alias-state-success-primary);}',
    '.tb-spacer{flex:1;}',
    '.tb-err{padding:6px 14px;background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent);color:var(--dsw-alias-state-error-primary);font-size:12px;white-space:pre-wrap;}',
    '.tb-dd{position:relative;display:inline-flex;}',
    '.tb-dd-t{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 8px 0 12px;background:transparent;border:none;border-radius:999px;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;cursor:pointer;transition:background .12s;}',
    '.tb-dd-t:hover,.tb-dd-t.tb-o{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}',
    '.tb-dd-l{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:220px;}',
    '.tb-dd-bk{position:fixed;inset:0;z-index:9400;}',
    '.tb-dd-m{position:absolute;top:calc(100% + 4px);left:0;min-width:200px;max-height:280px;overflow:auto;z-index:9500;background:var(--dsw-specific-menu,var(--dsw-alias-bg-overlay));border:1px solid var(--dsw-alias-border-l1);border-radius:12px;padding:4px;}',
    '.tb-dd-o{display:flex;align-items:center;justify-content:space-between;padding:6px 10px;border-radius:8px;font-size:13px;color:var(--dsw-alias-label-secondary);cursor:pointer;}',
    '.tb-dd-o:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}',
    '.tb-dd-o.sel{color:var(--dsw-alias-label-primary);}',
    '.tb-layout{display:flex;flex:1;min-height:0;}',
    '.tb-side{flex:0 0 200px;width:200px;border-right:1px solid var(--dsw-alias-border-l1);padding:10px 8px;overflow:auto;display:flex;flex-direction:column;gap:2px;}',
    '.tb-side-h{display:flex;align-items:center;justify-content:space-between;padding:2px 6px 8px;font-size:11px;font-weight:600;color:var(--dsw-alias-label-tertiary);text-transform:uppercase;letter-spacing:.04em;}',
    '.tb-cati{display:flex;align-items:center;gap:6px;padding:5px 8px;border-radius:8px;font-size:13px;color:var(--dsw-alias-label-secondary);cursor:pointer;}',
    '.tb-cati:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}',
    '.tb-cati.sel{background:color-mix(in srgb,var(--dsw-alias-label-primary) 9%,transparent);color:var(--dsw-alias-label-primary);font-weight:500;}',
    '.tb-cati .nm{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.tb-cati .cnt{font-size:11px;color:var(--dsw-alias-label-tertiary);}',
    '.tb-cati .ops{display:none;gap:2px;align-items:center;}',
    '.tb-cati:hover .ops{display:inline-flex;}',
    '.tb-cati:hover .cnt{display:none;}',
    '.tb-mini{min-width:20px;height:20px;padding:0 4px;display:inline-flex;align-items:center;justify-content:center;border:none;background:transparent;border-radius:6px;color:var(--dsw-alias-label-tertiary);cursor:pointer;font:inherit;font-size:11px;}',
    '.tb-mini:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}',
    '.tb-mini.dng:hover{color:var(--dsw-alias-state-error-primary);}',
    '.tb-newcat{display:flex;gap:4px;padding:4px 6px 2px;align-items:center;}',
    '.tb-newcat input{flex:1;min-width:0;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;height:26px;padding:0 8px;font:inherit;font-size:12px;}',
    '.tb-cati.add{color:var(--dsw-alias-label-tertiary);}',
    '.tb-main{flex:1;min-width:0;overflow:auto;padding:14px 16px;}',
    '.tb-board{display:flex;gap:10px;align-items:flex-start;min-height:100%;}',
    '.tb-col{flex:1 0 186px;max-width:250px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;padding:8px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 4%,transparent);}',
    '.tb-ch{display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary);padding:2px 4px 8px;}',
    // DSH-12：done/canceled 列头折叠开关（▸/▾）与折叠摘要行
    '.tb-ch-tog{display:inline-flex;align-items:center;gap:4px;background:transparent;border:none;padding:0;font:inherit;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary);cursor:pointer;text-transform:inherit;letter-spacing:inherit;}',
    '.tb-ch-tog:hover{color:var(--dsw-alias-label-primary);}',
    '.tb-ch-ar{font-size:10px;line-height:1;opacity:.7;}',
    '.tb-fold{display:flex;flex-direction:column;gap:2px;border:1px dashed var(--dsw-alias-border-l1);border-radius:8px;padding:8px 10px;margin:2px 0 6px;cursor:pointer;color:var(--dsw-alias-label-tertiary);font-size:12px;transition:background .12s,color .12s,border-color .12s;}',
    '.tb-fold:hover{color:var(--dsw-alias-label-secondary);border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-interactive-bg-hover);}',
    '.tb-fold-sub{font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.tb-card{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:8px 10px;margin-bottom:6px;cursor:pointer;}',
    '.tb-card:hover{border-color:var(--dsw-alias-border-l2);}',
    '.tb-key{font-size:11px;color:var(--dsw-alias-label-tertiary);font-family:var(--dsh-font-mono,ui-monospace,monospace);}',
    '.tb-t{font-size:13px;margin:3px 0 6px;line-height:1.35;}',
    '.tb-cp{display:inline-flex;font-size:10px;line-height:16px;border-radius:99px;padding:0 8px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 9%,transparent);color:var(--dsw-alias-label-secondary);margin-right:4px;}',
    '.tb-cp.cat{background:color-mix(in srgb,var(--dsw-alias-label-primary) 9%,transparent);color:var(--dsw-alias-label-secondary);}',
    '.tb-cp.ip{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 12%,transparent);color:var(--dsw-alias-state-business-primary);}',
    '.tb-cp.ir{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 12%,transparent);color:var(--dsw-alias-state-warn-primary);}',
    '.tb-cp.bl{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent);color:var(--dsw-alias-state-error-primary);}',
    '.tb-cp.dn{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 12%,transparent);color:var(--dsw-alias-state-success-primary);}',
    '.tb-detail{position:absolute;top:0;right:0;bottom:0;width:min(460px,92%);background:var(--dsw-alias-bg-layer-1);border-left:1px solid var(--dsw-alias-border-l1);display:flex;flex-direction:column;z-index:10;}',
    '.tb-dh{padding:12px 16px;border-bottom:1px solid var(--dsw-alias-border-l1);}',
    '.tb-db{flex:1;overflow:auto;padding:12px 16px;}',
    '.tb-tb{display:flex;align-items:flex-start;gap:8px;margin:4px 0 8px;}',
    '.tb-tb strong{font-size:14px;flex:1;}',
    '.tb-x{width:28px;height:28px;display:inline-flex;align-items:center;justify-content:center;background:transparent;border:none;border-radius:8px;color:var(--dsw-alias-label-tertiary);cursor:pointer;font-size:14px;}',
    '.tb-x:hover{background:var(--dsw-alias-interactive-bg-hover);}',
    '.tb-ml{font-size:11px;color:var(--dsw-alias-label-dimmed);margin-top:6px;}',
    '.tb-dcat{display:flex;align-items:center;gap:8px;margin-top:8px;font-size:12px;color:var(--dsw-alias-label-tertiary);}',
    '.tb-desc{white-space:pre-wrap;font-size:13px;line-height:1.5;background:var(--dsw-alias-bg-layer-2);border-radius:8px;padding:10px;}',
    '.tb-act{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0;}',
    '.tb-act button{border:1px solid var(--dsw-alias-border-l1);border-radius:999px;height:32px;padding:0 14px;font:inherit;font-size:13px;cursor:pointer;background:transparent;color:var(--dsw-alias-label-primary);}',
    '.tb-act button:hover{background:var(--dsw-alias-interactive-bg-hover);}',
    '.tb-act button.pri{background:var(--dsw-alias-button-contrast-fill,var(--dsw-alias-label-primary));border-color:transparent;color:var(--dsw-alias-bg-base);}',
    '.tb-act button.dng{color:var(--dsw-alias-state-error-primary);}',
    '.tb-sec{font-size:11px;font-weight:600;color:var(--dsw-alias-label-tertiary);text-transform:uppercase;letter-spacing:.04em;margin:14px 0 6px;}',
    '.tb-cm{border-left:2px solid var(--dsw-alias-border-l2);padding:2px 10px;margin:8px 0;font-size:12px;}',
    '.tb-cm .mt{color:var(--dsw-alias-label-tertiary);font-size:11px;margin-bottom:2px;}',
    '.tb-cm .bd{white-space:pre-wrap;line-height:1.45;}',
    '.tb-modal{position:absolute;inset:0;background:var(--dsw-alias-bg-mask-drop,rgba(0,0,0,.45));display:flex;align-items:center;justify-content:center;z-index:20;}',
    '.tb-form{width:min(480px,92%);background:var(--dsw-specific-menu,var(--dsw-alias-bg-overlay));border:1px solid var(--dsw-alias-border-l1);border-radius:20px;padding:24px;display:flex;flex-direction:column;gap:14px;box-shadow:0 16px 48px rgba(0,0,0,.3);}',
    '.tb-form strong{font-size:16px;font-weight:600;margin-bottom:2px;}',
    '.tb-form label{font-size:12px;color:var(--dsw-alias-label-secondary);display:flex;flex-direction:column;gap:6px;min-width:0;}',
    '.tb-form input,.tb-form textarea{background:color-mix(in srgb,var(--dsw-alias-label-primary) 5%,transparent);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l2);border-radius:10px;font:inherit;font-size:13px;transition:border-color .12s,background .12s;}',
    '.tb-form input{height:38px;padding:0 12px;}',
    '.tb-form textarea{padding:10px 12px;line-height:1.5;resize:vertical;}',
    '.tb-form input:focus,.tb-form textarea:focus{outline:none;border-color:var(--dsw-alias-label-tertiary);background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);}',
    // 弹窗内下拉 → 框式选择器（与输入框同视觉：等高/同边框/同底色，右侧 SVG 箭头）
    '.tb-form .tb-dd{display:flex;width:100%;}',
    '.tb-form .tb-dd-t{width:100%;height:38px;padding:0 12px;justify-content:flex-start;gap:6px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 5%,transparent);border:1px solid var(--dsw-alias-border-l2);border-radius:10px;color:var(--dsw-alias-label-primary);font-size:13px;}',
    // DSH-7：箭头由 ::after "▾" 文本字符改为内联 SVG（.tb-dd-a）；仅表单内显示，头部胶囊下拉保持原样
    '.tb-dd-a{display:none;flex:none;}',
    '.tb-form .tb-dd-a{display:block;margin-left:auto;opacity:.55;transition:transform .15s;}',
    '.tb-form .tb-dd-t.tb-o .tb-dd-a{transform:rotate(180deg);}',
    '.tb-form .tb-dd-t:hover,.tb-form .tb-dd-t.tb-o{background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);border-color:var(--dsw-alias-label-tertiary);}',
    '.tb-form .tb-dd-m{min-width:100%;}',
    '.tb-form .row{display:flex;gap:12px;}',
    '.tb-form .row>label{flex:1;min-width:0;}',
    '.tb-form .tb-act{margin:6px 0 0;justify-content:flex-end;gap:10px;}',
    '.tb-form .tb-act button{height:34px;}',
    // DSH-6 弹窗交互：禁用态按钮 / 按钮行提示 / 弹窗内错误条
    '.tb-act button:disabled{opacity:.45;cursor:not-allowed;}',
    '.tb-act button:disabled:hover{background:transparent;}',
    '.tb-act button.pri:disabled,.tb-act button.pri:disabled:hover{background:var(--dsw-alias-button-contrast-fill,var(--dsw-alias-label-primary));}',
    '.tb-form-hint{font-size:12px;color:var(--dsw-alias-state-warn-primary);margin-right:auto;align-self:center;}',
    '.tb-form-err{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent);color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:1.5;border-radius:8px;padding:8px 10px;white-space:pre-wrap;word-break:break-all;}',
    '.tb-empty{color:var(--dsw-alias-label-tertiary);font-size:13px;padding:32px;text-align:center;}',
    // ─── DSH-8：面板全屏 / 抽屉加宽 ───
    '.tb-panel.tb-full{width:100vw;height:100vh;max-width:100vw;max-height:100vh;border-radius:0;border:none;}',
    '.tb-panel.tb-full .tb-detail{width:min(760px,60%);}',
    '.tb-detail.tb-dwide,.tb-panel.tb-full .tb-detail.tb-dwide{width:100%;}',
    // ─── DSH-8：Markdown 渲染（tb-md）───
    '.tb-md{font-size:13px;line-height:1.6;white-space:normal;word-break:break-word;}',
    '.tb-md>*:first-child{margin-top:0;}',
    '.tb-md>*:last-child{margin-bottom:0;}',
    '.tb-md h1,.tb-md h2,.tb-md h3,.tb-md h4,.tb-md h5,.tb-md h6{margin:14px 0 6px;line-height:1.35;font-weight:600;}',
    '.tb-md h1{font-size:20px;}',
    '.tb-md h2{font-size:17px;}',
    '.tb-md h3{font-size:15px;}',
    '.tb-md h4{font-size:14px;}',
    '.tb-md h5,.tb-md h6{font-size:13px;}',
    '.tb-md p{margin:6px 0;}',
    '.tb-md ul,.tb-md ol{margin:6px 0;padding-left:22px;}',
    '.tb-md li{margin:2px 0;}',
    '.tb-md blockquote{margin:8px 0;padding:4px 12px;border-left:3px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);background:color-mix(in srgb,var(--dsw-alias-label-primary) 4%,transparent);border-radius:0 8px 8px 0;}',
    '.tb-md code.tb-md-code{font-family:var(--dsh-font-mono,ui-monospace,SFMono-Regular,monospace);font-size:12px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);border-radius:5px;padding:1px 5px;}',
    '.tb-md pre{margin:8px 0;padding:10px 12px;background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l1);border-radius:10px;overflow:auto;}',
    '.tb-md pre code{font-family:var(--dsh-font-mono,ui-monospace,SFMono-Regular,monospace);font-size:12px;line-height:1.5;background:transparent;padding:0;border-radius:0;white-space:pre;}',
    '.tb-md a{color:var(--dsw-alias-state-business-primary);text-decoration:none;}',
    '.tb-md a:hover{text-decoration:underline;}',
    '.tb-md img{max-width:100%;border-radius:8px;}',
    '.tb-md table{border-collapse:collapse;margin:8px 0;font-size:12px;max-width:100%;display:block;overflow-x:auto;}',
    '.tb-md th,.tb-md td{border:1px solid var(--dsw-alias-border-l1);padding:4px 8px;}',
    '.tb-md th{background:color-mix(in srgb,var(--dsw-alias-label-primary) 6%,transparent);font-weight:600;}',
    '.tb-md hr{border:none;border-top:1px solid var(--dsw-alias-border-l1);margin:12px 0;}',
    '.tb-md del{opacity:.7;}',
    '.tb-md-empty{font-size:13px;color:var(--dsw-alias-label-dimmed);}',
    // Markdown 块右上角悬停 ⛶（全屏查看入口）
    '.tb-mdwrap{position:relative;min-width:0;}',
    '.tb-mdexp{position:absolute;top:6px;right:6px;display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);border-radius:7px;color:var(--dsw-alias-label-tertiary);cursor:pointer;font:inherit;font-size:11px;opacity:0;transition:opacity .12s,background .12s,color .12s;}',
    '.tb-mdwrap:hover .tb-mdexp,.tb-mdexp:focus-visible{opacity:1;}',
    '.tb-mdexp:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}',
    // Markdown 全屏查看浮层
    // Markdown 全屏查看浮层（body 级 portal，29 = 盖过看板浮层 26 与编辑器全屏 28）
    '.tb-mdfull{position:fixed;inset:0;z-index:29;background:var(--dsw-alias-bg-mask-drop,rgba(0,0,0,.55));display:flex;align-items:center;justify-content:center;}',
    '.tb-mdfull-p{width:min(1080px,94vw);height:min(86vh,900px);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:20px;box-shadow:0 24px 80px rgba(0,0,0,.4);display:flex;flex-direction:column;overflow:hidden;}',
    '.tb-mdfull-h{display:flex;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid var(--dsw-alias-border-l1);}',
    '.tb-mdfull-h strong{font-size:14px;}',
    '.tb-mdfull-b{flex:1;overflow:auto;padding:18px 22px;}',
    // ─── DSH-8：Markdown 编辑器（tb-mde）───
    // 四轮反馈：行内 = 干净输入框 + 右上角「内部悬浮」⛶（无按钮条、无 编辑/预览 seg）；
    // 编辑/预览展示与主提交按钮统一收进全屏（tb-mde-full-*）。
    '.tb-mde{position:relative;display:flex;flex-direction:column;gap:6px;min-width:0;}',
    '.tb-mde-hint{font-size:11px;color:var(--dsw-alias-label-dimmed);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    '.tb-mde-sp{flex:1;}',
    // 悬浮在输入框内部右上角的 ⛶：小方块、半透明底、悬停点亮；不挡 resize 手柄（右下角）
    '.tb-mde-fs{position:absolute;top:7px;right:7px;z-index:1;width:24px;height:24px;padding:0;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);border-radius:7px;color:var(--dsw-alias-label-tertiary);cursor:pointer;opacity:.8;transition:opacity .12s,background .12s,color .12s;box-shadow:0 1px 4px rgba(0,0,0,.1);}',
    '.tb-mde-fs:hover{opacity:1;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}',
    // DSH-19：× 清空按钮（clearable 时显示在 ⛶ 左侧；内容非空才出现，点击清空并同步清草稿）
    '.tb-mde-clr{position:absolute;top:7px;right:36px;z-index:1;width:24px;height:24px;padding:0;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);border-radius:7px;color:var(--dsw-alias-label-tertiary);cursor:pointer;opacity:.8;transition:opacity .12s,background .12s,color .12s;box-shadow:0 1px 4px rgba(0,0,0,.1);}',
    '.tb-mde-clr:hover{opacity:1;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-state-error-primary);}',
    '.tb-mde-ta{width:100%;box-sizing:border-box;background:color-mix(in srgb,var(--dsw-alias-label-primary) 5%,transparent);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l2);border-radius:10px;font:inherit;font-size:13px;line-height:1.55;padding:10px 12px;resize:vertical;min-height:64px;transition:border-color .12s,background .12s;}',
    '.tb-mde-ta:focus{outline:none;border-color:var(--dsw-alias-label-tertiary);background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);}',
    // 行内输入框给右上角悬浮 ⛶ 让位（全屏双栏里的 textarea 不在 .tb-mde 内，不受影响）
    '.tb-mde .tb-mde-ta{padding-right:38px;}',
    // DSH-19：clearable 时再给 × 让位（排在前一条之后同权重覆盖；全屏无 × 不命中）
    '.tb-mde .tb-mde-ta-clr{padding-right:70px;}',
    // 提交失败就地错误（行内）
    '.tb-mde-err{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent);color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:1.5;border-radius:8px;padding:6px 10px;white-space:pre-wrap;word-break:break-all;}',
    '.tb-mde-pv{border:1px dashed var(--dsw-alias-border-l2);border-radius:10px;padding:10px 12px;min-height:64px;max-height:240px;overflow:auto;background:color-mix(in srgb,var(--dsw-alias-label-primary) 3%,transparent);}',
    // Markdown 编辑器全屏（整视口双栏：左编辑右预览，窄屏上下堆叠；body 级 portal，28 = 盖过看板浮层 26）
    '.tb-mde-full{position:fixed;inset:0;z-index:28;background:var(--dsw-alias-bg-mask-drop,rgba(0,0,0,.55));display:flex;align-items:stretch;justify-content:stretch;}',
    '.tb-mde-full-p{flex:1;display:flex;flex-direction:column;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);min-width:0;min-height:0;}',
    '.tb-mde-full-h{display:flex;align-items:center;gap:10px;padding:10px 16px;border-bottom:1px solid var(--dsw-alias-border-l1);}',
    '.tb-mde-full-h strong{font-size:14px;}',
    '.tb-mde-full-pri{display:inline-flex;align-items:center;border:none;border-radius:999px;height:30px;padding:0 14px;cursor:pointer;background:var(--dsw-alias-button-contrast-fill,var(--dsw-alias-label-primary));color:var(--dsw-alias-bg-base);font:inherit;font-size:13px;}',
    '.tb-mde-full-err{padding:6px 16px;background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent);color:var(--dsw-alias-state-error-primary);font-size:12px;white-space:pre-wrap;}',
    '.tb-mde-full-b{flex:1;min-height:0;display:flex;}',
    '.tb-mde-full-pane{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;padding:12px 14px;}',
    '.tb-mde-full-pane+.tb-mde-full-pane{border-left:1px solid var(--dsw-alias-border-l1);}',
    '.tb-mde-full-lab{font-size:11px;font-weight:600;color:var(--dsw-alias-label-tertiary);text-transform:uppercase;letter-spacing:.04em;margin-bottom:8px;}',
    '.tb-mde-full-pane .tb-mde-ta{flex:1;resize:none;min-height:0;}',
    '.tb-mde-full-pane .tb-mde-pv{flex:1;max-height:none;border-style:solid;}',
    '@media (max-width:760px){.tb-mde-full-b{flex-direction:column;}.tb-mde-full-pane+.tb-mde-full-pane{border-left:none;border-top:1px solid var(--dsw-alias-border-l1);}}',
    // 表单字段（label 的无副作用替代：MdEditor/Sel 等含按钮的复合控件不包 label，避免点击转发）
    '.tb-form .tb-field{font-size:12px;color:var(--dsw-alias-label-secondary);display:flex;flex-direction:column;gap:6px;min-width:0;}',
    // 评论框：只包一层边距（本体与创建/编辑任务的编辑器完全同构，无行内按钮）
    '.tb-cmtwrap{margin-top:12px;}',
    // ─── DSH-14：任务关联（双向链接）───
    // 抽屉「关联任务」区的可点击任务链接（Obsidian 式互跳）
    '.tb-link{background:transparent;border:none;padding:0;font:inherit;font-size:13px;color:var(--dsw-alias-state-business-primary);cursor:pointer;text-align:left;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.tb-link:hover{text-decoration:underline;}',
    '.tb-linkrow{display:flex;align-items:center;gap:8px;margin:4px 0;min-width:0;font-size:13px;}',
    '.tb-linkrow.sub{padding-left:16px;}',
    // 新建子任务弹窗里固定的主任务展示行（只读）
    '.tb-fixedparent{display:flex;align-items:center;height:38px;padding:0 12px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 5%,transparent);border:1px dashed var(--dsw-alias-border-l2);border-radius:10px;color:var(--dsw-alias-label-primary);font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    // DSH-14 返工（依赖序）：详情抽屉的未完成依赖告警横幅（子任务是依赖项，先执行子任务）
    '.tb-depwarn{display:flex;gap:6px;align-items:flex-start;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 12%,transparent);color:var(--dsw-alias-state-warn-primary);font-size:12px;line-height:1.55;border-radius:8px;padding:8px 10px;margin:6px 0;}',
    // ─── DSH-15：会话回放查看器（tb-sv）───
    '.tb-sv{width:min(860px,94%);height:min(76vh,860px);background:var(--dsw-specific-menu,var(--dsw-alias-bg-overlay));border:1px solid var(--dsw-alias-border-l1);border-radius:20px;padding:16px 18px;display:flex;flex-direction:column;gap:10px;box-shadow:0 16px 48px rgba(0,0,0,.3);}',
    '.tb-sv-h{display:flex;align-items:center;gap:10px;}',
    '.tb-sv-h strong{font-size:15px;font-weight:600;}',
    '.tb-sv-body{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:8px;padding-right:4px;}',
    '.tb-sv-empty{color:var(--dsw-alias-label-tertiary);font-size:13px;padding:28px;text-align:center;}',
    '.tb-sv-row{display:flex;gap:8px;align-items:flex-start;font-size:13px;line-height:1.55;}',
    '.tb-sv-role{flex:none;margin-top:2px;font-size:11px;border-radius:6px;padding:1px 7px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);color:var(--dsw-alias-label-secondary);}',
    '.tb-sv-role.tb-sv-r-user{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 16%,transparent);color:var(--dsw-alias-state-business-primary);}',
    '.tb-sv-role.tb-sv-r-tool,.tb-sv-role.tb-sv-r-tool-result{background:color-mix(in srgb,var(--dsw-alias-label-primary) 5%,transparent);color:var(--dsw-alias-label-tertiary);}',
    '.tb-sv-txt{min-width:0;white-space:pre-wrap;word-break:break-word;color:var(--dsw-alias-label-primary);}',
    '.tb-sv-tool .tb-sv-txt,.tb-sv-tool-result .tb-sv-txt{color:var(--dsw-alias-label-secondary);font-size:12px;}',
    '.tb-sv-txt code{font-family:var(--dsh-font-mono,ui-monospace,SFMono-Regular,monospace);font-size:12px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);border-radius:5px;padding:1px 5px;margin-right:6px;}',
    '.tb-sv-args{display:block;margin-top:3px;font-family:var(--dsh-font-mono,ui-monospace,SFMono-Regular,monospace);font-size:11px;color:var(--dsw-alias-label-dimmed);word-break:break-all;}',
    // ─── DSH-10：轻量 toast（body 级单例容器，层级在所有插件浮层之上）───
    '.tb-toast-host{position:fixed;top:20px;left:50%;transform:translateX(-50%);z-index:10080;display:flex;flex-direction:column;align-items:center;gap:8px;pointer-events:none;}',
    '.tb-toast{max-width:min(420px,86vw);background:var(--dsw-alias-bg-overlay,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:12px;box-shadow:0 8px 28px rgba(0,0,0,.28);padding:9px 16px;font-size:13px;line-height:1.45;opacity:1;transition:opacity .2s ease,transform .2s ease;}',
    '.tb-toast.tb-toast-out{opacity:0;transform:translateY(-6px);}',
    // ─── AIDO 对话（看板右栏，视觉规格对齐 DSH 原生对话，token 实测自运行页面）───
    '.tbcc{flex:0 0 400px;min-width:0;border-left:1px solid var(--dsw-alias-border-l1);display:flex;flex-direction:column;min-height:0;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);}',
    '.tbcc-head{display:flex;align-items:center;gap:8px;padding:11px 16px;border-bottom:1px solid var(--dsw-alias-border-l1);}',
    '.tbcc-dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--dsw-alias-label-caption);}',
    '.tbcc-dot.busy{background:var(--dsw-alias-state-warn-primary);animation:tbcc-pulse 1s ease-in-out infinite alternate;}',
    '@keyframes tbcc-pulse{from{opacity:.35}to{opacity:1}}',
    '.tbcc-title{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;font-weight:600;}',
    '.tbcc-scroll{flex:1;min-height:0;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:14px;}',
    '.tbcc-scroll::-webkit-scrollbar{width:6px;}',
    '.tbcc-scroll::-webkit-scrollbar-thumb{border-radius:3px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 14%,transparent);}',
    // 人类消息：右对齐气泡（dsh .gdEzaW_bubble 同款）
    '.tbcc-userRow{display:flex;flex-direction:column;align-items:flex-end;}',
    '.tbcc-bubble{background:var(--dsw-specific-bubble,var(--dsw-alias-bg-layer-2));max-width:88%;color:var(--dsw-alias-label-primary);border-radius:22px;padding:10px 16px;font-size:15px;line-height:24px;white-space:pre-wrap;word-break:break-word;}',
    // 助手消息：无气泡平文（dsh 对话同款）
    '.tbcc-assistant{font-size:15px;line-height:24px;color:var(--dsw-alias-label-primary);word-break:break-word;min-width:0;}',
    '.tbcc-assistant .tb-md{font-size:15px;line-height:24px;}',
    '.tbcc-assistant .tb-md h1,.tbcc-assistant .tb-md h2,.tbcc-assistant .tb-md h3,.tbcc-assistant .tb-md h4{font-size:15px;margin:10px 0 4px;}',
    '.tbcc-cursor{color:var(--dsw-alias-state-business-primary,#679efe);animation:tbcc-pulse .7s infinite alternate;}',
    // 工具行：24px 高 + 三级色图标 + 二级色工具名（dsh .CY-8Ka_root 同款结构）
    '.tbcc-toolRow{display:flex;align-items:center;height:24px;min-width:0;}',
    '.tbcc-toolGlyph{display:inline-flex;width:16px;height:16px;margin-right:6px;color:var(--dsw-alias-label-tertiary);flex:none;justify-content:center;align-items:center;}',
    '.tbcc-toolTitle{color:var(--dsw-alias-label-secondary);font-size:14px;line-height:24px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    // 工具行尾状态徽标（DSH-20）：运行 ⋯ / 完成 ✓ / 出错 ✕（错行整体转错误色）
    '.tbcc-toolMark{flex:none;margin-left:8px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:24px;}',
    '.tbcc-toolMark.err,.tbcc-toolRow.err .tbcc-toolTitle{color:var(--dsw-alias-state-error-primary);}',
    // 系统行 / 工作中状态（dsh「Deep diving…」同款业务蓝）
    '.tbcc-notice{color:var(--dsw-alias-label-caption);font-size:12px;line-height:18px;text-align:center;padding:2px 0;}',
    '.tbcc-working{color:var(--dsw-alias-state-business-primary,#679efe);font-size:13px;line-height:20px;padding:2px 0;}',
    '.tbcc-err{margin:0 16px 6px;padding:5px 10px;border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent);color:var(--dsw-alias-state-error-primary);font-size:12px;white-space:pre-wrap;}',
    // 空态 hero（dsh 空会话 hero 同款布局：标题 + 说明 + 建议）
    '.tbcc-hero{margin:auto 0;display:flex;flex-direction:column;gap:8px;padding:8px 4px;}',
    '.tbcc-heroTitle{font-size:16px;font-weight:600;color:var(--dsw-alias-label-primary);}',
    '.tbcc-heroSub{font-size:13px;line-height:20px;color:var(--dsw-alias-label-tertiary);}',
    '.tbcc-chips{display:flex;flex-direction:column;gap:2px;margin-top:6px;}',
    '.tbcc-chip{text-align:left;border:none;background:transparent;color:var(--dsw-alias-label-secondary);border-radius:8px;padding:7px 10px;font:inherit;font-size:13px;cursor:pointer;transition:background .12s;}',
    '.tbcc-chip:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}',
    // composer：22px 圆角卡片（dsh .uV2eYG_card 同款：input-major 底 + thin 边 + lv2 阴影）
    '.tbcc-composerWrap{padding:10px 14px 2px;}',
    '.tbcc-card{display:flex;flex-direction:column;padding-top:10px;background:var(--dsw-specific-input-major,var(--dsw-alias-bg-layer-2));border:1px solid var(--dsw-alias-border-l2-darkmode-thin,var(--dsw-alias-border-l1));border-radius:22px;box-shadow:var(--dsw-shadow-lv2,0 4px 12px #00000005);}',
    '.tbcc-input{resize:none;border:none;outline:none;background:transparent;color:var(--dsw-alias-label-primary);caret-color:var(--dsw-alias-state-business-primary,#679efe);font:inherit;font-size:15px;line-height:24px;padding:4px 16px 0;min-height:28px;max-height:120px;}',
    '.tbcc-input::placeholder{color:var(--dsw-alias-label-caption);}',
    '.tbcc-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:2px 8px 6px;}',
    '.tbcc-composeBtn{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border:none;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;font-weight:500;cursor:pointer;transition:background .12s;}',
    '.tbcc-composeBtn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}',
    '.tbcc-composeBtn:disabled{opacity:.4;cursor:default;}',
    '.tbcc-trailing{margin-left:auto;display:flex;flex:none;}',
    // 主键：34px 圆形（dsh .uV2eYG_primary 同款：info-fill 蓝、↑ 箭头 / 忙时白色方块）
    '.tbcc-primary{width:34px;height:34px;border:none;border-radius:999px;background:var(--dsw-alias-button-info-fill,#679efe);color:#fff;cursor:pointer;display:grid;place-items:center;transition:background-color .1s;}',
    '.tbcc-primary:hover:not(:disabled){background:var(--dsw-alias-button-info-hover,#4176e6);}',
    '.tbcc-primary:disabled{opacity:.4;cursor:default;}',
    // 统计行（dsh composer 下 stats 同款 caption）
    '.tbcc-stats{text-align:center;color:var(--dsw-alias-label-caption);font-size:11px;line-height:16px;padding:6px 0 4px;}',
  ].join(''))
}
