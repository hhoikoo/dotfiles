// A clone of the shipped `confirm` mod with larger text, a list and a named button, used by the topbar before it closes a space that has tabs put away. Opened as a dialog with props { title, detail, items?: [{ name, what, status, hot }], action?, danger?, command: { name, args } }. Enter runs the command, Esc cancels, as in the shipped mod. `items` is a list under the detail text, one line each (name, what runs in it, status; a `hot` item's status is drawn in the working colour); `action` is the confirm button's label (default Confirm) and `danger` draws it in red.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props, closeOverlay, theme } from "herdr";

export default class ConfirmPlus extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  yes() {
    const p = props();
    closeOverlay(p.overlay);
    run(p.command.name, p.command.args ?? {});
  }

  render(cx) {
    const t = theme();
    const p = props() ?? {};
    const button = (id, label, bg, fg, border, onClick) =>
      h_flex().id(id).h(34).px(16).items_center().rounded(8).border_1().border_color(border).bg(bg).text_color(fg).text_size(13.5).cursor_pointer().hover((s) => s.opacity(0.88)).on_click(onClick).child(label);
    const items = (p.items ?? []).map((it, i) => h_flex().id(`item-${i}`).h(26).gap(10).items_center().text_size(13.5)
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).font_semibold().child(it.name))
      .child(div().flex_none().text_color(t.muted).child(it.what))
      .child(div().w(64).flex_none().text_color(it.hot ? t.working : t.dim).when(it.hot, (el) => el.font_semibold()).child(it.status)));
    return v_flex()
      .id("confirm")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "enter") this.yes();
        else if (e.key === "escape") closeOverlay(props().overlay);
        else return;
        cx.stop_propagation();
      })
      .size_full()
      .min_h(0)
      .p(20)
      .gap(14)
      .rounded(8)
      .bg(t.popover)
      .text_size(13.5)
      .child(h_flex().items_center().child(div().flex_1().text_size(18).font_semibold().text_color(t.foreground).child(p.title ?? "Are you sure?")).child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().text_color(t.muted).child(p.detail ?? ""))
      .when(items.length > 0, (el) => el.child(v_flex().id("items").min_h(0).max_h(220).overflow_y_scrollbar().px(10).py(6).rounded(6).bg(t.raised).children(items)))
      .child(div().flex_1())
      .child(
        h_flex()
          .justify_end()
          .gap(8)
          .child(button("no", "Cancel", t.raised, t.foreground, t.input, () => closeOverlay(props().overlay)))
          .child(button("yes", p.action ?? "Confirm", p.danger ? t.ansi1 : t.solid, p.danger ? "#ffffff" : t.solid_foreground, p.danger ? t.ansi1 : t.solid, () => this.yes())),
      );
  }
}
