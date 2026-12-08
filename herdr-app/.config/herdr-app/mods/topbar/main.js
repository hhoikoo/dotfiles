// The top bar of the Herdr-Plus layout, which has no left sidebar. It replaces Herdr's `tabs` mod (our earlier clone `tabs-plus` is gone). Left to right: room for the macOS window buttons, the space dropdown (a colour dot, the current space's name and a chevron; its popup lists the spaces and New space), the shown space's tabs, then Go to (the picker, the search button the sidebar had) and the panel buttons: Changes (git branch icon), Files (file icon), both icon only with a tooltip, then Agents (icon and text). The new tab + (opens `new-menu-plus`) sits in the strip, directly right of the last tab of the shown space. The bar has no new space button: New space is the last row of the dropdown, and the space.new command is in the command palette.
// Each space has one colour, shown by the dropdown mark and the active tab's border. Colours live in Herdr's shared state `space.colors` (a theme colour name or a hex value), the same map Herdr's own sidebar reads and writes: a space with no entry gets the least used of Herdr's six space colours, written once by a timer. The colour is picked from 18 dots at the top of a tab's right click menu (Herdr's six colours, each with a strong and a deep variant; a hollow dot gives the automatic colour back), or from the same 18 in the space menu (opened from a dropdown row's three dots or a right click: our copy of Herdr's space menu with Rename, the worktree actions, Color and Close). The layout option Space marks (`layoutOptions().space_marks`) shows a coloured square with the space's first letter instead of a dot.
// Cmd+W runs topbar.close and Cmd+Shift+W topbar.closetab (see closeTab): they never close a tab put away, and closing the last shown tab of a space that has tabs put away asks first. Cmd+1..9 and the prefix digits run the topbar.select command (keys.json, the prefix mod), which selects the Nth shown tab if it exists and otherwise does nothing; Herdr's own tab.select:N would show a failure toast for a missing tab. The tab right click menu opens with its left edge on the clicked tab's left edge and just under the bar, and the N away popup, the + menu and the space dropdown the same under their buttons, from the bounds a mouse event reports. A tab can be put away (right click menu, Put away, tab.settle; not offered for the last unsettled tab of its space, which would leave the strip empty): it keeps running and leaves the strip, and after the + a chip `N away` appears while the shown space has settled tabs. The chip opens a popup (props { popup: "away" }) listing them with icon, name and status; a click runs tab.unsettle and tab.select. Herdr brings a settled tab back by itself when an agent in it needs the person. The order reconcile and the drag reorder compare the unsettled tabs only, but tab.move counts positions among all tabs, settled included, so they convert to the full list index. Pinned tabs can be put away too and stay pinned.
// A tab can be pinned (right click menu, or the `topbar.pin` command for the shown tab). Pinned ids are kept in shared state `topbar.pins`. Pinned tabs come first, keep their full width and show no close button; the others shrink to a minimum width, then the strip scrolls sideways. Herdr's own tab order is what Cmd+1..9, the prefix digits, tab.next and tab.prev follow, so the mod keeps that order equal to the order shown (pinned first, each group in tab order): every 300 ms it compares the active space's tab order with the shown one and, on the first difference, moves that one tab into place with tab.move. This covers manual pins, tabs pinned by the work.role=master label, and tabs created later (background worker tabs, the default shell tab of a new space). It makes at most one move per pass, waits for the move to show up before the next, resends a move Herdr did not apply at most 3 times and then stops until the tab list changes, and does nothing while a tab is being dragged (a press with no release seen is forgotten after 3 s, since a release outside the bar is not visible to the mod).
// The space dropdown rows: a named space shows its folder in grey after the name (home as ~, cut from the left, "machine: folder" on another machine; an unnamed space is named by its folder so shows none). Each row ends with a three dot button (and a right click) opening the space menu (props { popup: "space" }). A double click on the space button renames the shown space.
// The same mod is the popups: a copy opened with props { popup: "tab" | "spaces" | "space" | "away" } draws a menu instead of the bar.
import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { spaces, terminals, panes, run, openOverlay, closeOverlay, props, theme, window, shared, setShared, layout, layoutOptions, settings, machines, nextCommand, checking, exec, keys } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Same as the agents mod: drops a status glyph, keeps a leading bracket or quote.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

// A tab Herdr named (unnamed, or after its program) follows its agent's live title, as the agents list does; a name the person gave stays.
function label(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

// Pins the owner set, kept in shared state.
const stored = () => (Array.isArray(shared("topbar.pins")) ? shared("topbar.pins") : []);
// A tab holding an orchestration master (a terminal labelled work.role=master by the work plugin) is always pinned, so the pin follows the label to a successor master.
const masterTabs = () => terminals().filter((t) => t.labels?.["work.role"] === "master" && t.labels?.["herdr.tab"]).map((t) => t.labels["herdr.tab"]);
const pins = () => [...new Set([...stored(), ...masterTabs()])];

// The space colours: Herdr's own six (the theme colours `ansi6`, `ansi3`, `ansi4`, `ansi5`, `ansi2`, `ansi1`, the ones its space menu offers), each with two variants: Herdr's strong shade of it (the one its letter marks use) and a deep shade (the theme colour mixed 45% toward the background). An original is stored in `space.colors` as its theme name, a variant as its hex value, so Herdr's own views show every one. A new space gets the least used one, originals first.
const HUES = [["ansi6", "Cyan"], ["ansi3", "Yellow"], ["ansi4", "Blue"], ["ansi5", "Magenta"], ["ansi2", "Green"], ["ansi1", "Red"]];
const STRONG = { ansi6: "#1b8a7e", ansi3: "#c8653a", ansi4: "#3f74d9", ansi5: "#7461e0", ansi2: "#2f8f55", ansi1: "#c24f84" };
const mix = (a, b, k) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, "0")).join("");
// The swatches as rows of { value (what is stored), color (what is drawn), name }: the originals, then the strong and the deep variants, one column per hue.
const swatchRows = (t) => [
  HUES.map(([k, n]) => ({ value: k, color: t[k], name: n })),
  HUES.map(([k, n]) => ({ value: STRONG[k], color: STRONG[k], name: `${n}, strong` })),
  HUES.map(([k, n]) => ({ value: mix(t[k], t.background, 0.45), color: mix(t[k], t.background, 0.45), name: `${n}, deep` })),
];
const letters = () => layoutOptions().space_marks === "letter";
const spaceColor = (t, s) => {
  const c = (shared("space.colors") ?? {})[s.id] ?? HUES[0][0];
  return /^#[0-9a-f]{6}$/i.test(c) ? c : (letters() && STRONG[c]) || t[c] || t[HUES[0][0]];
};
// The mark of a space: a dot, or with Space marks set to Letter a coloured square with its first letter.
const mark = (t, s, size) => letters()
  ? h_flex().size(size + 7).flex_none().rounded(4).bg(spaceColor(t, s)).items_center().justify_center().text_size(size).font_bold().text_color("#ffffff").child([...(s.name ?? "?")][0]?.toUpperCase() ?? "?")
  : div().size(size).flex_none().rounded(5).bg(spaceColor(t, s));

// Set a space's colour from the tab menu's dots (a hex value in `space.colors`); null removes it, and the timer then gives the least used colour again.
function setSpaceColor(id, hex) {
  const m = { ...(shared("space.colors") ?? {}) };
  if (hex) m[id] = hex; else delete m[id];
  setShared("space.colors", m);
}

// Pin or unpin a tab; the reconcile timer in init() then puts the pinned ones at the front of Herdr's own tab order.
function setPinned(_space, id, on) {
  const rest = stored().filter((p) => p !== id);
  setShared("topbar.pins", on ? [...rest, id] : rest);
}

// Where a popup opens under an element: its left edge at the element's left edge, its top 6 px (logical) below the element's bottom (the bar's lower edge for a tab, the chip, the + and the space dropdown button). `b` is the element's bounds from a mouse event. Mouse bounds and the overlay's `at` are both in window px, which the zoom does not scale (checked: the same `at` lands on the same window position at zoom 1 and 1.2), so they are used as they are and only the gap is scaled. With no bounds (the element is not painted yet) the popup opens at the pointer.
// Height of the space dropdown: padding 10, the list (31 a row, at most 380), the divider 11, the header 28, 31 a row for this computer and each other machine, and 4 spare.
const spacesHeight = () => 10 + Math.min(380, spaces().length * 31) + 11 + 28 + (1 + machines().filter((m) => m.name !== null).length) * 31 + 4;
const under = (b) => (b ? { at: { x: b.x, y: b.y + b.height + 6 * settings().zoom } } : {});

// The label and lead pane of a tab, for the list of tabs put away.
const leadOf = (c) => panes().find((p) => p.tab === c.id && p.program?.agent) ?? panes().find((p) => p.tab === c.id);

// Where a space is now: the live folder of the focused pane in the tab it shows, else of any pane in that tab, else of any pane in the space, else the folder its new terminals start in.
function liveFolder(s) {
  const all = panes().filter((p) => p.cwd), shown = s.tabs.find((c) => c.active)?.id, ids = new Set(s.tabs.map((c) => c.id));
  const here = all.filter((p) => p.tab === shown);
  return (here.find((p) => p.focused) ?? here[0] ?? all.find((p) => ids.has(p.tab)))?.cwd || s.folder;
}

// The folder a named space shows in grey after its name, following its live folder: home as ~, a long path cut from the left, and on another machine prefixed "machine: ". A space nobody named shows none, since its name is its folder.
function folderText(s) {
  const folder = s.named ? liveFolder(s) : "";
  if (!folder) return "";
  let f = folder.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, "~").replace(/^[A-Za-z]:\\Users\\[^\\]+/, "~");
  if (f.length > 40) f = `\u2026${f.slice(-39)}`;
  return s.machine ? `${s.machine}: ${f}` : f;
}

// Close a whole tab. When it is the last tab shown in its space and the space still has tabs put away, closing it would close the space and end those hidden terminals, so the `confirm-plus` dialog (our clone of Herdr's `confirm` with larger text, a list of the put away tabs with what runs in them and their status, and a red Close space button) asks first: Enter closes the space with everything in it, Esc cancels; otherwise Herdr's own tab.close runs (which itself asks before closing a space's very last tab).
function closeTab(spaceId, tabId) {
  const space = spaces().find((s) => s.id === spaceId);
  const away = (space?.tabs ?? []).filter((c) => c.settled), shown = (space?.tabs ?? []).filter((c) => !c.settled);
  if (!space || !away.length || shown.length !== 1 || shown[0].id !== tabId) { run("tab.close", { id: tabId }); return; }
  const n = away.length, one = n === 1;
  const items = away.map((c) => {
    const lead = leadOf(c), what = lead?.program?.name ?? "terminal", status = c.status ?? "idle";
    return { name: label(c, lead), what, status, hot: status === "working" };
  });
  const tab = space.tabs.find((c) => c.id === tabId);
  openOverlay({ mod: "confirm-plus", kind: "dialog", width: 500, height: 225 + 26 * Math.min(n, 8), props: { title: `${n} put away tab${one ? "" : "s"} will close`, detail: `Closing ${tab ? label(tab, leadOf(tab)) : "this tab"} closes the space ${space.name}. ${one ? "This put away tab will close and the program in it will stop:" : "These put away tabs will close and the programs in them will stop:"}`, items, action: "Close space", danger: true, command: { name: "space.close", args: { id: space.id, confirmed: true } } } });
}

// The tabs in the order the bar shows them: pinned first, each group in tab order.
const shownOrder = (tabs, pinned) => [...tabs.filter((c) => pinned.includes(c.id)), ...tabs.filter((c) => !pinned.includes(c.id))];

export default class TopBar extends View {
  init(_props, cx) {
    this.popup = props()?.popup ?? null;
    // A space menu reopened by Color gets the git state from the copy before it, so it draws whole at once.
    if (this.popup === "space") this.git = props().git ?? null;
    if (this.popup === "space" && props().git === undefined && !checking()) {
      // As Herdr's space menu: the worktree actions show only in a git checkout, Remove worktree only in a linked one.
      const space = spaces().find((x) => x.id === props().id);
      const tabs = new Set((space?.tabs ?? []).map((c) => c.id));
      const cwd = panes().find((x) => tabs.has(x.tab) && x.cwd)?.cwd || space?.folder;
      if (cwd) cx.spawn(async (cx) => {
        try {
          const git = (arg) => exec("git", ["rev-parse", "--path-format=absolute", arg], { cwd, on: space.machine });
          const [top, common] = await Promise.all([git("--show-toplevel"), git("--git-common-dir")]);
          if (top.code === 0 && common.code === 0) { this.git = common.stdout.trim() === `${top.stdout.trim()}/.git` ? "main" : "linked"; cx.notify(); }
        } catch {}
      });
    }
    if (this.popup) return;
    this.pressed = null;
    this.scroll = ScrollHandle.new();
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    if (!this.panels || typeof this.panels !== "object" || Array.isArray(this.panels)) this.panels = {};
    if (checking()) return;
    // topbar.pin from keys.json and the palette.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        // topbar.select:N from keys.json and the prefix mod: the Nth tab the bar shows (unsettled, pinned first); with no such tab nothing happens, so Cmd+N past the last tab raises no error.
        if (typeof c === "string" && c.startsWith("select:")) {
          const tab = shownOrder((spaces().find((p) => p.active)?.tabs ?? []).filter((x) => !x.settled), pins())[Number(c.slice(7)) - 1];
          if (tab) run("tab.select", { id: tab.id });
        }
        // topbar.close (cmd-w) and topbar.closetab (cmd-shift-w) act only on the shown, unsettled active tab; a settled one (selection fell onto it) is never closed, silently. cmd-w closes just the focused pane of a split tab, else the tab; the last shown tab goes through closeTab.
        // `close:<pane id>` and `closetab:<tab id>` (from the terminal right click menu) name the target; without an id they act on the shown tab.
        const closing = typeof c === "string" ? /^(close|closetab)(?::(.+))?$/.exec(c) : null;
        if (closing) {
          const [, kind, arg] = closing;
          const tabId = arg && kind === "close" ? panes().find((p) => p.pane === arg)?.tab : arg;
          const space = arg ? spaces().find((s) => s.tabs.some((x) => x.id === tabId)) : spaces().find((p) => p.active);
          const tab = space?.tabs.find((x) => (arg ? x.id === tabId : x.active));
          const pane = kind === "close" && arg ? { pane: arg } : {};
          if (tab && !tab.settled) {
            if (kind === "close" && tab.panes > 1) run("pane.close", pane);
            else if (space.tabs.some((x) => x.settled)) closeTab(space.id, tab.id);
            else run(kind === "close" ? "pane.close" : "tab.close", kind === "close" ? pane : { id: tab.id });
          }
        }
        if (c === "pin") {
          const space = spaces().find((p) => p.active), tab = space?.tabs.find((x) => x.active);
          if (tab) setPinned(space, tab.id, !pins().includes(tab.id));
        }
        cx.notify();
      }
    });
    // Keep Herdr's tab order equal to the shown order. One tab.move per pass, and no new move until the last one has shown up in the tab list (or 2 s have passed), so a slow update is never answered with a second move.
    cx.timer.every(300, () => {
      // A release outside the bar never reaches the mod, so a press older than 3 s is dropped.
      if (this.pressed !== null && Date.now() - (this.pressedAt ?? 0) > 3000) this.pressed = null;
      if (this.pressed !== null) return;
      // The order is kept among the unsettled tabs only (settled ones stay where they are), but tab.move counts positions among all tabs, settled included (checked live), so the index of a move is the position of the tab it takes the place of in the full list.
      const all = spaces().find((p) => p.active)?.tabs ?? [];
      const tabs = all.filter((c) => !c.settled);
      const want = shownOrder(tabs, pins());
      const at = want.findIndex((c, i) => c.id !== tabs[i].id);
      if (at < 0) { this.moved = null; return; }
      const sig = all.map((c) => c.id).join(",");
      const index = all.findIndex((c) => c.id === tabs[at].id) + 1;
      const same = this.moved && this.moved.id === want[at].id && this.moved.index === index && this.moved.sig === sig;
      // The same move on an unchanged tab list: wait 2 s between tries and give up after 3, until the list changes.
      if (same && (this.moved.tries >= 3 || Date.now() - this.moved.at < 2000)) return;
      this.moved = { id: want[at].id, index, at: Date.now(), sig, tries: same ? this.moved.tries + 1 : 1 };
      run("tab.move", { id: want[at].id, index });
    });
    // Give each new space the least used palette colour, once.
    cx.timer.every(1000, () => {
      const colors = { ...(shared("space.colors") ?? {}) };
      const fresh = spaces().filter((x) => !colors[x.id]);
      if (!fresh.length) return;
      const all = swatchRows(theme()).flat().map((w) => w.value);
      const used = new Map(all.map((c) => [c, 0]));
      for (const c of Object.values(colors)) if (used.has(c)) used.set(c, used.get(c) + 1);
      for (const x of fresh) {
        const pick = all.reduce((best, c) => (used.get(c) < used.get(best) ? c : best), all[0]);
        colors[x.id] = pick; used.set(pick, used.get(pick) + 1);
      }
      setShared("space.colors", colors);
    });
    // Forget pins of tabs that are gone, but not while a machine's tabs may still be loading.
    cx.timer.every(10000, () => {
      const all = new Set(spaces().flatMap((s) => s.tabs.map((c) => c.id)));
      if (all.size && machines().every((m) => m.layout === "ready") && stored().some((id) => !all.has(id))) setShared("topbar.pins", stored().filter((id) => all.has(id)));
      // Same rule for the space colours, against the open spaces.
      const open = new Set(spaces().map((x) => x.id)), colors = shared("space.colors") ?? {};
      if (open.size && machines().every((m) => m.layout === "ready") && Object.keys(colors).some((id) => !open.has(id))) setShared("space.colors", Object.fromEntries(Object.entries(colors).filter(([id]) => open.has(id))));
    });
  }

  // The side panel is remembered per space: switching shows that space's choice (closed if it never had one), and opening or closing it records it.
  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  // The colour picker, drawn like the swatches of Herdr's space menu (a 16 px rounded square in a 28 px target, a check on the stored colour): three rows of six, one column per hue (originals, strong, deep), and after the first row a hollow square that gives the automatic colour back. A swatch's tooltip is its colour name. `pick(value | null)` runs on a click.
  swatches(t, current, pick) {
    const swatch = (w, id) => h_flex().id(id).size(28).flex_none().items_center().justify_center().rounded(5).cursor_pointer().hover((s) => s.bg(t.hover))
      .tooltip(w ? w.name : "Automatic colour")
      .on_click((_e, cx) => { cx.stop_propagation(); pick(w ? w.value : null); })
      .child(w
        ? h_flex().size(16).items_center().justify_center().rounded(4).bg(w.color).when(w.value === current, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(11).text_color(t.chrome)))
        : h_flex().size(16).items_center().justify_center().rounded(4).border(1).border_color(t.dim).child(svg("mods/pane/close.svg").size(8).text_color(t.dim)));
    const rows = swatchRows(t).map((row, r) => h_flex().gap(3).children(row.map((w, k) => swatch(w, `swatch-${r}-${k}`))).when(r === 0, (el) => el.child(swatch(null, "swatch-auto"))));
    return v_flex().px(1).children(rows);
  }

  // A row of a popup menu.
  row(id, icon, text, action, extra) {
    const t = theme();
    return h_flex().id(id).h(31).flex_none().px(8).gap(9).rounded(7).items_center().text_color(t.foreground).hover((s) => s.bg(t.hover))
      .on_click(() => { closeOverlay(props().overlay); action(); })
      .child(icon).child(div().flex_1().min_w(0).truncate().child(text)).when(Boolean(extra), (el) => el.child(extra));
  }

  tabMenu() {
    const t = theme();
    const p = props();
    const space = spaces().find((s) => s.id === p.space);
    const pinned = pins().includes(p.id);
    const icon = (name) => svg(`mods/workspace-chrome/${name}.svg`).size(14).flex_none().text_color(t.muted);
    // Put away is not offered for the last tab left in the strip, which would leave it empty.
    const pick = (hex) => { closeOverlay(p.overlay); if (space) setSpaceColor(space.id, hex); };
    const canAway = (space?.tabs ?? []).filter((c) => !c.settled).length > 1;
    return v_flex().w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      
      .child(div().pt(2).child(this.swatches(t, space ? (shared("space.colors") ?? {})[space.id] ?? null : null, pick)))
      .child(div().mx(7).my(4).h(1).bg(t.border))
      .child(this.row("pin", icon(pinned ? "pin-off" : "pin"), pinned ? "Unpin tab" : "Pin tab", () => space && setPinned(space, p.id, !pinned)))
      .when(canAway, (el) => el.child(this.row("away", icon("archive"), "Put away", () => run("tab.settle", { id: p.id }))))
      .child(this.row("rename", icon("square-pen"), "Rename", () => run("tab.rename", { id: p.id })))
      .child(this.row("new", icon("plus"), "New tab", () => run("tab.new", { space: p.space })))
      .child(div().mx(7).my(4).h(1).bg(t.border))
      .child(this.row("close", icon("x"), "Close", () => closeTab(p.space, p.id)));
  }

  // The tabs put away in a space: a click brings one back (tab.unsettle) and shows it.
  awayMenu() {
    const t = theme();
    const space = spaces().find((s) => s.id === props().space);
    const rows = (space?.tabs ?? []).filter((c) => c.settled).map((c) => {
      const lead = leadOf(c), program = lead?.program;
      return this.row(`away-${c.id}`, program?.icon ? (program.tint ? svg(program.icon).size(14).flex_none().text_color(t.muted) : image(program.icon).size(14).flex_none()) : div().size(14).flex_none(),
        label(c, lead), () => { run("tab.unsettle", { id: c.id }); run("tab.select", { id: c.id }); },
        h_flex().gap(6).flex_none().items_center().text_size(11).text_color(t.dim)
          .when(c.status === "working", (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.working).spin(900)))
          .when(c.status === "blocked" || c.status === "done", (el) => el.child(div().size(6).rounded(3).bg(t[c.status])))
          .child(c.status ?? "idle"));
    });
    return v_flex().w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .child(div().px(8).pt(4).pb(3).text_size(11).text_color(t.dim).child("Put away"))
      .child(v_flex().id("away-list").max_h(380).overflow_y_scrollbar().children(rows));
  }

  // The menu of one space row, laid out like Herdr's own space menu (Rename with its key, the worktree actions in a git checkout, Color, Close) but with the 18 colours of the tab menu, folded under Color until it is clicked.
  spaceMenu() {
    const t = theme();
    const id = props().id;
    const icon = (name) => svg(`mods/workspace-chrome/${name}.svg`).size(14).flex_none().text_color(t.muted);
    const bound = keys().find((b) => b.section === "global" && (b.action === "space.rename" || b.action === `space.rename:${id}`))?.keys ?? "";
    const hint = bound.replace(/cmd-/g, "\u2318").replace(/ctrl-/g, "\u2303").replace(/alt-/g, "\u2325").replace(/shift-/g, "\u21e7").toUpperCase();
    const worktree = (label, action) => this.row(`wt-${action}`, icon("git-branch"), label, () => openOverlay({ mod: "worktree", kind: "dialog", ...(action === "open" ? { width: 560, height: 480 } : { width: 440, height: 260 }), props: { space: id, action } }));
    const pick = (value) => { closeOverlay(props().overlay); setSpaceColor(id, value); };
    const open = Boolean(props().colors);
    return v_flex().w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .child(this.row("rename", icon("square-pen"), "Rename", () => run("space.rename", { id }), hint ? div().flex_none().text_size(11).text_color(t.dim).child(hint) : null))
      .when(Boolean(this.git), (el) => el.child(worktree("New worktree", "new")).child(worktree("Open worktree", "open")))
      .when(this.git === "linked", (el) => el.child(worktree("Remove worktree", "remove")))
      // Color folds the swatches open or shut, as in Herdr's menu. A popup keeps the size it opened with, so the menu reopens in the same place at the other height.
      .child(this.row("color", icon("circle-check"), "Color", () => openOverlay({ mod: "topbar", kind: "popup", width: 240, height: open ? 260 : 344, at: props().at, props: { popup: "space", id, at: props().at, colors: !open, git: this.git ?? null } }),
        svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none().text_color(t.dim)))
      .when(open, (el) => el.child(div().px(2).child(this.swatches(t, (shared("space.colors") ?? {})[id] ?? null, pick))))
      .child(div().mx(7).my(4).h(1).bg(t.border))
      .child(this.row("close", icon("x"), "Close", () => run("space.close", { id })));
  }

  spacesMenu() {
    const t = theme();
    const all = spaces();
    // The space menu opens over the dropdown, which stays open behind it so the menu reads as part of it.
    const menuAt = (e, id) => { const at = { x: e.bounds.x + e.bounds.width - 240 * settings().zoom, y: e.bounds.y + e.bounds.height + 4 * settings().zoom }; openOverlay({ mod: "topbar", kind: "popup", width: 240, height: 260, at, props: { popup: "space", id, at } }); };
    // Drag to reorder: the grip's hit area is 22 px wide and the full row tall, pulled into the row's padding by negative margins so the dots stay where they were. A press on a row's grip starts a drag, moving over a row of the same machine sets the slot (before or after that row, by which half the pointer is in) and draws a line there, and the release anywhere runs space.move. space.move counts from 1 over all spaces and keeps each machine's block, so only rows of the dragged space's machine take the slot.
    const drag = this.drag ?? null;
    const grip = (s) => v_flex().id(`grip-${s.id}`).w(22).h(31).ml(-6).mr(-4).flex_none().gap(1.6).items_center().justify_center().cursor_grab()
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.drag = { id: s.id, machine: s.machine, to: null }; cx.notify(); })
      .on_click((_e, cx) => cx.stop_propagation())
      .children([0, 1, 2].map(() => h_flex().gap(2).flex_none().children([0, 1].map(() => div().size(2.4).flex_none().rounded(2).bg(drag?.id === s.id ? t.foreground : t.dim)))));
    const list = all.map((s, i) => {
      const folder = folderText(s);
      const dots = h_flex().id(`dots-${s.id}`).w(22).h(22).flex_none().gap(2).items_center().justify_center().rounded(5).hover((x) => x.bg(t.raised))
        .on_hover((on, cx) => { this.dotsOn = on ? s.id : (this.dotsOn === s.id ? null : this.dotsOn); cx.notify(); })
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.dotsBounds = e.bounds; })
        .on_click((_e, cx) => { cx.stop_propagation(); menuAt({ bounds: this.dotsBounds }, s.id); })
        .children([0, 1, 2].map(() => div().size(3).flex_none().rounded(2).bg(this.dotsOn === s.id ? t.foreground : t.muted)));
      const name = h_flex().w_full().gap(7).items_center().min_w(0)
        .child(div().min_w(0).flex_shrink_1().truncate().child(s.name))
        .when(Boolean(folder), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(folder)));
      const line = (top) => div().absolute().left(6).right(6).h(2).rounded(1).bg(t.accent ?? t.foreground).when(top, (el) => el.top(-1)).when(!top, (el) => el.top(30));
      return this.row(`space-${s.id}`, h_flex().gap(6).flex_none().items_center().child(grip(s)).child(mark(t, s, 9)), name, () => run("space.select", { id: s.id }),
        h_flex().gap(4).flex_none().items_center()
          .when(s.status === "blocked" || s.status === "done", (el) => el.child(div().size(6).rounded(3).bg(t[s.status])))
          .child(dots))
        .on_mouse_down("right", (e, cx) => { cx.stop_propagation(); menuAt(e, s.id); })
        .on_mouse_move((e, cx) => {
          if (!this.drag || s.machine !== this.drag.machine) return;
          const to = i + (e.local_position.y > e.bounds.height / 2 ? 1 : 0);
          if (to !== this.drag.to) { this.drag.to = to; cx.notify(); }
        })
        .relative()
        .when(s.active, (el) => el.bg(t.selected))
        .when(drag?.id === s.id, (el) => el.opacity(0.5))
        .when(drag !== null && drag.to === i, (el) => el.child(line(true)))
        .when(drag !== null && drag.to === i + 1 && i === all.length - 1, (el) => el.child(line(false)));
    });
    const drop = (cx) => {
      const d = this.drag; this.drag = null; cx.notify();
      const from = all.findIndex((x) => x.id === d?.id);
      if (from < 0 || d.to === null || d.to === from || d.to === from + 1) return;
      run("space.move", { id: d.id, index: (d.to > from ? d.to - 1 : d.to) + 1 });
    };
    return v_flex().w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .when(drag !== null, (el) => el.cursor_grabbing())
      .on_window_mouse_up("left", (_e, cx) => { if (this.drag) drop(cx); })
      // A release outside the window sends no event, so the next move with no button held ends the drag without moving.
      .on_window_mouse_move((e, cx) => { if (this.drag && e.pressed_button !== "left") { this.drag = null; cx.notify(); } })
      .child(v_flex().id("space-list").flex_none().h(Math.min(380, list.length * 31)).overflow_y_scrollbar().children(list))
      .child(div().flex_none().mx(4).my(5).h(1).bg(t.border))
      .children(this.newSpaceRows(t));
  }

  // The New space section: a header, then one row per place a space can start: this computer (machine ""), then each other machine by name from machines(). A machine whose layout is not ready is greyed out and inert with a short tag.
  newSpaceRows(t) {
    const plus = () => svg("mods/workspace-chrome/plus.svg").size(14).flex_none().text_color(t.muted);
    const rows = [div().flex_none().px(8).pt(8).pb(4).text_size(11).text_color(t.dim).child("New space"), this.row("space-new", plus(), "This computer", () => run("space.new", { machine: "" }))];
    for (const m of machines().filter((m) => m.name !== null)) {
      if (m.layout === "ready") rows.push(this.row(`space-new-${m.name}`, plus(), m.name, () => run("space.new", { machine: m.name })));
      else rows.push(h_flex().id(`space-new-${m.name}`).h(31).flex_none().px(8).gap(9).items_center().text_color(t.dim).child(plus()).child(div().flex_1().min_w(0).truncate().child(m.name)).child(div().flex_none().text_size(11).child(m.layout === "loading" ? "connecting" : "not connected")));
    }
    return rows;
  }

  render() {
    if (this.popup === "tab") return this.tabMenu();
    if (this.popup === "spaces") return this.spacesMenu();
    if (this.popup === "away") return this.awayMenu();
    if (this.popup === "space") return this.spaceMenu();
    const t = theme();
    const space = spaces().find((p) => p.active);
    const pinned = pins();
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, label, action, down) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", down ?? stop).on_click(action).child(label);

    // The active space's tabs, pinned first (each group in the tab order).
    // Tabs put away leave the strip; the chip after the + lists them.
    const away = (space?.tabs ?? []).filter((c) => c.settled);
    const tabs = (space?.tabs ?? []).filter((c) => !c.settled);
    const shown = shownOrder(tabs, pinned);
    const color = space ? spaceColor(t, space) : t.border;
    const item = (c) => {
      const lead = leadOf(c);
      const program = lead?.program;
      const name = label(c, lead);
      const pin = pinned.includes(c.id);
      return h_flex().id(`tab-${c.id}`).h(29).px(10).gap(7).rounded(7).items_center().text_size(12.8)
        // A pinned tab keeps its full width; the others start at 170 and shrink to 96 before the strip scrolls.
        .when(pin, (el) => el.flex_none())
        .when(!pin, (el) => el.w(170).min_w(96).flex_shrink_1())
        .border(1).border_color(c.active ? color : t.chrome).bg(c.active ? t.raised : t.chrome).text_color(c.active ? t.foreground : t.muted)
        .hover((s) => s.bg(t.hover))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = c.id; this.pressedAt = Date.now(); if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          // Dragging reorders within the pinned tabs or within the others, never across.
          if (from !== null && from !== c.id) {
            if (pinned.includes(from) === pin) run("tab.move", { id: from, index: (space?.tabs ?? []).findIndex((x) => x.id === c.id) + 1 });
          } else run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (e, cx) => { cx.stop_propagation(); openOverlay({ mod: "topbar", kind: "popup", width: 240, ...under(e.bounds), props: { popup: "tab", id: c.id, space: space.id } }); })
        .when(pin, (el) => el.child(svg("mods/workspace-chrome/pin.svg").size(11).flex_none().text_color(t.dim)))
        .when(Boolean(program?.icon), (el) => el.child(program.tint ? svg(program.icon).size(14).flex_none().text_color(t.muted) : image(program.icon).size(14).flex_none()))
        .child(div().flex_1().min_w(0).when(pin, (el) => el.flex_none().max_w(170)).truncate().child(c.zoomed ? `${name} Z` : name))
        .when(c.status === "working", (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(c.status === "blocked" || c.status === "done", (el) => el.child(div().size(6).flex_none().rounded(3).bg(t[c.status])))
        .when(c.active && !pin, (el) => el.child(div().id(`close-${c.id}`).flex_none().text_color(t.dim).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); closeTab(space.id, c.id); }).child(svg("mods/pane/close.svg").size(12))));
    };

    // The strip's children, and where the active tab is among them (scroll_to_item counts children).
    const kids = [];
    let activeKid = -1;
    const lastPinned = shown.filter((c) => pinned.includes(c.id)).length;
    shown.forEach((c, i) => {
      if (c.active) activeKid = kids.length;
      kids.push(item(c));
      if (lastPinned && i === lastPinned - 1 && i < shown.length - 1) kids.push(div().id("pin-divider").w(1).h(16).flex_none().mx(2).bg(t.border));
    });
    kids.push(button("tab-new", "+", () => openOverlay({ mod: "new-menu-plus", kind: "popup", width: 250, height: 512, ...under(this.plusBounds) }), (e, cx) => { cx.stop_propagation(); this.plusBounds = e.bounds; }).tooltip("New tab"));
    if (away.length) kids.push(h_flex().id("away-chip").h(22).px(8).flex_none().items_center().rounded(11).text_size(11.5).bg(t.raised).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.chipBounds = e.bounds; })
      .on_click(() => openOverlay({ mod: "topbar", kind: "popup", width: 260, ...under(this.chipBounds), props: { popup: "away", space: space.id } }))
      .tooltip("Tabs put away").child(`${away.length} away`));

    const key = `${activeKid}:${shown.find((c) => c.active)?.id}:${space?.id}`;
    if (key !== this.selected) { this.selected = key; if (activeKid >= 0) this.scroll.scroll_to_item(activeKid); }

    const root = layout(), w = window();
    // Room for the macOS window buttons at the left, now that no sidebar sits beside the bar.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom)
      : 10;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    const enabled = ["files", "changes", "agents"];
    this.syncPanel(space, panel, body, enabled);
    const panelButton = (id, text, icon, tip) => {
      const on = panel && !panel.hidden && body?.active === id;
      return h_flex().id(`panel-${id}`).h(26).px(8).gap(5).flex_none().items_center().rounded(6)
        .text_size(12).bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover((s) => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click(() => {
          if (on) run("layout.hide", { id: "panel" });
          else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
        }).child(svg(icon).size(14)).when(Boolean(text), (el) => el.child(text)).when(Boolean(tip), (el) => el.tooltip(tip));
    };
    const switcher = h_flex().id("space-switcher").h(26).px(8).gap(7).flex_none().items_center().rounded(6).text_size(12.8).bg(t.raised).text_color(t.foreground)
      .hover((s) => s.bg(t.hover)).on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.switcherBounds = e.bounds; this.renaming = e.click_count === 2; if (this.renaming && space) run("space.rename", { id: space.id }); })
      .on_click(() => !this.renaming && openOverlay({ mod: "topbar", kind: "popup", width: 400, height: spacesHeight(), ...under(this.switcherBounds), props: { popup: "spaces" } }))
      .when(Boolean(space), (el) => el.child(mark(t, space, 9)))
      .child(div().max_w(180).truncate().child(space?.name ?? "No space"))
      .child(svg("mods/workspace-chrome/chevron-down.svg").size(12).flex_none().text_color(t.dim));

    return h_flex().size_full().min_w(0).px(10).pl(lightsPadding).gap(6).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .on_mouse_up("left", () => { this.pressed = null; })
      .child(switcher)
      .child(h_flex().id("tab-scroll").flex_1().min_w(120).h_full().items_center().gap(3).overflow_x_scrollbar().track_scroll(this.scroll)
        .on_size_change((_size, cx) => { if (activeKid >= 0) { this.scroll.scroll_to_item(activeKid); cx.notify(); } })
        .children(kids))
      // Go to is drawn like the panel buttons: same height, padding, muted colour, 14 px icon and hover background.
      .child(h_flex().id("goto").h(26).px(8).flex_none().items_center().rounded(6).bg(t.chrome).text_color(t.muted).hover((s) => s.bg(t.hover))
        .on_mouse_down("left", stop).on_click(() => run("mod.open", { name: "picker" })).tooltip("Go to").child(svg("mods/workspace-chrome/search.svg").size(14)))
      .when(enabled.includes("changes"), (el) => el.child(panelButton("changes", "", "mods/workspace-chrome/git-branch.svg", "Changes")))
      .when(enabled.includes("files"), (el) => el.child(panelButton("files", "", "mods/files/file.svg", "Files")))
      .when(enabled.includes("agents"), (el) => el.child(panelButton("agents", "Agents", "icons/agent.svg")))
      .when(w?.buttons, (el) => el.child(button("minimize", w.platform === "windows" ? svg("mods/tabs/win-min.svg").size(16) : "−", () => run("window.minimize")))
        .child(button("maximize", w.platform === "windows" ? svg(`mods/tabs/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
        .child(button("close-window", w.platform === "windows" ? svg("mods/tabs/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close"))));
  }
}
