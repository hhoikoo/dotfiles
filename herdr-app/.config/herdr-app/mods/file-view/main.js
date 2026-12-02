// File view for every file Cmd-click opens. props: { file, machine?, line? }. Source mode is Herdr's editor (the file's language, line numbers, cursor at `line`),
// saved with cmd-s through keys.json "mod:file-view", with Show in Finder. A Markdown file opens in Preview (or the last mode: Text is Herdr's native selectable Markdown view, which draws no images, so math and Mermaid show as code), where the renderer in ~/.local/share/herdr-md turns it
// into PNG strips at the pane's width (markdown-it, GitHub styles, Mermaid, KaTeX, headless Chrome kept alive in a render server the mod starts on first use) shown in a
// scrollable column, and the bar has a button that goes to the next mode (Preview, Text, Source) plus "Open in browser". Every other file opens in source. Files on another machine are read only.
//
// Herdr shows images only from inside the mod's own folder and reloads the mod on every write
// there. The renderer therefore writes only when the content hash changes, and init() runs it on
// every load: a reload after a write finds the manifest and writes nothing. Because a write
// restarts the mod, the mode, width and cursor are kept in localStorage and restored by init().
import { View, div, image } from "gpui-kit";
import { h_flex, v_flex, Editor, EditorState, TextView } from "gpui-base";
import { run, exec, home, appHome, props, settings, theme, checking, window, readTextFile, writeTextFile, nextCommand } from "herdr";

const MOD = "file-view";
const LABEL = { view: "Preview", text: "Text", source: "Source" };
const MODES = ["view", "text", "source"];
const MARKDOWN = /\.(md|markdown|mdx)$/i;
const LANG = { js: "js", mjs: "js", cjs: "js", jsx: "js", ts: "js", tsx: "js", json: "json", py: "python", rs: "rust", go: "go", sh: "bash", bash: "bash", zsh: "bash", md: "markdown", markdown: "markdown", mdx: "markdown", toml: "yaml", yml: "yaml", yaml: "yaml", lua: "lua", css: "css", html: "html" };
const MAC = () => window()?.platform === "macos";
const DEFAULT_WIDTH = 880;
const RESIZE_DELAY_MS = 150;
const SERVER_KEY = `${MOD}:server`;

const storeKey = (file) => `${MOD}:${file}`;
function load(file) {
  try {
    return JSON.parse(localStorage.getItem(storeKey(file)) || "{}");
  } catch {
    return {};
  }
}
function store(file, patch) {
  localStorage.setItem(storeKey(file), JSON.stringify({ ...load(file), ...patch }));
}

// UTF-16 offset of the start of a 1-based line.
function offsetOfLine(text, line) {
  let offset = 0;
  for (let i = 1; i < line; i++) {
    const next = text.indexOf("\n", offset);
    if (next < 0) break;
    offset = next + 1;
  }
  return offset;
}

export default class FileView extends View {
  init(_props, cx) {
    this.state = { kind: "loading" };
    this.tick = 0;
    this.dirty = false;
    this.message = "";
    if (checking()) return;
    const { file, machine, line } = props() ?? {};
    this.file = file;
    this.line = line ?? null;
    this.markdown = MARKDOWN.test(file ?? "");
    this.machine = machine ?? null;
    if (!file) {
      this.state = { kind: "error", message: "No file given." };
      return;
    }
    const saved = load(file);
    // A Markdown file opens in Preview unless a line was asked for or the last visit ended in Source; any other file is always source.
    this.mode = !this.markdown || this.line != null ? "source" : MODES.includes(saved.mode) ? saved.mode : "view";
    this.width = saved.width ?? null;
    this.started = !this.markdown || this.width != null;
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "save") await this.save(cx);
        else if (command === "source") await this.setMode("source", cx);
        else if (command === "view") await this.setMode("view", cx);
        else if (command === "text") await this.setMode("text", cx);
        else if (command === "toggle") await this.setMode(this.nextMode(), cx);
      }
    });
    cx.spawn(async (cx) => {
      if (this.markdown && this.width != null) await this.renderDoc(this.width);
      if (this.mode === "source") await this.openSource(this.line != null ? null : saved.cursor);
      if (this.mode === "text") await this.openText();
      cx.notify();
    });
  }

  // Asks the render server (one Chrome kept alive, started on first use, gone after a few idle minutes) for this width;
  // an unchanged file and width write nothing. Without a server the script renders once on its own.
  async renderDoc(width) {
    const script = `${home()}/.local/share/herdr-md/render.mjs`;
    const params = { file: this.file, out: `${appHome()}/mods/${MOD}`, machine: this.machine ?? "", width, theme: settings().dark === false ? "light" : "dark" };
    try {
      let text = await this.askServer(script, params);
      if (text == null) {
        const args = [script, "--file", this.file, "--out", params.out, "--theme", params.theme, "--width", String(width)];
        if (this.machine) args.push("--machine", this.machine);
        const r = await exec("node", args, { timeout: 120000 });
        if (r.code !== 0) throw new Error(r.stderr.trim().split("\n").pop() || `render exited ${r.code}`);
        text = r.stdout;
      }
      this.state = { kind: "ready", ...JSON.parse(text) };
    } catch (e) {
      this.state = { kind: "error", message: String(e?.message ?? e) };
    }
  }

  // Returns the manifest text, null when no server could be reached, and throws the server's message when a render failed.
  async askServer(script, params) {
    const post = async (srv) => {
      const res = await fetch(`http://127.0.0.1:${srv.port}/render`, { method: "POST", headers: { "x-token": srv.token }, body: JSON.stringify(params) });
      const text = await res.text();
      if (!res.ok) throw Object.assign(new Error(text || `render server ${res.status}`), { fromServer: true });
      return text;
    };
    try {
      this.server ??= JSON.parse(localStorage.getItem(SERVER_KEY) || "null");
      if (this.server) return await post(this.server);
    } catch (e) {
      if (e.fromServer) throw e;
    }
    try {
      const r = await exec("node", [script, "--start", "--app", appHome()], { timeout: 20000 });
      if (r.code !== 0) return null;
      this.server = JSON.parse(r.stdout);
      localStorage.setItem(SERVER_KEY, r.stdout);
      return await post(this.server);
    } catch (e) {
      if (e.fromServer) throw e;
      return null;
    }
  }

  async openSource(cursor) {
    if (this.editor) return;
    try {
      const text = await readTextFile(this.file, { on: this.machine });
      if (text == null) throw new Error("File not found.");
      this.original = text;
      this.editor = EditorState.new({
        language: LANG[this.file.split(".").pop().toLowerCase()],
        value: text,
        readonly: this.machine != null,
        soft_wrap: this.markdown,
        font_family: settings().font_family,
        syntax: { heading: theme().accent, link: theme().ansi6 },
      });
      this.editor.on("change", (_e, cx) => {
        const dirty = this.editor.value() !== this.original;
        if (dirty !== this.dirty) {
          this.dirty = dirty;
          cx.notify();
        }
      });
      const at = this.line != null ? offsetOfLine(text, this.line) : cursor;
      if (at) this.editor.set_selected_range({ start: at, end: at });
      this.editor.focus();
    } catch (e) {
      this.message = String(e?.message ?? e);
    }
  }

  // Preview (images), Text (native, selectable) and Source, in that order; the button names the mode it leads to.
  nextMode() {
    return MODES[(MODES.indexOf(this.mode) + 1) % MODES.length];
  }

  // The text for the native view: the file as Markdown, with $$ blocks shown as code since the native view has no math.
  async openText() {
    try {
      const text = this.editor ? this.editor.value() : await readTextFile(this.file, { on: this.machine });
      if (text == null) throw new Error("File not found.");
      this.text = text;
    } catch (e) {
      this.message = String(e?.message ?? e);
    }
  }

  // The native view draws no images, math or Mermaid, so math blocks go in as code blocks (Mermaid already is one).
  nativeText() {
    return this.text.replace(/^\$\$[ \t]*\n?([\s\S]*?)\n?\$\$[ \t]*$/gm, "```math\n$1\n```");
  }

  async setMode(mode, cx) {
    if (!this.markdown && mode !== "source") return;
    this.mode = mode;
    store(this.file, { mode });
    if (mode === "source") await this.openSource(load(this.file).cursor);
    else this.editor?.blur();
    if (mode === "text") await this.openText();
    if (mode === "view" && this.paneWidth && this.paneWidth !== this.width) {
      this.width = this.paneWidth;
      store(this.file, { width: this.width });
      cx.notify();
      await this.renderDoc(this.width);
    }
    cx.notify();
  }

  // Saves the editor text, then renders again; the render's write restarts this mod, and init() restores the mode and cursor.
  async save(cx) {
    if (this.mode !== "source" || !this.editor || this.machine) return;
    const text = this.editor.value();
    try {
      if (text !== this.original) await writeTextFile(this.file, text, this.original);
      this.original = text;
      this.text = text;
      this.dirty = false;
      this.message = "Saved";
      store(this.file, { cursor: this.editor.selected_range().start });
      cx.notify();
      if (this.markdown) await this.renderDoc(this.width ?? this.paneWidth ?? DEFAULT_WIDTH);
    } catch (e) {
      this.message = `Not saved: ${String(e?.message ?? e)}`;
    }
    cx.notify();
  }

  onSize(size, cx) {
    if (this.file == null || !this.markdown) return;
    const width = Math.max(200, Math.floor(size.width / (settings().zoom || 1)));
    this.paneWidth = width;
    if (!this.started) {
      // First open without a remembered width: render once at the real width.
      this.started = true;
      this.width = width;
      store(this.file, { width });
      cx.spawn(async (cx) => {
        await this.renderDoc(width);
        cx.notify();
      });
      return;
    }
    if (width === this.width || this.mode !== "view") return;
    const tick = ++this.tick;
    cx.timer.after(RESIZE_DELAY_MS, (cx) => {
      if (tick !== this.tick || this.mode !== "view") return;
      this.width = width;
      store(this.file, { width });
      cx.spawn(async (cx) => {
        await this.renderDoc(width);
        cx.notify();
      });
    });
  }

  openInBrowser() {
    if (this.state.kind !== "ready") return;
    exec(MAC() ? "open" : "xdg-open", [`${appHome()}/mods/${MOD}/${this.state.html}`]);
  }

  showInFinder() {
    if (this.machine) return;
    if (MAC()) exec("open", ["-R", this.file]);
    else exec("xdg-open", [this.file.replace(/\/[^/]*$/, "") || "/"]);
  }

  button(id, label, onClick, active = false) {
    const t = theme();
    return div()
      .id(id)
      .flex_none()
      .px(8)
      .py(3)
      .rounded(5)
      .border_1()
      .border_color(active ? t.accent : t.border)
      .text_color(t.foreground)
      .hover((el) => el.bg(t.hover))
      .on_click(onClick)
      .child(label);
  }

  render(cx) {
    const t = theme();
    const s = this.state;
    const source = this.mode === "source";
    const text = this.mode === "text";
    const name = (props()?.file ?? "").split("/").pop();
    const line = props()?.line;
    const bar = h_flex()
      .id("fv-bar")
      .flex_none()
      .h(34)
      .px(12)
      .gap(8)
      .items_center()
      .bg(t.chrome)
      .border_b_1()
      .border_color(t.border)
      .text_size(12)
      .child(div().flex_1().truncate().text_color(t.muted).child(`${name}${source && line ? `:${line}` : ""}${this.dirty ? " (modified)" : ""}${this.message ? `  ${this.message}` : ""}`))
      .when(source && !this.machine, (el) => el.child(this.button("fv-save", "Save", (_e, cx) => this.save(cx))))
      .when(this.markdown, (el) => el.child(this.button("fv-mode", LABEL[this.nextMode()], (_e, cx) => this.setMode(this.nextMode(), cx))))
      .when(!this.machine, (el) => el.child(this.button("fv-finder", "Show in Finder", () => this.showInFinder())))
      .when(this.markdown, (el) => el.child(this.button("fv-browser", "Open in browser", () => this.openInBrowser())));
    let body;
    if (source && this.editor) {
      body = div().id("fv-source").flex_1().min_h(0).child(Editor.new(this.editor).size_full());
    } else if (text && this.text != null) {
      body = div()
        .id("fv-text")
        .flex_1()
        .min_h(0)
        .p(16)
        .text_color(t.foreground)
        .text_size(14)
        .child(
          TextView.markdown("fv-text-view", this.nativeText())
            .selectable(true)
            .scrollable(true)
            .size_full()
            .on_link_click((url) => {
              if (/^https?:\/\//.test(url)) exec(MAC() ? "open" : "xdg-open", [url]);
            }),
        );
    } else if (this.mode === "view" && s.kind === "ready") {
      body = v_flex()
        .id("fv-pages")
        .flex_1()
        .min_h(0)
        .overflow_y_scrollbar()
        .items_start()
        .children(s.pages.map((p, i) => image(`mods/${MOD}/${p}`).w(s.width).h(s.heights[i]).flex_none()));
    } else {
      const failed = (s.kind === "error" && this.mode === "view") || ((source || text) && this.message);
      body = div().flex_1().p(16).text_size(13).text_color(failed ? t.blocked : t.muted).child(source || text ? this.message || "Loading..." : s.kind === "error" ? s.message : "Rendering...");
    }
    return v_flex()
      .id("fv-root")
      .size_full()
      .bg(t.background)
      .on_size_change((size, cx) => this.onSize(size, cx))
      .child(bar)
      .child(body);
  }
}
