// Read-only code view at a line, opened by link.js for path:line clicks. props: { file, machine?, line? }.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState } from "gpui-base";
import { readTextFile, props, settings, theme, checking } from "herdr";

const LANG = { js: "js", mjs: "js", cjs: "js", jsx: "js", ts: "js", tsx: "js", json: "json", py: "python", rs: "rust", go: "go", sh: "bash", bash: "bash", zsh: "bash", md: "markdown", toml: "yaml", yml: "yaml", yaml: "yaml", lua: "lua", css: "css", html: "html" };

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

export default class CodeView extends View {
  init(_props, cx) {
    this.state = { kind: "loading" };
    if (checking()) return;
    const { file, machine, line } = props() ?? {};
    if (!file) {
      this.state = { kind: "error", message: "No file given." };
      return;
    }
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(file, { on: machine ?? null });
        const ext = file.split(".").pop().toLowerCase();
        this.editor = EditorState.new({ language: LANG[ext], value: text, readonly: true, font_family: settings().font_family });
        if (line) {
          const at = offsetOfLine(text, line);
          this.editor.set_selected_range({ start: at, end: at });
        }
        this.state = { kind: "ready", line };
      } catch (e) {
        this.state = { kind: "error", message: String(e?.message ?? e) };
      }
      cx.notify();
    });
  }

  render(_cx) {
    const t = theme();
    const { file, line } = props() ?? {};
    const bar = h_flex()
      .flex_none()
      .h(30)
      .px(12)
      .items_center()
      .bg(t.chrome)
      .border_b_1()
      .border_color(t.border)
      .text_size(12)
      .text_color(t.muted)
      .child(div().truncate().child(line ? `${file}:${line}` : (file ?? "")));
    const s = this.state;
    const body =
      s.kind === "ready"
        ? div().id("code").flex_1().min_h(0).child(Editor.new(this.editor).size_full())
        : div().flex_1().p(16).text_size(13).text_color(s.kind === "error" ? t.blocked : t.muted).child(s.kind === "error" ? s.message : "Loading...");
    return v_flex().id("code-root").size_full().bg(t.background).child(bar).child(body);
  }
}
