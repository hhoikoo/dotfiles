// macOS window tiling from inside a terminal. keys.json binds ctrl-alt-r to mod.open:tile-return in the global section, so Herdr takes the key before the program does; this overlay closes itself at once, then clicks Window > Move & Resize > Return to Previous Size in the frontmost app with osascript (System Events). It needs Accessibility for Herdr; without it a toast says where to allow it. Other platforms: does nothing. The eleven tile-* mods are identical except for TITLE.
import { View, div } from "gpui-kit";
import { exec, notify, closeOverlay, props, window, checking } from "herdr";

const TITLE = "Return to Previous Size";
const SCRIPT = 'on run argv\n tell application "System Events" to tell (first application process whose frontmost is true) to click menu item (item 1 of argv) of menu "Move & Resize" of menu item "Move & Resize" of menu "Window" of menu bar 1\nend run';

export default class Tile extends View {
  init(_props, cx) {
    if (checking()) return;
    const overlay = props()?.overlay;
    if (overlay) closeOverlay(overlay);
    if (window()?.platform !== "macos") return;
    cx.spawn(async () => {
      try {
        const r = await exec("osascript", ["-e", SCRIPT, TITLE], { timeout: 5000 });
        if (r.code === 0) return;
        const denied = /assistive|-25211|-1719|-1743|not allowed/i.test(r.stderr);
        notify(denied
          ? { title: "Allow Herdr to control the window", body: "Open System Settings, Privacy and Security, Accessibility and turn on Herdr.", level: "warning" }
          : { title: "Window tiling failed", body: `Menu item "${TITLE}" not clicked: ${r.stderr.trim().slice(0, 200)}`, level: "error" });
      } catch (e) {
        notify({ title: "Window tiling failed", body: String(e?.message ?? e), level: "error" });
      }
    });
  }

  render(_cx) {
    return div().size_full();
  }
}
