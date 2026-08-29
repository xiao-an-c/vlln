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
        if (Array.isArray(data.comments)) store.comments = data.comments;
        if (data.seq !== null && typeof data.seq === "object") store.seq = data.seq;
        if (data.automation !== null && typeof data.automation === "object") store.automation = data.automation;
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

// src/types.ts
var STATUSES = ["backlog", "todo", "in_progress", "in_review", "blocked", "done", "canceled"];
var PRIORITIES = ["low", "medium", "high", "urgent"];
var PAGE_SIZE = 100;
var AUTO_INTERVAL_MS = 1e4;
var AUTO_MAX_PER_WORKSPACE = 1;
var AUTO_CLAIM_PREFIX = "taskboard-auto-";
var WORKER_PRESET = "standard";
var HUMAN_ACTIONS = {
  approve: { from: ["backlog"], to: "todo" },
  accept: { from: ["in_review"], to: "done" },
  return_todo: { from: ["in_review"], to: "todo" },
  unblock: { from: ["blocked"], to: "todo" },
  cancel: { from: ["backlog", "todo", "in_progress", "in_review", "blocked"], to: "canceled" },
  reopen: { from: ["done", "canceled"], to: "todo" }
};

// src/domain.ts
var MAX_COMMENTS_PER_TASK = 200;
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
      parentTaskId: t.parentTaskId ?? null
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
      parentTaskId
    };
    store.tasks.push(task);
    persist();
    return { task: publicTask(task), categories: publicCats(project) };
  }
  function applyFieldUpdate(task, args) {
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
      changed = true;
    }
    return changed;
  }
  function taskUpdate(args) {
    const task = casTask(args);
    if (!applyFieldUpdate(task, args)) {
      fail("TASK_INVALID_INPUT", "nothing to update: pass title/description/priority/categoryId/presetId/parentTaskId");
    }
    touch(task);
    persist();
    return { task: publicTask(task) };
  }
  function taskDelete(args) {
    const task = casTask(args);
    const removedComments = store.comments.filter((c) => c.taskId === task.id).length;
    for (const child of store.tasks) {
      if (child.parentTaskId === task.id) child.parentTaskId = null;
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
    if (!rule.from.includes(task.status)) fail("TASK_INVALID_TRANSITION", `${action} is not allowed from ${task.status}`);
    task.status = rule.to;
    if (rule.to !== "in_progress") task.claimedBy = null;
    touch(task);
    const note = optStr(args.reason, "reason", 2e3);
    if (note !== "") addComment(task, "human:web-client", note, true);
    persist();
    return { task: publicTask(task) };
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
    const subtasks = store.tasks.filter((t) => t.parentTaskId === task.id);
    return { task: publicTask(task), parent: parent !== void 0 ? relatedView(parent) : null, subtasks: subtasks.map(relatedView), comments };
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
    taskUpdate,
    taskDelete,
    categoryCreate,
    categoryRename,
    categoryDelete,
    humanTransition,
    humanComment,
    listTasks,
    taskDetail
  };
}

// src/agent.ts
var UNATTRIBUTED = "agent:unattributed";
function createAgentOps({ store, persist, domain }) {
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
    task.status = "in_review";
    task.reviewResult = verification;
    task.claimedBy = null;
    domain.addComment(task, actor, result, false);
    domain.touch(task);
    persist();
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
  return { toolActor, casTask, agentClaim, agentSubmitReview, agentBlock, agentRelease, agentComment };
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
  const { loaded, store, persist, syncWorkspaces, domain, scheduler, presets, sessionView } = deps;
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
    "taskboard.task.delete": domain.taskDelete,
    "taskboard.category.create": domain.categoryCreate,
    "taskboard.category.rename": domain.categoryRename,
    "taskboard.category.delete": domain.categoryDelete,
    "taskboard.automation": (a) => {
      const projectId = str(a.projectId, "projectId", 64);
      findProject(store, projectId);
      return { enabled: store.automation[projectId] === true, active: scheduler.autoActiveCount(projectId), ended: sessionView.recentlyEnded() };
    },
    "taskboard.automation.set": (a) => {
      const projectId = str(a.projectId, "projectId", 64);
      findProject(store, projectId);
      store.automation[projectId] = a.enabled === true;
      persist();
      if (store.automation[projectId]) scheduler.autoTick();
      return { enabled: store.automation[projectId] === true, active: scheduler.autoActiveCount(projectId), ended: sessionView.recentlyEnded() };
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
function buildToolDefs(domain, agentOps) {
  return [
    {
      name: "taskboard_list",
      description: "List bounded current tasks for one exact project_id. Read before selecting or mutating work. The result reports the matching total; pass offset to read past one page.",
      parameters: LIST_TOOL_PARAMETERS,
      execute: (args) => domain.listTasks(args)
    },
    {
      name: "taskboard_get",
      description: "Read the current task, its exact optimistic version, description, claim owner, parent/subtask links (parent = the task this one is linked under; subtasks = tasks linked under it), and comments before any write.",
      parameters: {
        type: "object",
        properties: { task_id: { type: "string", description: "Opaque task id or identifier" } },
        required: ["task_id"],
        additionalProperties: true
      },
      execute: (args) => domain.taskDetail(args)
    },
    {
      name: "taskboard_claim",
      description: "Atomically claim one eligible todo task after reading it. Pass the exact current version. Claim admission rechecks status and exclusive ownership against that version.",
      parameters: CAS_PARAMETERS,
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
      execute: (args, exec) => agentOps.agentComment(args, exec)
    },
    {
      name: "taskboard_submit_review",
      description: "Submit the in_progress task you own for human review, only after verified work. Requires verification evidence, a result comment, and the exact current version. This never accepts the task as done; only a human may accept. Write verification and result_comment in Markdown (the board renders Markdown): summarize what changed, how it was verified (commands + outcomes), files touched, and follow-up risks, using headings and bullet lists.",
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
      execute: (args, exec) => agentOps.agentSubmitReview(args, exec)
    },
    {
      name: "taskboard_block",
      description: "Block the in_progress task this session owns, with a concrete non-empty reason and the exact current version. A task you have not claimed can only be changed by a human.",
      parameters: CAS_WITH_REASON_PARAMETERS,
      execute: (args, exec) => agentOps.agentBlock(args, exec)
    },
    {
      name: "taskboard_release_claim",
      description: "Release only your own in_progress claim, recording a reason. Read the task first and pass its exact current version.",
      parameters: CAS_WITH_REASON_PARAMETERS,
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
function buildInstruction(task, cwd) {
  return [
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
    "\u6CE8\u610F\uFF1A",
    "- \u4F60\u7684\u56DE\u5408\u7ED3\u675F\u524D\u5FC5\u987B\u5DF2\u8C03\u7528 taskboard_submit_review \u6216 taskboard_block \u4E4B\u4E00\uFF0C\u8FD9\u662F\u786C\u6027\u8981\u6C42\u3002",
    "- \u6587\u4EF6\u5199\u5165\u7B49\u526F\u4F5C\u7528\u5FC5\u987B\u771F\u6B63\u6267\u884C\u5B8C\u6210\u540E\u518D\u62A5\u544A\uFF0C\u7981\u6B62\u5148\u62A5\u544A\u540E\u6267\u884C\u3002",
    "- \u53EA\u6709\u4EBA\u7C7B\u80FD\u5728\u770B\u677F\u4E0A\u9A8C\u6536\uFF0C\u4EFB\u52A1\u4E0D\u4F1A\u88AB\u4F60\u7F6E\u4E3A done\uFF1B\u4E0D\u8981\u4FEE\u6539\u4EFB\u52A1\u6807\u9898\u4E0E\u63CF\u8FF0\uFF1B\u4E0D\u8981\u8BA4\u9886\u5176\u4ED6\u4EFB\u52A1\u3002",
    "- \u8BC4\u8BBA\u3001verification\u3001result_comment \u4E00\u5F8B\u7528 Markdown \u4E66\u5199\uFF08\u770B\u677F\u6309 Markdown \u6E32\u67D3\uFF09\uFF1A",
    "  \u7528\u5C0F\u6807\u9898/\u5217\u8868/\u7C97\u4F53/\u8868\u683C\u7EC4\u7EC7\u5185\u5BB9\uFF0C\u547D\u4EE4\u4E0E\u8F93\u51FA\u653E\u8FDB\u4EE3\u7801\u5757\uFF1B\u7981\u6B62\u7EAF\u6587\u672C\u5927\u6BB5\u843D\u7CCA\u6210\u4E00\u56E2\u3002"
  ].join("\n");
}
function createScheduler(deps) {
  const { g, log, logErr, store, syncWorkspaces, projectPath, presets, linker, sessionView, persist } = deps;
  const autoHandles = /* @__PURE__ */ new Map();
  const autoPending = /* @__PURE__ */ new Set();
  const agentsService = g.agents;
  const presetsService = g.agentPresets;
  function currentModelSelection() {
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
  function autoActiveCount(projectId) {
    return store.tasks.filter(
      (t) => t.projectId === projectId && t.status === "in_progress" && t.claimedBy !== null && t.claimedBy.startsWith(AUTO_CLAIM_PREFIX)
    ).length;
  }
  function autoEligibleTask(projectId) {
    const eligible = store.tasks.filter((t) => t.projectId === projectId && t.status === "todo" && t.claimedBy === null);
    if (eligible.length === 0) return null;
    return eligible.reduce((oldest, t) => t.createdAt < oldest.createdAt ? t : oldest);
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
  async function runWorkerTurns(handle, task, sessionId) {
    handle.agent.followup({
      id: uuid(),
      role: "user",
      content: [{ type: "text", text: buildInstruction(task, projectPath(task.projectId)) }],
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
  async function spawnWorker(task) {
    const selection = currentModelSelection();
    if (selection === void 0 || agentsService === void 0) {
      logErr(`taskboard: no host model selection or agents service available; skip worker for ${task.identifier}`);
      return;
    }
    const cwd = projectPath(task.projectId);
    const presetId = await presets.resolveWorkerPreset(wantedPreset(task));
    const sessionId = AUTO_CLAIM_PREFIX + uuid();
    task.sessionId = sessionId;
    persist();
    let handle;
    try {
      handle = await agentsService.create({
        sessionId,
        meta: { cwd, agentPreset: presetId },
        agentOptions: { provider: selection.provider, model: selection.model },
        setup: async (agentCtx) => {
          if (presetsService !== void 0) await presetsService.mount(agentCtx, presetId);
          installModelSelection(agentCtx, { current: selection });
        }
      });
    } catch (e) {
      logErr(`taskboard: worker spawn failed ${messageOf(e)}`);
      return;
    }
    autoHandles.set(task.id, handle);
    linker.nameWorkerSession(handle, task);
    linker.attachWorkerSession(sessionId, cwd);
    log(`taskboard: worker session created ${sessionId} for ${task.identifier} cwd=${cwd} preset=${presetId} on ${selection.provider}/${selection.model}`);
    try {
      await runWorkerTurns(handle, task, sessionId);
    } catch (e) {
      logErr(`taskboard: worker turn failed ${messageOf(e)}`);
    } finally {
      autoHandles.delete(task.id);
      try {
        handle.dispose();
      } catch (e) {
        logErr(`taskboard: worker dispose failed ${String(e)}`);
      }
      sessionView.noteEnded(sessionId);
    }
  }
  function autoTick() {
    syncWorkspaces();
    presets.refresh();
    for (const projectId of Object.keys(store.automation)) {
      if (store.automation[projectId] !== true) continue;
      const known = store.projects.some((p) => p.id === projectId);
      if (!known) continue;
      if (autoActiveCount(projectId) >= AUTO_MAX_PER_WORKSPACE) continue;
      const task = autoEligibleTask(projectId);
      if (task === null || autoPending.has(task.id)) continue;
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
  function disposeAll() {
    for (const handle of autoHandles.values()) {
      try {
        handle.dispose();
      } catch (e) {
        logErr(`taskboard: worker dispose failed ${String(e)}`);
      }
    }
    autoHandles.clear();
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
  const agentOps = createAgentOps({ store: storage.store, persist: storage.persist, domain });
  const linker = createSessionLinker({ g, log, logErr });
  const sessionView = createSessionView({ g, logErr, store: storage.store });
  const scheduler = createScheduler({ g, log, logErr, store: storage.store, syncWorkspaces: storage.syncWorkspaces, projectPath: storage.projectPath, presets, linker, sessionView, persist: storage.persist });
  const rpcHandler = createRpcHandler({
    loaded: storage.loaded,
    store: storage.store,
    persist: storage.persist,
    syncWorkspaces: storage.syncWorkspaces,
    domain,
    scheduler,
    presets,
    sessionView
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
