// Installed as a copy, not a link: Herdr refuses a link handler that is a symlink out of the app folder (herdr-app check: "resolves outside the application directory"). scripts/install.sh copies it from ~/.local/share/herdr-app/copied.
// Cmd-click handler (Ctrl-click off macOS).
//   URL                        the system browser, also when the click came from a remote terminal
//   path.md                    the md-viewer mod in a pane beside the terminal
//   folder                     the system file manager (Finder on macOS), local terminals only
//   path:line, path#L5         this mod's own code view in a pane beside the terminal, at that line
//   anything else              "pass": Herdr's default opener
// Files on another machine are read there by the views, through herdr-core.
import { run, exec, window, notify } from "herdr";

const MARKDOWN = /\.(md|markdown|mdx)$/i;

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

export async function handleLink({ link, source }) {
  if (link.kind === "url") {
    await openSystem(link.url ?? link.raw);
    return "handled";
  }
  const file = absolute(link, source);
  if (!file) return "pass";
  const machine = source.machine ?? null;
  if (MARKDOWN.test(file)) {
    run("pane.split", { direction: "right", pane: source.pane, mod: "md-viewer", props: { file, machine } });
    return "handled";
  }
  if (link.line == null && !machine && (await isFolder(file))) {
    await openSystem(file);
    return "handled";
  }
  if (link.line != null) {
    run("pane.split", { direction: "right", pane: source.pane, mod: "open-link", props: { file, machine, line: link.line } });
    return "handled";
  }
  return "pass";
}
