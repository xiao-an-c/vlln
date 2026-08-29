// src/index.ts
var name = "@vlln/dsh-plugin-vscode-open";
var inject = ["webServer", "subprocess"];
async function openInVscode(host, path) {
  const attempts = [
    ["code", (exe, p) => [exe, "--reuse-window", p]],
    ["open", (exe, p) => [exe, "-a", "Visual Studio Code", p]],
    ["code-insiders", (exe, p) => [exe, "--reuse-window", p]],
    ["open", (exe, p) => [exe, "-a", "Visual Studio Code - Insiders", p]]
  ];
  for (const [exe, buildArgv] of attempts) {
    try {
      const resolved = await host.subprocess.resolveExecutable(exe);
      const proc = host.subprocess.spawn({
        argv: buildArgv(resolved, path),
        cwd: path,
        stdio: { stdin: "ignore", stdout: { maxBytes: 8192 }, stderr: { maxBytes: 8192 } },
        graceMs: 5e3
      });
      const outcome = await Promise.race([
        proc.done,
        new Promise((resolve) => {
          setTimeout(() => {
            proc.terminate();
            resolve("timeout");
          }, 15e3);
        })
      ]);
      if (outcome === "timeout") return { ok: false, message: `\u542F\u52A8 ${exe} \u8D85\u65F6` };
      if (outcome.exitCode !== 0) continue;
      return { ok: true, message: `\u5DF2\u5728 VSCode \u4E2D\u6253\u5F00 ${path}` };
    } catch {
    }
  }
  return { ok: false, message: "\u672A\u627E\u5230\u53EF\u7528\u7684 VSCode \u542F\u52A8\u5668\uFF08code / open / code-insiders\uFF09" };
}
function apply(ctx) {
  const host = ctx;
  host.webServer.register({
    kind: "exact",
    path: "/vscode/open",
    handler: async (req, res) => {
      if (req.method !== "POST") {
        res.statusCode = 405;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ ok: false, message: "method not allowed" }));
        return;
      }
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      let path = "";
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (parsed && typeof parsed.path === "string") path = parsed.path.trim();
      } catch {
      }
      res.setHeader("content-type", "application/json");
      if (!path) {
        res.statusCode = 400;
        res.end(JSON.stringify({ ok: false, message: "\u7F3A\u5C11\u76EE\u5F55\u8DEF\u5F84" }));
        return;
      }
      const result = await openInVscode(host, path);
      res.statusCode = result.ok ? 200 : 500;
      res.end(JSON.stringify(result));
    }
  });
}
export {
  apply,
  inject,
  name
};
