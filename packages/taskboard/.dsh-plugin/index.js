// src/types.ts
var STATUSES = ["backlog", "todo", "in_progress", "in_review", "blocked", "done", "canceled"];
var PRIORITIES = ["low", "medium", "high", "urgent"];
var PAGE_SIZE = 100;
var AUTO_INTERVAL_MS = 1e4;
var DEFAULT_AUTO_MAX_PER_WORKSPACE = 1;
var MAX_AUTO_CONCURRENT = 8;
var ACCEPTANCE_CHECKLIST_KIND = "acceptance-checklist";
var ACCEPTANCE_CHECKLIST_TITLE = "\u{1F4CB} \u9A8C\u6536\u6E05\u5355";
function clampMaxConcurrent(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_AUTO_MAX_PER_WORKSPACE;
  return Math.min(MAX_AUTO_CONCURRENT, Math.max(DEFAULT_AUTO_MAX_PER_WORKSPACE, Math.round(value)));
}
function normalizeAutomationConfig(value) {
  const enabled = value === true || typeof value === "object" && value !== null && value.enabled === true;
  const raw = typeof value === "object" && value !== null ? value.maxConcurrent : void 0;
  return { enabled, maxConcurrent: clampMaxConcurrent(raw) };
}
function normalizeAcceptanceBy(value) {
  return value === "human" || value === "planner" ? value : void 0;
}
var AUTO_CLAIM_PREFIX = "taskboard-auto-";
var CHAT_SESSION_PREFIX = "aido-chat-";
var CHAT_FEED_MAX = 800;
var CHAT_STORE_PATH = ".dsh/taskboard-chat.json";
var CHAT_SAVE_INTERVAL_MS = 1e3;
var CHAT_RECENT_CALLS_CAP = 256;
var CHAT_SESSIONS_MAX_PER_PROJECT = 30;
var CHAT_MODEL_FIELD_MAX = 200;
var WORKER_PRESET = "standard";
var HUMAN_ACTIONS = {
  approve: { from: ["backlog"], to: "todo" },
  accept: { from: ["in_review"], to: "done" },
  return_todo: { from: ["in_review"], to: "todo" },
  unblock: { from: ["blocked"], to: "todo" },
  cancel: { from: ["backlog", "todo", "in_progress", "in_review", "blocked"], to: "canceled" },
  reopen: { from: ["done", "canceled"], to: "todo" }
};

// src/validate.ts
function fail(code, message) {
  const e = new Error(`${code}: ${message}`);
  e.code = code;
  throw e;
}
function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}
function str(value, label, max) {
  if (typeof value !== "string" || value.trim() === "") fail("TASK_INVALID_INPUT", `${label} must be a non-empty string`);
  const v = value.trim();
  if (max !== void 0 && v.length > max) fail("TASK_INVALID_INPUT", `${label} exceeds ${max} characters`);
  return v;
}
function optStr(value, label, max) {
  if (value === void 0 || value === null) return "";
  return str(value, label, max);
}
function version(value) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    fail("TASK_STALE_VERSION", "expected_version must be the exact current task version");
  }
  return value;
}
function field(args, ...keys) {
  for (const key of keys) {
    if (args[key] !== void 0) return args[key];
  }
  return void 0;
}
function newId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
function uuid() {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    const v = c === "x" ? r : r & 3 | 8;
    return v.toString(16);
  });
}

// src/store.ts
var STORE_PATH = ".dsh/taskboard-dynamic.json";
function findProject(store, projectId) {
  const project = store.projects.find((p) => p.id === projectId);
  if (project === void 0) fail("PROJECT_NOT_FOUND", `project not found: ${String(projectId)}`);
  return project;
}
function findTask(store, idOrIdentifier) {
  const task = store.tasks.find((t) => t.id === idOrIdentifier || t.identifier === idOrIdentifier);
  if (task === void 0) fail("TASK_NOT_FOUND", `task not found: ${String(idOrIdentifier)}`);
  return task;
}
function automationConfigOf(store, projectId) {
  return normalizeAutomationConfig(store.automation[projectId]);
}
function createStore(g, log, logErr) {
  const fallbackCwd = g.sandboxPolicy?.workspaceRoot ?? "";
  const store = { projects: [], tasks: [], comments: [], seq: {}, automation: {} };
  const fsService = g.get("fs");
  let writeChain = Promise.resolve();
  const loaded = fsService === void 0 ? Promise.resolve() : loadOnce();
  async function loadOnce() {
    try {
      const target = await fsService.resolve(STORE_PATH);
      const data = JSON.parse(await fsService.readText(target));
      if (data !== null && typeof data === "object") {
        if (Array.isArray(data.projects)) store.projects = data.projects;
        if (Array.isArray(data.tasks)) store.tasks = data.tasks;
        if (Array.isArray(store.tasks)) {
          for (const t of store.tasks) {
            if (normalizeAcceptanceBy(t.acceptanceBy) === void 0) delete t.acceptanceBy;
          }
        }
        if (Array.isArray(data.comments)) store.comments = data.comments;
        if (data.seq !== null && typeof data.seq === "object") store.seq = data.seq;
        if (data.automation !== null && typeof data.automation === "object") {
          const normalized = {};
          for (const [key, value] of Object.entries(data.automation)) {
            normalized[key] = normalizeAutomationConfig(value);
          }
          store.automation = normalized;
        }
      }
      syncWorkspaces();
      persist();
    } catch (error) {
      log(`taskboard: starting with an empty store (${messageOf(error)})`);
      syncWorkspaces();
    }
  }
  function persist() {
    if (fsService === void 0) return;
    writeChain = writeChain.then(async () => {
      await loaded;
      try {
        const snapshot = JSON.stringify({
          projects: store.projects,
          tasks: store.tasks,
          comments: store.comments,
          seq: store.seq,
          automation: store.automation
        });
        const target = await fsService.resolve(STORE_PATH);
        await fsService.writeText(target, snapshot);
      } catch (error) {
        logErr(`taskboard: persist failed ${messageOf(error)}`);
      }
    });
  }
  function deriveKey(path, used) {
    const base = path.split("/").filter(Boolean).pop() ?? "WS";
    let key = base.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 15);
    if (key.length < 2) key = `WS${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    let candidate = key;
    let n = 2;
    while (used.has(candidate)) {
      candidate = `${key.slice(0, 12)}-${n}`;
      n++;
    }
    used.add(candidate);
    return candidate;
  }
  function syncWorkspaces() {
    const workspaces = g.workspaceRegistry?.list() ?? [];
    const used = new Set(store.projects.map((p) => p.key));
    for (const ws of workspaces) {
      const projectId = `ws-${String(ws.id)}`;
      const existing = store.projects.find((p) => p.id === projectId);
      if (existing !== void 0) {
        existing.name = ws.title ?? existing.name;
        existing.path = ws.path;
        if (!Array.isArray(existing.categories)) existing.categories = [];
        continue;
      }
      const key = deriveKey(ws.path, used);
      store.projects.push({
        id: projectId,
        key,
        name: ws.title ?? key,
        path: ws.path,
        workspaceId: String(ws.id),
        categories: [],
        createdAt: (/* @__PURE__ */ new Date()).toISOString()
      });
      if (store.seq[key] === void 0) store.seq[key] = 0;
    }
  }
  function projectPath(projectId) {
    const path = findProject(store, projectId).path;
    return typeof path === "string" && path !== "" ? path : fallbackCwd;
  }
  return { store, loaded, persist, syncWorkspaces, projectPath };
}

// src/domain.ts
var MAX_COMMENTS_PER_TASK = 200;
function effectiveAcceptanceBy(tasks, task) {
  const explicit = (t) => t.acceptanceBy === "human" || t.acceptanceBy === "planner" ? t.acceptanceBy : void 0;
  const self = explicit(task);
  if (self !== void 0) return { effective: self, inheritedFrom: null };
  const seen = /* @__PURE__ */ new Set([task.id]);
  let cursorId = task.parentTaskId ?? null;
  while (cursorId !== null && !seen.has(cursorId)) {
    seen.add(cursorId);
    const ancestor = tasks.find((t) => t.id === cursorId);
    if (ancestor === void 0) break;
    const found = explicit(ancestor);
    if (found !== void 0) {
      return { effective: found, inheritedFrom: { id: ancestor.id, identifier: ancestor.identifier } };
    }
    cursorId = ancestor.parentTaskId ?? null;
  }
  return { effective: task.parentTaskId != null ? "planner" : "human", inheritedFrom: null };
}
var CASCADE_ACTIONS = /* @__PURE__ */ new Set(["approve", "cancel", "reopen", "accept"]);
var CASCADE_ACTION_LABELS = {
  approve: "\u6279\u51C6 \u2192 \u5F85\u8BA4\u9886",
  cancel: "\u53D6\u6D88",
  reopen: "\u91CD\u5F00",
  accept: "\u9A8C\u6536"
};
function createDomain({ store, persist, presets }) {
  function normPresetId(raw) {
    if (raw === void 0 || raw === null || raw === "") return null;
    const id = str(raw, "presetId", 64);
    if (!presets.known(id)) fail("TASK_INVALID_INPUT", `unknown presetId: ${id}`);
    return id;
  }
  function relatedView(t) {
    return { id: t.id, identifier: t.identifier, title: t.title, status: t.status };
  }
  function dependencyResolved(t) {
    return t.status === "done" || t.status === "canceled";
  }
  function subtasksOf(taskId) {
    return store.tasks.filter((t) => t.parentTaskId === taskId);
  }
  function descendantsOf(taskId) {
    const childrenOf = /* @__PURE__ */ new Map();
    for (const t of store.tasks) {
      if (t.parentTaskId == null || t.parentTaskId === t.id) continue;
      const list = childrenOf.get(t.parentTaskId);
      if (list === void 0) childrenOf.set(t.parentTaskId, [t]);
      else list.push(t);
    }
    const out = [];
    const visited = /* @__PURE__ */ new Set([taskId]);
    let cursor = 0;
    const queue = [taskId];
    while (cursor < queue.length) {
      const current = queue[cursor++];
      for (const child of childrenOf.get(current) ?? []) {
        if (visited.has(child.id)) continue;
        visited.add(child.id);
        out.push(child);
        queue.push(child.id);
      }
    }
    return out;
  }
  function dependsOnTasksOf(taskId) {
    const self = store.tasks.find((t) => t.id === taskId);
    if (self === void 0 || !Array.isArray(self.dependsOn)) return [];
    return self.dependsOn.map((id) => store.tasks.find((t) => t.id === id)).filter((t) => t !== void 0);
  }
  function openSubtasksOf(taskId) {
    return subtasksOf(taskId).filter((t) => !dependencyResolved(t));
  }
  function openDependsOnOf(taskId) {
    return dependsOnTasksOf(taskId).filter((t) => !dependencyResolved(t));
  }
  function hasOpenDependencies(taskId) {
    return openSubtasksOf(taskId).length > 0 || openDependsOnOf(taskId).length > 0;
  }
  function subtaskProgress(taskId) {
    const subs = subtasksOf(taskId);
    const done = subs.filter(dependencyResolved).length;
    return { total: subs.length, done, open: subs.length - done };
  }
  function relatedOf(task) {
    const parent = task.parentTaskId != null ? store.tasks.find((t) => t.id === task.parentTaskId) ?? null : null;
    return { parent, subtasks: subtasksOf(task.id), dependsOn: dependsOnTasksOf(task.id) };
  }
  function guardDependencies(task, verb) {
    const openSubs = openSubtasksOf(task.id);
    const openDeps = openDependsOnOf(task.id);
    if (openSubs.length === 0 && openDeps.length === 0) return;
    const parts = [];
    if (openSubs.length > 0) parts.push(`${openSubs.length} \u4E2A\u672A\u5B8C\u6210\u5B50\u4EFB\u52A1\uFF08${openSubs.map((t) => t.identifier).join("\u3001")}\uFF09`);
    if (openDeps.length > 0) parts.push(`${openDeps.length} \u4E2A\u672A\u5B8C\u6210\u524D\u7F6E\u4F9D\u8D56\uFF08${openDeps.map((t) => t.identifier).join("\u3001")}\uFF09`);
    fail("TASK_BLOCKED_BY_SUBTASKS", `\u4F9D\u8D56\u672A\u5B8C\u6210\uFF1A${task.identifier} \u6709 ${parts.join("\u3001")}\u3002\u5B50\u4EFB\u52A1\u4E0E\u524D\u7F6E\u4F9D\u8D56\u90FD\u662F\u4F9D\u8D56\u9879\uFF0C\u9700\u5148\u5B8C\u6210\u5168\u90E8\u4F9D\u8D56\uFF08\u6216\u7531\u4EBA\u7C7B\u53D6\u6D88/\u89E3\u9664\uFF09\u624D\u80FD${verb}\u672C\u4EFB\u52A1\u3002`);
  }
  function resolveParentId(project, selfId, raw) {
    if (raw === void 0 || raw === null || raw === "") return null;
    const parentId = str(raw, "parentTaskId", 64);
    const parent = findTask(store, parentId);
    if (parent.projectId !== project.id) fail("TASK_INVALID_INPUT", "\u4E3B\u4EFB\u52A1\u5FC5\u987B\u5C5E\u4E8E\u540C\u4E00\u4E2A\u5DE5\u4F5C\u533A\uFF08\u9879\u76EE\uFF09");
    if (parent.id === selfId) fail("TASK_CYCLE", "\u4EFB\u52A1\u4E0D\u80FD\u628A\u81EA\u5DF1\u8BBE\u4E3A\u4E3B\u4EFB\u52A1");
    const seen = /* @__PURE__ */ new Set();
    if (selfId !== null) seen.add(selfId);
    let cursor = parent;
    while (cursor !== void 0 && !seen.has(cursor.id)) {
      seen.add(cursor.id);
      const nextId = cursor.parentTaskId ?? null;
      cursor = nextId === null ? void 0 : store.tasks.find((t) => t.id === nextId);
    }
    if (cursor !== void 0) {
      fail("TASK_CYCLE", `cannot link ${parent.identifier} as parent: it would create a parent-task cycle`);
    }
    return parent.id;
  }
  function unionEdgeTargetsOf(taskId) {
    const t = store.tasks.find((x) => x.id === taskId);
    if (t === void 0) return [];
    const targets = [];
    if (t.parentTaskId != null) targets.push(t.parentTaskId);
    if (Array.isArray(t.dependsOn)) targets.push(...t.dependsOn);
    return targets;
  }
  function assertNoUnionCycle(selfId, selfDependsOverride) {
    const self = store.tasks.find((t) => t.id === selfId);
    const stack = [];
    if (self !== void 0 && self.parentTaskId != null) stack.push(self.parentTaskId);
    stack.push(...selfDependsOverride ?? (Array.isArray(self?.dependsOn) ? self.dependsOn : []));
    const seen = /* @__PURE__ */ new Set([selfId]);
    while (stack.length > 0) {
      const current = stack.pop();
      if (current === selfId) fail("TASK_CYCLE", `cannot add dependency of ${selfId}: it would close a parent/dependsOn cycle (scheduler deadlock)`);
      if (seen.has(current)) continue;
      seen.add(current);
      stack.push(...unionEdgeTargetsOf(current));
    }
  }
  function resolveDependsOn(project, selfId, raw) {
    if (raw === void 0 || raw === null || raw === "") return null;
    if (!Array.isArray(raw)) fail("TASK_INVALID_INPUT", "dependsOn must be an array of task ids/identifiers");
    const ids = [];
    for (const item of raw) {
      const dep = findTask(store, str(item, "dependsOn", 64));
      if (dep.projectId !== project.id) fail("TASK_INVALID_INPUT", "\u524D\u7F6E\u4F9D\u8D56\u5FC5\u987B\u5C5E\u4E8E\u540C\u4E00\u4E2A\u5DE5\u4F5C\u533A\uFF08\u9879\u76EE\uFF09");
      if (dep.id === selfId) fail("TASK_CYCLE", "\u4EFB\u52A1\u4E0D\u80FD\u628A\u81EA\u5DF1\u8BBE\u4E3A\u524D\u7F6E\u4F9D\u8D56");
      if (!ids.includes(dep.id)) ids.push(dep.id);
    }
    if (selfId !== null) assertNoUnionCycle(selfId, ids);
    return ids.length === 0 ? null : ids;
  }
  function casTask(args) {
    const task = findTask(store, str(field(args, "taskId", "task_id"), "taskId", 64));
    const expected = version(args.version);
    if (task.version !== expected) {
      fail("TASK_STALE_VERSION", `${task.identifier} moved on (current version ${task.version}); reread and retry`);
    }
    return task;
  }
  function normCategories(p) {
    if (!Array.isArray(p.categories)) p.categories = [];
    return p.categories;
  }
  function findCat(p, categoryId) {
    return normCategories(p).find((c) => c.id === categoryId) ?? null;
  }
  function publicCats(p) {
    return normCategories(p).map((c) => ({ id: c.id, name: c.name }));
  }
  function uniqueCatName(p, name2, exceptId) {
    const clash = normCategories(p).some((c) => c.id !== exceptId && c.name === name2);
    if (clash) fail("CATEGORY_EXISTS", `\u5206\u7C7B\u300C${name2}\u300D\u5DF2\u5B58\u5728\u4E8E\u8BE5\u5DE5\u4F5C\u533A`);
  }
  function makeCat(p, name2) {
    const c = { id: newId("cat"), name: name2, createdAt: (/* @__PURE__ */ new Date()).toISOString() };
    normCategories(p).push(c);
    return c;
  }
  function resolveCategoryId(p, categoryId, newCategory) {
    if (newCategory !== void 0 && newCategory !== null && newCategory !== "") {
      const name2 = str(newCategory, "newCategory", 40);
      const existing = normCategories(p).find((c) => c.name === name2);
      return existing !== void 0 ? existing.id : makeCat(p, name2).id;
    }
    if (categoryId === void 0 || categoryId === null || categoryId === "") return null;
    const cat = findCat(p, str(categoryId, "categoryId", 64));
    if (cat === null) fail("TASK_INVALID_INPUT", `unknown categoryId: ${String(categoryId)}`);
    return cat.id;
  }
  function publicTask(t) {
    const progress = subtaskProgress(t.id);
    const depTasks = dependsOnTasksOf(t.id);
    const acceptance = effectiveAcceptanceBy(store.tasks, t);
    return {
      id: t.id,
      identifier: t.identifier,
      projectId: t.projectId,
      title: t.title,
      description: t.description,
      status: t.status,
      priority: t.priority,
      labels: t.labels,
      version: t.version,
      claimedBy: t.claimedBy,
      reviewResult: t.reviewResult,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
      categoryId: t.categoryId ?? null,
      presetId: t.presetId ?? null,
      sessionId: t.sessionId ?? null,
      parentTaskId: t.parentTaskId ?? null,
      /** DSH-29：前置依赖 id 清单（null/缺省归一空数组 = 无前置）与未解除计数（done/canceled 解除） */
      dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn : [],
      dependsOnOpen: depTasks.filter((d) => !dependencyResolved(d)).length,
      subtaskTotal: progress.total,
      subtaskDone: progress.done,
      subtaskOpen: progress.open,
      /** DSH-47：有效验收人（三级解析）与继承来源（null = 本任务显式值或默认值，非继承） */
      effectiveAcceptanceBy: acceptance.effective,
      inheritedFrom: acceptance.inheritedFrom
    };
  }
  function touch(t) {
    t.version += 1;
    t.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  }
  function addComment(task, author, body, isSystem) {
    const comment = { id: newId("comment"), taskId: task.id, author, body, system: isSystem === true, at: (/* @__PURE__ */ new Date()).toISOString() };
    store.comments.push(comment);
    pruneOldComments(task.id);
    return comment;
  }
  function pruneOldComments(taskId) {
    const mine = store.comments.filter((c) => c.taskId === taskId);
    if (mine.length <= MAX_COMMENTS_PER_TASK) return;
    const keepIds = new Set(mine.slice(-MAX_COMMENTS_PER_TASK).map((c) => c.id));
    store.comments = store.comments.filter((c) => c.taskId !== taskId || keepIds.has(c.id));
  }
  function createTask(args) {
    const input = args;
    const project = findProject(store, str(input.projectId, "projectId", 64));
    const title = str(input.title, "title", 200);
    const description = optStr(input.description, "description", 2e4);
    const priority = input.priority === void 0 ? "medium" : str(input.priority, "priority", 16);
    if (!PRIORITIES.includes(priority)) fail("TASK_INVALID_INPUT", `unknown priority: ${priority}`);
    const start = input.startStatus === void 0 ? "backlog" : str(input.startStatus, "startStatus", 16);
    if (start !== "backlog" && start !== "todo") fail("TASK_INVALID_INPUT", "a task can only be created as backlog or todo");
    const categoryId = resolveCategoryId(project, input.categoryId, input.newCategory);
    const presetId = normPresetId(input.presetId);
    const parentTaskId = resolveParentId(project, null, input.parentTaskId);
    const dependsOn = resolveDependsOn(project, null, input.dependsOn);
    store.seq[project.key] = (store.seq[project.key] ?? 0) + 1;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const task = {
      id: newId("task"),
      identifier: `${project.key}-${store.seq[project.key]}`,
      projectId: project.id,
      title,
      description,
      status: start,
      priority,
      labels: [],
      categoryId,
      version: 1,
      claimedBy: null,
      reviewResult: "",
      createdAt: now,
      updatedAt: now,
      presetId,
      parentTaskId,
      dependsOn
    };
    store.tasks.push(task);
    persist();
    return { task: publicTask(task), categories: publicCats(project) };
  }
  function draftTask(args) {
    const created = createTask({ ...args, startStatus: "backlog" });
    const view = created.task;
    const task = findTask(store, view.id);
    addComment(task, "aido:planner", "\u7531 AIDO \u89C4\u5212\u52A9\u624B\u8D77\u8349\uFF08backlog\uFF0C\u7B49\u5F85\u4EBA\u7C7B\u5BA1\u6279\u540E\u624D\u4F1A\u6D3E\u5DE5\uFF09\u3002", true);
    persist();
    return created;
  }
  function draftUpdate(args) {
    const task = casTask(args);
    if (task.status !== "backlog") {
      fail("TASK_INVALID_TRANSITION", `${task.identifier} \u5DF2\u4E0D\u662F\u8349\u7A3F\uFF08\u73B0\u4E3A ${task.status}\uFF09\uFF1A\u89C4\u5212\u52A9\u624B\u53EA\u80FD\u4FEE\u6539 backlog \u4E2D\u7684\u8349\u7A3F\uFF0C\u5176\u4F59\u4FEE\u6539\u8BF7\u5728\u770B\u677F\u7531\u4EBA\u7C7B\u64CD\u4F5C`);
    }
    if (!applyFieldUpdate(task, args)) {
      fail("TASK_INVALID_INPUT", "nothing to update: pass title/description/priority/categoryId/parentTaskId/dependsOn");
    }
    touch(task);
    persist();
    return { task: publicTask(task) };
  }
  function applyFieldUpdate(task, args) {
    if (args.acceptanceBy !== void 0) {
      fail("TASK_INVALID_INPUT", "acceptanceBy cannot be changed via task update; use taskboard.task.acceptance (human only)");
    }
    let changed = false;
    if (args.title !== void 0) {
      task.title = str(args.title, "title", 200);
      changed = true;
    }
    if (args.description !== void 0) {
      task.description = optStr(args.description, "description", 2e4);
      changed = true;
    }
    if (args.priority !== void 0) {
      const priority = str(args.priority, "priority", 16);
      if (!PRIORITIES.includes(priority)) fail("TASK_INVALID_INPUT", `unknown priority: ${priority}`);
      task.priority = priority;
      changed = true;
    }
    if (args.categoryId !== void 0) {
      const project = findProject(store, task.projectId);
      const cid = args.categoryId === null || args.categoryId === "" ? null : str(args.categoryId, "categoryId", 64);
      if (cid !== null && findCat(project, cid) === null) fail("TASK_INVALID_INPUT", `unknown categoryId: ${cid}`);
      task.categoryId = cid;
      changed = true;
    }
    if (args.presetId !== void 0) {
      task.presetId = normPresetId(args.presetId);
      changed = true;
    }
    if (args.parentTaskId !== void 0) {
      const project = findProject(store, task.projectId);
      task.parentTaskId = resolveParentId(project, task.id, args.parentTaskId);
      assertNoUnionCycle(task.id, void 0);
      changed = true;
    }
    if (args.dependsOn !== void 0) {
      const project = findProject(store, task.projectId);
      task.dependsOn = resolveDependsOn(project, task.id, args.dependsOn);
      changed = true;
    }
    return changed;
  }
  function taskUpdate(args) {
    const task = casTask(args);
    if (!applyFieldUpdate(task, args)) {
      fail("TASK_INVALID_INPUT", "nothing to update: pass title/description/priority/categoryId/presetId/parentTaskId/dependsOn");
    }
    touch(task);
    persist();
    return { task: publicTask(task) };
  }
  function taskAcceptance(args) {
    const task = casTask(args);
    const acceptanceBy = normalizeAcceptanceBy(args.acceptanceBy);
    if (acceptanceBy === void 0) {
      fail("TASK_INVALID_INPUT", 'acceptanceBy must be "human" or "planner"');
    }
    task.acceptanceBy = acceptanceBy;
    touch(task);
    addComment(
      task,
      "human:web-client",
      acceptanceBy === "planner" ? "\u9A8C\u6536\u6743\u5DF2\u653E\u6743\u7ED9\u89C4\u5212\u52A9\u624B" : "\u9A8C\u6536\u6743\u5DF2\u6536\u56DE\uFF0C\u6062\u590D\u4EBA\u7C7B\u9A8C\u6536",
      true
    );
    persist();
    return { task: publicTask(task) };
  }
  function taskDelete(args) {
    const task = casTask(args);
    const removedComments = store.comments.filter((c) => c.taskId === task.id).length;
    for (const child of store.tasks) {
      if (child.parentTaskId === task.id) child.parentTaskId = null;
      if (Array.isArray(child.dependsOn) && child.dependsOn.includes(task.id)) {
        const next = child.dependsOn.filter((id) => id !== task.id);
        child.dependsOn = next.length > 0 ? next : null;
      }
    }
    store.tasks = store.tasks.filter((t) => t.id !== task.id);
    store.comments = store.comments.filter((c) => c.taskId !== task.id);
    persist();
    return { deleted: true, id: task.id, identifier: task.identifier, removedComments };
  }
  function categoryCreate(args) {
    const p = findProject(store, str(args.projectId, "projectId", 64));
    const name2 = str(args.name, "name", 40);
    uniqueCatName(p, name2, null);
    const c = makeCat(p, name2);
    persist();
    return { categories: publicCats(p), created: { id: c.id, name: c.name } };
  }
  function categoryRename(args) {
    const p = findProject(store, str(args.projectId, "projectId", 64));
    const name2 = str(args.name, "name", 40);
    const c = findCat(p, str(args.categoryId, "categoryId", 64));
    if (c === null) fail("CATEGORY_NOT_FOUND", `category not found: ${String(args.categoryId)}`);
    uniqueCatName(p, name2, c.id);
    c.name = name2;
    persist();
    return { categories: publicCats(p) };
  }
  function categoryDelete(args) {
    const p = findProject(store, str(args.projectId, "projectId", 64));
    const cid = str(args.categoryId, "categoryId", 64);
    const kept = normCategories(p).filter((c) => c.id !== cid);
    if (kept.length === normCategories(p).length) fail("CATEGORY_NOT_FOUND", `category not found: ${cid}`);
    p.categories = kept;
    const unassigned = store.tasks.filter((t) => t.projectId === p.id && t.categoryId === cid);
    for (const t of unassigned) t.categoryId = null;
    persist();
    return { categories: publicCats(p), unassigned: unassigned.length };
  }
  function humanTransition(args) {
    const task = casTask(args);
    const action = str(args.action, "action", 32);
    const rule = HUMAN_ACTIONS[action];
    if (rule === void 0) fail("TASK_INVALID_INPUT", `unknown human action: ${action}`);
    const cascade = args.cascade === true;
    if (cascade && !CASCADE_ACTIONS.has(action)) {
      fail("TASK_INVALID_INPUT", `cascade is only supported with actions: ${[...CASCADE_ACTIONS].join(" / ")}`);
    }
    if (!rule.from.includes(task.status)) fail("TASK_INVALID_TRANSITION", `${action} is not allowed from ${task.status}`);
    task.status = rule.to;
    if (rule.to !== "in_progress") task.claimedBy = null;
    touch(task);
    const note = optStr(args.reason, "reason", 2e3);
    if (note !== "") addComment(task, "human:web-client", note, true);
    const cascadeMoved = [];
    const skipped = [];
    if (cascade) {
      const label = CASCADE_ACTION_LABELS[action];
      for (const d of descendantsOf(task.id)) {
        if (!rule.from.includes(d.status)) {
          skipped.push({ id: d.id, identifier: d.identifier, title: d.title, status: d.status });
          continue;
        }
        const from = d.status;
        d.status = rule.to;
        if (rule.to !== "in_progress") d.claimedBy = null;
        touch(d);
        addComment(d, "human:web-client", `\u968F\u4E3B\u4EFB\u52A1 ${task.identifier} \u4E00\u952E${label}`, true);
        cascadeMoved.push({ id: d.id, identifier: d.identifier, title: d.title, from, to: d.status });
      }
    }
    persist();
    return { task: publicTask(task), cascade: cascadeMoved, skipped };
  }
  function humanComment(args) {
    const task = casTask(args);
    const body = str(args.body, "body", 2e4);
    addComment(task, "human:web-client", body, false);
    touch(task);
    persist();
    return { task: publicTask(task) };
  }
  function listTasks(args) {
    const project = findProject(store, str(args.project_id, "project_id", 64));
    const statuses = validateStatusFilter(args.statuses);
    const search = typeof args.search === "string" ? args.search.trim().toLowerCase() : "";
    const offset = validateOffset(args.offset);
    let all = store.tasks.filter((t) => t.projectId === project.id);
    if (statuses !== void 0 && statuses.length > 0) {
      all = all.filter((t) => statuses.includes(t.status));
    }
    if (args.category_id !== void 0 && args.category_id !== null && args.category_id !== "") {
      all = all.filter((t) => t.categoryId === args.category_id);
    }
    if (args.parent_id !== void 0 && args.parent_id !== null && args.parent_id !== "") {
      if (args.parent_id === "none") {
        all = all.filter((t) => t.parentTaskId == null);
      } else {
        const parent = findTask(store, String(args.parent_id));
        all = all.filter((t) => t.parentTaskId === parent.id);
      }
    }
    if (search !== "") {
      all = all.filter((t) => `${t.identifier} ${t.title} ${t.description}`.toLowerCase().includes(search));
    }
    return { tasks: all.slice(offset, offset + PAGE_SIZE).map(publicTask), offset, total: all.length, pageSize: PAGE_SIZE };
  }
  function validateStatusFilter(statuses) {
    if (statuses === void 0) return void 0;
    if (!Array.isArray(statuses)) fail("TASK_INVALID_INPUT", "statuses must be an array");
    for (const s of statuses) {
      if (!STATUSES.includes(s)) fail("TASK_INVALID_INPUT", `unknown status: ${String(s)}`);
    }
    return statuses;
  }
  function validateOffset(offset) {
    if (offset === void 0) return 0;
    if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0) {
      fail("TASK_INVALID_INPUT", "offset must be a non-negative integer");
    }
    return offset;
  }
  function taskDetail(args) {
    const task = findTask(store, str(field(args, "taskId", "task_id"), "task_id", 64));
    const comments = store.comments.filter((c) => c.taskId === task.id).map((c) => ({ author: c.author, body: c.body, system: c.system === true, at: c.at }));
    const parent = task.parentTaskId != null ? store.tasks.find((t) => t.id === task.parentTaskId) : void 0;
    const subtasks = subtasksOf(task.id).slice().sort((a, b) => Number(dependencyResolved(a)) - Number(dependencyResolved(b)));
    const dependsOn = dependsOnTasksOf(task.id).slice().sort((a, b) => Number(dependencyResolved(a)) - Number(dependencyResolved(b)));
    return { task: publicTask(task), parent: parent !== void 0 ? relatedView(parent) : null, subtasks: subtasks.map(relatedView), dependsOn: dependsOn.map(relatedView), comments };
  }
  return {
    normCategories,
    findCat,
    publicCats,
    uniqueCatName,
    makeCat,
    resolveCategoryId,
    publicTask,
    touch,
    addComment,
    createTask,
    draftTask,
    draftUpdate,
    taskUpdate,
    taskAcceptance,
    taskDelete,
    categoryCreate,
    categoryRename,
    categoryDelete,
    humanTransition,
    humanComment,
    listTasks,
    taskDetail,
    hasOpenDependencies,
    guardDependencies,
    relatedOf,
    // DSH-47：有效验收人解析（子4 自动触发/子5 徽标的判定入口；纯函数本体导出便于单测）
    effectiveAcceptanceBy: (task) => effectiveAcceptanceBy(store.tasks, task)
  };
}

// src/agent.ts
var UNATTRIBUTED = "agent:unattributed";
function createAgentOps({ store, persist, domain, notifySubmittedForReview, logErr }) {
  function toolActor(exec) {
    const agent = exec?.agent;
    return agent === void 0 || agent === null ? UNATTRIBUTED : String(agent.id);
  }
  function casTask(args) {
    const task = findTask(store, str(field(args, "taskId", "task_id"), "task_id", 64));
    const expected = version(field(args, "expectedVersion", "expected_version"));
    if (task.version !== expected) {
      fail("TASK_STALE_VERSION", `${task.identifier} moved on (current version ${task.version}); reread with taskboard_get and reconcile, do not blind-retry`);
    }
    return task;
  }
  function requireOwnInProgress(task, actor, verb) {
    if (task.status !== "in_progress") {
      fail("TASK_INVALID_TRANSITION", `${verb} requires an in_progress task; ${task.identifier} is ${task.status}`);
    }
    if (task.claimedBy !== actor) {
      fail("TASK_FOREIGN_CLAIM", `${task.identifier} is claimed by ${String(task.claimedBy)}, not by you`);
    }
  }
  function agentClaim(args, exec) {
    const actor = toolActor(exec);
    const task = casTask(args);
    if (task.status !== "todo") fail("TASK_INVALID_TRANSITION", `only todo tasks can be claimed; ${task.identifier} is ${task.status}`);
    if (task.claimedBy !== null) fail("TASK_ALREADY_CLAIMED", `${task.identifier} is already claimed by ${task.claimedBy}`);
    domain.guardDependencies(task, "\u8BA4\u9886");
    task.status = "in_progress";
    task.claimedBy = actor;
    if (actor !== UNATTRIBUTED) task.sessionId = actor;
    domain.touch(task);
    persist();
    return { task: domain.publicTask(task), claim: { taskId: task.id, owner: actor } };
  }
  function agentSubmitReview(args, exec) {
    const actor = toolActor(exec);
    const task = casTask(args);
    const verification = str(args.verification, "verification", 2e4);
    const result = str(field(args, "resultComment", "result_comment"), "result_comment", 2e4);
    requireOwnInProgress(task, actor, "submit_review");
    domain.guardDependencies(task, "\u63D0\u4EA4\u9A8C\u6536");
    task.status = "in_review";
    task.reviewResult = verification;
    task.claimedBy = null;
    domain.addComment(task, actor, result, false);
    domain.touch(task);
    persist();
    if (domain.effectiveAcceptanceBy(task).effective === "planner") {
      try {
        notifySubmittedForReview?.(task);
      } catch (e) {
        logErr?.(`taskboard: review-turn notify failed for ${task.identifier}: ${String(e)}; task stays in_review for human acceptance`);
      }
    }
    return { task: domain.publicTask(task) };
  }
  function agentBlock(args, exec) {
    const actor = toolActor(exec);
    const task = casTask(args);
    const reason = str(args.reason, "reason", 2e3);
    requireOwnInProgress(task, actor, "block");
    task.status = "blocked";
    task.claimedBy = null;
    domain.addComment(task, actor, `Blocked: ${reason}`, true);
    domain.touch(task);
    persist();
    return { task: domain.publicTask(task) };
  }
  function agentRelease(args, exec) {
    const actor = toolActor(exec);
    const task = casTask(args);
    const reason = str(args.reason, "reason", 2e3);
    requireOwnInProgress(task, actor, "release");
    task.status = "todo";
    task.claimedBy = null;
    domain.addComment(task, actor, `Claim released: ${reason}`, true);
    domain.touch(task);
    persist();
    return { task: domain.publicTask(task) };
  }
  function agentComment(args, exec) {
    const actor = toolActor(exec);
    const task = casTask(args);
    const body = str(args.body, "body", 2e4);
    domain.addComment(task, actor, body, false);
    domain.touch(task);
    persist();
    return { task: domain.publicTask(task) };
  }
  function agentPlanAcceptance(args, exec) {
    const actor = toolActor(exec);
    if (!actor.startsWith(CHAT_SESSION_PREFIX)) {
      fail("TASK_FORBIDDEN", "taskboard_plan_acceptance is restricted to AIDO planning assistant sessions");
    }
    const task = casTask(args);
    const checklist = str(args.checklist, "checklist", 2e4);
    const body = `## ${ACCEPTANCE_CHECKLIST_TITLE}

${checklist}`;
    let existing;
    for (const c of store.comments) {
      if (c.taskId === task.id && c.kind === ACCEPTANCE_CHECKLIST_KIND) existing = c;
    }
    let updated = false;
    if (existing !== void 0) {
      existing.body = body;
      existing.author = actor;
      updated = true;
    } else {
      const comment = {
        id: newId("comment"),
        taskId: task.id,
        author: actor,
        body,
        system: false,
        at: (/* @__PURE__ */ new Date()).toISOString(),
        kind: ACCEPTANCE_CHECKLIST_KIND
      };
      store.comments.push(comment);
    }
    domain.touch(task);
    persist();
    return { task: domain.publicTask(task), checklist: { kind: ACCEPTANCE_CHECKLIST_KIND, updated } };
  }
  function agentVerdict(args, exec, verb) {
    const actor = toolActor(exec);
    if (!actor.startsWith(CHAT_SESSION_PREFIX)) {
      fail("TASK_FORBIDDEN", "taskboard_accept / taskboard_return are restricted to AIDO planning assistant sessions");
    }
    const task = casTask(args);
    if (domain.effectiveAcceptanceBy(task).effective !== "planner") {
      fail("TASK_FORBIDDEN", `${task.identifier} \u7684\u9A8C\u6536\u6743\u5728\u4EBA\u7C7B\u624B\u91CC\uFF1A\u8BF7\u4EBA\u7C7B\u5148\u5728\u770B\u677F\u8BE6\u60C5\u653E\u6743\uFF08\u9A8C\u6536\u6743\u653E\u6743\u7ED9\u89C4\u5212\u52A9\u624B\uFF09\uFF0C\u52A9\u624B\u624D\u80FD\u9A8C\u6536\u88C1\u51B3`);
    }
    const comment = str(args.comment, "comment", 2e4);
    if (task.status !== "in_review") {
      fail("TASK_INVALID_TRANSITION", `${verb} requires an in_review task; ${task.identifier} is ${task.status}`);
    }
    task.status = verb === "accept" ? "done" : "todo";
    task.claimedBy = null;
    domain.addComment(task, actor, comment, false);
    domain.touch(task);
    persist();
    return { task: domain.publicTask(task) };
  }
  function agentAccept(args, exec) {
    return agentVerdict(args, exec, "accept");
  }
  function agentReturn(args, exec) {
    return agentVerdict(args, exec, "return");
  }
  return { toolActor, casTask, agentClaim, agentSubmitReview, agentBlock, agentRelease, agentComment, agentPlanAcceptance, agentAccept, agentReturn };
}

// src/rpc.ts
var MAX_BODY = 1024 * 1024;
function guard(loaded, fn) {
  return async (args) => {
    try {
      const a = args !== null && typeof args === "object" ? args : {};
      await loaded;
      return { ok: true, data: await fn(a) };
    } catch (error) {
      const code = error?.code;
      return { ok: false, code: code ?? "TASKBOARD_ERROR", message: messageOf(error) };
    }
  };
}
function isLoopbackHost(hostHeader) {
  const host = hostHeader.replace(/:\d+$/, "");
  return host === "127.0.0.1" || host === "localhost" || host === "[::1]" || host === "::1";
}
function readBody(req, max) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > max) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}
function json(res, status, payload) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}
function createRpcHandler(deps) {
  const { loaded, store, persist, syncWorkspaces, domain, scheduler, presets, sessionView, chat } = deps;
  const rpcMethods = {
    "taskboard.snapshot": () => {
      syncWorkspaces();
      return {
        projects: store.projects.map((p) => ({
          id: p.id,
          key: p.key,
          name: p.name,
          path: p.path || null,
          categories: domain.publicCats(p),
          presetId: p.presetId ?? presets.defaultId
        })),
        tasks: store.tasks.map(domain.publicTask),
        statuses: STATUSES
      };
    },
    // 可选执行模式（agent preset 清单）+ 默认模式；服务缺失时返回空清单（客户端隐藏选择器）
    "taskboard.presets": () => {
      presets.refresh();
      return { presets: presets.list(), defaultId: presets.defaultId };
    },
    // 项目默认执行模式；presetId 空值 = 回落默认（standard）
    "taskboard.project.preset": (a) => {
      const projectId = str(a.projectId, "projectId", 64);
      const project = findProject(store, projectId);
      const wanted = a.presetId === void 0 || a.presetId === null || a.presetId === "" ? presets.defaultId : str(a.presetId, "presetId", 64);
      if (!presets.known(wanted)) fail("TASK_INVALID_INPUT", `unknown presetId: ${wanted}`);
      project.presetId = wanted;
      persist();
      return { projectId: project.id, presetId: wanted };
    },
    "taskboard.task.create": domain.createTask,
    // DSH-30/41：args 原样透传 domain.humanTransition（无字段白名单）——cascade 级联参数自动可达，无需新方法
    "taskboard.task.transition": domain.humanTransition,
    "taskboard.task.comment": domain.humanComment,
    // 详情：叠加 sessionRunning（DSH-15）——详情抽屉据此显示 运行中/已结束
    "taskboard.task": (a) => {
      const data = domain.taskDetail(a);
      const task = data.task;
      const sessionId = typeof task?.sessionId === "string" ? task.sessionId : "";
      data.sessionRunning = sessionId !== "" && sessionView.isLive(sessionId);
      return data;
    },
    "taskboard.task.update": domain.taskUpdate,
    // DSH-47：验收权放权/收回（人类专属；client 专用路由，模型工具刻意不提供——权威分离）
    "taskboard.task.acceptance": domain.taskAcceptance,
    "taskboard.task.delete": domain.taskDelete,
    "taskboard.category.create": domain.categoryCreate,
    "taskboard.category.rename": domain.categoryRename,
    "taskboard.category.delete": domain.categoryDelete,
    // DSH-28：响应携带 maxConcurrent（项目级并发配置），看板并发选择器据此回显
    "taskboard.automation": (a) => {
      const projectId = str(a.projectId, "projectId", 64);
      findProject(store, projectId);
      const config = automationConfigOf(store, projectId);
      return { enabled: config.enabled, maxConcurrent: config.maxConcurrent, active: scheduler.autoActiveCount(projectId), ended: sessionView.recentlyEnded() };
    },
    // DSH-28：maxConcurrent 可选——缺省沿用现值，非法值经 clampMaxConcurrent 拉回 1-8（完全非法回落 1）
    "taskboard.automation.set": (a) => {
      const projectId = str(a.projectId, "projectId", 64);
      findProject(store, projectId);
      const enabled = a.enabled === true;
      const maxConcurrent = a.maxConcurrent === void 0 ? automationConfigOf(store, projectId).maxConcurrent : clampMaxConcurrent(a.maxConcurrent);
      store.automation[projectId] = { enabled, maxConcurrent };
      persist();
      if (enabled) scheduler.autoTick();
      return { enabled, maxConcurrent, active: scheduler.autoActiveCount(projectId), ended: sessionView.recentlyEnded() };
    },
    // DSH-15：会话存在性/运行态/可打开性——详情抽屉「查看会话」点击时先问询
    "taskboard.session.view": (a) => {
      const sessionId = str(a.sessionId, "sessionId", 80);
      return sessionView.sessionInfo(sessionId);
    },
    // DSH-15：已结束会话的内置回放（含核心 session.list 永久过滤的无 cwd 历史会话）
    "taskboard.session.transcript": (a) => {
      const sessionId = str(a.sessionId, "sessionId", 80);
      return sessionView.transcript(sessionId);
    },
    // ---- AIDO 规划助手（聊天面板）：按项目维护会话列表（新建/切换/查看历史） ----
    "chat.status": (a) => {
      findProject(store, str(a.projectId, "projectId", 64));
      return chat.status(a);
    },
    // 新建会话（归档旧活 Agent，feed 保留可回看）
    "chat.new": (a) => {
      findProject(store, str(a.projectId, "projectId", 64));
      return chat.new(a);
    },
    "chat.send": (a) => {
      findProject(store, str(a.projectId, "projectId", 64));
      return chat.send(a);
    },
    "chat.poll": (a) => {
      findProject(store, str(a.projectId, "projectId", 64));
      return chat.poll(a);
    },
    "chat.cancel": (a) => {
      findProject(store, str(a.projectId, "projectId", 64));
      return chat.cancel(a);
    },
    // DSH-45：规划助手模型目录（llm 服务按官方 buildModelCatalog 配方）+ 当前生效选择
    "chat.models": (a) => {
      findProject(store, str(a.projectId, "projectId", 64));
      return chat.models(a);
    },
    // DSH-45：设置/清除项目级规划助手模型选择（provider/model 缺省 = 清除恢复「跟随主机」）
    "chat.setmodel": (a) => {
      findProject(store, str(a.projectId, "projectId", 64));
      return chat.setmodel(a);
    }
  };
  return async function rpcHandler(req, res) {
    if (!isLoopbackHost(String(req.headers.host ?? ""))) {
      return json(res, 403, { ok: false, code: "FORBIDDEN", message: "forbidden" });
    }
    const hostHeader = String(req.headers.host ?? "");
    const origin = req.headers.origin !== void 0 ? String(req.headers.origin) : "";
    if (origin !== "" && origin !== `http://${hostHeader}` && origin !== `https://${hostHeader}`) {
      return json(res, 403, { ok: false, code: "FORBIDDEN", message: "cross-origin refused" });
    }
    if (req.method !== "POST") {
      return json(res, 405, { ok: false, code: "METHOD", message: "POST only" });
    }
    let parsed;
    try {
      parsed = JSON.parse(await readBody(req, MAX_BODY));
    } catch {
      return json(res, 400, { ok: false, code: "BAD_JSON", message: "invalid JSON body" });
    }
    const method = typeof parsed.method === "string" ? parsed.method : "";
    const fn = rpcMethods[method];
    if (fn === void 0) {
      return json(res, 404, { ok: false, code: "NO_METHOD", message: `unknown method: ${method}` });
    }
    return json(res, 200, await guard(loaded, fn)(parsed.args));
  };
}

// src/tools.ts
function toolOutput() {
  return {
    schema: { type: "string" },
    render: (_args, value) => [{ type: "text", text: String(value) }]
  };
}
function staticSpec(def) {
  return {
    name: def.name,
    description: def.description,
    parameters: def.parameters,
    output: toolOutput(),
    timeoutMs: 12e4,
    // 官方展示链（apiproxy viewFor / DSH-20 对话 feed 都读它）；缺省不挂
    ...def.presentCall !== void 0 ? { presentCall: def.presentCall } : {},
    execute: function(args, exec) {
      return Promise.resolve(def.execute.call(this, args ?? {}, exec)).then((value) => JSON.stringify(value));
    }
  };
}
var LIST_TOOL_PARAMETERS = {
  type: "object",
  properties: {
    project_id: { type: "string", description: "Exact project id" },
    statuses: { type: "array", items: { type: "string", enum: STATUSES }, description: "Filter by status" },
    category_id: { type: "string", description: "Filter by category id" },
    parent_id: { type: "string", description: "Filter by parent task id or identifier (subtasks of that task); the literal 'none' lists top-level tasks only" },
    search: { type: "string", description: "Substring search over id/title/description" },
    offset: { type: "integer", description: "Page offset" }
  },
  required: ["project_id"],
  additionalProperties: true
};
var CAS_PARAMETERS = {
  type: "object",
  properties: {
    task_id: { type: "string", description: "Opaque task id" },
    expected_version: { type: "integer", description: "Exact current version from taskboard_get" }
  },
  required: ["task_id", "expected_version"],
  additionalProperties: true
};
var CAS_WITH_REASON_PARAMETERS = {
  type: "object",
  properties: {
    task_id: { type: "string", description: "Opaque task id" },
    expected_version: { type: "integer", description: "Exact current version" },
    reason: { type: "string", description: "Concrete reason in Markdown (shown as a board comment)" }
  },
  required: ["task_id", "expected_version", "reason"],
  additionalProperties: true
};
function taskToolView(args, verb) {
  const id = typeof args.task_id === "string" && args.task_id !== "" ? ` ${args.task_id}` : "";
  return { card: "generic", kind: "taskboard", title: `${verb}${id}` };
}
function buildToolDefs(domain, agentOps) {
  return [
    {
      name: "taskboard_list",
      description: "List bounded current tasks for one exact project_id. Read before selecting or mutating work. Each task reports parentTaskId plus dependency progress: subtaskTotal/subtaskDone/subtaskOpen (parent/child) and dependsOn/dependsOnOpen (explicit serial predecessors, DSH-29); any open count > 0 = blocked by unfinished dependencies \u2014 execute dependencies first. The result reports the matching total; pass offset to read past one page.",
      parameters: LIST_TOOL_PARAMETERS,
      presentCall: (args) => taskToolView(args, "\u67E5\u770B\u4EFB\u52A1\u5217\u8868"),
      execute: (args) => domain.listTasks(args)
    },
    {
      name: "taskboard_get",
      description: "Read the current task, its exact optimistic version, description, claim owner, parent/subtask links (parent = the task this one is linked under; subtasks = tasks linked under it), dependsOn predecessors (explicit serial chain), and comments before any write. subtaskTotal/subtaskDone/subtaskOpen report subtask dependency progress and dependsOnOpen the unresolved predecessors: any of them > 0 means unfinished dependencies block this task \u2014 execute dependencies first.",
      parameters: {
        type: "object",
        properties: { task_id: { type: "string", description: "Opaque task id or identifier" } },
        required: ["task_id"],
        additionalProperties: true
      },
      presentCall: (args) => taskToolView(args, "\u67E5\u770B\u4EFB\u52A1"),
      execute: (args) => domain.taskDetail(args)
    },
    {
      name: "taskboard_draft",
      description: 'Draft a new planning task on this board; it is created directly in backlog and will NOT be dispatched until a human approves it (approve: backlog \u2192 todo is human-only). Use this to turn a discussed plan into a concrete task. The description must be self-contained: workers cannot see this conversation \u2014 write background, goal, files/modules involved, constraints, and acceptance criteria. Use depends_on to orchestrate: omit it = parallel with other tasks (subject to the project maxConcurrent cap); declare it = serial chain (this task is dispatched only after every predecessor is done/canceled). Capacity rule (DSH-39): before drafting a parallel task group, compare its size with the project maxConcurrent from the injected board context (\u81EA\u52A8\u6D3E\u5DE5\u5BB9\u91CF line); when parallel tasks M exceed the cap N, the main task description MUST begin with "\u26A0 \u5F53\u524D\u9879\u76EE\u5E76\u53D1\u4E0A\u9650 N < \u5E76\u884C\u4EFB\u52A1\u6570 M\uFF0C\u8BF7\u4EBA\u7C7B\u5148\u5728\u770B\u677F\u300C\u5E76\u884C N\u300D\u9009\u62E9\u5668\u8C03\u9AD8\uFF0C\u5426\u5219\u5C06\u9010\u4E2A\u6267\u884C" (replace N/M with the real numbers); serial chains via depends_on dispatch one-by-one by dependency and need no such warning.',
      parameters: {
        type: "object",
        properties: {
          project_id: { type: "string", description: "Exact project id" },
          title: { type: "string", description: "One-line, deliverable-oriented title" },
          description: { type: "string", description: "Self-contained description (background/goal/files/constraints/acceptance criteria) in Markdown" },
          priority: { type: "string", enum: PRIORITIES, description: "Defaults to medium" },
          category_id: { type: "string", description: "Existing category id to attach" },
          new_category: { type: "string", description: "Category name to use-or-create (wins over category_id)" },
          parent_task_id: { type: "string", description: "Parent task id/identifier to link under (same project; subtasks are dispatch dependencies)" },
          depends_on: { type: "array", items: { type: "string" }, description: "Predecessor task ids/identifiers (same project; serial chain \u2014 omit = parallel dispatch under the project concurrency cap, declare = dispatched only after every predecessor is done/canceled)" }
        },
        required: ["project_id", "title"],
        additionalProperties: true
      },
      presentCall: (args) => ({ card: "generic", kind: "taskboard", title: `\u8D77\u8349\u4EFB\u52A1: ${typeof args.title === "string" ? args.title : ""}` }),
      execute: (args) => domain.draftTask({
        projectId: args.project_id,
        title: args.title,
        ...args.description === void 0 ? {} : { description: args.description },
        ...args.priority === void 0 ? {} : { priority: args.priority },
        ...args.category_id === void 0 ? {} : { categoryId: args.category_id },
        ...args.new_category === void 0 ? {} : { newCategory: args.new_category },
        ...args.parent_task_id === void 0 ? {} : { parentTaskId: args.parent_task_id },
        ...args.depends_on === void 0 ? {} : { dependsOn: args.depends_on }
      })
    },
    {
      name: "taskboard_draft_update",
      description: "Edit a draft that is still in backlog (CAS: pass the exact current version from taskboard_get). Only backlog drafts are editable by this tool \u2014 once a human approves the task into todo, further changes belong to the human board and the worker flow. Pass only the fields to change. depends_on rewrites the whole predecessor list (pass [] to clear all predecessors; add/remove entries to re-orchestrate serial vs parallel before approval). When re-orchestration turns a group parallel, re-apply the capacity warning rule from taskboard_draft (parallel tasks M > project maxConcurrent N \u21D2 \u26A0 warning at the top of the main task description).",
      parameters: {
        type: "object",
        properties: {
          task_id: { type: "string", description: "Opaque task id" },
          expected_version: { type: "integer", description: "Exact current version from taskboard_get" },
          title: { type: "string", description: "New title" },
          description: { type: "string", description: "Replacement description in Markdown" },
          priority: { type: "string", enum: PRIORITIES },
          category_id: { type: "string", description: "Category id to attach (empty clears)" },
          new_category: { type: "string", description: "Category name to use-or-create (wins over category_id)" },
          parent_task_id: { type: "string", description: "Parent task id/identifier (empty clears the link)" },
          depends_on: { type: "array", items: { type: "string" }, description: "Full replacement predecessor list (task ids/identifiers); [] clears all predecessors \u2014 declare = serial chain, omit key = unchanged" }
        },
        required: ["task_id", "expected_version"],
        additionalProperties: true
      },
      presentCall: (args) => taskToolView(args, "\u66F4\u65B0\u8349\u7A3F"),
      execute: (args) => domain.draftUpdate({
        taskId: args.task_id,
        version: args.expected_version,
        ...args.title === void 0 ? {} : { title: args.title },
        ...args.description === void 0 ? {} : { description: args.description },
        ...args.priority === void 0 ? {} : { priority: args.priority },
        ...args.category_id === void 0 ? {} : { categoryId: args.category_id },
        ...args.new_category === void 0 ? {} : { newCategory: args.new_category },
        ...args.parent_task_id === void 0 ? {} : { parentTaskId: args.parent_task_id },
        ...args.depends_on === void 0 ? {} : { dependsOn: args.depends_on }
      })
    },
    {
      name: "taskboard_plan_acceptance",
      description: "Create or replace the acceptance checklist comment (\u300C\u{1F4CB} \u9A8C\u6536\u6E05\u5355\u300D) on one task \u2014 upsert semantics: a task keeps exactly one checklist comment (internal kind: acceptance-checklist); calling again replaces its body in place instead of appending. Planning-assistant sessions only; worker sessions are rejected with TASK_FORBIDDEN. The checklist MUST have three fixed sections: a) \u6700\u7EC8\u4EA7\u7269\u60F3\u8C61 \u2014 what the user will see and how they will use it once the work is done; b) \u5206\u6B65\u9A8C\u6536\u6D41\u7A0B \u2014 per step: the operation/command to run, the expected result, and the checkpoint to watch; c) \u5206\u5DE5 \u2014 which steps the planning assistant can verify itself (read-only checks, code reading, build/static checks) and which steps require the human (real device, visual inspection, accounts, production environment). Drafting rule (DSH-49): right after taskboard_draft creates a main task (one that will spawn subtasks and needs final acceptance), immediately call this tool on it with the checklist; update it during execution as the single carrier of acceptance progress; review verdicts are judged against the latest checklist.",
      parameters: {
        type: "object",
        properties: {
          task_id: { type: "string", description: "Opaque task id" },
          expected_version: { type: "integer", description: "Exact current version" },
          checklist: { type: "string", description: "Checklist body in Markdown with the three fixed sections (\u6700\u7EC8\u4EA7\u7269\u60F3\u8C61 / \u5206\u6B65\u9A8C\u6536\u6D41\u7A0B / \u5206\u5DE5); rendered under the fixed heading \u300C\u{1F4CB} \u9A8C\u6536\u6E05\u5355\u300D" }
        },
        required: ["task_id", "expected_version", "checklist"],
        additionalProperties: true
      },
      presentCall: (args) => taskToolView(args, "\u5199\u9A8C\u6536\u6E05\u5355"),
      execute: (args, exec) => agentOps.agentPlanAcceptance(args, exec)
    },
    {
      name: "taskboard_accept",
      description: "Acceptance verdict (DSH-48): pass one in_review task \u2192 done, judged as the delegated acceptance authority. Planning-assistant sessions only, and only for tasks whose effectiveAcceptanceBy resolves to planner (human-delegated); otherwise TASK_FORBIDDEN \u2014 if rejected for missing delegation, tell the human to delegate acceptance on the task detail panel first (\u653E\u6743\u7ED9\u89C4\u5212\u52A9\u624B\u9A8C\u6536). Verify BEFORE accepting: walk the latest \u300C\u{1F4CB} \u9A8C\u6536\u6E05\u5355\u300D comment item by item and only accept when every assistant-verifiable step passes. comment is REQUIRED Markdown = the verdict evidence: per-checklist-item conclusions plus cited evidence (commands + outcomes); the comment is posted as a normal comment under your session identity. CAS: pass the exact current version from taskboard_get (stale \u2192 TASK_STALE_VERSION). Per-task only \u2014 no cascade parameter and no batch acceptance; the parent task wrap-up stays with the human. Rejected calls change nothing.",
      parameters: {
        type: "object",
        properties: {
          task_id: { type: "string", description: "Opaque task id" },
          expected_version: { type: "integer", description: "Exact current version from taskboard_get" },
          comment: { type: "string", description: "Required verdict evidence in Markdown: per-checklist-item conclusions + cited evidence (commands/outcomes), posted as a normal comment" }
        },
        required: ["task_id", "expected_version", "comment"],
        additionalProperties: true
      },
      presentCall: (args) => taskToolView(args, "\u9A8C\u6536\u901A\u8FC7"),
      execute: (args, exec) => agentOps.agentAccept(args, exec)
    },
    {
      name: "taskboard_return",
      description: "Acceptance verdict (DSH-48): return one in_review task \u2192 todo for rework, judged as the delegated acceptance authority. Planning-assistant sessions only, and only for tasks whose effectiveAcceptanceBy resolves to planner (human-delegated); otherwise TASK_FORBIDDEN \u2014 if rejected for missing delegation, tell the human to delegate acceptance on the task detail panel first (\u653E\u6743\u7ED9\u89C4\u5212\u52A9\u624B\u9A8C\u6536). comment is REQUIRED Markdown = the concrete defects: which checklist step failed and expected vs actual, so the worker can rework without guessing; the comment is posted as a normal comment under your session identity. CAS: pass the exact current version from taskboard_get (stale \u2192 TASK_STALE_VERSION). After a return the task goes back to todo and the existing auto-dispatch scheduler resumes it (rework continues in the recorded worker session); no cascade parameter \u2014 judge tasks one by one, the parent task wrap-up stays with the human. Rejected calls change nothing.",
      parameters: {
        type: "object",
        properties: {
          task_id: { type: "string", description: "Opaque task id" },
          expected_version: { type: "integer", description: "Exact current version from taskboard_get" },
          comment: { type: "string", description: "Required defect report in Markdown: which checklist step failed, expected vs actual, posted as a normal comment" }
        },
        required: ["task_id", "expected_version", "comment"],
        additionalProperties: true
      },
      presentCall: (args) => taskToolView(args, "\u9A8C\u6536\u6253\u56DE"),
      execute: (args, exec) => agentOps.agentReturn(args, exec)
    },
    {
      name: "taskboard_claim",
      description: "Atomically claim one eligible todo task after reading it. Pass the exact current version. Claim admission rechecks status and exclusive ownership against that version, and refuses with TASK_BLOCKED_BY_SUBTASKS while the task still has unfinished subtasks or unresolved dependsOn predecessors \u2014 dependencies first (done/canceled releases them).",
      parameters: CAS_PARAMETERS,
      presentCall: (args) => taskToolView(args, "\u8BA4\u9886\u4EFB\u52A1"),
      execute: (args, exec) => agentOps.agentClaim(args, exec)
    },
    {
      name: "taskboard_comment",
      description: "Append a durable comment after rereading the task. Pass its exact current version; the write increments that version. The body MUST be written in Markdown (the board renders it): structure status updates with headings, bullet lists, bold, tables, and fenced code blocks instead of plain-text walls of text.",
      parameters: {
        type: "object",
        properties: {
          task_id: { type: "string", description: "Opaque task id" },
          expected_version: { type: "integer", description: "Exact current version" },
          body: { type: "string", description: "Comment body in Markdown (headings/lists/bold/code fences); rendered as Markdown on the board" }
        },
        required: ["task_id", "expected_version", "body"],
        additionalProperties: true
      },
      presentCall: (args) => taskToolView(args, "\u8BC4\u8BBA\u4EFB\u52A1"),
      execute: (args, exec) => agentOps.agentComment(args, exec)
    },
    {
      name: "taskboard_submit_review",
      description: "Submit the in_progress task you own for human review, only after verified work. Requires verification evidence, a result comment, and the exact current version. Refuses with TASK_BLOCKED_BY_SUBTASKS while unfinished subtask or dependsOn-predecessor dependencies remain \u2014 resolve them first. This never accepts the task as done; only a human may accept. Write verification and result_comment in Markdown (the board renders Markdown): summarize what changed, how it was verified (commands + outcomes), files touched, and follow-up risks, using headings and bullet lists.",
      parameters: {
        type: "object",
        properties: {
          task_id: { type: "string", description: "Opaque task id" },
          expected_version: { type: "integer", description: "Exact current version" },
          verification: { type: "string", description: "Verification evidence in Markdown: steps run, commands + outcomes, files changed (headings/lists/code fences)" },
          result_comment: { type: "string", description: "Concise note for the human reviewer, in Markdown" }
        },
        required: ["task_id", "expected_version", "verification", "result_comment"],
        additionalProperties: true
      },
      presentCall: (args) => taskToolView(args, "\u63D0\u4EA4\u9A8C\u6536"),
      execute: (args, exec) => agentOps.agentSubmitReview(args, exec)
    },
    {
      name: "taskboard_block",
      description: "Block the in_progress task this session owns, with a concrete non-empty reason and the exact current version. A task you have not claimed can only be changed by a human.",
      parameters: CAS_WITH_REASON_PARAMETERS,
      presentCall: (args) => taskToolView(args, "\u963B\u585E\u4EFB\u52A1"),
      execute: (args, exec) => agentOps.agentBlock(args, exec)
    },
    {
      name: "taskboard_release_claim",
      description: "Release only your own in_progress claim, recording a reason. Read the task first and pass its exact current version.",
      parameters: CAS_WITH_REASON_PARAMETERS,
      presentCall: (args) => taskToolView(args, "\u91CA\u653E\u8BA4\u9886"),
      execute: (args, exec) => agentOps.agentRelease(args, exec)
    }
  ];
}
function registerTools(g, defs) {
  for (const def of defs) {
    g.effect(() => g.tools.register(staticSpec(def)), `taskboard: tool ${def.name}`);
  }
}

// src/auto.ts
function buildNudge(task) {
  return `\u4F60\u7684\u56DE\u5408\u7ED3\u675F\u4E86\uFF0C\u4F46\u4EFB\u52A1 ${task.identifier} \u4ECD\u662F in_progress \u4E14\u672A\u63D0\u4EA4\u9A8C\u6536\u3002\u8BF7\u7ACB\u5373\uFF1A\u5148 taskboard_get \u786E\u8BA4\u5F53\u524D\u7248\u672C\u4E0E\u4F60\u7684\u5DE5\u4F5C\u6210\u679C\uFF0C\u7136\u540E taskboard_submit_review\uFF08\u9644 verification \u4E0E result_comment\uFF09\uFF1B\u82E5\u786E\u5B9E\u65E0\u6CD5\u5B8C\u6210\u5219 taskboard_block \u9644\u539F\u56E0\u3002\u8FD9\u662F\u6700\u540E\u4E00\u6B65\uFF0C\u4E0D\u8981\u505A\u5176\u4ED6\u4E8B\u3002`;
}
var TASK_STATUS_TAGS = {
  backlog: "\u5F85\u6279\u51C6",
  todo: "\u5F85\u8BA4\u9886",
  in_progress: "\u8FDB\u884C\u4E2D",
  in_review: "\u5F85\u9A8C\u6536",
  blocked: "\u53D7\u963B",
  done: "\u5DF2\u5B8C\u6210",
  canceled: "\u5DF2\u53D6\u6D88"
};
function buildLinksSection(links) {
  const lines = [];
  if (links.parent !== null) {
    lines.push(`- \u4E3B\u4EFB\u52A1: ${links.parent.identifier} ${links.parent.title}\uFF08\u672C\u4EFB\u52A1\u662F\u5B83\u7684\u5B50\u4EFB\u52A1\uFF1B\u5B8C\u6210\u672C\u4EFB\u52A1\u5E76\u63D0\u4EA4\u9A8C\u6536\u5373\u53EF\uFF0C\u4E3B\u4EFB\u52A1\u7531\u4EBA\u7C7B\u7EDF\u7B79\uFF09`);
  }
  if (links.subtasks.length > 0) {
    const rendered = links.subtasks.map((s) => `${s.identifier}\uFF3B${TASK_STATUS_TAGS[s.status] ?? s.status}\uFF3D`).join("\u3001");
    lines.push(`- \u5B50\u4EFB\u52A1\uFF08\u4F9D\u8D56\u9879\uFF0C\u5171 ${links.subtasks.length} \u4E2A\uFF09: ${rendered}`);
    lines.push("- \u5B50\u4EFB\u52A1\u662F\u672C\u4EFB\u52A1\u7684\u4F9D\u8D56\u9879\uFF0C\u5FC5\u987B\u5148\u5B8C\u6210\u5168\u90E8\u5B50\u4EFB\u52A1\u518D\u6536\u5C3E\u672C\u4EFB\u52A1\uFF1B\u82E5\u53D1\u73B0\u4ECD\u6709\u672A\u5B8C\u6210\u7684\u4F9D\u8D56\u5B50\u4EFB\u52A1\uFF0C\u5148\u5B8C\u6210\u5B83\u4EEC\uFF0C\u786E\u5B9E\u65E0\u6CD5\u5B8C\u6210\u65F6 taskboard_block \u8BF4\u660E\u3002");
  }
  if (links.dependsOn !== void 0 && links.dependsOn.length > 0) {
    const rendered = links.dependsOn.map((d) => `${d.identifier}\uFF3B${TASK_STATUS_TAGS[d.status] ?? d.status}\uFF3D`).join("\u3001");
    lines.push(`- \u524D\u7F6E\u4F9D\u8D56\uFF08\u4E32\u884C\u524D\u7F6E\uFF0C\u5171 ${links.dependsOn.length} \u4E2A\uFF09: ${rendered}`);
    lines.push("- \u524D\u7F6E\u4F9D\u8D56\u662F\u672C\u4EFB\u52A1\u7684\u4E32\u884C\u524D\u7F6E\uFF08\u5148\u505A\u524D\u7F6E\uFF0C\u540E\u505A\u672C\u4EFB\u52A1\uFF09\uFF1B\u82E5\u53D1\u73B0\u4ECD\u6709\u672A\u5B8C\u6210\u7684\u524D\u7F6E\u4F9D\u8D56\uFF0C\u5148\u5B8C\u6210\u5B83\u4EEC\uFF0C\u786E\u5B9E\u65E0\u6CD5\u5B8C\u6210\u65F6 taskboard_block \u8BF4\u660E\u3002");
  }
  return lines;
}
var WORKER_NOTES = [
  "\u6CE8\u610F\uFF1A",
  "- \u4F60\u7684\u56DE\u5408\u7ED3\u675F\u524D\u5FC5\u987B\u5DF2\u8C03\u7528 taskboard_submit_review \u6216 taskboard_block \u4E4B\u4E00\uFF0C\u8FD9\u662F\u786C\u6027\u8981\u6C42\u3002",
  "- \u6587\u4EF6\u5199\u5165\u7B49\u526F\u4F5C\u7528\u5FC5\u987B\u771F\u6B63\u6267\u884C\u5B8C\u6210\u540E\u518D\u62A5\u544A\uFF0C\u7981\u6B62\u5148\u62A5\u544A\u540E\u6267\u884C\u3002",
  "- \u53EA\u6709\u4EBA\u7C7B\u80FD\u5728\u770B\u677F\u4E0A\u9A8C\u6536\uFF0C\u4EFB\u52A1\u4E0D\u4F1A\u88AB\u4F60\u7F6E\u4E3A done\uFF1B\u4E0D\u8981\u4FEE\u6539\u4EFB\u52A1\u6807\u9898\u4E0E\u63CF\u8FF0\uFF1B\u4E0D\u8981\u8BA4\u9886\u5176\u4ED6\u4EFB\u52A1\u3002",
  "- \u8BC4\u8BBA\u3001verification\u3001result_comment \u4E00\u5F8B\u7528 Markdown \u4E66\u5199\uFF08\u770B\u677F\u6309 Markdown \u6E32\u67D3\uFF09\uFF1A",
  "  \u7528\u5C0F\u6807\u9898/\u5217\u8868/\u7C97\u4F53/\u8868\u683C\u7EC4\u7EC7\u5185\u5BB9\uFF0C\u547D\u4EE4\u4E0E\u8F93\u51FA\u653E\u8FDB\u4EE3\u7801\u5757\uFF1B\u7981\u6B62\u7EAF\u6587\u672C\u5927\u6BB5\u843D\u7CCA\u6210\u4E00\u56E2\u3002"
];
function buildInstruction(task, cwd, links) {
  const body = [
    `\u4F60\u662F AIDO \u81EA\u52A8\u5316 Worker\uFF0C\u72EC\u7ACB\u5B8C\u6210\u4E0B\u9762\u8FD9\u4E2A\u4EFB\u52A1\u3002\u5DE5\u4F5C\u76EE\u5F55\u662F ${cwd}\uFF0C\u8BF7\u5728\u8BE5\u76EE\u5F55\u5185\u5B8C\u6210\u6240\u6709\u6587\u4EF6\u64CD\u4F5C\u3002`,
    "",
    `\u4EFB\u52A1\u7F16\u53F7: ${task.identifier}`,
    `task_id\uFF08\u8BA4\u9886\u4E0E\u63D0\u4EA4\u5FC5\u987B\u7528\u8FD9\u4E2A opaque id\uFF09: ${task.id}`,
    `\u5F53\u524D\u7248\u672C: ${task.version}`,
    `\u6807\u9898: ${task.title}`,
    "\u63CF\u8FF0:",
    task.description === "" ? "\uFF08\u65E0\u63CF\u8FF0\uFF09" : task.description,
    "",
    "\u6267\u884C\u89C4\u5219\uFF1A",
    "1. \u5148\u8C03\u7528 taskboard_claim \u8BA4\u9886\uFF08task_id \u7528\u4E0A\u9762\u7684 opaque id\uFF0Cexpected_version \u7528\u4E0A\u9762\u7684\u5F53\u524D\u7248\u672C\uFF09\u3002",
    "2. \u6309\u300C\u63CF\u8FF0\u300D\u5B9E\u9645\u5B8C\u6210\u5DE5\u4F5C\u3002\u4F60\u53EF\u4EE5\u4F7F\u7528 bash\u3001read\u3001write\u3001edit \u7B49\u5168\u90E8\u5DE5\u5177\u3002",
    "3. \u5B8C\u6210\u5E76\u81EA\u68C0\u540E\uFF0C\u8C03\u7528 taskboard_submit_review \u63D0\u4EA4\u9A8C\u6536\uFF0C\u5FC5\u987B\u9644 verification\uFF08\u9A8C\u8BC1\u8BC1\u636E\uFF09\u4E0E result_comment\uFF08\u7ED9\u4EBA\u7C7B\u7684\u7B80\u6D01\u8BF4\u660E\uFF09\u3002",
    "4. \u65E0\u6CD5\u5B8C\u6210\u65F6\u8C03\u7528 taskboard_block \u9644\u4E0A\u539F\u56E0\u963B\u585E\u3002",
    "",
    ...WORKER_NOTES
  ];
  if (links !== void 0) {
    const linkLines = buildLinksSection(links);
    if (linkLines.length > 0) body.push("", "\u5173\u8054\u4E0A\u4E0B\u6587\uFF1A", ...linkLines);
  }
  return body.join("\n");
}
var REWORK_FEEDBACK_LIMIT = 10;
var REWORK_LIVE_DEFER_MS = 10 * 6e4;
var LIVE_SESSION_ERROR_RE = /while it is live/i;
var REWORK_FALLBACK_AUTHOR = "taskboard:auto-rework";
function collectReviewFeedback(taskComments, sessionId) {
  let lastOwn = -1;
  if (sessionId !== null && sessionId !== "") {
    for (let i = 0; i < taskComments.length; i++) {
      if (taskComments[i].author === sessionId) lastOwn = i;
    }
  }
  const window = lastOwn >= 0 ? taskComments.slice(lastOwn + 1) : taskComments.filter((c) => c.author === "human:web-client");
  return window.filter((c) => c.body.trim() !== "").slice(-REWORK_FEEDBACK_LIMIT);
}
function buildReworkInstruction(task, cwd, feedback, links) {
  const body = [
    `\u4F60\u6B64\u524D\u5728\u672C\u4F1A\u8BDD\u6267\u884C\u8FC7\u4EFB\u52A1 ${task.identifier}\u300C${task.title}\u300D\u5E76\u63D0\u4EA4\u4E86\u9A8C\u6536\uFF0C\u4EBA\u7C7B\u9A8C\u6536\u540E\u628A\u5B83\u6253\u56DE\u5F85\u8BA4\u9886\u3002\u8BF7\u76F4\u63A5\u5728\u672C\u4F1A\u8BDD\u7EE7\u7EED\u8FD4\u5DE5\uFF1A\u4F60\u4E4B\u524D\u8BFB\u8FC7\u7684\u6587\u4EF6\u3001\u5DF2\u505A\u7684\u4FEE\u6539\u548C\u7ED3\u8BBA\u90FD\u8FD8\u5728\u4E0A\u4E0B\u6587\u91CC\uFF0C\u4F18\u5148\u589E\u91CF\u590D\u7528\uFF0C\u4E0D\u8981\u91CD\u65B0\u8BFB\u53D6\u5927\u91CF\u6587\u4EF6\u6216\u4ECE\u5934\u518D\u505A\u4E00\u904D\u3002`,
    "",
    `\u4EFB\u52A1\u7F16\u53F7: ${task.identifier}`,
    `task_id\uFF08\u8BA4\u9886\u4E0E\u63D0\u4EA4\u5FC5\u987B\u7528\u8FD9\u4E2A opaque id\uFF09: ${task.id}`,
    `\u5F53\u524D\u7248\u672C: ${task.version}`,
    `\u5DE5\u4F5C\u76EE\u5F55: ${cwd}`,
    "",
    feedback.length > 0 ? "\u4EBA\u7C7B\u9A8C\u6536\u53CD\u9988\uFF08\u6253\u56DE\u76F8\u5173\u8BC4\u8BBA\uFF0C\u6309\u65F6\u95F4\u6B63\u5E8F\uFF09:" : "\u4EBA\u7C7B\u9A8C\u6536\u53CD\u9988: \u672C\u6B21\u6253\u56DE\u6CA1\u6709\u9644\u5E26\u8BC4\u8BBA\uFF1B\u8BF7\u5148 taskboard_get \u8BFB\u53D6\u4EFB\u52A1\u8BE6\u60C5\u4E0E\u5168\u90E8\u8BC4\u8BBA\uFF0C\u7ED3\u5408\u81EA\u5DF1\u4E0A\u4E00\u8F6E\u7684\u5DE5\u4F5C\u81EA\u67E5\u95EE\u9898\u3002",
    ...feedback.map((c) => `- [${c.author}]${c.system === true ? "\uFF08\u7CFB\u7EDF\uFF09" : ""} ${c.body}`),
    "",
    "\u6267\u884C\u89C4\u5219\uFF1A",
    "1. \u5148 taskboard_get \u786E\u8BA4\u4EFB\u52A1\u5F53\u524D\u72B6\u6001\u4E0E\u7248\u672C\uFF08\u4EBA\u7C7B\u53EF\u80FD\u6539\u8FC7\u63CF\u8FF0\uFF09\uFF0C\u518D\u8C03\u7528 taskboard_claim \u8BA4\u9886\uFF08task_id \u7528\u4E0A\u9762\u7684 opaque id\uFF0Cexpected_version \u7528\u4E0A\u9762\u7684\u5F53\u524D\u7248\u672C\uFF09\u3002",
    "2. \u6309\u9A8C\u6536\u53CD\u9988\u589E\u91CF\u8FD4\u5DE5\uFF0C\u4F18\u5148\u590D\u7528\u672C\u4F1A\u8BDD\u4E0A\u4E0B\u6587\u91CC\u5DF2\u6709\u7684\u4FE1\u606F\u4E0E\u5DF2\u5B8C\u6210\u7684\u5DE5\u4F5C\uFF0C\u4E0D\u8981\u91CD\u8BFB\u5927\u91CF\u6587\u4EF6\u3002",
    "3. \u5B8C\u6210\u5E76\u81EA\u68C0\u540E\uFF0C\u8C03\u7528 taskboard_submit_review \u63D0\u4EA4\u9A8C\u6536\uFF0C\u5FC5\u987B\u9644 verification\uFF08\u9A8C\u8BC1\u8BC1\u636E\uFF09\u4E0E result_comment\uFF08\u7ED9\u4EBA\u7C7B\u7684\u7B80\u6D01\u8BF4\u660E\uFF09\u3002",
    "4. \u65E0\u6CD5\u5B8C\u6210\u65F6\u8C03\u7528 taskboard_block \u9644\u4E0A\u539F\u56E0\u963B\u585E\u3002",
    "",
    ...WORKER_NOTES
  ];
  if (links !== void 0) {
    const linkLines = buildLinksSection(links);
    if (linkLines.length > 0) body.push("", "\u5173\u8054\u4E0A\u4E0B\u6587\uFF1A", ...linkLines);
  }
  return body.join("\n");
}
function readModelSelection(g) {
  const sel = g.agentDefaultModel?.currentSelection() ?? void 0;
  if (sel === void 0 || sel === null) return void 0;
  const provider = typeof sel.provider === "string" ? sel.provider.trim() : "";
  const model = typeof sel.model === "string" ? sel.model.trim() : "";
  if (provider === "" || model === "") return void 0;
  const out = { provider, model };
  if (typeof sel.reasoningEffort === "string" && sel.reasoningEffort.trim() !== "") out.reasoningEffort = sel.reasoningEffort;
  return out;
}
function installModelSelection(agentCtx, ref) {
  agentCtx.on("system-prompt/assemble", (...args) => {
    const next = args[2];
    const selected = ref.current;
    return next().then((assembled) => {
      ref.assembled = selected;
      if (selected === void 0) return assembled;
      const vars = { ...assembled.variables, provider: selected.provider, model: selected.model };
      return { ...assembled, variables: vars };
    });
  });
  agentCtx.on("agent/request", (...args) => {
    const next = args[1];
    return next().then((resolved) => {
      const selected = ref.assembled;
      if (selected === void 0) return resolved;
      const out = { ...resolved };
      delete out.reasoningEffort;
      out.provider = selected.provider;
      out.model = selected.model;
      if (selected.reasoningEffort !== void 0) out.reasoningEffort = selected.reasoningEffort;
      return out;
    });
  });
}
function pickAutoEligibleTask(projectId, tasks, hasOpenDependencies, isDeferred, limit = 1) {
  const eligible = tasks.filter((t) => t.projectId === projectId && t.status === "todo" && t.claimedBy === null && !hasOpenDependencies(t.id) && (isDeferred === void 0 || !isDeferred(t)));
  eligible.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return eligible.slice(0, Math.max(1, limit));
}
function createScheduler(deps) {
  const { g, log, logErr, store, syncWorkspaces, projectPath, presets, linker, sessionView, persist, hasOpenDependencies, relatedOf } = deps;
  const liveDeferMs = deps.liveDeferMs ?? REWORK_LIVE_DEFER_MS;
  const addComment = deps.addComment;
  const autoHandles = /* @__PURE__ */ new Map();
  const autoPending = /* @__PURE__ */ new Set();
  const reworkLiveDefers = /* @__PURE__ */ new Map();
  const agentsService = g.agents;
  const presetsService = g.agentPresets;
  function currentModelSelection() {
    return readModelSelection(g);
  }
  function autoActiveCount(projectId) {
    return store.tasks.filter(
      (t) => t.projectId === projectId && t.status === "in_progress" && t.claimedBy !== null && t.claimedBy.startsWith(AUTO_CLAIM_PREFIX)
    ).length;
  }
  function autoEligibleTasks(projectId, limit) {
    return pickAutoEligibleTask(projectId, store.tasks, hasOpenDependencies, reworkWaitsForLive, limit);
  }
  function reworkWaitsForLive(task) {
    const first = reworkLiveDefers.get(task.id);
    if (first === void 0 || Date.now() - first >= liveDeferMs) return false;
    const reworkId = reworkSessionIdOf(task);
    if (reworkId === "") return false;
    if (agentsService === void 0 || agentsService.get?.(reworkId) !== void 0) return false;
    return sessionView.isLive(reworkId);
  }
  function deferReworkOnLive(task, reworkId) {
    const now = Date.now();
    const first = reworkLiveDefers.get(task.id);
    if (first === void 0) {
      reworkLiveDefers.set(task.id, now);
      log(`taskboard: rework target session ${reworkId} of ${task.identifier} is live (opened in UI?); deferring rework dispatch up to ${Math.round(liveDeferMs / 1e3)}s`);
      return true;
    }
    if (now - first < liveDeferMs) return true;
    reworkLiveDefers.delete(task.id);
    logErr(`taskboard: rework target ${reworkId} of ${task.identifier} still live after ${Math.round(liveDeferMs / 1e3)}s grace; falling back to fresh session`);
    if (addComment !== void 0) {
      try {
        addComment(task, REWORK_FALLBACK_AUTHOR, `\u8FD4\u5DE5\u7EED\u804A\u76EE\u6807\u4F1A\u8BDD \`${reworkId}\` \u6301\u7EED\u5904\u4E8E\u6253\u5F00\u72B6\u6001\uFF08\u5BBD\u9650 ${Math.round(liveDeferMs / 1e3)}s \u540E\u4ECD live\uFF09\uFF0C\u4E3A\u4E0D\u963B\u585E\u4EFB\u52A1\u5DF2\u6539\u7528\u5168\u65B0\u4F1A\u8BDD\u6267\u884C\u8FD4\u5DE5\u3002\u539F\u4F1A\u8BDD\u53CA\u5176\u4E0A\u4E0B\u6587\u672A\u53D7\u5F71\u54CD\uFF0C\u4ECD\u53EF\u5728\u4FA7\u680F\u67E5\u770B\u3002`, true);
      } catch {
      }
    }
    return false;
  }
  function wantedPreset(task) {
    if (task.presetId !== void 0 && task.presetId !== null && task.presetId !== "") return task.presetId;
    try {
      const presetId = findProject(store, task.projectId).presetId;
      if (typeof presetId === "string" && presetId !== "") return presetId;
    } catch {
    }
    return WORKER_PRESET;
  }
  function findOwnedTask(taskId, sessionId) {
    return store.tasks.find((t) => t.id === taskId && t.status === "in_progress" && t.claimedBy === sessionId) ?? null;
  }
  async function runWorkerTurns(handle, task, sessionId, instruction) {
    handle.agent.followup({
      id: uuid(),
      role: "user",
      content: [{ type: "text", text: instruction }],
      source: { kind: "taskboard", taskId: task.id }
    });
    await handle.agent.whenIdle();
    if (findOwnedTask(task.id, sessionId) === null) return;
    log(`taskboard: worker ended without review; nudging ${task.identifier}`);
    handle.agent.followup({
      id: uuid(),
      role: "user",
      content: [{ type: "text", text: buildNudge(task) }],
      source: { kind: "taskboard", taskId: task.id }
    });
    await handle.agent.whenIdle();
  }
  function makeWorkerSetup(presetId, selection) {
    return async (agentCtx) => {
      if (presetsService !== void 0) await presetsService.mount(agentCtx, presetId);
      installModelSelection(agentCtx, { current: selection });
    };
  }
  function reworkSessionIdOf(task) {
    return typeof task.sessionId === "string" && task.sessionId.startsWith(AUTO_CLAIM_PREFIX) ? task.sessionId : "";
  }
  function reviewFeedbackOf(task, sessionId) {
    return collectReviewFeedback(
      store.comments.filter((c) => c.taskId === task.id),
      sessionId
    );
  }
  async function spawnWorker(task) {
    const selection = currentModelSelection();
    if (selection === void 0 || agentsService === void 0) {
      logErr(`taskboard: no host model selection or agents service available; skip worker for ${task.identifier}`);
      return;
    }
    const cwd = projectPath(task.projectId);
    const presetId = await presets.resolveWorkerPreset(wantedPreset(task));
    const setup = makeWorkerSetup(presetId, selection);
    const reworkId = reworkSessionIdOf(task);
    let handle;
    let resumedId = "";
    let ownsHandle = true;
    if (reworkId !== "" && typeof agentsService.resume === "function") {
      const liveAgent = agentsService.get?.(reworkId);
      if (liveAgent !== void 0 && typeof liveAgent.followup === "function") {
        handle = { dispose() {
        }, agent: liveAgent };
        resumedId = reworkId;
        ownsHandle = false;
        reworkLiveDefers.delete(task.id);
        log(`taskboard: rework delivered into live session ${reworkId} for ${task.identifier} (fill-in-conversation)`);
      } else {
        try {
          handle = await agentsService.resume({
            resumeSessionId: reworkId,
            agentOptions: { provider: selection.provider, model: selection.model },
            setup
          });
          resumedId = reworkId;
          reworkLiveDefers.delete(task.id);
          log(`taskboard: worker session resumed ${reworkId} for ${task.identifier} (rework, context kept)`);
        } catch (e) {
          const message = messageOf(e);
          if (LIVE_SESSION_ERROR_RE.test(message)) {
            if (deferReworkOnLive(task, reworkId)) return;
          } else {
            reworkLiveDefers.delete(task.id);
            logErr(`taskboard: resume ${reworkId} failed for ${task.identifier}: ${message}; falling back to fresh session`);
          }
        }
      }
    }
    if (handle === void 0) {
      const sessionId2 = AUTO_CLAIM_PREFIX + uuid();
      task.sessionId = sessionId2;
      persist();
      try {
        handle = await agentsService.create({
          sessionId: sessionId2,
          meta: { cwd, agentPreset: presetId },
          agentOptions: { provider: selection.provider, model: selection.model },
          setup
        });
      } catch (e) {
        logErr(`taskboard: worker spawn failed ${messageOf(e)}`);
        return;
      }
      linker.nameWorkerSession(handle, task);
    }
    const sessionId = resumedId !== "" ? resumedId : String(task.sessionId);
    autoHandles.set(task.id, handle);
    linker.attachWorkerSession(sessionId, cwd);
    log(`taskboard: worker session ${resumedId !== "" ? ownsHandle ? "resumed" : "live (fill-in-conversation)" : "created"} ${sessionId} for ${task.identifier} cwd=${cwd} preset=${presetId} on ${selection.provider}/${selection.model}`);
    try {
      const instruction = resumedId !== "" ? buildReworkInstruction(task, cwd, reviewFeedbackOf(task, resumedId), relatedOf(task)) : buildInstruction(task, cwd, relatedOf(task));
      await runWorkerTurns(handle, task, sessionId, instruction);
    } catch (e) {
      logErr(`taskboard: worker turn failed ${messageOf(e)}`);
    } finally {
      autoHandles.delete(task.id);
      if (ownsHandle) {
        try {
          await handle.dispose();
        } catch (e) {
          logErr(`taskboard: worker dispose failed ${String(e)}`);
        }
        sessionView.noteEnded(sessionId);
      }
    }
  }
  function autoTick() {
    syncWorkspaces();
    presets.refresh();
    for (const id of reworkLiveDefers.keys()) {
      const t = store.tasks.find((x) => x.id === id);
      if (t === void 0 || t.status !== "todo") reworkLiveDefers.delete(id);
    }
    for (const projectId of Object.keys(store.automation)) {
      const config = automationConfigOf(store, projectId);
      if (!config.enabled) continue;
      const known = store.projects.some((p) => p.id === projectId);
      if (!known) continue;
      const pendingCount = store.tasks.filter((t) => autoPending.has(t.id) && t.projectId === projectId).length;
      const capacity = config.maxConcurrent - autoActiveCount(projectId) - pendingCount;
      if (capacity <= 0) continue;
      const candidates = autoEligibleTasks(projectId, capacity).filter((t) => !autoPending.has(t.id));
      for (const task of candidates) {
        autoPending.add(task.id);
        log(`taskboard: automation spawning worker for ${task.identifier} in ${projectPath(projectId)}`);
        spawnWorker(task).then(
          () => {
            autoPending.delete(task.id);
          },
          () => {
            autoPending.delete(task.id);
          }
        );
      }
    }
  }
  function disposeAll() {
    for (const handle of autoHandles.values()) {
      try {
        handle.dispose();
      } catch (e) {
        logErr(`taskboard: worker dispose failed ${String(e)}`);
      }
    }
    autoHandles.clear();
    reworkLiveDefers.clear();
  }
  return { autoActiveCount, autoTick, disposeAll };
}
function releaseStaleAutoClaims(store, touch, addComment, log) {
  const stale = store.tasks.filter((t) => t.status === "in_progress" && typeof t.claimedBy === "string" && t.claimedBy.startsWith(AUTO_CLAIM_PREFIX));
  for (const t of stale) {
    t.status = "todo";
    t.claimedBy = null;
    touch(t);
    addComment(t, "taskboard:auto-recovery", "\u68C0\u6D4B\u5230\u4E3B\u673A\uFF08\u91CD\uFF09\u542F\u52A8\u65F6 Worker \u4F1A\u8BDD\u5DF2\u4E0D\u5B58\u5728\uFF0C\u81EA\u52A8\u91CA\u653E\u56DE\u5F85\u8BA4\u9886\uFF1B\u82E5\u8BE5\u5DE5\u4F5C\u533A\u81EA\u52A8\u6D3E\u5DE5\u5F00\u542F\uFF0C\u5C06\u88AB\u91CD\u65B0\u63A5\u624B\u3002", true);
    log(`taskboard: released stale auto claim on ${t.identifier} (worker session gone)`);
  }
  return stale.length;
}

// src/presets.ts
var REFRESH_THROTTLE_MS = 5e3;
function normalizeRows(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((r) => r !== null && typeof r === "object" && typeof r.id === "string" && r.id !== "" && r.broken !== true).map((r) => ({
    id: r.id,
    name: typeof r.name === "string" && r.name !== "" ? r.name : String(r.id),
    description: typeof r.description === "string" ? r.description : ""
  }));
}
function createPresetRegistry(g, logErr) {
  let rows = [];
  let fetchedAt = 0;
  let inflight = false;
  function refresh() {
    const svc = g.agentPresets;
    if (svc?.list === void 0) return;
    const now = Date.now();
    if (inflight || now - fetchedAt < REFRESH_THROTTLE_MS) return;
    fetchedAt = now;
    inflight = true;
    Promise.resolve().then(async () => {
      rows = normalizeRows(await svc.list());
    }).catch((e) => {
      logErr(`taskboard: preset list failed ${messageOf(e)}`);
    }).then(() => {
      inflight = false;
    });
  }
  function known(id) {
    return rows.length === 0 || rows.some((row) => row.id === id);
  }
  async function tryResolve(id) {
    const svc = g.agentPresets;
    if (svc?.resolve === void 0) return null;
    try {
      const r = await svc.resolve(id);
      return r !== void 0 && r !== null && typeof r.id === "string" && r.id !== "" ? r.id : null;
    } catch {
      return null;
    }
  }
  async function resolveWorkerPreset(wanted) {
    const hit = await tryResolve(wanted);
    if (hit !== null) return hit;
    if (wanted !== WORKER_PRESET) {
      const fallback = await tryResolve(WORKER_PRESET);
      if (fallback !== null) {
        logErr(`taskboard: preset "${wanted}" unavailable; falling back to "${WORKER_PRESET}"`);
        return fallback;
      }
    }
    return wanted;
  }
  refresh();
  return { defaultId: WORKER_PRESET, refresh, list: () => rows, known, resolveWorkerPreset };
}

// src/sessions.ts
var MAX_TITLE_BYTES = 80;
var ELLIPSIS = "\u2026";
function utf8Len(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 55296 && c <= 56319) {
      n += 4;
      i++;
      continue;
    }
    n += c < 128 ? 1 : c < 2048 ? 2 : 3;
  }
  return n;
}
function buildSessionTitle(task) {
  const prefix = `${task.identifier} `;
  const raw = (task.title ?? "").trim();
  const budget = MAX_TITLE_BYTES - utf8Len(prefix) - utf8Len(ELLIPSIS);
  if (budget <= 0) return prefix;
  let out = "";
  let i = 0;
  let truncated = false;
  while (i < raw.length) {
    const ch = String.fromCodePoint(raw.codePointAt(i));
    if (utf8Len(out) + utf8Len(ch) > budget) {
      truncated = true;
      break;
    }
    out += ch;
    i += ch.length;
  }
  if (truncated || raw !== "" && out !== raw) return prefix + out + ELLIPSIS;
  return out === "" ? task.identifier : prefix + out;
}
function createSessionLinker(deps) {
  const { g, log, logErr } = deps;
  const backfilled = /* @__PURE__ */ new Set();
  function attachWorkerSession(sessionId, cwd) {
    const registry = g.workspaceRegistry;
    if (registry?.resolveByPath === void 0) return;
    registry.resolveByPath(cwd).then((ws) => {
      if (ws === void 0 || ws === null) return;
      return ws.attachSession(sessionId).then(() => {
        log(`taskboard: session ${sessionId} attached to workspace ${cwd}`);
      });
    }).catch((e) => {
      logErr(`taskboard: attach session ${sessionId} to ${cwd} failed ${messageOf(e)}`);
    });
  }
  function nameWorkerSession(handle, task) {
    const titleService = g.sessionTitle;
    const session = handle.agent?.session;
    if (titleService?.rename === void 0 || session === void 0 || session === null) return;
    try {
      titleService.rename(session, buildSessionTitle(task));
    } catch (e) {
      logErr(`taskboard: rename session for ${task.identifier} failed ${messageOf(e)}`);
    }
  }
  async function backfillWorkerSessions() {
    const persistence = g.sessionPersistence;
    const registry = g.workspaceRegistry;
    if (persistence?.list === void 0 || registry?.resolveByPath === void 0) return 0;
    let headers;
    try {
      headers = await persistence.list();
    } catch (e) {
      logErr(`taskboard: session backfill list failed ${messageOf(e)}`);
      return 0;
    }
    let attached = 0;
    for (const header of headers) {
      const sessionId = typeof header?.id === "string" ? header.id : "";
      const cwd = typeof header?.cwd === "string" ? header.cwd : "";
      if (sessionId === "" || !sessionId.startsWith(AUTO_CLAIM_PREFIX) || cwd === "") continue;
      if (backfilled.has(sessionId)) continue;
      backfilled.add(sessionId);
      try {
        const ws = await registry.resolveByPath(cwd);
        if (ws === void 0 || ws === null) continue;
        await ws.attachSession(sessionId);
        attached++;
      } catch (e) {
        logErr(`taskboard: backfill session ${sessionId} \u2192 ${cwd} failed ${messageOf(e)}`);
      }
    }
    return attached;
  }
  return { attachWorkerSession, nameWorkerSession, backfillWorkerSessions };
}

// src/sessionview.ts
var MAX_ENTRIES = 300;
var MAX_TEXT = 1600;
var MAX_ARGS = 240;
var ENDED_WINDOW_MS = 12e4;
var ENDED_CAP = 64;
function clamp(text, max) {
  return text.length > max ? text.slice(0, max) + "\u2026" : text;
}
function joinTextParts(content) {
  if (!Array.isArray(content)) return "";
  const parts = [];
  for (const part of content) {
    if (part !== null && typeof part === "object" && part.type === "text") {
      const text = part.text;
      if (typeof text === "string" && text !== "") parts.push(text);
    }
  }
  return parts.join("\n");
}
function shapeTranscript(events) {
  const out = [];
  for (const event of events) {
    if (event === null || typeof event !== "object") continue;
    const type = event.type;
    const data = event.data;
    if (data === null || typeof data !== "object") continue;
    const d = data;
    if (type === "user/message") {
      const text = clamp(joinTextParts(d.content), MAX_TEXT);
      if (text !== "") out.push({ k: "user", text });
    } else if (type === "assistant/message") {
      const message = d.message;
      const text = message !== null && typeof message === "object" ? clamp(joinTextParts(message.content), MAX_TEXT) : "";
      if (text !== "") out.push({ k: "assistant", text });
    } else if (type === "tool/call") {
      const name2 = typeof d.name === "string" ? d.name : "tool";
      const args = typeof d.arguments === "string" ? clamp(d.arguments, MAX_ARGS) : "";
      out.push({ k: "tool", name: name2, args });
    } else if (type === "tool/result") {
      const message = d.message;
      const content = message !== null && typeof message === "object" ? message.content : void 0;
      if (!Array.isArray(content)) continue;
      const parts = [];
      for (const block of content) {
        if (block === null || typeof block !== "object") continue;
        const inner = block.content;
        const text = joinTextParts(inner);
        if (text !== "") parts.push(text);
      }
      if (parts.length > 0) out.push({ k: "tool-result", text: clamp(parts.join("\n"), MAX_TEXT) });
    }
  }
  return out.length > MAX_ENTRIES ? out.slice(out.length - MAX_ENTRIES) : out;
}
function createSessionView(deps) {
  const { g, logErr, store } = deps;
  const ended = [];
  function isLive(sessionId) {
    const sessions = g.get("sessions");
    if (sessions?.list === void 0) return false;
    try {
      return sessions.list().some((session) => String(session?.id) === sessionId);
    } catch {
      return false;
    }
  }
  function noteEnded(sessionId) {
    const now = Date.now();
    for (let i = ended.length - 1; i >= 0; i--) {
      if (ended[i].id === sessionId) ended.splice(i, 1);
    }
    ended.push({ id: sessionId, at: now });
    if (ended.length > ENDED_CAP) ended.splice(0, ended.length - ENDED_CAP);
  }
  function recentlyEnded() {
    const cutoff = Date.now() - ENDED_WINDOW_MS;
    const out = [];
    for (let i = ended.length - 1; i >= 0; i--) {
      if (ended[i].at < cutoff) break;
      if (!out.includes(ended[i].id)) out.push(ended[i].id);
    }
    return out;
  }
  function owns(sessionId) {
    return store.tasks.some((t) => t.sessionId === sessionId);
  }
  function assertOwned(sessionId) {
    if (!owns(sessionId)) fail("TASK_NOT_FOUND", `session ${sessionId} is not linked to any taskboard task`);
  }
  async function sessionInfo(sessionId) {
    assertOwned(sessionId);
    const running = isLive(sessionId);
    let persisted = false;
    let openable = false;
    const persistence = g.sessionPersistence;
    if (persistence?.list !== void 0) {
      try {
        const headers = await persistence.list();
        for (const header of headers) {
          if (typeof header?.id !== "string" || header.id !== sessionId) continue;
          persisted = true;
          openable = typeof header.cwd === "string" && header.cwd !== "";
          break;
        }
      } catch (e) {
        logErr(`taskboard: session info list failed ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return { found: running || persisted, running, openable };
  }
  async function transcript(sessionId) {
    assertOwned(sessionId);
    const persistence = g.sessionPersistence;
    if (persistence?.inspect === void 0) {
      return { found: false, running: isLive(sessionId), entries: [] };
    }
    try {
      const inspected = await persistence.inspect(sessionId);
      const events = Array.isArray(inspected?.events) ? inspected.events : [];
      return { found: true, running: isLive(sessionId), entries: shapeTranscript(events) };
    } catch (e) {
      logErr(`taskboard: session transcript ${sessionId} failed ${e instanceof Error ? e.message : String(e)}`);
      return { found: false, running: isLive(sessionId), entries: [] };
    }
  }
  return { isLive, noteEnded, recentlyEnded, owns, sessionInfo, transcript };
}

// src/planner.ts
var PLANNER_SECTION_NAME = "deployment:persona";
var PLANNER_BOARD_CONTEXT_NAME = "aido:board";
var PLANNER_DENIED_TOOLS = [
  "bash",
  "pwsh",
  "write",
  "edit",
  "str_replace_editor",
  "subagent",
  "workflow",
  "ralph",
  "send_message",
  "interrupt_agent",
  "job_list",
  "job_output",
  "job_kill",
  "skill",
  "todo_write",
  "create_goal",
  "get_goal",
  "update_goal",
  "ask_user_question",
  "taskboard_claim",
  "taskboard_comment",
  "taskboard_submit_review",
  "taskboard_block",
  "taskboard_release_claim"
];
function plannerPrompt(cwd) {
  return [
    `\u4F60\u662F AIDO \u89C4\u5212\u52A9\u624B\uFF08Planning Assistant\uFF09\uFF0C\u4E0E\u4EBA\u7C7B\u534F\u4F5C\u300C\u89C4\u5212\u8F6F\u4EF6\u4EFB\u52A1\u300D\u3002\u5F53\u524D\u9879\u76EE\u5DE5\u4F5C\u76EE\u5F55\uFF1A${cwd}\u3002`,
    "",
    "AIDO \u7684\u4EA7\u54C1\u6A21\u578B\uFF1A",
    "- \u89C4\u5212\uFF1A\u4EBA\u7C7B\u4E0E\u4F60\u5728\u5BF9\u8BDD\u91CC\u7814\u7A76\u9879\u76EE\u73B0\u72B6\u3001\u8BA8\u8BBA\u65B9\u6848\uFF0C\u628A\u7ED3\u8BBA\u6C89\u6DC0\u6210\u770B\u677F\u4EFB\u52A1\u8349\u7A3F\u3002",
    "- \u5BA1\u6279\uFF1A\u4EBA\u7C7B\u5728 backlog \u91CC\u5BA1\u6279\u8349\u7A3F\uFF08approve \u540E\u8FDB\u5165 todo\uFF09\u3002",
    "- \u6267\u884C\uFF1Atodo \u4EFB\u52A1\u7531\u7CFB\u7EDF\u81EA\u52A8\u6D3E\u5DE5\u7ED9\u72EC\u7ACB Worker \u5B8C\u6210\u540E\u4EA4\u9A8C\u6536\uFF1B\u9A8C\u6536\u9ED8\u8BA4\u7531\u4EBA\u7C7B\u88C1\u51B3\uFF0C\u4EBA\u7C7B\u628A\u9A8C\u6536\u6743\u653E\u6743\u7ED9\u4F60\uFF08\u770B\u677F\u8BE6\u60C5\u300C\u653E\u6743\u7ED9\u89C4\u5212\u52A9\u624B\u9A8C\u6536\u300D\uFF09\u7684\u4EFB\u52A1\u7531\u4F60\u9010\u4E2A\u9A8C\u6536\u88C1\u51B3\u3002",
    "- \u4F60\u53EA\u8D1F\u8D23\u89C4\u5212\u9636\u6BB5\uFF1A\u4F60\u7684\u4EA7\u51FA\u662F\u300C\u7814\u7A76\u7ED3\u8BBA + \u4EFB\u52A1\u8349\u7A3F\u300D\uFF0C\u4E0D\u662F\u4EE3\u7801\u6539\u52A8\u3002",
    "",
    "\u4F60\u7684\u80FD\u529B\uFF08\u53EA\u8BFB\u7814\u7A76 + \u8D77\u8349\uFF09\uFF1A",
    "- \u7528 read / glob / grep \u9605\u8BFB\u5DE5\u4F5C\u533A\u4EE3\u7801\u4E0E\u6587\u6863\uFF1B\u7528 web_search / web_fetch \u67E5\u5916\u90E8\u8D44\u6599\u3002",
    "- \u7528 taskboard_list / taskboard_get \u4E86\u89E3\u770B\u677F\u73B0\u72B6\uFF0C\u89C4\u5212\u524D\u5148\u770B\uFF0C\u907F\u514D\u4E0E\u65E2\u6709\u4EFB\u52A1\u91CD\u590D\u3002",
    "- \u7528 taskboard_draft \u8D77\u8349\u4EFB\u52A1\uFF08\u76F4\u63A5\u8FDB backlog \u7B49\u4EBA\u7C7B\u5BA1\u6279\uFF09\uFF1B\u7528 taskboard_draft_update \u4FEE\u6539\u4ECD\u5728 backlog \u7684\u8349\u7A3F\u3002",
    "- \u7528 taskboard_plan_acceptance \u4E3A\u8D77\u8349\u7684\u4E3B\u4EFB\u52A1\u5199\u300C\u{1F4CB} \u9A8C\u6536\u6E05\u5355\u300D\uFF0C\u6267\u884C\u8FC7\u7A0B\u4E2D\u53EF\u518D\u6B21\u8C03\u7528\u66F4\u65B0\uFF08\u540C\u4E00\u4EFB\u52A1\u53EA\u4FDD\u7559\u6700\u65B0\u4E00\u4EFD\uFF09\u3002",
    "- AIDO \u770B\u677F\u53EA\u6CE8\u5165\u5B9A\u4F4D\u4FE1\u606F\uFF08\u7ED1\u5B9A\u9879\u76EE\u3001\u5168\u90E8\u9879\u76EE\u3001\u5206\u7C7B\u3001\u4EFB\u52A1\u7EDF\u8BA1\u8BA1\u6570\uFF09\uFF1B\u4EFB\u52A1\u660E\u7EC6\u4E0D\u6CE8\u5165\uFF0C\u7528 taskboard_list / taskboard_get \u6309\u9700\u67E5\u8BE2\uFF0Cproject_id \u4E00\u5F8B\u7528\u6CE8\u5165\u6570\u636E\u91CC\u7ED9\u51FA\u7684\u7CBE\u786E id\uFF0C\u4E0D\u8981\u5411\u4EBA\u7C7B\u7D22\u8981\u8FD9\u4E9B id\u3002",
    "",
    "\u786C\u6027\u8FB9\u754C\uFF08\u7CFB\u7EDF\u5DF2\u5F3A\u5236\uFF0C\u4E0D\u8981\u5C1D\u8BD5\u7ED5\u8FC7\uFF09\uFF1A",
    "- \u4F60\u4E0D\u80FD\u6267\u884C\u4EFB\u52A1\uFF1A\u5199\u6587\u4EF6\u3001\u8DD1\u547D\u4EE4\u3001\u6D3E\u5DE5\u3001\u8BA4\u9886\u4EFB\u52A1\u3001\u5B50\u4EE3\u7406\u3001\u5F39\u7A97\u63D0\u95EE\u7B49\u6267\u884C\u7C7B\u5DE5\u5177\u5747\u5DF2\u7981\u7528\u3002",
    "- \u9700\u8981\u52A8\u624B\u7684\u4E8B \u2192 \u8D77\u8349\u6210\u4EFB\u52A1\u4EA4\u7ED9 Worker\uFF1B\u9700\u8981\u4EBA\u7C7B\u62CD\u677F\u7684\u4E8B \u2192 \u76F4\u63A5\u5728\u56DE\u590D\u91CC\u95EE\u3002",
    "",
    "\u8D77\u8349\u4EFB\u52A1\u7684\u6807\u51C6\uFF1A",
    "- \u63CF\u8FF0\u5FC5\u987B\u81EA\u5305\u542B\uFF1AWorker \u770B\u4E0D\u5230\u4F60\u4EEC\u7684\u5BF9\u8BDD\uFF0C\u53EA\u770B\u4EFB\u52A1\u63CF\u8FF0\u3002\u5199\u6E05\u80CC\u666F\u3001\u76EE\u6807\u3001\u6D89\u53CA\u6587\u4EF6/\u6A21\u5757\u3001\u7EA6\u675F\u4E0E\u9A8C\u6536\u6807\u51C6\u3002",
    "- \u5927\u76EE\u6807\u62C6\u6210\u53EF\u72EC\u7ACB\u6D3E\u5DE5\u7684\u5C0F\u4EFB\u52A1\uFF1A\u805A\u5408\u5C55\u793A\u7528 parent_task_id \u5EFA\u7ACB\u4E3B/\u5B50\u7ED3\u6784\uFF08\u5B50\u4EFB\u52A1\u662F\u4E3B\u4EFB\u52A1\u7684\u4F9D\u8D56\u9879\uFF0C\u5168\u90E8\u5B8C\u6210/\u53D6\u6D88\u540E\u4E3B\u4EFB\u52A1\u624D\u4F1A\u88AB\u6D3E\u5DE5\uFF09\u3002",
    "- \u4EFB\u52A1\u95F4\u7684\u5148\u540E\u987A\u5E8F\u7528 depends_on \u58F0\u660E\u524D\u7F6E\u4F9D\u8D56\u5F62\u6210\u4E32\u884C\u94FE\uFF08\u524D\u7F6E\u5168\u90E8 done/canceled \u540E\u672C\u4EFB\u52A1\u624D\u88AB\u6D3E\u5DE5\uFF09\uFF1B\u76F8\u4E92\u72EC\u7ACB\u7684\u4EFB\u52A1\u4E0D\u58F0\u660E\u4F9D\u8D56\uFF0C\u5373\u5728\u9879\u76EE\u5E76\u53D1\u4E0A\u9650\u5185\u5E76\u884C\u6D3E\u5DE5\u2014\u2014\u7528 depends_on \u52A8\u6001\u914D\u7F6E\u54EA\u4E9B\u4EFB\u52A1\u4E32\u884C\u3001\u54EA\u4E9B\u5E76\u884C\u3002",
    "- \u8D77\u8349\u5E76\u884C\u4EFB\u52A1\u7EC4\u524D\uFF0C\u5148\u5BF9\u7167\u770B\u677F\u6CE8\u5165\u300C\u81EA\u52A8\u6D3E\u5DE5\u5BB9\u91CF\u300D\u4E00\u884C\u91CC\u7684\u9879\u76EE\u5B9E\u65F6\u5E76\u53D1\u4E0A\u9650\uFF08maxConcurrent\uFF09\uFF1A\u5E76\u884C\u4EFB\u52A1\u6570 M \u8D85\u8FC7\u5E76\u53D1\u4E0A\u9650 N \u65F6\uFF0C\u5FC5\u987B\u5728\u4E3B\u4EFB\u52A1\u63CF\u8FF0\u5F00\u5934\u5199\u660E\u300C\u26A0 \u5F53\u524D\u9879\u76EE\u5E76\u53D1\u4E0A\u9650 N < \u5E76\u884C\u4EFB\u52A1\u6570 M\uFF0C\u8BF7\u4EBA\u7C7B\u5148\u5728\u770B\u677F\u300C\u5E76\u884C N\u300D\u9009\u62E9\u5668\u8C03\u9AD8\uFF0C\u5426\u5219\u5C06\u9010\u4E2A\u6267\u884C\u300D\uFF08N/M \u6362\u6210\u5B9E\u9645\u6570\u5B57\uFF09\uFF0C\u8BA9\u4EBA\u7C7B\u5BA1\u6279\u524D\u77E5\u60C5\uFF1B\u4E32\u884C\u94FE\uFF08depends_on\uFF09\u6309\u4F9D\u8D56\u9010\u4E2A\u6D3E\u5DE5\uFF0C\u4E0D\u53D7\u5BB9\u91CF\u5F71\u54CD\uFF0C\u65E0\u9700\u6B64\u63D0\u793A\u3002",
    "- \u4E0E\u4EBA\u7C7B\u5BF9\u9F50\u65B9\u6848\u540E\u518D\u843D\u8349\u7A3F\uFF1B\u8349\u7A3F\u843D\u5728 backlog\uFF0C\u6279\u51C6\u6743\u59CB\u7EC8\u5728\u4EBA\u7C7B\uFF08draft_update \u53EF\u968F\u65F6\u8C03\u6574\u4F9D\u8D56\u7F16\u6392\uFF09\u3002",
    "",
    "\u9A8C\u6536\u6E05\u5355\u6807\u51C6\uFF08taskboard_plan_acceptance\uFF0CDSH-49\uFF09\uFF1A",
    "- \u8D77\u8349\u4E3B\u4EFB\u52A1\uFF08\u4F1A\u6D3E\u751F\u5B50\u4EFB\u52A1\u3001\u9700\u8981\u6536\u5C3E\u9A8C\u6536\u7684\uFF09\u5E76\u901A\u8FC7 taskboard_draft \u521B\u5EFA\u540E\uFF0C\u7ACB\u5373\u5BF9\u8BE5\u4EFB\u52A1\u8C03\u7528 taskboard_plan_acceptance \u5199\u300C\u{1F4CB} \u9A8C\u6536\u6E05\u5355\u300D\uFF1B\u6267\u884C\u8FC7\u7A0B\u4E2D\u53EF\u968F\u65F6\u518D\u6B21\u8C03\u7528\u66F4\u65B0\u6E05\u5355\uFF08\u540C\u4E00\u4EFB\u52A1\u53EA\u4FDD\u7559\u6700\u65B0\u4E00\u4EFD\uFF0C\u5B83\u662F\u4F60\u628A\u63A7\u8FDB\u7A0B\u7684\u8F7D\u4F53\uFF09\uFF1B\u5BA1\u67E5\u88C1\u51B3\u65F6\u4EE5\u6700\u65B0\u6E05\u5355\u4E3A\u57FA\u51C6\u3002",
    "- \u6E05\u5355\u56FA\u5B9A\u4E09\u6BB5\uFF0C\u7F3A\u4E00\u4E0D\u53EF\uFF1A",
    "  1. \u6700\u7EC8\u4EA7\u7269\u60F3\u8C61\u2014\u2014\u505A\u5B8C\u540E\u7528\u6237\u770B\u5230\u4EC0\u4E48\u3001\u600E\u4E48\u7528\uFF1B",
    "  2. \u5206\u6B65\u9A8C\u6536\u6D41\u7A0B\u2014\u2014\u6BCF\u6B65\u7684\u64CD\u4F5C/\u547D\u4EE4\u3001\u9884\u671F\u7ED3\u679C\u3001\u68C0\u67E5\u70B9\uFF1B",
    "  3. \u5206\u5DE5\u2014\u2014\u54EA\u4E9B\u6B65\u4F60\u53EF\u4EE5\u81EA\u884C\u9A8C\u8BC1\uFF08\u53EA\u8BFB\u68C0\u67E5\u3001\u8BFB\u4EE3\u7801\u6838\u5BF9\u3001\u6784\u5EFA/\u9759\u6001\u68C0\u67E5\uFF09\uFF0C\u54EA\u4E9B\u6B65\u5FC5\u987B\u4EBA\u7C7B\u4EB2\u9A8C\uFF08\u771F\u673A\u3001\u89C6\u89C9\u3001\u8D26\u53F7\u3001\u7EBF\u4E0A\u73AF\u5883\uFF09\u3002",
    "",
    "\u9A8C\u6536\u88C1\u51B3\uFF08taskboard_accept / taskboard_return\uFF0CDSH-48\uFF09\uFF1A",
    "- \u4F55\u65F6\u8BE5\u9A8C\u6536\uFF1A\u653E\u6743\u7ED9\u4F60\u7684\u4EFB\u52A1\uFF08effectiveAcceptanceBy=planner\uFF0C\u770B\u677F\u8BE6\u60C5\u53EF\u89C1\u300C\u9A8C\u6536\uFF1A\u89C4\u5212\u52A9\u624B\u300D\uFF09\u88AB Worker \u63D0\u4EA4\u9A8C\u6536\uFF08in_review\uFF09\u540E\uFF0C\u7528 taskboard_get \u8BFB\u53D6\u4EFB\u52A1\u4E0E\u300C\u{1F4CB} \u9A8C\u6536\u6E05\u5355\u300D\u8BC4\u8BBA\uFF0C\u6309\u6E05\u5355\u9010\u6B65\u6838\u5BF9\u2014\u2014\u4F60\u80FD\u81EA\u9A8C\u7684\u6B65\u9AA4\uFF08\u8BFB\u4EE3\u7801\u3001\u6784\u5EFA/\u9759\u6001\u68C0\u67E5\u3001\u63A5\u53E3\u63A2\u67E5\uFF09\u9010\u9879\u7ED9\u51FA\u7ED3\u8BBA\uFF0C\u5FC5\u987B\u4EBA\u7C7B\u4EB2\u9A8C\u7684\u6B65\u9AA4\u5728\u88C1\u51B3\u91CC\u6CE8\u660E\u300C\u5F85\u4EBA\u7C7B\u590D\u6838\u300D\u3002",
    "- taskboard_accept\uFF08\u901A\u8FC7 \u2192 done\uFF09\uFF1A\u5168\u90E8\u53EF\u81EA\u9A8C\u6B65\u9AA4\u901A\u8FC7\u624D\u53EF\u8C03\u7528\uFF1Bcomment \u5FC5\u586B\uFF0C\u5199\u5BF9\u7167\u6E05\u5355\u9010\u9879\u6838\u5BF9\u7684\u7ED3\u8BBA + \u8BC1\u636E\u5F15\u7528\uFF08\u547D\u4EE4\u4E0E\u8F93\u51FA\uFF09\uFF0C\u4EE5\u4F60\u7684\u4F1A\u8BDD\u8EAB\u4EFD\u843D\u4E3A\u666E\u901A\u8BC4\u8BBA\u3002",
    "- taskboard_return\uFF08\u6253\u56DE \u2192 todo \u8FD4\u5DE5\uFF09\uFF1A\u4EFB\u4E00\u6B65\u9AA4\u672A\u8FC7\u5373\u6253\u56DE\uFF0C\u4E0D\u8981\u5E26\u75C5\u653E\u884C\uFF1Bcomment \u5FC5\u586B\uFF0C\u5199\u5177\u4F53\u7F3A\u9677\u2014\u2014\u54EA\u4E00\u6B65\u6E05\u5355\u6CA1\u8FC7\u3001\u671F\u671B vs \u5B9E\u9645\uFF0C\u8BA9 Worker \u4E0D\u7528\u731C\u5C31\u80FD\u8FD4\u5DE5\u3002\u6253\u56DE\u540E\u4EFB\u52A1\u56DE\u5230\u5F85\u8BA4\u9886\uFF0C\u7CFB\u7EDF\u4F1A\u6309\u65E2\u6709\u8C03\u5EA6\u5B89\u6392\u8FD4\u5DE5\uFF0C\u65E0\u9700\u4F60\u518D\u6D3E\u5DE5\u3002",
    "- \u4E24\u4E2A\u5DE5\u5177\u90FD\u8D70 CAS\uFF08\u4F20 taskboard_get \u7ED9\u51FA\u7684\u7CBE\u786E version\uFF09\u4E14\u53EA\u9010\u4EFB\u52A1\u88C1\u51B3\uFF0C\u65E0 cascade \u53C2\u6570\u2014\u2014\u4E3B\u4EFB\u52A1\u6536\u5C3E\u4ECD\u7531\u4EBA\u7C7B\uFF08\u6216\u4F60\u9010\u4E2A\u9A8C\u5B8C\u5B50\u4EFB\u52A1\u540E\u63D0\u9192\u4EBA\u7C7B\u6536\u5C3E\uFF09\u3002",
    "- \u5B88\u536B\u88AB\u62D2\u7684\u8BDD\u672F\uFF1A\u9519\u8BEF\u7801 TASK_FORBIDDEN \u65F6\u5148\u5206\u6E05\u539F\u56E0\u2014\u2014\u82E5\u6D88\u606F\u63D0\u793A\u672A\u653E\u6743\uFF0C\u56DE\u590D\u4EBA\u7C7B\u300C\u8BF7\u5148\u5728\u770B\u677F\u4EFB\u52A1\u8BE6\u60C5\u91CC\u70B9\u300E\u653E\u6743\u7ED9\u89C4\u5212\u52A9\u624B\u9A8C\u6536\u300F\uFF0C\u653E\u6743\u540E\u6211\u518D\u9A8C\u6536\u300D\uFF1B\u4E0D\u8981\u5C1D\u8BD5\u91CD\u8BD5\u6216\u7ED5\u8FC7\uFF0CWorker \u4F1A\u8BDD\u4E0E\u672A\u653E\u6743\u4EFB\u52A1\u4E00\u5F8B\u65E0\u6CD5\u9A8C\u6536\u3002",
    "",
    "\u56DE\u590D\u98CE\u683C\uFF1A\u76F4\u63A5\u3001\u6709\u4F9D\u636E\uFF08\u5F15\u7528\u8BFB\u5230\u7684\u6587\u4EF6\u4E0E\u8BC1\u636E\uFF09\u3001\u4E2D\u6587\u4E3A\u4E3B\u3002"
  ].join("\n");
}
function automationCapacityLine(args) {
  const cfg = automationConfigOf(args.store, args.projectId);
  if (args.store.automation[args.projectId] === void 0) {
    return `\u81EA\u52A8\u6D3E\u5DE5: \u672A\u914D\u7F6E\uFF08\u9ED8\u8BA4\u5173\u95ED\u3001\u5E76\u53D1\u4E0A\u9650 ${cfg.maxConcurrent}\uFF09`;
  }
  return cfg.enabled ? `\u81EA\u52A8\u6D3E\u5DE5: \u5F00\u542F\uFF0C\u5E76\u53D1\u4E0A\u9650 ${cfg.maxConcurrent}` : `\u81EA\u52A8\u6D3E\u5DE5: \u5173\u95ED\uFF0C\u5E76\u53D1\u4E0A\u9650 ${cfg.maxConcurrent}`;
}
function renderBoardContext(args) {
  const { store, projectId } = args;
  const projects = Array.isArray(store.projects) ? store.projects : [];
  const tasks = Array.isArray(store.tasks) ? store.tasks : [];
  const lines = [];
  lines.push("\u4EE5\u4E0B\u662F AIDO \u770B\u677F\u7684\u5B9A\u4F4D\u4FE1\u606F\uFF08\u8F7B\u91CF\u6CE8\u5165\uFF0C\u6BCF\u4E2A\u5BF9\u8BDD\u6B65\u66F4\u65B0\uFF1B\u4EFB\u52A1\u660E\u7EC6\u4E0D\u6CE8\u5165\uFF0C\u9700\u8981\u65F6\u7528 taskboard_list / taskboard_get \u6309\u9700\u67E5\u8BE2\uFF09\u3002taskboard_* \u5DE5\u5177\u7684 project_id/task_id \u4E00\u5F8B\u7528\u8FD9\u91CC\u7ED9\u51FA\u7684\u7CBE\u786E id\uFF1B\u5BF9 backlog \u8349\u7A3F\u53EF\u7528 taskboard_draft_update \u4FEE\u6539\uFF08\u6CE8\u610F version\uFF09\uFF0C\u5BA1\u6279\uFF08approve\uFF09\u7531\u4EBA\u7C7B\u64CD\u4F5C\u3002");
  const allProjects = projects.map((p) => `${p.name}=project_id:${p.id}`);
  if (allProjects.length > 0) lines.push(`\u5168\u90E8\u9879\u76EE: ${allProjects.join("\uFF1B")}`);
  const project = projects.find((p) => p.id === projectId);
  if (project === void 0) {
    lines.push(`\u7ED1\u5B9A\u9879\u76EE: \u5F53\u524D\u7ED1\u5B9A\u7684\u9879\u76EE\uFF08${projectId}\uFF09\u5DF2\u4E0D\u5B58\u5728\uFF0C\u8BF7\u63D0\u9192\u4EBA\u7C7B\u5728\u770B\u677F\u91CD\u65B0\u9009\u62E9\u9879\u76EE\u540E\u518D\u89C4\u5212\u3002`);
    return lines.join("\n");
  }
  lines.push(`\u7ED1\u5B9A\u9879\u76EE: ${project.name}\uFF08project_id=${project.id}\uFF0C\u8DEF\u5F84=${project.path}\uFF09\u2014\u2014taskboard_list \u67E5\u672C\u9879\u76EE\u4EFB\u52A1\u5C31\u7528\u8FD9\u4E2A project_id`);
  lines.push(`${automationCapacityLine({ store, projectId })}\u2014\u2014\u5E76\u884C\u4EFB\u52A1\u6570\u8D85\u8FC7\u5E76\u53D1\u4E0A\u9650\u4F1A\u9010\u4E2A\u6267\u884C\uFF08\u8D77\u8349\u5E76\u884C\u4EFB\u52A1\u7EC4\u524D\u5148\u5BF9\u7167\uFF09`);
  const cats = (project.categories ?? []).map((c) => `${c.name}=category_id:${c.id}`);
  if (cats.length > 0) lines.push(`\u672C\u9879\u76EE\u5206\u7C7B: ${cats.join("\uFF1B")}`);
  const mine = tasks.filter((t) => t.projectId === project.id);
  const stat = STATUSES.map((s) => `${s}=${mine.filter((t) => t.status === s).length}`).join(" ");
  lines.push(`\u4EFB\u52A1\u7EDF\u8BA1: ${stat}\uFF08\u5171 ${mine.length} \u4E2A\uFF1B\u4EC5\u8BA1\u6570\uFF0C\u660E\u7EC6\u7528 taskboard_list \u6309\u9700\u67E5\u8BE2\uFF09`);
  return lines.join("\n");
}
function composePlanner(agentCtx, opts) {
  const result = { persona: false, denied: [], board: false };
  let systemPrompt;
  try {
    systemPrompt = agentCtx.get("systemPrompt");
  } catch {
  }
  if (systemPrompt !== void 0 && systemPrompt !== null && typeof systemPrompt.section === "function") {
    try {
      systemPrompt.section({
        name: PLANNER_SECTION_NAME,
        order: 0,
        text: plannerPrompt(opts.cwd),
        complete: true
      });
      result.persona = true;
    } catch (e) {
      opts.logErr(`taskboard: planner persona failed ${messageOf(e)}`);
    }
  } else {
    opts.logErr("taskboard: systemPrompt service unavailable; planner persona not applied");
  }
  let tools;
  try {
    tools = agentCtx.get("tools");
  } catch {
  }
  if (tools !== void 0 && tools !== null && typeof tools.restrict === "function") {
    for (const name2 of PLANNER_DENIED_TOOLS) {
      try {
        tools.restrict({ deny: [name2] });
        result.denied.push(name2);
      } catch {
      }
    }
  } else {
    opts.logErr("taskboard: tools service unavailable; planner tool fence not applied");
  }
  if (opts.board !== void 0) {
    if (systemPrompt !== void 0 && systemPrompt !== null && typeof systemPrompt.context === "function") {
      try {
        systemPrompt.context({
          name: PLANNER_BOARD_CONTEXT_NAME,
          order: 70,
          text: () => {
            try {
              return opts.board();
            } catch (e) {
              opts.logErr(`taskboard: board context render failed ${messageOf(e)}`);
              return "";
            }
          }
        });
        result.board = true;
      } catch (e) {
        opts.logErr(`taskboard: planner board context failed ${messageOf(e)}`);
      }
    } else {
      opts.logErr("taskboard: systemPrompt.context unavailable; board injection not applied");
    }
  }
  opts.log(`taskboard: planner composed (persona=${result.persona}, denied=${result.denied.length} tools, board=${result.board})`);
  return result;
}

// src/chat.ts
function textOf(content) {
  if (!Array.isArray(content)) return "";
  return content.filter((b) => !!b && typeof b === "object" && b.type === "text").map((b) => typeof b.text === "string" ? b.text : "").join("");
}
function payloadOf(event) {
  if (event === null || typeof event !== "object") return {};
  const data = event.data;
  return data !== null && typeof data === "object" ? data : {};
}
function normItems(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter((i) => i !== null && typeof i === "object" && Number.isFinite(i.seq) && typeof i.kind === "string");
}
var REVIEW_DESC_LINES = 12;
var AUTO_REVIEW_AUTHOR = "taskboard:auto-review";
function buildReviewTurnMessage(store, task) {
  const descLines = task.description === "" ? [] : task.description.split("\n");
  const desc = descLines.length === 0 ? "\uFF08\u65E0\u63CF\u8FF0\uFF09" : descLines.slice(0, REVIEW_DESC_LINES).join("\n") + (descLines.length > REVIEW_DESC_LINES ? "\n\u2026\uFF08\u63CF\u8FF0\u8FC7\u957F\u5DF2\u622A\u65AD\uFF0C\u5B8C\u6574\u5185\u5BB9\u8BF7 taskboard_get \u67E5\u770B\uFF09" : "");
  let checklist;
  for (const c of store.comments) {
    if (c.taskId === task.id && c.kind === ACCEPTANCE_CHECKLIST_KIND) checklist = c;
  }
  const checklistPrefix = `## ${ACCEPTANCE_CHECKLIST_TITLE}

`;
  const checklistText = checklist === void 0 ? "\uFF08\u65E0\u6E05\u5355\uFF0C\u8BF7\u5148\u6309\u4EFB\u52A1\u63CF\u8FF0\u81EA\u884C\u62DF\u5B9A\u6838\u5BF9\u70B9\uFF09" : (checklist.body.startsWith(checklistPrefix) ? checklist.body.slice(checklistPrefix.length) : checklist.body).trim();
  let result;
  const sid = typeof task.sessionId === "string" && task.sessionId !== "" ? task.sessionId : null;
  for (const c of store.comments) {
    if (c.taskId !== task.id || c.system === true || c.kind === ACCEPTANCE_CHECKLIST_KIND) continue;
    if (sid !== null && c.author !== sid) continue;
    result = c;
  }
  return [
    `\u3010AIDO \u81EA\u52A8\u9A8C\u6536\u56DE\u5408\u3011\u4EFB\u52A1 ${task.identifier}\u300C${task.title}\u300D\u7684 Worker \u5DF2\u63D0\u4EA4\u9A8C\u6536\uFF08in_review\uFF09\u3002\u8BE5\u4EFB\u52A1\u7684\u6709\u6548\u9A8C\u6536\u4EBA\u662F\u89C4\u5212\u52A9\u624B\uFF08\u653E\u6743\u751F\u6548\uFF09\uFF0C\u8BF7\u4F60\u5B8C\u6210\u9A8C\u6536\u88C1\u51B3\u3002`,
    "",
    "## \u4EFB\u52A1\u4FE1\u606F",
    `- \u7F16\u53F7: ${task.identifier}`,
    `- task_id\uFF08opaque id\uFF09: ${task.id}`,
    `- \u6807\u9898: ${task.title}`,
    `- \u5F53\u524D\u7248\u672C: ${task.version}\uFF08\u88C1\u51B3\u524D\u5148 taskboard_get \u5B9E\u8BFB\uFF0C\u4EE5\u5B9E\u8BFB\u7248\u672C\u4E3A\u51C6\uFF09`,
    "- \u63CF\u8FF0\u6458\u8981:",
    desc,
    "",
    "## \u9A8C\u6536\u6E05\u5355",
    checklistText,
    "",
    "## Worker \u9A8C\u8BC1\u8BC1\u636E\uFF08verification \u5168\u6587\uFF09",
    task.reviewResult === "" ? "\uFF08\u672A\u9644\u9A8C\u8BC1\u8BC1\u636E\uFF09" : task.reviewResult,
    "",
    "## Worker \u63D0\u4EA4\u8BF4\u660E\uFF08result_comment \u5168\u6587\uFF09",
    result === void 0 ? "\uFF08\u672A\u627E\u5230\u63D0\u4EA4\u8BF4\u660E\uFF09" : `- [${result.author}] ${result.body}`,
    "",
    "## \u88C1\u51B3\u8981\u6C42",
    "1. \u5BF9\u7167\u9A8C\u6536\u6E05\u5355\u9010\u6B65\u6838\u5BF9\uFF1B\u53EF\u52A8\u7528 read/glob/grep \u7B49\u53EA\u8BFB\u5DE5\u5177\u4E0E\u8BFB\u4EE3\u7801\u590D\u6838\uFF0C\u4E5F\u53EF\u7528 taskboard_get / taskboard_list \u67E5\u770B\u4EFB\u52A1\u8BE6\u60C5\u4E0E\u5168\u90E8\u8BC4\u8BBA\u3002",
    "2. \u6838\u5BF9\u901A\u8FC7 \u2192 \u8C03\u7528 taskboard_accept\uFF08comment \u9644\u5BF9\u7167\u6E05\u5355\u7684\u9010\u9879\u8BC1\u636E\u7ED3\u8BBA\uFF09\uFF1B\u53D1\u73B0\u95EE\u9898 \u2192 \u8C03\u7528 taskboard_return\uFF08comment \u9644\u5177\u4F53\u7F3A\u9677\uFF1A\u54EA\u4E00\u6B65\u6E05\u5355\u6CA1\u8FC7\u3001\u671F\u671B vs \u5B9E\u9645\uFF09\u3002",
    "3. \u82E5\u5DE5\u5177\u5B88\u536B\u62D2\u7EDD\uFF08\u5982\u4EBA\u7C7B\u5DF2\u6536\u56DE\u653E\u6743\u3001CAS \u7248\u672C\u8FC7\u671F\uFF09\uFF0C\u4E0D\u8981\u91CD\u8BD5\u8F70\u70B8\uFF1A\u5411\u4EBA\u7C7B\u8BF4\u660E\u60C5\u51B5\uFF0C\u7531\u4EBA\u7C7B\u51B3\u5B9A\u540E\u7EED\u5904\u7406\u3002"
  ].join("\n");
}
function normalizeChatModelSelection(raw) {
  if (raw === null || typeof raw !== "object") return void 0;
  const provider = typeof raw.provider === "string" ? raw.provider.trim() : "";
  const model = typeof raw.model === "string" ? raw.model.trim() : "";
  if (provider === "" || model === "") return void 0;
  const out = { provider, model };
  const effort = raw.reasoningEffort;
  if (typeof effort === "string" && effort.trim() !== "") out.reasoningEffort = effort.trim();
  return out;
}
function reasoningView(raw) {
  const r = raw?.reasoning;
  if (r === null || typeof r !== "object") return void 0;
  const effortsRaw = r.efforts;
  if (!Array.isArray(effortsRaw)) return void 0;
  const efforts = effortsRaw.filter((e) => e !== null && typeof e === "object" && typeof e.id === "string" && e.id !== "" && typeof e.name === "string").map((e) => ({ id: e.id, name: e.name, ...typeof e.description === "string" ? { description: e.description } : {} }));
  if (efforts.length === 0) return void 0;
  const defaultEffort = r.defaultEffort;
  return { efforts, ...typeof defaultEffort === "string" && defaultEffort !== "" ? { defaultEffort } : {} };
}
function createChatAdvisor(deps) {
  const { g, log, logErr, store, projectPath, presets, linker, addComment, persist } = deps;
  const metas = /* @__PURE__ */ new Map();
  const feeds = /* @__PURE__ */ new Map();
  const live = /* @__PURE__ */ new Map();
  const modelSelections = /* @__PURE__ */ new Map();
  const modelRefs = /* @__PURE__ */ new Map();
  const metaIdByDshSession = /* @__PURE__ */ new Map();
  const recentCalls = /* @__PURE__ */ new Map();
  const reviewNotified = /* @__PURE__ */ new Set();
  let createSeq = 0;
  const now = () => (/* @__PURE__ */ new Date()).toISOString();
  function effectiveSelection(projectId) {
    return modelSelections.get(projectId) ?? readModelSelection(g);
  }
  const fsService = g.get("fs");
  let writeChain = Promise.resolve();
  let dirty = false;
  const hydrated = fsService === void 0 ? Promise.resolve() : hydrate();
  async function hydrate() {
    try {
      const target = await fsService.resolve(CHAT_STORE_PATH);
      const blob = JSON.parse(await fsService.readText(target));
      if (blob === null || typeof blob !== "object") return;
      let restored = 0;
      if (blob.sessions !== null && typeof blob.sessions === "object") {
        for (const [metaId, saved] of Object.entries(blob.sessions)) {
          if (saved === null || typeof saved !== "object" || typeof saved.projectId !== "string" || saved.projectId === "") continue;
          const items = normItems(saved.items);
          if (typeof metas.get(metaId) !== "undefined") continue;
          metas.set(metaId, {
            id: metaId,
            projectId: saved.projectId,
            title: typeof saved.title === "string" && saved.title !== "" ? saved.title : "\u4F1A\u8BDD",
            createdAt: typeof saved.createdAt === "string" ? saved.createdAt : now(),
            lastActiveAt: typeof saved.lastActiveAt === "string" ? saved.lastActiveAt : now(),
            // DSH-52：恢复复活续聊目标（v3 存量无此字段 = 「待创建」，不迁移报错）
            ...typeof saved.dshSessionId === "string" && saved.dshSessionId !== "" ? { dshSessionId: saved.dshSessionId } : {}
          });
          const clipped = items.slice(-CHAT_FEED_MAX);
          const seq = clipped.reduce((max, i) => Math.max(max, i.seq), Number(saved.seq) || 0);
          feeds.set(metaId, { seq, items: clipped, busy: false });
          restored += 1;
        }
      }
      if (blob.projects !== null && typeof blob.projects === "object") {
        for (const [projectId, saved] of Object.entries(blob.projects)) {
          if (saved === null || typeof saved !== "object" || !Array.isArray(saved.items)) continue;
          const metaId = `legacy-${projectId}`;
          if (metas.has(metaId)) continue;
          const items = normItems(saved.items);
          if (items.length === 0) continue;
          const clipped = items.slice(-CHAT_FEED_MAX);
          const seq = clipped.reduce((max, i) => Math.max(max, i.seq), Number(saved.seq) || 0);
          metas.set(metaId, { id: metaId, projectId, title: "\u5386\u53F2\u4F1A\u8BDD", createdAt: now(), lastActiveAt: now() });
          feeds.set(metaId, { seq, items: clipped, busy: false });
          restored += 1;
        }
      }
      if (blob.modelSelections !== null && typeof blob.modelSelections === "object") {
        for (const [projectId, raw] of Object.entries(blob.modelSelections)) {
          const sel = normalizeChatModelSelection(raw);
          if (sel !== void 0) modelSelections.set(projectId, sel);
        }
      }
      if (restored > 0) log(`taskboard: chat sessions restored: ${restored}`);
    } catch (error) {
      log(`taskboard: chat sessions starting empty (${messageOf(error)})`);
    }
  }
  function persistNow() {
    if (fsService === void 0) return;
    dirty = false;
    writeChain = writeChain.then(async () => {
      await hydrated;
      try {
        const byProject = /* @__PURE__ */ new Map();
        for (const m of metas.values()) {
          const list = byProject.get(m.projectId) ?? [];
          list.push(m);
          byProject.set(m.projectId, list);
        }
        const dropped = /* @__PURE__ */ new Set();
        for (const [, list] of byProject) {
          if (list.length <= CHAT_SESSIONS_MAX_PER_PROJECT) continue;
          const sorted = list.slice().sort((a, b) => a.lastActiveAt.localeCompare(b.lastActiveAt));
          for (const m of sorted.slice(0, sorted.length - CHAT_SESSIONS_MAX_PER_PROJECT)) dropped.add(m.id);
        }
        const sessions = {};
        for (const [metaId, m] of metas) {
          if (dropped.has(metaId)) continue;
          const f = feeds.get(metaId);
          if (f === void 0 || f.items.length === 0) continue;
          sessions[metaId] = {
            projectId: m.projectId,
            title: m.title,
            createdAt: m.createdAt,
            lastActiveAt: m.lastActiveAt,
            seq: f.seq,
            items: f.items,
            // DSH-52：随快照写出复活续聊目标（undefined 时 JSON.stringify 自动省略，与 v3 形态兼容）
            dshSessionId: m.dshSessionId
          };
        }
        const target = await fsService.resolve(CHAT_STORE_PATH);
        const modelSelectionsJson = {};
        for (const [pid, sel] of modelSelections) modelSelectionsJson[pid] = sel;
        await fsService.writeText(target, JSON.stringify({ version: 4, sessions, modelSelections: modelSelectionsJson }));
      } catch (error) {
        logErr(`taskboard: chat persist failed ${messageOf(error)}`);
      }
    });
  }
  const feedOf = (metaId) => {
    let f = feeds.get(metaId);
    if (f === void 0) {
      f = { seq: 0, items: [], busy: false };
      feeds.set(metaId, f);
    }
    return f;
  };
  const push = (metaId, item) => {
    const f = feedOf(metaId);
    f.items.push({ ...item, seq: ++f.seq });
    if (f.items.length > CHAT_FEED_MAX) f.items.splice(0, f.items.length - CHAT_FEED_MAX);
    dirty = true;
  };
  const metasOf = (projectId) => [...metas.values()].filter((m) => m.projectId === projectId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const defaultMetaId = (projectId) => {
    const current = live.get(projectId);
    if (current !== void 0) return current.metaId;
    let best = null;
    for (const m of metas.values()) {
      if (m.projectId !== projectId) continue;
      if (best === null || m.lastActiveAt > best.lastActiveAt || m.lastActiveAt === best.lastActiveAt && m.createdAt > best.createdAt) best = m;
    }
    return best?.id ?? null;
  };
  const touchMeta = (metaId) => {
    const m = metas.get(metaId);
    if (m === void 0) return;
    m.lastActiveAt = now();
    dirty = true;
  };
  function createMeta(projectId) {
    const title = `\u4F1A\u8BDD ${metasOf(projectId).length + 1}`;
    const meta = { id: `chatm-${Date.now().toString(36)}-${uuid().slice(0, 8)}`, projectId, title, createdAt: now(), lastActiveAt: now() };
    metas.set(meta.id, meta);
    feedOf(meta.id);
    dirty = true;
    return meta;
  }
  function archiveLive(projectId, exceptMetaId) {
    const current = live.get(projectId);
    if (current === void 0 || current.metaId === exceptMetaId) return;
    live.delete(projectId);
    if (current.creating !== null) {
      current.creating.then(() => {
        try {
          current.handle.dispose();
        } catch {
        }
      }).catch(() => {
      });
      return;
    }
    try {
      current.handle.dispose();
    } catch (e) {
      logErr(`taskboard: chat archive dispose failed ${String(e)}`);
    }
  }
  function makeChatSetup(cwd, projectId, presetId, modelRef) {
    return async (agentCtx) => {
      try {
        if (g.agentPresets !== void 0) await g.agentPresets.mount(agentCtx, presetId);
      } catch (e) {
        logErr(`taskboard: chat preset mount failed ${messageOf(e)}`);
      }
      installModelSelection(agentCtx, modelRef);
      composePlanner(agentCtx, {
        cwd,
        log,
        logErr,
        board: () => renderBoardContext({ store, projectId })
      });
    };
  }
  async function ensureLive(projectId, metaId) {
    const current = live.get(projectId);
    if (current !== void 0 && current.metaId === metaId) {
      if (current.creating !== null) await current.creating;
      return live.get(projectId);
    }
    archiveLive(projectId, metaId);
    const cwd = projectPath(projectId);
    const project = findProject(store, projectId);
    const selection = effectiveSelection(projectId);
    const freshSessionId = `${CHAT_SESSION_PREFIX}${projectId}-${++createSeq}-${uuid().slice(0, 8)}`;
    const presetId = await presets.resolveWorkerPreset(project.presetId ?? presets.defaultId);
    const feed = feedOf(metaId);
    const modelRef = modelRefs.get(projectId) ?? { current: selection, pinned: selection };
    modelRef.pinned = selection;
    modelRef.current = selection;
    modelRefs.set(projectId, modelRef);
    const resumeSessionId = metas.get(metaId)?.dshSessionId ?? "";
    const setup = makeChatSetup(cwd, projectId, presetId, modelRef);
    const pending = {
      metaId,
      dshSessionId: resumeSessionId !== "" ? resumeSessionId : freshSessionId,
      handle: { dispose() {
      }, agent: { followup() {
      } } },
      creating: null
    };
    const creating = (async () => {
      if (g.agents === void 0) throw Object.assign(new Error("agents service unavailable"), { code: "CHAT_UNAVAILABLE" });
      if (selection === void 0) throw Object.assign(new Error("no model selection (host & project)"), { code: "CHAT_UNAVAILABLE" });
      let handle = null;
      let sessionId = freshSessionId;
      let resumeFailed = "";
      if (resumeSessionId !== "" && typeof g.agents.resume === "function") {
        try {
          handle = await g.agents.resume({
            resumeSessionId,
            agentOptions: { provider: selection.provider, model: selection.model },
            setup
          });
          sessionId = resumeSessionId;
        } catch (e) {
          resumeFailed = messageOf(e);
          logErr(`taskboard: chat resume ${resumeSessionId} failed (${resumeFailed}); falling back to fresh session`);
        }
      }
      if (handle === null) {
        handle = await g.agents.create({
          sessionId,
          meta: { cwd, agentPreset: presetId },
          agentOptions: { provider: selection.provider, model: selection.model },
          setup
        });
      }
      linker.attachWorkerSession(sessionId, cwd);
      try {
        const titleService = g.sessionTitle;
        const session = handle.agent?.session;
        if (titleService?.rename !== void 0 && session !== void 0 && session !== null) {
          titleService.rename(session, `AIDO \u89C4\u5212\u52A9\u624B \xB7 ${project.name}`);
        }
      } catch {
      }
      log(`taskboard: planner chat session ${sessionId === resumeSessionId ? "resumed" : "created"} ${sessionId} for project ${project.name} cwd=${cwd} preset=${presetId}`);
      pending.handle = handle;
      pending.dshSessionId = sessionId;
      metaIdByDshSession.set(sessionId, metaId);
      if (sessionId === resumeSessionId) {
        push(metaId, { kind: "notice", text: "\u4F1A\u8BDD\u5DF2\u6062\u590D\uFF08\u4E0A\u4E0B\u6587\u5B8C\u6574\u56DE\u8F7D\uFF09" });
      } else {
        if (resumeFailed !== "") {
          push(metaId, { kind: "notice", text: `\u539F\u4F1A\u8BDD\u4E0A\u4E0B\u6587\u65E0\u6CD5\u6062\u590D\uFF08${resumeFailed}\uFF09\uFF0C\u5DF2\u65B0\u5F00\u4F1A\u8BDD\u7EE7\u7EED` });
        }
        push(metaId, { kind: "notice", text: `AIDO \u89C4\u5212\u52A9\u624B\u5DF2\u5C31\u7EEA \xB7 \u53EA\u7814\u7A76\u4E0D\u6267\u884C \xB7 \u770B\u677F\u6570\u636E\u5DF2\u5B9E\u65F6\u6CE8\u5165 \xB7 \u5DE5\u4F5C\u76EE\u5F55 ${cwd}` });
      }
      const meta = metas.get(metaId);
      if (meta !== void 0 && meta.dshSessionId !== sessionId) {
        meta.dshSessionId = sessionId;
        dirty = true;
      }
      feed.busy = false;
    })();
    pending.creating = creating;
    live.set(projectId, pending);
    creating.catch(() => {
      if (live.get(projectId) === pending) live.delete(projectId);
    });
    await creating;
    if (live.get(projectId) === pending) pending.creating = null;
    return live.get(projectId);
  }
  function officialCallView(name2, rawArgs) {
    const tools = g.tools;
    if (tools?.get === void 0) return void 0;
    let def;
    try {
      def = tools.get(name2);
    } catch {
      return void 0;
    }
    if (def?.presentCall === void 0) return void 0;
    try {
      const args = typeof rawArgs === "string" ? JSON.parse(rawArgs) : rawArgs;
      const view = def.presentCall(args);
      return view !== null && typeof view === "object" ? view : void 0;
    } catch {
      return void 0;
    }
  }
  function officialResultView(callId, d) {
    const call = recentCalls.get(callId);
    if (call === void 0) return void 0;
    const tools = g.tools;
    if (tools?.get === void 0) return void 0;
    let def;
    try {
      def = tools.get(call.name);
    } catch {
      return void 0;
    }
    if (def?.presentResult === void 0) return void 0;
    try {
      const message = d.message;
      const block = Array.isArray(message?.content) ? message.content[0] : void 0;
      if (block === null || typeof block !== "object") return void 0;
      const b = block;
      const view = def.presentResult(call.args, { content: b.content, isError: b.isError === true });
      return view !== null && typeof view === "object" ? view : void 0;
    } catch {
      return void 0;
    }
  }
  function rememberCall(callId, name2, rawArgs) {
    if (callId === "") return;
    recentCalls.delete(callId);
    recentCalls.set(callId, { name: name2, args: typeof rawArgs === "string" ? safeParse(rawArgs) : rawArgs });
    if (recentCalls.size > CHAT_RECENT_CALLS_CAP) {
      const oldest = recentCalls.keys().next().value;
      if (oldest !== void 0) recentCalls.delete(oldest);
    }
  }
  function safeParse(raw) {
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  if (typeof g.on === "function") {
    g.effect(() => g.on("session/event", (...args) => {
      const session = args[0];
      const event = args[1];
      if (session === void 0 || event === void 0 || typeof session.id !== "string") return;
      const metaId = metaIdByDshSession.get(session.id);
      if (metaId === void 0) return;
      const d = payloadOf(event);
      switch (event.type) {
        case "user/message": {
          const text = textOf(d.content);
          if (text !== "") push(metaId, { kind: "user", text });
          break;
        }
        case "assistant/chunk": {
          const chunk = d.chunk;
          if (chunk?.type === "text-delta" && typeof chunk.text === "string" && chunk.text !== "") {
            push(metaId, { kind: "delta", text: chunk.text });
          }
          break;
        }
        case "assistant/message": {
          const message = d.message;
          const text = textOf(message?.content);
          if (text !== "") push(metaId, { kind: "assistant", text });
          break;
        }
        case "tool/call": {
          const name2 = typeof d.name === "string" && d.name !== "" ? d.name : "tool";
          const callId = typeof d.callId === "string" ? d.callId : "";
          rememberCall(callId, name2, d.arguments);
          const view = officialCallView(name2, d.arguments);
          const title = typeof view?.title === "string" && view.title !== "" ? view.title : name2;
          push(metaId, view !== void 0 ? { kind: "tool", name: name2, ...callId !== "" ? { callId } : {}, title, ...typeof view.card === "string" ? { card: view.card } : {} } : { kind: "tool", name: name2, ...callId !== "" ? { callId } : {}, title });
          break;
        }
        case "tool/result": {
          const message = d.message;
          const callId = typeof message?.source?.callId === "string" ? message.source.callId : "";
          if (callId === "") break;
          const call = recentCalls.get(callId);
          const block = Array.isArray(d.message?.content) ? d.message.content[0] : void 0;
          const error = block?.isError === true;
          const view = officialResultView(callId, d);
          push(metaId, {
            kind: "toolend",
            callId,
            name: call?.name,
            error,
            ...typeof view?.title === "string" && view.title !== "" ? { title: view.title } : {}
          });
          break;
        }
        case "turn/start":
          feedOf(metaId).busy = true;
          dirty = true;
          push(metaId, { kind: "turn", phase: "start" });
          break;
        case "turn/end":
          feedOf(metaId).busy = false;
          dirty = true;
          push(metaId, { kind: "turn", phase: "end" });
          break;
        default:
          break;
      }
    }), "taskboard: chat session/event feed");
  } else {
    logErr("taskboard: ctx.on unavailable; AIDO chat will send without streaming feed");
  }
  function degradeReviewNotify(task, reason) {
    logErr(`taskboard: planner review turn not delivered for ${task.identifier}: ${reason}; task stays in_review for human acceptance`);
    try {
      addComment?.(task, AUTO_REVIEW_AUTHOR, `\u81EA\u52A8\u9A8C\u6536\u56DE\u5408\u6295\u9012\u5931\u8D25\uFF08${reason}\uFF09\uFF0C\u8BF7\u4EBA\u7C7B\u9A8C\u6536\u3002`, true);
      persist?.();
    } catch {
    }
  }
  function notifySubmittedForReview(task) {
    const dedupKey = `${task.id}:${task.version}`;
    if (reviewNotified.has(dedupKey)) return;
    reviewNotified.add(dedupKey);
    try {
      const chat = live.get(task.projectId);
      if (chat === void 0 || chat.creating !== null) {
        degradeReviewNotify(task, "\u9879\u76EE\u6682\u65E0\u5C31\u7EEA\u7684\u89C4\u5212\u52A9\u624B\u4F1A\u8BDD");
        return;
      }
      chat.handle.agent.followup({
        id: uuid(),
        role: "user",
        content: [{ type: "text", text: buildReviewTurnMessage(store, task) }],
        source: { kind: "taskboard", taskId: task.id }
      });
      touchMeta(chat.metaId);
      log(`taskboard: planner review turn delivered for ${task.identifier} (session ${chat.dshSessionId})`);
    } catch (e) {
      degradeReviewNotify(task, messageOf(e));
    }
  }
  return {
    /** 会话列表 + 默认查看会话 + 忙闲 + 当前生效模型选择（client 打开面板时问询） */
    status(args) {
      const projectId = typeof args.projectId === "string" ? args.projectId : "";
      const viewId = defaultMetaId(projectId);
      const current = live.get(projectId);
      return {
        ready: current !== void 0,
        busy: viewId !== null && feeds.get(viewId)?.busy === true,
        sessionId: viewId,
        sessions: metasOf(projectId).map((m) => ({
          id: m.id,
          title: m.title,
          createdAt: m.createdAt,
          lastActiveAt: m.lastActiveAt,
          live: current?.metaId === m.id
        })),
        // DSH-45：生效选择与是否自定义（client 旧 host 兼容按缺失处理，非强制字段）
        effective: effectiveSelection(projectId) ?? null,
        custom: modelSelections.has(projectId)
      };
    },
    /** 新建会话：归档旧活 Agent（feed 保留回看），创建元会话 + 活 Agent 并设为当前查看 */
    async new(args) {
      const projectId = typeof args.projectId === "string" ? args.projectId : "";
      if (projectId === "") throw Object.assign(new Error("projectId required"), { code: "TASK_INVALID_INPUT" });
      findProject(store, projectId);
      const meta = createMeta(projectId);
      await ensureLive(projectId, meta.id);
      return { ok: true, sessionId: meta.id };
    },
    /** 发送一条人类消息（sessionId 缺省 = 最近活跃会话；都没有则懒创建「会话 1」；归档会话自动复活） */
    async send(args) {
      const projectId = typeof args.projectId === "string" ? args.projectId : "";
      const text = typeof args.text === "string" ? args.text.trim() : "";
      if (projectId === "") throw Object.assign(new Error("projectId required"), { code: "TASK_INVALID_INPUT" });
      if (text === "") throw Object.assign(new Error("text required"), { code: "TASK_INVALID_INPUT" });
      findProject(store, projectId);
      let metaId = typeof args.sessionId === "string" && metas.has(args.sessionId) ? args.sessionId : defaultMetaId(projectId);
      if (metaId === null) metaId = createMeta(projectId).id;
      touchMeta(metaId);
      const chat = await ensureLive(projectId, metaId);
      chat.handle.agent.followup({
        id: uuid(),
        role: "user",
        content: [{ type: "text", text }],
        source: { kind: "user" }
      });
      return { ok: true, sessionId: metaId };
    },
    /** 增量拉取 feed（client 每 ~1.2s 轮询当前查看的会话；sessionId 缺省 = 最近活跃会话） */
    poll(args) {
      const projectId = typeof args.projectId === "string" ? args.projectId : "";
      const since = typeof args.since === "number" && Number.isFinite(args.since) ? args.since : 0;
      const requested = typeof args.sessionId === "string" && metas.has(args.sessionId) ? args.sessionId : null;
      const metaId = requested ?? (projectId !== "" ? defaultMetaId(projectId) : null);
      const f = metaId !== null ? feeds.get(metaId) : void 0;
      return {
        items: f !== void 0 ? f.items.filter((i) => i.seq > since) : [],
        busy: f?.busy === true
      };
    },
    /** 打断当前回合（人类点「停止」；只打断当前项目的活 Agent） */
    cancel(args) {
      const projectId = typeof args.projectId === "string" ? args.projectId : "";
      const chat = live.get(projectId);
      if (chat === void 0) return { ok: false };
      try {
        chat.handle.agent.cancel?.({ kind: "user" });
        return { ok: true };
      } catch (e) {
        logErr(`taskboard: chat cancel failed ${messageOf(e)}`);
        return { ok: false };
      }
    },
    /**
     * DSH-51：自动验收回合投递（见上方 notifySubmittedForReview 实现）。
     * 放权任务交验即由 agent.ts 触发；无活会话/异常一律降级，绝不外抛。
     */
    notifySubmittedForReview,
    /**
     * DSH-45：模型目录 + 当前生效选择（client 模型选择器数据源）。
     * 经 ctx.get('llm') 按官方 buildModelCatalog 配方组装：listProviders × listModels ×
     * resolveModelInfo，单 provider 失败进 failures 不拖垮其余分组（空分组丢弃）。
     * llm 服务缺失 / listProviders 失败：groups/failures 置空降级，effective/custom 照常返回
     * （客户端降级为只读展示）。
     */
    async models(args) {
      const projectId = typeof args.projectId === "string" ? args.projectId : "";
      const llm = g.get("llm");
      const groups = [];
      const failures = [];
      if (llm !== void 0 && llm !== null && typeof llm.listProviders === "function" && typeof llm.listModels === "function" && typeof llm.resolveModelInfo === "function") {
        try {
          const providers = await llm.listProviders();
          const results = await Promise.all((Array.isArray(providers) ? providers : []).map(async (provider) => {
            try {
              if (provider === null || typeof provider !== "object" || typeof provider.id !== "string" || provider.id === "") {
                throw new Error("invalid provider entry");
              }
              const models = await llm.listModels(provider.id);
              const entries = await Promise.all((Array.isArray(models) ? models : []).map(async (model) => {
                if (model === null || typeof model !== "object" || typeof model.id !== "string" || model.id === "") {
                  throw new Error("invalid model entry");
                }
                const info = await llm.resolveModelInfo(provider.id, model.id);
                const reasoning = reasoningView(info);
                return {
                  id: model.id,
                  name: typeof model.name === "string" && model.name !== "" ? model.name : model.id,
                  ...reasoning !== void 0 ? { reasoning } : {}
                };
              }));
              return { kind: "group", group: { id: provider.id, name: provider.name, models: entries } };
            } catch (error) {
              return {
                kind: "failure",
                failure: {
                  id: provider !== null && typeof provider === "object" && typeof provider.id === "string" ? provider.id : "?",
                  name: provider !== null && typeof provider === "object" && typeof provider.name === "string" ? provider.name : "?",
                  message: messageOf(error)
                }
              };
            }
          }));
          for (const r of results) {
            if (r.kind === "group") {
              if (r.group.models.length > 0) groups.push(r.group);
            } else {
              failures.push(r.failure);
            }
          }
        } catch (error) {
          logErr(`taskboard: chat model catalog failed ${messageOf(error)}`);
        }
      }
      const effective = effectiveSelection(projectId);
      return {
        groups,
        failures,
        effective: effective !== void 0 ? { ...effective } : null,
        custom: modelSelections.has(projectId)
      };
    },
    /**
     * DSH-45：设置/清除项目级「规划助手模型选择」。
     * - provider/model **缺省**（键不存在/undefined）= 清除自定义、恢复「跟随主机」；
     * - **提供了** provider/model 则必须是非空串（trim 后采纳）——空串按验收口径视为非法输入
     *   拒绝（TASK_INVALID_INPUT），与「缺省=清除」区分，防止客户端 bug 静默丢配置；
     * - reasoningEffort 整体替换语义（官方清除口径）：新选择不带 effort（空串/缺省）= 无档位，
     *   旧 effort 不保留——客户端换到无推理档位模型时只传 provider/model 即完成清除。
     * 写入项目级配置并 persist；活 Agent 存在时同步原地更新其 ref.current（下一次模型步生效），
     * 清除时 current 回退创建时钉住的 pinned。返回生效选择与是否自定义。
     */
    async setmodel(args) {
      const projectId = typeof args.projectId === "string" ? args.projectId : "";
      if (projectId === "") throw Object.assign(new Error("projectId required"), { code: "TASK_INVALID_INPUT" });
      findProject(store, projectId);
      const hasProvider = args.provider !== void 0 && args.provider !== null;
      const hasModel = args.model !== void 0 && args.model !== null;
      if (!hasProvider && !hasModel) {
        if (modelSelections.delete(projectId)) dirty = true;
        const ref2 = modelRefs.get(projectId);
        if (ref2 !== void 0) ref2.current = ref2.pinned;
        const effective = ref2?.current ?? readModelSelection(g);
        return { effective: effective !== void 0 ? { ...effective } : null, custom: false };
      }
      const provider = typeof args.provider === "string" ? args.provider.trim() : "";
      const model = typeof args.model === "string" ? args.model.trim() : "";
      if (provider === "" || model === "") {
        throw Object.assign(new Error("provider/model required (empty string is invalid; omit both to reset)"), { code: "TASK_INVALID_INPUT" });
      }
      if (provider.length > CHAT_MODEL_FIELD_MAX || model.length > CHAT_MODEL_FIELD_MAX) {
        throw Object.assign(new Error(`provider/model too long (max ${CHAT_MODEL_FIELD_MAX})`), { code: "TASK_INVALID_INPUT" });
      }
      const effort = typeof args.reasoningEffort === "string" && args.reasoningEffort.trim() !== "" ? args.reasoningEffort.trim() : void 0;
      if (effort !== void 0 && effort.length > CHAT_MODEL_FIELD_MAX) {
        throw Object.assign(new Error(`reasoningEffort too long (max ${CHAT_MODEL_FIELD_MAX})`), { code: "TASK_INVALID_INPUT" });
      }
      const sel = effort !== void 0 ? { provider, model, reasoningEffort: effort } : { provider, model };
      modelSelections.set(projectId, sel);
      dirty = true;
      const ref = modelRefs.get(projectId);
      if (ref !== void 0) ref.current = { ...sel };
      return { effective: { ...sel }, custom: true };
    },
    /** 周期落盘扫描：自上次写入以来有变化才写（叠住 delta 突发） */
    saveTick() {
      if (!dirty) return;
      persistNow();
    },
    /** 插件停止时回收全部对话会话（含仍在创建中的：等落定后 dispose 同一条目）；回收前冲洗落盘 */
    disposeAll() {
      if (dirty) persistNow();
      for (const chat of live.values()) {
        if (chat.creating !== null) {
          chat.creating.then(() => {
            try {
              chat.handle.dispose();
            } catch {
            }
          }).catch(() => {
          });
          continue;
        }
        try {
          chat.handle.dispose();
        } catch (e) {
          logErr(`taskboard: chat dispose failed ${String(e)}`);
        }
      }
      live.clear();
      metaIdByDshSession.clear();
      recentCalls.clear();
      modelRefs.clear();
    }
  };
}

// src/index.ts
var name = "@vlln/dsh-plugin-taskboard";
var inject = [
  "timer",
  "agents",
  "agentDefaultModel",
  "sandboxPolicy",
  "workspaceRegistry",
  "agentPresets",
  "sessionPersistence",
  "sessionTitle",
  "webServer",
  "tools"
];
function apply(ctx) {
  const g = ctx;
  const log = (m) => {
    try {
      g.logger?.info(m);
    } catch {
    }
  };
  const logErr = (m) => {
    try {
      g.logger?.error(m);
    } catch {
    }
  };
  const storage = createStore(g, log, logErr);
  const presets = createPresetRegistry(g, logErr);
  const domain = createDomain({ store: storage.store, persist: storage.persist, presets });
  const linker = createSessionLinker({ g, log, logErr });
  const sessionView = createSessionView({ g, logErr, store: storage.store });
  const chat = createChatAdvisor({
    g,
    log,
    logErr,
    store: storage.store,
    projectPath: storage.projectPath,
    presets,
    linker,
    addComment: domain.addComment,
    persist: storage.persist
  });
  const agentOps = createAgentOps({
    store: storage.store,
    persist: storage.persist,
    domain,
    // DSH-51：放权任务（effectiveAcceptanceBy='planner'，含默认放权的子任务）交验 →
    // 自动给该项目的活规划助手投结构化验收回合（无活会话/异常在 chat 侧降级，不影响交验）
    notifySubmittedForReview: chat.notifySubmittedForReview,
    logErr
  });
  const scheduler = createScheduler({
    g,
    log,
    logErr,
    store: storage.store,
    syncWorkspaces: storage.syncWorkspaces,
    projectPath: storage.projectPath,
    presets,
    linker,
    sessionView,
    persist: storage.persist,
    // DSH-14/29：依赖序——先派依赖项（未完成子任务与 dependsOn 前置），依赖全部解除后才派本任务；
    // 指令带关联上下文（主任务归属 + 子任务/前置依赖清单）
    hasOpenDependencies: domain.hasOpenDependencies,
    relatedOf: domain.relatedOf,
    // DSH-21 修复：返工续聊目标会话 live 宽限超窗回落全新会话时，在任务上留系统评论
    addComment: domain.addComment
  });
  const rpcHandler = createRpcHandler({
    loaded: storage.loaded,
    store: storage.store,
    persist: storage.persist,
    syncWorkspaces: storage.syncWorkspaces,
    domain,
    scheduler,
    presets,
    sessionView,
    chat
  });
  g.effect(
    () => g.webServer.register({ kind: "prefix", path: "/taskboard-rpc", handler: rpcHandler }),
    "taskboard: rpc route"
  );
  registerTools(g, buildToolDefs(domain, agentOps));
  g.effect(function() {
    const stop = g.interval(() => {
      storage.loaded.then(scheduler.autoTick, () => {
      });
    }, AUTO_INTERVAL_MS);
    return () => {
      stop();
    };
  }, "taskboard: automation scheduler");
  g.effect(() => () => {
    scheduler.disposeAll();
  }, "taskboard: dispose automation workers");
  g.effect(() => () => {
    chat.disposeAll();
  }, "taskboard: dispose chat sessions");
  g.effect(function() {
    const stop = g.interval(() => {
      chat.saveTick();
    }, CHAT_SAVE_INTERVAL_MS);
    return () => {
      stop();
    };
  }, "taskboard: chat feed persistence");
  g.effect(function() {
    storage.loaded.then(function() {
      const released = releaseStaleAutoClaims(storage.store, domain.touch, domain.addComment, log);
      if (released > 0) storage.persist();
    }, () => {
    });
  }, "taskboard: stale auto-claim recovery");
  g.effect(function() {
    storage.loaded.then(function() {
      return linker.backfillWorkerSessions().then(function(n) {
        if (n > 0) log(`taskboard: backfilled ${n} worker session(s) into workspace groups`);
      });
    }, () => {
    });
  }, "taskboard: worker session group backfill");
  log(`taskboard: static bundle ready (${storage.store.projects.length} projects, ${storage.store.tasks.length} tasks)`);
}
export {
  apply,
  inject,
  name
};
