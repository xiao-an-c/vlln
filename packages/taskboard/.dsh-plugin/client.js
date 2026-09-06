window.__ModuleLoader__.load({
	id: "@vlln/dsh-plugin-taskboard",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

// src/client/index.tsx
var index_exports = {};
__export(index_exports, {
  apply: () => apply,
  inject: () => inject,
  name: () => name
});
module.exports = __toCommonJS(index_exports);

// src/client/state.ts
var import_react = require("react");
var APP_NAME = "AI\u5DE5\u4F5C\u9762\u677F";
var APP_SUB = "AI \u4EFB\u52A1\u6E05\u5355";
var APP_TITLE = "AI\u5DE5\u4F5C\u9762\u677F \xB7 AI \u4EFB\u52A1\u6E05\u5355";
var STATUS_ORDER = ["backlog", "todo", "in_progress", "in_review", "blocked", "done", "canceled"];
var STATUS_LABELS = {
  backlog: "\u5F85\u6279\u51C6",
  todo: "\u5F85\u8BA4\u9886",
  in_progress: "\u8FDB\u884C\u4E2D",
  in_review: "\u5F85\u9A8C\u6536",
  blocked: "\u53D7\u963B",
  done: "\u5DF2\u5B8C\u6210",
  canceled: "\u5DF2\u53D6\u6D88"
};
var PRIORITY_LABELS = { low: "\u4F4E", medium: "\u4E2D", high: "\u9AD8", urgent: "\u7D27\u6025" };
var FOLD_STATUSES = ["done", "canceled"];
var FOLD_THRESHOLD = 6;
var open = false;
var subscribers = /* @__PURE__ */ new Set();
function setOpen(value) {
  open = value;
  subscribers.forEach((notify) => {
    notify(value);
  });
}
function useOpen() {
  const [isOpen, setIsOpen] = (0, import_react.useState)(open);
  (0, import_react.useEffect)(function() {
    subscribers.add(setIsOpen);
    return function() {
      subscribers.delete(setIsOpen);
    };
  }, []);
  return [isOpen, setOpen];
}

// src/client/styles.ts
var PLUGIN_ID = "@vlln/dsh-plugin-taskboard";
var styleTag = null;
function insertStyle(css) {
  if (typeof document === "undefined" || document.head === null) return;
  styleTag?.remove();
  styleTag = document.createElement("style");
  styleTag.setAttribute("data-plugin", PLUGIN_ID);
  styleTag.textContent = css;
  document.head.appendChild(styleTag);
}
function injectTaskboardStyles() {
  insertStyle([
    '[data-slot="sidebar.footer.action"]{display:flex!important;width:100%;flex-wrap:wrap;align-items:stretch;justify-content:stretch;row-gap:4px;}',
    ".tb-entry-btn{flex:1 1 auto;width:100%;height:42px;padding:0 10px 0 8px;display:flex;align-items:center;justify-content:flex-start;gap:8px;border:none;border-radius:12px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font:inherit;font-size:14px;transition:background .12s,color .12s;}",
    ".tb-entry-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}",
    ".tb-entry-ico{display:inline-flex;flex:0 0 auto;}",
    ".tb-entry-txt{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
    '[class*="collapsed"] .tb-entry-txt{display:none;}',
    '[class*="collapsed"] [data-slot="sidebar.footer.action"]{justify-content:center;}',
    '[class*="collapsed"] .tb-entry-btn{flex:0 0 auto;width:36px;height:36px;padding:0;justify-content:center;border-radius:50%;}',
    // body 级 portal 根（层级契约见文件头注释）：26 = 盖过 better-sidebar 宿主(25)、让出 cordis 面板(30)
    // 六轮反馈：backdrop 本体 pointer-events:none、不再铺遮罩——看板改为「浮动窗口」语义
    // （与 better-sidebar 自己的 [data-dsh-panel-host](pe:none) + 面板(pe:auto) 同款）：
    // 面板外的所有点击（侧栏 tab 关闭、主界面输入框…）全部穿透到下层，看板不再影响任何人的点击。
    ".tb-backdrop{position:fixed;inset:0;z-index:26;display:flex;align-items:center;justify-content:center;pointer-events:none;}",
    ".tb-panel{position:relative;pointer-events:auto;width:min(1180px,94vw);height:min(760px,90vh);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:24px;box-shadow:0 24px 80px rgba(0,0,0,.45);display:flex;flex-direction:column;overflow:hidden;}",
    ".tb-head{display:flex;align-items:center;gap:8px;padding:10px 14px;border-bottom:1px solid var(--dsw-alias-border-l1);flex-wrap:wrap;}",
    ".tb-title{font-size:14px;font-weight:600;margin:0;}",
    ".tb-sub{font-size:12px;color:var(--dsw-alias-label-tertiary);}",
    ".tb-btn{display:inline-flex;align-items:center;background:transparent;color:var(--dsw-alias-label-primary);border:none;border-radius:999px;height:30px;padding:0 10px;font:inherit;font-size:13px;cursor:pointer;transition:background .12s;}",
    ".tb-btn:hover{background:var(--dsw-alias-interactive-bg-hover);}",
    ".tb-btn.on{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 12%,transparent);color:var(--dsw-alias-state-success-primary);}",
    ".tb-spacer{flex:1;}",
    ".tb-err{padding:6px 14px;background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent);color:var(--dsw-alias-state-error-primary);font-size:12px;white-space:pre-wrap;}",
    ".tb-dd{position:relative;display:inline-flex;}",
    ".tb-dd-t{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 8px 0 12px;background:transparent;border:none;border-radius:999px;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;cursor:pointer;transition:background .12s;}",
    ".tb-dd-t:hover,.tb-dd-t.tb-o{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}",
    ".tb-dd-l{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:220px;}",
    ".tb-dd-bk{position:fixed;inset:0;z-index:9400;}",
    ".tb-dd-m{position:absolute;top:calc(100% + 4px);left:0;min-width:200px;max-height:280px;overflow:auto;z-index:9500;background:var(--dsw-specific-menu,var(--dsw-alias-bg-overlay));border:1px solid var(--dsw-alias-border-l1);border-radius:12px;padding:4px;}",
    ".tb-dd-o{display:flex;align-items:center;justify-content:space-between;padding:6px 10px;border-radius:8px;font-size:13px;color:var(--dsw-alias-label-secondary);cursor:pointer;}",
    ".tb-dd-o:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}",
    ".tb-dd-o.sel{color:var(--dsw-alias-label-primary);}",
    ".tb-layout{display:flex;flex:1;min-height:0;}",
    ".tb-side{flex:0 0 200px;width:200px;border-right:1px solid var(--dsw-alias-border-l1);padding:10px 8px;overflow:auto;display:flex;flex-direction:column;gap:2px;}",
    // DSH-25 返工：.tb-side-h 标题行已删——左栏顶部「分类 | 助手」切换行（.tb-left-tabs）取代其位置
    ".tb-cati{display:flex;align-items:center;gap:6px;padding:5px 8px;border-radius:8px;font-size:13px;color:var(--dsw-alias-label-secondary);cursor:pointer;}",
    ".tb-cati:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}",
    ".tb-cati.sel{background:color-mix(in srgb,var(--dsw-alias-label-primary) 9%,transparent);color:var(--dsw-alias-label-primary);font-weight:500;}",
    ".tb-cati .nm{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
    ".tb-cati .cnt{font-size:11px;color:var(--dsw-alias-label-tertiary);}",
    ".tb-cati .ops{display:none;gap:2px;align-items:center;}",
    ".tb-cati:hover .ops{display:inline-flex;}",
    ".tb-cati:hover .cnt{display:none;}",
    ".tb-mini{min-width:20px;height:20px;padding:0 4px;display:inline-flex;align-items:center;justify-content:center;border:none;background:transparent;border-radius:6px;color:var(--dsw-alias-label-tertiary);cursor:pointer;font:inherit;font-size:11px;}",
    ".tb-mini:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}",
    ".tb-mini.dng:hover{color:var(--dsw-alias-state-error-primary);}",
    ".tb-newcat{display:flex;gap:4px;padding:4px 6px 2px;align-items:center;}",
    ".tb-newcat input{flex:1;min-width:0;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;height:26px;padding:0 8px;font:inherit;font-size:12px;}",
    ".tb-cati.add{color:var(--dsw-alias-label-tertiary);}",
    ".tb-main{flex:1;min-width:0;overflow:auto;padding:14px 16px;}",
    ".tb-board{display:flex;gap:10px;align-items:flex-start;min-height:100%;}",
    ".tb-col{flex:1 0 186px;max-width:250px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;padding:8px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 4%,transparent);}",
    ".tb-ch{display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary);padding:2px 4px 8px;}",
    // DSH-12：done/canceled 列头折叠开关（▸/▾）与折叠摘要行
    ".tb-ch-tog{display:inline-flex;align-items:center;gap:4px;background:transparent;border:none;padding:0;font:inherit;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary);cursor:pointer;text-transform:inherit;letter-spacing:inherit;}",
    ".tb-ch-tog:hover{color:var(--dsw-alias-label-primary);}",
    ".tb-ch-ar{font-size:10px;line-height:1;opacity:.7;}",
    ".tb-fold{display:flex;flex-direction:column;gap:2px;border:1px dashed var(--dsw-alias-border-l1);border-radius:8px;padding:8px 10px;margin:2px 0 6px;cursor:pointer;color:var(--dsw-alias-label-tertiary);font-size:12px;transition:background .12s,color .12s,border-color .12s;}",
    ".tb-fold:hover{color:var(--dsw-alias-label-secondary);border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-interactive-bg-hover);}",
    ".tb-fold-sub{font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
    ".tb-card{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:8px 10px;margin-bottom:6px;cursor:pointer;}",
    ".tb-card:hover{border-color:var(--dsw-alias-border-l2);}",
    ".tb-key{font-size:11px;color:var(--dsw-alias-label-tertiary);font-family:var(--dsh-font-mono,ui-monospace,monospace);}",
    ".tb-t{font-size:13px;margin:3px 0 6px;line-height:1.35;}",
    ".tb-cp{display:inline-flex;font-size:10px;line-height:16px;border-radius:99px;padding:0 8px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 9%,transparent);color:var(--dsw-alias-label-secondary);margin-right:4px;}",
    ".tb-cp.cat{background:color-mix(in srgb,var(--dsw-alias-label-primary) 9%,transparent);color:var(--dsw-alias-label-secondary);}",
    ".tb-cp.ip{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 12%,transparent);color:var(--dsw-alias-state-business-primary);}",
    ".tb-cp.ir{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 12%,transparent);color:var(--dsw-alias-state-warn-primary);}",
    ".tb-cp.bl{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent);color:var(--dsw-alias-state-error-primary);}",
    ".tb-cp.dn{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 12%,transparent);color:var(--dsw-alias-state-success-primary);}",
    // DSH-25：对话移入左栏后右栏只剩详情——详情回归流内列（flex 铺满 .tb-right），不再 absolute 层叠
    ".tb-detail{position:relative;flex:1;min-width:0;overflow:hidden;background:var(--dsw-alias-bg-layer-1);display:flex;flex-direction:column;}",
    // DSH-23：固定头紧凑化（padding 12/16→10/12），滚动区由此下移给操作条让位
    ".tb-dh{padding:10px 12px;border-bottom:1px solid var(--dsw-alias-border-l1);}",
    ".tb-db{flex:1;overflow:auto;padding:12px 16px;}",
    ".tb-tb{display:flex;align-items:flex-start;gap:8px;margin:4px 0 8px;}",
    ".tb-tb strong{font-size:14px;flex:1;}",
    ".tb-x{width:28px;height:28px;display:inline-flex;align-items:center;justify-content:center;background:transparent;border:none;border-radius:8px;color:var(--dsw-alias-label-tertiary);cursor:pointer;font-size:14px;}",
    ".tb-x:hover{background:var(--dsw-alias-interactive-bg-hover);}",
    // DSH-23：时间行与编号同行（.tb-dtop 两端对齐）；时间文本超长时省略号收缩，窄列不把编号挤出视野
    ".tb-dtop{display:flex;justify-content:space-between;align-items:baseline;gap:8px;min-width:0;}",
    ".tb-dtop .tb-key{flex:none;}",
    ".tb-ml{font-size:11px;color:var(--dsw-alias-label-dimmed);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
    // DSH-23 二次返工：字段区 = 固定两列 grid（行 A 分类+主任务、行 B 模式+会话），列起点天然对齐。
    // 为什么不用 flex-wrap + flex-basis:50%：wrap 按「基准尺寸」贪心放置且先于收缩——两项 50%+50%
    // 加列间距必然超行宽，第二项直接换行再被 grow 拉满（视觉一行一个，正是验收打回的根因）；
    // grid 两列是确定性并排，minmax(0,1fr) 让列内省略号收缩、320px 窄列不破版。
    ".tb-drow{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:6px 16px;margin-top:6px;min-width:0;}",
    ".tb-dcat{display:flex;align-items:center;gap:8px;min-width:0;font-size:12px;color:var(--dsw-alias-label-tertiary);}",
    // 仅会话独占行 B（无预设）时显式归位第二列，与主任务同列对齐；两字段俱全时自动放置即已正确
    ".tb-drow .tb-dsess{grid-column:2;}",
    // 下拉触发文本超长省略号（主任务选项含「编号 标题」，460px 默认宽也可能放不下）
    ".tb-dcat .tb-dd{flex:1;min-width:0;}",
    ".tb-dcat .tb-dd-t{flex:1;min-width:0;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left;}",
    // 会话格：状态 chip 不收缩（返工4 起格内只有「查看会话」按钮 + 运行状态，id 已移除）
    ".tb-dcat .tb-cp{flex:none;}",
    ".tb-desc{white-space:pre-wrap;font-size:13px;line-height:1.5;background:var(--dsw-alias-bg-layer-2);border-radius:8px;padding:10px;}",
    // DSH-23：操作按钮紧凑化（32→28 高、14→12 水平 padding）
    ".tb-act{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0;}",
    ".tb-act button{border:1px solid var(--dsw-alias-border-l1);border-radius:999px;height:28px;padding:0 12px;font:inherit;font-size:13px;cursor:pointer;background:transparent;color:var(--dsw-alias-label-primary);}",
    ".tb-act button:hover{background:var(--dsw-alias-interactive-bg-hover);}",
    ".tb-act button.pri{background:var(--dsw-alias-button-contrast-fill,var(--dsw-alias-label-primary));border-color:transparent;color:var(--dsw-alias-bg-base);}",
    ".tb-act button.dng{color:var(--dsw-alias-state-error-primary);}",
    ".tb-sec{font-size:11px;font-weight:600;color:var(--dsw-alias-label-tertiary);text-transform:uppercase;letter-spacing:.04em;margin:14px 0 6px;}",
    // DSH-23：滚动区首个小节（关联任务）不额外留白，补回操作条移走后的顶部密度
    ".tb-db .tb-sec:first-child{margin-top:0;}",
    // DSH-23：固定操作条（.tb-dh 内、.tb-db 之前常驻）——人工权威操作与任务管理两组，
    // 细分隔线与字段区分界、竖线分组；flex-wrap 允许窄列换行，按钮不随描述/评论滚动
    ".tb-dops{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin-top:8px;padding-top:8px;border-top:1px solid var(--dsw-alias-border-l1);}",
    ".tb-dops .tb-act{margin:0;gap:6px;}",
    ".tb-dops-sep{flex:none;width:1px;height:18px;background:var(--dsw-alias-border-l1);}",
    ".tb-cm{border-left:2px solid var(--dsw-alias-border-l2);padding:2px 10px;margin:8px 0;font-size:12px;}",
    ".tb-cm .mt{color:var(--dsw-alias-label-tertiary);font-size:11px;margin-bottom:2px;}",
    ".tb-cm .bd{white-space:pre-wrap;line-height:1.45;}",
    ".tb-modal{position:absolute;inset:0;background:var(--dsw-alias-bg-mask-drop,rgba(0,0,0,.45));display:flex;align-items:center;justify-content:center;z-index:20;}",
    ".tb-form{width:min(480px,92%);background:var(--dsw-specific-menu,var(--dsw-alias-bg-overlay));border:1px solid var(--dsw-alias-border-l1);border-radius:20px;padding:24px;display:flex;flex-direction:column;gap:14px;box-shadow:0 16px 48px rgba(0,0,0,.3);}",
    ".tb-form strong{font-size:16px;font-weight:600;margin-bottom:2px;}",
    ".tb-form label{font-size:12px;color:var(--dsw-alias-label-secondary);display:flex;flex-direction:column;gap:6px;min-width:0;}",
    ".tb-form input,.tb-form textarea{background:color-mix(in srgb,var(--dsw-alias-label-primary) 5%,transparent);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l2);border-radius:10px;font:inherit;font-size:13px;transition:border-color .12s,background .12s;}",
    ".tb-form input{height:38px;padding:0 12px;}",
    ".tb-form textarea{padding:10px 12px;line-height:1.5;resize:vertical;}",
    ".tb-form input:focus,.tb-form textarea:focus{outline:none;border-color:var(--dsw-alias-label-tertiary);background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);}",
    // 弹窗内下拉 → 框式选择器（与输入框同视觉：等高/同边框/同底色，右侧 SVG 箭头）
    ".tb-form .tb-dd{display:flex;width:100%;}",
    ".tb-form .tb-dd-t{width:100%;height:38px;padding:0 12px;justify-content:flex-start;gap:6px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 5%,transparent);border:1px solid var(--dsw-alias-border-l2);border-radius:10px;color:var(--dsw-alias-label-primary);font-size:13px;}",
    // DSH-7：箭头由 ::after "▾" 文本字符改为内联 SVG（.tb-dd-a）；仅表单内显示，头部胶囊下拉保持原样
    ".tb-dd-a{display:none;flex:none;}",
    ".tb-form .tb-dd-a{display:block;margin-left:auto;opacity:.55;transition:transform .15s;}",
    ".tb-form .tb-dd-t.tb-o .tb-dd-a{transform:rotate(180deg);}",
    ".tb-form .tb-dd-t:hover,.tb-form .tb-dd-t.tb-o{background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);border-color:var(--dsw-alias-label-tertiary);}",
    ".tb-form .tb-dd-m{min-width:100%;}",
    ".tb-form .row{display:flex;gap:12px;}",
    ".tb-form .row>label{flex:1;min-width:0;}",
    ".tb-form .tb-act{margin:6px 0 0;justify-content:flex-end;gap:10px;}",
    ".tb-form .tb-act button{height:34px;}",
    // DSH-6 弹窗交互：禁用态按钮 / 按钮行提示 / 弹窗内错误条
    ".tb-act button:disabled{opacity:.45;cursor:not-allowed;}",
    ".tb-act button:disabled:hover{background:transparent;}",
    ".tb-act button.pri:disabled,.tb-act button.pri:disabled:hover{background:var(--dsw-alias-button-contrast-fill,var(--dsw-alias-label-primary));}",
    ".tb-form-hint{font-size:12px;color:var(--dsw-alias-state-warn-primary);margin-right:auto;align-self:center;}",
    ".tb-form-err{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent);color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:1.5;border-radius:8px;padding:8px 10px;white-space:pre-wrap;word-break:break-all;}",
    ".tb-empty{color:var(--dsw-alias-label-tertiary);font-size:13px;padding:32px;text-align:center;}",
    // ─── DSH-8：面板全屏（DSH-22 起详情/对话为流内列拖拽调宽，加宽特例 .tb-dwide 已删）───
    ".tb-panel.tb-full{width:100vw;height:100vh;max-width:100vw;max-height:100vh;border-radius:0;border:none;}",
    // ─── DSH-25 返工：左右布局——左栏（「分类 | 助手」二选一面板切换，右缘拖拽调宽）+ 右栏（仅详情列）───
    // 左栏宽 320–720 由 App.tsx 拖拽控制（记忆 tb:width:left）；内部纵向 flex：
    // 顶部切换行 + 单一面板（分类或助手互斥渲染，吃掉切换行以下全部高度）。
    // 不设 overflow:hidden——分隔条钉在右缘并外扩 3px 骑跨边框线，裁切会吃掉拖拽热区。
    ".tb-left{flex:0 0 auto;position:relative;min-width:0;display:flex;flex-direction:column;border-right:1px solid var(--dsw-alias-border-l1);}",
    // 切换行占原分类标题位置（返工反馈：上下堆叠太占空间，改二选一切换）；
    // 视觉沿用分类小标题规格，选中项以「分类行选中」同款 9% 底色点亮；
    // position:relative 是 DSH-44 设置弹层（.tb-setwrap）的定位锚点
    ".tb-left-tabs{position:relative;display:flex;align-items:center;gap:2px;padding:8px 8px 6px;border-bottom:1px solid var(--dsw-alias-border-l1);}",
    ".tb-left-tab{border:none;background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;padding:2px 8px;border-radius:6px;cursor:pointer;}",
    ".tb-left-tab:hover{color:var(--dsw-alias-label-primary);}",
    ".tb-left-tab.on{background:color-mix(in srgb,var(--dsw-alias-label-primary) 9%,transparent);color:var(--dsw-alias-label-primary);}",
    ".tb-left-tab:disabled{opacity:.4;cursor:default;}",
    // ─── DSH-44：左栏「分类 | 助手」行右侧设置入口 + 项目设置弹层 ───
    // 齿轮按钮 margin-left:auto 推到行最右，高亮口径与 .tb-left-tab.on 同款 9% 底色
    ".tb-left-gear{margin-left:auto;flex:none;width:22px;height:22px;display:inline-flex;align-items:center;justify-content:center;border:none;background:transparent;border-radius:6px;color:var(--dsw-alias-label-tertiary);cursor:pointer;padding:0;}",
    ".tb-left-gear:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}",
    ".tb-left-gear.on{background:color-mix(in srgb,var(--dsw-alias-label-primary) 9%,transparent);color:var(--dsw-alias-label-primary);}",
    ".tb-left-gear:disabled{opacity:.4;cursor:default;}",
    // 弹层挂在切换行下方：bk 铺视口承接「点弹层外关闭」（透明、只吃一次点击关面板），
    // 面板 z 高于 bk 才能交互；wrap z:15 压过左栏内容与分隔条（auto）、让位任务弹窗（.tb-modal z:20）
    ".tb-setwrap{position:absolute;top:calc(100% + 6px);right:8px;z-index:15;}",
    ".tb-set-bk{position:fixed;inset:0;z-index:9400;}",
    ".tb-setpanel{position:relative;z-index:9500;width:300px;display:flex;flex-direction:column;gap:10px;background:var(--dsw-specific-menu,var(--dsw-alias-bg-overlay));border:1px solid var(--dsw-alias-border-l1);border-radius:12px;padding:12px;box-shadow:0 8px 28px rgba(0,0,0,.28);}",
    ".tb-set-h{font-size:11px;font-weight:600;color:var(--dsw-alias-label-tertiary);text-transform:uppercase;letter-spacing:.04em;margin:0;}",
    ".tb-set-item{display:flex;flex-direction:column;gap:4px;}",
    ".tb-set-row{display:flex;align-items:center;justify-content:space-between;gap:8px;}",
    ".tb-set-t{font-size:13px;color:var(--dsw-alias-label-primary);}",
    ".tb-set-d{font-size:11px;line-height:1.5;color:var(--dsw-alias-label-tertiary);}",
    // 面板在左栏内占满切换行以下全部高度；右边框由 .tb-left 统一承担
    ".tb-left .tb-side{flex:1 1 auto;min-height:0;width:auto;border-right:none;}",
    // 分隔条钉左栏右缘、外扩 3px 对中 6px 热区；绝对定位不占流内空间
    ".tb-left>.tb-split{position:absolute;top:0;right:-3px;height:100%;}",
    // 右栏（DSH-25 起只装详情，DSH-22 的 z 轴层叠特例已删）：display:flex 让详情 flex 铺满
    ".tb-right{flex:0 0 auto;display:flex;min-width:0;overflow:hidden;border-left:1px solid var(--dsw-alias-border-l1);}",
    ".tb-split{flex:none;width:6px;cursor:col-resize;background:transparent;transition:background .12s;}",
    ".tb-split:hover,.tb-split.on{background:var(--dsw-alias-interactive-bg-hover);}",
    // ─── DSH-8：Markdown 渲染（tb-md）───
    ".tb-md{font-size:13px;line-height:1.6;white-space:normal;word-break:break-word;}",
    ".tb-md>*:first-child{margin-top:0;}",
    ".tb-md>*:last-child{margin-bottom:0;}",
    ".tb-md h1,.tb-md h2,.tb-md h3,.tb-md h4,.tb-md h5,.tb-md h6{margin:14px 0 6px;line-height:1.35;font-weight:600;}",
    ".tb-md h1{font-size:20px;}",
    ".tb-md h2{font-size:17px;}",
    ".tb-md h3{font-size:15px;}",
    ".tb-md h4{font-size:14px;}",
    ".tb-md h5,.tb-md h6{font-size:13px;}",
    ".tb-md p{margin:6px 0;}",
    ".tb-md ul,.tb-md ol{margin:6px 0;padding-left:22px;}",
    ".tb-md li{margin:2px 0;}",
    ".tb-md blockquote{margin:8px 0;padding:4px 12px;border-left:3px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);background:color-mix(in srgb,var(--dsw-alias-label-primary) 4%,transparent);border-radius:0 8px 8px 0;}",
    ".tb-md code.tb-md-code{font-family:var(--dsh-font-mono,ui-monospace,SFMono-Regular,monospace);font-size:12px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);border-radius:5px;padding:1px 5px;}",
    ".tb-md pre{margin:8px 0;padding:10px 12px;background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l1);border-radius:10px;overflow:auto;}",
    ".tb-md pre code{font-family:var(--dsh-font-mono,ui-monospace,SFMono-Regular,monospace);font-size:12px;line-height:1.5;background:transparent;padding:0;border-radius:0;white-space:pre;}",
    ".tb-md a{color:var(--dsw-alias-state-business-primary);text-decoration:none;}",
    ".tb-md a:hover{text-decoration:underline;}",
    ".tb-md img{max-width:100%;border-radius:8px;}",
    ".tb-md table{border-collapse:collapse;margin:8px 0;font-size:12px;max-width:100%;display:block;overflow-x:auto;}",
    ".tb-md th,.tb-md td{border:1px solid var(--dsw-alias-border-l1);padding:4px 8px;}",
    ".tb-md th{background:color-mix(in srgb,var(--dsw-alias-label-primary) 6%,transparent);font-weight:600;}",
    ".tb-md hr{border:none;border-top:1px solid var(--dsw-alias-border-l1);margin:12px 0;}",
    ".tb-md del{opacity:.7;}",
    ".tb-md-empty{font-size:13px;color:var(--dsw-alias-label-dimmed);}",
    // Markdown 块右上角悬停 ⛶（全屏查看入口）
    ".tb-mdwrap{position:relative;min-width:0;}",
    ".tb-mdexp{position:absolute;top:6px;right:6px;display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);border-radius:7px;color:var(--dsw-alias-label-tertiary);cursor:pointer;font:inherit;font-size:11px;opacity:0;transition:opacity .12s,background .12s,color .12s;}",
    ".tb-mdwrap:hover .tb-mdexp,.tb-mdexp:focus-visible{opacity:1;}",
    ".tb-mdexp:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}",
    // Markdown 全屏查看浮层
    // Markdown 全屏查看浮层（body 级 portal，29 = 盖过看板浮层 26 与编辑器全屏 28）
    ".tb-mdfull{position:fixed;inset:0;z-index:29;background:var(--dsw-alias-bg-mask-drop,rgba(0,0,0,.55));display:flex;align-items:center;justify-content:center;}",
    ".tb-mdfull-p{width:min(1080px,94vw);height:min(86vh,900px);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:20px;box-shadow:0 24px 80px rgba(0,0,0,.4);display:flex;flex-direction:column;overflow:hidden;}",
    ".tb-mdfull-h{display:flex;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid var(--dsw-alias-border-l1);}",
    ".tb-mdfull-h strong{font-size:14px;}",
    ".tb-mdfull-b{flex:1;overflow:auto;padding:18px 22px;}",
    // ─── DSH-8：Markdown 编辑器（tb-mde）───
    // 四轮反馈：行内 = 干净输入框 + 右上角「内部悬浮」⛶（无按钮条、无 编辑/预览 seg）；
    // 编辑/预览展示与主提交按钮统一收进全屏（tb-mde-full-*）。
    ".tb-mde{position:relative;display:flex;flex-direction:column;gap:6px;min-width:0;}",
    ".tb-mde-hint{font-size:11px;color:var(--dsw-alias-label-dimmed);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
    ".tb-mde-sp{flex:1;}",
    // 悬浮在输入框内部右上角的 ⛶：小方块、半透明底、悬停点亮；不挡 resize 手柄（右下角）
    ".tb-mde-fs{position:absolute;top:7px;right:7px;z-index:1;width:24px;height:24px;padding:0;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);border-radius:7px;color:var(--dsw-alias-label-tertiary);cursor:pointer;opacity:.8;transition:opacity .12s,background .12s,color .12s;box-shadow:0 1px 4px rgba(0,0,0,.1);}",
    ".tb-mde-fs:hover{opacity:1;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}",
    // DSH-19：× 清空按钮（clearable 时显示在 ⛶ 左侧；内容非空才出现，点击清空并同步清草稿）
    ".tb-mde-clr{position:absolute;top:7px;right:36px;z-index:1;width:24px;height:24px;padding:0;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);border-radius:7px;color:var(--dsw-alias-label-tertiary);cursor:pointer;opacity:.8;transition:opacity .12s,background .12s,color .12s;box-shadow:0 1px 4px rgba(0,0,0,.1);}",
    ".tb-mde-clr:hover{opacity:1;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-state-error-primary);}",
    ".tb-mde-ta{width:100%;box-sizing:border-box;background:color-mix(in srgb,var(--dsw-alias-label-primary) 5%,transparent);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l2);border-radius:10px;font:inherit;font-size:13px;line-height:1.55;padding:10px 12px;resize:vertical;min-height:64px;transition:border-color .12s,background .12s;}",
    ".tb-mde-ta:focus{outline:none;border-color:var(--dsw-alias-label-tertiary);background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);}",
    // 行内输入框给右上角悬浮 ⛶ 让位（全屏双栏里的 textarea 不在 .tb-mde 内，不受影响）
    ".tb-mde .tb-mde-ta{padding-right:38px;}",
    // DSH-19：clearable 时再给 × 让位（排在前一条之后同权重覆盖；全屏无 × 不命中）
    ".tb-mde .tb-mde-ta-clr{padding-right:70px;}",
    // 提交失败就地错误（行内）
    ".tb-mde-err{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent);color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:1.5;border-radius:8px;padding:6px 10px;white-space:pre-wrap;word-break:break-all;}",
    ".tb-mde-pv{border:1px dashed var(--dsw-alias-border-l2);border-radius:10px;padding:10px 12px;min-height:64px;max-height:240px;overflow:auto;background:color-mix(in srgb,var(--dsw-alias-label-primary) 3%,transparent);}",
    // Markdown 编辑器全屏（整视口双栏：左编辑右预览，窄屏上下堆叠；body 级 portal，28 = 盖过看板浮层 26）
    ".tb-mde-full{position:fixed;inset:0;z-index:28;background:var(--dsw-alias-bg-mask-drop,rgba(0,0,0,.55));display:flex;align-items:stretch;justify-content:stretch;}",
    ".tb-mde-full-p{flex:1;display:flex;flex-direction:column;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);min-width:0;min-height:0;}",
    ".tb-mde-full-h{display:flex;align-items:center;gap:10px;padding:10px 16px;border-bottom:1px solid var(--dsw-alias-border-l1);}",
    ".tb-mde-full-h strong{font-size:14px;}",
    ".tb-mde-full-pri{display:inline-flex;align-items:center;border:none;border-radius:999px;height:30px;padding:0 14px;cursor:pointer;background:var(--dsw-alias-button-contrast-fill,var(--dsw-alias-label-primary));color:var(--dsw-alias-bg-base);font:inherit;font-size:13px;}",
    ".tb-mde-full-err{padding:6px 16px;background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent);color:var(--dsw-alias-state-error-primary);font-size:12px;white-space:pre-wrap;}",
    ".tb-mde-full-b{flex:1;min-height:0;display:flex;}",
    ".tb-mde-full-pane{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;padding:12px 14px;}",
    ".tb-mde-full-pane+.tb-mde-full-pane{border-left:1px solid var(--dsw-alias-border-l1);}",
    ".tb-mde-full-lab{font-size:11px;font-weight:600;color:var(--dsw-alias-label-tertiary);text-transform:uppercase;letter-spacing:.04em;margin-bottom:8px;}",
    ".tb-mde-full-pane .tb-mde-ta{flex:1;resize:none;min-height:0;}",
    ".tb-mde-full-pane .tb-mde-pv{flex:1;max-height:none;border-style:solid;}",
    "@media (max-width:760px){.tb-mde-full-b{flex-direction:column;}.tb-mde-full-pane+.tb-mde-full-pane{border-left:none;border-top:1px solid var(--dsw-alias-border-l1);}}",
    // 表单字段（label 的无副作用替代：MdEditor/Sel 等含按钮的复合控件不包 label，避免点击转发）
    ".tb-form .tb-field{font-size:12px;color:var(--dsw-alias-label-secondary);display:flex;flex-direction:column;gap:6px;min-width:0;}",
    // 评论框（DSH-23 返工起固定在详情列底部）：.tb-db 的兄弟节点 + flex:none 钉底不随滚动，
    // 顶部分隔线与固定头 .tb-dh 的 border-bottom 呼应；本体与创建/编辑任务的编辑器完全同构
    ".tb-cmtwrap{flex:none;flex-shrink:0;padding:10px 12px 12px;border-top:1px solid var(--dsw-alias-border-l1);}",
    // ─── DSH-14：任务关联（双向链接）───
    // 抽屉「关联任务」区的可点击任务链接（Obsidian 式互跳）
    ".tb-link{background:transparent;border:none;padding:0;font:inherit;font-size:13px;color:var(--dsw-alias-state-business-primary);cursor:pointer;text-align:left;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
    ".tb-link:hover{text-decoration:underline;}",
    ".tb-linkrow{display:flex;align-items:center;gap:8px;margin:4px 0;min-width:0;font-size:13px;}",
    ".tb-linkrow.sub{padding-left:16px;}",
    // 新建子任务弹窗里固定的主任务展示行（只读）
    ".tb-fixedparent{display:flex;align-items:center;height:38px;padding:0 12px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 5%,transparent);border:1px dashed var(--dsw-alias-border-l2);border-radius:10px;color:var(--dsw-alias-label-primary);font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
    // DSH-14 返工（依赖序）：详情抽屉的未完成依赖告警横幅（子任务是依赖项，先执行子任务）
    ".tb-depwarn{display:flex;gap:6px;align-items:flex-start;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 12%,transparent);color:var(--dsw-alias-state-warn-primary);font-size:12px;line-height:1.55;border-radius:8px;padding:8px 10px;margin:6px 0;}",
    // DSH-50：待助手验收提示行（in_review 且放权时）——信息性提示非告警，业务蓝区别于 ⛔ 依赖告警；
    // 贴滚动区顶部（margin-top:0 对齐 .tb-db 首元素），人类验收按钮不隐藏不降级
    ".tb-acchint{display:flex;gap:6px;align-items:flex-start;background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 10%,transparent);color:var(--dsw-alias-state-business-primary);font-size:12px;line-height:1.55;border-radius:8px;padding:8px 10px;margin:0 0 6px;}",
    // DSH-29：前置依赖行的移除按钮（✕ 小型透明按钮，悬停转警示色）
    ".tb-depdel{flex:none;background:transparent;border:none;padding:0 4px;font-size:12px;line-height:1;color:var(--dsw-alias-label-tertiary);cursor:pointer;}",
    ".tb-depdel:hover{color:var(--dsw-alias-state-warn-primary);}",
    // ─── DSH-15：会话回放查看器（tb-sv）───
    ".tb-sv{width:min(860px,94%);height:min(76vh,860px);background:var(--dsw-specific-menu,var(--dsw-alias-bg-overlay));border:1px solid var(--dsw-alias-border-l1);border-radius:20px;padding:16px 18px;display:flex;flex-direction:column;gap:10px;box-shadow:0 16px 48px rgba(0,0,0,.3);}",
    ".tb-sv-h{display:flex;align-items:center;gap:10px;}",
    ".tb-sv-h strong{font-size:15px;font-weight:600;}",
    ".tb-sv-body{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:8px;padding-right:4px;}",
    ".tb-sv-empty{color:var(--dsw-alias-label-tertiary);font-size:13px;padding:28px;text-align:center;}",
    ".tb-sv-row{display:flex;gap:8px;align-items:flex-start;font-size:13px;line-height:1.55;}",
    ".tb-sv-role{flex:none;margin-top:2px;font-size:11px;border-radius:6px;padding:1px 7px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);color:var(--dsw-alias-label-secondary);}",
    ".tb-sv-role.tb-sv-r-user{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 16%,transparent);color:var(--dsw-alias-state-business-primary);}",
    ".tb-sv-role.tb-sv-r-tool,.tb-sv-role.tb-sv-r-tool-result{background:color-mix(in srgb,var(--dsw-alias-label-primary) 5%,transparent);color:var(--dsw-alias-label-tertiary);}",
    ".tb-sv-txt{min-width:0;white-space:pre-wrap;word-break:break-word;color:var(--dsw-alias-label-primary);}",
    ".tb-sv-tool .tb-sv-txt,.tb-sv-tool-result .tb-sv-txt{color:var(--dsw-alias-label-secondary);font-size:12px;}",
    ".tb-sv-txt code{font-family:var(--dsh-font-mono,ui-monospace,SFMono-Regular,monospace);font-size:12px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);border-radius:5px;padding:1px 5px;margin-right:6px;}",
    ".tb-sv-args{display:block;margin-top:3px;font-family:var(--dsh-font-mono,ui-monospace,SFMono-Regular,monospace);font-size:11px;color:var(--dsw-alias-label-dimmed);word-break:break-all;}",
    // ─── DSH-10：轻量 toast（body 级单例容器，层级在所有插件浮层之上）───
    ".tb-toast-host{position:fixed;top:20px;left:50%;transform:translateX(-50%);z-index:10080;display:flex;flex-direction:column;align-items:center;gap:8px;pointer-events:none;}",
    ".tb-toast{max-width:min(420px,86vw);background:var(--dsw-alias-bg-overlay,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:12px;box-shadow:0 8px 28px rgba(0,0,0,.28);padding:9px 16px;font-size:13px;line-height:1.45;opacity:1;transition:opacity .2s ease,transform .2s ease;}",
    ".tb-toast.tb-toast-out{opacity:0;transform:translateY(-6px);}",
    // ─── AI工作面板 对话（看板左栏·与分类二选一面板，视觉规格对齐 DSH 原生对话，token 实测自运行页面）───
    // DSH-25：对话为左栏流内列（flex:1 占切换行以下全部高度），不再是右栏顶层（DSH-22 的 z 轴层叠已删）。
    // 不透明底色必须有——透明会透出下层内容（DSH-22 验收打回的真实缺陷，挪到左栏后同理保留）；
    // flex 纵向布局撑起 滚动区(flex:1)/composer 结构不变。
    ".tbcc{flex:1;min-height:0;min-width:0;display:flex;flex-direction:column;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);}",
    ".tbcc-head{display:flex;align-items:center;gap:8px;padding:11px 16px;border-bottom:1px solid var(--dsw-alias-border-l1);}",
    ".tbcc-dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--dsw-alias-label-caption);}",
    ".tbcc-dot.busy{background:var(--dsw-alias-state-warn-primary);animation:tbcc-pulse 1s ease-in-out infinite alternate;}",
    "@keyframes tbcc-pulse{from{opacity:.35}to{opacity:1}}",
    ".tbcc-title{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;font-weight:600;}",
    // 会话列表（DSH-20）：历史会话下拉 + 新建按钮（head 内右置；title 不再独占 flex:1）
    ".tbcc-head .tbcc-title{flex:0 1 auto;}",
    ".tbcc-spacer{flex:1;}",
    ".tbcc-sessSel{max-width:120px;height:26px;padding:0 4px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:12px;cursor:pointer;}",
    // DSH-45：规划助手模型/推理等级选择器（与会话选择器同款视觉；独立类名避免与 .tbcc-sessSel 的既有查询混淆）
    ".tbcc-modelSel{max-width:150px;height:26px;padding:0 4px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:12px;cursor:pointer;}",
    ".tbcc-effortSel{max-width:92px;height:26px;padding:0 4px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:12px;cursor:pointer;}",
    // DSH-45：目录不可用时的只读回显文本（当前生效选择 + 失败提示 title）
    ".tbcc-modelRo{max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:var(--dsw-alias-label-tertiary);cursor:default;}",
    ".tbcc-sessNew{flex:none;width:26px;height:26px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:14px;line-height:1;cursor:pointer;}",
    ".tbcc-sessNew:hover{color:var(--dsw-alias-label-primary);}",
    ".tbcc-scroll{flex:1;min-height:0;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:14px;}",
    ".tbcc-scroll::-webkit-scrollbar{width:6px;}",
    ".tbcc-scroll::-webkit-scrollbar-thumb{border-radius:3px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 14%,transparent);}",
    // 人类消息：右对齐气泡（dsh .gdEzaW_bubble 同款）
    ".tbcc-userRow{display:flex;flex-direction:column;align-items:flex-end;}",
    ".tbcc-bubble{background:var(--dsw-specific-bubble,var(--dsw-alias-bg-layer-2));max-width:88%;color:var(--dsw-alias-label-primary);border-radius:22px;padding:10px 16px;font-size:15px;line-height:24px;white-space:pre-wrap;word-break:break-word;}",
    // 助手消息：无气泡平文（dsh 对话同款）
    ".tbcc-assistant{font-size:15px;line-height:24px;color:var(--dsw-alias-label-primary);word-break:break-word;min-width:0;}",
    ".tbcc-assistant .tb-md{font-size:15px;line-height:24px;}",
    ".tbcc-assistant .tb-md h1,.tbcc-assistant .tb-md h2,.tbcc-assistant .tb-md h3,.tbcc-assistant .tb-md h4{font-size:15px;margin:10px 0 4px;}",
    ".tbcc-cursor{color:var(--dsw-alias-state-business-primary,#679efe);animation:tbcc-pulse .7s infinite alternate;}",
    // 工具行：24px 高 + 三级色图标 + 二级色工具名（dsh .CY-8Ka_root 同款结构）
    ".tbcc-toolRow{display:flex;align-items:center;height:24px;min-width:0;}",
    ".tbcc-toolGlyph{display:inline-flex;width:16px;height:16px;margin-right:6px;color:var(--dsw-alias-label-tertiary);flex:none;justify-content:center;align-items:center;}",
    ".tbcc-toolTitle{color:var(--dsw-alias-label-secondary);font-size:14px;line-height:24px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
    // 工具行尾状态徽标（DSH-20）：运行 ⋯ / 完成 ✓ / 出错 ✕（错行整体转错误色）
    ".tbcc-toolMark{flex:none;margin-left:8px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:24px;}",
    ".tbcc-toolMark.err,.tbcc-toolRow.err .tbcc-toolTitle{color:var(--dsw-alias-state-error-primary);}",
    // 系统行 / 工作中状态（dsh「Deep diving…」同款业务蓝）
    ".tbcc-notice{color:var(--dsw-alias-label-caption);font-size:12px;line-height:18px;text-align:center;padding:2px 0;}",
    ".tbcc-working{color:var(--dsw-alias-state-business-primary,#679efe);font-size:13px;line-height:20px;padding:2px 0;}",
    ".tbcc-err{margin:0 16px 6px;padding:5px 10px;border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent);color:var(--dsw-alias-state-error-primary);font-size:12px;white-space:pre-wrap;}",
    // 空态 hero（dsh 空会话 hero 同款布局：标题 + 说明 + 建议）
    ".tbcc-hero{margin:auto 0;display:flex;flex-direction:column;gap:8px;padding:8px 4px;}",
    ".tbcc-heroTitle{font-size:16px;font-weight:600;color:var(--dsw-alias-label-primary);}",
    ".tbcc-heroSub{font-size:13px;line-height:20px;color:var(--dsw-alias-label-tertiary);}",
    ".tbcc-chips{display:flex;flex-direction:column;gap:2px;margin-top:6px;}",
    ".tbcc-chip{text-align:left;border:none;background:transparent;color:var(--dsw-alias-label-secondary);border-radius:8px;padding:7px 10px;font:inherit;font-size:13px;cursor:pointer;transition:background .12s;}",
    ".tbcc-chip:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}",
    // composer：22px 圆角卡片（dsh .uV2eYG_card 同款：input-major 底 + thin 边 + lv2 阴影）
    ".tbcc-composerWrap{padding:10px 14px 2px;}",
    ".tbcc-card{display:flex;flex-direction:column;padding-top:10px;background:var(--dsw-specific-input-major,var(--dsw-alias-bg-layer-2));border:1px solid var(--dsw-alias-border-l2-darkmode-thin,var(--dsw-alias-border-l1));border-radius:22px;box-shadow:var(--dsw-shadow-lv2,0 4px 12px #00000005);}",
    ".tbcc-input{resize:none;border:none;outline:none;background:transparent;color:var(--dsw-alias-label-primary);caret-color:var(--dsw-alias-state-business-primary,#679efe);font:inherit;font-size:15px;line-height:24px;padding:4px 16px 0;min-height:28px;max-height:120px;}",
    ".tbcc-input::placeholder{color:var(--dsw-alias-label-caption);}",
    ".tbcc-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:2px 8px 6px;}",
    ".tbcc-composeBtn{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border:none;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;font-weight:500;cursor:pointer;transition:background .12s;}",
    ".tbcc-composeBtn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}",
    ".tbcc-composeBtn:disabled{opacity:.4;cursor:default;}",
    ".tbcc-trailing{margin-left:auto;display:flex;flex:none;}",
    // 主键：34px 圆形（dsh .uV2eYG_primary 同款：info-fill 蓝、↑ 箭头 / 忙时白色方块）
    ".tbcc-primary{width:34px;height:34px;border:none;border-radius:999px;background:var(--dsw-alias-button-info-fill,#679efe);color:#fff;cursor:pointer;display:grid;place-items:center;transition:background-color .1s;}",
    ".tbcc-primary:hover:not(:disabled){background:var(--dsw-alias-button-info-hover,#4176e6);}",
    ".tbcc-primary:disabled{opacity:.4;cursor:default;}",
    // 统计行（dsh composer 下 stats 同款 caption）
    ".tbcc-stats{text-align:center;color:var(--dsw-alias-label-caption);font-size:11px;line-height:16px;padding:6px 0 4px;}"
  ].join(""));
}

// src/client/components/EntryBtn.tsx
var import_jsx_runtime = require("react/jsx-runtime");
function KanbanIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "tb-entry-ico", children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { width: 18, height: 18, viewBox: "0 0 18 18", fill: "none", "aria-hidden": "true", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: 2, y: 2, width: 4, height: 10, rx: 1.2, fill: "currentColor" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: 7.75, y: 2, width: 4, height: 14, rx: 1.2, fill: "currentColor" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: 13.5, y: 2, width: 4, height: 8, rx: 1.2, fill: "currentColor" })
  ] }) });
}
function EntryBtn() {
  const [isOpen] = useOpen();
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "button",
    {
      type: "button",
      className: "tb-entry-btn",
      "aria-label": APP_TITLE,
      title: APP_TITLE,
      onClick: () => setOpen(!isOpen),
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(KanbanIcon, {}),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "tb-entry-txt", children: APP_NAME })
      ]
    }
  );
}

// src/client/components/App.tsx
var import_react15 = require("react");

// src/client/rpc.ts
var RpcError = class extends Error {
  constructor(code, message) {
    super(message);
    __publicField(this, "code");
    this.code = code;
  }
};
async function call(method, args) {
  const body = JSON.stringify({ method, args: args === null || args === void 0 || typeof args !== "object" ? {} : args });
  const response = await fetch("/taskboard-rpc", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body
  });
  const envelope = await response.json();
  if (envelope !== null && typeof envelope === "object" && envelope.ok === false) {
    throw new RpcError(envelope.code ?? "TASKBOARD_ERROR", envelope.message ?? "err");
  }
  return envelope !== null && envelope.ok === true ? envelope.data : envelope;
}

// src/client/draft.ts
var ROOT_KEY = "dsh-taskboard-drafts-v1";
var TTL_MS = 14 * 24 * 60 * 60 * 1e3;
var MAX_ENTRIES = 100;
function storageAvailable() {
  try {
    return typeof localStorage !== "undefined" && localStorage !== null;
  } catch {
    return false;
  }
}
function readAll() {
  if (!storageAvailable()) return {};
  try {
    const raw = localStorage.getItem(ROOT_KEY);
    if (raw === null) return {};
    const parsed = JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object") return {};
    const map = {};
    const now = Date.now();
    for (const [key, entry] of Object.entries(parsed)) {
      if (key === "") continue;
      if (entry === null || typeof entry !== "object") continue;
      const record = entry;
      if (typeof record.text !== "string" || record.text === "") continue;
      if (typeof record.at !== "number" || !Number.isFinite(record.at)) continue;
      if (now - record.at > TTL_MS) continue;
      map[key] = { text: record.text, at: record.at };
    }
    return map;
  } catch {
    return {};
  }
}
function writeAll(map) {
  if (!storageAvailable()) return;
  const trimmed = {};
  const entries = Object.entries(map).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_ENTRIES);
  for (const [key, entry] of entries) trimmed[key] = entry;
  try {
    localStorage.setItem(ROOT_KEY, JSON.stringify(trimmed));
  } catch {
  }
}
function loadDraft(key) {
  if (key === "") return "";
  return readAll()[key]?.text ?? "";
}
function saveDraft(key, text) {
  if (key === "") return;
  const map = readAll();
  if (text === "") delete map[key];
  else map[key] = { text, at: Date.now() };
  writeAll(map);
}
function clearDraft(key) {
  if (key === "") return;
  const map = readAll();
  if (map[key] === void 0) return;
  delete map[key];
  writeAll(map);
}
function commentDraftKey(taskId) {
  return `cmt:${taskId}`;
}
function newTaskDraftPrefix(projectId, parentTaskId) {
  return parentTaskId ? `new:${projectId}|sub:${parentTaskId}/` : `new:${projectId}/`;
}

// src/client/util.ts
function formatDateTime(iso) {
  return iso.slice(0, 16).replace("T", " ");
}
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}
function truncate(text, max) {
  return text.length > max ? text.slice(0, max) + "\u2026" : text;
}
function descendantIdsOf(tasks, rootId) {
  const childrenOf = {};
  for (const t of tasks) {
    if (t.parentTaskId == null || t.id === t.parentTaskId) continue;
    const list = childrenOf[t.parentTaskId];
    if (list === void 0) childrenOf[t.parentTaskId] = [t.id];
    else list.push(t.id);
  }
  const out = /* @__PURE__ */ new Set([rootId]);
  const queue = [rootId];
  while (queue.length > 0) {
    const current = queue.pop();
    for (const childId of childrenOf[current] ?? []) {
      if (out.has(childId)) continue;
      out.add(childId);
      queue.push(childId);
    }
  }
  return out;
}
function acceptanceViewOf(task) {
  const effective = task.effectiveAcceptanceBy === "planner" ? "planner" : "human";
  const raw = task.inheritedFrom;
  let inheritedFrom = null;
  if (typeof raw === "string" && raw !== "") {
    inheritedFrom = { id: "", identifier: raw };
  } else if (raw !== null && typeof raw === "object" && typeof raw.identifier === "string" && raw.identifier !== "") {
    const shape = raw;
    inheritedFrom = { id: typeof shape.id === "string" ? shape.id : "", identifier: shape.identifier };
  }
  return { effective, inheritedFrom };
}
function acceptanceBadgeText(view) {
  if (view.effective !== "planner") return "\u9A8C\u6536\uFF1A\u4EBA\u7C7B";
  return view.inheritedFrom !== null ? `\u9A8C\u6536\uFF1A\u89C4\u5212\u52A9\u624B\uFF08\u7EE7\u627F\u81EA ${view.inheritedFrom.identifier}\uFF09` : "\u9A8C\u6536\uFF1A\u89C4\u5212\u52A9\u624B";
}

// src/types.ts
var MAX_AUTO_CONCURRENT = 8;

// src/client/components/Sel.tsx
var import_react2 = require("react");
var import_jsx_runtime2 = require("react/jsx-runtime");
function ArrowIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("svg", { className: "tb-dd-a", viewBox: "0 0 10 6", width: 10, height: 6, "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("path", { d: "M1 1l4 4 4-4", fill: "none", stroke: "currentColor", strokeWidth: "1.5", strokeLinecap: "round", strokeLinejoin: "round" }) });
}
function Sel(props) {
  const { value, options, onChange, disabled } = props;
  const [open2, setOpen2] = (0, import_react2.useState)(false);
  const current = options.find((option) => option.value === value);
  const trigger = /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
    "button",
    {
      type: "button",
      disabled: disabled === true,
      className: open2 ? "tb-dd-t tb-o" : "tb-dd-t",
      onClick: () => setOpen2(!open2),
      children: [
        current !== void 0 ? current.label : "\u2026",
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(ArrowIcon, {})
      ]
    }
  );
  if (!open2) return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "tb-dd", children: trigger });
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "tb-dd", children: [
    trigger,
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "tb-dd-bk", onMouseDown: () => setOpen2(false) }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "tb-dd-m", children: options.map((option) => {
      const selected = option.value === value;
      return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
        "div",
        {
          className: selected ? "tb-dd-o sel" : "tb-dd-o",
          onClick: (event) => {
            event.preventDefault();
            setOpen2(false);
            if (!selected) onChange(option.value);
          },
          children: option.label
        },
        option.value
      );
    }) })
  ] });
}

// src/client/components/TModal.tsx
var import_react6 = require("react");

// src/client/components/MdEditor.tsx
var import_react5 = require("react");

// src/client/components/MdView.tsx
var import_react4 = require("react");

// src/client/md.tsx
var import_react3 = require("react");
var import_jsx_runtime3 = require("react/jsx-runtime");
function keyed(nodes) {
  return nodes.map((node, index) => (0, import_react3.isValidElement)(node) ? (0, import_react3.cloneElement)(node, { key: `k${index}` }) : node);
}
function leadingSpaces(line) {
  let i = 0;
  while (i < line.length && (line[i] === " " || line[i] === "	")) {
    if (line[i] === "	") i++;
    i++;
  }
  return i;
}
function safeUrl(url) {
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed) || /^mailto:/i.test(trimmed)) return trimmed;
  if (!/^[a-zA-Z][a-zA-Z0-9+.\-]*:/.test(trimmed) && !trimmed.startsWith("//")) return trimmed;
  return null;
}
function trimAutoUrl(url) {
  let s = url;
  for (; ; ) {
    const last = s.charAt(s.length - 1);
    if (last === "") break;
    if (".,;:!?".includes(last)) {
      s = s.slice(0, -1);
      continue;
    }
    if (last === ")") {
      const opens = (s.match(/\(/g) ?? []).length;
      const closes = (s.match(/\)/g) ?? []).length;
      if (closes > opens) {
        s = s.slice(0, -1);
        continue;
      }
    }
    break;
  }
  return s;
}
function linkProps(href) {
  return { href, target: "_blank", rel: "noreferrer noopener" };
}
var INLINE_RULES = [
  // 行内代码（优先级最高，内部不再解析）
  {
    re: /(`+)([\s\S]*?)\1/y,
    make(m) {
      let code = m[2];
      if (code.length >= 2 && code[0] === " " && code[code.length - 1] === " " && code.trim() !== "") code = code.slice(1, -1);
      return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("code", { className: "tb-md-code", children: code });
    }
  },
  // 图片
  {
    re: /!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/y,
    make(m) {
      const href = safeUrl(m[2]);
      if (href === null) return m[0];
      return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("img", { src: href, alt: m[1], loading: "lazy" });
    }
  },
  // 链接
  {
    re: /\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/y,
    make(m) {
      const href = safeUrl(m[2]);
      if (href === null) return m[0];
      return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("a", { ...linkProps(href), children: keyed(inlineNodes(m[1])) });
    }
  },
  // 自动链接（尾部标点不吞进链接：make 可返回节点数组，末尾补回剩余文本）
  {
    re: /https?:\/\/[^\s<>()[\]]+/y,
    make(m) {
      const href = trimAutoUrl(m[0]);
      const tail = m[0].slice(href.length);
      const nodes = [/* @__PURE__ */ (0, import_jsx_runtime3.jsx)("a", { ...linkProps(href), children: href })];
      if (tail !== "") nodes.push(tail);
      return nodes;
    }
  },
  // 粗体
  { re: /\*\*(\S(?:[\s\S]*?\S)?)\*\*/y, make: (m) => /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("strong", { children: keyed(inlineNodes(m[1])) }) },
  { re: /__(\S(?:[\s\S]*?\S)?)__/y, make: (m) => /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("strong", { children: keyed(inlineNodes(m[1])) }) },
  // 删除线
  { re: /~~(\S(?:[\s\S]*?\S)?)~~/y, make: (m) => /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("del", { children: keyed(inlineNodes(m[1])) }) },
  // 斜体（单星号；首尾不能是空白，避免误伤 "a * b * c"）
  { re: /\*(\S(?:[^*\n]*?\S)?)\*/y, make: (m) => /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("em", { children: keyed(inlineNodes(m[1])) }) }
];
function inlineNodes(text) {
  const out = [];
  let buffer = "";
  let i = 0;
  const flush = () => {
    if (buffer !== "") {
      out.push(buffer);
      buffer = "";
    }
  };
  while (i < text.length) {
    let hit = null;
    let match = null;
    for (const rule of INLINE_RULES) {
      rule.re.lastIndex = i;
      const m = rule.re.exec(text);
      if (m !== null) {
        hit = rule;
        match = m;
        break;
      }
    }
    if (hit !== null && match !== null) {
      flush();
      const made = hit.make(match);
      for (const node of Array.isArray(made) ? made : [made]) out.push(node);
      i += match[0].length;
    } else {
      buffer += text[i];
      i++;
    }
  }
  flush();
  return out;
}
var HR_RE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
var FENCE_RE = /^ {0,3}(`{3,}|~{3,})[ \t]*([^`\s]*)[^`]*$/;
var MARKER_RE = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+)(.*)$/;
var HEADING_RE = /^(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$/;
var QUOTE_RE = /^ {0,3}>/;
function splitRow(line) {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  return s.split("|").map((cell) => cell.trim());
}
function isSepRow(line) {
  if (!line.includes("-")) return false;
  const cells = splitRow(line);
  return cells.length > 0 && cells.every((c) => /^:?-{1,}:?$/.test(c));
}
function markerKind(line) {
  const m = MARKER_RE.exec(line);
  if (m === null) return null;
  return /\d/.test(m[2]);
}
function cellAlign(sepCell) {
  const left = sepCell.startsWith(":");
  const right = sepCell.endsWith(":");
  return left && right ? "center" : right ? "right" : "left";
}
function headingTag(level) {
  return `h${level}`;
}
function blocksOf(lines) {
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === "") {
      i++;
      continue;
    }
    const fence = FENCE_RE.exec(line);
    if (fence) {
      const closeRe = new RegExp(`^ {0,3}${fence[1][0]}{${fence[1].length},}[ \\t]*$`);
      const body = [];
      i++;
      while (i < lines.length) {
        if (closeRe.test(lines[i])) {
          i++;
          break;
        }
        body.push(lines[i]);
        i++;
      }
      out.push(
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("pre", { children: /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("code", { className: fence[2] !== "" ? `language-${fence[2]}` : void 0, children: body.join("\n") }) }, `b${out.length}`)
      );
      continue;
    }
    const heading = HEADING_RE.exec(line);
    if (heading) {
      const Tag = headingTag(heading[1].length);
      out.push(/* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Tag, { children: keyed(inlineNodes(heading[2])) }, `b${out.length}`));
      i++;
      continue;
    }
    if (HR_RE.test(line)) {
      out.push(/* @__PURE__ */ (0, import_jsx_runtime3.jsx)("hr", {}, `b${out.length}`));
      i++;
      continue;
    }
    if (QUOTE_RE.test(line)) {
      const inner = [];
      while (i < lines.length && QUOTE_RE.test(lines[i])) {
        inner.push(lines[i].replace(/^ {0,3}> ?/, ""));
        i++;
      }
      out.push(/* @__PURE__ */ (0, import_jsx_runtime3.jsx)("blockquote", { children: blocksOf(inner) }, `b${out.length}`));
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && isSepRow(lines[i + 1])) {
      const aligns = splitRow(lines[i + 1]).map(cellAlign);
      const headCells = splitRow(line);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].trim() !== "" && lines[i].includes("|")) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      const headRow = headCells.map((cell, index) => /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("th", { style: { textAlign: aligns[index] ?? "left" }, children: keyed(inlineNodes(cell)) }));
      const bodyRows = rows.map((row, rowIndex) => /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("tr", { children: row.map((cell, index) => /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("td", { style: { textAlign: aligns[index] ?? "left" }, children: keyed(inlineNodes(cell)) })) }, rowIndex));
      out.push(
        /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("table", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("thead", { children: /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("tr", { children: keyed(headRow) }) }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("tbody", { children: keyed(bodyRows) })
        ] }, `b${out.length}`)
      );
      continue;
    }
    const marker = MARKER_RE.exec(line);
    if (marker) {
      out.push(parseList(lines, i, out.length, (next) => {
        i = next;
      }));
      continue;
    }
    const paragraphLines = [];
    while (i < lines.length) {
      const current = lines[i];
      if (current.trim() === "") break;
      const startsBlock = paragraphLines.length > 0 && (FENCE_RE.test(current) || HEADING_RE.test(current) || QUOTE_RE.test(current) || HR_RE.test(current) || MARKER_RE.test(current));
      if (startsBlock) break;
      paragraphLines.push(current);
      i++;
    }
    const kids = [];
    for (const [index, pline] of paragraphLines.entries()) {
      if (index > 0) kids.push(/* @__PURE__ */ (0, import_jsx_runtime3.jsx)("br", {}));
      kids.push(...inlineNodes(pline));
    }
    out.push(/* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { children: keyed(kids) }, `b${out.length}`));
  }
  return out;
}
function parseList(lines, startIndex, blockIndex, setIndex) {
  const first = MARKER_RE.exec(lines[startIndex]);
  const baseIndent = leadingSpaces(lines[startIndex]);
  const ordered = /\d/.test(first[2]);
  const startNumber = ordered ? parseInt(first[2], 10) : 1;
  const items = [];
  let current = null;
  let currentContentIndent = 0;
  let i = startIndex;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === "") {
      let next = i + 1;
      while (next < lines.length && lines[next].trim() === "") next++;
      if (next >= lines.length) break;
      const follower = lines[next];
      const followerKind = markerKind(follower);
      const followerIndent = leadingSpaces(follower);
      const belongs = followerKind !== null ? followerIndent >= currentContentIndent || followerIndent >= baseIndent && followerKind === ordered : followerIndent > baseIndent;
      if (!belongs) break;
      if (current !== null) for (let blank = i; blank < next; blank++) current.push("");
      i = next;
      continue;
    }
    const indent = leadingSpaces(line);
    const hasMarker = MARKER_RE.test(line);
    const continuesItem = current !== null && (!hasMarker || indent >= currentContentIndent) && (hasMarker || indent > baseIndent);
    if (continuesItem) {
      current.push(line);
      i++;
      continue;
    }
    const startsSibling = hasMarker && indent >= baseIndent && indent < (current !== null ? currentContentIndent : Infinity) && (current === null || markerKind(line) === ordered);
    if (startsSibling) {
      current = [line];
      items.push(current);
      const m = MARKER_RE.exec(line);
      currentContentIndent = m[1].length + m[2].length + m[3].length;
      i++;
      continue;
    }
    break;
  }
  setIndex(i);
  const itemNodes = items.map((raw) => {
    const m = MARKER_RE.exec(raw[0]);
    const contentIndent = m[1].length + m[2].length + m[3].length;
    const rest = raw.slice(1).map((line) => {
      if (line.trim() === "") return "";
      let cut = 0;
      while (cut < line.length && cut < contentIndent && line[cut] === " ") cut++;
      return line.slice(cut);
    });
    return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("li", { children: blocksOf([raw[0].slice(contentIndent), ...rest]) });
  });
  const listProps = { key: `b${blockIndex}` };
  if (ordered && startNumber !== 1) listProps.start = startNumber;
  const Tag = ordered ? "ol" : "ul";
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Tag, { ...listProps, children: keyed(itemNodes) });
}
function mdBlocks(src) {
  const lines = String(src ?? "").replace(/\r\n?/g, "\n").split("\n");
  return blocksOf(lines);
}

// src/client/components/Portal.tsx
var import_react_dom = require("react-dom");
function BodyPortal({ children }) {
  if (typeof document === "undefined" || document.body === null) return null;
  return (0, import_react_dom.createPortal)(children, document.body);
}

// src/client/components/MdView.tsx
var import_jsx_runtime4 = require("react/jsx-runtime");
function ExpandIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("svg", { width: 11, height: 11, viewBox: "0 0 12 12", fill: "none", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("path", { d: "M4.2 1H1v3.2M7.8 1H11v3.2M11 7.8V11H7.8M1 7.8V11h3.2", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", strokeLinejoin: "round" }) });
}
function MdViewer(props) {
  (0, import_react4.useEffect)(() => {
    function onKey(event) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      props.onClose();
    }
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);
  const title = props.title ?? "\u5168\u5C4F\u67E5\u770B";
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(BodyPortal, { children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
    "div",
    {
      className: "tb-mdfull",
      onMouseDown: (e) => {
        if (e.target === e.currentTarget) props.onClose();
      },
      children: /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "tb-mdfull-p", role: "dialog", "aria-modal": "true", "aria-label": title, children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "tb-mdfull-h", children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("strong", { children: title }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "tb-sub", children: "Esc \u5173\u95ED" }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "tb-mde-sp" }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("button", { type: "button", className: "tb-x", "aria-label": "\u5173\u95ED", onClick: props.onClose, children: "\u2715" })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "tb-mdfull-b tb-scroll", children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "tb-md", children: mdBlocks(props.text) }) })
      ] })
    }
  ) });
}
function MdView(props) {
  const [viewerOpen, setViewerOpen] = (0, import_react4.useState)(false);
  const text = typeof props.text === "string" ? props.text : "";
  const empty = text.trim() === "";
  const nodes = (0, import_react4.useMemo)(
    () => empty ? null : mdBlocks(text),
    [text, empty]
  );
  if (empty || !props.expandable) {
    return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: empty ? "tb-md tb-md-empty" : `tb-md${props.className !== void 0 ? ` ${props.className}` : ""}`, children: empty ? props.emptyText ?? "\uFF08\u65E0\u5185\u5BB9\uFF09" : nodes });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "tb-mdwrap", children: [
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: `tb-md${props.className !== void 0 ? ` ${props.className}` : ""}`, children: nodes }),
    /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("button", { type: "button", className: "tb-mdexp", title: "\u5168\u5C4F\u67E5\u770B", "aria-label": "\u5168\u5C4F\u67E5\u770B", onClick: () => setViewerOpen(true), children: [
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(ExpandIcon, {}),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { children: "\u5168\u5C4F" })
    ] }),
    viewerOpen && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(MdViewer, { title: props.title ?? "\u67E5\u770B", text, onClose: () => setViewerOpen(false) })
  ] });
}

// src/client/components/MdEditor.tsx
var import_jsx_runtime5 = require("react/jsx-runtime");
function ExpandIcon2() {
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("svg", { width: 11, height: 11, viewBox: "0 0 12 12", fill: "none", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("path", { d: "M4.2 1H1v3.2M7.8 1H11v3.2M11 7.8V11H7.8M1 7.8V11h3.2", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", strokeLinejoin: "round" }) });
}
function ShrinkIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("svg", { width: 11, height: 11, viewBox: "0 0 12 12", fill: "none", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("path", { d: "M1 4.2h3.2V1M11 4.2H7.8V1M7.8 11V7.8H11M4.2 11V7.8H1", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", strokeLinejoin: "round" }) });
}
function ClearIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("svg", { width: 11, height: 11, viewBox: "0 0 12 12", fill: "none", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("path", { d: "M2.5 2.5l7 7M9.5 2.5l-7 7", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round" }) });
}
function MdEditor(props) {
  const { value, onChange, onSubmit, rows = 4, maxLength, placeholder = "\u652F\u6301 Markdown", title, submitLabel, autoFocus = false, clearable = false } = props;
  const [full, setFull] = (0, import_react5.useState)(false);
  const [error, setError] = (0, import_react5.useState)("");
  const hasSubmit = typeof onSubmit === "function";
  const busyRef = (0, import_react5.useRef)(false);
  const fullRef = (0, import_react5.useRef)(full);
  fullRef.current = full;
  const closeFull = () => {
    setFull(false);
  };
  (0, import_react5.useEffect)(() => {
    function onEsc(event) {
      if (!fullRef.current || event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      closeFull();
    }
    document.addEventListener("keydown", onEsc, true);
    return () => document.removeEventListener("keydown", onEsc, true);
  }, []);
  function submit() {
    if (!hasSubmit || busyRef.current || onSubmit === void 0) return;
    busyRef.current = true;
    setError("");
    Promise.resolve().then(onSubmit).then(() => {
      busyRef.current = false;
      closeFull();
    }).catch((e) => {
      busyRef.current = false;
      setError(errorMessage(e));
    });
  }
  function textareaKeyDown(event) {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      if (hasSubmit) submit();
    }
  }
  function change(next) {
    if (error !== "") setError("");
    onChange(next);
  }
  function renderTextarea(autoFocusNow) {
    return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
      "textarea",
      {
        className: clearable ? "tb-mde-ta tb-mde-ta-clr" : "tb-mde-ta",
        value,
        placeholder,
        maxLength,
        rows,
        spellCheck: false,
        onChange: (e) => change(e.target.value),
        onKeyDown: textareaKeyDown,
        autoFocus: autoFocusNow
      }
    );
  }
  const inline = /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "tb-mde", children: [
    renderTextarea(autoFocus),
    clearable && value !== "" && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", className: "tb-mde-clr", title: "\u6E05\u7A7A\u5185\u5BB9", "aria-label": "\u6E05\u7A7A\u5185\u5BB9", onClick: () => onChange(""), children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(ClearIcon, {}) }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", className: "tb-mde-fs", title: "\u5168\u5C4F\u8F93\u5165", "aria-label": "\u5168\u5C4F\u8F93\u5165", onClick: () => setFull(true), children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(ExpandIcon2, {}) }),
    error !== "" && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "tb-mde-err", children: error })
  ] });
  const fullPanel = full ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(BodyPortal, { children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "tb-mde-full", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "tb-mde-full-p", role: "dialog", "aria-modal": "true", "aria-label": title ?? "\u5168\u5C4F\u8F93\u5165", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "tb-mde-full-h", children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("strong", { children: title ?? "\u5168\u5C4F\u8F93\u5165" }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("span", { className: "tb-mde-hint", children: [
        "Markdown \xB7 Ctrl/\u2318+Enter",
        submitLabel !== void 0 ? ` ${submitLabel}` : ""
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "tb-mde-sp" }),
      hasSubmit && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", className: "tb-mde-full-pri", onClick: submit, children: submitLabel ?? "\u5B8C\u6210" }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("button", { type: "button", className: "tb-btn", onClick: closeFull, children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(ShrinkIcon, {}),
        "\u6536\u8D77"
      ] })
    ] }),
    error !== "" && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "tb-mde-full-err", children: error }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "tb-mde-full-b", children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "tb-mde-full-pane", children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "tb-mde-full-lab", children: "\u7F16\u8F91" }),
        renderTextarea(true)
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "tb-mde-full-pane", children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "tb-mde-full-lab", children: "\u9884\u89C8" }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "tb-mde-pv tb-scroll", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(MdView, { text: value, emptyText: "\uFF08\u6682\u65E0\u5185\u5BB9\uFF0C\u5DE6\u4FA7\u5F00\u59CB\u8F93\u5165\uFF09" }) })
      ] })
    ] })
  ] }) }) }) : null;
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(import_jsx_runtime5.Fragment, { children: [
    inline,
    fullPanel
  ] });
}

// src/client/components/TModal.tsx
var import_jsx_runtime6 = require("react/jsx-runtime");
var NEW_CATEGORY = "__new";
function TModal(props) {
  const { categories, presets, tasks, fixedParent, followName, draftKey, prefill, onCancel, onCreate } = props;
  const [title, setTitle] = (0, import_react6.useState)(() => prefill?.title ?? loadDraft(`${draftKey}title`));
  const [desc, setDesc] = (0, import_react6.useState)(() => prefill?.desc ?? loadDraft(`${draftKey}desc`));
  const [pri, setPri] = (0, import_react6.useState)("medium");
  const [st, setSt] = (0, import_react6.useState)("backlog");
  const [catId, setCatId] = (0, import_react6.useState)("");
  const [catNew, setCatNew] = (0, import_react6.useState)("");
  const [preId, setPreId] = (0, import_react6.useState)("");
  const [parentId, setParentId] = (0, import_react6.useState)(fixedParent !== null ? fixedParent.id : "");
  const [busy, setBusy] = (0, import_react6.useState)(false);
  const [error, setError] = (0, import_react6.useState)("");
  const titleOk = title.trim() !== "";
  const catOk = catId !== NEW_CATEGORY || catNew.trim() !== "";
  const valid = titleOk && catOk;
  const hint = titleOk ? catOk ? "" : "\u8BF7\u5148\u8F93\u5165\u65B0\u5206\u7C7B\u540D\u79F0" : "\u8BF7\u5148\u8F93\u5165\u6807\u9898";
  const clearError = () => {
    if (error !== "") setError("");
  };
  function submit() {
    if (busy || !valid) return;
    setError("");
    setBusy(true);
    Promise.resolve().then(() => onCreate({
      title: title.trim(),
      desc: desc.trim(),
      pri,
      st,
      catId,
      catNew: catNew.trim(),
      preId,
      parentId: fixedParent !== null ? fixedParent.id : parentId
    })).then(() => {
      clearDraft(`${draftKey}title`);
      clearDraft(`${draftKey}desc`);
    }).catch((e) => {
      setBusy(false);
      setError(errorMessage(e));
    });
  }
  function cancel() {
    if (!busy) onCancel();
  }
  (0, import_react6.useEffect)(() => {
    function onKey(event) {
      if (event.key !== "Escape" || busy) return;
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [busy]);
  function keySubmit(event) {
    if (event.key !== "Enter") return;
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  }
  const priorityOptions = ["low", "medium", "high", "urgent"].map((p) => ({ value: p, label: PRIORITY_LABELS[p] }));
  const startStatusOptions = ["backlog", "todo"].map((s) => ({ value: s, label: STATUS_LABELS[s] }));
  const categoryOptions = [
    { value: "", label: "\u4E0D\u5206\u7C7B" },
    ...categories.map((c) => ({ value: c.id, label: c.name })),
    { value: NEW_CATEGORY, label: "\uFF0B \u65B0\u5EFA\u5206\u7C7B\u2026" }
  ];
  const modeOptions = [
    { value: "", label: followName !== "" ? `\u8DDF\u968F\u9879\u76EE\uFF08${followName}\uFF09` : "\u8DDF\u968F\u9879\u76EE" },
    ...presets.map((p) => ({ value: p.id, label: p.name }))
  ];
  const parentOptions = [
    { value: "", label: "\u65E0\u4E3B\u4EFB\u52A1\uFF08\u9876\u5C42\u4EFB\u52A1\uFF09" },
    ...tasks.map((t) => ({ value: t.id, label: `${t.identifier} ${t.title}` }))
  ];
  return /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
    "div",
    {
      className: "tb-modal",
      onMouseDown: (e) => {
        if (e.target === e.currentTarget) cancel();
      },
      children: /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "tb-form", role: "dialog", "aria-modal": "true", "aria-label": "\u65B0\u5EFA\u4EFB\u52A1", children: [
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("strong", { children: "\u65B0\u5EFA\u4EFB\u52A1" }),
        error !== "" && /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "tb-form-err", children: error }),
        /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("label", { children: [
          "\u6807\u9898",
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
            "input",
            {
              value: title,
              autoFocus: true,
              maxLength: 200,
              placeholder: "\u4EFB\u52A1\u6807\u9898\uFF08\u5FC5\u586B\uFF09",
              onChange: (e) => {
                clearError();
                setTitle(e.target.value);
                saveDraft(`${draftKey}title`, e.target.value);
              },
              onKeyDown: keySubmit
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "tb-field", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "tb-flabel", children: "\u63CF\u8FF0\uFF08\u81EA\u52A8\u6D3E\u5DE5 Worker \u4F1A\u7167\u6B64\u6267\u884C\uFF0C\u652F\u6301 Markdown\uFF09" }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
            MdEditor,
            {
              value: desc,
              onChange: (v) => {
                clearError();
                setDesc(v);
                saveDraft(`${draftKey}desc`, v);
              },
              clearable: true,
              rows: 5,
              maxLength: 2e4,
              placeholder: "\u76EE\u6807\u3001\u80CC\u666F\u3001\u9A8C\u6536\u6807\u51C6\u2026\uFF08\u53EF\u7559\u7A7A\uFF0C\u652F\u6301 Markdown\uFF09",
              title: "\u4EFB\u52A1\u63CF\u8FF0 \xB7 \u5168\u5C4F\u8F93\u5165",
              onSubmit: () => {
                if (busy) return Promise.reject(new Error("\u521B\u5EFA\u4E2D\uFF0C\u8BF7\u7A0D\u5019"));
                if (!valid) return Promise.reject(new Error(hint));
                submit();
                return Promise.resolve();
              },
              submitLabel: "\u521B\u5EFA"
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("label", { children: [
            "\u4F18\u5148\u7EA7",
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Sel, { value: pri, options: priorityOptions, onChange: setPri })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("label", { children: [
            "\u521D\u59CB\u72B6\u6001",
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Sel, { value: st, options: startStatusOptions, onChange: setSt })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("label", { children: [
            "\u5206\u7C7B\uFF08\u8FC7\u6EE4\u5668\uFF0C\u53EF\u65B0\u5EFA\uFF09",
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Sel, { value: catId, options: categoryOptions, onChange: (v) => {
              clearError();
              setCatId(v);
              if (v !== NEW_CATEGORY) setCatNew("");
            } }),
            catId === NEW_CATEGORY && /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
              "input",
              {
                value: catNew,
                placeholder: "\u8F93\u5165\u65B0\u5206\u7C7B\u540D\u79F0",
                autoFocus: true,
                onChange: (e) => {
                  clearError();
                  setCatNew(e.target.value);
                },
                onKeyDown: keySubmit
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("label", { children: [
            "\u6267\u884C\u6A21\u5F0F\uFF08\u81EA\u52A8\u6D3E\u5DE5 Worker \u7528\uFF09",
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Sel, { value: preId, options: modeOptions, onChange: setPreId })
          ] })
        ] }),
        fixedParent !== null ? /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "tb-field", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "tb-flabel", children: "\u4E3B\u4EFB\u52A1\uFF08\u65B0\u5EFA\u5B50\u4EFB\u52A1\uFF0C\u521B\u5EFA\u540E\u5F52\u5C5E\u5982\u4E0B\u4EFB\u52A1\uFF09" }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "tb-fixedparent", children: [
            "\u2197 ",
            fixedParent.identifier,
            " \xB7 ",
            fixedParent.title
          ] })
        ] }) : /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "tb-field", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "tb-flabel", children: "\u4E3B\u4EFB\u52A1\uFF08\u53EF\u9009\uFF0C\u5173\u8054\u540E\u4F5C\u4E3A\u5176\u5B50\u4EFB\u52A1\uFF09" }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Sel, { value: parentId, options: parentOptions, onChange: (v) => {
            clearError();
            setParentId(v);
          } })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "tb-act", children: [
          hint !== "" && /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "tb-form-hint", children: hint }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("button", { onClick: cancel, disabled: busy, children: "\u53D6\u6D88" }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("button", { className: "pri", disabled: busy || !valid, onClick: submit, children: busy ? "\u521B\u5EFA\u4E2D\u2026" : "\u521B\u5EFA" })
        ] })
      ] })
    }
  );
}

// src/client/components/EModal.tsx
var import_react7 = require("react");
var import_jsx_runtime7 = require("react/jsx-runtime");
function EModal(props) {
  const { task, categories, presets, tasks, followName, onCancel, onSave } = props;
  const [title, setTitle] = (0, import_react7.useState)(task.title);
  const [desc, setDesc] = (0, import_react7.useState)(task.description);
  const [pri, setPri] = (0, import_react7.useState)(task.priority);
  const [catId, setCatId] = (0, import_react7.useState)(task.categoryId ?? "");
  const [preId, setPreId] = (0, import_react7.useState)(task.presetId ?? "");
  const [parentId, setParentId] = (0, import_react7.useState)(task.parentTaskId ?? "");
  const [busy, setBusy] = (0, import_react7.useState)(false);
  const [error, setError] = (0, import_react7.useState)("");
  const clearError = () => {
    if (error !== "") setError("");
  };
  const priorityOptions = ["low", "medium", "high", "urgent"].map((p) => ({ value: p, label: PRIORITY_LABELS[p] }));
  const categoryOptions = [
    { value: "", label: "\u4E0D\u5206\u7C7B" },
    ...categories.map((c) => ({ value: c.id, label: c.name }))
  ];
  const modeOptions = [
    { value: "", label: followName !== "" ? `\u8DDF\u968F\u9879\u76EE\uFF08${followName}\uFF09` : "\u8DDF\u968F\u9879\u76EE" },
    ...presets.map((p) => ({ value: p.id, label: p.name }))
  ];
  const forbidden = descendantIdsOf(tasks, task.id);
  const parentOptions = [
    { value: "", label: "\u65E0\u4E3B\u4EFB\u52A1\uFF08\u9876\u5C42\u4EFB\u52A1\uFF09" },
    ...tasks.filter((t) => !forbidden.has(t.id)).map((t) => ({ value: t.id, label: `${t.identifier} ${t.title}` }))
  ];
  const busyRef = (0, import_react7.useRef)(busy);
  busyRef.current = busy;
  (0, import_react7.useEffect)(() => {
    function onKey(event) {
      if (event.key !== "Escape" || busyRef.current) return;
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);
  function save() {
    if (busy) return Promise.reject(new Error("\u4FDD\u5B58\u4E2D\uFF0C\u8BF7\u7A0D\u5019"));
    if (title.trim() === "") return Promise.reject(new Error("\u8BF7\u5148\u8F93\u5165\u6807\u9898"));
    setError("");
    setBusy(true);
    return Promise.resolve().then(() => onSave({ title: title.trim(), desc: desc.trim(), pri, catId, preId, parentId })).then(() => {
      setBusy(false);
    }).catch((e) => {
      setBusy(false);
      setError(errorMessage(e));
      throw e;
    });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
    "div",
    {
      className: "tb-modal",
      onMouseDown: (e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      },
      children: /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "tb-form", children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("strong", { children: [
          "\u7F16\u8F91\u4EFB\u52A1 ",
          task.identifier
        ] }),
        error !== "" && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "tb-form-err", children: error }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("label", { children: [
          "\u6807\u9898",
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("input", { value: title, maxLength: 200, onChange: (e) => {
            clearError();
            setTitle(e.target.value);
          } })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "tb-field", children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "tb-flabel", children: "\u63CF\u8FF0\uFF08\u81EA\u52A8\u6D3E\u5DE5 Worker \u4F1A\u7167\u6B64\u6267\u884C\uFF0C\u652F\u6301 Markdown\uFF09" }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
            MdEditor,
            {
              value: desc,
              onChange: (v) => {
                clearError();
                setDesc(v);
              },
              rows: 6,
              maxLength: 2e4,
              placeholder: "\u4EFB\u52A1\u63CF\u8FF0\u2026\uFF08\u652F\u6301 Markdown\uFF09",
              title: "\u4EFB\u52A1\u63CF\u8FF0 \xB7 \u5168\u5C4F\u8F93\u5165",
              onSubmit: save,
              submitLabel: "\u4FDD\u5B58"
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "row", children: /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("label", { children: [
          "\u4F18\u5148\u7EA7",
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Sel, { value: pri, options: priorityOptions, onChange: (v) => setPri(v) })
        ] }) }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("label", { children: [
            "\u5206\u7C7B",
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Sel, { value: catId, options: categoryOptions, onChange: setCatId })
          ] }),
          presets.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("label", { children: [
            "\u6267\u884C\u6A21\u5F0F",
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Sel, { value: preId, options: modeOptions, onChange: setPreId })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "tb-field", children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "tb-flabel", children: "\u4E3B\u4EFB\u52A1\uFF08\u53EF\u9009\uFF0C\u5173\u8054\u540E\u4F5C\u4E3A\u5176\u5B50\u4EFB\u52A1\uFF1B\u4E0D\u53EF\u9009\u81EA\u8EAB\u4E0E\u540E\u4EE3\uFF09" }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Sel, { value: parentOptions.some((o) => o.value === parentId) ? parentId : "", options: parentOptions, onChange: setParentId })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "tb-act", children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("button", { onClick: onCancel, disabled: busy, children: "\u53D6\u6D88" }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("button", { className: "pri", disabled: busy, onClick: () => {
            save().catch(() => {
            });
          }, children: busy ? "\u4FDD\u5B58\u4E2D\u2026" : "\u4FDD\u5B58" })
        ] })
      ] })
    }
  );
}

// src/client/components/SModal.tsx
var import_react8 = require("react");
var import_jsx_runtime8 = require("react/jsx-runtime");
var ROLE_LABELS = {
  user: "\u6307\u4EE4",
  assistant: "Worker",
  tool: "\u5DE5\u5177\u8C03\u7528",
  "tool-result": "\u5DE5\u5177\u7ED3\u679C"
};
function SModal(props) {
  const { sessionId, onClose } = props;
  const [data, setData] = (0, import_react8.useState)(null);
  const [error, setError] = (0, import_react8.useState)("");
  (0, import_react8.useEffect)(function() {
    let alive = true;
    call("taskboard.session.transcript", { sessionId }).then(function(d) {
      if (alive) setData(d);
    }).catch(function(e) {
      if (alive) setError(e instanceof Error ? e.message : String(e));
    });
    return function() {
      alive = false;
    };
  }, [sessionId]);
  (0, import_react8.useEffect)(function() {
    function onKey(event) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
    document.addEventListener("keydown", onKey, true);
    return function() {
      document.removeEventListener("keydown", onKey, true);
    };
  }, [onClose]);
  return /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "tb-modal", onMouseDown: (e) => {
    if (e.target === e.currentTarget) onClose();
  }, children: /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "tb-sv", role: "dialog", "aria-modal": "true", "aria-label": "\u4F1A\u8BDD\u56DE\u653E", children: [
    /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "tb-sv-h", children: [
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: "\u4F1A\u8BDD\u56DE\u653E" }),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
        "span",
        {
          className: "tb-sub",
          style: { fontFamily: "var(--dsh-font-mono,ui-monospace,monospace)" },
          children: [
            truncate(sessionId, 34),
            data?.running === true ? " \xB7 \u8FD0\u884C\u4E2D" : " \xB7 \u5DF2\u7ED3\u675F"
          ]
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "tb-spacer" }),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("button", { className: "tb-x", onClick: onClose, "aria-label": "\u5173\u95ED", children: "\u2715" })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "tb-sv-body tb-scroll", children: error !== "" ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "tb-sv-empty", children: [
      "\u4F1A\u8BDD\u4E0D\u5B58\u5728\u6216\u5DF2\u88AB\u5220\u9664\uFF08",
      error,
      "\uFF09"
    ] }) : data === null ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "tb-sv-empty", children: "\u52A0\u8F7D\u4E2D\u2026" }) : data.found !== true ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "tb-sv-empty", children: "\u4F1A\u8BDD\u4E0D\u5B58\u5728\u6216\u5DF2\u88AB\u5220\u9664" }) : data.entries.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "tb-sv-empty", children: "\uFF08\u65E0\u53EF\u5C55\u793A\u7684\u4F1A\u8BDD\u5185\u5BB9\uFF09" }) : data.entries.map((entry, index) => /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: `tb-sv-row tb-sv-${entry.k}`, children: [
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: `tb-sv-role tb-sv-r-${entry.k}`, children: ROLE_LABELS[entry.k] }),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "tb-sv-txt", children: entry.k === "tool" ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(import_jsx_runtime8.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("code", { children: entry.name }),
        entry.args !== void 0 && entry.args !== "" && /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "tb-sv-args", children: entry.args })
      ] }) : entry.text })
    ] }, index)) })
  ] }) });
}

// src/client/components/TaskCard.tsx
var import_jsx_runtime9 = require("react/jsx-runtime");
function TaskChips({ chips }) {
  return /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { style: { display: "flex", flexWrap: "wrap", gap: 4 }, children: chips.map((chip, index) => /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: `tb-cp${chip.className !== void 0 ? ` ${chip.className}` : ""}`, children: chip.text }, index)) });
}
function taskCardChips(task, categoryName, presetName, links) {
  const chips = [{ className: `p-${task.priority}`, text: PRIORITY_LABELS[task.priority] ?? task.priority }];
  if (categoryName !== void 0) chips.push({ className: "cat", text: `#${categoryName}` });
  if (presetName !== void 0) chips.push({ className: "cat", text: `\u26A1${presetName}` });
  if (links?.parentIdentifier !== void 0) chips.push({ className: "cat", text: `\u2197${links.parentIdentifier}` });
  const total = Math.max(task.subtaskTotal ?? 0, links?.subtaskCount ?? 0);
  const done = task.subtaskDone ?? 0;
  const open2 = task.subtaskOpen ?? 0;
  if (total > 0) chips.push({ className: "cat", text: `\u21B3 \u5B50\u4EFB\u52A1 ${done}/${total}` });
  if (open2 > 0) chips.push({ className: "bl", text: `\u26D4 \u4F9D\u8D56\u672A\u5B8C\u6210\xD7${open2}` });
  const depTotal = Array.isArray(task.dependsOn) ? task.dependsOn.length : 0;
  const depOpen = task.dependsOnOpen ?? 0;
  if (depTotal > 0) chips.push({ className: "cat", text: `\u21A4 \u524D\u7F6E ${Math.max(0, depTotal - depOpen)}/${depTotal}` });
  if (depOpen > 0) chips.push({ className: "bl", text: `\u26D4 \u524D\u7F6E\u672A\u5B8C\u6210\xD7${depOpen}` });
  if (task.claimedBy !== null) chips.push({ text: "\u5DF2\u8BA4\u9886" });
  const acceptance = acceptanceViewOf(task);
  if (acceptance.effective === "planner") chips.push({ className: "cat", text: "\u{1F91D} \u52A9\u624B\u9A8C\u6536" });
  if (task.status === "in_review") {
    chips.push({ className: "ir", text: acceptance.effective === "planner" ? "\u5F85\u89C4\u5212\u52A9\u624B\u9A8C\u6536" : "\u7B49\u5F85\u4EBA\u5DE5\u9A8C\u6536" });
  }
  return chips;
}
function TaskCard(props) {
  const { task, categoryName, presetName, parentIdentifier, subtaskCount, onOpen } = props;
  return /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "tb-card", onClick: () => onOpen(task.id), children: [
    /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "tb-key", children: [
      task.identifier,
      " \xB7 v",
      task.version
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "tb-t", children: task.title }),
    /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(TaskChips, { chips: taskCardChips(task, categoryName, presetName, { parentIdentifier, subtaskCount }) })
  ] });
}

// src/client/components/BoardColumn.tsx
var import_jsx_runtime10 = require("react/jsx-runtime");
function latestTaskOf(tasks) {
  let latest = null;
  for (const task of tasks) {
    if (latest === null || task.updatedAt > latest.updatedAt) latest = task;
  }
  return latest;
}
function BoardColumn(props) {
  const { status, tasks, folded, onToggleFold, onOpenTask, categoryNames, presetNames, parentRefs, subtaskCounts } = props;
  const foldable = FOLD_STATUSES.includes(status);
  const head = foldable ? /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)(
    "button",
    {
      type: "button",
      className: "tb-ch-tog",
      title: folded ? "\u5C55\u5F00\u6B64\u5217" : "\u6298\u53E0\u6B64\u5217",
      "aria-expanded": folded ? "false" : "true",
      onClick: () => onToggleFold(),
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { className: "tb-ch-ar", "aria-hidden": "true", children: folded ? "\u25B8" : "\u25BE" }),
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { children: STATUS_LABELS[status] })
      ]
    }
  ) : /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { children: STATUS_LABELS[status] });
  const latest = latestTaskOf(tasks);
  const body = folded ? /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "tb-fold", role: "button", title: "\u70B9\u51FB\u5C55\u5F00", onClick: onToggleFold, children: [
    /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("span", { children: [
      "\u5DF2\u6298\u53E0 ",
      tasks.length,
      " \u4E2A\u4EFB\u52A1"
    ] }),
    latest !== null && /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("span", { className: "tb-fold-sub", children: [
      "\u6700\u8FD1\uFF1A",
      latest.title
    ] })
  ] }) : tasks.map((task) => /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
    TaskCard,
    {
      task,
      categoryName: categoryNames[task.categoryId ?? ""],
      presetName: presetNames[task.presetId ?? ""],
      parentIdentifier: parentRefs[task.id],
      subtaskCount: subtaskCounts[task.id],
      onOpen: onOpenTask
    },
    task.id
  ));
  return /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "tb-col", children: [
    /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "tb-ch", children: [
      head,
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { children: String(tasks.length) })
    ] }),
    body
  ] });
}

// src/client/components/CategorySidebar.tsx
var import_react10 = require("react");

// src/client/components/CatInput.tsx
var import_react9 = require("react");
var import_jsx_runtime11 = require("react/jsx-runtime");
function CatInput(props) {
  const { initial = "", placeholder = "\u5206\u7C7B\u540D\u79F0", onOk, onCancel } = props;
  const [value, setValue] = (0, import_react9.useState)(initial);
  const inputRef = (0, import_react9.useRef)(null);
  (0, import_react9.useEffect)(() => {
    inputRef.current?.focus();
  }, []);
  function confirm() {
    const trimmed = value.trim();
    if (trimmed !== "") onOk(trimmed);
  }
  return /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "tb-newcat", children: [
    /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
      "input",
      {
        ref: inputRef,
        value,
        placeholder,
        onChange: (e) => setValue(e.target.value),
        onKeyDown: (e) => {
          if (e.key === "Enter") confirm();
          if (e.key === "Escape") {
            e.stopPropagation();
            onCancel();
          }
        }
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("button", { className: "tb-mini", title: "\u786E\u5B9A", onClick: confirm, children: "\u2713" }),
    /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("button", { className: "tb-mini", title: "\u53D6\u6D88", onClick: onCancel, children: "\u2715" })
  ] });
}

// src/client/components/CategorySidebar.tsx
var import_jsx_runtime12 = require("react/jsx-runtime");
function CategorySidebar(props) {
  const {
    totalCount,
    uncategorizedCount,
    categories,
    counts,
    selectedId,
    onSelect,
    onCreate,
    onRename,
    onDelete,
    onActionError
  } = props;
  const [adding, setAdding] = (0, import_react10.useState)(false);
  const [renamingId, setRenamingId] = (0, import_react10.useState)(null);
  const [confirmDeleteId, setConfirmDeleteId] = (0, import_react10.useState)(null);
  function selectAndClearConfirm(id) {
    onSelect(id);
    setConfirmDeleteId(null);
  }
  function createCategory(name2) {
    Promise.resolve().then(() => onCreate(name2)).then(() => setAdding(false)).catch((e) => onActionError(e));
  }
  function renameCategory(categoryId, name2) {
    Promise.resolve().then(() => onRename(categoryId, name2)).then(() => setRenamingId(null)).catch((e) => onActionError(e));
  }
  function deleteCategory(categoryId) {
    Promise.resolve().then(() => onDelete(categoryId)).then(() => setConfirmDeleteId(null)).catch((e) => onActionError(e));
  }
  function row(id, label, count) {
    const manageable = id !== "" && id !== "none";
    let trailing;
    if (manageable && renamingId !== id) {
      trailing = /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("span", { className: "ops", children: [
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
          "button",
          {
            className: "tb-mini",
            title: "\u91CD\u547D\u540D",
            onClick: (e) => {
              e.stopPropagation();
              setRenamingId(id);
              setConfirmDeleteId(null);
            },
            children: "\u270E"
          }
        ),
        confirmDeleteId === id ? /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
          "button",
          {
            className: "tb-mini dng",
            title: "\u518D\u6B21\u70B9\u51FB\u786E\u8BA4\u5220\u9664",
            onClick: (e) => {
              e.stopPropagation();
              deleteCategory(id);
            },
            children: "\u786E\u8BA4\u5220\u9664"
          }
        ) : /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
          "button",
          {
            className: "tb-mini dng",
            title: "\u5220\u9664\u5206\u7C7B\uFF08\u4EFB\u52A1\u53D8\u4E3A\u672A\u5206\u7C7B\uFF09",
            onClick: (e) => {
              e.stopPropagation();
              setConfirmDeleteId(id);
              setRenamingId(null);
            },
            children: "\u2715"
          }
        )
      ] });
    } else if (renamingId !== id) {
      trailing = /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "cnt", children: String(count) });
    }
    if (renamingId === id) {
      return /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)(
        "div",
        {
          className: selectedId === id ? "tb-cati sel" : "tb-cati",
          onClick: () => selectAndClearConfirm(id),
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "nm", children: label }),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
              CatInput,
              {
                initial: label,
                placeholder: "\u65B0\u540D\u79F0",
                onOk: (name2) => renameCategory(id, name2),
                onCancel: () => setRenamingId(null)
              }
            )
          ]
        },
        id
      );
    }
    return /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)(
      "div",
      {
        className: selectedId === id ? "tb-cati sel" : "tb-cati",
        onClick: () => selectAndClearConfirm(id),
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "nm", children: label }),
          trailing
        ]
      },
      id
    );
  }
  return /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "tb-side", children: [
    row("", "\u5168\u90E8", totalCount),
    row("none", "\u672A\u5206\u7C7B", uncategorizedCount),
    categories.map((c) => row(c.id, c.name, counts[c.id] ?? 0)),
    adding ? /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
      CatInput,
      {
        placeholder: "\u65B0\u5206\u7C7B\u540D\u79F0",
        onOk: createCategory,
        onCancel: () => setAdding(false)
      },
      "new"
    ) : /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "tb-cati add", onClick: () => setAdding(true), children: "\uFF0B \u65B0\u5EFA\u5206\u7C7B" })
  ] });
}

// src/client/components/ChatPanel.tsx
var import_react11 = require("react");
var import_jsx_runtime13 = require("react/jsx-runtime");
var QUICK_PROMPTS = [
  "\u6D4F\u89C8\u8FD9\u4E2A\u9879\u76EE\u7684\u76EE\u5F55\u7ED3\u6784\u4E0E README\uFF0C\u68B3\u7406\u73B0\u72B6",
  "\u57FA\u4E8E\u9879\u76EE\u73B0\u72B6\uFF0C\u7ED9\u6211\u4E09\u4E2A\u503C\u5F97\u505A\u7684\u4EFB\u52A1\u5EFA\u8BAE",
  "\u5E2E\u6211\u628A\u4E00\u4E2A\u60F3\u6CD5\u62C6\u6210\u53EF\u6D3E\u5DE5\u7684\u4EFB\u52A1\u6E05\u5355\uFF08\u542B\u4E3B/\u5B50\u4EFB\u52A1\uFF09"
];
function ArrowUpIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("svg", { width: 16, height: 16, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("path", { d: "M8 13V3.5M8 3.5L4.2 7.3M8 3.5l3.8 3.8", stroke: "currentColor", strokeWidth: "1.7", strokeLinecap: "round", strokeLinejoin: "round" }) });
}
function StopIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("svg", { width: 12, height: 12, viewBox: "0 0 12 12", fill: "none", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("rect", { x: 1.5, y: 1.5, width: 9, height: 9, rx: 2, fill: "currentColor" }) });
}
function ToolGlyph() {
  return /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("svg", { width: 13, height: 13, viewBox: "0 0 14 14", fill: "none", "aria-hidden": "true", children: [
    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("rect", { x: 2.2, y: 1.8, width: 9.6, height: 10.4, rx: 2, stroke: "currentColor", strokeWidth: "1.3" }),
    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("path", { d: "M4.8 5h4.4M4.8 7.2h4.4M4.8 9.4h2.6", stroke: "currentColor", strokeWidth: "1.3", strokeLinecap: "round" })
  ] });
}
function PlusGlyph() {
  return /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("svg", { width: 14, height: 14, viewBox: "0 0 14 14", fill: "none", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("path", { d: "M7 2.5v9M2.5 7h9", stroke: "currentColor", strokeWidth: "1.5", strokeLinecap: "round" }) });
}
function lastStreaming(lines) {
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (line.role === "assistant" && line.streaming === true) return line;
    if (line.role !== "tool") return void 0;
  }
  return void 0;
}
function modelKey(provider, model) {
  return JSON.stringify([provider, model]);
}
function parseModelKey(key) {
  try {
    const arr = JSON.parse(key);
    if (Array.isArray(arr) && arr.length === 2 && typeof arr[0] === "string" && typeof arr[1] === "string") {
      return [arr[0], arr[1]];
    }
  } catch {
  }
  return null;
}
function mergeItem(lines, item) {
  switch (item.kind) {
    case "user":
      lines.push({ role: "user", text: item.text });
      break;
    case "delta": {
      const target = lastStreaming(lines);
      if (target !== void 0) target.text += item.text;
      else lines.push({ role: "assistant", text: item.text, streaming: true });
      break;
    }
    case "assistant": {
      const target = lastStreaming(lines);
      if (target !== void 0) {
        target.text = item.text;
        target.streaming = false;
      } else if (item.text.trim() !== "") lines.push({ role: "assistant", text: item.text });
      break;
    }
    case "tool":
      lines.push({ role: "tool", text: item.title !== void 0 && item.title !== "" ? item.title : item.name, callId: item.callId, status: "run" });
      break;
    case "toolend": {
      if (item.callId === void 0 || item.callId === "") break;
      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i];
        if (line.role === "tool" && line.callId === item.callId && line.status === "run") {
          line.status = item.error === true ? "err" : "ok";
          break;
        }
      }
      break;
    }
    case "notice":
      lines.push({ role: "notice", text: item.text });
      break;
    case "turn":
      if (item.phase === "end") {
        const target = lastStreaming(lines);
        if (target !== void 0) target.streaming = false;
        for (const line of lines) {
          if (line.role === "tool" && line.status === "run") line.status = "ok";
        }
      }
      break;
  }
}
function ChatPanel(props) {
  const { ctx, projectId, projectName, onClose, onComposeTask } = props;
  const [lines, setLines] = (0, import_react11.useState)([]);
  const [busy, setBusy] = (0, import_react11.useState)(false);
  const [input, setInput] = (0, import_react11.useState)("");
  const [error, setError] = (0, import_react11.useState)("");
  const [sessions, setSessions] = (0, import_react11.useState)([]);
  const [sessId, setSessId] = (0, import_react11.useState)("");
  const [cat, setCat] = (0, import_react11.useState)(null);
  const sessIdRef = (0, import_react11.useRef)("");
  const sinceRef = (0, import_react11.useRef)(0);
  const listRef = (0, import_react11.useRef)(null);
  function refreshSessions() {
    call("chat.status", { projectId }).then(function(r) {
      const list = Array.isArray(r.sessions) ? r.sessions : [];
      setSessions(list);
      setSessId(function(prev) {
        const next = typeof r.sessionId === "string" && r.sessionId !== "" ? r.sessionId : list[0]?.id ?? "";
        if (prev !== "" && list.some((s) => s.id === prev)) return prev;
        if (next !== prev) {
          sessIdRef.current = next;
          sinceRef.current = 0;
          setLines([]);
        }
        return next;
      });
    }).catch(function() {
    });
  }
  (0, import_react11.useEffect)(function() {
    sinceRef.current = 0;
    sessIdRef.current = "";
    setLines([]);
    setBusy(false);
    setError("");
    setSessions([]);
    setSessId("");
    refreshSessions();
    let alive = true;
    let pending = false;
    async function poll() {
      if (pending) return;
      pending = true;
      try {
        const r = await call("chat.poll", { projectId, sessionId: sessIdRef.current || void 0, since: sinceRef.current });
        if (!alive) return;
        const items = Array.isArray(r.items) ? r.items : [];
        if (items.length > 0) {
          sinceRef.current = items[items.length - 1].seq;
          setLines(function(prev) {
            const next = [...prev];
            for (const item of items) mergeItem(next, item);
            return next;
          });
        }
        if (typeof r.busy === "boolean") setBusy(r.busy);
      } catch {
      }
      pending = false;
    }
    poll();
    const stop2 = ctx.interval(poll, 1200);
    return function() {
      alive = false;
      stop2();
    };
  }, [projectId, ctx]);
  (0, import_react11.useEffect)(function() {
    let alive = true;
    setCat(null);
    call("chat.models", { projectId }).then(function(r) {
      if (!alive || r === null || typeof r !== "object") return;
      setCat({
        groups: Array.isArray(r.groups) ? r.groups : [],
        failures: Array.isArray(r.failures) ? r.failures : [],
        effective: r.effective ?? null,
        custom: r.custom === true
      });
    }).catch(function() {
    });
    return function() {
      alive = false;
    };
  }, [projectId]);
  async function applyModel(key) {
    if (cat === null) return;
    try {
      if (key === "") {
        const r2 = await call("chat.setmodel", { projectId });
        setCat({ ...cat, effective: r2.effective ?? null, custom: false });
        return;
      }
      const pair = parseModelKey(key);
      if (pair === null) return;
      const entry = cat.groups.find((gp) => gp.id === pair[0])?.models.find((m) => m.id === pair[1]);
      const efforts = entry?.reasoning?.efforts;
      const args = {
        projectId,
        provider: pair[0],
        model: pair[1]
      };
      if (efforts !== void 0 && efforts.length > 0) {
        args.reasoningEffort = entry?.reasoning?.defaultEffort ?? efforts[0].id;
      }
      const r = await call("chat.setmodel", args);
      setCat({ ...cat, effective: r.effective ?? null, custom: true });
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  async function applyEffort(effortId) {
    if (cat === null || cat.effective === null || !cat.custom) return;
    try {
      const r = await call("chat.setmodel", {
        projectId,
        provider: cat.effective.provider,
        model: cat.effective.model,
        reasoningEffort: effortId
      });
      setCat({ ...cat, effective: r.effective ?? null, custom: true });
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  function switchSession(id) {
    if (id === sessIdRef.current) return;
    sessIdRef.current = id;
    setSessId(id);
    sinceRef.current = 0;
    setLines([]);
    setBusy(false);
    setError("");
  }
  async function newSession() {
    setError("");
    try {
      const r = await call("chat.new", { projectId });
      if (typeof r.sessionId === "string" && r.sessionId !== "") {
        sessIdRef.current = r.sessionId;
        setSessId(r.sessionId);
      }
      sinceRef.current = 0;
      setLines([]);
      setBusy(false);
      refreshSessions();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  (0, import_react11.useEffect)(function() {
    const el = listRef.current;
    if (el !== null) el.scrollTop = el.scrollHeight;
  }, [lines, busy]);
  async function send() {
    const text = input.trim();
    if (text === "" || busy) return;
    setInput("");
    setError("");
    try {
      const r = await call("chat.send", { projectId, sessionId: sessIdRef.current || void 0, text });
      if (typeof r.sessionId === "string" && r.sessionId !== "" && r.sessionId !== sessIdRef.current) {
        sessIdRef.current = r.sessionId;
        setSessId(r.sessionId);
      }
      refreshSessions();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  function onInputKey(event) {
    if (event.key !== "Enter" || event.shiftKey) return;
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    send();
  }
  function stop() {
    call("chat.cancel", { projectId }).catch(function() {
    });
  }
  function lastAssistant() {
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i];
      if (line.role === "assistant" && line.text.trim() !== "") return line.text;
    }
    return "";
  }
  function composeTask() {
    const text = lastAssistant();
    if (text === "") return;
    const firstLine = text.trim().split("\n").map((s) => s.trim().replace(/^#+\s*/, "")).find((s) => s !== "") ?? "";
    const title = firstLine !== "" ? firstLine.slice(0, 120) : "\u6765\u81EA\u89C4\u5212\u52A9\u624B\u7684\u4EFB\u52A1";
    onComposeTask(title, text);
  }
  const eff = cat !== null ? cat.effective : null;
  const custom = cat !== null && cat.custom;
  const groups = cat !== null ? cat.groups : [];
  const hasCatalog = groups.length > 0;
  const selGroup = custom && eff !== null ? groups.find((gp) => gp.id === eff.provider) : void 0;
  const selModel = selGroup !== void 0 && eff !== null ? selGroup.models.find((m) => m.id === eff.model) : void 0;
  const selEfforts = selModel?.reasoning?.efforts;
  const CUSTOM_KEY = "__custom__";
  const modelValue = !custom || eff === null ? "" : selModel !== void 0 ? modelKey(eff.provider, eff.model) : CUSTOM_KEY;
  const showEffortSel = custom && eff !== null && selEfforts !== void 0 && selEfforts.length > 0;
  const effortOptions = showEffortSel && selEfforts !== void 0 && eff !== null ? eff.reasoningEffort === void 0 || selEfforts.some((e2) => e2.id === eff.reasoningEffort) ? selEfforts : [...selEfforts, { id: eff.reasoningEffort, name: eff.reasoningEffort }] : [];
  const effortValue = showEffortSel && selEfforts !== void 0 && eff !== null ? eff.reasoningEffort ?? selModel?.reasoning?.defaultEffort ?? selEfforts[0].id : "";
  const roText = eff !== null ? `${eff.provider} / ${eff.model}${eff.reasoningEffort !== void 0 ? ` \xB7 ${eff.reasoningEffort}` : ""}` : "\u8DDF\u968F\u4E3B\u673A";
  const roTitle = cat !== null && cat.failures.length > 0 ? `\u6A21\u578B\u76EE\u5F55\u4E0D\u53EF\u7528\uFF1A${cat.failures.map((f) => `${f.name}: ${f.message}`).join("\uFF1B")}` : "\u6A21\u578B\u76EE\u5F55\u4E0D\u53EF\u7528\uFF08\u5F53\u524D\u8DDF\u968F Host \u6A21\u578B\u9009\u62E9\uFF09";
  const hasAssistant = lastAssistant() !== "";
  const empty = lines.length === 0;
  const rows = lines.map(function(line, i) {
    if (line.role === "user") {
      return /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "tbcc-userRow", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "tbcc-bubble", children: line.text }) }, i);
    }
    if (line.role === "assistant") {
      return /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "tbcc-assistant", children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(MdView, { text: line.text, emptyText: "" }),
        line.streaming === true && line.text.trim() === "" && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "tbcc-cursor", children: "\u258D" })
      ] }, i);
    }
    if (line.role === "tool") {
      const mark = line.status === "err" ? "\u2715" : line.status === "ok" ? "\u2713" : "\u22EF";
      return /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: line.status === "err" ? "tbcc-toolRow err" : "tbcc-toolRow", children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "tbcc-toolGlyph", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(ToolGlyph, {}) }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "tbcc-toolTitle", children: line.text }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: line.status === "err" ? "tbcc-toolMark err" : "tbcc-toolMark", children: mark })
      ] }, i);
    }
    return /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "tbcc-notice", children: line.text }, i);
  });
  return /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "tbcc", children: [
    /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "tbcc-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: busy ? "tbcc-dot busy" : "tbcc-dot", title: busy ? "\u56DE\u5408\u8FDB\u884C\u4E2D" : "\u7A7A\u95F2" }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("span", { className: "tbcc-title", title: `\u89C4\u5212\u52A9\u624B \xB7 ${projectName}`, children: [
        "\u89C4\u5212\u52A9\u624B \xB7 ",
        projectName
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "tbcc-spacer" }),
      hasCatalog ? /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(
        "select",
        {
          className: "tbcc-modelSel",
          value: modelValue,
          title: "\u89C4\u5212\u52A9\u624B\u6A21\u578B\uFF08\u9879\u76EE\u7EA7\uFF1B\u300C\u8DDF\u968F\u4E3B\u673A\u300D= \u7528 Host \u5F53\u524D\u9009\u62E9\uFF0C\u4E0E Worker \u6D3E\u5DE5\u6A21\u578B\u4E92\u4E0D\u5F71\u54CD\uFF09",
          onChange: (e) => applyModel(e.target.value),
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("option", { value: "", children: "\u8DDF\u968F\u4E3B\u673A\uFF08\u9ED8\u8BA4\uFF09" }),
            custom && eff !== null && selModel === void 0 && /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("option", { value: CUSTOM_KEY, children: [
              eff.provider,
              " / ",
              eff.model
            ] }),
            groups.map(function(gp) {
              return /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("optgroup", { label: gp.name, children: gp.models.map(function(m) {
                return /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("option", { value: modelKey(gp.id, m.id), children: m.name }, gp.id + "\0" + m.id);
              }) }, gp.id);
            })
          ]
        }
      ) : /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "tbcc-modelRo", title: roTitle, children: roText }),
      showEffortSel && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
        "select",
        {
          className: "tbcc-effortSel",
          value: effortValue,
          title: "\u63A8\u7406\u7B49\u7EA7\uFF08Max\uFF09",
          onChange: (e) => applyEffort(e.target.value),
          children: effortOptions.map(function(ef) {
            return /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("option", { value: ef.id, children: ef.name }, ef.id);
          })
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(
        "select",
        {
          className: "tbcc-sessSel",
          value: sessId,
          title: "\u5207\u6362/\u67E5\u770B\u5386\u53F2\u4F1A\u8BDD",
          onChange: (e) => switchSession(e.target.value),
          children: [
            sessId === "" && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("option", { value: "", children: "\u65B0\u5BF9\u8BDD" }),
            sessions.map(function(s) {
              return /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("option", { value: s.id, children: [
                s.title,
                s.live ? " \xB7 \u8FDB\u884C\u4E2D" : ""
              ] }, s.id);
            })
          ]
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("button", { type: "button", className: "tbcc-sessNew", title: "\u65B0\u5EFA AI \u52A9\u624B\u4F1A\u8BDD", onClick: newSession, children: "\uFF0B" }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("button", { type: "button", className: "tb-x", title: "\u5173\u95ED\u5BF9\u8BDD", "aria-label": "\u5173\u95ED\u5BF9\u8BDD", onClick: onClose, children: "\u2715" })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "tbcc-scroll", ref: listRef, children: [
      empty ? /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "tbcc-hero", children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "tbcc-heroTitle", children: [
          "\u548C\u89C4\u5212\u52A9\u624B\u4E00\u8D77\u68B3\u7406 ",
          projectName
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "tbcc-heroSub", children: "\u5B83\u53EA\u7814\u7A76\u548C\u89C4\u5212\uFF1A\u8BFB\u9879\u76EE\u6587\u4EF6\u3001\u67E5\u8D44\u6599\u3001\u628A\u60F3\u6CD5\u8D77\u8349\u6210\u770B\u677F\u4EFB\u52A1\u8349\u7A3F\uFF08backlog\uFF0C\u7531\u4F60\u5BA1\u6279\uFF09\u3002\u52A8\u624B\u6267\u884C\u7531\u6D3E\u5DE5 Worker \u5B8C\u6210\u3002" }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "tbcc-chips", children: QUICK_PROMPTS.map(function(prompt) {
          return /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("button", { type: "button", className: "tbcc-chip", onClick: () => setInput(prompt), children: prompt }, prompt);
        }) })
      ] }) : rows,
      busy && lastStreaming(lines) === void 0 && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "tbcc-working", children: "\u89C4\u5212\u52A9\u624B\u601D\u8003\u4E2D\u2026" })
    ] }),
    error !== "" && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "tbcc-err", children: error }),
    /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "tbcc-composerWrap", children: [
      /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "tbcc-card", children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
          "textarea",
          {
            className: "tbcc-input",
            value: input,
            placeholder: `\u548C\u89C4\u5212\u52A9\u624B\u8BA8\u8BBA\u2026\uFF08Enter \u53D1\u9001\uFF09`,
            onChange: (e) => setInput(e.target.value),
            onKeyDown: onInputKey
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "tbcc-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(
            "button",
            {
              type: "button",
              className: "tbcc-composeBtn",
              disabled: !hasAssistant,
              onClick: composeTask,
              title: "\u628A\u6700\u540E\u4E00\u6761\u52A9\u624B\u56DE\u590D\u9884\u586B\u8FDB\u65B0\u5EFA\u4EFB\u52A1\u5F39\u7A97",
              children: [
                /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(PlusGlyph, {}),
                /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { children: "\u53D8\u6210\u4EFB\u52A1" })
              ]
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "tbcc-trailing", children: busy ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("button", { type: "button", className: "tbcc-primary", title: "\u505C\u6B62\u5F53\u524D\u56DE\u5408", onClick: stop, children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(StopIcon, {}) }) : /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("button", { type: "button", className: "tbcc-primary", title: "\u53D1\u9001", disabled: input.trim() === "", onClick: send, children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(ArrowUpIcon, {}) }) })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "tbcc-stats", children: [
        lines.filter((l) => l.role === "user").length,
        " \u95EE \xB7 ",
        lines.filter((l) => l.role === "assistant").length,
        " \u7B54"
      ] })
    ] })
  ] });
}

// src/client/components/TaskDetail.tsx
var import_react13 = require("react");

// src/client/toast.ts
var host = null;
var REMOVE_MS = 2600;
var FADE_MS = 200;
function ensureHost() {
  if (typeof document === "undefined" || document.body === null) return null;
  if (host !== null && host.isConnected) return host;
  host = document.createElement("div");
  host.className = "tb-toast-host";
  host.setAttribute("role", "status");
  host.setAttribute("aria-live", "polite");
  document.body.appendChild(host);
  return host;
}
function showToast(message) {
  const hostEl = ensureHost();
  if (hostEl === null) return;
  const item = document.createElement("div");
  item.className = "tb-toast";
  item.textContent = message ?? "";
  hostEl.appendChild(item);
  window.setTimeout(() => {
    item.className = "tb-toast tb-toast-out";
    window.setTimeout(() => {
      item.remove();
      if (host !== null && host.isConnected && host.childElementCount === 0) {
        host.remove();
        host = null;
      }
    }, FADE_MS);
  }, REMOVE_MS);
}

// src/client/components/CmtBox.tsx
var import_react12 = require("react");
var import_jsx_runtime14 = require("react/jsx-runtime");
function CmtBox(props) {
  const { taskKey } = props;
  const [value, setValue] = (0, import_react12.useState)(() => loadDraft(commentDraftKey(taskKey)));
  (0, import_react12.useEffect)(function() {
    setValue(loadDraft(commentDraftKey(taskKey)));
  }, [taskKey]);
  function change(next) {
    setValue(next);
    saveDraft(commentDraftKey(taskKey), next);
  }
  function send() {
    const body = value.trim();
    if (body === "") return Promise.reject(new Error("\u8BC4\u8BBA\u5185\u5BB9\u4E3A\u7A7A"));
    return Promise.resolve(props.onSend(body)).then(function() {
      setValue("");
      clearDraft(commentDraftKey(taskKey));
    });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("div", { className: "tb-cmtwrap", children: /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
    MdEditor,
    {
      value,
      onChange: change,
      clearable: true,
      rows: 3,
      maxLength: 2e4,
      onSubmit: send,
      placeholder: "\u8FFD\u52A0\u8BC4\u8BBA\u2026\uFF08\u652F\u6301 Markdown\uFF0CCtrl/\u2318+Enter \u53D1\u9001\uFF09",
      title: "\u8BC4\u8BBA \xB7 \u5168\u5C4F\u8F93\u5165",
      submitLabel: "\u53D1\u9001"
    }
  ) });
}

// src/client/components/TaskDetail.tsx
var import_jsx_runtime15 = require("react/jsx-runtime");
function authorityActionsOf(status) {
  switch (status) {
    case "backlog":
      return [
        { action: "approve", label: "\u6279\u51C6 \u2192 \u5F85\u8BA4\u9886", primary: true },
        { action: "cancel", label: "\u53D6\u6D88\u4EFB\u52A1", danger: true }
      ];
    case "todo":
    case "in_progress":
      return [{ action: "cancel", label: "\u53D6\u6D88\u4EFB\u52A1", danger: true }];
    case "in_review":
      return [
        { action: "accept", label: "\u9A8C\u6536\u901A\u8FC7 \u2192 \u5DF2\u5B8C\u6210", primary: true },
        { action: "return_todo", label: "\u9000\u56DE \u2192 \u5F85\u8BA4\u9886" }
      ];
    case "blocked":
      return [{ action: "unblock", label: "\u89E3\u9664\u53D7\u963B \u2192 \u5F85\u8BA4\u9886", primary: true }];
    default:
      return [{ action: "reopen", label: "\u91CD\u65B0\u6253\u5F00 \u2192 \u5F85\u8BA4\u9886" }];
  }
}
var CASCADE_BATCH = {
  approve: { from: ["backlog"], batchLabel: "\u4E00\u952E\u6279\u51C6 \u2192 \u5F85\u8BA4\u9886", verb: "\u6279\u51C6", target: " \u2192 \u5F85\u8BA4\u9886", skipReason: "\u975E\u8349\u7A3F\u72B6\u6001" },
  cancel: { from: ["backlog", "todo", "in_progress", "in_review", "blocked"], batchLabel: "\u4E00\u952E\u53D6\u6D88", verb: "\u53D6\u6D88", target: "", skipReason: "\u72B6\u6001\u4E0D\u7B26" },
  reopen: { from: ["done", "canceled"], batchLabel: "\u4E00\u952E\u91CD\u5F00", verb: "\u91CD\u5F00", target: " \u2192 \u5F85\u8BA4\u9886", skipReason: "\u72B6\u6001\u4E0D\u7B26" },
  accept: { from: ["in_review"], batchLabel: "\u4E00\u952E\u9A8C\u6536", verb: "\u9A8C\u6536", target: " \u2192 \u5DF2\u5B8C\u6210", skipReason: "\u72B6\u6001\u4E0D\u7B26" }
};
function depsRank(sub) {
  return sub.status === "done" || sub.status === "canceled" ? 1 : 0;
}
function TaskDetail(props) {
  const { detail, categories, presets, tasks, defaultPresetName, sessions, automation, onClose, onChanged, onActionError, onEdit, onOpenTask, onAddSubtask, onReplay, onBoardClose } = props;
  const task = detail.task;
  const acceptance = acceptanceViewOf(task);
  const [confirmDelete, setConfirmDelete] = (0, import_react13.useState)(false);
  const descendantSet = descendantIdsOf(tasks, task.id);
  const cascadeCountOf = (action) => {
    const spec = CASCADE_BATCH[action];
    if (spec === void 0) return 0;
    return tasks.filter((t) => t.id !== task.id && descendantSet.has(t.id) && spec.from.includes(t.status)).length;
  };
  const backlogDescendantCount = cascadeCountOf("approve");
  function transition(action) {
    const cascading = cascadeCountOf(action) > 0;
    call("taskboard.task.transition", {
      taskId: task.id,
      version: task.version,
      action,
      ...cascading ? { cascade: true } : {}
    }).then((res) => {
      const moved = Array.isArray(res.cascade) ? res.cascade.length : 0;
      const skippedList = Array.isArray(res.skipped) ? res.skipped : [];
      const spec = CASCADE_BATCH[action];
      const verb = spec?.verb ?? "\u66F4\u65B0";
      const target = spec?.target ?? "";
      const skipReason = spec?.skipReason ?? "\u72B6\u6001\u4E0D\u7B26";
      const skippedNames = skippedList.map((s) => s.identifier).join("\u3001");
      let capacityHint = "";
      if (cascading && action === "approve" && automation != null) {
        const pendingCount = 1 + backlogDescendantCount;
        if (pendingCount > automation.maxConcurrent) {
          capacityHint = `\uFF1B\u5F53\u524D\u5E76\u53D1\u4E0A\u9650 ${automation.maxConcurrent}\uFF0C\u5E76\u884C\u4EFB\u52A1\u5C06\u9010\u4E2A\u6D3E\u53D1\uFF0C\u53EF\u5728\u770B\u677F\u5934\u90E8\u300C\u5E76\u884C ${automation.maxConcurrent}\u300D\u8C03\u9AD8`;
        }
      }
      if (moved > 0 && skippedList.length > 0) showToast(`\u5DF2${verb} ${moved + 1} \u4E2A\uFF0C\u8DF3\u8FC7 ${skippedList.length} \u4E2A\uFF08${skipReason}\uFF09\uFF1A${skippedNames}${capacityHint}`);
      else if (moved > 0) showToast(`\u5DF2\u4E00\u952E${verb} ${moved + 1} \u4E2A${target}${capacityHint}`);
      else if (skippedList.length > 0) showToast(`\u5DF2${verb}\uFF0C\u8DF3\u8FC7 ${skippedList.length} \u4E2A\uFF08${skipReason}\uFF09\uFF1A${skippedNames}${capacityHint}`);
      onChanged();
    }).catch(onActionError);
  }
  function deleteTask() {
    call("taskboard.task.delete", { taskId: task.id, version: task.version }).then(() => {
      onClose();
      onChanged();
    }).catch(onActionError);
  }
  function toggleAcceptance() {
    const toPlanner = acceptance.effective !== "planner";
    call("taskboard.task.acceptance", {
      taskId: task.id,
      acceptanceBy: toPlanner ? "planner" : "human",
      version: task.version
    }).then(() => {
      showToast(toPlanner ? "\u5DF2\u653E\u6743" : "\u5DF2\u6536\u56DE");
      onChanged();
    }).catch(onActionError);
  }
  function saveEdit(values) {
    return call("taskboard.task.update", {
      taskId: task.id,
      version: task.version,
      title: values.title,
      description: values.desc,
      priority: values.pri,
      categoryId: values.catId === "" ? null : values.catId,
      presetId: values.preId === "" ? null : values.preId
    }).then(onChanged);
  }
  function updateCategory(categoryId) {
    call("taskboard.task.update", { taskId: task.id, version: task.version, categoryId: categoryId === "" ? null : categoryId }).then(onChanged).catch(onActionError);
  }
  function updatePreset(presetId) {
    call("taskboard.task.update", { taskId: task.id, version: task.version, presetId: presetId === "" ? null : presetId }).then(onChanged).catch(onActionError);
  }
  function updateParent(parentId2) {
    call("taskboard.task.update", { taskId: task.id, version: task.version, parentTaskId: parentId2 === "" ? null : parentId2 }).then(onChanged).catch(onActionError);
  }
  function updateDependsOn(next) {
    call("taskboard.task.update", { taskId: task.id, version: task.version, dependsOn: next }).then(onChanged).catch(onActionError);
  }
  function addDependsOn(predecessorId) {
    if (predecessorId === "" || depIds.includes(predecessorId)) return;
    updateDependsOn([...depIds, predecessorId]);
  }
  function removeDependsOn(predecessorId) {
    updateDependsOn(depIds.filter((id) => id !== predecessorId));
  }
  function comment(body) {
    return call("taskboard.task.comment", { taskId: task.id, version: task.version, body }).then(onChanged);
  }
  function tryOpenSession(sessionId) {
    let ids = null;
    try {
      ids = sessions?.list.getSnapshot().ids ?? null;
    } catch {
      ids = null;
    }
    if (!(Array.isArray(ids) && ids.indexOf(sessionId) !== -1)) return false;
    try {
      sessions.open(sessionId);
    } catch {
      return false;
    }
    return true;
  }
  async function waitListedAndOpen(sessionId, tries) {
    for (let i = 0; i < tries; i++) {
      if (tryOpenSession(sessionId)) return true;
      await new Promise((resolve) => {
        setTimeout(resolve, 60);
      });
    }
    return tryOpenSession(sessionId);
  }
  function openTaskSession(sessionId) {
    if (sessionId === "") return;
    call("taskboard.session.view", { sessionId }).then((info) => {
      if (info.found !== true) {
        showToast("\u4F1A\u8BDD\u4E0D\u5B58\u5728\u6216\u5DF2\u88AB\u5220\u9664");
        return;
      }
      if (info.running !== true && info.openable !== true) {
        onReplay(sessionId);
        return;
      }
      const refreshed = sessions?.refresh !== void 0 ? Promise.resolve(sessions.refresh()).catch(() => {
      }) : Promise.resolve();
      refreshed.then(() => {
        waitListedAndOpen(sessionId, 10).then((opened) => {
          if (opened) onBoardClose();
          else onReplay(sessionId);
        });
      });
    }).catch(() => {
      if (tryOpenSession(sessionId)) onBoardClose();
      else showToast("\u4F1A\u8BDD\u4E0D\u5B58\u5728\u6216\u5DF2\u88AB\u5220\u9664");
    });
  }
  const categoryOptions = [
    { value: "", label: "\u4E0D\u5206\u7C7B" },
    ...categories.map((c) => ({ value: c.id, label: c.name }))
  ];
  const modeOptions = [
    { value: "", label: defaultPresetName !== "" ? `\u8DDF\u968F\u9879\u76EE\uFF08${defaultPresetName}\uFF09` : "\u8DDF\u968F\u9879\u76EE" },
    ...presets.map((p) => ({ value: p.id, label: p.name }))
  ];
  const forbidden = descendantSet;
  const parentId = task.parentTaskId ?? "";
  const parentOptions = [
    { value: "", label: "\u65E0\u4E3B\u4EFB\u52A1\uFF08\u9876\u5C42\u4EFB\u52A1\uFF09" },
    ...tasks.filter((t) => !forbidden.has(t.id)).map((t) => ({ value: t.id, label: `${t.identifier} ${t.title}` }))
  ];
  const parent = detail.parent ?? null;
  const subtaskList = Array.isArray(detail.subtasks) ? detail.subtasks : [];
  const subtaskTotal = task.subtaskTotal ?? subtaskList.length;
  const subtaskDone = task.subtaskDone ?? 0;
  const subtaskOpen = task.subtaskOpen ?? 0;
  const subtasksByDeps = subtaskList.slice().sort((a, b) => depsRank(a) - depsRank(b));
  const openIdentifiers = subtaskList.filter((s) => depsRank(s) === 0).map((s) => s.identifier).join("\u3001");
  const hasSession = task.sessionId !== null && task.sessionId !== "";
  const depList = (Array.isArray(detail.dependsOn) ? detail.dependsOn : []).slice().sort((a, b) => depsRank(a) - depsRank(b));
  const depIds = Array.isArray(task.dependsOn) ? task.dependsOn : [];
  const depOpenCount = task.dependsOnOpen ?? depList.filter((d) => depsRank(d) === 0).length;
  const depTotal = Math.max(depIds.length, depList.length);
  const depOpenIdentifiers = depList.filter((d) => depsRank(d) === 0).map((d) => d.identifier).join("\u3001");
  const dependsOptions = [
    { value: "", label: "\u9009\u62E9\u524D\u7F6E\u4EFB\u52A1\u2026" },
    ...tasks.filter((t) => t.id !== task.id && !depIds.includes(t.id)).map((t) => ({ value: t.id, label: `${t.identifier} ${t.title}` }))
  ];
  return /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-detail", children: [
    /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-dh", children: [
      /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-dtop", children: [
        /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-key", children: [
          task.identifier,
          " \xB7 \u7248\u672C v",
          task.version
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-ml", children: [
          "\u521B\u5EFA ",
          formatDateTime(task.createdAt),
          " \xB7 \u66F4\u65B0 ",
          formatDateTime(task.updatedAt)
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-tb", children: [
        /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("strong", { children: task.title }),
        /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("button", { className: "tb-x", onClick: onClose, "aria-label": "\u5173\u95ED", children: "\u2715" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(
        TaskChips,
        {
          chips: [
            { className: `tb-${task.status}`, text: STATUS_LABELS[task.status] ?? task.status },
            { className: `p-${task.priority}`, text: `\u4F18\u5148\u7EA7 ${PRIORITY_LABELS[task.priority] ?? task.priority}` },
            task.claimedBy !== null ? { text: `\u8BA4\u9886: ${task.claimedBy}` } : { text: "\u672A\u8BA4\u9886" },
            // DSH-50：验收人徽标——「验收：人类 / 规划助手 / 规划助手（继承自 DSH-XX）」
            // （文案收口在 acceptanceBadgeText；放权态加 ip 高亮，人类态中性灰不误导）
            { className: acceptance.effective === "planner" ? "ip" : "", text: acceptanceBadgeText(acceptance) }
          ]
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-drow", children: [
        /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-dcat", children: [
          /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("span", { children: "\u5206\u7C7B" }),
          /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(Sel, { value: categoryOptions.some((o) => o.value === task.categoryId) ? task.categoryId ?? "" : "", options: categoryOptions, onChange: updateCategory })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-dcat", children: [
          /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("span", { children: "\u4E3B\u4EFB\u52A1" }),
          /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(Sel, { value: parentOptions.some((o) => o.value === parentId) ? parentId : "", options: parentOptions, onChange: updateParent })
        ] })
      ] }),
      (presets.length > 0 || hasSession) && /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-drow", children: [
        presets.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-dcat", children: [
          /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("span", { children: "\u6A21\u5F0F" }),
          /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(Sel, { value: modeOptions.some((o) => o.value === task.presetId) ? task.presetId ?? "" : "", options: modeOptions, onChange: updatePreset })
        ] }),
        hasSession && /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-dcat tb-dsess", children: [
          /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("span", { children: "\u4F1A\u8BDD" }),
          /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(
            "button",
            {
              className: "tb-btn",
              title: detail.sessionRunning === true ? "\u6253\u5F00\u8BE5\u4EFB\u52A1\u7684\u6267\u884C\u4F1A\u8BDD\uFF08\u6B63\u5728\u8FD0\u884C\uFF09" : "\u67E5\u770B\u8BE5\u4EFB\u52A1\u7684\u6267\u884C\u4F1A\u8BDD\uFF08\u5DF2\u7ED3\u675F\u4E5F\u53EF\u56DE\u653E\uFF09",
              onClick: () => openTaskSession(task.sessionId),
              children: "\u67E5\u770B\u4F1A\u8BDD"
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("span", { className: `tb-cp${detail.sessionRunning === true ? " tb-in_progress" : ""}`, children: detail.sessionRunning === true ? "\u8FD0\u884C\u4E2D" : "\u5DF2\u7ED3\u675F" })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-dops", children: [
        /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-act", title: "\u4EBA\u5DE5\u6743\u5A01\u64CD\u4F5C\uFF08\u6A21\u578B\u65E0\u6743\u6267\u884C\uFF09", children: [
          authorityActionsOf(task.status).map((action) => {
            const batchCount = cascadeCountOf(action.action);
            const batchSpec = CASCADE_BATCH[action.action];
            const label = batchSpec !== void 0 && batchCount > 0 ? `${batchSpec.batchLabel}\uFF08\u542B ${batchCount} \u4E2A\u5B50\u4EFB\u52A1\uFF09` : action.label;
            return /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(
              "button",
              {
                className: action.primary === true ? "pri" : action.danger === true ? "dng" : "",
                onClick: () => transition(action.action),
                children: label
              },
              action.action
            );
          }),
          /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(
            "button",
            {
              title: acceptance.effective === "planner" ? "\u6536\u56DE\u540E\u6062\u590D\u4EBA\u7C7B\u4EB2\u81EA\u9A8C\u6536\uFF08\u4EBA\u5DE5\u6743\u5A01\u64CD\u4F5C\uFF0C\u6A21\u578B\u65E0\u6743\u6267\u884C\uFF09" : "\u653E\u6743\u540E\u7531\u89C4\u5212\u52A9\u624B\u6267\u884C\u9A8C\u6536\uFF0C\u53EF\u968F\u65F6\u6536\u56DE\uFF08\u4EBA\u5DE5\u6743\u5A01\u64CD\u4F5C\uFF0C\u6A21\u578B\u65E0\u6743\u6267\u884C\uFF09",
              onClick: toggleAcceptance,
              children: acceptance.effective === "planner" ? "\u6536\u56DE\u9A8C\u6536\u6743" : "\u653E\u6743\u7ED9\u89C4\u5212\u52A9\u624B\u9A8C\u6536"
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("span", { className: "tb-dops-sep", "aria-hidden": "true" }),
        /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-act", title: "\u4EFB\u52A1\u7BA1\u7406\uFF08\u7F16\u8F91 / \u5220\u9664\uFF0C\u6A21\u578B\u65E0\u6743\u6267\u884C\uFF09", children: [
          /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("button", { onClick: () => {
            onEdit();
            setConfirmDelete(false);
          }, children: "\u270E \u7F16\u8F91\u4FE1\u606F" }),
          confirmDelete ? /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("button", { className: "dng", onClick: deleteTask, children: "\u518D\u6B21\u70B9\u51FB\u786E\u8BA4\u5220\u9664" }) : /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("button", { className: "dng", onClick: () => setConfirmDelete(true), children: "\u5220\u9664\u4EFB\u52A1\uFF08\u8FDE\u540C\u8BC4\u8BBA\uFF09" })
        ] })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-db tb-scroll", children: [
      task.status === "in_review" && acceptance.effective === "planner" && /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("div", { className: "tb-acchint", role: "note", children: "\u5F85\u89C4\u5212\u52A9\u624B\u9A8C\u6536\uFF08\u4F60\u4ECD\u53EF\u4EB2\u81EA\u9A8C\u6536\uFF09" }),
      /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("div", { className: "tb-sec", children: "\u5173\u8054\u4EFB\u52A1\uFF08\u5B50\u4EFB\u52A1 \u2194 \u4E3B\u4EFB\u52A1\uFF09" }),
      /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-linkrow", children: [
        /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("span", { className: "tb-sub", children: "\u2197 \u4E3B\u4EFB\u52A1" }),
        parent !== null ? /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("button", { className: "tb-link", title: "\u6253\u5F00\u4E3B\u4EFB\u52A1", onClick: () => onOpenTask(parent.id), children: [
          parent.identifier,
          " \xB7 ",
          parent.title
        ] }) : /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("span", { className: "tb-sub", children: "\u65E0\uFF08\u9876\u5C42\u4EFB\u52A1\uFF09" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("div", { className: "tb-linkrow", children: /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("span", { className: "tb-sub", children: [
        "\u21A4 \u524D\u7F6E\u4F9D\u8D56\uFF08",
        depTotal > 0 ? `${depTotal - depOpenCount}/${depTotal}` : "0",
        "\uFF09"
      ] }) }),
      depOpenCount > 0 && /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-depwarn", role: "note", children: [
        "\u26D4 \u524D\u7F6E\u4F9D\u8D56\u662F\u4E32\u884C\u7EA6\u675F\uFF1A\u8FD8\u6709 ",
        depOpenCount,
        " \u4E2A\u672A\u5B8C\u6210\uFF08",
        depOpenIdentifiers,
        "\uFF09\u3002\u9700\u5148\u5B8C\u6210\u5168\u90E8\u524D\u7F6E\u4F9D\u8D56\uFF0C\u672C\u4EFB\u52A1\u624D\u80FD\u88AB\u8BA4\u9886 / \u63D0\u4EA4\u9A8C\u6536\u3002"
      ] }),
      depList.map((dep) => /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-linkrow sub", children: [
        /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("button", { className: "tb-link", title: "\u6253\u5F00\u524D\u7F6E\u4EFB\u52A1", onClick: () => onOpenTask(dep.id), children: [
          dep.identifier,
          " \xB7 ",
          dep.title
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("span", { className: `tb-cp tb-${dep.status}`, children: STATUS_LABELS[dep.status] ?? dep.status }),
        /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("button", { className: "tb-depdel", title: "\u79FB\u9664\u524D\u7F6E\u4F9D\u8D56", onClick: () => removeDependsOn(dep.id), children: "\u2715" })
      ] }, `dep-${dep.id}`)),
      /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-linkrow", children: [
        /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("span", { className: "tb-sub", children: "\uFF0B \u6DFB\u52A0\u524D\u7F6E" }),
        /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(Sel, { value: "", options: dependsOptions, onChange: addDependsOn })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("div", { className: "tb-linkrow", children: /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("span", { className: "tb-sub", children: [
        "\u21B3 \u5B50\u4EFB\u52A1\uFF08",
        subtaskTotal > 0 ? `${subtaskDone}/${subtaskTotal}` : "0",
        "\uFF09"
      ] }) }),
      subtaskOpen > 0 && /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-depwarn", role: "note", children: [
        "\u26D4 \u5B50\u4EFB\u52A1\u662F\u4F9D\u8D56\u9879\uFF1A\u8FD8\u6709 ",
        subtaskOpen,
        " \u4E2A\u672A\u5B8C\u6210\uFF08",
        openIdentifiers,
        "\uFF09\u3002\u9700\u5148\u5B8C\u6210\u5168\u90E8\u5B50\u4EFB\u52A1\uFF0C\u672C\u4EFB\u52A1\u624D\u80FD\u88AB\u8BA4\u9886 / \u63D0\u4EA4\u9A8C\u6536\u3002"
      ] }),
      subtasksByDeps.map((sub) => /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-linkrow sub", children: [
        /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("button", { className: "tb-link", title: "\u6253\u5F00\u5B50\u4EFB\u52A1", onClick: () => onOpenTask(sub.id), children: [
          sub.identifier,
          " \xB7 ",
          sub.title
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("span", { className: `tb-cp tb-${sub.status}`, children: STATUS_LABELS[sub.status] ?? sub.status })
      ] }, sub.id)),
      /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("div", { className: "tb-act", children: /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("button", { onClick: onAddSubtask, children: "\uFF0B \u65B0\u5EFA\u5B50\u4EFB\u52A1" }) }),
      task.status === "in_review" && task.reviewResult !== "" && /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)(import_jsx_runtime15.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("div", { className: "tb-sec", children: "\u9A8C\u6536\u6750\u6599\uFF08Agent \u63D0\u4EA4\uFF09" }),
        /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(MdView, { text: task.reviewResult, expandable: true, title: `${task.identifier} \xB7 \u9A8C\u6536\u6750\u6599`, className: "tb-desc" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("div", { className: "tb-sec", children: "\u63CF\u8FF0" }),
      /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(MdView, { text: task.description, expandable: true, title: `${task.identifier} \xB7 \u63CF\u8FF0`, emptyText: "\uFF08\u65E0\u63CF\u8FF0\uFF09", className: "tb-desc" }),
      /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-sec", children: [
        "\u8BC4\u8BBA (",
        detail.comments.length,
        ")"
      ] }),
      detail.comments.map((entry, index) => /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "tb-cm", children: [
        /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "mt", children: [
          entry.author,
          " \xB7 ",
          entry.at.slice(0, 19).replace("T", " ")
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("div", { className: "bd", children: /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(MdView, { text: entry.body, expandable: true, title: `\u8BC4\u8BBA \xB7 ${entry.author}`, emptyText: "\uFF08\u7A7A\u8BC4\u8BBA\uFF09" }) })
      ] }, index))
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(CmtBox, { taskKey: task.id, onSend: comment }, task.id)
  ] });
}

// src/client/components/Splitter.tsx
var import_react14 = require("react");
var import_jsx_runtime16 = require("react/jsx-runtime");
function Splitter(props) {
  const { onDragStart, onResize, onReset, title } = props;
  const [drag, setDrag] = (0, import_react14.useState)(false);
  const elRef = (0, import_react14.useRef)(null);
  const dragRef = (0, import_react14.useRef)(false);
  const downX = (0, import_react14.useRef)(0);
  const winHandlers = (0, import_react14.useRef)(null);
  function detachWindow() {
    document.body.style.userSelect = "";
    document.body.style.cursor = "";
    const handlers = winHandlers.current;
    if (handlers !== null) {
      window.removeEventListener("pointermove", handlers.move);
      window.removeEventListener("pointerup", handlers.up);
      window.removeEventListener("pointercancel", handlers.up);
      winHandlers.current = null;
    }
  }
  function endDrag() {
    if (!dragRef.current) return;
    dragRef.current = false;
    setDrag(false);
    detachWindow();
  }
  (0, import_react14.useEffect)(function() {
    return function() {
      dragRef.current = false;
      detachWindow();
    };
  }, []);
  function onPointerDown(ev) {
    if (ev.button !== 0) return;
    dragRef.current = true;
    downX.current = ev.clientX;
    setDrag(true);
    onDragStart();
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
    try {
      elRef.current?.setPointerCapture?.(ev.pointerId);
    } catch {
    }
    const move = function(nativeEv) {
      if (!dragRef.current) return;
      onResize(nativeEv.clientX - downX.current);
    };
    const up = function() {
      endDrag();
    };
    winHandlers.current = { move, up };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }
  return /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(
    "div",
    {
      ref: elRef,
      className: drag ? "tb-split on" : "tb-split",
      role: "separator",
      "aria-orientation": "vertical",
      title,
      onPointerDown,
      onDoubleClick: onReset
    }
  );
}

// src/client/components/App.tsx
var import_jsx_runtime17 = require("react/jsx-runtime");
var POLL_MS = 5e3;
var UNCATEGORIZED = "none";
var CONCURRENCY_OPTIONS = Array.from({ length: MAX_AUTO_CONCURRENT }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }));
function clampConcurrency(value) {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return 1;
  return Math.min(MAX_AUTO_CONCURRENT, Math.max(1, Math.round(n)));
}
function hasMaxConcurrent(value) {
  return Number.isFinite(typeof value === "number" ? value : Number(value));
}
var LEFT_WIDTH = { min: 320, max: 720, def: 460 };
var LEFT_WIDTH_KEY = "tb:width:left";
var RIGHT_WIDTH = { min: 320, max: 720, def: 460 };
var RIGHT_WIDTH_KEY = "tb:width:right";
var LEGACY_WIDTH_KEYS = ["tb:width:chat", "tb:width:detail", "tb:height:chat"];
function clampSize(size, spec) {
  return Math.min(spec.max, Math.max(spec.min, size));
}
function loadSize(key, spec) {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return spec.def;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? clampSize(parsed, spec) : spec.def;
  } catch {
    return spec.def;
  }
}
function saveSize(key, size) {
  try {
    localStorage.setItem(key, String(size));
  } catch {
  }
}
var PROJ_LAST_KEY = "tb:proj:last";
function loadProjLast() {
  try {
    const raw = localStorage.getItem(PROJ_LAST_KEY);
    return typeof raw === "string" ? raw : "";
  } catch {
    return "";
  }
}
function saveProjLast(id) {
  try {
    localStorage.setItem(PROJ_LAST_KEY, id);
  } catch {
  }
}
function FullscreenIcon({ active }) {
  return /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("svg", { width: 12, height: 12, viewBox: "0 0 12 12", fill: "none", "aria-hidden": "true", style: { marginRight: 4 }, children: active ? /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("path", { d: "M4.5 1v3.5H1M7.5 11V7.5H11M11 4.5H7.5V1M1 7.5h3.5V11", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", strokeLinejoin: "round" }) : /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("path", { d: "M4.2 1H1v3.2M7.8 1H11v3.2M11 7.8V11H7.8M1 7.8V11h3.2", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", strokeLinejoin: "round" }) });
}
function GearIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("svg", { width: 12, height: 12, viewBox: "0 0 12 12", fill: "none", "aria-hidden": "true", children: [
    /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("circle", { cx: "6", cy: "6", r: "1.8", stroke: "currentColor", strokeWidth: "1.2" }),
    /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
      "path",
      {
        d: "M6 1v1.6M6 9.4V11M1 6h1.6M9.4 6H11M2.5 2.5l1.1 1.1M8.4 8.4l1.1 1.1M9.5 2.5L8.4 3.6M3.6 8.4l-1.1 1.1",
        stroke: "currentColor",
        strokeWidth: "1.2",
        strokeLinecap: "round"
      }
    )
  ] });
}
function countByCategory(tasks, knownCategoryIds) {
  const counts = { none: 0 };
  for (const task of tasks) {
    const categoryId = task.categoryId;
    if (categoryId !== null && knownCategoryIds[categoryId] !== void 0) {
      counts[categoryId] = (counts[categoryId] ?? 0) + 1;
    } else {
      counts.none++;
    }
  }
  return counts;
}
function buildTaskLinks(tasks) {
  const taskById = {};
  for (const t of tasks) taskById[t.id] = t;
  const subtaskCounts = {};
  const parentRefs = {};
  for (const t of tasks) {
    const parentId = t.parentTaskId ?? null;
    if (parentId === null) continue;
    subtaskCounts[parentId] = (subtaskCounts[parentId] ?? 0) + 1;
    const parent = taskById[parentId];
    if (parent !== void 0) parentRefs[t.id] = parent.identifier;
  }
  return { taskById, subtaskCounts, parentRefs };
}
function normalizeDetail(detail) {
  return {
    ...detail,
    task: normalizeTask(detail.task),
    parent: detail.parent ?? null,
    subtasks: Array.isArray(detail.subtasks) ? detail.subtasks : [],
    // DSH-29：前置依赖清单缺省空数组（旧 host 响应兼容，绝不解引用 undefined）
    dependsOn: Array.isArray(detail.dependsOn) ? detail.dependsOn : [],
    comments: Array.isArray(detail.comments) ? detail.comments : []
  };
}
function normalizeTask(t) {
  return {
    ...t,
    parentTaskId: t.parentTaskId ?? null,
    dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn : [],
    dependsOnOpen: t.dependsOnOpen ?? 0,
    subtaskTotal: t.subtaskTotal ?? 0,
    subtaskDone: t.subtaskDone ?? 0,
    subtaskOpen: t.subtaskOpen ?? 0
  };
}
function App({ ctx }) {
  const [isOpen] = useOpen();
  const [snap, setSnap] = (0, import_react15.useState)(null);
  const [projId, setProjId] = (0, import_react15.useState)(() => loadProjLast());
  const [catSel, setCatSel] = (0, import_react15.useState)("");
  const [error, setError] = (0, import_react15.useState)("");
  const [modal, setModal] = (0, import_react15.useState)("");
  const [chatOpen, setChatOpen] = (0, import_react15.useState)(false);
  const [modalNonce, setModalNonce] = (0, import_react15.useState)(0);
  const [newParent, setNewParent] = (0, import_react15.useState)(null);
  const [auto, setAuto] = (0, import_react15.useState)({ en: false, ac: 0, mc: 1, ok: false });
  const [detId, setDetId] = (0, import_react15.useState)(null);
  const [detD, setDetD] = (0, import_react15.useState)(null);
  const [tk, setTk] = (0, import_react15.useState)(0);
  const [editOpen, setEditOpen] = (0, import_react15.useState)(false);
  const [sessId, setSessId] = (0, import_react15.useState)(null);
  const [fs, setFs] = (0, import_react15.useState)(false);
  const [presets, setPresets] = (0, import_react15.useState)([]);
  const [presetDef, setPresetDef] = (0, import_react15.useState)("standard");
  const [folds, setFolds] = (0, import_react15.useState)({});
  const endedSeen = (0, import_react15.useRef)(/* @__PURE__ */ new Set());
  const [chatPrefill, setChatPrefill] = (0, import_react15.useState)(null);
  const [settingsOpen, setSettingsOpen] = (0, import_react15.useState)(false);
  const [leftW, setLeftW] = (0, import_react15.useState)(() => loadSize(LEFT_WIDTH_KEY, LEFT_WIDTH));
  const [stackW, setStackW] = (0, import_react15.useState)(() => loadSize(RIGHT_WIDTH_KEY, RIGHT_WIDTH));
  const leftWRef = (0, import_react15.useRef)(leftW);
  const stackWRef = (0, import_react15.useRef)(stackW);
  const leftDragBase = (0, import_react15.useRef)(0);
  const stackDragBase = (0, import_react15.useRef)(0);
  (0, import_react15.useEffect)(function() {
    for (const key of LEGACY_WIDTH_KEYS) {
      try {
        localStorage.removeItem(key);
      } catch {
      }
    }
  }, []);
  function openCreate(parent = null) {
    setNewParent(parent);
    setChatPrefill(null);
    setModal("task");
  }
  function composeTaskFromChat(title, desc) {
    setChatPrefill({ title, desc });
    setNewParent(null);
    setModalNonce((n) => n + 1);
    setModal("task");
  }
  function applyLeftWidth(width) {
    const next = clampSize(width, LEFT_WIDTH);
    leftWRef.current = next;
    setLeftW(next);
    saveSize(LEFT_WIDTH_KEY, next);
  }
  function applyStackWidth(width) {
    const next = clampSize(width, RIGHT_WIDTH);
    stackWRef.current = next;
    setStackW(next);
    saveSize(RIGHT_WIDTH_KEY, next);
  }
  function selectProj(id) {
    setProjId(id);
    saveProjLast(id);
  }
  function refresh() {
    call("taskboard.snapshot").then((s) => setSnap({ ...s, tasks: Array.isArray(s.tasks) ? s.tasks.map(normalizeTask) : [] })).catch(() => {
    });
  }
  function bump() {
    setTk((t) => t + 1);
    refresh();
  }
  function reportError(e) {
    setError(errorMessage(e));
    bump();
  }
  (0, import_react15.useEffect)(function() {
    if (!isOpen) return;
    refresh();
    call("taskboard.presets").then(function(r) {
      setPresets(Array.isArray(r.presets) ? r.presets : []);
      if (typeof r.defaultId === "string" && r.defaultId !== "") setPresetDef(r.defaultId);
    }).catch(() => {
    });
    return ctx.interval(refresh, POLL_MS);
  }, [isOpen]);
  (0, import_react15.useEffect)(function() {
    if (snap === null || snap.projects.length === 0) return;
    const found = snap.projects.some((p) => p.id === projId);
    if (!found) selectProj(snap.projects[0].id);
  }, [snap]);
  (0, import_react15.useEffect)(function() {
    setCatSel("");
  }, [projId]);
  function noteEndedSessions(ids) {
    if (!Array.isArray(ids)) return;
    const fresh = [];
    for (const id of ids) {
      if (typeof id !== "string" || id === "" || endedSeen.current.has(id)) continue;
      endedSeen.current.add(id);
      fresh.push(id);
    }
    if (fresh.length === 0) return;
    try {
      ctx.sessions?.refresh?.();
    } catch {
    }
  }
  (0, import_react15.useEffect)(function() {
    if (projId === "") return;
    call("taskboard.automation", { projectId: projId }).then((r) => {
      setAuto({ en: r.enabled === true, ac: r.active || 0, mc: clampConcurrency(r.maxConcurrent), ok: hasMaxConcurrent(r.maxConcurrent) });
      noteEndedSessions(r.ended);
    }).catch(() => {
    });
  }, [projId, tk]);
  (0, import_react15.useEffect)(function() {
    if (detId === null) {
      setDetD(null);
      return;
    }
    let alive = true;
    call("taskboard.task", { taskId: detId }).then((r) => {
      if (alive) setDetD(normalizeDetail(r));
    }).catch(() => {
      if (alive) setDetD(null);
    });
    return function() {
      alive = false;
    };
  }, [detId, tk]);
  (0, import_react15.useEffect)(function() {
    setEditOpen(false);
  }, [detId]);
  (0, import_react15.useEffect)(function() {
    setSessId(null);
  }, [detId]);
  (0, import_react15.useEffect)(function() {
    if (!isOpen) return;
    function onKey(ev) {
      if (ev.key !== "Escape") return;
      if (ev.isComposing || ev.keyCode === 229) return;
      if (settingsOpen) {
        setSettingsOpen(false);
        return;
      }
      if (fs) {
        setFs(false);
        return;
      }
      if (detId !== null) {
        setDetId(null);
        return;
      }
      setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return function() {
      document.removeEventListener("keydown", onKey);
    };
  }, [isOpen, fs, detId, settingsOpen]);
  const projects = snap?.projects ?? [];
  const project = projects.find((p) => p.id === projId) ?? null;
  const categories = project !== null && Array.isArray(project.categories) ? project.categories : [];
  const categoryNames = {};
  for (const c of categories) categoryNames[c.id] = c.name;
  const presetNames = {};
  for (const p of presets) presetNames[p.id] = p.name;
  const projTasks = (snap?.tasks ?? []).filter((t) => t.projectId === projId);
  const counts = countByCategory(projTasks, categoryNames);
  const { subtaskCounts, parentRefs } = buildTaskLinks(projTasks);
  const effCat = catSel !== "" && catSel !== UNCATEGORIZED && categoryNames[catSel] === void 0 ? "" : catSel;
  const tasks = projTasks.filter((t) => {
    if (effCat === "") return true;
    if (effCat === UNCATEGORIZED) return t.categoryId === null || categoryNames[t.categoryId] === void 0;
    return t.categoryId === effCat;
  });
  const defaultPresetName = presetNames[presetDef] ?? presetDef;
  const chatVisible = chatOpen && project !== null;
  function isFolded(status, count) {
    if (!FOLD_STATUSES.includes(status)) return false;
    if (folds[status] !== void 0) return folds[status];
    return count >= FOLD_THRESHOLD;
  }
  function toggleFold(status, count) {
    setFolds(function(f) {
      const next = { ...f };
      next[status] = !isFolded(status, count);
      return next;
    });
  }
  function createTask(values) {
    const payload = {
      projectId: projId,
      title: values.title,
      priority: values.pri,
      startStatus: values.st
    };
    if (values.desc !== "") payload.description = values.desc;
    if (values.catNew !== "") payload.newCategory = values.catNew;
    else if (values.catId !== "") payload.categoryId = values.catId;
    if (values.preId !== "") payload.presetId = values.preId;
    if (values.parentId !== "") payload.parentTaskId = values.parentId;
    return call("taskboard.task.create", payload).then(function() {
      setModal("");
      setChatPrefill(null);
      bump();
    });
  }
  function saveEdit(values) {
    if (detD === null) return Promise.reject(new Error("\u4EFB\u52A1\u8BE6\u60C5\u5DF2\u5173\u95ED\uFF0C\u8BF7\u91CD\u65B0\u6253\u5F00\u540E\u518D\u7F16\u8F91"));
    return call("taskboard.task.update", {
      taskId: detD.task.id,
      version: detD.task.version,
      title: values.title,
      description: values.desc,
      priority: values.pri,
      categoryId: values.catId === "" ? null : values.catId,
      presetId: values.preId === "" ? null : values.preId,
      parentTaskId: values.parentId === "" ? null : values.parentId
    }).then(function() {
      setEditOpen(false);
      bump();
    });
  }
  function categoryCreate(name2) {
    return call("taskboard.category.create", { projectId: projId, name: name2 }).then(bump);
  }
  function categoryRename(categoryId, name2) {
    return call("taskboard.category.rename", { projectId: projId, categoryId, name: name2 }).then(bump);
  }
  function categoryDelete(categoryId) {
    return call("taskboard.category.delete", { projectId: projId, categoryId }).then(function() {
      if (catSel === categoryId) setCatSel("");
      bump();
    });
  }
  function toggleAutomation() {
    call("taskboard.automation.set", { projectId: projId, enabled: !auto.en }).then(function(r) {
      setAuto({ en: r.enabled === true, ac: r.active || 0, mc: clampConcurrency(r.maxConcurrent), ok: hasMaxConcurrent(r.maxConcurrent) });
      noteEndedSessions(r.ended);
      bump();
    }).catch(reportError);
  }
  function setConcurrency(maxConcurrent) {
    call("taskboard.automation.set", { projectId: projId, enabled: auto.en, maxConcurrent }).then(function(r) {
      setAuto({ en: r.enabled === true, ac: r.active || 0, mc: clampConcurrency(r.maxConcurrent), ok: hasMaxConcurrent(r.maxConcurrent) });
      noteEndedSessions(r.ended);
      bump();
    }).catch(reportError);
  }
  function setProjectPreset(presetId) {
    call("taskboard.project.preset", { projectId: projId, presetId }).then(bump).catch(reportError);
  }
  function openTask(taskId) {
    setDetId(taskId);
    setError("");
  }
  if (!isOpen) return null;
  const projectOptions = projects.length === 0 ? [{ value: "", label: "\u65E0\u5DE5\u4F5C\u533A" }] : projects.map((p) => ({ value: p.id, label: p.name }));
  const modeSelector = projects.length > 0 && presets.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("span", { style: { display: "inline-flex", alignItems: "center", gap: 2 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "tb-sub", children: "\u6A21\u5F0F" }),
    /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
      Sel,
      {
        value: project !== null && project.presetId !== void 0 && project.presetId !== "" ? project.presetId : presetDef,
        options: presets.map((p) => ({ value: p.id, label: p.name })),
        onChange: setProjectPreset
      }
    )
  ] }) : null;
  const automationButton = projects.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("button", { className: auto.en ? "tb-btn on" : "tb-btn", onClick: toggleAutomation, children: auto.en ? "\u25CF \u81EA\u52A8\u6D3E\u5DE5\uFF1A\u5F00" : "\u25CB \u81EA\u52A8\u6D3E\u5DE5\uFF1A\u5173" }) : null;
  const concurrencySelector = projects.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)(
    "span",
    {
      style: { display: "inline-flex", alignItems: "center", gap: 2 },
      title: "\u81EA\u52A8\u6D3E\u5DE5\u5E76\u53D1 Worker \u6570\uFF08\u9879\u76EE\u7EA7\uFF09\uFF1AN \u4E2A\u4EFB\u52A1\u540C\u4E00\u8F6E\u5E76\u884C\u6D3E\u5DE5",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "tb-sub", children: "\u5E76\u884C" }),
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          Sel,
          {
            value: String(auto.mc),
            options: CONCURRENCY_OPTIONS,
            onChange: (v) => setConcurrency(Number(v)),
            disabled: !auto.en
          }
        )
      ]
    }
  ) : null;
  const SETTING_ITEMS = [
    {
      key: "autoConcurrency",
      title: "\u81EA\u52A8\u6D3E\u5DE5\u5E76\u53D1",
      // 说明固定含「项目级，N 个任务同一轮并行派工」；关闭时追加先开启指引（与头部选择器同规则）
      desc: "\u9879\u76EE\u7EA7\uFF0CN \u4E2A\u4EFB\u52A1\u540C\u4E00\u8F6E\u5E76\u884C\u6D3E\u5DE5" + (auto.en ? "" : "\uFF1B\u81EA\u52A8\u6D3E\u5DE5\u5DF2\u5173\u95ED\uFF0C\u8BF7\u5148\u5728\u5934\u90E8\u5F00\u542F"),
      render: () => {
        if (!auto.ok) return /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "tb-sub", children: "\u2014" });
        return /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          Sel,
          {
            value: String(auto.mc),
            options: CONCURRENCY_OPTIONS,
            onChange: (v) => setConcurrency(Number(v)),
            disabled: !auto.en
          }
        );
      }
    }
  ];
  const board = projects.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("div", { className: "tb-empty", children: "\u5C1A\u672A\u53D1\u73B0 DSH \u5DE5\u4F5C\u533A\u3002" }) : /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("div", { className: "tb-board", children: STATUS_ORDER.map(function(status) {
    const columnTasks = tasks.filter((t) => t.status === status);
    return /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
      BoardColumn,
      {
        status,
        tasks: columnTasks,
        folded: isFolded(status, columnTasks.length),
        onToggleFold: () => toggleFold(status, columnTasks.length),
        onOpenTask: openTask,
        categoryNames,
        presetNames,
        parentRefs,
        subtaskCounts
      },
      status
    );
  }) });
  const sidebar = projects.length > 0 ? (
    // key=projId：切换项目时重置侧栏内部的新建/重命名/确认删除状态（原 App 行为）
    /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
      CategorySidebar,
      {
        totalCount: projTasks.length,
        uncategorizedCount: counts.none,
        categories,
        counts,
        selectedId: catSel,
        onSelect: setCatSel,
        onCreate: categoryCreate,
        onRename: categoryRename,
        onDelete: categoryDelete,
        onActionError: reportError
      },
      projId
    )
  ) : null;
  let modalEl = null;
  if (modal === "task") {
    const taskDraftKey = newTaskDraftPrefix(projId, newParent !== null ? newParent.id : null);
    modalEl = /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
      TModal,
      {
        draftKey: taskDraftKey,
        prefill: chatPrefill,
        categories,
        presets,
        tasks: projTasks,
        fixedParent: newParent,
        followName: defaultPresetName,
        onCancel: () => {
          setModal("");
          setChatPrefill(null);
        },
        onCreate: createTask
      },
      `${taskDraftKey}#${modalNonce}`
    );
  } else if (editOpen && detD !== null) {
    modalEl = /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
      EModal,
      {
        task: detD.task,
        categories,
        presets,
        tasks: projTasks,
        followName: defaultPresetName,
        onCancel: () => setEditOpen(false),
        onSave: saveEdit
      }
    );
  } else if (sessId !== null) {
    modalEl = /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(SModal, { sessionId: sessId, onClose: () => setSessId(null) });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(BodyPortal, { children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("div", { className: "tb-backdrop", children: /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: fs ? "tb-panel tb-full" : "tb-panel", children: [
    /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "tb-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("h2", { className: "tb-title", title: APP_TITLE, children: APP_NAME }),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "tb-sub", children: `${APP_SUB} \xB7 ${snap === null ? "\u2026" : `${project !== null ? `${project.name} \xB7 ` : ""}${tasks.length} \u4E2A\u4EFB\u52A1`}` }),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(Sel, { value: projId, options: projectOptions, onChange: selectProj }),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("button", { className: "tb-btn", onClick: () => openCreate(), children: "\uFF0B \u4EFB\u52A1" }),
      modeSelector,
      automationButton,
      concurrencySelector,
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "tb-spacer" }),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)(
        "button",
        {
          className: "tb-btn",
          title: fs ? "\u8FD8\u539F\u7A97\u53E3\u5927\u5C0F\uFF08Esc \u9000\u51FA\u5168\u5C4F\uFF09" : "\u5168\u5C4F\u663E\u793A\uFF08Esc \u9000\u51FA\u5168\u5C4F\uFF09",
          onClick: () => setFs(!fs),
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(FullscreenIcon, { active: fs }),
            fs ? "\u8FD8\u539F" : "\u5168\u5C4F"
          ]
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("button", { className: "tb-btn", onClick: () => setOpen(false), children: "\u5173\u95ED" })
    ] }),
    error !== "" && /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("div", { className: "tb-err", children: error }),
    /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "tb-layout", children: [
      projects.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "tb-left", style: { width: leftW }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "tb-left-tabs", children: [
          /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
            "button",
            {
              className: chatVisible ? "tb-left-tab" : "tb-left-tab on",
              onClick: () => setChatOpen(false),
              children: "\u5206\u7C7B"
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
            "button",
            {
              className: chatVisible ? "tb-left-tab on" : "tb-left-tab",
              title: "\u89C4\u5212\u52A9\u624B\uFF08\u7ED1\u5B9A\u5F53\u524D\u9879\u76EE\uFF1B\u53EA\u7814\u7A76\u89C4\u5212\uFF0C\u4E0D\u6267\u884C\u5DE5\u4F5C\uFF09",
              disabled: project === null,
              onClick: () => setChatOpen(true),
              children: "\u52A9\u624B"
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
            "button",
            {
              className: settingsOpen ? "tb-left-gear on" : "tb-left-gear",
              title: "\u9879\u76EE\u8BBE\u7F6E",
              "aria-label": "\u9879\u76EE\u8BBE\u7F6E",
              disabled: project === null,
              onClick: () => setSettingsOpen(!settingsOpen),
              children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(GearIcon, {})
            }
          ),
          settingsOpen && project !== null && /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "tb-setwrap", children: [
            /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("div", { className: "tb-set-bk", onMouseDown: () => setSettingsOpen(false) }),
            /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "tb-setpanel", children: [
              /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("strong", { className: "tb-set-h", children: "\u9879\u76EE\u8BBE\u7F6E" }),
              SETTING_ITEMS.map(function(item) {
                return /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "tb-set-item", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "tb-set-row", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "tb-set-t", children: item.title }),
                    item.render()
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("div", { className: "tb-set-d", children: item.desc })
                ] }, item.key);
              })
            ] })
          ] })
        ] }),
        chatVisible ? /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          ChatPanel,
          {
            ctx,
            projectId: projId,
            projectName: project.name,
            onClose: () => setChatOpen(false),
            onComposeTask: composeTaskFromChat
          }
        ) : sidebar,
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          Splitter,
          {
            title: "\u62D6\u62FD\u8C03\u5BBD\u5DE6\u680F\uFF08\u53CC\u51FB\u91CD\u7F6E\u9ED8\u8BA4\uFF09",
            onDragStart: () => {
              leftDragBase.current = leftWRef.current;
            },
            onResize: (totalDx) => applyLeftWidth(leftDragBase.current + totalDx),
            onReset: () => applyLeftWidth(LEFT_WIDTH.def)
          }
        )
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("div", { className: "tb-main tb-scroll", children: board }),
      detD !== null && /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)(import_jsx_runtime17.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          Splitter,
          {
            title: "\u62D6\u62FD\u8C03\u5BBD\u8BE6\u60C5\u5217\uFF08\u53CC\u51FB\u91CD\u7F6E\u9ED8\u8BA4\uFF09",
            onDragStart: () => {
              stackDragBase.current = stackWRef.current;
            },
            onResize: (totalDx) => applyStackWidth(stackDragBase.current - totalDx),
            onReset: () => applyStackWidth(RIGHT_WIDTH.def)
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("div", { className: "tb-right", style: { width: stackW }, children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          TaskDetail,
          {
            detail: detD,
            categories,
            presets,
            tasks: projTasks,
            defaultPresetName,
            sessions: ctx.sessions,
            automation: auto.ok ? { enabled: auto.en, maxConcurrent: auto.mc } : null,
            onClose: () => setDetId(null),
            onChanged: bump,
            onActionError: reportError,
            onEdit: () => setEditOpen(true),
            onOpenTask: openTask,
            onAddSubtask: () => openCreate({ id: detD.task.id, identifier: detD.task.identifier, title: detD.task.title, status: detD.task.status }),
            onReplay: (id) => setSessId(id),
            onBoardClose: () => setOpen(false)
          }
        ) })
      ] })
    ] }),
    modalEl
  ] }) }) });
}

// src/client/index.tsx
var import_jsx_runtime18 = require("react/jsx-runtime");
var name = "@vlln/dsh-plugin-taskboard";
var inject = ["timer", "slots", "sessions"];
function apply(ctx) {
  injectTaskboardStyles();
  ctx.inject(["slots"], (scope) => {
    const slots = scope.slots;
    slots.inject("sidebar.footer.action", function() {
      return slots.register(
        { name: "sidebar.footer.action", id: "tb-entry", order: 30, label: APP_NAME },
        function() {
          return /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(EntryBtn, {});
        }
      );
    });
    slots.inject("shell.overlay", function() {
      return slots.register(
        { name: "shell.overlay", id: "tb-board", order: 40, label: APP_NAME },
        function() {
          return /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(App, { ctx });
        }
      );
    });
  });
}
		return module.exports;
	}
});
