// The Agents list for the right side panel, drawn as the same card as Herdr's Files panel (rounded 10 card with a 1 px border on the background colour, a 42 px header row "Agents" in semibold foreground colour with a divider under it, a 6 px padded body, the empty text at 12 px in the dim colour with 8 px padding; the margin around the card comes from the layout), in three groups: Needs you (blocked, or done and not yet seen) oldest first by the time each agent entered that state, then Running (working), then Idle, each in the order of agents(). Keeps the look of Herdr's own agents mod (program icon, space and tab name, wait time, status mark); a click focuses the agent. The group an agent is in and since when is kept in localStorage, so the order survives a restart.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, panes, spaces, run, theme, setAgentOrder, checking } from "herdr";

// Drops what an agent puts before its title (a status glyph or spinner), keeping a leading bracket or quote.
const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]️?(?=\s)|(?!(?:\p{Emoji}️|[#*]⃣))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

// The tab's lead pane: the first agent, else the first terminal.
function leadPanes(all) {
  const leads = new Map();
  for (const p of all) {
    if (!p.terminal) continue;
    const current = leads.get(p.tab);
    if (!current || (!current.program?.agent && (p.program?.agent || (!current.focused && p.focused)))) leads.set(p.tab, p);
  }
  return leads;
}

// The tab's name, or the agent's live title when the tab is only named after its program.
function title(tab, l) {
  const prog = l?.program?.name;
  const live = clean(l?.title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((l?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== (l?.terminal ?? l?.address) && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  return (tab.name === prog || !tab.named) && telling ? live : tab.name;
}

const GROUPS = [
  { id: "need", label: "Needs you", status: "blocked" },
  { id: "run", label: "Running", status: "working" },
  { id: "idle", label: "Idle", status: null },
];
const groupOf = (a) => (a.status === "blocked" || a.status === "done" ? "need" : a.status === "working" ? "run" : "idle");

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

export default class AgentsPanel extends View {
  init(_props, cx) {
    this.folded = new Set();
    try { this.since = JSON.parse(localStorage.getItem("since") ?? "{}"); } catch { this.since = {}; }
    if (!this.since || typeof this.since !== "object" || Array.isArray(this.since)) this.since = {};
    if (checking()) return;
    cx.timer.every(30000, (cx) => cx.notify());
  }

  // Stamps an agent when it enters a group. Blocked and done are one group, so a blocked agent that finishes keeps its place in the queue.
  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const g = groupOf(a);
      if (this.since[a.address]?.g === g) continue;
      this.since[a.address] = { g, at: now };
      dirty = true;
    }
    if (!dirty) return;
    const listed = new Set(list.map((a) => a.address));
    for (const [k, c] of Object.entries(this.since)) if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.since[k];
    localStorage.setItem("since", JSON.stringify(this.since));
  }

  status(t, a) {
    if (a.status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).mx(1).flex_none().text_color(t.working).spin(900);
    if (a.status === "blocked") return div().size(14).flex_none().rounded(4).bg(t.blocked + "26").text_size(10.5).font_bold().text_color(t.blocked).flex().items_center().justify_center().child("!");
    if (a.status === "done") return div().size(7).mx(3).flex_none().rounded(4).bg(t.done);
    return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
  }

  render(cx) {
    const t = theme();
    const now = Date.now();
    const list = agents();
    this.track(list, now);
    const at = (a) => this.since[a.address]?.at ?? now;
    const groups = GROUPS.map((g) => {
      const members = list.filter((a) => groupOf(a) === g.id);
      if (g.id === "need") members.sort((x, y) => at(x) - at(y));
      return { ...g, members };
    }).filter((g) => g.members.length);
    setAgentOrder(groups.flatMap((g) => g.members.map((a) => a.address)));

    const leads = leadPanes(panes());
    const tabs = new Map(spaces().flatMap((s) => s.tabs).map((tab) => [tab.id, tab]));
    const detail = (a) => {
      const tab = tabs.get(a.tab);
      const text = tab ? title(tab, leads.get(a.tab)) : a.title || a.program?.name || "";
      return /^\d+$/.test(text) ? null : text;
    };

    const row = (a) => {
      const pic = icon(a.program, 16, t.foreground);
      const more = detail(a);
      const idle = a.status === "idle" && !a.focused;
      const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
      return h_flex().id(`ag-${a.address}`).px(8).h(30).flex_none().rounded(8).items_center().gap(9)
        .when(a.focused, (el) => el.bg(t.selected))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click(() => run("pane.focus", { pane: a.pane }))
        .when(Boolean(pic), (el) => el.child(pic))
        .child(h_flex().flex_1().min_w(0).gap(5).items_center()
          .child(div().min_w(0).max_w(more ? 120 : 200).truncate().text_color(idle ? t.muted : t.foreground).child(a.space_name || more || ""))
          .when(Boolean(more), (el) => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`· ${more}`))))
        .when(Boolean(machine), (el) => el.child(div().text_size(10).text_color(t.dim).child(machine)))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - at(a))))
        .child(this.status(t, a));
    };

    const header = (g) => {
      const open = !this.folded.has(g.id);
      return h_flex().id(g.id).px(8).pt(8).h(30).flex_none().gap(6).items_center().text_size(11).font_medium().cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => { open ? this.folded.add(g.id) : this.folded.delete(g.id); cx.notify(); })
        .child(div().truncate().text_color(t[g.status] ?? t.dim).child(g.label))
        .child(div().text_color(t.dim).child(String(g.members.length)))
        .child(div().flex_1())
        .when(!open, (el) => el.child(svg("mods/workspace-chrome/chevron-right.svg").size(11).flex_none().text_color(t.dim)));
    };

    return v_flex().id("agents").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border).child(div().font_semibold().child("Agents")))
      .child(v_flex().id("ag-list").flex_1().min_h(0).overflow_y_scrollbar().p(6)
        .children(groups.flatMap((g) => [header(g), ...(this.folded.has(g.id) ? [] : g.members.map(row))]))
        .when(list.length === 0, (el) => el.child(div().p(8).text_size(12).text_color(t.dim).child("No agent status yet. Agents show up here when they report their status."))));
  }
}
