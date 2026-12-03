// Cmd-click routing for terminals (Ctrl-click off macOS). The links mod is this handler and its mod.json, with no view. Herdr shows terminals only, so every target opens outside Herdr.
//   URL                                 the default browser, also when the click came from a terminal on another machine
//   folder                              the system file manager (Finder on macOS), local terminals only
//   any other file                      the default app for its type (`open` on macOS, `xdg-open` elsewhere), local terminals only; a line suffix (:12, :12:3, #L12) is dropped because default apps cannot jump to a line
//   nothing resolved                    "pass": Herdr's default opener
// Herdr refuses a link handler that is a symlink out of the app folder (herdr-app check: "resolves outside the application directory"), so scripts/install.sh installs this mod as copies.
import { exec, window, notify } from "herdr";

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

// Opens a URL, folder or file with the system opener and shows a toast when it fails.
async function openSystem(target) {
  const opener = (await isMac()) ? "open" : "xdg-open";
  try {
    const r = await exec(opener, [target]);
    if (r.code !== 0) notify({ title: "Open link failed", body: `${opener} ${target}: ${r.stderr.trim()}`, level: "error" });
  } catch (e) {
    notify({ title: "Open link failed", body: `${opener} ${target}: ${e?.message ?? e}`, level: "error" });
  }
}

export async function handleLink({ link, source }) {
  if (link.kind === "url") {
    await openSystem(link.url ?? link.raw);
    return "handled";
  }
  const file = absolute(link, source);
  // A file on another machine does not exist here, so leave it to Herdr's default opener.
  if (!file || source.machine) return "pass";
  await openSystem(file);
  return "handled";
}
