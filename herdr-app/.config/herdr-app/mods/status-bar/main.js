// The left side of the bottom bar, a clone of Herdr's shipped workspace-status mod (that one is read only) with one change: the command palette hint, for example "⌘⇧P  commands", sits directly right of the agent count instead of at the far right. From the left: this computer (or the space's machine), the branch when the space has one, the number of agents with how many need you, then the hint. Clicks, each with a hover background like the other bar items: "This computer" (or the machine name) runs app.settings with section machines, Herdr's Machines list (hosts, their state, update, rename, remove; the Add machine dialog is not opened); "N agents" toggles the right side panel on its Agents list (layout.hide of the node `panel` when it is shown on `agents`, else layout.select of the stack `panel-body` to `agents` and layout.show of `panel`, the same as the Agents button in the top bar); the hint opens the palette (app.palette). The key shown is the one actually bound to app.palette.
import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, agents, theme, run, window, keys, layout } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export default class StatusBar extends View {
  // The palette key as actually bound, not a hardcoded one; without a binding the hint stays useful ("commands") instead of lying.
  hint() {
    const mac = window()?.platform === "macos";
    const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
    const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
    const parts = b && b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b?.keys.split("-");
    const key = parts && parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("");
    return key ? `${key}  commands` : "commands";
  }

  render() {
    const t = theme();
    const space = spaces().find((s) => s.active);
    const list = agents();
    const needs = list.filter((a) => a.status === "blocked").length;
    const item = (id, onClick) => h_flex().id(id).gap(6).items_center().px(6).py(2).rounded(5).cursor_pointer().hover((el) => el.bg(t.hover)).on_click(onClick);
    const label = (icon, text) => h_flex().gap(6).items_center().child(svg(`mods/workspace-chrome/${icon}.svg`).size(13)).child(text);
    const panel = find(layout(), "panel"), body = find(layout(), "panel-body");
    const agentsShown = panel && !panel.hidden && body?.active === "agents";
    const toggleAgents = () => {
      if (agentsShown) run("layout.hide", { id: "panel" });
      else { run("layout.select", { stack: "panel-body", child: "agents" }); run("layout.show", { id: "panel" }); }
    };
    return h_flex().size_full().px(8).gap(10).items_center().bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8).text_color(t.muted)
      .child(item("machines", () => run("app.settings", { section: "machines" })).child(svg(`mods/workspace-chrome/${space?.machine ? "server" : "monitor"}.svg`).size(13)).child(space?.machine ?? "This computer"))
      .when(Boolean(space?.branch), (el) => el.child(label("branch", space.branch)))
      .child(item("agents", toggleAgents).child(div().size(6).rounded(3).bg(t.dim)).child(`${list.length} ${list.length === 1 ? "agent" : "agents"}`)
        .when(needs > 0, (el) => el.child(div().text_color(t.blocked).child(`· ${needs} ${needs === 1 ? "needs" : "need"} you`))))
      .child(item("palette", () => run("app.palette")).text_color(t.dim).child(this.hint()));
  }
}
