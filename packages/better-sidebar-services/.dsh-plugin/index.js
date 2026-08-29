// src/config.ts
import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { isAbsolute, resolve } from "node:path";
var MAX_ROOTS = 20;
var MAX_CUSTOM = 30;
var ConfigStore = class {
  dir;
  file;
  constructor(dir) {
    this.dir = dir ?? join(homedir(), ".dsh", "better-sidebar-services");
    this.file = join(this.dir, "config.json");
  }
  /** 读取配置：文件缺失/损坏一律回退空配置（首次运行零配置可用）。 */
  load() {
    try {
      const raw = readFileSync(this.file, "utf8");
      return sanitize(JSON.parse(raw));
    } catch {
      return { roots: [], customTargets: [] };
    }
  }
  /** 原子落盘（tmp + rename），写入前 sanitize。 */
  save(cfg) {
    const clean = sanitize(cfg);
    mkdirSync(this.dir, { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(clean, null, 2)}
`, "utf8");
    renameSync(tmp, this.file);
    return clean;
  }
};
function sanitize(raw) {
  const out = { roots: [], customTargets: [] };
  if (!raw || typeof raw !== "object") return out;
  const obj = raw;
  if (Array.isArray(obj.roots)) {
    const seen = /* @__PURE__ */ new Set();
    for (const r of obj.roots) {
      if (typeof r !== "string" || !r.trim()) continue;
      const abs = isAbsolute(r) ? r : resolve(r);
      const norm = abs.replace(/\/+$/, "") || "/";
      if (seen.has(norm)) continue;
      seen.add(norm);
      out.roots.push(norm);
      if (out.roots.length >= MAX_ROOTS) break;
    }
  }
  if (Array.isArray(obj.customTargets)) {
    const seenIds = /* @__PURE__ */ new Set();
    for (const c of obj.customTargets) {
      if (!c || typeof c !== "object") continue;
      const o = c;
      const name2 = typeof o.name === "string" ? o.name.trim() : "";
      const cwd = typeof o.cwd === "string" && o.cwd.trim() ? o.cwd.trim() : homedir();
      const command = typeof o.command === "string" ? o.command.trim() : "";
      if (!name2 || !command) continue;
      let id = slugify(name2);
      let n = 2;
      while (seenIds.has(id)) id = `${slugify(name2)}-${n++}`;
      seenIds.add(id);
      const args = Array.isArray(o.args) ? o.args.filter((a) => typeof a === "string") : [];
      out.customTargets.push({ id, name: name2, cwd, command, args });
      if (out.customTargets.length >= MAX_CUSTOM) break;
    }
  }
  return out;
}
function slugify(s) {
  const base = s.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return base || "target";
}

// src/detectors/manifest.ts
import { existsSync, readFileSync as readFileSync2 } from "node:fs";
import { isAbsolute as isAbsolute2, join as join2, resolve as resolve2 } from "node:path";

// src/detectors/types.ts
function makeTarget(dir, kind, name2, command, args, description) {
  return {
    targetId: `${dir}#${kind}#${name2}`,
    kind,
    projectId: dir,
    rootId: dir,
    name: name2,
    command,
    args,
    cwd: dir,
    description
  };
}

// src/detectors/manifest.ts
var MANIFEST_FILE = "dsh.services.json";
var MAX_TARGETS = 30;
var MAX_GROUPS = 10;
function parseManifest(dir) {
  const file = join2(dir, MANIFEST_FILE);
  if (!existsSync(file)) return null;
  try {
    const raw = JSON.parse(readFileSync2(file, "utf8"));
    const out = { name: "", targets: [], groups: [] };
    if (typeof raw.name === "string") out.name = raw.name.trim();
    if (Array.isArray(raw.targets)) {
      const seen = /* @__PURE__ */ new Set();
      for (const t of raw.targets) {
        if (!t || typeof t !== "object") continue;
        const o = t;
        const name2 = typeof o.name === "string" ? o.name.trim() : "";
        const command = typeof o.command === "string" ? o.command.trim() : "";
        if (!name2 || !command || seen.has(name2)) continue;
        seen.add(name2);
        const cwd = typeof o.cwd === "string" && o.cwd.trim() ? o.cwd.trim() : ".";
        const env = {};
        if (o.env && typeof o.env === "object") {
          for (const [k, v] of Object.entries(o.env)) {
            if (typeof v === "string" || typeof v === "number") env[k] = String(v);
          }
        }
        out.targets.push({
          name: name2,
          command,
          args: Array.isArray(o.args) ? o.args.filter((a) => typeof a === "string") : [],
          cwd: isAbsolute2(cwd) ? cwd : resolve2(dir, cwd),
          env,
          port: typeof o.port === "number" && Number.isFinite(o.port) ? o.port : 0,
          desc: typeof o.desc === "string" ? o.desc : ""
        });
        if (out.targets.length >= MAX_TARGETS) break;
      }
    }
    if (Array.isArray(raw.groups)) {
      const valid = new Set(out.targets.map((t) => t.name));
      const seenGroups = /* @__PURE__ */ new Set();
      for (const g of raw.groups) {
        if (!g || typeof g !== "object") continue;
        const o = g;
        const gname = typeof o.name === "string" ? o.name.trim() : "";
        if (!gname || seenGroups.has(gname) || !Array.isArray(o.targets)) continue;
        const members = o.targets.filter((m) => typeof m === "string" && valid.has(m)).slice(0, MAX_TARGETS);
        if (!members.length) continue;
        seenGroups.add(gname);
        out.groups.push({ name: gname, targets: members });
        if (out.groups.length >= MAX_GROUPS) break;
      }
    }
    return out;
  } catch {
    return null;
  }
}
var manifestDetector = {
  kind: "manifest",
  hasMarker(dir) {
    return existsSync(join2(dir, MANIFEST_FILE));
  },
  async detect(dir) {
    const m = parseManifest(dir);
    if (!m) return [];
    return m.targets.map((t) => {
      const target = makeTarget(
        dir,
        "custom",
        t.name,
        t.command,
        t.args,
        [t.command, ...t.args].join(" ") + (t.desc ? `  \xB7 ${t.desc}` : "")
      );
      const fixed = { ...target, kind: "custom" };
      if (Object.keys(t.env).length) fixed.env = t.env;
      if (t.port > 0) fixed.port = t.port;
      return fixed;
    });
  }
};
async function readManifestName(dir) {
  const m = parseManifest(dir);
  return m && m.name ? m.name : null;
}
async function readManifestGroups(dir) {
  const m = parseManifest(dir);
  if (!m || !m.targets.length) return [];
  const idOf = new Map(m.targets.map((t) => [t.name, `${dir}#custom#${t.name}`]));
  let groups = m.groups.map((g) => ({ name: g.name, targetIds: g.targets.map((n) => idOf.get(n) ?? "").filter(Boolean) }));
  groups = groups.filter((g) => g.targetIds.length > 0);
  if (!groups.length && m.targets.length > 1) {
    groups = [{ name: "\u5168\u90E8", targetIds: m.targets.map((t) => idOf.get(t.name)).filter(Boolean) }];
  }
  return groups;
}

// src/detectors/node.ts
import { existsSync as existsSync2 } from "node:fs";
import { readFile, access } from "node:fs/promises";
import { join as join3 } from "node:path";
var STARTABLE_NAME = /(^|[:_-])(dev|serve|server|start|preview|debug)([:_-]|$)/;
var NON_SERVICE_NAME = /^(test|tests|lint|build|compile|typecheck|type-check|check|format|docs|doc|clean|prepare|publish|pack|coverage|audit|login|logout|release|bump|version|pretest|posttest|prebuild|postbuild|prepublish|postinstall)$/;
var MAX_TARGETS_PER_PROJECT = 6;
async function fileExists(p) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}
async function pickPackageManager(dir) {
  if (existsSync2(join3(dir, "pnpm-lock.yaml"))) return { command: "pnpm", label: "pnpm" };
  if (existsSync2(join3(dir, "yarn.lock"))) return { command: "yarn", label: "yarn" };
  return { command: "npm", label: "npm" };
}
function scoreScript(name2) {
  if (name2 === "dev" || name2 === "start") return 2;
  return 1;
}
var nodeDetector = {
  kind: "node",
  hasMarker(dir) {
    return existsSync2(join3(dir, "package.json"));
  },
  async detect(dir) {
    const raw = await readFile(join3(dir, "package.json"), "utf8").catch(() => null);
    if (!raw) return [];
    let pkg;
    try {
      pkg = JSON.parse(raw);
    } catch {
      return [];
    }
    const pm = await pickPackageManager(dir);
    const scripts = pkg.scripts && typeof pkg.scripts === "object" ? pkg.scripts : {};
    const names = Object.keys(scripts).filter((n) => typeof scripts[n] === "string");
    const startable = names.filter((n) => STARTABLE_NAME.test(n) && !NON_SERVICE_NAME.test(n)).sort((a, b) => scoreScript(b) - scoreScript(a) || a.localeCompare(b)).slice(0, MAX_TARGETS_PER_PROJECT);
    const targets = startable.map(
      (name2) => makeTarget(dir, "node", name2, pm.command, ["run", name2], `${pm.label} run ${name2}`)
    );
    if (!targets.length) {
      const declared = typeof pkg.main === "string" && pkg.main ? pkg.main : "";
      const main = declared && existsSync2(join3(dir, declared)) ? declared : await fileExists(join3(dir, "index.js")) ? "index.js" : "";
      if (main) {
        targets.push(makeTarget(dir, "node", "main", "node", [main], `node ${main}`));
      }
    }
    return targets;
  }
};

// src/detectors/java.ts
import { existsSync as existsSync3, statSync } from "node:fs";
import { readFile as readFile2, access as access2, constants, readdir } from "node:fs/promises";
import { join as join4, relative } from "node:path";
var MAX_TARGETS_PER_PROJECT2 = 6;
function firstExisting(dir, names) {
  for (const n of names) {
    const p = join4(dir, n);
    if (existsSync3(p)) return p;
  }
  return null;
}
async function canExec(p) {
  try {
    await access2(p, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
async function collectJars(dir) {
  const jars = [];
  for (const sub of ["target", join4("build", "libs")]) {
    const absDir = join4(dir, sub);
    let entries;
    try {
      entries = await readdir(absDir);
    } catch {
      continue;
    }
    for (const f of entries) {
      if (!f.endsWith(".jar")) continue;
      if (/-(sources|javadoc|tests)\.jar$/.test(f)) continue;
      if (/^original-/.test(f)) continue;
      const abs = join4(absDir, f);
      const st = statSync(abs, { throwIfNoEntry: false });
      if (st?.isFile()) jars.push({ abs, name: f, mtime: st.mtimeMs });
    }
  }
  jars.sort((a, b) => b.mtime - a.mtime);
  return jars;
}
var javaDetector = {
  kind: "java",
  hasMarker(dir) {
    return existsSync3(join4(dir, "pom.xml")) || existsSync3(join4(dir, "build.gradle")) || existsSync3(join4(dir, "build.gradle.kts"));
  },
  async detect(dir) {
    const targets = [];
    const pom = await readFile2(join4(dir, "pom.xml"), "utf8").catch(() => null);
    const mavenContainer = pom !== null && /<module\s*>/.test(pom);
    if (pom && pom.includes("spring-boot-maven-plugin") && !mavenContainer) {
      const wrapper = firstExisting(dir, ["mvnw"]);
      if (wrapper && await canExec(wrapper)) {
        targets.push(makeTarget(dir, "java", "spring-boot:run", wrapper, ["spring-boot:run"], "./mvnw spring-boot:run"));
      } else {
        targets.push(makeTarget(dir, "java", "spring-boot:run", "mvn", ["spring-boot:run"], "mvn spring-boot:run"));
      }
    }
    if (!targets.some((t) => t.name === "spring-boot:run") && !mavenContainer && pom && /spring-boot-starter/.test(pom)) {
      const hasAppCfg = ["application.yml", "application.yaml", "application.properties"].some(
        (f) => existsSync3(join4(dir, "src", "main", "resources", f))
      );
      if (hasAppCfg) {
        const wrapper = firstExisting(dir, ["mvnw"]);
        if (wrapper && await canExec(wrapper)) {
          targets.push(makeTarget(dir, "java", "spring-boot:run", wrapper, ["spring-boot:run"], "./mvnw spring-boot:run\uFF08\u63A8\u65AD\uFF09"));
        } else {
          targets.push(makeTarget(dir, "java", "spring-boot:run", "mvn", ["spring-boot:run"], "mvn spring-boot:run\uFF08\u63A8\u65AD\uFF09"));
        }
      }
    }
    const gradleBuild = firstExisting(dir, ["build.gradle", "build.gradle.kts"]);
    if (gradleBuild) {
      const text = await readFile2(gradleBuild, "utf8").catch(() => "");
      if (/org\.springframework\.boot/.test(text) || /bootRun\s*[({]/.test(text)) {
        const wrapper = firstExisting(dir, ["gradlew"]);
        if (wrapper) {
          targets.push(makeTarget(dir, "java", "bootRun", wrapper, ["bootRun"], "./gradlew bootRun"));
        } else {
          targets.push(makeTarget(dir, "java", "bootRun", "gradle", ["bootRun"], "gradle bootRun"));
        }
      }
    }
    const jars = await collectJars(dir);
    for (const j of jars.slice(0, 2)) {
      const rel = relative(dir, j.abs) || j.name;
      targets.push(makeTarget(dir, "java", j.name, "java", ["-jar", rel], `java -jar ${rel}`));
    }
    return targets.slice(0, MAX_TARGETS_PER_PROJECT2);
  }
};

// src/detectors/index.ts
var DETECTORS = [manifestDetector, nodeDetector, javaDetector];

// src/detectors/scan.ts
import { existsSync as existsSync4 } from "node:fs";
import { readFile as readFile3, readdir as readdir2, stat } from "node:fs/promises";
import { basename, join as join5 } from "node:path";
var SKIP_NAMES = /* @__PURE__ */ new Set([
  "node_modules",
  "target",
  "build",
  "dist",
  "out",
  "bin",
  "vendor",
  "logs",
  "log",
  "tmp",
  "coverage",
  "__pycache__",
  ".git",
  ".svn",
  ".hg",
  ".idea",
  ".vscode",
  ".gradle",
  ".next",
  ".nuxt",
  ".output",
  ".pnpm-store"
]);
var MAX_DEPTH = 3;
var MAX_ROOT_ENTRIES = 300;
var MAX_PROJECTS_PER_ROOT = 100;
var MAX_VISITED = 4e3;
async function isMultiModuleContainer(dir) {
  const pom = join5(dir, "pom.xml");
  if (existsSync4(pom)) {
    const text = await readFile3(pom, "utf8").catch(() => "");
    if (/<module\s*>/.test(text)) return true;
  }
  for (const sg of ["settings.gradle", "settings.gradle.kts"]) {
    const p = join5(dir, sg);
    if (existsSync4(p)) {
      const text = await readFile3(p, "utf8").catch(() => "");
      if (/^\s*include(\s|\()(['"]|\ssubproject)/m.test(text)) return true;
    }
  }
  return false;
}
async function scanRoot(rootDir, detectors) {
  const root = { rootId: rootDir, dir: rootDir, name: basename(rootDir) || rootDir, projects: [] };
  let st;
  try {
    st = await stat(rootDir);
  } catch {
    root.error = "\u76EE\u5F55\u4E0D\u5B58\u5728\u6216\u4E0D\u53EF\u8BBF\u95EE";
    return root;
  }
  if (!st.isDirectory()) {
    root.error = "\u8DEF\u5F84\u4E0D\u662F\u76EE\u5F55";
    return root;
  }
  const projects = [];
  let visited = 0;
  const walk = async (dir, depth) => {
    if (visited >= MAX_VISITED || projects.length >= MAX_PROJECTS_PER_ROOT) return;
    visited++;
    let hasMarker = false;
    let hasTargets = false;
    let container = false;
    if (detectors.some((d) => d.hasMarker(dir))) {
      hasMarker = true;
      const proj = await detectProject(dir, root.rootId, detectors);
      hasTargets = proj.targets.length > 0;
      container = await isMultiModuleContainer(dir);
      if (hasTargets) projects.push(proj);
    }
    if (depth >= MAX_DEPTH) return;
    if (hasMarker && hasTargets && !container) return;
    let entries;
    try {
      entries = await readdir2(dir, { withFileTypes: true });
    } catch {
      return;
    }
    if (dir === rootDir && entries.length > MAX_ROOT_ENTRIES) {
      root.error = `\u9876\u5C42\u6761\u76EE\u8FC7\u591A\uFF08${entries.length} > ${MAX_ROOT_ENTRIES}\uFF09\uFF0C\u8BF7\u9009\u62E9\u66F4\u7CBE\u786E\u7684\u9879\u76EE\u76EE\u5F55`;
      return;
    }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      if (ent.name.startsWith(".") || SKIP_NAMES.has(ent.name)) continue;
      if (visited >= MAX_VISITED) return;
      await walk(join5(dir, ent.name), depth + 1);
    }
  };
  await walk(rootDir, 0);
  root.projects = projects.filter((p) => p.targets.length > 0);
  return root;
}
async function detectProject(dir, rootId, detectors) {
  const project = {
    projectId: dir,
    rootId,
    dir,
    name: basename(dir),
    kinds: [],
    targets: []
  };
  const seen = /* @__PURE__ */ new Set();
  let manifestOnly = false;
  for (const d of detectors) {
    if (manifestOnly) break;
    if (!d.hasMarker(dir)) continue;
    let found = [];
    try {
      found = await d.detect(dir);
    } catch {
      found = [];
    }
    if (d.kind === "manifest" && found.length) {
      manifestOnly = true;
      project.targets = [];
      seen.clear();
      project.kinds = [];
      const manifestName = await readManifestName(dir);
      if (manifestName) project.name = manifestName;
      project.groups = await readManifestGroups(dir);
    }
    if (found.length) project.kinds.push(d.kind);
    for (const t of found) {
      if (seen.has(t.targetId)) continue;
      seen.add(t.targetId);
      project.targets.push({ ...t, rootId });
    }
  }
  return project;
}
async function scanAll(roots, custom, detectors) {
  const outRoots = [];
  const map = /* @__PURE__ */ new Map();
  for (const r of roots) {
    const root = await scanRoot(r, detectors);
    outRoots.push(root);
    for (const p of root.projects) {
      for (const t of p.targets) map.set(t.targetId, t);
    }
  }
  if (custom.length) {
    const synthRoot = { rootId: "__custom__", dir: "", name: "\u81EA\u5B9A\u4E49\u547D\u4EE4", projects: [] };
    const byCwd = /* @__PURE__ */ new Map();
    for (const c of custom) {
      const target = {
        targetId: `custom:${c.id}`,
        kind: "custom",
        projectId: c.cwd,
        rootId: "__custom__",
        name: c.name,
        command: c.command,
        args: c.args.slice(),
        cwd: c.cwd,
        description: [c.command, ...c.args].join(" ")
      };
      let proj = byCwd.get(c.cwd);
      if (!proj) {
        proj = {
          projectId: c.cwd,
          rootId: "__custom__",
          dir: c.cwd,
          name: basename(c.cwd) || c.cwd,
          kinds: ["custom"],
          targets: []
        };
        byCwd.set(c.cwd, proj);
        synthRoot.projects.push(proj);
      }
      proj.targets.push(target);
      map.set(target.targetId, target);
    }
    outRoots.push(synthRoot);
  }
  return { roots: outRoots, targets: map };
}

// src/process.ts
import { spawn } from "node:child_process";
var MAX_LINES = 2e3;
var MAX_LOG_BYTES = 256 * 1024;
var STOP_GRACE_MS = 3e3;
var ANSI_RE = /\x1B\[[0-9;?]*[A-Za-z]|\x1B\][^\x07\x1B]*(?:\x07|\x1B\\)/g;
function errMsg(e) {
  return e instanceof Error ? e.message : String(e);
}
function idleSnapshot(targetId) {
  return {
    targetId,
    status: "stopped",
    pid: null,
    startedAt: null,
    exitedAt: null,
    exitCode: null,
    signal: null,
    uptimeMs: 0
  };
}
var TargetProcess = class {
  constructor(targetId) {
    this.targetId = targetId;
  }
  targetId;
  child = null;
  status = "stopped";
  pid = null;
  startedAt = null;
  exitedAt = null;
  exitCode = null;
  signalName = null;
  userStop = false;
  partial = { out: "", err: "" };
  lines = [];
  logBytes = 0;
  nextSeq = 1;
  exitWaiters = [];
  get running() {
    return this.status === "starting" || this.status === "running";
  }
  snapshot() {
    return {
      targetId: this.targetId,
      status: this.status,
      pid: this.pid,
      startedAt: this.startedAt,
      exitedAt: this.exitedAt,
      exitCode: this.exitCode,
      signal: this.signalName,
      uptimeMs: this.status === "running" && this.startedAt !== null ? Date.now() - this.startedAt : 0
    };
  }
  /** 启动目标：继承宿主环境变量并强制关闭颜色（FORCE_COLOR=0），返回 starting/running 快照；重复启动抛错。 */
  start(spec) {
    if (this.running) throw new Error("\u5DF2\u5728\u8FD0\u884C\u4E2D");
    this.userStop = false;
    this.status = "starting";
    this.exitCode = null;
    this.signalName = null;
    this.exitedAt = null;
    let child;
    try {
      child = spawn(spec.command, spec.args, {
        cwd: spec.cwd,
        env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1", ...spec.env ?? {} },
        stdio: ["ignore", "pipe", "pipe"],
        // 独立进程组：停止时 kill(-pid) 可靠端掉 npm/pnpm/maven 拉起的整棵子进程树
        detached: true
      });
    } catch (e) {
      this.status = "exited";
      this.append("sys", `\u542F\u52A8\u5931\u8D25: ${errMsg(e)}`);
      throw new Error(`\u542F\u52A8\u5931\u8D25: ${errMsg(e)}`);
    }
    this.child = child;
    this.pid = typeof child.pid === "number" ? child.pid : null;
    if (this.pid !== null) {
      this.status = "running";
      this.startedAt = Date.now();
    }
    this.append("sys", `$ ${[spec.command, ...spec.args].join(" ")}   (cwd: ${spec.cwd})`);
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk) => this.pushStream("out", chunk));
    child.stderr?.on("data", (chunk) => this.pushStream("err", chunk));
    child.on("error", (e) => {
      this.append("sys", `\u8FDB\u7A0B\u9519\u8BEF: ${e.message}`);
      if (this.status === "starting") this.finish(null, null);
    });
    child.on("close", (code, signal) => this.finish(code, signal));
    return this.snapshot();
  }
  finish(code, signal) {
    this.flushPartial();
    this.status = this.userStop ? "stopped" : "exited";
    this.exitCode = typeof code === "number" ? code : null;
    this.signalName = typeof signal === "string" ? signal : null;
    this.exitedAt = Date.now();
    this.pid = null;
    this.child = null;
    const why = this.exitCode !== null ? `code: ${this.exitCode}` : `signal: ${this.signalName ?? "null"}`;
    this.append("sys", `\u2014 \u8FDB\u7A0B\u9000\u51FA (${why}) \u2014`);
    for (const w of this.exitWaiters.splice(0)) w();
  }
  pushStream(stream, chunk) {
    this.partial[stream] += chunk;
    let idx = this.partial[stream].indexOf("\n");
    while (idx >= 0) {
      const line = this.partial[stream].slice(0, idx).replace(/\r$/, "");
      this.partial[stream] = this.partial[stream].slice(idx + 1);
      if (line) this.append(stream, line);
      idx = this.partial[stream].indexOf("\n");
    }
    if (this.partial[stream].length > 64 * 1024) {
      this.append(stream, this.partial[stream]);
      this.partial[stream] = "";
    }
  }
  flushPartial() {
    for (const s of ["out", "err"]) {
      const rest = this.partial[s].replace(/\r$/, "");
      this.partial[s] = "";
      if (rest) this.append(s, rest);
    }
  }
  append(stream, text) {
    const line = {
      seq: this.nextSeq++,
      ts: Date.now(),
      stream,
      text: text.replace(ANSI_RE, "")
    };
    this.lines.push(line);
    this.logBytes += line.text.length + 24;
    while (this.lines.length > 1 && (this.lines.length > MAX_LINES || this.logBytes > MAX_LOG_BYTES)) {
      const dropped = this.lines.shift();
      if (!dropped) break;
      this.logBytes -= dropped.text.length + 24;
    }
  }
  /** 增量拉日志：返回 seq > since 的行；trimmed=true 表示 since 已被环形缓冲淘汰（客户端应整体刷新）。 */
  logsSince(since) {
    const lastSeq = this.nextSeq - 1;
    if (since >= lastSeq) return { lines: [], lastSeq, trimmed: false };
    const first = this.lines.length ? this.lines[0].seq : this.nextSeq;
    const trimmed = since + 1 < first;
    const out = this.lines.filter((l) => l.seq > since);
    return { lines: out, lastSeq, trimmed };
  }
  clearLogs() {
    this.lines = [];
    this.logBytes = 0;
  }
  /** 可靠停止：SIGTERM 进程组 → 宽限期（默认 3s）→ SIGKILL；返回终态快照。 */
  async stop(graceMs = STOP_GRACE_MS) {
    if (!this.running) return this.snapshot();
    this.userStop = true;
    if (!this.signalGroup("SIGTERM")) {
      this.append("sys", "\u2014 \u8FDB\u7A0B\u5DF2\u4E0D\u5B58\u5728 \u2014");
      this.finish(null, null);
      return this.snapshot();
    }
    const exited = await Promise.race([
      this.waitExit(),
      new Promise((resolve3) => {
        const t = setTimeout(() => resolve3("timeout"), graceMs);
        t.unref?.();
      })
    ]);
    if (exited === "timeout") {
      this.append("sys", "\u2014 \u505C\u6B62\u5BBD\u9650\u671F\u5230\uFF0CSIGKILL \u8FDB\u7A0B\u7EC4 \u2014");
      this.signalGroup("SIGKILL");
      await Promise.race([this.waitExit(), new Promise((resolve3) => {
        const t = setTimeout(() => resolve3(), 2e3);
        t.unref?.();
      })]);
    }
    return this.snapshot();
  }
  /** 尽力而为的同步强杀（process 'exit' 钩子里只能同步调用）。 */
  forceKillSync() {
    if (this.pid !== null) {
      try {
        process.kill(-this.pid, "SIGKILL");
      } catch {
      }
    }
    try {
      this.child?.kill("SIGKILL");
    } catch {
    }
  }
  signalGroup(sig) {
    const pid = this.pid;
    if (pid === null) return false;
    try {
      process.kill(-pid, sig);
      return true;
    } catch {
      try {
        this.child?.kill(sig);
        return true;
      } catch {
        return false;
      }
    }
  }
  waitExit() {
    if (!this.running) return Promise.resolve();
    return new Promise((resolve3) => {
      this.exitWaiters.push(resolve3);
    });
  }
};
var ProcessManager = class {
  procs = /* @__PURE__ */ new Map();
  exitHook = null;
  constructor() {
    this.exitHook = () => {
      for (const p of this.procs.values()) p.forceKillSync();
    };
    process.on("exit", this.exitHook);
  }
  /** 启动指定目标（未记录的 targetId 自动建档）。 */
  start(spec) {
    let p = this.procs.get(spec.targetId);
    if (!p) {
      p = new TargetProcess(spec.targetId);
      this.procs.set(spec.targetId, p);
    }
    return p.start(spec);
  }
  /** 停止目标；未记录视为已停止（返回 idle 快照）。 */
  async stop(targetId) {
    const p = this.procs.get(targetId);
    if (!p) return idleSnapshot(targetId);
    return p.stop();
  }
  /** 单目标快照；无记录返回 null（与 idleSnapshot 的「视为已停止」语义不同，调用方自辨）。 */
  statusOf(targetId) {
    const p = this.procs.get(targetId);
    return p ? p.snapshot() : null;
  }
  /** 全部已记录目标的快照表（tree 载荷的 statuses 字段）。 */
  statuses() {
    const out = {};
    for (const [id, p] of this.procs) out[id] = p.snapshot();
    return out;
  }
  /** 当前处于 starting/running 的进程数（面板头部「N 运行中」）。 */
  runningCount() {
    let n = 0;
    for (const p of this.procs.values()) if (p.running) n++;
    return n;
  }
  /** 增量日志（未记录的目标回空结果而非报错）。 */
  logsSince(targetId, since) {
    const p = this.procs.get(targetId);
    if (!p) return { lines: [], lastSeq: 0, trimmed: false };
    return p.logsSince(since);
  }
  /** 清空指定目标的日志缓冲。 */
  clearLogs(targetId) {
    this.procs.get(targetId)?.clearLogs();
  }
  /** 插件卸载 / web 停止：回收全部子进程（v1 生命周期绑定 DSH，见 README「未来扩展」）。 */
  async disposeAll() {
    const jobs = [];
    for (const p of this.procs.values()) {
      if (p.running) jobs.push(p.stop(800).catch(() => void 0));
    }
    await Promise.all(jobs);
    if (this.exitHook) {
      process.removeListener("exit", this.exitHook);
      this.exitHook = null;
    }
  }
};

// src/rpc.ts
var MAX_BODY = 1024 * 1024;
function createRpcHandler(deps) {
  return async (req, res) => {
    const hostHeader = String(req.headers.host || "");
    const origin = req.headers.origin ? String(req.headers.origin) : "";
    const hostAuth = hostHeader.replace(/:\d+$/, "");
    const loopback = hostAuth === "127.0.0.1" || hostAuth === "localhost" || hostAuth === "[::1]" || hostAuth === "::1";
    if (!loopback) return fail(res, 403, "forbidden");
    if (!origin || origin !== `http://${hostHeader}` && origin !== `https://${hostHeader}`) {
      return fail(res, 403, "forbidden");
    }
    if (req.method !== "POST") return fail(res, 405, "method not allowed");
    let body = {};
    try {
      const chunks = [];
      let received = 0;
      for await (const c of req) {
        received += c.length;
        if (received > MAX_BODY) return fail(res, 413, "payload too large");
        chunks.push(c);
      }
      body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    } catch {
      body = {};
    }
    const action = typeof body.action === "string" ? body.action : "";
    const args = body.args && typeof body.args === "object" ? body.args : {};
    try {
      const data = await dispatch(deps, action, args);
      writeJson(res, 200, { ok: true, data });
    } catch (e) {
      writeJson(res, 200, { ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  };
}
function autoRoots(deps, args) {
  const argCwd = typeof args.cwd === "string" ? args.cwd.trim() : "";
  const cwd = argCwd || deps.currentWorkspace();
  return cwd ? [cwd] : [];
}
async function dispatch(deps, action, args) {
  switch (action) {
    case "tree": {
      await deps.index.ensure(autoRoots(deps, args));
      return treePayload(deps);
    }
    case "scan": {
      await deps.index.rescan(autoRoots(deps, args));
      return treePayload(deps);
    }
    case "start": {
      const targetId = String(args.targetId || "");
      await deps.index.ensure(autoRoots(deps, args));
      let spec = deps.index.targets().get(targetId);
      if (!spec) {
        await deps.index.rescan(autoRoots(deps, args));
        spec = deps.index.targets().get(targetId);
      }
      if (!spec) throw new Error(`\u672A\u77E5\u670D\u52A1\u76EE\u6807: ${targetId || "(\u7A7A)"}\uFF08\u8BF7\u5148\u626B\u63CF\u6216\u68C0\u67E5\u8BBE\u7F6E\uFF09`);
      const snapshot = deps.manager.start({
        targetId: spec.targetId,
        command: spec.command,
        args: spec.args.slice(),
        cwd: spec.cwd,
        env: spec.env ? { ...spec.env } : void 0
      });
      return { snapshot };
    }
    case "stop": {
      const targetId = String(args.targetId || "");
      if (!targetId) throw new Error("\u7F3A\u5C11 targetId");
      return { snapshot: await deps.manager.stop(targetId) };
    }
    case "logs": {
      const targetId = String(args.targetId || "");
      const raw = Number(args.since);
      const since = Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
      return deps.manager.logsSince(targetId, since);
    }
    case "logs.clear": {
      const targetId = String(args.targetId || "");
      if (!targetId) throw new Error("\u7F3A\u5C11 targetId");
      deps.manager.clearLogs(targetId);
      return { cleared: true };
    }
    case "config.get":
      return { config: deps.index.config() };
    case "config.put": {
      const clean = sanitize(args.config);
      await deps.index.saveConfig(clean);
      await deps.index.rescan(autoRoots(deps, args));
      return { config: clean };
    }
    case "workspace":
      return { root: deps.currentWorkspace() };
    default:
      throw new Error(`\u672A\u77E5 action: ${action}`);
  }
}
function treePayload(deps) {
  return {
    roots: deps.index.tree(),
    statuses: deps.manager.statuses(),
    workspaceRoot: deps.index.lastAutoRoot(),
    generatedAt: Date.now()
  };
}
function writeJson(res, code, payload) {
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(payload));
}
function fail(res, code, message) {
  res.writeHead(code, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(message);
}

// src/index.ts
var name = "@vlln/dsh-plugin-better-sidebar-services";
var inject = ["webServer"];
var ServiceIndexImpl = class {
  constructor(store, log) {
    this.store = store;
    this.log = log;
    this.cfg = store.load();
  }
  store;
  log;
  cfg;
  roots = [];
  map = /* @__PURE__ */ new Map();
  autoRoot = null;
  lastKey = null;
  pending = null;
  tree() {
    return this.roots;
  }
  targets() {
    return this.map;
  }
  lastAutoRoot() {
    return this.autoRoot;
  }
  config() {
    return this.cfg;
  }
  /** 生效根 = 自动根（会话工作区）∪ 配置的额外根目录，保序去重。 */
  effective(autoRoots2) {
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const r of [...autoRoots2, ...this.cfg.roots]) {
      if (!r || seen.has(r)) continue;
      seen.add(r);
      out.push(r);
    }
    return out;
  }
  async ensure(autoRoots2) {
    const effective = this.effective(autoRoots2);
    const key = effective.join("\n");
    if (key === this.lastKey) {
      if (this.pending) await this.pending;
      return;
    }
    this.lastKey = key;
    this.autoRoot = autoRoots2[0] ?? null;
    await this.doScan(effective);
  }
  async rescan(autoRoots2) {
    const effective = this.effective(autoRoots2);
    this.lastKey = effective.join("\n");
    this.autoRoot = autoRoots2[0] ?? null;
    await this.doScan(effective);
  }
  doScan(roots) {
    this.pending = scanAll(roots, this.cfg.customTargets, DETECTORS).then(({ roots: next, targets }) => {
      this.roots = next;
      this.map = targets;
    }).catch((e) => {
      this.log.error(`[services] \u626B\u63CF\u5931\u8D25: ${e instanceof Error ? e.message : String(e)}`);
    }).finally(() => {
      this.pending = null;
    });
    return this.pending;
  }
  async saveConfig(cfg) {
    this.cfg = this.store.save(cfg);
  }
};
function apply(ctx) {
  const host = ctx;
  const index = new ServiceIndexImpl(new ConfigStore(), host.logger);
  const manager = new ProcessManager();
  host.logger.info("[services] Node half activated\uFF1B\u4F1A\u8BDD\u5DE5\u4F5C\u533A\u5C06\u4F5C\u4E3A\u81EA\u52A8\u626B\u63CF\u6839");
  void index.rescan([]);
  const disposeRoute = host.webServer.register({
    kind: "prefix",
    path: "/services/api",
    handler: createRpcHandler({
      manager,
      index,
      currentWorkspace() {
        const sp = host.get("sandboxPolicy");
        const root = sp && typeof sp.workspaceRoot === "string" ? sp.workspaceRoot : "";
        return root || null;
      }
    })
  });
  ctx.effect(() => disposeRoute);
  ctx.effect(() => () => {
    void manager.disposeAll();
  });
}
export {
  apply,
  inject,
  name
};
