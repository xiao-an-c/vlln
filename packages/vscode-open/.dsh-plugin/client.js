window.__ModuleLoader__.load({
	id: "@vlln/dsh-plugin-vscode-open",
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
var name = "@vlln/dsh-plugin-vscode-open";
var inject = ["slots"];
var CSS = `
.ovs-open-vscode {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 26px;
  padding: 0 10px;
  font-size: 12px;
  line-height: 1;
  white-space: nowrap;
  color: var(--dsw-alias-label-secondary);
  background: transparent;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 6px;
  cursor: pointer;
}
.ovs-open-vscode:hover:not(:disabled) {
  color: var(--dsw-alias-brand-primary);
  border-color: var(--dsw-alias-brand-primary);
  background: var(--dsw-alias-bg-layer-1);
}
.ovs-open-vscode:disabled { opacity: 0.5; cursor: default; }
.ovs-open-vscode[data-kind='ok'] { color: var(--dsw-alias-state-success-primary); }
.ovs-open-vscode[data-kind='err'] { color: var(--dsw-alias-state-error-primary); }
`;
function OpenInVscodeAction(props) {
  const { sessionId, useWorkspaces, useSessions } = props;
  const [busy, setBusy] = (0, import_react.useState)(false);
  const [status, setStatus] = (0, import_react.useState)(null);
  const items = typeof useWorkspaces === "function" ? useWorkspaces((s) => s.items) : [];
  const session = typeof useSessions === "function" ? useSessions((s) => s.byId[sessionId]) : void 0;
  const path = (() => {
    if (Array.isArray(items)) {
      const ws = items.find((w) => Array.isArray(w.sessionIds) && w.sessionIds.includes(sessionId));
      if (ws && typeof ws.path === "string" && ws.path.length > 0) return ws.path;
    }
    if (session && typeof session.cwd === "string" && session.cwd.length > 0) return session.cwd;
    return null;
  })();
  (0, import_react.useEffect)(() => {
    if (!status) return;
    const t = setTimeout(() => setStatus(null), 4e3);
    return () => clearTimeout(t);
  }, [status]);
  const onClick = async () => {
    if (busy) return;
    if (!path) {
      console.log("[vscode-open] no path", { sessionId, workspaceCount: items.length, cwd: session?.cwd });
      setStatus({ kind: "err", detail: "\u65E0\u6CD5\u786E\u5B9A\u5F53\u524D\u4F1A\u8BDD\u7684\u5DE5\u4F5C\u533A\u76EE\u5F55" });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch("/vscode/open", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path })
      });
      const data = await res.json().catch(() => null);
      setStatus({ kind: data && data.ok ? "ok" : "err" });
    } catch (err) {
      console.error("[vscode-open] fetch failed", err);
      setStatus({ kind: "err" });
    } finally {
      setBusy(false);
    }
  };
  const label = busy ? "\u6253\u5F00\u4E2D\u2026" : status ? status.kind === "ok" ? "\u2713 \u5DF2\u6253\u5F00" : "\u2715 \u5931\u8D25" : "VSCode";
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
    "button",
    {
      type: "button",
      className: "ovs-open-vscode",
      "data-kind": status ? status.kind : void 0,
      title: path ? `\u7528 VSCode \u6253\u5F00 ${path}` : `\u5F53\u524D\u4F1A\u8BDD\u65E0\u6CD5\u786E\u5B9A\u76EE\u5F55\uFF08\u5DE5\u4F5C\u533A ${items.length} \u4E2A${session?.cwd ? `\uFF0C\u4F1A\u8BDD cwd ${session.cwd}` : "\uFF0C\u65E0 cwd"}\uFF09`,
      disabled: busy,
      onClick,
      children: label
    }
  );
}
function apply(ctx) {
  console.log("[vscode-open] client half loaded");
  ctx.effect(() => {
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.appendChild(style);
    return () => {
      style.remove();
    };
  });
  const slots = ctx.slots;
  slots.inject(
    "conversation.session.header.actions",
    () => slots.register(
      { name: "conversation.session.header.actions", id: "open-in-vscode", order: 30 },
      OpenInVscodeAction
    )
  );
}
		return module.exports;
	}
});
