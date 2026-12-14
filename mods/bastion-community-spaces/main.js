// Adapted from Herdr's spaces mod (herdrdev/herdr-app v0.1.21, Apache-2.0).
// Modified for Bastion Community Edition: semantic icons, machine headings,
// local-only Git probes, and workspace reordering only on user drag.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { spaces, machines, panes, run, openOverlay, exec, theme, props, watchFolder, window, layout, checking } from "herdr";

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

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}
const rowHeight = ({ tree }) => (tree ? 28 : 30);
const RAIL_CELL = 32;
// A space's name and its git tail never shrink below this, so a short one ("api")
// stays readable instead of turning into an ellipsis next to a long branch.
const SIDE_MIN = 48;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const localFolder = (s, ps) => s.machine ? null : place(s, ps) || null;
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// A repo's name from its git folder: the folder holding .git, a bare repo's own
// name, or the folder holding a hidden bare repo (<project>/.bare).
const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;
// Bound concurrent Git processes so large workspace lists don't exhaust file handles.
const AT_ONCE = 6;

// Both runs, finished: a place isn't done while one of its runs still holds a slot.
async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

// Recognize the whole leading emoji when comparing Git labels.
// Newer pictographs such as 🖥 may be drawn as emoji without VS16. A trailing
// selector, modifier or joiner can signal that we matched only part of a glyph.
const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;
const WORKSPACE_ICONS = new Map([
  ["folder", "mods/workspace-chrome/folder.svg"],
  ["layers", "mods/workspace-chrome/layers.svg"],
  ["file-text", "mods/workspace-chrome/file-text.svg"],
  ["flask", "icons/flask.svg"],
  ["terminal", "mods/workspace-chrome/terminal.svg"],
  ["server", "mods/workspace-chrome/server.svg"],
  ["git-branch", "mods/workspace-chrome/git-branch.svg"],
  ["monitor", "mods/workspace-chrome/monitor.svg"],
]);

export function workspaceStyles(config) {
  if (!config || typeof config !== "object" || Array.isArray(config)) return new Map();
  return new Map(Object.entries(config).map(([name, style]) => [name.trim().toLowerCase(), style]));
}

export function workspaceTint(style, t) {
  const color = typeof style?.color === "string" ? style.color.trim().toLowerCase() : null;
  const tint = color && t[`bastion-community-workspace-${color}`];
  return typeof tint === "string" && /^#[\da-f]{6}$/i.test(tint) ? tint : t.accent;
}

const machineLabel = name => name ?? "This computer";

// A space speaks up only when something in it needs you.
export function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

export function tone(t, status) {
  return t[status] ?? t.unknown;
}

export default class Spaces extends View {
  init(_props, cx) {
    this.git = Object.create(null); // local folder -> Git facts, or null
    this.checked = Object.create(null); // local folder -> last look
    this.pending = new Set(); // folders to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.at = {}; // space -> its local folder at the last look
    this.watching = new Map(); // local repos' pending folder watches
    this.pressed = null;
    this.over = null;
    this.scroll = ScrollHandle.new(); // the list's position: the active space is brought into view through it
    this.activeAt = -1; // the active space's place among the list's children (headers and rows), -1 when not drawn
    try { this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]")); } catch { this.folded = new Set(); }
    if (checking()) return;
    // Refresh only when the refs could have changed (see `due`).
    cx.timer.every(250, (cx) => this.checkNew(cx));
  }

  checkNew(cx) {
    if (!window()?.active) return;
    const due = this.due(Date.now(), spaces(), panes());
    if (due.size) this.refreshGit(due, cx);
  }

  // Recheck on folder or command changes, and periodically even for non-repos.
  due(now, sp, ps) {
    // Moved there: what it knew of that place may be old.
    const at = {};
    for (const s of sp) at[s.id] = localFolder(s, ps);
    const keys = new Set(Object.values(at).filter(Boolean));
    for (const k of Object.keys(this.git)) if (!keys.has(k)) {
      delete this.git[k];
      delete this.checked[k];
    }
    const repos = new Set(Object.values(this.git).filter(Boolean).map((g) => g.repo));
    for (const [repo, pending] of this.watching) if (!repos.has(repo)) {
      this.watching.delete(repo);
      pending.cancel();
    }
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const spaceOf = {};
    for (const s of sp) if (at[s.id]) for (const t of s.tabs ?? []) spaceOf[t.id] = s;
    const busy = {};
    for (const p of ps) {
      if (!p.terminal || !spaceOf[p.tab]) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) this.sameRepo(at[spaceOf[p.tab].id], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    for (const k of keys) if (now - (this.checked[k] ?? 0) > FALLBACK) due.add(k);
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, keys.length) }, async () => {
          while (next < keys.length && window()?.active) await this.check(keys[next++], cx);
        }));
      }
      this.refreshing = false;
      cx.notify();
    });
  }

  // One place's git: branch, ahead/behind, its repo.
  async check(cwd, cx) {
    this.checked[cwd] = Date.now();
    try {
      // Ref-only reads avoid scanning the worktree or waking its index watch.
      // Two reads: a folder name may itself contain a newline.
      const [r, common] = await both(
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd }),
      );
      if (r.code !== 0 || common.code !== 0) {
        this.git[cwd] = null;
        return;
      }
      // The repo's own .git folder names it; a worktree's top differs from it.
      const top = r.stdout.replace(/\r?\n$/, ""), repo = common.stdout.replace(/\r?\n$/, "");
      const [branch, shallow] = await Promise.all([
        exec("git", ["symbolic-ref", "-q", "--short", "HEAD"], { cwd }).catch(() => null),
        exec("git", ["rev-parse", "--is-shallow-repository"], { cwd }).catch(() => null),
      ]);
      const name = repoName(repo);
      // Older Git rejects the global guard. Never retry an object walk without it.
      const counts = shallow?.code === 0 && shallow.stdout.trim() === "false"
        ? await exec("git", ["--no-lazy-fetch", "rev-list", "--missing=print", "--left-right", "--count", "HEAD...@{upstream}"], { cwd }).catch(() => null)
        : null;
      const pair = counts?.code === 0 && /^(\d+)\t(\d+)\r?\n?$/.exec(counts.stdout);
      const [ahead, behind] = pair ? pair.slice(1).map(Number) : [];
      this.git[cwd] = { name, branch: branch?.code === 0 ? branch.stdout.trim() : branch?.code === 1 ? "(detached)" : null, ahead, behind, repo, linked: repo !== `${top}/.git` };
      this.watch(repo, cx);
    } catch {
      this.git[cwd] ??= null;
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (cx) => {
      let current = pending;
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === repo);
          if (!keys.length) break;
          if (window()?.active) this.refreshGit(keys, cx);
          else keys.forEach(k => { delete this.checked[k]; });
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  menu(w) {
    // A popup is as tall as its items; height is only the most.
    openOverlay({ mod: "menu", kind: "popup", width: 200, height: 260, props: { tab: "space", target: { id: w.id } } });
  }

  // Indent linked worktrees that already follow their checkout in Herdr's order.
  rows(sp, ps) {
    let checkout;
    return sp.map((w, i) => {
      const local = localFolder(w, ps);
      const g = local ? this.git[local] : null;
      const tree = Boolean(g?.linked && g.repo === checkout);
      if (!tree) checkout = g && !g.linked ? g.repo : null;
      return { w, i, g: g ?? (w.branch ? { branch: w.branch } : null), tree };
    });
  }

  // The rows, under a header per machine once one isn't this computer.
  grouped(t, collapsed, rows, styles) {
    const draw = (r) => (collapsed ? this.compact(r, t) : this.row(r, t, styles));
    const machinesByName = new Map(machines().map(m => [m.name, m.layout]));
    // Where the active space's row lands among the children this returns: the list scrolls by its direct
    // children, and machine headers, rail controls and loading rows count too.
    this.activeAt = -1;
    let before = 0;
    const remote = [...new Set([...rows.map(r => r.w.machine), ...machinesByName.keys()].filter(Boolean))].sort();
    const loadingRow = key => h_flex().id(`machine-loading-${key}`).h(28).flex_none().px(collapsed ? 0 : 8).items_center().when(collapsed, el => el.justify_center()).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
    if (!remote.length) {
      if (machinesByName.get(null) === "loading" && !rows.length) return [loadingRow("local")];
      this.activeAt = rows.findIndex(r => r.w.active);
      return rows.map(draw);
    }
    const machineNames = [null, ...remote];
    return machineNames.flatMap((m) => {
      const mine = rows.filter((r) => (r.w.machine ?? null) === m);
      const key = m === null ? "local" : `remote-${m}`;
      const state = machinesByName.get(m);
      const loading = state === "loading";
      const ready = state === "ready" || (m === null && !state);
      const label = machineLabel(m);
      const manage = div().id(`machine-manage-${key}`).flex_none().px(4).rounded(4)
        .tooltip("Open Herdr’s machine settings").cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); run("app.settings", { section: "machines" }); })
        .when(collapsed, el => el.size(26).flex().items_center().justify_center()
          .child(svg("mods/workspace-chrome/settings.svg").size(14)))
        .when(!collapsed, el => el.child("Manage"));
      const folded = this.folded.has(m);
      const icon = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(13).flex_none();
      const badge = div().absolute().right(-3).bottom(-2).size(6).rounded(3).border_1().border_color(t.chrome).bg(ready ? t.ansi2 : t.dim);
      const head = h_flex().id(`machine-${key}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().text_size(12).text_color(t.muted)
        .when(!collapsed, el => el.rounded(6).bg(t.raised).mt(m ? 4 : 0))
        .tooltip([label, state].filter(Boolean).join(" · "))
        .when(collapsed, el => el.mt(4).w(RAIL_CELL).justify_center().rounded(6))
        .cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => {
          // Read the set at click time: two clicks in one frame must not undo each other.
          this.folded.has(m) ? this.folded.delete(m) : this.folded.add(m);
          localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
          cx.notify();
        })
        .when(!collapsed, el => el.child(icon))
        .when(collapsed, el => el.child(div().relative().flex_none().child(icon).when(Boolean(m), el => el.child(badge))))
        .when(!collapsed, el => el.child(div().flex_1().truncate().font_semibold().text_color(ready ? t.accent : t.muted).child(label))
          .when(state === "unavailable", el => el.child(manage))
          .when(ready, el => el.child(div().id(`machine-add-${key}`).flex_none().px(4).rounded(4).hover(s => s.bg(t.hover).text_color(t.foreground))
            .tooltip(`New workspace on ${label}`).on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: m ?? "" }); }).child("+")))
          .child(div().size(6).rounded(3).flex_none().bg(ready ? t.ansi2 : t.dim))
          .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()));
      const empty = h_flex().id(`machine-new-${key}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(7)
        .text_size(12).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => run("space.new", { machine: m ?? "" }))
        .when(collapsed, el => el.w(RAIL_CELL).rounded(6).justify_center().tooltip(`New workspace on ${label}`)
          .child(h_flex().size(18).rounded(5).border_1().border_color(t.dim).items_center().justify_center()
            .child(svg("mods/workspace-chrome/plus.svg").size(10))))
        .when(!collapsed, el => el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New workspace"));
      const cell = collapsed ? railCell : (el) => el;
      const items = [cell(head)];
      if (collapsed && state === "unavailable") items.push(cell(manage));
      const first = folded ? -1 : mine.findIndex(r => r.w.active);
      if (first >= 0) this.activeAt = before + items.length + first;
      if (!folded) {
        if (mine.length) items.push(...mine.map(draw));
        else if (loading) items.push(loadingRow(key));
        else if (ready) items.push(cell(empty));
      }
      before += items.length;
      return items;
    });
  }

  // Only what's unusual, after the name: "herdr \u00b7 spike \u21912 \u21931". The repo or
  // branch goes when the name already says it (a worktree is named after its branch),
  // and master/main go: nearly every space is on one. When the row is full, it
  // and the name both start from their text's width and give way in proportion.
  gitTail(g, tree, name, t) {
    const raw = g.branch ?? "";
    const fullName = name.toLowerCase();
    const emoji = EMOJI.exec(name)?.[0];
    const label = emoji ? name.slice(emoji.length).trim().toLowerCase() : fullName;
    const same = (a) => {
      const text = a.toLowerCase();
      return text === fullName || text === label;
    };
    const branch = same(raw) || raw === "master" || raw === "main" ? "" : raw;
    const repo = tree || !g.name || same(g.name) ? "" : g.name;
    const where = [repo, branch].filter(Boolean).join(" \u00b7 ");
    return h_flex()
      .flex_auto()
      .min_w(where ? SIDE_MIN : 0)
      .gap(5)
      .justify_end()
      .items_center()
      .text_size(11.5)
      .text_color(t.dim)
      .when(Boolean(where), (el) => el.child(div().min_w(0).truncate().child(where)))
      .when(g.ahead > 0, (el) => el.child(div().flex_none().text_color(t["bastion-community-git-ahead"] ?? t.foreground).child(`\u2191${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().flex_none().text_color(t["bastion-community-git-behind"] ?? t.foreground).child(`\u2193${g.behind}`)));
  }

  row({ w, i, g, tree }, t, styles) {
    const on = w.active;
    const fromIndex = this.pressed === null ? -1 : spaces().findIndex(s => s.id === this.pressed);
    const style = styles.get(w.name.trim().toLowerCase());
    const icon = WORKSPACE_ICONS.get(style?.icon) ?? WORKSPACE_ICONS.get("folder");
    return v_flex()
      .relative()
      .id(`space-${w.id}`)
      .px(8)
      .h(rowHeight({ tree }))
      .flex_none()
      .justify_center()
      .rounded(8)
      .when(on, (el) => el.bg(t.selected).child(div().absolute().left(0).top(5).bottom(5).w(3).rounded(1).bg(t.accent)))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .when(this.pressed === w.id && this.over !== w.id, (el) => el.opacity(0.5))
      .when(this.pressed !== null && this.over === w.id && this.pressed !== w.id, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent)
          .when(fromIndex < i, line => line.bottom(0))
          .when(fromIndex > i, line => line.top(0)),
      ))
      .on_mouse_down("left", () => {
        this.pressed = w.id;
        this.over = w.id;
      })
      .on_mouse_move((_e, cx) => {
        const source = spaces().find(s => s.id === this.pressed);
        const over = source && (source.machine ?? null) === (w.machine ?? null) ? w.id : null;
        if (this.pressed !== null && this.over !== over) {
          this.over = over;
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.pressed;
        const over = this.over;
        this.pressed = null;
        this.over = null;
        if (from !== null && over === w.id && from !== w.id) {
          const index = spaces().findIndex(s => s.id === w.id);
          if (index !== -1) run("space.move", { id: from, index: index + 1 });
        } else if (from === w.id) run("space.select", { id: w.id });
        cx.notify();
      })
      .on_mouse_down("right", () => this.menu(w))
      .child(
        h_flex()
          .gap(9)
          .items_center()
          .when(Boolean(tree), el => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)))
          .when(!tree, el => el.child(svg(icon).size(18).flex_none().text_color(workspaceTint(style, t))))
          .child(div().flex_initial().min_w(SIDE_MIN).truncate().text_size(14).text_color(t.foreground).when(on, el => el.font_semibold()).child(w.name))
          .child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1()),
      );
  }

  compact({ w, i }, t) {
    return railCell(h_flex()
      .id(`space-${w.id}`)
      .relative()
      .w(RAIL_CELL)
      .h(26)
      .rounded(6)
      .justify_center()
      .items_center()
      .when(w.active, (el) => el.bg(t.selected))
      .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
      .tooltip(w.name)
      .on_click(() => run("space.select", { id: w.id }))
      .child(div().text_color(w.active ? t.foreground : t.muted).child(String(i + 1)))
      .child(div().absolute().right(5).text_color(tone(t, w.status)).child(glyph(w.status))));
  }

  render() {
    const t = theme();
    const collapsed = narrow();
    const sp = spaces();
    const styles = workspaceStyles(props()?.workspaceStyles);
    const list = this.grouped(t, collapsed, this.rows(sp, panes()), styles);
    // Bring the active space into view when it, or its place in the list, changes; a row already in view stays put.
    const active = sp.find(p => p.active)?.id;
    if (active !== this.revealed || this.activeAt !== this.revealedAt) {
      this.revealed = active;
      this.revealedAt = this.activeAt;
      if (this.activeAt >= 0) this.scroll.scroll_to_item(this.activeAt);
    }
    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
      .child(h_flex().h(31).pl(16).pr(10).items_center().justify_between().text_size(12).font_semibold().text_color(t.accent)
        .when(collapsed, el => el.pl(0).pr(0).justify_center())
        .when(!collapsed, el => el.child("WORKSPACES"))
        .child(div().id("space-new").size(26).flex_none().flex().items_center().justify_center().rounded(6).hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => run("space.new")).child(svg("mods/workspace-chrome/plus.svg").size(14))))
      .child(v_flex().flex_1().min_h(0).px(collapsed ? 0 : 8).pb(14).overflow_y_scrollbar().mode("always").track_scroll(this.scroll)
        // A block above (another mod's) growing, or the window resizing, shrinks this list and can push the active space out.
        .on_size_change((_size, cx) => { if (this.activeAt >= 0) { this.scroll.scroll_to_item(this.activeAt); cx.notify(); } })
        .on_mouse_up("left", (_e, cx) => { this.pressed = null; cx.notify(); })
        .children(list));
  }
}
