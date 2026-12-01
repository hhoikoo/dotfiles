// Installed as a copy, not a link: Herdr refuses a link handler that is a symlink out of the app folder (herdr-app check: "resolves outside the application directory"). scripts/install.sh copies it from ~/.local/share/herdr-app/copied.
// Cmd-click handler (Ctrl-click off macOS).
//   URL                        the system browser, also when the click came from a remote terminal
//   path.md                    the md-viewer mod in a pane beside the terminal
//   path:line, path#L5         this mod's own code view in a pane beside the terminal, at that line
//   anything else              "pass": Herdr's default opener
// Files on another machine are read there by the views, through herdr-core.
import { run, exec, window } from "herdr";

const MARKDOWN = /\.(md|markdown|mdx)$/i;

function absolute(link, source) {
  if (link.path) return link.path;
  // A remote path comes through as text only; resolve it against the terminal's folder.
  const raw = (link.raw ?? "").replace(/(:\d+){1,2}$/, "").replace(/#L\d+(-L?\d+)?$/, "");
  if (!raw) return null;
  if (raw.startsWith("/")) return raw;
  return source.cwd ? `${source.cwd.replace(/\/$/, "")}/${raw.replace(/^\.\//, "")}` : null;
}

export async function handleLink({ link, source }) {
  if (link.kind === "url") {
    await exec(window()?.platform === "macos" ? "open" : "xdg-open", [link.url]);
    return "handled";
  }
  const file = absolute(link, source);
  if (!file) return "pass";
  const machine = source.machine ?? null;
  if (MARKDOWN.test(file)) {
    run("pane.split", { direction: "right", pane: source.pane, mod: "md-viewer", props: { file, machine } });
    return "handled";
  }
  if (link.line != null) {
    run("pane.split", { direction: "right", pane: source.pane, mod: "open-link", props: { file, machine, line: link.line } });
    return "handled";
  }
  return "pass";
}
