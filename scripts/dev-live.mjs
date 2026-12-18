// Dev server with live reload, no dependencies.
//
//   npm run dev:live      BOTH of these, from one process:
//                           http://localhost:3000  the real app (sign in as usual)
//                           http://localhost:3100  a sandbox: no sign-in, sample
//                                                  data, nothing ever syncs
//   npm run dev:sandbox   the sandbox only
//
// Watches public/ and reloads open pages when a file changes (a CSS-only change
// swaps the stylesheet in place, so no reload and no lost state). Also runs the
// Tailwind watcher, so new utility classes compile as you save.
//
// The sandbox swaps auth.js and firebase-sync.js for no-op stubs, so it never
// loads Firebase or touches Firestore. It runs on its own port, which also gives
// it its own localStorage: it can't see, or change, the data your real
// localhost:3000 session cached.
//
// Options: --sandbox (sandbox only), --real (real app only),
//          --port=N (real app, or PORT=N), --sandbox-port=N.

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = path.join(root, "public");
const args = process.argv.slice(2);
const flag = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const want = args.includes("--sandbox") ? ["sandbox"] : args.includes("--real") ? ["real"] : ["real", "sandbox"];
const ports = { real: Number(flag("port") || process.env.PORT || 3000), sandbox: Number(flag("sandbox-port") || 3100) };

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8",
};

// --- Sandbox -----------------------------------------------------------------

const STUBS = {
  "/src/auth.js": "// SANDBOX stub: no sign-in.\nexport function wireAuth() {}\n",
  "/src/firebase-sync.js": "// SANDBOX stub: nothing is ever sent to Firestore.\nexport async function pushBaseDateToRemote() {}\nexport function startFirebaseSync() {}\n",
};

// Runs before the app's modules: first visit starts from clean storage with the
// planner date 3 days behind, so the "Jump to today" button shows up.
const SANDBOX_HEAD = `<script>
(() => {
  if (localStorage.getItem("sandbox:seeded")) return;
  localStorage.clear();
  const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - 3);
  localStorage.setItem("planner:baseDate", d.toISOString());
  window.__sandboxSeed = true;
})();
</script>`;

// Runs after the app's modules (module scripts run in document order): a badge,
// and on the first visit some sample items added through the real forms.
const SANDBOX_BODY = `<script type="module">
const bar = document.createElement("div");
bar.style.cssText = "position:fixed;top:6px;left:50%;transform:translateX(-50%);z-index:9999;background:rgba(28,35,23,.9);color:#D9CBB3;font:12px/1.4 system-ui,sans-serif;padding:3px 12px;border-radius:9999px;white-space:nowrap";
bar.innerHTML = 'SANDBOX &middot; nothing syncs &middot; <a href="#" style="color:#fff;text-decoration:underline">reset</a>';
bar.querySelector("a").onclick = (e) => { e.preventDefault(); localStorage.clear(); location.reload(); };
document.body.append(bar);

if (window.__sandboxSeed) {
  const add = (key, text) => {
    const form = document.querySelector('[data-key="' + key + '"] form');
    const input = form && form.querySelector("input[type=text]");
    if (!input) return;
    input.value = text;
    form.requestSubmit();
  };
  add("work", "Send invoice"); add("work", "Review PR #code");
  add("home", "Laundry"); add("home", "Call the plumber");
  add("shopping", "Milk"); add("shopping", "Eggs");
  add("planner", "Try dragging an item onto the Planner button"); add("planner", "Pick a nicer icon #ui");
  add("morning", "Take meds");
  add("notes", "Wifi password is on the fridge");
  localStorage.setItem("sandbox:seeded", "1");
}
</script>`;

// --- Live reload -------------------------------------------------------------

const LIVE_CLIENT = `<script>
(() => {
  const es = new EventSource("/__live");
  let wasDown = false;
  es.onerror = () => { wasDown = true; };
  es.onopen = () => { if (wasDown) location.reload(); };   // server restarted
  es.onmessage = (e) => {
    if (e.data !== "css") { location.reload(); return; }
    document.querySelectorAll('link[rel="stylesheet"]').forEach((l) => {
      const u = new URL(l.href, location.href);
      if (u.origin !== location.origin) return;
      u.searchParams.set("_", Date.now());
      l.href = u.href;
    });
  };
})();
</script>`;

const clients = new Set();
function broadcast(kind) { for (const c of clients) c.write(`data: ${kind}\n\n`); }
setInterval(() => { for (const c of clients) c.write(": ping\n\n"); }, 20000).unref();

let timer = null;
const pending = new Set();
fs.watch(publicDir, { recursive: true }, (_evt, name) => {
  if (!name || /(^|[\\/])\./.test(name) || /(~|\.tmp|\.__tmp)$/.test(name)) return;
  pending.add(name.replace(/\\/g, "/"));
  clearTimeout(timer);
  timer = setTimeout(() => {
    const names = [...pending]; pending.clear();
    const cssOnly = names.every((n) => n.endsWith(".css"));
    console.log(`${new Date().toLocaleTimeString()}  ${cssOnly ? "css " : "reload"}  ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` +${names.length - 3}` : ""}`);
    broadcast(cssOnly ? "css" : "reload");
  }, 120);
});

// --- Server ------------------------------------------------------------------

function inject(html, sandbox) {
  let out = html;
  if (sandbox) {
    out = /<\/head>/i.test(out) ? out.replace(/<\/head>/i, `${SANDBOX_HEAD}</head>`) : SANDBOX_HEAD + out;
  }
  const tail = (sandbox ? SANDBOX_BODY : "") + LIVE_CLIENT;
  const i = out.search(/<\/body>/i);
  return i >= 0 ? out.slice(0, i) + tail + out.slice(i) : out + tail;
}

function send(res, status, type, body) {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
}

function makeServer(sandbox) {
  const port = ports[sandbox ? "sandbox" : "real"];
  const server = http.createServer((req, res) => {
    let p;
    try { p = decodeURIComponent(new URL(req.url, "http://localhost").pathname); } catch { return send(res, 400, "text/plain", "Bad request"); }

    if (p === "/__live") {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
      res.write("retry: 500\n\n");
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return;
    }

    if (sandbox && (p === "/" || p === "/index" || p === "/index.html")) {
      res.writeHead(302, { Location: "/today.html" });
      return res.end();
    }
    if (sandbox && STUBS[p]) return send(res, 200, MIME[".js"], STUBS[p]);

    if (p.endsWith("/")) p += "index.html";
    let file = path.join(publicDir, p);
    if (file !== publicDir && !file.startsWith(publicDir + path.sep)) return send(res, 403, "text/plain", "Forbidden");
    if (!path.extname(file) && !fs.existsSync(file)) file += ".html"; // cleanUrls, like Vercel

    fs.readFile(file, (err, data) => {
      if (err) return send(res, 404, "text/plain", `Not found: ${p}`);
      const ext = path.extname(file).toLowerCase();
      send(res, 200, MIME[ext] || "application/octet-stream", ext === ".html" ? inject(data.toString("utf8"), sandbox) : data);
    });
  });

  server.on("error", (e) => {
    console.error(e.code === "EADDRINUSE" ? `Port ${port} is already in use (is another dev server running?).` : e);
    process.exit(1);
  });
  server.listen(port, () => {
    console.log(sandbox
      ? `Sandbox   http://localhost:${port}   (no sign-in, sample data, nothing syncs)`
      : `Real app  http://localhost:${port}   (sign in as usual)`);
  });
}

// Tailwind watcher. Its stdin is a pipe held open by this process: when this
// process dies, the pipe closes and the watcher exits with it.
const twCli = path.join(root, "node_modules", "@tailwindcss", "cli", "dist", "index.mjs");
let tailwind = null;
if (fs.existsSync(twCli)) {
  tailwind = spawn(process.execPath, [twCli, "-i", "./input.css", "-o", "./public/output.css", "--watch"], {
    cwd: root, stdio: ["pipe", "inherit", "inherit"],
  });
  tailwind.on("exit", (code) => { if (code) console.error(`Tailwind watcher exited (${code}).`); });
} else {
  console.warn("Tailwind CLI not found (run npm install): styles won't rebuild on save.");
}
const stop = () => { tailwind?.kill(); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
process.on("exit", () => tailwind?.kill());

console.log("\nLive dev server");
want.forEach((m) => makeServer(m === "sandbox"));
