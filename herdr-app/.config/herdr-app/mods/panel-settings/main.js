// The footer of the right side panel: one row that opens Herdr's settings, with the dot Herdr's own sidebar footer showed when an app update is ready. The layout puts it under the Files and Agents stack, so both panels share it.
import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, run, updates } from "herdr";

export default class PanelSettings extends View {
  render() {
    const t = theme();
    return h_flex().size_full().bg(t.chrome).border_t(1).border_color(t.border).px(8).items_center().text_size(13)
      .child(h_flex().id("settings").h(28).px(8).gap(9).items_center().rounded(8).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
        .on_click(() => run("app.settings")).child(svg("mods/workspace-chrome/settings.svg").size(14)).child("Settings")
        .when(Boolean(updates().app.ready), el => el.child(div().size(6).rounded_full().bg(t.accent))));
  }
}
