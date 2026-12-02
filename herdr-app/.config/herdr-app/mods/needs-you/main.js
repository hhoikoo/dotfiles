// A queue of the agents that wait for you: every agent whose status is blocked (it asks for a decision) or done (it finished while you were not looking), oldest first, so the first entry is the one that has waited longest. An entry shows the agent, where it runs, how long it has waited and, when the agent reported one, a one line reason (the msg of its status report, else the kind of block). Clicking an entry focuses that agent.
// Extension point for the plugin side: later each ping will carry a full decision brief written by the agent. Return it from briefFor(agent) as { title, body } and the entry gets an arrow that expands it under the line; today briefFor returns null, so nothing expands. Where the brief comes from (a file, the terminal's report, a label) is decided there, and nothing else in this mod needs to change.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, terminals, theme, run, checking } from "herdr";

const WAITING = new Set(["blocked", "done"]);
const KIND_TEXT = { permission: "needs permission", question: "has a question", auth: "needs you to sign in" };
const SEEN_KEY = "seen";

// The decision brief of an agent, or null. See the header comment.
function briefFor(_agent) {
  return null;
}

// "<1m", "12m", "3h 5m", "2d".
function waited(ms) {
  const minutes = Math.max(0, Math.floor(ms / 60000));
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ${minutes % 60}m` : `${Math.floor(hours / 24)}d`;
}

// One line saying why the agent waits: its own words when it gave some, else what kind of block it is, else nothing.
function reasonOf(term, agent) {
  // The terminal record carries the report as `report` once an agent sends one; the name of the field that holds its msg is the one thing not yet seen in practice, so a few likely places are tried.
  const report = term?.report ?? term?.status ?? {};
  const own = report.msg ?? term?.msg ?? term?.status_msg;
  if (own) return String(own);
  if (report.kind && KIND_TEXT[report.kind]) return KIND_TEXT[report.kind];
  return agent.status === "done" ? "finished" : "";
}

export default class NeedsYou extends View {
  init(_props, cx) {
    // When each waiting agent was first seen waiting, for agents whose terminal gives no status time. Kept across reloads.
    this.seen = {};
    if (checking()) return;
    try {
      this.seen = JSON.parse(localStorage.getItem(SEEN_KEY) || "{}");
    } catch {
      this.seen = {};
    }
    this.expanded = new Set();
    // Counts the waiting times up once a minute.
    cx.timer.every(60000, (cx) => cx.notify());
  }

  // The waiting agents, oldest first, each with the moment it started waiting.
  queue() {
    const all = terminals();
    const now = Date.now();
    const waiting = agents().filter((a) => WAITING.has(a.status));
    let changed = false;
    const entries = waiting.map((agent) => {
      const term = all.find((t) => t.address === agent.address);
      const record = this.seen[agent.address];
      if (record?.status !== agent.status) {
        this.seen[agent.address] = { status: agent.status, at: now };
        changed = true;
      }
      return { agent, term, since: term?.status_ms ?? this.seen[agent.address].at };
    });
    // Forget agents that no longer wait.
    const still = new Set(waiting.map((a) => a.address));
    for (const address of Object.keys(this.seen)) {
      if (!still.has(address)) {
        delete this.seen[address];
        changed = true;
      }
    }
    if (changed) localStorage.setItem(SEEN_KEY, JSON.stringify(this.seen));
    return entries.sort((a, b) => a.since - b.since || a.agent.address.localeCompare(b.agent.address));
  }

  entry({ agent, term, since }) {
    const t = theme();
    const brief = briefFor(agent);
    const open = brief && this.expanded.has(agent.address);
    const reason = reasonOf(term, agent);
    const where = [agent.space_name, agent.tab_name].filter(Boolean).join(" / ");
    return v_flex()
      .id(`ny-${agent.address}`)
      .px(10)
      .py(6)
      .gap(2)
      .rounded(7)
      .hover((el) => el.bg(t.hover))
      .on_click(() => run("agent.focus", { terminal: agent.address }))
      .child(
        h_flex()
          .gap(8)
          .items_center()
          .child(div().size(7).rounded(4).flex_none().bg(agent.status === "blocked" ? t.blocked : t.done))
          .child(div().flex_1().truncate().text_color(t.foreground).child(`${agent.program?.name ?? agent.app ?? "agent"}  ${where}`))
          .when(Boolean(brief), (el) =>
            el.child(
              div().id(`ny-brief-${agent.address}`).flex_none().text_color(t.muted).child(open ? "v" : ">").on_click((e, cx) => {
                e.stop_propagation?.();
                if (open) this.expanded.delete(agent.address);
                else this.expanded.add(agent.address);
                cx.notify();
              }),
            ),
          )
          .child(div().flex_none().text_size(11).text_color(t.dim).child(waited(Date.now() - since))),
      )
      .when(Boolean(reason), (el) => el.child(div().pl(15).truncate().text_size(11.5).text_color(t.muted).child(reason)))
      .when(Boolean(open), (el) => el.child(v_flex().pl(15).gap(2).text_size(11.5).child(div().text_color(t.foreground).child(brief.title)).child(div().text_color(t.muted).child(brief.body))));
  }

  render(_cx) {
    const t = theme();
    const entries = this.queue();
    return v_flex()
      .id("ny-root")
      .size_full()
      .min_h(0)
      .px(8)
      .py(8)
      .gap(2)
      .text_size(12.5)
      .child(h_flex().px(10).pb(4).gap(6).items_center().text_size(11.5).text_color(t.muted).child("Needs you").when(entries.length > 0, (el) => el.child(div().text_color(t.dim).child(String(entries.length)))))
      .child(
        entries.length
          ? v_flex().id("ny-list").flex_1().min_h(0).overflow_y_scrollbar().children(entries.map((e) => this.entry(e)))
          : div().px(10).text_size(11.5).text_color(t.dim).child("Nothing is waiting for you."),
      );
  }
}
