// macOS window tiling from inside a terminal. A focused Herdr terminal takes ctrl+option+arrow before the macOS Window menu shortcut runs, so keys.json binds those keys to this mod's commands (tile.left, tile.fill and so on) and the mod presses the matching Window menu item in the frontmost app.
// A mod command reaches only a loaded copy, so the Herdr-Plus layout holds this mod in a block of zero size and the keys sit in the "layout:Herdr-Plus" section. The view draws nothing.
// Fast path: a small Swift helper (source embedded below) walks the app's menu through the Accessibility API and presses the item, about 35 ms against about 175 ms for osascript through System Events. The mod builds it once with swiftc into ~/.cache/herdr-app on init, under a name that carries a hash of the embedded source (tile-ax-<hash>, so a changed source rebuilds and older tile-ax-* files in that folder are deleted); the build is skipped quietly when the Xcode command line tools are missing (xcode-select -p fails), because /usr/bin/swiftc is then a stub that opens an install dialog. Until the helper exists, when it is unavailable, or when running it fails or times out, the same menu item is clicked with osascript. A failed build shows one toast per app run saying why. The helper takes the menu item title as its only argument and exits 0 pressed, 2 no Accessibility, 3 item not found, 4 no frontmost app, 64 no title given.
// Both paths need Accessibility for Herdr; without it a toast says where to allow it. On other platforms the commands do nothing.
import { View, div } from "gpui-kit";
import { exec, notify, nextCommand, window, checking, home } from "herdr";

// Command to the menu item's title.
const MENU_ITEMS = {
  left: "Left",
  right: "Right",
  top: "Top",
  bottom: "Bottom",
  "left-right": "Left & Right",
  "right-left": "Right & Left",
  "top-bottom": "Top & Bottom",
  "bottom-top": "Bottom & Top",
  fill: "Fill",
  center: "Center",
  return: "Return to Previous Size",
};
// Fill and Center sit directly in the Window menu; the halves, arrangements and Return to Previous Size sit under Window > Move & Resize.
const TOP_LEVEL = new Set(["Fill", "Center"]);
const OSA_TOP = 'on run argv\n tell application "System Events" to tell (first application process whose frontmost is true) to click menu item (item 1 of argv) of menu "Window" of menu bar 1\nend run';
const OSA_SUB = 'on run argv\n tell application "System Events" to tell (first application process whose frontmost is true) to click menu item (item 1 of argv) of menu "Move & Resize" of menu item "Move & Resize" of menu "Window" of menu bar 1\nend run';
const NOT_ALLOWED = /assistive|-25211|-1719|-1743|not allowed/i;

// The helper lives under a name with a hash of its source so a changed source rebuilds it. The build runs in sh with the source as an argument and swaps the binary in only when swiftc succeeds.
const HELPER_SOURCE = String.raw`import AppKit
import ApplicationServices

guard let title = CommandLine.arguments.dropFirst().first else { exit(64) }
guard AXIsProcessTrusted() else { FileHandle.standardError.write("assistive access not allowed\n".data(using: .utf8)!); exit(2) }
guard let pid = NSWorkspace.shared.frontmostApplication?.processIdentifier else { exit(4) }
let root = AXUIElementCreateApplication(pid)

func attr(_ e: AXUIElement, _ k: String) -> CFTypeRef? {
    var v: CFTypeRef?
    return AXUIElementCopyAttributeValue(e, k as CFString, &v) == .success ? v : nil
}
func kids(_ e: AXUIElement) -> [AXUIElement] { (attr(e, kAXChildrenAttribute as String) as? [AXUIElement]) ?? [] }
func titled(_ e: AXUIElement, _ t: String) -> AXUIElement? { kids(e).first { (attr($0, kAXTitleAttribute as String) as? String) == t } }

guard let bar = attr(root, kAXMenuBarAttribute as String) else { exit(3) }
guard let windowItem = titled(bar as! AXUIElement, "Window"), let menu = kids(windowItem).first else { exit(3) }
var target = titled(menu, title)
if target == nil, let mr = titled(menu, "Move & Resize"), let sub = kids(mr).first { target = titled(sub, title) }
guard let item = target else { FileHandle.standardError.write("menu item not found\n".data(using: .utf8)!); exit(3) }
exit(AXUIElementPerformAction(item, kAXPressAction as CFString) == .success ? 0 : 3)
`;
const HELPER_DIR = "$HOME/.cache/herdr-app";
// FNV-1a over the source, as 8 hex digits.
const HASH = (() => { let h = 0x811c9dc5; for (let i = 0; i < HELPER_SOURCE.length; i++) { h ^= HELPER_SOURCE.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, "0"); })();
const HELPER = `${HELPER_DIR}/tile-ax-${HASH}`;
// Arguments: $1 source, $2 cache dir, $3 helper path. Deletes only tile-ax-* files that are not the current helper, then builds when the helper is missing; exit 9 means no command line tools, so nothing was tried.
const BUILD = 'mkdir -p "$2" && for f in "$2"/tile-ax-*; do case "$f" in "$3"|"$3".*) ;; *) rm -f "${f:?}" ;; esac; done; [ -x "$3" ] && exit 0; xcode-select -p >/dev/null 2>&1 || exit 9; printf "%s" "$1" > "$3.swift" && swiftc -O "$3.swift" -o "$3.tmp" && mv "$3.tmp" "$3"';
let helper = "unknown";
// Why the helper is unavailable after a failed build, shown once in a toast on the first tiling key.
let buildError = null;
let toasted = false;

async function buildHelper() {
  if (helper !== "unknown") return;
  helper = "building";
  try {
    const r = await exec("sh", ["-c", BUILD, "sh", HELPER_SOURCE, HELPER_DIR.replace("$HOME", home()), HELPER.replace("$HOME", home())], { timeout: 180000 });
    helper = r.code === 0 ? "ready" : "none";
    if (r.code !== 0 && r.code !== 9) buildError = `swiftc failed: ${r.stderr.trim().slice(0, 200)}`;
  } catch (e) {
    helper = "none";
    buildError = `the build did not finish: ${String(e?.message ?? e).slice(0, 200)}`;
  }
}

function toastNotAllowed() {
  notify({ title: "Allow Herdr to control the window", body: "Open System Settings, Privacy and Security, Accessibility and turn on Herdr.", level: "warning" });
}

async function viaOsascript(title) {
  const r = await exec("osascript", ["-e", TOP_LEVEL.has(title) ? OSA_TOP : OSA_SUB, title], { timeout: 5000 });
  if (r.code === 0) return;
  if (NOT_ALLOWED.test(r.stderr)) toastNotAllowed();
  else notify({ title: "Window tiling failed", body: `Menu item "${title}" not clicked: ${r.stderr.trim().slice(0, 200)}`, level: "error" });
}

async function clickMenuItem(title) {
  try {
    if (helper === "ready") {
      try {
        const r = await exec(HELPER.replace("$HOME", home()), [title], { timeout: 5000 });
        if (r.code === 0) return;
        // Not allowed, not found or no app: let the osascript path give the exact toast.
      } catch (e) {
        // The helper rejected or timed out: fall back to osascript.
      }
    } else if (helper === "unknown") {
      buildHelper();
    }
    if (buildError && !toasted) {
      toasted = true;
      notify({ title: "Window tiling uses the slower path", body: `The fast helper is unavailable (${buildError}). Tiling still works through osascript.`, level: "warning" });
    }
    await viaOsascript(title);
  } catch (e) {
    notify({ title: "Window tiling failed", body: String(e?.message ?? e), level: "error" });
  }
}

export default class Tile extends View {
  init(_props, cx) {
    if (checking()) return;
    if (window()?.platform === "macos") buildHelper();
    cx.spawn(async () => {
      for (;;) {
        const title = MENU_ITEMS[await nextCommand()];
        if (title && window()?.platform === "macos") await clickMenuItem(title);
      }
    });
  }

  render(_cx) {
    return div();
  }
}
