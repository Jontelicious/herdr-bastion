// Adapted from Herdr's `workspace-chrome` mod (herdrdev/herdr-app 0.1.12, Apache-2.0).
// The Catppuccin for Herdr adaptation draws the title row on t.canvas.
// Modified for Bastion Community Edition: shield header, footer controls,
// and layout-specific rail width.

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, run, props, window, shared, setShared, updates, layout } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("bastion-community.sidebar.width", width);
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("bastion-community.sidebar.width") ?? 300) : window()?.platform === "macos" ? 76 : 44 });
}

export default class WorkspaceChrome extends View {
  button(id, label, action) {
    const t = theme();
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(label);
  }
  render() {
    const t = theme();
    const collapsed = narrow();
    if (props()?.footer) {
      const row = (id, icon, label, action) => h_flex().id(id).h(28).px(8).gap(9).items_center().rounded(8)
        .text_color(t.foreground).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
        .tooltip(label).on_click(action).child(svg(`mods/workspace-chrome/${icon}.svg`).size(16).text_color(t.accent))
        .when(!collapsed, el => el.child(label));
      return v_flex().size_full().bg(t.chrome).border_t(1).border_color(t.border).px(8).pt(4).pb(8).text_size(14)
        .child(row("settings", "settings", "Settings", () => run("app.settings"))
          .when(Boolean(updates()?.app?.ready), el => el.child(div().size(6).rounded_full().bg(t.accent))))
        .child(row("machine", "plus", "Add machine", () => run("mod.open", { name: "machine-add" })));
    }
    return h_flex().size_full().bg(t.canvas).border_b(1).border_color(t.border).pl(collapsed ? 6 : 14).pr(10).gap(4).items_center().text_size(13.5)
      .when(window()?.platform === "macos" && !window()?.fullscreen && !collapsed, el => el.pl(76))
      .when(!collapsed, el => el.child(h_flex().flex_1().gap(8).items_center().child(svg("mods/bastion-community-chrome/shield.svg").size(26).flex_none().text_color(t.accent)).child(v_flex().flex_1().min_w(0).gap(1).child(div().text_size(16).font_semibold().text_color(t.accent).child("BASTION")).child(div().text_size(11).truncate().text_color(t.muted).child("Development workspace")))))
      .when(!collapsed, el => el.child(this.button("search", svg("mods/workspace-chrome/search.svg").size(15), () => run("mod.open", { name: "picker" })).tooltip("Find a workspace")))
      // On the macOS rail the traffic lights fill the row; the agents list's » unfolds it.
      .when(!(collapsed && window()?.platform === "macos"), el => el.child(this.button("sidebar-toggle", svg("mods/workspace-chrome/sidebar.svg").size(15), toggleSidebar).tooltip(collapsed ? "Expand sidebar" : "Collapse sidebar")));
  }
}
