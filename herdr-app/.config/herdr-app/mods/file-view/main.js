// The one viewer and editor for a file. The links mod opens it in a pane with props { file, machine?, line? }.
// Source mode is Herdr's editor: the file's language, line numbers, the cursor at `line`, Save (cmd-s through keys.json "mod:file-view") and Show in Finder. A file on another machine is read only.
// A Markdown file has a second mode, Preview, and opens in it unless a line was asked for. One bar button switches between the two and is labelled with the mode it leads to. Preview also has Open in browser.
// Preview shows the file as images: the renderer in ~/.local/share/herdr-md draws it at the pane's width and this mod stacks the PNG strips in a scrollable column. The mod starts the renderer's server on first use.
// Herdr shows images only from inside the mod's own folder and reloads the mod on every write there. The renderer therefore writes only when the content hash changes, and the mode, width and cursor live in localStorage so that init() restores them after a reload.
import { View, div, image } from "gpui-kit";
import { h_flex, v_flex, Editor, EditorState, TextView } from "gpui-base";
import { exec, home, appHome, props, settings, theme, checking, window, readTextFile, writeTextFile, nextCommand, panes, focused, run } from "herdr";

// What Preview draws for a Markdown file. "image": the rendered strips described above, with GitHub styling, Mermaid and KaTeX. "text": Herdr's native Markdown view, which is instant and selectable but draws no images, diagrams, math or CSS. The choice between them is still open, so it is this one constant and "image" is the default.
const MARKDOWN_PREVIEW = "image";

const MOD = "file-view";
const RENDER_SCRIPT = () => `${home()}/.local/share/herdr-md/render.mjs`;
const RENDER_DIR = () => `${appHome()}/mods/${MOD}`;
const SERVER_KEY = `${MOD}:server`;
const DEFAULT_WIDTH = 880;
const RESIZE_DELAY_MS = 150;
const DRAFT_DELAY_MS = 200;
const NAME_WINDOW_MS = 3000;
const NAME_RETRY_MS = 150;
const MARKDOWN = /\.(md|markdown|mdx)$/i;
const LABEL = { preview: "Preview", source: "Source" };
const LANGUAGE = { js: "js", mjs: "js", cjs: "js", jsx: "js", ts: "js", tsx: "js", json: "json", py: "python", rs: "rust", go: "go", sh: "bash", bash: "bash", zsh: "bash", md: "markdown", markdown: "markdown", mdx: "markdown", toml: "yaml", yml: "yaml", yaml: "yaml", lua: "lua", css: "css", html: "html" };

// Per file state that survives a reload: { mode, width, cursor, draft }. The draft is the unsaved Source text, { text, base }, where base is the file text it was edited from. Herdr reloads every copy of this mod whenever a file is written into the mod's folder (each render writes one), so a render for one pane would otherwise discard the unsaved edits of another pane on the same file. All panes on a file share one draft: when two panes have unsaved edits, the one edited last is the one that comes back.
function load(file) {
  try {
    return JSON.parse(localStorage.getItem(`${MOD}:${file}`) || "{}");
  } catch {
    return {};
  }
}
function store(file, patch) {
  localStorage.setItem(`${MOD}:${file}`, JSON.stringify({ ...load(file), ...patch }));
}

const isMac = () => window()?.platform === "macos";
const openExternal = (target) => exec(isMac() ? "open" : "xdg-open", [target]);
const errorText = (e) => String(e?.message ?? e);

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

// The native Markdown view has no math, so a $$ block goes in as a code block (a Mermaid block already is one).
const forNativeView = (text) => text.replace(/^\$\$[ \t]*\n?([\s\S]*?)\n?\$\$[ \t]*$/gm, "```math\n$1\n```");

export default class FileView extends View {
  init(_props, cx) {
    this.rendered = { kind: "loading" }; // the image render: loading, ready (the renderer's manifest) or error
    this.resizeTick = 0;
    this.draftTick = 0;
    this.dirty = false;
    this.message = "";
    if (checking()) return;
    const { file, machine, line } = props() ?? {};
    this.file = file;
    this.machine = machine ?? null;
    this.line = line ?? null;
    this.markdown = MARKDOWN.test(file ?? "");
    this.bornAt = Date.now();
    this.paneName = file ? `${file.split("/").pop()}${line != null ? `:${line}` : ""}` : null;
    if (!file) {
      this.rendered = { kind: "error", message: "No file given." };
      return;
    }
    const saved = load(file);
    this.mode = !this.markdown || this.line != null || saved.mode === "source" ? "source" : "preview";
    // Without a remembered width the first render waits for onSize() to report the pane's real width.
    this.width = saved.width ?? null;
    this.nameThePane(cx);
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "save") await this.save(cx);
        else if (command === "source" || command === "preview") await this.setMode(command, cx);
      }
    });
    cx.spawn(async (cx) => {
      if (this.markdown && this.width != null) await this.renderImages(this.width);
      if (this.mode === "source") await this.openSource(this.line != null ? null : saved.cursor);
      else await this.loadPreviewText();
      cx.notify();
    });
  }

  // Asks the renderer for this file at this width and keeps its manifest { pages, width, heights, html }. An unchanged file and width write nothing.
  async renderImages(width) {
    const params = { file: this.file, out: RENDER_DIR(), machine: this.machine ?? "", width, theme: settings().dark === false ? "light" : "dark" };
    try {
      const manifest = (await this.askRenderServer(params)) ?? (await this.renderOnce(params));
      this.rendered = { kind: "ready", ...JSON.parse(manifest) };
    } catch (e) {
      this.rendered = { kind: "error", message: errorText(e) };
    }
  }

  // The render server keeps one headless Chrome alive between renders and exits after a few idle minutes. Returns the manifest text, null when no server could be reached or started, and throws the server's message when a render failed.
  async askRenderServer(params) {
    const post = async (server) => {
      const res = await fetch(`http://127.0.0.1:${server.port}/render`, { method: "POST", headers: { "x-token": server.token }, body: JSON.stringify(params) });
      const text = await res.text();
      if (!res.ok) throw Object.assign(new Error(text || `render server ${res.status}`), { fromServer: true });
      return text;
    };
    try {
      const known = JSON.parse(localStorage.getItem(SERVER_KEY) || "null");
      if (known) return await post(known);
    } catch (e) {
      if (e.fromServer) throw e;
    }
    try {
      const r = await exec("node", [RENDER_SCRIPT(), "--start", "--app", appHome()], { timeout: 20000 });
      if (r.code !== 0) return null;
      localStorage.setItem(SERVER_KEY, r.stdout);
      return await post(JSON.parse(r.stdout));
    } catch (e) {
      if (e.fromServer) throw e;
      return null;
    }
  }

  // The fallback without a server: the script starts its own Chrome, renders once and exits.
  async renderOnce(params) {
    const args = [RENDER_SCRIPT(), "--file", params.file, "--out", params.out, "--theme", params.theme, "--width", String(params.width)];
    if (params.machine) args.push("--machine", params.machine);
    const r = await exec("node", args, { timeout: 120000 });
    if (r.code !== 0) throw new Error(r.stderr.trim().split("\n").pop() || `render exited ${r.code}`);
    return r.stdout;
  }

  async readFile() {
    const text = await readTextFile(this.file, { on: this.machine });
    if (text == null) throw new Error("File not found.");
    return text;
  }

  async openSource(cursor) {
    if (this.editor) return;
    try {
      const text = await this.readFile();
      // Unsaved text from before a reload comes back only while the file still has the text it was edited from.
      const draft = load(this.file).draft;
      const restored = draft && draft.base === text ? draft.text : null;
      this.original = text;
      this.editor = EditorState.new({
        language: LANGUAGE[this.file.split(".").pop().toLowerCase()],
        value: restored ?? text,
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
        this.keepDraft(cx);
      });
      this.dirty = restored != null && restored !== text;
      const at = this.line != null ? offsetOfLine(text, this.line) : cursor;
      if (at) this.editor.set_selected_range({ start: at, end: at });
      this.editor.focus();
    } catch (e) {
      this.message = errorText(e);
    }
  }

  // Writes the unsaved text to the draft shortly after the last edit, or drops the draft when nothing is unsaved.
  keepDraft(cx) {
    const tick = ++this.draftTick;
    cx.timer.after(DRAFT_DELAY_MS, () => {
      if (tick !== this.draftTick || !this.editor) return;
      const text = this.editor.value();
      store(this.file, { draft: text === this.original ? null : { text, base: this.original } });
    });
  }

  // Only the "text" preview needs the file's text; it shows the editor's text when Source has been opened.
  async loadPreviewText() {
    if (MARKDOWN_PREVIEW !== "text" || !this.markdown) return;
    try {
      this.previewText = this.editor ? this.editor.value() : await this.readFile();
    } catch (e) {
      this.message = errorText(e);
    }
  }

  showsImages() {
    return this.mode === "preview" && MARKDOWN_PREVIEW === "image";
  }

  async setMode(mode, cx) {
    if (!this.markdown || mode === this.mode) return;
    this.mode = mode;
    store(this.file, { mode });
    if (mode === "source") {
      await this.openSource(load(this.file).cursor);
    } else {
      this.editor?.blur();
      await this.loadPreviewText();
      // The pane may have been resized while Source was showing.
      if (this.showsImages() && this.paneWidth && this.paneWidth !== this.width) {
        cx.notify();
        await this.renderAt(this.paneWidth);
      }
    }
    cx.notify();
  }

  async renderAt(width) {
    this.width = width;
    store(this.file, { width });
    await this.renderImages(width);
  }

  // Saves the editor text, then renders again. The render's write reloads this mod, and init() restores the mode and cursor.
  async save(cx) {
    if (this.mode !== "source" || !this.editor || this.machine) return;
    const text = this.editor.value();
    try {
      if (text !== this.original) await writeTextFile(this.file, text, this.original);
      this.original = text;
      this.dirty = false;
      this.message = "Saved";
      this.draftTick++;
      store(this.file, { cursor: this.editor.selected_range().start, draft: null });
      cx.notify();
      if (this.markdown) await this.renderImages(this.width ?? this.paneWidth ?? DEFAULT_WIDTH);
    } catch (e) {
      this.message = `Not saved: ${errorText(e)}`;
    }
    cx.notify();
  }

  // Renders at the pane's width: at once on the first report when no width was remembered, and after a short delay when the pane is resized while the images show.
  onSize(size, cx) {
    if (!this.markdown) return;
    const width = Math.max(200, Math.floor(size.width / (settings().zoom || 1)));
    this.paneWidth = width;
    const render = (cx) =>
      cx.spawn(async (cx) => {
        await this.renderAt(width);
        cx.notify();
      });
    if (this.width == null) {
      this.width = width;
      render(cx);
      return;
    }
    if (width === this.width || !this.showsImages()) return;
    const tick = ++this.resizeTick;
    cx.timer.after(RESIZE_DELAY_MS, (cx) => {
      if (tick === this.resizeTick && this.showsImages()) render(cx);
    });
  }

  // A new mod pane has no name, and its header then shows the mod name ("file-view"). A mod does not know its own pane id and run() returns none, so for the first seconds after this copy starts it names the focused file-view pane, which is the new one because a split focuses it, after the file and line. Nothing is renamed when a pane already carries that name (a reload of a copy whose pane is named) or when the focused pane is not an unnamed file-view pane. A second pane on the same file and line therefore keeps the mod name.
  nameThePane(cx) {
    if (!this.paneName || this.named || Date.now() - this.bornAt > NAME_WINDOW_MS) return;
    const all = panes();
    if (all.some((p) => p.mod === MOD && p.name === this.paneName)) {
      this.named = true;
      return;
    }
    const focus = focused()?.pane;
    const mine = all.find((p) => p.pane === focus && p.mod === MOD && !p.name);
    if (mine) {
      this.named = true;
      run("pane.rename", { pane: mine.pane, name: this.paneName });
    } else {
      // The pane may not be listed or focused yet when this copy starts: look again shortly.
      cx.timer.after(NAME_RETRY_MS, (cx) => this.nameThePane(cx));
    }
  }

  // The renderer writes the page as HTML beside the images; its print styles fit the paper.
  openInBrowser() {
    if (this.rendered.kind === "ready") openExternal(`${RENDER_DIR()}/${this.rendered.html}`);
  }

  showInFinder() {
    if (isMac()) exec("open", ["-R", this.file]);
    else openExternal(this.file.replace(/\/[^/]*$/, "") || "/");
  }

  button(id, label, onClick) {
    const t = theme();
    return div().id(id).flex_none().px(8).py(3).rounded(5).border_1().border_color(t.border).text_color(t.foreground).hover((el) => el.bg(t.hover)).on_click(onClick).child(label);
  }

  bar() {
    const t = theme();
    const source = this.mode === "source";
    const local = !this.machine;
    const name = (this.file ?? "").split("/").pop();
    const title = `${name}${source && this.line ? `:${this.line}` : ""}${this.dirty ? " (modified)" : ""}${this.message ? `  ${this.message}` : ""}`;
    const otherMode = source ? "preview" : "source";
    return h_flex()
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
      .child(div().flex_1().truncate().text_color(t.muted).child(title))
      .when(source && local, (el) => el.child(this.button("fv-save", "Save", (_e, cx) => this.save(cx))))
      .when(this.markdown, (el) => el.child(this.button("fv-mode", LABEL[otherMode], (_e, cx) => this.setMode(otherMode, cx))))
      .when(local, (el) => el.child(this.button("fv-finder", "Show in Finder", () => this.showInFinder())))
      .when(this.markdown, (el) => el.child(this.button("fv-browser", "Open in browser", () => this.openInBrowser())));
  }

  note(text, failed) {
    const t = theme();
    return div().flex_1().p(16).text_size(13).text_color(failed ? t.blocked : t.muted).child(text);
  }

  body() {
    const t = theme();
    if (this.mode === "source") {
      if (this.editor) return div().id("fv-source").flex_1().min_h(0).child(Editor.new(this.editor).size_full());
      return this.note(this.message || "Loading...", Boolean(this.message));
    }
    if (MARKDOWN_PREVIEW === "text") {
      if (this.previewText == null) return this.note(this.message || "Loading...", Boolean(this.message));
      const view = TextView.markdown("fv-text-view", forNativeView(this.previewText))
        .selectable(true)
        .scrollable(true)
        .size_full()
        .on_link_click((url) => {
          if (/^https?:\/\//.test(url)) openExternal(url);
        });
      return div().id("fv-text").flex_1().min_h(0).p(16).text_color(t.foreground).text_size(14).child(view);
    }
    const r = this.rendered;
    if (r.kind !== "ready") return this.note(r.kind === "error" ? r.message : "Rendering...", r.kind === "error");
    return v_flex()
      .id("fv-pages")
      .flex_1()
      .min_h(0)
      .overflow_y_scrollbar()
      .items_start()
      .children(r.pages.map((page, i) => image(`mods/${MOD}/${page}`).w(r.width).h(r.heights[i]).flex_none()));
  }

  render(_cx) {
    return v_flex()
      .id("fv-root")
      .size_full()
      .bg(theme().background)
      .on_size_change((size, cx) => this.onSize(size, cx))
      .child(this.bar())
      .child(this.body());
  }
}
