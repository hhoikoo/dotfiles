// The settings gear at the far bottom right of the bottom bar: one click opens Herdr's settings (app.settings). A small accent dot sits on the gear while an app update is ready, as Herdr's own sidebar footer showed. The layout places it as the last block of the bottom row, right of the usage meter.
import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, run, updates } from "herdr";

export default class BarSettings extends View {
  render() {
    const t = theme();
    return h_flex().size_full().bg(t.chrome).border_t(1).border_color(t.border).px(4).items_center().justify_center()
      .child(div().id("settings").relative().size(24).rounded(6).flex().items_center().justify_center().text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
        .on_click(() => run("app.settings"))
        .child(svg("mods/workspace-chrome/settings.svg").size(14))
        .when(Boolean(updates().app.ready), (el) => el.child(div().absolute().top(3).right(3).size(6).rounded_full().bg(t.accent))));
  }
}
