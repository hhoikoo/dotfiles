#!/usr/bin/env node
// Render a Markdown file to PNG strips for the Herdr file-view mod.
//
// markdown-it builds the HTML (GitHub stylesheet, highlight.js, KaTeX), headless Chrome
// (puppeteer-core, the system Chrome) draws it, Mermaid runs in that page, and the page is cut
// into strips short enough for one GPU texture each.
//
// Usage: render.mjs --file <path> --out <dir> [--machine <name>] [--width <css px>] [--theme dark|light]
//        render.mjs --start --app <app home>   (start the render server if it is not running, one per app home; prints {port, token})
//
// The file-view mod talks to a small render server (--serve, started by --start) that keeps one headless
// Chrome and the loaded modules alive between renders and exits after IDLE_MS without a request. Mermaid and KaTeX
// are loaded only for documents that use them. Without a server, running the script as above renders once.
//
// Prints one JSON line {hash, pages, width, heights, html}. The images are named <hash>-<n>.png, <hash>.html is the page for a browser, and they
// are written into --out only when no manifest for the same content exists. The file-view mod
// reloads on every write into its folder, so an unchanged file must write nothing.
import { createHash, randomBytes } from "node:crypto";
import http from "node:http";
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const VERSION = "6";
const IDLE_MS = 180000;
const STRIP_HEIGHT = 1500; // css px per image
const MAX_STRIPS = 60;
const KEEP_RENDERS = 12;

// The script is reached through a stow link; node_modules sits beside the link, not beside the repo file.
const here = path.dirname(path.resolve(process.argv[1] ?? fileURLToPath(import.meta.url)));
const require = createRequire(path.join(here, "render.mjs"));

function chromePath() {
  const candidates = [
    process.env.CHROME,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error("no Chrome found; install Google Chrome or set CHROME to a Chrome or Chromium binary");
  return found;
}

function readSource({ machine, file }) {
  if (machine) return execFileSync("hc", ["file", "read", "--on", machine, file], { encoding: "utf8", maxBuffer: 64 << 20 });
  return fs.readFileSync(file, "utf8");
}

const deps = {};
function markdownIt(withMath) {
  const key = withMath ? "math" : "plain";
  if (deps[key]) return deps[key];
  const MarkdownIt = (deps.MarkdownIt ??= require("markdown-it"));
  const hljs = (deps.hljs ??= require("highlight.js"));
  const md = new MarkdownIt({
    html: false,
    linkify: true,
    highlight(code, lang) {
      if (lang === "mermaid") return `<pre class="mermaid-src">${md.utils.escapeHtml(code)}</pre>`;
      const body = lang && hljs.getLanguage(lang) ? hljs.highlight(code, { language: lang }).value : md.utils.escapeHtml(code);
      return `<pre><code class="hljs">${body}</code></pre>`;
    },
  });
  if (withMath) md.use((deps.katex ??= (() => { const k = require("@vscode/markdown-it-katex"); return k.default ?? k; })()));
  return (deps[key] = md);
}

const mod = (p) => pathToFileURL(path.join(here, "node_modules", p)).href;
const css = (p) => `<link rel="stylesheet" href="${mod(p)}">`;

function buildHtml({ source, machine, file, width, theme }) {
  const dark = theme === "dark";
  const colors = dark ? { bg: "#060606", fg: "#f8f8f0", pre: "#141414" } : { bg: "#ffffff", fg: "#1f2328", pre: "#f6f8fa" };
  const baseDir = machine ? here : path.dirname(path.resolve(file));
  const narrow = width < 560;
  const mermaidTheme = dark
    ? { theme: "base", themeVariables: { darkMode: true, background: "#060606", primaryColor: "#1c2430", primaryTextColor: "#f8f8f0", primaryBorderColor: "#98b0e0", lineColor: "#909090", secondaryColor: "#141414", tertiaryColor: "#141414", textColor: "#f8f8f0" } }
    : { theme: "default" };
  // Only documents that contain a dollar sign go through the math plugin, and only a fence named mermaid loads Mermaid.
  const body = markdownIt(source.includes("$")).render(source);
  const hasMath = body.includes('class="katex');
  const hasMermaid = body.includes("mermaid-src");
  // The page has no fixed width: the PNG render sets it through the viewport, a browser uses its window,
  // and print uses the paper (light colors, 18 mm margins, code wrapped, blocks kept whole).
  return `<!doctype html><html><head><meta charset="utf-8"><base href="${pathToFileURL(baseDir + path.sep).href}">
${dark ? `<link rel="stylesheet" media="screen" href="${mod("github-markdown-css/github-markdown-dark.css")}">
<link rel="stylesheet" media="screen" href="${mod("highlight.js/styles/github-dark.css")}">
<link rel="stylesheet" media="print" href="${mod("github-markdown-css/github-markdown-light.css")}">
<link rel="stylesheet" media="print" href="${mod("highlight.js/styles/github.css")}">` : `${css("github-markdown-css/github-markdown-light.css")}
${css("highlight.js/styles/github.css")}`}
${hasMath ? css("katex/dist/katex.min.css") : ""}
<style>
  html, body { margin: 0; background: ${colors.bg}; }
  .markdown-body { box-sizing: border-box; width: 100%; padding: ${narrow ? "16px 16px" : "24px 32px"}; background: ${colors.bg}; color: ${colors.fg}; overflow-wrap: anywhere; }
  .markdown-body pre { background: ${colors.pre}; }
  .markdown-body img { max-width: 100%; }
  .markdown-body table { display: block; max-width: 100%; overflow-x: auto; }
  pre.mermaid-src { background: transparent; text-align: center; }
  @page { margin: 18mm; }
  @media print {
    html, body, .markdown-body { background: #fff; color: #1f2328; }
    .markdown-body { padding: 0; }
    .markdown-body pre { background: #f6f8fa; white-space: pre-wrap; word-break: break-word; break-inside: avoid; }
    .markdown-body table, .markdown-body img, .markdown-body blockquote, .mermaid-src { break-inside: avoid; }
    .markdown-body h1, .markdown-body h2, .markdown-body h3 { break-after: avoid; }
    ${dark ? "pre.mermaid-src svg { filter: invert(1) hue-rotate(180deg); }" : ""}
  }
</style></head><body><article class="markdown-body">${body}</article>
${hasMermaid ? `<script src="${mod("mermaid/dist/mermaid.min.js")}"></script>
<script>
  window.mermaidDone = (async () => {
    if (window.mermaid) {
      window.mermaid.initialize({ startOnLoad: false, ...${JSON.stringify(mermaidTheme)} });
      await window.mermaid.run({ querySelector: "pre.mermaid-src" });
    }
  })();
</script>` : ""}</body></html>`;
}

// chrome-headless-shell is a plain executable with no app bundle, so macOS never gives it a Dock icon, which the full Chrome app run headless can get. It is looked for in CHROME_HEADLESS_SHELL, in a `browser` folder beside this script (`pnpm dlx @puppeteer/browsers install chrome-headless-shell@stable --path browser` puts it there) and in the Puppeteer cache; without one the system Chrome is used.
function headlessShellPath() {
  const find = (dir, depth = 0) => {
    let names = [];
    try {
      names = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }));
    } catch {}
    for (const e of names) {
      const p = path.join(dir, e.name);
      const kind = fs.statSync(p, { throwIfNoEntry: false });
      if (kind?.isFile() && e.name === "chrome-headless-shell") return p;
      if (kind?.isDirectory() && depth < 4) {
        const found = find(p, depth + 1);
        if (found) return found;
      }
    }
    return null;
  };
  if (process.env.CHROME_HEADLESS_SHELL && fs.existsSync(process.env.CHROME_HEADLESS_SHELL)) return process.env.CHROME_HEADLESS_SHELL;
  return find(path.join(here, "browser")) ?? find(path.join(os.homedir(), ".cache", "puppeteer", "chrome-headless-shell"));
}

let puppeteer;
function launch() {
  puppeteer ??= require("puppeteer-core");
  const shell = headlessShellPath();
  return puppeteer.launch({ executablePath: shell ?? chromePath(), headless: shell ? "shell" : true, args: ["--allow-file-access-from-files"] });
}

// Draws the page and cuts it into strips. The strips are captured together through the DevTools protocol.
async function shoot(browser, htmlFile, width, hash) {
  const page = await browser.newPage();
  try {
    await page.setViewport({ width, height: 900, deviceScaleFactor: 2 });
    await page.goto(pathToFileURL(htmlFile).href, { waitUntil: "load" });
    await page.evaluate(() => Promise.all([window.mermaidDone, document.fonts.ready]));
    const total = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight));
    const count = Math.min(MAX_STRIPS, Math.max(1, Math.ceil(total / STRIP_HEIGHT)));
    const client = await page.createCDPSession();
    return await Promise.all(
      Array.from({ length: count }, async (_, i) => {
        const y = i * STRIP_HEIGHT;
        const height = Math.min(STRIP_HEIGHT, total - y);
        const { data } = await client.send("Page.captureScreenshot", { format: "png", optimizeForSpeed: true, captureBeyondViewport: true, clip: { x: 0, y, width, height, scale: 2 } });
        return { name: `${hash}-${i + 1}.png`, height, buf: Buffer.from(data, "base64") };
      }),
    );
  } finally {
    await page.close().catch(() => {});
  }
}

// Renders one file into out and returns the manifest text. A file whose content hash already has a manifest writes nothing.
async function renderFile(params, getBrowser) {
  const { file, out, machine = "", width, theme } = params;
  const source = readSource({ machine, file });
  // Renders of one file at another width or theme are different renders: each pane keeps its own, and a new render replaces only the older one of the same key. (Replacing all renders of a file made two panes on one file delete each other's, and each deletion reloaded the mod and asked for the render again, for ever.)
  const sourceKey = createHash("sha256").update(`${machine}\0${file}\0${width}\0${theme}`).digest("hex").slice(0, 8);
  const hash = `${sourceKey}-${createHash("sha256").update(`${VERSION}\0${width}\0${theme}\0${source}`).digest("hex").slice(0, 12)}`;
  const manifestPath = path.join(out, `${hash}.json`);
  if (fs.existsSync(manifestPath)) return fs.readFileSync(manifestPath, "utf8");

  const html = buildHtml({ source, machine, file, width, theme });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-md-"));
  const htmlFile = path.join(work, "page.html");
  fs.writeFileSync(htmlFile, html);
  let strips;
  try {
    try {
      strips = await shoot(await getBrowser(), htmlFile, width, hash);
    } catch (e) {
      if (!/closed|disconnected|Target/i.test(String(e?.message))) throw e;
      strips = await shoot(await getBrowser(true), htmlFile, width, hash);
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }

  const htmlName = `${hash}.html`;
  const manifest = JSON.stringify({ hash, pages: strips.map((s) => s.name), width, heights: strips.map((s) => s.height), html: htmlName });
  fs.mkdirSync(out, { recursive: true });
  for (const s of strips) fs.writeFileSync(path.join(out, s.name), s.buf);
  fs.writeFileSync(path.join(out, htmlName), html);
  fs.writeFileSync(manifestPath, manifest);

  // Drop older renders: the older render with the same key, then the oldest beyond KEEP_RENDERS.
  const renders = fs.readdirSync(out).filter((n) => n.endsWith(".json") && n !== `${hash}.json`);
  const stale = renders.filter((n) => n.startsWith(`${sourceKey}-`));
  const rest = renders.filter((n) => !n.startsWith(`${sourceKey}-`)).map((n) => ({ n, t: fs.statSync(path.join(out, n)).mtimeMs })).sort((a, b) => a.t - b.t);
  for (const n of [...stale, ...rest.slice(0, Math.max(0, rest.length - KEEP_RENDERS + 1)).map((r) => r.n)]) {
    const id = n.slice(0, -5);
    for (const f of fs.readdirSync(out)) if (f === n || f.startsWith(`${id}-`) || f.startsWith(`${id}.`)) fs.rmSync(path.join(out, f), { force: true });
  }
  return manifest;
}

function normalize(p) {
  return { file: p.file, out: p.out, machine: p.machine || "", width: Number(p.width) || 880, theme: p.theme === "light" ? "light" : "dark" };
}

function statePathFor(app) {
  return path.join(os.homedir(), ".local", "state", "herdr-md", `${createHash("sha256").update(app).digest("hex").slice(0, 8)}.json`);
}

async function serve(statePath) {
  const token = randomBytes(16).toString("hex");
  let browser = null;
  let launching = null;
  const getBrowser = async (fresh = false) => {
    if (fresh && browser) {
      await browser.close().catch(() => {});
      browser = null;
    }
    if (browser?.connected) return browser;
    launching ??= launch().then((b) => {
      browser = b;
      b.on("disconnected", () => {
        if (browser === b) browser = null;
      });
      return b;
    }).finally(() => { launching = null; });
    return launching;
  };
  let queue = Promise.resolve();
  let timer;
  const shutdown = async () => {
    try {
      if (JSON.parse(fs.readFileSync(statePath, "utf8")).pid === process.pid) fs.rmSync(statePath, { force: true });
    } catch {}
    await browser?.close().catch(() => {});
    process.exit(0);
  };
  const touch = () => {
    clearTimeout(timer);
    timer = setTimeout(shutdown, IDLE_MS);
  };
  const server = http.createServer((req, res) => {
    touch();
    if (req.headers["x-token"] !== token) return void res.writeHead(403).end();
    if (req.url === "/ping") return void res.writeHead(200).end("ok");
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => {
      queue = queue.then(async () => {
        try {
          const manifest = await renderFile(normalize(JSON.parse(data)), getBrowser);
          res.writeHead(200, { "content-type": "application/json" }).end(manifest);
        } catch (e) {
          res.writeHead(500).end(String(e?.message ?? e));
        }
        touch();
      });
    });
  });
  server.listen(0, "127.0.0.1", () => {
    // Never run beside another server for the same state file.
    try {
      const other = JSON.parse(fs.readFileSync(statePath, "utf8")).pid;
      if (other && other !== process.pid) {
        process.kill(other, 0);
        process.exit(0);
      }
    } catch {}
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify({ port: server.address().port, token, pid: process.pid }), { mode: 0o600 });
    getBrowser().catch(() => {});
    touch();
  });
  for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, shutdown);
}

async function start(statePath) {
  const read = () => { try { return JSON.parse(fs.readFileSync(statePath, "utf8")); } catch { return null; } };
  const alive = async (st) => {
    try {
      return (await fetch(`http://127.0.0.1:${st.port}/ping`, { headers: { "x-token": st.token } })).ok;
    } catch { return false; }
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let st = read();
  if (st && (await alive(st))) return st;
  // One starter at a time: two panes asking together would otherwise each start a server, and each server a Chrome. The lock file is created exclusively; the first process to create it starts the server and the others wait for its state file. A lock older than 30 s is left over from a crash and is taken over.
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  const lock = `${statePath}.lock`;
  for (let i = 0; i < 200; i++) {
    try {
      fs.closeSync(fs.openSync(lock, "wx"));
      break;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      try {
        if (Date.now() - fs.statSync(lock).mtimeMs > 30000) fs.rmSync(lock, { force: true });
      } catch {}
      st = read();
      if (st && (await alive(st))) return st;
      await sleep(100);
    }
  }
  try {
    st = read();
    if (st && (await alive(st))) return st;
    fs.rmSync(statePath, { force: true });
    spawn(process.execPath, [path.join(here, "render.mjs"), "--serve", "--state", statePath], { detached: true, stdio: "ignore" }).unref();
    for (let i = 0; i < 100; i++) {
      await sleep(50);
      st = read();
      if (st) return st;
    }
    throw new Error("render server did not start");
  } finally {
    fs.rmSync(lock, { force: true });
  }
}

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
}
const flag = (name) => process.argv.includes(`--${name}`);

if (flag("serve")) {
  await serve(arg("state"));
} else if (flag("start")) {
  const st = await start(arg("state") ?? statePathFor(arg("app", "")));
  process.stdout.write(JSON.stringify({ port: st.port, token: st.token }));
  process.exit(0);
} else {
  const file = arg("file");
  const out = arg("out");
  if (!file || !out) {
    console.error("usage: render.mjs --file <path> --out <dir> [--machine <name>] [--width <css px>] [--theme dark|light]\n       render.mjs --start --app <app home>");
    process.exit(2);
  }
  let browser;
  const manifest = await renderFile(normalize({ file, out, machine: arg("machine", ""), width: arg("width", "880"), theme: arg("theme", "dark") }), async () => (browser ??= await launch()));
  await browser?.close();
  process.stdout.write(manifest);
}
