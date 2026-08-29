window.__ModuleLoader__.load({
	id: "@vlln/dsh-plugin-better-sidebar-services",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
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

// src/client/index.tsx
var index_exports = {};
__export(index_exports, {
  apply: () => apply,
  inject: () => inject,
  name: () => name
});
module.exports = __toCommonJS(index_exports);
var import_react = require("react");
var import_jsx_runtime = require("react/jsx-runtime");
var name = "@vlln/dsh-plugin-better-sidebar-services";
var inject = ["timer"];
var PLUGIN_ID = "@vlln/dsh-plugin-better-sidebar-services";
async function rpc(action, args) {
  const res = await fetch("/services/api/rpc", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, args: args || {} })
  });
  const r = await res.json();
  if (!r || !r.ok) throw new Error(r && r.error ? r.error : `RPC ${action} \u5931\u8D25`);
  return r.data;
}
function msgOf(e) {
  return e instanceof Error ? e.message : String(e);
}
function fmtTime(ts) {
  const d = new Date(ts);
  const p = (n) => (n < 10 ? "0" : "") + n;
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
function fmtUptime(snap) {
  if (!snap || snap.status !== "running" || !snap.startedAt) return "";
  const s = Math.floor((Date.now() - snap.startedAt) / 1e3);
  if (s < 5) return "\u521A\u521A";
  if (s < 3600) return `${Math.floor(s / 60)}m${s % 60}s`;
  return `${Math.floor(s / 3600)}h${Math.floor(s % 3600 / 60)}m`;
}
function shorten(p) {
  if (p.length <= 44) return p;
  return p.slice(0, 22) + "\u2026" + p.slice(-20);
}
var STATUS_TEXT = {
  starting: "\u542F\u52A8\u4E2D",
  running: "\u8FD0\u884C\u4E2D",
  stopped: "\u5DF2\u505C\u6B62",
  exited: "\u5DF2\u9000\u51FA"
};
var styleTag = null;
function insertStyle(css) {
  if (typeof document === "undefined" || !document.head) return;
  styleTag = document.createElement("style");
  styleTag.setAttribute("data-plugin", PLUGIN_ID);
  styleTag.textContent = css;
  document.head.appendChild(styleTag);
}
var CSS = `
.svc-panel{position:relative;display:flex;flex-direction:column;height:100%;min-height:0;font-size:12.5px;color:inherit;overflow:hidden;}
.svc-head{display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.25));flex-shrink:0;min-width:0;}
.svc-title{font-weight:600;font-size:13px;}
.svc-count{font-size:11.5px;opacity:.75;}
.svc-spacer{flex:1;}
.svc-err{color:#e05d5d;font-size:11.5px;max-width:40%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.svc-btn{display:inline-flex;align-items:center;justify-content:center;gap:4px;font-size:11.5px;padding:3px 10px;border-radius:6px;border:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.35));background:transparent;color:inherit;cursor:pointer;flex-shrink:0;}
.svc-btn:hover{border-color:var(--dsw-alias-brand-primary, #5b8def);color:var(--dsw-alias-brand-primary, #5b8def);}
.svc-btn:disabled{opacity:.5;cursor:default;}
.svc-btn.on{border-color:var(--dsw-alias-brand-primary, #5b8def);color:var(--dsw-alias-brand-primary, #5b8def);}
.svc-btn-ico{display:inline-flex;align-items:center;}
.svc-btn.svc-go{width:26px;height:22px;padding:0;display:inline-flex;align-items:center;justify-content:center;border-radius:6px;}
.svc-btn.svc-go.start:hover{border-color:#34c77b;color:#34c77b;}
.svc-btn.svc-go.stop:hover{border-color:#e05d5d;color:#e05d5d;}
.svc-tree{flex:1 1 auto;overflow-y:auto;min-height:0;padding:4px 0 12px;}
.svc-empty{padding:24px 16px;text-align:center;opacity:.6;}
.svc-root{margin-top:6px;}
.svc-root-head{display:flex;align-items:center;gap:6px;padding:4px 12px;cursor:pointer;user-select:none;font-weight:600;}
.svc-root-head:hover{background:var(--dsw-alias-bg-layer-1, rgba(127,127,127,.08));}
.svc-caret{display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;opacity:.55;}
.svc-caret svg{transition:transform .12s ease;}
.svc-caret.closed svg{transform:rotate(-90deg);}
.svc-caret.leaf{width:10px;}
.svc-folder{display:inline-flex;align-items:center;flex-shrink:0;opacity:.75;}
.svc-root-name{font-size:12.5px;}
.svc-root-path{font-size:11px;opacity:.55;font-weight:400;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.svc-root-err{font-size:11px;color:#e0a83c;font-weight:400;}
.svc-proj{display:flex;align-items:center;gap:6px;padding:5px 12px 3px 28px;font-size:11.5px;opacity:.9;min-width:0;}
.svc-proj .svc-spacer{flex:1;}
.svc-btn.svc-group{font-size:10.5px;padding:2px 7px;gap:3px;opacity:.9;}
.svc-proj.clickable{cursor:pointer;user-select:none;border-radius:6px;}
.svc-proj.clickable:hover{background:var(--dsw-alias-bg-layer-1, rgba(127,127,127,.08));}
.svc-kind{font-size:10px;padding:1px 6px;border-radius:4px;border:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.35));opacity:.85;flex-shrink:0;}
.svc-target{display:flex;align-items:center;gap:7px;padding:4px 12px 4px 54px;cursor:pointer;min-width:0;}
.svc-target:hover{background:var(--dsw-alias-bg-layer-1, rgba(127,127,127,.08));}
.svc-target.sel{background:color-mix(in srgb, var(--dsw-alias-brand-primary, #5b8def) 12%, transparent);}
.svc-dot{width:8px;height:8px;border-radius:50%;flex-shrink:0;background:rgba(127,127,127,.45);}
.svc-dot.running{background:#34c77b;box-shadow:0 0 4px rgba(52,199,123,.8);}
.svc-dot.starting{background:#e0a83c;}
.svc-dot.exited{background:#e05d5d;}
.svc-target-name{font-size:12px;font-weight:500;flex-shrink:0;max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.svc-target-desc{flex:1;font-size:11px;opacity:.55;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;}
.svc-target-uptime{font-size:10.5px;opacity:.6;flex-shrink:0;}
.svc-logwrap{flex:0 0 46%;min-height:120px;display:flex;flex-direction:column;border-top:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.25));}
.svc-loghead{display:flex;align-items:center;gap:7px;padding:6px 12px;border-bottom:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.18));flex-shrink:0;min-width:0;}
.svc-logname{font-size:12px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.svc-logstate{font-size:10.5px;opacity:.7;flex-shrink:0;}
.svc-logbody{flex:1;overflow-y:auto;margin:0;padding:6px 10px;font-family:var(--dsw-alias-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);font-size:11.5px;line-height:1.55;white-space:pre-wrap;word-break:break-all;user-select:text;}
.svc-line .svc-ts{opacity:.45;margin-right:6px;}
.svc-line.err{color:#e05d5d;}
.svc-line.sys{opacity:.6;font-style:italic;}
.svc-overlay{position:absolute;inset:0;z-index:20;background:var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1, rgba(20,20,20,.92)));display:flex;flex-direction:column;}
.svc-set-head{display:flex;align-items:center;gap:8px;padding:10px 14px;border-bottom:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.25));flex-shrink:0;}
.svc-set-body{flex:1;overflow-y:auto;padding:12px 14px;display:flex;flex-direction:column;gap:14px;}
.svc-set-sec{font-size:12px;font-weight:600;margin-bottom:6px;}
.svc-row{display:flex;align-items:center;gap:8px;margin-bottom:6px;min-width:0;}
.svc-input{flex:1;min-width:0;font-size:12px;padding:4px 8px;border-radius:6px;border:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.35));background:transparent;color:inherit;}
.svc-input::placeholder{opacity:.4;}
.svc-x{border:none;background:transparent;color:inherit;opacity:.55;cursor:pointer;padding:2px 6px;flex-shrink:0;display:inline-flex;align-items:center;}
.svc-x:hover{opacity:1;color:#e05d5d;}
.svc-set-foot{display:flex;gap:8px;justify-content:flex-end;padding:10px 14px;border-top:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.25));flex-shrink:0;}
.svc-hint{font-size:11px;opacity:.55;margin-top:4px;}
`;
function svgProps(size, className) {
  return {
    width: size,
    height: size,
    className,
    viewBox: "0 0 16 16",
    fill: "none",
    xmlns: "http://www.w3.org/2000/svg",
    "aria-hidden": "true"
  };
}
function IconChevron(props) {
  const s = props.size ?? 12;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { ...svgProps(s, props.className), children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
    "path",
    {
      d: "M6 3.5 10.5 8 6 12.5",
      stroke: "currentColor",
      strokeWidth: "1.5",
      strokeLinecap: "round",
      strokeLinejoin: "round"
    }
  ) });
}
function IconFolder(props) {
  const s = props.size ?? 13;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { ...svgProps(s, props.className), children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
    "path",
    {
      d: "M1.5 4.2c0-.94.76-1.7 1.7-1.7h2.3c.5 0 .98.22 1.3.6l.83 1c.32.38.8.6 1.3.6h3.87c.94 0 1.7.76 1.7 1.7v5.9c0 .94-.76 1.7-1.7 1.7H3.2c-.94 0-1.7-.76-1.7-1.7z",
      stroke: "currentColor",
      strokeWidth: "1.5",
      strokeLinejoin: "round"
    }
  ) });
}
function IconPlay(props) {
  const s = props.size ?? 12;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { ...svgProps(s, props.className), children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
    "path",
    {
      d: "M5.1 3.4v9.2c0 .8.88 1.29 1.56.86l7.06-4.6a1.03 1.03 0 0 0 0-1.72L6.66 2.54A1.03 1.03 0 0 0 5.1 3.4z",
      fill: "currentColor",
      stroke: "none"
    }
  ) });
}
function IconStop(props) {
  const s = props.size ?? 12;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { ...svgProps(s, props.className), children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "4", y: "4", width: "8", height: "8", rx: "1.5", fill: "currentColor", stroke: "none" }) });
}
function IconX(props) {
  const s = props.size ?? 12;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { ...svgProps(s, props.className), children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "m4 4 8 8M12 4l-8 8", stroke: "currentColor", strokeWidth: "1.5", strokeLinecap: "round" }) });
}
function IconRefresh(props) {
  const s = props.size ?? 12;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { ...svgProps(s, props.className), children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
    "path",
    {
      d: "M13.2 8a5.2 5.2 0 1 1-1.52-3.68M13.2 2.6v2.9h-2.9",
      stroke: "currentColor",
      strokeWidth: "1.5",
      strokeLinecap: "round",
      strokeLinejoin: "round"
    }
  ) });
}
function IconSliders(props) {
  const s = props.size ?? 12;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...svgProps(s, props.className), children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M2.5 5.2h11M2.5 10.8h11", stroke: "currentColor", strokeWidth: "1.5", strokeLinecap: "round" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "6", cy: "5.2", r: "1.7", stroke: "currentColor", strokeWidth: "1.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "10.5", cy: "10.8", r: "1.7", stroke: "currentColor", strokeWidth: "1.5" })
  ] });
}
function IconTrash(props) {
  const s = props.size ?? 12;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { ...svgProps(s, props.className), children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
    "path",
    {
      d: "M2.75 4.4h10.5M6.3 4.4V3.1c0-.33.27-.6.6-.6h2.2c.33 0 .6.27.6.6v1.3M4.3 4.4l.5 7.9c.05.77.68 1.36 1.44 1.36h3.52c.76 0 1.39-.6 1.44-1.36l.5-7.9",
      stroke: "currentColor",
      strokeWidth: "1.5",
      strokeLinecap: "round",
      strokeLinejoin: "round"
    }
  ) });
}
function IconTerminal(props) {
  const s = props.size ?? 16;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...svgProps(s, props.className), children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "1.5", y: "2.5", width: "13", height: "11", rx: "2", stroke: "currentColor", strokeWidth: "1.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      "path",
      {
        d: "M4.5 6.25 6.75 8 4.5 9.75",
        stroke: "currentColor",
        strokeWidth: "1.5",
        strokeLinecap: "round",
        strokeLinejoin: "round"
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M8.5 10.4h3", stroke: "currentColor", strokeWidth: "1.5", strokeLinecap: "round" })
  ] });
}
function StatusDot(props) {
  const status = props.snap ? props.snap.status : "stopped";
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: `svc-dot ${status}`, title: STATUS_TEXT[status] });
}
function TargetRow(props) {
  const running = props.snap ? props.snap.status === "running" || props.snap.status === "starting" : false;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "div",
    {
      className: `svc-target${props.selected ? " sel" : ""}`,
      onClick: () => props.onSelect(),
      title: `${props.target.description}
${props.target.cwd}`,
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(StatusDot, { snap: props.snap }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-target-name", children: props.target.name }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-target-desc", children: props.target.description }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-target-uptime", children: fmtUptime(props.snap) }),
        running ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "button",
          {
            className: "svc-btn svc-go stop",
            disabled: props.busy,
            title: "\u505C\u6B62",
            onClick: (e) => {
              e.stopPropagation();
              props.onStop();
            },
            children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(IconStop, { size: 11 })
          }
        ) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "button",
          {
            className: "svc-btn svc-go start",
            disabled: props.busy,
            title: "\u542F\u52A8",
            onClick: (e) => {
              e.stopPropagation();
              props.onStart();
            },
            children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(IconPlay, { size: 11 })
          }
        )
      ]
    }
  );
}
function LogPane(props) {
  const { target, snap, visible, timer, onClose } = props;
  const [lines, setLines] = (0, import_react.useState)([]);
  const [autoscroll, setAutoscroll] = (0, import_react.useState)(true);
  const [paused, setPaused] = (0, import_react.useState)(false);
  const sinceRef = (0, import_react.useRef)(0);
  const boxRef = (0, import_react.useRef)(null);
  (0, import_react.useEffect)(() => {
    sinceRef.current = 0;
    setLines([]);
    setPaused(false);
  }, [target.targetId]);
  (0, import_react.useEffect)(() => {
    if (!visible || paused) return;
    let alive = true;
    const tick = () => {
      void rpc("logs", { targetId: target.targetId, since: sinceRef.current }).then((r) => {
        if (!alive) return;
        sinceRef.current = r.lastSeq;
        if (r.lines.length) {
          setLines((prev) => {
            const next = [...prev, ...r.lines];
            return next.length > 3e3 ? next.slice(next.length - 3e3) : next;
          });
        }
      }).catch(() => {
      });
    };
    tick();
    const stop = timer.interval(tick, 1e3);
    return () => {
      alive = false;
      stop();
    };
  }, [target.targetId, visible, paused, timer]);
  (0, import_react.useEffect)(() => {
    if (autoscroll && boxRef.current) boxRef.current.scrollTop = boxRef.current.scrollHeight;
  }, [lines, autoscroll]);
  const statusText = snap ? STATUS_TEXT[snap.status] : "\u5DF2\u505C\u6B62";
  const detail = snap && snap.status === "exited" && snap.exitCode !== null ? `\uFF08\u9000\u51FA\u7801 ${snap.exitCode}\uFF09` : "";
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "svc-logwrap", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "svc-loghead", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(StatusDot, { snap }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-logname", title: `${target.description} \xB7 ${target.cwd}`, children: target.name }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "svc-logstate", children: [
        statusText,
        detail,
        fmtUptime(snap) ? ` \xB7 ${fmtUptime(snap)}` : ""
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-spacer" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { className: `svc-btn${paused ? "" : " on"}`, onClick: () => setPaused((p) => !p), children: paused ? "\u7EE7\u7EED" : "\u6682\u505C" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "button",
        {
          className: `svc-btn${autoscroll ? " on" : ""}`,
          onClick: () => setAutoscroll((a) => !a),
          title: "\u81EA\u52A8\u6EDA\u52A8\u5230\u6700\u65B0\u65E5\u5FD7",
          children: "\u81EA\u52A8\u6EDA\u52A8"
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
        "button",
        {
          className: "svc-btn",
          onClick: () => {
            void rpc("logs.clear", { targetId: target.targetId }).catch(() => void 0);
            setLines([]);
          },
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-btn-ico", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(IconTrash, { size: 11 }) }),
            "\u6E05\u7A7A"
          ]
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { className: "svc-x", title: "\u5173\u95ED\u65E5\u5FD7", onClick: onClose, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(IconX, { size: 12 }) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("pre", { className: "svc-logbody", ref: boxRef, children: lines.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { style: { opacity: 0.5 }, children: "\uFF08\u6682\u65E0\u65E5\u5FD7\u2014\u2014\u542F\u52A8\u540E\u8FD9\u91CC\u5B9E\u65F6\u6EDA\u52A8\uFF09" }) : lines.map((l) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: `svc-line ${l.stream}`, children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-ts", children: fmtTime(l.ts) }),
      l.text
    ] }, l.seq)) })
  ] });
}
function splitArgs(text) {
  return text.trim().split(/\s+/).filter(Boolean);
}
function CustomRow(props) {
  const [argsText, setArgsText] = (0, import_react.useState)(props.value.args.join(" "));
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { border: "1px solid rgba(127,127,127,.2)", borderRadius: 8, padding: "8px 10px", marginBottom: 8 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "svc-row", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "input",
        {
          className: "svc-input",
          style: { flex: "0 0 30%" },
          placeholder: "\u540D\u79F0",
          value: props.value.name,
          onChange: (e) => props.onChange({ ...props.value, name: e.target.value })
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "input",
        {
          className: "svc-input",
          placeholder: "\u5DE5\u4F5C\u76EE\u5F55\uFF08\u7EDD\u5BF9\u8DEF\u5F84\uFF09",
          value: props.value.cwd,
          onChange: (e) => props.onChange({ ...props.value, cwd: e.target.value })
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { className: "svc-x", title: "\u5220\u9664\u6B64\u6761\u76EE", onClick: props.onRemove, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(IconX, { size: 12 }) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "svc-row", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "input",
        {
          className: "svc-input",
          style: { flex: "0 0 30%" },
          placeholder: "\u547D\u4EE4\uFF08\u5982 node / java / ./mvnw\uFF09",
          value: props.value.command,
          onChange: (e) => props.onChange({ ...props.value, command: e.target.value })
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "input",
        {
          className: "svc-input",
          placeholder: "\u53C2\u6570\uFF08\u7A7A\u683C\u5206\u9694\uFF09",
          value: argsText,
          onChange: (e) => {
            setArgsText(e.target.value);
            props.onChange({ ...props.value, args: splitArgs(e.target.value) });
          }
        }
      )
    ] })
  ] });
}
function SettingsView(props) {
  const { cwd, onClose, onSaved } = props;
  const [cfg, setCfg] = (0, import_react.useState)(null);
  const [newRoot, setNewRoot] = (0, import_react.useState)("");
  const [error, setError] = (0, import_react.useState)("");
  const [saving, setSaving] = (0, import_react.useState)(false);
  (0, import_react.useEffect)(() => {
    rpc("config.get").then((r) => setCfg(r.config)).catch((e) => setError(msgOf(e)));
  }, []);
  function addRoot(path) {
    const p = path.trim();
    if (!p) return;
    if (!p.startsWith("/")) {
      setError("\u8BF7\u586B\u5199\u7EDD\u5BF9\u8DEF\u5F84\uFF08\u4EE5 / \u5F00\u5934\uFF09");
      return;
    }
    setError("");
    setCfg((c) => {
      if (!c) return c;
      const norm = p.replace(/\/+$/, "") || "/";
      if (c.roots.includes(norm)) return c;
      return { ...c, roots: [...c.roots, norm] };
    });
    setNewRoot("");
  }
  async function save() {
    if (!cfg) return;
    setSaving(true);
    setError("");
    try {
      await rpc("config.put", { config: cfg, cwd: cwd || void 0 });
      onSaved();
      onClose();
    } catch (e) {
      setError(msgOf(e));
    } finally {
      setSaving(false);
    }
  }
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "svc-overlay", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "svc-set-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-title", children: "\u8BBE\u7F6E" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-spacer" }),
      error && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-err", style: { maxWidth: "60%" }, children: error }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { className: "svc-btn", onClick: onClose, children: "\u53D6\u6D88" })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "svc-set-body", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "svc-set-sec", children: "\u989D\u5916\u626B\u63CF\u6839\u76EE\u5F55\uFF08\u53EF\u9009\u2014\u2014\u5F53\u524D\u4F1A\u8BDD\u5DE5\u4F5C\u533A\u5DF2\u81EA\u52A8\u626B\u63CF\uFF09" }),
        (cfg ? cfg.roots : []).map((r, i) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "svc-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-input", style: { border: "none", padding: 0 }, title: r, children: shorten(r) }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-spacer" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
            "button",
            {
              className: "svc-x",
              title: "\u79FB\u9664",
              onClick: () => setCfg((c) => c ? { ...c, roots: c.roots.filter((_, j) => j !== i) } : c),
              children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(IconX, { size: 12 })
            }
          )
        ] }, r)),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "svc-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
            "input",
            {
              className: "svc-input",
              placeholder: "\u6DFB\u52A0\u989D\u5916\u76EE\u5F55\u7EDD\u5BF9\u8DEF\u5F84\uFF0C\u5982 /Users/me/other-projects",
              value: newRoot,
              onChange: (e) => setNewRoot(e.target.value),
              onKeyDown: (e) => {
                if (e.key === "Enter") addRoot(newRoot);
              }
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { className: "svc-btn", onClick: () => addRoot(newRoot), children: "\u6DFB\u52A0" })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "svc-hint", children: "\u5F53\u524D\u4F1A\u8BDD\u5DE5\u4F5C\u533A\u81EA\u52A8\u626B\u63CF\uFF0C\u65E0\u9700\u914D\u7F6E\u3002\u989D\u5916\u6839\u76EE\u5F55\u540C\u6837\u6D45\u626B\uFF08\u5411\u4E0B\u6700\u591A 3 \u5C42\uFF09\uFF0C \u8DF3\u8FC7 node_modules / target / build \u7B49\u4F9D\u8D56\u4E0E\u4EA7\u7269\u76EE\u5F55\uFF0C\u4E0D\u505A\u4F9D\u8D56\u6811\u5206\u6790\uFF1B \u591A\u6A21\u5757\u5DE5\u7A0B\uFF08Maven <module> / Gradle include\uFF09\u4F1A\u4E0B\u94BB\u5230\u5B50\u6A21\u5757\u3002" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "svc-set-sec", children: "\u81EA\u5B9A\u4E49\u547D\u4EE4\uFF08\u4EFB\u610F\u53EF\u6267\u884C\u547D\u4EE4\uFF0C\u4E0D\u53D7\u63A2\u6D4B\u5668\u9650\u5236\uFF09" }),
        (cfg ? cfg.customTargets : []).map((t, i) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          CustomRow,
          {
            value: t,
            onChange: (next) => setCfg((c) => {
              if (!c) return c;
              const list = c.customTargets.slice();
              list[i] = next;
              return { ...c, customTargets: list };
            }),
            onRemove: () => setCfg(
              (c) => c ? { ...c, customTargets: c.customTargets.filter((_, j) => j !== i) } : c
            )
          },
          i
        )),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "button",
          {
            className: "svc-btn",
            onClick: () => setCfg(
              (c) => c ? {
                ...c,
                customTargets: [
                  ...c.customTargets,
                  { id: "", name: "", cwd: "", command: "", args: [] }
                ]
              } : c
            ),
            children: "+ \u6DFB\u52A0\u81EA\u5B9A\u4E49\u547D\u4EE4"
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "svc-set-foot", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { className: "svc-btn", disabled: saving || !cfg, onClick: () => void save(), children: saving ? "\u4FDD\u5B58\u4E2D\u2026" : "\u4FDD\u5B58\u5E76\u91CD\u65B0\u626B\u63CF" }) })
  ] });
}
function baseName(p) {
  const parts = p.replace(/\/+$/, "").split("/");
  return parts[parts.length - 1] || p;
}
function ServicesPanel(props) {
  const { visible, timer, cwd } = props;
  const [tree, setTree] = (0, import_react.useState)(null);
  const [selectedId, setSelectedId] = (0, import_react.useState)(null);
  const [showSettings, setShowSettings] = (0, import_react.useState)(false);
  const [busy, setBusy] = (0, import_react.useState)({});
  const [error, setError] = (0, import_react.useState)("");
  const [collapsed, setCollapsed] = (0, import_react.useState)({});
  const refresh = (0, import_react.useCallback)(() => {
    return rpc("tree", { cwd: cwd || void 0 }).then(setTree).catch((e) => setError(msgOf(e)));
  }, [cwd]);
  (0, import_react.useEffect)(() => {
    if (!visible) return;
    void refresh();
    const stop = timer.interval(() => void refresh(), 3e3);
    return stop;
  }, [visible, refresh, timer]);
  function act(targetId, action) {
    setBusy((b) => ({ ...b, [targetId]: true }));
    setError("");
    rpc(action, { targetId, cwd: cwd || void 0 }).then(() => refresh()).catch((e) => setError(msgOf(e))).finally(() => setBusy((b) => ({ ...b, [targetId]: false })));
  }
  const statuses = tree ? tree.statuses : {};
  const roots = tree ? tree.roots : [];
  const workspaceRoot = tree ? tree.workspaceRoot ?? null : null;
  let runningCount = 0;
  for (const s of Object.values(statuses)) {
    if (s.status === "running" || s.status === "starting") runningCount++;
  }
  const selectedTarget = selectedId ? findTarget(roots, selectedId) : null;
  async function runGroup(proj, group) {
    setBusy((b) => ({ ...b, [proj.projectId]: true }));
    setError("");
    for (const id of group.targetIds) {
      try {
        await rpc("start", { targetId: id, cwd: cwd || void 0 });
      } catch (e) {
        setError(`\u7EC4\u300C${group.name}\u300D\u5728 ${id.split("#").pop()} \u5904\u4E2D\u65AD: ${msgOf(e)}`);
        break;
      }
    }
    await refresh();
    setBusy((b) => ({ ...b, [proj.projectId]: false }));
  }
  async function stopProject(proj) {
    setBusy((b) => ({ ...b, [proj.projectId]: true }));
    setError("");
    for (const t of proj.targets) {
      const s = statuses[t.targetId];
      if (!s || s.status !== "running" && s.status !== "starting") continue;
      try {
        await rpc("stop", { targetId: t.targetId });
      } catch (e) {
        setError(msgOf(e));
        break;
      }
    }
    await refresh();
    setBusy((b) => ({ ...b, [proj.projectId]: false }));
  }
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "svc-panel", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "svc-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-title", children: "\u670D\u52A1" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-count", children: runningCount > 0 ? `${runningCount} \u8FD0\u884C\u4E2D` : "\u5168\u90E8\u505C\u6B62" }),
      workspaceRoot && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "svc-count", title: workspaceRoot, children: [
        "\xB7 ",
        baseName(workspaceRoot)
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-spacer" }),
      error && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-err", title: error, children: error }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
        "button",
        {
          className: "svc-btn",
          onClick: () => {
            setError("");
            rpc("scan", { cwd: cwd || void 0 }).then(setTree).catch((e) => setError(msgOf(e)));
          },
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-btn-ico", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(IconRefresh, { size: 11 }) }),
            "\u626B\u63CF"
          ]
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", { className: "svc-btn", onClick: () => setShowSettings(true), children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-btn-ico", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(IconSliders, { size: 11 }) }),
        "\u8BBE\u7F6E"
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "svc-tree", children: [
      !tree && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "svc-empty", children: "\u52A0\u8F7D\u4E2D\u2026" }),
      tree && roots.length === 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "svc-empty", children: [
        "\u5F53\u524D\u5DE5\u4F5C\u533A\u6CA1\u6709\u53D1\u73B0 Node / Java \u670D\u52A1",
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("br", {}),
        "\uFF08\u6D45\u5C42\u626B\u63CF\uFF1A\u5411\u4E0B\u6700\u591A 3 \u5C42\uFF0C\u5FFD\u7565\u4F9D\u8D56\u5305\u4E0E\u6784\u5EFA\u4EA7\u7269\uFF1B\u591A\u6A21\u5757\u5DE5\u7A0B\u4F1A\u4E0B\u94BB\u5230\u5B50\u6A21\u5757\uFF09\u3002",
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("br", {}),
        "\u53EF\u5728\u300C\u8BBE\u7F6E\u300D\u6DFB\u52A0\u989D\u5916\u6839\u76EE\u5F55\u6216\u81EA\u5B9A\u4E49\u547D\u4EE4\u3002"
      ] }),
      roots.map((root) => {
        const rootCollapsed = collapsed[root.rootId] === true;
        return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "svc-root", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
            "div",
            {
              className: "svc-root-head",
              onClick: () => setCollapsed((c) => ({ ...c, [root.rootId]: !rootCollapsed })),
              children: [
                /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: `svc-caret${rootCollapsed ? " closed" : ""}`, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(IconChevron, { size: 11 }) }),
                /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-folder", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(IconFolder, { size: 13 }) }),
                /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-root-name", children: root.name }),
                root.dir && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-root-path", title: root.dir, children: shorten(root.dir) }),
                root.error && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-root-err", children: root.error })
              ]
            }
          ),
          !rootCollapsed && root.projects.map((proj) => {
            const projCollapsed = collapsed[proj.projectId] === true;
            const single = proj.targets.length === 1;
            const projClickable = proj.targets.length > 1;
            const groups = proj.groups ?? [];
            const projBusy = busy[proj.projectId] === true;
            const projRunning = proj.targets.some((t) => {
              const s = statuses[t.targetId];
              return s && (s.status === "running" || s.status === "starting");
            });
            const head = /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
              "div",
              {
                className: `svc-proj${projClickable ? " clickable" : ""}`,
                onClick: projClickable ? () => setCollapsed((c) => ({ ...c, [proj.projectId]: !projCollapsed })) : void 0,
                children: [
                  projClickable ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: `svc-caret${projCollapsed ? " closed" : ""}`, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(IconChevron, { size: 10 }) }) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-caret leaf" }),
                  /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-folder", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(IconFolder, { size: 12 }) }),
                  proj.kinds.map((k) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-kind", children: k }, k)),
                  /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { title: proj.dir, children: proj.name }),
                  !projClickable && single && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-root-path", title: proj.dir, children: shorten(proj.dir) }),
                  /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "svc-spacer" }),
                  groups.map((g) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
                    "button",
                    {
                      className: "svc-btn svc-group",
                      disabled: projBusy,
                      title: `\u6309\u987A\u5E8F\u542F\u52A8\u7EC4\u300C${g.name}\u300D\uFF08${g.targetIds.length} \u4E2A\u76EE\u6807\uFF0C\u5217\u51FA\u987A\u5E8F\u5373\u542F\u52A8\u987A\u5E8F\uFF09`,
                      onClick: (e) => {
                        e.stopPropagation();
                        void runGroup(proj, g);
                      },
                      children: [
                        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(IconPlay, { size: 9 }),
                        g.name
                      ]
                    },
                    g.name
                  )),
                  projRunning && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                    "button",
                    {
                      className: "svc-btn svc-go stop",
                      disabled: projBusy,
                      title: "\u505C\u6B62\u672C\u9879\u76EE\u5168\u90E8\u8FD0\u884C\u4E2D\u76EE\u6807",
                      onClick: (e) => {
                        e.stopPropagation();
                        void stopProject(proj);
                      },
                      children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(IconStop, { size: 9 })
                    }
                  )
                ]
              }
            );
            return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
              head,
              !projCollapsed && proj.targets.map((t) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                TargetRow,
                {
                  target: t,
                  snap: statuses[t.targetId],
                  busy: busy[t.targetId] === true,
                  selected: selectedId === t.targetId,
                  onSelect: () => setSelectedId(t.targetId),
                  onStart: () => act(t.targetId, "start"),
                  onStop: () => act(t.targetId, "stop")
                },
                t.targetId
              ))
            ] }, proj.projectId);
          })
        ] }, root.rootId);
      })
    ] }),
    selectedTarget && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      LogPane,
      {
        target: selectedTarget,
        snap: statuses[selectedTarget.targetId],
        visible,
        timer,
        onClose: () => setSelectedId(null)
      }
    ),
    showSettings && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      SettingsView,
      {
        cwd,
        onClose: () => setShowSettings(false),
        onSaved: () => void refresh()
      }
    )
  ] });
}
function findTarget(roots, targetId) {
  for (const root of roots) {
    for (const proj of root.projects) {
      for (const t of proj.targets) {
        if (t.targetId === targetId) return t;
      }
    }
  }
  return null;
}
function svcIcon(size) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(IconTerminal, { size: size || 16 });
}
function apply(ctx) {
  insertStyle(CSS);
  const timer = ctx;
  ctx.inject(["betterSidebar"], (scope) => {
    const bs = scope.betterSidebar;
    if (!bs || typeof bs.registerTab !== "function") {
      return;
    }
    ctx.effect(
      () => bs.registerTab({
        id: "services:panel",
        title: "\u670D\u52A1",
        order: 56,
        single: true,
        icon: svcIcon,
        component: (tabProps) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          ServicesPanel,
          {
            visible: tabProps.visible !== false,
            timer,
            cwd: tabProps.scope?.cwd
          }
        )
      })
    );
  });
}
		return module.exports;
	}
});
