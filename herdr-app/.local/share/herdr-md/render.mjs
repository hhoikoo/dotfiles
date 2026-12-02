#!/usr/bin/env node
// Render a Markdown file to PNG strips for the Herdr md-viewer mod.
//
// markdown-it builds the HTML (GitHub stylesheet, highlight.js, KaTeX), headless Chrome
// (puppeteer-core, the system Chrome) draws it, Mermaid runs in that page, and the page is cut
// into strips short enough for one GPU texture each.
//
// Usage: render.mjs --file <path> --out <dir> [--machine <name>] [--width <css px>] [--theme dark|light]
//
// Prints one JSON line {hash, pages, width, heights, html}. The images are named <hash>-<n>.png, <hash>.html is the page for a browser, and they
// are written into --out only when no manifest for the same content exists. The viewer mod
// reloads on every write into its folder, so an unchanged file must write nothing.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const VERSION = "4";
const STRIP_HEIGHT = 1500; // css px per image
const MAX_STRIPS = 60;
const KEEP_RENDERS = 12;

// The script is reached through a stow link; node_modules sits beside the link, not beside the repo file.
const here = path.dirname(path.resolve(process.argv[1] ?? fileURLToPath(import.meta.url)));
const require = createRequire(path.join(here, "render.mjs"));

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
}
const file = arg("file");
const out = arg("out");
const machine = arg("machine", "");
const width = Number(arg("width", "880"));
const theme = arg("theme", "dark") === "light" ? "light" : "dark";
if (!file || !out) {
  console.error("usage: render.mjs --file <path> --out <dir> [--machine <name>] [--width <css px>] [--theme dark|light]");
  process.exit(2);
}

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

function readSource() {
  if (machine) return execFileSync("hc", ["file", "read", "--on", machine, file], { encoding: "utf8", maxBuffer: 64 << 20 });
  return fs.readFileSync(file, "utf8");
}

const source = readSource();
const sourceKey = createHash("sha256").update(`${machine}\0${file}`).digest("hex").slice(0, 8);
const hash = `${sourceKey}-${createHash("sha256").update(`${VERSION}\0${width}\0${theme}\0${source}`).digest("hex").slice(0, 12)}`;
const manifestPath = path.join(out, `${hash}.json`);

if (fs.existsSync(manifestPath)) {
  process.stdout.write(fs.readFileSync(manifestPath, "utf8"));
  process.exit(0);
}

const MarkdownIt = require("markdown-it");
const hljs = require("highlight.js");
const katexPlugin = require("@vscode/markdown-it-katex").default ?? require("@vscode/markdown-it-katex");

const md = new MarkdownIt({
  html: false,
  linkify: true,
  highlight(code, lang) {
    if (lang === "mermaid") return `<pre class="mermaid-src">${md.utils.escapeHtml(code)}</pre>`;
    const body = lang && hljs.getLanguage(lang) ? hljs.highlight(code, { language: lang }).value : md.utils.escapeHtml(code);
    return `<pre><code class="hljs">${body}</code></pre>`;
  },
}).use(katexPlugin);

const mod = (p) => pathToFileURL(path.join(here, "node_modules", p)).href;
const css = (p) => `<link rel="stylesheet" href="${mod(p)}">`;
const dark = theme === "dark";
const colors = dark ? { bg: "#060606", fg: "#f8f8f0", pre: "#141414" } : { bg: "#ffffff", fg: "#1f2328", pre: "#f6f8fa" };
const baseDir = machine ? here : path.dirname(path.resolve(file));
const narrow = width < 560;
const mermaidTheme = dark
  ? { theme: "base", themeVariables: { darkMode: true, background: "#060606", primaryColor: "#1c2430", primaryTextColor: "#f8f8f0", primaryBorderColor: "#98b0e0", lineColor: "#909090", secondaryColor: "#141414", tertiaryColor: "#141414", textColor: "#f8f8f0" } }
  : { theme: "default" };
// The page has no fixed width: the PNG render sets it through the viewport, a browser uses its window,
// and print uses the paper (light colors, 18 mm margins, code wrapped, blocks kept whole).
const html = `<!doctype html><html><head><meta charset="utf-8"><base href="${pathToFileURL(baseDir + path.sep).href}">
${dark ? `<link rel="stylesheet" media="screen" href="${mod("github-markdown-css/github-markdown-dark.css")}">
<link rel="stylesheet" media="screen" href="${mod("highlight.js/styles/github-dark.css")}">
<link rel="stylesheet" media="print" href="${mod("github-markdown-css/github-markdown-light.css")}">
<link rel="stylesheet" media="print" href="${mod("highlight.js/styles/github.css")}">` : `${css("github-markdown-css/github-markdown-light.css")}
${css("highlight.js/styles/github.css")}`}
${css("katex/dist/katex.min.css")}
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
</style></head><body><article class="markdown-body">${md.render(source)}</article>
<script src="${mod("mermaid/dist/mermaid.min.js")}"></script>
<script>
  window.mermaidDone = (async () => {
    if (window.mermaid) {
      window.mermaid.initialize({ startOnLoad: false, ...${JSON.stringify(mermaidTheme)} });
      await window.mermaid.run({ querySelector: "pre.mermaid-src" });
    }
    await document.fonts.ready;
  })();
</script></body></html>`;

const puppeteer = require("puppeteer-core");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-md-"));
const htmlFile = path.join(work, "page.html");
fs.writeFileSync(htmlFile, html);

const browser = await puppeteer.launch({ executablePath: chromePath(), headless: true, args: ["--allow-file-access-from-files"] });
const strips = [];
try {
  const page = await browser.newPage();
  await page.setViewport({ width, height: 900, deviceScaleFactor: 2 });
  await page.goto(pathToFileURL(htmlFile).href, { waitUntil: "networkidle0" });
  await page.evaluate(() => window.mermaidDone);
  const total = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight));
  const count = Math.min(MAX_STRIPS, Math.max(1, Math.ceil(total / STRIP_HEIGHT)));
  for (let i = 0; i < count; i++) {
    const y = i * STRIP_HEIGHT;
    const height = Math.min(STRIP_HEIGHT, total - y);
    const name = `${hash}-${i + 1}.png`;
    await page.screenshot({ path: path.join(work, name), clip: { x: 0, y, width, height }, captureBeyondViewport: true });
    strips.push({ name, height });
  }
} finally {
  await browser.close();
}

const htmlName = `${hash}.html`;
const manifest = JSON.stringify({ hash, pages: strips.map((s) => s.name), width, heights: strips.map((s) => s.height), html: htmlName });
fs.mkdirSync(out, { recursive: true });
for (const s of strips) fs.copyFileSync(path.join(work, s.name), path.join(out, s.name));
fs.writeFileSync(path.join(out, htmlName), html);
fs.writeFileSync(manifestPath, manifest);
fs.rmSync(work, { recursive: true, force: true });

// Drop older renders: any other render of this file, then the oldest beyond KEEP_RENDERS.
const renders = fs.readdirSync(out).filter((n) => n.endsWith(".json") && n !== `${hash}.json`);
const stale = renders.filter((n) => n.startsWith(`${sourceKey}-`));
const rest = renders.filter((n) => !n.startsWith(`${sourceKey}-`)).map((n) => ({ n, t: fs.statSync(path.join(out, n)).mtimeMs })).sort((a, b) => a.t - b.t);
for (const n of [...stale, ...rest.slice(0, Math.max(0, rest.length - KEEP_RENDERS + 1)).map((r) => r.n)]) {
  const id = n.slice(0, -5);
  for (const f of fs.readdirSync(out)) if (f === n || f.startsWith(`${id}-`) || f.startsWith(`${id}.`)) fs.rmSync(path.join(out, f), { force: true });
}
process.stdout.write(manifest);
