// A tmux style prefix. keys.json binds ctrl-a to mod.open:prefix, which opens this small popup as the "armed" marker. The next key runs one action from TABLE, Escape or one second cancels, and ctrl-a again types ctrl-a into the program.
// A key also arrives as the mod command "prefix.key:<key>", so the table can be driven without a keyboard.
import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run, hc, props, closeOverlay, focused, theme, nextCommand, checking, layout } from "herdr";

const TIMEOUT_MS = 1000;
const MODIFIER_KEYS = new Set(["shift", "control", "alt", "platform", "function", "capslock"]);

// True when the shown layout holds the topbar mod: the topbar commands (topbar.close, topbar.closetab) are delivered only to a loaded topbar, so without it the built in pane.close and tab.close run instead. Found by searching the layout tree from layout() for a block whose content mod is "topbar".
const hasTopbar = (n) => n?.content?.mod === "topbar" || (n?.children ?? []).some(hasTopbar);

const TABLE = [
  ["|", "split right", () => run("pane.split", { direction: "right" })],
  ["-", "split down", () => run("pane.split", { direction: "down" })],
  ["h", "focus left", () => run("pane.go", { direction: "left" })],
  ["j", "focus down", () => run("pane.go", { direction: "down" })],
  ["k", "focus up", () => run("pane.go", { direction: "up" })],
  ["l", "focus right", () => run("pane.go", { direction: "right" })],
  ["c", "new tab", () => run("tab.new", {})],
  ["n", "next tab", () => run("tab.next", {})],
  ["p", "previous tab", () => run("tab.prev", {})],
  // x and & go through the topbar, which never closes a put away tab and asks before closing a space that still has some.
  ["x", "close pane", () => (hasTopbar(layout()) ? run("topbar.close") : run("pane.close", {}))],
  ["&", "close tab", () => (hasTopbar(layout()) ? run("topbar.closetab") : run("tab.close", {}))],
  [",", "rename tab", () => run("tab.rename", {})],
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [String(n), `tab ${n}`, () => run(`topbar.select:${n}`)]),
];
const ACTIONS = new Map(TABLE.map(([key, , fn]) => [key, fn]));

// Types ctrl-a into the focused terminal, as if the prefix had not been armed.
function sendCtrlA() {
  const terminal = focused()?.terminal;
  if (terminal) hc(["keys", terminal, "ctrl+a"]);
}

export default class Prefix extends View {
  init(_props, cx) {
    this.done = false;
    this.handle = cx.focus_handle();
    if (checking()) return;
    this.handle.focus();
    cx.timer.after(60, () => this.handle.focus());
    cx.timer.after(TIMEOUT_MS, () => this.finish(null));
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command.startsWith("key:")) this.finish(command.slice(4));
      }
    });
  }

  // key: a character, "ctrl-a" or "escape"; null cancels.
  finish(key) {
    if (this.done) return;
    this.done = true;
    closeOverlay(props().overlay);
    if (key === "ctrl-a") sendCtrlA();
    else ACTIONS.get(key)?.();
  }

  render(_cx) {
    const t = theme();
    return h_flex()
      .id("prefix")
      .track_focus(this.handle)
      .size_full()
      .px(12)
      .gap(8)
      .items_center()
      .justify_center()
      .rounded(8)
      .border_1()
      .border_color(t.accent)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((e, cx) => {
        if (MODIFIER_KEYS.has(e.key)) return;
        cx.stop_propagation();
        if (e.key === "escape") return this.finish(null);
        if (e.modifiers.control && e.key === "a") return this.finish("ctrl-a");
        this.finish(e.key_char ?? e.key);
      })
      .child(div().font_semibold().text_color(t.accent).child("C-a"))
      .child(div().text_color(t.muted).child("prefix"));
  }
}
