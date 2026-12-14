// Adapted from Herdr's `tabs` mod (herdrdev/herdr-app 0.1.12, Apache-2.0).
// The Catppuccin for Herdr adaptation draws the bar on t.canvas and active tabs
// on t.background. Modified for Bastion Community Edition: the Desktop 0.1.21
// tab model, shipped glyphs, and explicitly opened remote panels.

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, window, shared, layout, settings } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export default class Tabs extends View {
  init() {
    this.pressed = null;
    let saved;
    try { saved = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch {}
    this.panels = Object.assign(Object.create(null), saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {});
  }

  setPanel(want) {
    this.pending = { want, until: Date.now() + 1000 };
    if (want) {
      run("layout.select", { stack: "panel-body", child: want });
      run("layout.show", { id: "panel" });
    } else run("layout.hide", { id: "panel" });
  }

  // Restore choices only for local workspaces. A remote panel needs a click
  // during the current workspace visit, even after reloading the layout.
  syncPanel(space, panel, body, enabled) {
    if (!panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space?.id !== this.space || space?.machine !== this.machine) {
      const first = this.space === undefined;
      this.space = space?.id;
      this.machine = space?.machine;
      this.pending = null;
      this.remotePanel = null;
      if (space && !space.machine && (!first || space.id in this.panels)) {
        const stored = this.panels[space.id];
        const want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.setPanel(want);
          return;
        }
      }
    }
    const allowed = id => space && enabled.includes(id) && (!space.machine || id === this.remotePanel);
    // Let an allowed asynchronous transition settle before reading it back.
    if (this.pending) {
      const { want, until } = this.pending;
      if (want !== now && (!want || allowed(want)) && Date.now() < until) return;
      this.pending = null;
    }
    if (!panel.hidden && !allowed(now)) {
      this.remotePanel = null;
      this.setPanel(null);
      return;
    }
    if (!space || space.machine) {
      if (!now) this.remotePanel = null;
      return;
    }
    if ((this.panels[space.id] ?? null) === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  render() {
    const t = theme();
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const ps = panes();
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, label, action) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(label);
    const item = c => {
      const program = ps.find(p => p.tab === c.id && p.program?.agent)?.program ?? ps.find(p => p.tab === c.id)?.program;
      const name = c.named ? c.name : program?.name ?? "Terminal";
      return h_flex().id(`tab-${c.id}`).h(29).px(10).gap(7).rounded(7).items_center().flex_none().text_size(12.8)
        .border(1).border_color(c.active ? t.border : t.canvas).bg(c.active ? t.background : t.canvas).text_color(c.active ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = c.id; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from !== c.id && shown.some(tab => tab.id === from)) run("tab.move", { id: from, index: shown.findIndex(tab => tab.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(program?.icon), el => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14)))
        .child(div().max_w(170).truncate().child(c.zoomed ? `${name} Z` : name))
        .when(c.status === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(c.status === "blocked" || c.status === "done", el => el.child(div().size(6).rounded(3).bg(t[c.status])))
        .when(c.active, el => el.child(div().id(`close-${c.id}`).text_color(t.dim).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/pane/close.svg").size(12))));
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    const preference = shared("workspace.panels");
    const enabled = ["files", "changes"].filter(id => !Array.isArray(preference) || preference.includes(id));
    this.syncPanel(space, panel, body, enabled);
    const panelButton = (id, label, icon) => {
      const on = panel && !panel.hidden && body?.active === id;
      return h_flex().id(`panel-${id}`).h(26).px(8).gap(5).flex_none().items_center().rounded(6)
        .text_size(12).bg(on ? t.selected : t.canvas).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click(() => {
          if (!space || !panel) return;
          const want = on ? null : id;
          if (space.machine) this.remotePanel = want;
          this.setPanel(want);
        }).child(svg(icon).size(14)).child(label);
    };
    return h_flex().size_full().min_w(0).px(10).pl(lightsPadding).gap(3).items_center().bg(t.canvas).border_b(1).border_color(t.border)
      .on_mouse_up("left", () => { this.pressed = null; })
      .on_scroll_wheel(e => { if (Math.abs(e.delta.y) >= 1) run(e.delta.y > 0 ? "tab.prev" : "tab.next"); })
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(3).overflow_x_scrollbar().children(shown.map(item)))
      .child(button("tab-new", "+", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))
      .when(enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))
      .when(enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))
      .when(w?.buttons, el => el.child(button("minimize", w.platform === "windows" ? svg("mods/tabs/win-min.svg").size(16) : "−", () => run("window.minimize")))
        .child(button("maximize", w.platform === "windows" ? svg(`mods/tabs/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
        .child(button("close-window", w.platform === "windows" ? svg("mods/tabs/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close"))));
  }
}
