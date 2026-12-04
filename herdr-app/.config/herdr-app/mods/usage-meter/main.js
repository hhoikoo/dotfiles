// Plan usage of Claude Code, Codex and Antigravity (agy), as one bottom bar item and one popup. The bar shows Claude in full: its logo, a bar and the session and weekly percentages with the time to each reset, for example `42% 2h 48m · 59% 4d 6h` (the compact form, logo, bar and the tightest percentage, replaces it when the block is narrow). Codex and Antigravity show their logo, a bar and one percentage, the higher of their session and weekly values, with no reset times. A percentage turns to the warning colour from 80 percent. The items sit at the right end of the block, next to the settings gear. A click anywhere on the item opens the one popup (a second click closes it) for all three agents, as columns side by side: logo and plan, a card with a bar per window and its reset countdown, and an error row such as "Antigravity signed out". Each column's title row ends with "Updated N min ago" (from that agent's own last poll) and a refresh icon at the right edge that polls only that agent and shows "Refreshing..." and an accent icon while it runs.
// One poll serves both. The copy of this mod in the layout (the bar) asks each installed agent in turn through usage.sh (15 s limit each, no prompt to any model, no credential file read) and keeps the result in Herdr's shared state under "usage-meter"; the popup is another copy of the mod that only reads that state. When a poll fails the last good value stays, dimmed, and the popup says why. An agent whose binary is missing is left out. The reply parsers below turn each CLI reply into the one shape both views draw.
// The popup opens at a fixed place: right edge on the right edge of the usage item (next to the gear), bottom just above the bar, computed from the window size and the layout's block sizes, never from the click.
// Auto refresh: the period is 5 minutes. A poll is skipped while the window is not visible (minimised, hidden, covered or on another Space), and the first moment the window is visible again with the last poll older than 5 minutes the bar polls at once (a check on every render and every 30 seconds), so the value is never stale for more than the time to render after the window returns. The poll time is kept in shared state, so a restart within 5 minutes does not poll again.
// Antigravity's sign in check (`agy models`, about 2 s of the 5 s poll) runs only on the first poll and after a failure: while that agent's last record is a success the bar passes `--fast` to usage.sh, which skips it (and falls back to the full check by itself when `/usage` shows a sign in problem). A manual refresh of the Antigravity column follows the same rule.
// Mod commands: usage-meter.refresh polls all agents now, usage-meter.refresh-claude, refresh-codex and refresh-agy poll one agent, usage-meter.open opens the popup (usage-meter.open-claude, open-codex and open-agy are kept as aliases of it).
import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { exec, appHome, shared, setShared, openOverlay, props, theme, window as appWindow, nextCommand, checking, run, closeOverlay, layoutOptions } from "herdr";

// ---- reply parsing: start ----
// Turns the reply of each agent CLI (see usage.sh) into one shape, { plan, windows }, where a window is { key, label, kind, used, resetsAt }: `kind` is "session" (the 5 hour window), "weekly" or "other", `used` is a percentage from 0 to 100 and `resetsAt` is milliseconds since the epoch, or null when the CLI gives none. A parser throws an Error with a message fit to show in the popup when the reply holds no limits. This part holds pure functions with no Herdr calls, between the two marker lines, so a test can run it under plain node.
const capitalise = (word) => (word ? word[0].toUpperCase() + word.slice(1) : null);
const clamp = (n) => Math.max(0, Math.min(100, Number(n)));
// Session first, then weekly, then the rest, so the popup and the bar always list them in that order.
const KIND_ORDER = { session: 0, weekly: 1, other: 2 };
const result = (plan, windows) => ({ plan, windows: windows.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]) });
const toMs = (iso) => {
  const ms = Date.parse(iso);
  // agy reports an unknown reset as the epoch itself.
  return Number.isFinite(ms) && ms > 86400000 ? ms : null;
};

// Claude Code: a control response whose rate_limits hold five_hour and seven_day (each null when the plan has no such window), plus model_scoped weekly rows.
function parseClaude(text) {
  const reply = JSON.parse(text)?.response;
  if (reply?.subtype === "error") throw new Error(String(reply.error ?? "Claude Code returned an error"));
  const body = reply?.response;
  if (!body?.rate_limits) throw new Error(body?.rate_limits_available === false ? "Claude Code reports no plan limits (signed out?)" : "No limits in the reply");
  const windows = [];
  const add = (key, label, kind, row) => {
    if (row && Number.isFinite(row.utilization_precise ?? row.utilization)) windows.push({ key, label, kind, used: clamp(row.utilization_precise ?? row.utilization), resetsAt: toMs(row.resets_at) });
  };
  add("five_hour", "Session", "session", body.rate_limits.five_hour);
  add("seven_day", "Weekly", "weekly", body.rate_limits.seven_day);
  for (const row of body.rate_limits.model_scoped ?? []) add(`scoped:${row.display_name}`, `${row.display_name} weekly`, "other", row);
  return result(capitalise(body.subscription_type), windows);
}

// Codex: the account/rateLimits/read answer, with a primary and a secondary window of windowDurationMins minutes each.
function parseCodex(text) {
  const reply = JSON.parse(text);
  if (reply.error) throw new Error(String(reply.error.message ?? "Codex returned an error"));
  const limits = reply.result?.rateLimits;
  if (!limits) throw new Error("No limits in the reply");
  const windows = [];
  for (const row of [limits.primary, limits.secondary]) {
    if (!row || !Number.isFinite(row.usedPercent)) continue;
    const weekly = row.windowDurationMins >= 7 * 24 * 60;
    windows.push({ key: weekly ? "weekly" : "session", label: weekly ? "Weekly" : "Session", kind: weekly ? "weekly" : "session", used: clamp(row.usedPercent), resetsAt: row.resetsAt ? row.resetsAt * 1000 : null });
  }
  return result(capitalise(limits.planType), windows);
}

// agy: `/usage` answers with groups of models and a bucket per window ("5h", "weekly"), each with remaining_fraction. The first group is Gemini; the other group (Claude and GPT models) has epoch resets until it is used, and is listed only once it has a real reset.
function parseAgy(text) {
  const reply = JSON.parse(text);
  if (reply.problem === "signed-out") throw new Error("Antigravity signed out");
  const groups = reply.command?.data?.groups;
  if (!groups?.length) throw new Error("No limits in the reply");
  const windows = [];
  groups.forEach((group, i) => {
    for (const bucket of group.buckets ?? []) {
      if (!Number.isFinite(bucket.remaining_fraction)) continue;
      const kind = bucket.window === "5h" ? "session" : bucket.window === "weekly" ? "weekly" : "other";
      const resetsAt = toMs(bucket.reset_time);
      if (i > 0 && resetsAt == null) continue;
      const name = kind === "session" ? "Session" : kind === "weekly" ? "Weekly" : bucket.name;
      windows.push({ key: `${i}:${bucket.id}`, label: i === 0 ? name : `${group.name} ${name.toLowerCase()}`, kind: i === 0 ? kind : "other", used: clamp((1 - bucket.remaining_fraction) * 100), resetsAt });
    }
  });
  return result(null, windows);
}

const PARSERS = { claude: parseClaude, codex: parseCodex, agy: parseAgy };

// The window the bar fills: the one closest to its limit.
const tightest = (windows) => windows.reduce((a, b) => (b.used > (a?.used ?? -1) ? b : a), null);

// "2h 48m", "4d 6h", "<1m": the time from now until a moment, two units at most.
function countdown(ms) {
  const minutes = Math.max(0, Math.floor(ms / 60000));
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

// "just now", "5 min ago", "2 h ago".
function ago(ms) {
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.floor(minutes / 60)} h ago`;
}
// ---- reply parsing: end ----

const KEY = "usage-meter";
const POLL_MS = 5 * 60 * 1000;
const CHECK_MS = 30000;
const EXEC_TIMEOUT_MS = 15000;
const WARN_AT = 80;
// `full`: the bar shows this agent's session and weekly percentages with reset times; the others show one percentage.
const AGENTS = [
  { id: "claude", name: "Claude", icon: "icons/claude.svg", full: true },
  { id: "codex", name: "Codex", icon: "icons/codex.svg", full: false },
  { id: "agy", name: "Antigravity", icon: "icons/antigravity.svg", full: false },
];
const COLUMN_WIDTH = 280;
const COLUMN_GAP = 14;
const POPUP_PAD = 12;
// Layout facts the popup anchor uses: the bar is 28 px high, the block of the help button and settings gear 62 px wide, the usage block pads its items 10 px.
const BAR_PX = 28;
const GEAR_PX = 62;
const ROOT_PAD = 10;
const POPUP_GAP = 4;
const BAR_TRACK = 48;
const NOT_INSTALLED = 127;

const state = () => shared(KEY) ?? { agents: {} };
const script = () => `${appHome()}/mods/usage-meter/usage.sh`;
// With the layout option Usage meter off, no agent is shown or polled.
const enabled = () => layoutOptions().usage_meter !== false;
const shown = () => AGENTS.filter((a) => enabled(a) && state().agents[a.id]?.status !== "missing");

// Asks one agent and returns its new record. A failure keeps the previous windows and time and adds the error, so the views can dim the old value and say why.
async function ask(agent, previous) {
  try {
    // Skips the sign in check of agy while its last poll succeeded; any other state (no record, error, signed out) runs the full check.
    const fast = agent.id === "agy" && previous?.status === "ok" && !previous.error;
    const r = await exec("sh", fast ? [script(), agent.id, "--fast"] : [script(), agent.id], { timeout: EXEC_TIMEOUT_MS });
    if (r.code === NOT_INSTALLED) return { status: "missing" };
    if (r.code !== 0) throw new Error(`${agent.name} gave no answer in time`);
    const { plan, windows } = PARSERS[agent.id](r.stdout.trim());
    if (!windows.length) throw new Error("No limits in the reply");
    return { status: "ok", plan, windows, at: Date.now(), polledAt: Date.now(), error: null };
  } catch (e) {
    return { ...(previous ?? {}), status: "error", polledAt: Date.now(), error: String(e?.message ?? e) };
  }
}

const warn = (used) => used >= WARN_AT;
// The text colour of a value: the warning colour at 80 percent, dim when the value is old (the last poll failed), else normal.
function colour(record, used) {
  const t = theme();
  if (record.error) return t.dim;
  return warn(used) ? t.ansi3 : t.foreground;
}

function meter(record, used, width, height) {
  const t = theme();
  return div().w(width).h(height).rounded(height).bg(t.raised).flex_none().child(div().w(Math.max(height, Math.round((width * used) / 100))).h(height).rounded(height).bg(colour(record, used)).opacity(record.error ? 0.5 : 1));
}

// The bar's windows for the full form: session and weekly when present, else the tightest one.
function barWindows(record) {
  const main = record.windows.filter((w) => w.kind !== "other");
  return main.length ? main : [tightest(record.windows)];
}

// The window one percentage stands for: the higher of session and weekly, else the tightest one.
const higher = (record) => tightest(barWindows(record));

const percent = (w) => `${Math.round(w.used)}%`;
const reset = (w) => (w.resetsAt ? ` ${countdown(w.resetsAt - Date.now())}` : "");
const fullText = (record) => barWindows(record).map((w) => `${percent(w)}${reset(w)}`).join(" · ");
// The text the bar shows for an agent: Claude in full unless the block is narrow, the others always one percentage.
const barText = (agent, record, compact) => (agent.full && !compact ? fullText(record) : percent(agent.full ? tightest(record.windows) : higher(record)));
// Rough text width in px at 12 px, to decide when the block is too narrow for the full form.
const estimate = (text) => Math.ceil(text.length * 6.2);

// Height of one agent's column: header, card (a row per window) and error row.
function columnHeight(record) {
  const rows = record?.windows?.length ?? 0;
  return 24 + (rows ? 10 : 0) + (rows ? rows * 68 + 6 : 0) + (record?.error ? 10 + 36 : 0);
}

function popupSize(list) {
  const n = Math.max(1, list.length);
  const height = POPUP_PAD * 2 + Math.max(...list.map((a) => columnHeight(state().agents[a.id])), 24);
  return { width: n * COLUMN_WIDTH + (n - 1) * COLUMN_GAP + POPUP_PAD * 2, height };
}

// When an agent was last asked, success or not.
const polledOf = (record) => record?.polledAt ?? record?.at ?? 0;

export default class UsageMeter extends View {
  init(_props, cx) {
    this.size = null;
    this.busy = new Set();
    this.popupId = null;
    if (checking()) return;
    // A popup copy tells the bar it is open, and (in close) when it goes, so the bar can toggle it.
    if (props()?.popup) setShared(KEY, { ...state(), popupOpen: true });
    // Counts the countdowns and the "Updated" line on, both views.
    if (props()?.popup) {
      cx.timer.every(30000, (cx) => cx.notify());
      return;
    }
    // No popup survives a restart, so a stale flag in the persisted state is cleared.
    setShared(KEY, { ...state(), popupOpen: false });
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "refresh") cx.spawn((cx) => this.refresh(cx));
        else if (command.startsWith("refresh-")) cx.spawn((cx) => this.refresh(cx, [command.slice(8)]));
        else if (command === "open" || command.startsWith("open-")) this.togglePopup();
      }
    });
    // Skips while the window is not visible and catches up as soon as it is (also on render), so a window that was away for an hour polls at once on return.
    cx.timer.every(CHECK_MS, (cx) => {
      this.catchUp(cx);
      cx.notify();
    });
    this.catchUp(cx);
  }

  // Polls when the window is visible and the last poll is older than the period.
  catchUp(cx) {
    if (appWindow()?.visible === false || this.busy.size) return;
    if (Date.now() - (state().polledAt ?? 0) >= POLL_MS) cx.spawn((cx) => this.refresh(cx));
  }

  // Polls the given agents (all installed ones by default) one after another and publishes after each, so a slow agent never holds the others back. An agent already being polled is skipped; "busy" in the shared state lists the agents being polled, for the popup. Only a poll of all agents moves the shared poll time the auto refresh uses.
  async refresh(cx, ids) {
    const all = !ids;
    const todo = AGENTS.filter((a) => enabled(a) && (all || ids.includes(a.id)) && !this.busy.has(a.id));
    if (!todo.length) return;
    todo.forEach((a) => this.busy.add(a.id));
    setShared(KEY, { ...state(), busy: [...this.busy] });
    try {
      for (const agent of todo) {
        try {
          const record = await ask(agent, state().agents[agent.id]);
          // Read the agents after the await, so a result an overlapping poll of another agent published meanwhile is kept.
          setShared(KEY, { ...state(), agents: { ...state().agents, [agent.id]: record } });
        } finally {
          this.busy.delete(agent.id);
          setShared(KEY, { ...state(), busy: [...this.busy] });
        }
      }
      if (all) setShared(KEY, { ...state(), polledAt: Date.now() });
    } finally {
      // A throw above never leaves an agent marked as being polled, which would skip it for good and stop the auto refresh.
      todo.forEach((a) => this.busy.delete(a.id));
      setShared(KEY, { ...state(), busy: [...this.busy] });
      cx.notify();
    }
  }

  // Opens the popup, or closes it when it is open. A press outside a popup closes it before this handler may run, so the popup copy stamps "popupClosedAt" in close(): a press within 300 ms of that stamp is the one that closed it and does not reopen it. When the stamp is not there yet the popup still reads as open, and closing it again is harmless, so either order ends closed.
  togglePopup() {
    const st = state();
    if (st.popupOpen && this.popupId) {
      closeOverlay(this.popupId);
      this.popupId = null;
      setShared(KEY, { ...state(), popupOpen: false, popupClosedAt: Date.now() });
      return;
    }
    if (Date.now() - (st.popupClosedAt ?? 0) < 300) return;
    this.openPopup();
  }

  // Opens the one popup at a fixed place, whichever agent was clicked: its right edge on the right edge of the usage item (the bar block ends where the settings gear block starts, GEAR_PX from the window's right edge, and the items sit ROOT_PAD in from the block's right edge) and its bottom POPUP_GAP above the bar (BAR_PX high at the window's bottom). The window size is the viewport size.
  openPopup() {
    const list = shown().filter((a) => state().agents[a.id]);
    if (!list.length) return;
    const { width, height } = popupSize(list);
    const view = window.viewport_size();
    const at = { x: Math.max(8, view.width - GEAR_PX - ROOT_PAD - width), y: Math.max(8, view.height - BAR_PX - POPUP_GAP - height) };
    this.popupId = openOverlay({ mod: "usage-meter", kind: "popup", props: { popup: true }, width, height, at });
    setShared(KEY, { ...state(), popupOpen: true });
  }

  // The popup copy tells the bar it is gone.
  async close() {
    if (props()?.popup) setShared(KEY, { ...state(), popupOpen: false, popupClosedAt: Date.now() });
  }

  agentItem(agent, compact) {
    const t = theme();
    const record = state().agents[agent.id];
    const item = h_flex().id(`um-${agent.id}`).gap(6).items_center().flex_none().px(4).py(2).rounded(5).hover((el) => el.bg(t.hover)).child(image(agent.icon).w(14).h(14).flex_none());
    if (!record?.windows) return item.child(div().text_color(t.dim).child(record?.error ? "unavailable" : "..."));
    const main = agent.full ? tightest(record.windows) : higher(record);
    return item.child(meter(record, main.used, BAR_TRACK, 5)).child(div().flex_none().whitespace_nowrap().text_color(colour(record, main.used)).child(barText(agent, record, compact)));
  }

  render(cx) {
    const t = theme();
    if (props()?.popup) return this.popup();
    this.catchUp(cx);
    const list = shown();
    const fullWidth = (a) => 14 + 6 + BAR_TRACK + 6 + estimate(state().agents[a.id]?.windows ? barText(a, state().agents[a.id], false) : "...") + 8;
    const compact = this.size != null && this.size.width < list.reduce((sum, a) => sum + fullWidth(a) + 8, 0) + 30;
    return h_flex()
      .id("um-root")
      .size_full()
      .px(10)
      .gap(8)
      .items_center()
      .justify_end()
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .text_size(11.8)
      .on_size_change((size, cx) => {
        if (!this.size || Math.abs(size.width - this.size.width) > 1) {
          this.size = size;
          cx.notify();
        }
      })
      .child(h_flex().id("um-items").gap(8).items_center().flex_none().on_mouse_down("left", () => this.togglePopup()).children(list.map((a) => this.agentItem(a, compact))));
  }

  // One agent's column: a title row (logo, name, plan, then "Updated N min ago" and the refresh icon for this agent at the right edge), a card with a bar per window, and an error row when the last poll failed.
  column(agent) {
    const t = theme();
    const record = state().agents[agent.id];
    const refreshing = (state().busy ?? []).includes(agent.id);
    const at = polledOf(record);
    return v_flex().w(COLUMN_WIDTH).flex_none().gap(10)
      .child(
        h_flex().items_center().gap(8).h(24)
          .child(image(agent.icon).w(16).h(16).flex_none())
          .child(div().font_semibold().child(agent.name))
          .when(Boolean(record?.plan), (el) => el.child(div().text_color(t.dim).child(record.plan)))
          .child(div().flex_1())
          .child(div().flex_none().whitespace_nowrap().text_color(t.muted).text_size(11).child(refreshing ? "Refreshing..." : at ? `Updated ${ago(Date.now() - at)}` : "Not updated yet"))
          .child(div().id(`um-refresh-${agent.id}`).flex_none().p(3).rounded(5).hover((e) => e.bg(t.hover)).cursor_pointer().on_click(() => run(`usage-meter.refresh-${agent.id}`)).child(svg("mods/usage-meter/refresh.svg").size(13).text_color(refreshing ? t.accent : t.muted))),
      )
      .when(Boolean(record?.windows), (el) =>
        el.child(
          v_flex().gap(12).p(12).rounded(10).border_1().border_color(t.border).children(
            record.windows.map((w) =>
              v_flex().gap(5)
                .child(div().font_semibold().child(w.label))
                .child(meter(record, w.used, COLUMN_WIDTH - 24 - 2, 6))
                .child(h_flex().justify_between().text_color(t.muted).child(div().text_color(colour(record, w.used)).child(`${Math.round(w.used)}% used`)).child(div().child(w.resetsAt ? `Resets in ${countdown(w.resetsAt - Date.now())}` : ""))),
            ),
          ),
        ),
      )
      .when(Boolean(record?.error), (el) => el.child(div().text_color(t.ansi1).child(record.error).child(div().text_color(t.dim).child(record.windows ? "Showing the last good value." : ""))));
  }

  // The one popup: one column per agent side by side.
  popup() {
    const t = theme();
    return h_flex()
      .id("um-popup")
      .w_full()
      .p(POPUP_PAD)
      .gap(COLUMN_GAP)
      .items_start()
      .bg(t.popover)
      .text_size(12.5)
      .text_color(t.foreground)
      .children(shown().map((a) => this.column(a)));
  }
}
