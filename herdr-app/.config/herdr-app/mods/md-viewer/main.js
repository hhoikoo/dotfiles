// Markdown viewer. props: { file, machine? }. The renderer in ~/.local/share/herdr-md turns the
// file into PNG strips (markdown-it, GitHub styles, Mermaid, KaTeX, headless Chrome); this mod
// shows them in a scrollable column with an "Open in browser" button.
//
// Herdr shows images only from inside the mod's own folder and reloads the mod on every write
// there. The renderer therefore writes only when the content hash changes, and init() runs it on
// every load: a reload after a write finds the manifest and writes nothing.
import { View, div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { exec, home, appHome, props, settings, theme, checking, window } from "herdr";

const MOD = "md-viewer";
const MAC = () => window()?.platform === "macos";

export default class MdViewer extends View {
  init(_props, cx) {
    this.state = { kind: "loading" };
    if (checking()) return;
    const { file, machine } = props() ?? {};
    if (!file) {
      this.state = { kind: "error", message: "No file given." };
      return;
    }
    cx.spawn(async (cx) => {
      try {
        const args = [`${home()}/.local/share/herdr-md/render.mjs`, "--file", file, "--out", `${appHome()}/mods/${MOD}`, "--theme", settings().dark === false ? "light" : "dark"];
        if (machine) args.push("--machine", machine);
        const r = await exec("node", args, { timeout: 120000 });
        if (r.code !== 0) throw new Error(r.stderr.trim().split("\n").pop() || `render exited ${r.code}`);
        this.state = { kind: "ready", ...JSON.parse(r.stdout) };
      } catch (e) {
        this.state = { kind: "error", message: String(e?.message ?? e) };
      }
      cx.notify();
    });
  }

  openInBrowser() {
    if (this.state.kind !== "ready") return;
    exec(MAC() ? "open" : "xdg-open", [`${appHome()}/mods/${MOD}/${this.state.html}`]);
  }

  render(_cx) {
    const t = theme();
    const s = this.state;
    const name = (props()?.file ?? "").split("/").pop();
    const bar = h_flex()
      .id("md-bar")
      .flex_none()
      .h(34)
      .px(12)
      .gap(10)
      .items_center()
      .bg(t.chrome)
      .border_b_1()
      .border_color(t.border)
      .text_size(12)
      .child(div().flex_1().truncate().text_color(t.muted).child(name))
      .child(
        div()
          .id("md-browser")
          .px(8)
          .py(3)
          .rounded(5)
          .border_1()
          .border_color(t.border)
          .text_color(t.foreground)
          .hover((el) => el.bg(t.hover))
          .on_click(() => this.openInBrowser())
          .child("Open in browser"),
      );
    const body =
      s.kind === "ready"
        ? v_flex()
            .id("md-pages")
            .flex_1()
            .min_h(0)
            .overflow_y_scrollbar()
            .items_start()
            .children(s.pages.map((p, i) => image(`mods/${MOD}/${p}`).w(s.width).h(s.heights[i]).flex_none()))
        : div().flex_1().p(16).text_size(13).text_color(s.kind === "error" ? t.blocked : t.muted).child(s.kind === "error" ? s.message : "Rendering...");
    return v_flex().id("md-root").size_full().bg(t.background).child(bar).child(body);
  }
}
