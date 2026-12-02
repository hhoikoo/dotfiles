// Cmd-click routing for terminals (Ctrl-click off macOS). The links mod is this handler and its mod.json, with no view.
//   URL                                 the system browser, also when the click came from a terminal on another machine
//   folder                              the system file manager (Finder on macOS), local terminals only
//   any other file, with or without a line (path:12, path#L12)   the file-view mod in a pane beside the terminal, at that line
//   nothing resolved                    "pass": Herdr's default opener
// A file on another machine is read there by file-view, through herdr-core.
// Herdr refuses a link handler that is a symlink out of the app folder (herdr-app check: "resolves outside the application directory"), so scripts/install.sh installs this mod as copies.
import { run, exec, window, notify, panes } from "herdr";

function absolute(link, source) {
  if (link.path) return link.path;
  // A remote path comes through as text only; resolve it against the terminal's folder.
  const raw = (link.raw ?? "").replace(/(:\d+){1,2}$/, "").replace(/#L\d+(-L?\d+)?$/, "");
  if (!raw) return null;
  if (raw.startsWith("/")) return raw;
  return source.cwd ? `${source.cwd.replace(/\/$/, "")}/${raw.replace(/^\.\//, "")}` : null;
}

// window() can be null inside a link handler, so fall back to uname.
async function isMac() {
  const platform = window()?.platform;
  if (platform) return platform === "macos";
  return (await exec("uname", [])).stdout.trim() === "Darwin";
}

// Opens a URL or folder with the system opener and shows a toast when it fails.
async function openSystem(target) {
  const opener = (await isMac()) ? "open" : "xdg-open";
  try {
    const r = await exec(opener, [target]);
    if (r.code !== 0) notify({ title: "Open link failed", body: `${opener} ${target}: ${r.stderr.trim()}`, level: "error" });
  } catch (e) {
    notify({ title: "Open link failed", body: `${opener} ${target}: ${e?.message ?? e}`, level: "error" });
  }
}

async function isFolder(path) {
  try {
    return (await exec("test", ["-d", path])).code === 0;
  } catch {
    return false;
  }
}

// Opens file-view beside the clicked terminal and names the new pane after the file and line, because the pane header shows the mod name otherwise.
// run() returns no pane id, so the new pane is the file-view pane that was not there before the split. The shell has no setTimeout, so the wait is a sleep.
async function openFileView(source, file, machine, line) {
  const known = new Set(panes().filter((p) => p.mod === "file-view").map((p) => p.pane));
  run("pane.split", { direction: "right", pane: source.pane, mod: "file-view", props: { file, machine, line } });
  const name = `${file.split("/").pop()}${line != null ? `:${line}` : ""}`;
  for (let i = 0; i < 20; i++) {
    const fresh = panes().find((p) => p.mod === "file-view" && !known.has(p.pane));
    if (fresh) {
      run("pane.rename", { pane: fresh.pane, name });
      return;
    }
    await exec("sleep", ["0.05"]);
  }
}

export async function handleLink({ link, source }) {
  if (link.kind === "url") {
    await openSystem(link.url ?? link.raw);
    return "handled";
  }
  const file = absolute(link, source);
  if (!file) return "pass";
  const machine = source.machine ?? null;
  if (link.line == null && !machine && (await isFolder(file))) {
    await openSystem(file);
    return "handled";
  }
  await openFileView(source, file, machine, link.line ?? null);
  return "handled";
}
