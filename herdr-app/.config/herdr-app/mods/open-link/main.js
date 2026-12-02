// Herdr requires a main.js in every mod folder, but open-link has no view: its work is the Cmd-click handler in link.js, installed as a copy by scripts/install.sh.
import { View, div } from "gpui-kit";

export default class OpenLink extends View {
  render(_cx) {
    return div();
  }
}
