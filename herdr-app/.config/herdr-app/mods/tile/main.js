// macOS window tiling from inside a terminal. A focused Herdr terminal takes ctrl+option+arrow before the macOS Window menu shortcut runs, so keys.json binds those keys to this mod's commands (tile.left, tile.fill and so on) and the mod clicks the matching Window menu item in the frontmost app with osascript (System Events).
// A mod command reaches only a loaded copy, so the Herdr-Plus layout holds this mod in a block of zero size and the keys sit in the "layout:Herdr-Plus" section. The view draws nothing.
// Clicking a menu needs Accessibility for Herdr; without it a toast says where to allow it. On other platforms the commands do nothing.
import { View, div } from "gpui-kit";
import { exec, notify, nextCommand, window, checking } from "herdr";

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
// Fill and Center sit directly in the Window menu; the halves, arrangements and Return to Previous Size sit under Window > Move & Resize. The script tries the Window menu first, then the submenu.
const CLICK_MENU_ITEM = 'on run argv\n set t to item 1 of argv\n tell application "System Events" to tell (first application process whose frontmost is true) to tell menu "Window" of menu bar 1\n  if exists menu item t then\n   click menu item t\n  else\n   click menu item t of menu "Move & Resize" of menu item "Move & Resize"\n  end if\n end tell\nend run';
const NOT_ALLOWED = /assistive|-25211|-1719|-1743|not allowed/i;

async function clickMenuItem(title) {
  try {
    const r = await exec("osascript", ["-e", CLICK_MENU_ITEM, title], { timeout: 5000 });
    if (r.code === 0) return;
    if (NOT_ALLOWED.test(r.stderr)) notify({ title: "Allow Herdr to control the window", body: "Open System Settings, Privacy and Security, Accessibility and turn on Herdr.", level: "warning" });
    else notify({ title: "Window tiling failed", body: `Menu item "${title}" not clicked: ${r.stderr.trim().slice(0, 200)}`, level: "error" });
  } catch (e) {
    notify({ title: "Window tiling failed", body: String(e?.message ?? e), level: "error" });
  }
}

export default class Tile extends View {
  init(_props, cx) {
    if (checking()) return;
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
