# Bastion for Herdr

A Catppuccin window with a shield and a Lavender brand header, distinct machine sections, bright workspace names, and compact two-line agent cards. The terminal occupies most of the window, with a Files or Changes panel available on the right.

![Bastion for Herdr](preview.png)

## What you see

- **Left:** a 300 px resizable sidebar. A 46 px brand row holds the shield, **BASTION**, a workspace picker, and the sidebar toggle. Below are independently scrolling Workspaces and Agents lists. When remote machines are present, Workspaces has separate machine headings. A 69 px footer contains Settings and Add machine.
- **Workspaces:** 30 px rows with an 18 px tinted glyph and a bright label. The active row has a selection fill and a 3 px accent stripe. Local worktrees already following their checkout are indented. The compact rail shows numbered entries.
- **Agents:** 46 px cards with the workspace or agent detail on line one. Line two starts with the machine name, then shows tab detail or program. The local label is **This computer**. A program icon, status mark, and hover actions flank the text.
- **Right:** a 46 px tab bar, a terminal area with 8 px padding between blocks and 30 px pane headers, and a 28 px full-width status bar. The optional right panel starts hidden and opens at 368 px. The status bar shows the current machine, reported branch, agent count, and command palette hint.
- **Colour:** Mocha uses `#11111b` canvas, `#181825` sidebar, `#1e1e2e` terminal background, `#cdd6f4` foreground, and `#b4befe` accent. Latte uses `#dce0e8`, `#e6e9ef`, `#eff1f5`, `#4c4f69`, and `#6821b0` respectively.

## How it behaves

- Click a workspace to switch; right-click for the native workspace menu. Drag within its machine group to reorder. Machine headings fold their groups in both widths. A ready machine offers New workspace. Unavailable machines have a separate Manage control that opens native settings. The compact rail still selects workspaces and shows a status dot for blocked or done.
- Click an agent to focus its pane. Hover for the pin toggle. Pinned agents stay at the top. The sort menu switches between priority and grouping by workspace. Group headers and helper chevrons fold their lists; clicking a helper focuses its pane or opens a native peek.
- Working shows a spinner. Blocked shows **Needs you** or `!` in a compact card. Done is a filled dot; idle is a hollow ring. The priority order is blocked, done, working, idle. A helper can raise its parent’s priority; a helper’s done status does not make the parent done.
- Tabs select, rename on double-click, reorder by drag, and open the native menu on right-click. Files and Changes remember the selection for local workspaces. In a remote workspace, open either panel by clicking its button on each visit. Disabling a panel in Herdr’s preference closes it. The status bar opens the palette and shows its current global shortcut. Native key bindings still apply.

## Built from

- `layouts/bastion-community.json`: `root` row with `sidebar` and `work` columns. The sidebar has `brand`, `sidebar-lists` (`spaces`, `agents`), and `sidebar-footer`. The work column contains `tabs`, `work-body` (`main` active tab and `panel` with `panel-body` stack), then `status`.
- `bastion-community-spaces`: reads `props().workspaceStyles` and Herdr’s `spaces()`, `panes()`, and `machines()`. Calls `space.select`, `space.move`, and `space.new` on interaction. Uses `exec("git", ...)` and `watchFolder()` for local repositories only.
- `bastion-community-agents`: reads the same Styles object through the Spaces block’s `content.props` in `layout()`. Uses `agents()`, `terminals()`, `panes()`, `focused()`, `spaces()`, and `setAgentOrder()`. Calls `pane.focus`, `terminal.pin`, and `terminal.peek`; opens a copy of itself with `sortMenu: true` for sorting.
- `bastion-community-chrome`: mounts twice; `footer: true` draws the two footer buttons. Uses a bundled original shield and shipped Herdr glyphs. Calls `app.settings`, `mod.open`, and `layout.resize`.
- `bastion-community-tabs`: uses stock `new-menu` and `menu` overlays and native tab, panel, and window commands. Reads Herdr’s `workspace.panels` preference. `bastion-community-status` reads spaces, agents, and keys and calls `app.palette`.
- Built-in `pane`, `files`, `changes`, `menu`, `picker`, `machine-add`, `new-menu`, and `peek` handle native interactions. See the README for their inherited local and remote command and file access.

## Watch out

- Desktop 0.1.21 serializes block props in `layout()`. Keep the `spaces` block ID and the layout’s `sidebar`, `panel`, and `panel-body` IDs. Do not copy the styles into a second block.
- Keep icon names in the documented allowlist. Colour names resolve through namespaced theme roles. A theme without those roles uses its own accent. The workspace label always uses the foreground colour.
- Herdr can omit branch data. Remote rows show the reported branch only. Bastion's automatic Git probes are local. Ahead/behind counts require non-shallow history and a successful fetch-guarded object walk with no missing objects. Repository and branch metadata needs `rev-parse --path-format=absolute` (Git 2.31 or newer); older Git shows only Herdr's reported branch. The slow refresh also rechecks folders that were not repositories. The sidebar never changes worktree order on its own.
- Herdr must lay out the mod to exercise deferred rendering, pointer gestures, and narrow widths. A passing `herdr-app check` alone does not prove those behaviors.

## Done when

- Verified on Linux Mint 22.3, Herdr Desktop 0.1.21 with Herdr Core 0.1.23 and Git 2.43.0: all five mods pass `herdr-app check`; switching into and out of Bastion shows no layout or mod errors in `herdr-app status`. (Directly observed.)
- Mocha and Latte render readable labels, distinct badges, legible agent metadata, and the correct defaults and fallbacks; the collapse, re-expand, and narrow-window checks are done (see the gallery screenshots). (Directly observed.)
- A disposable local Git repository shows its branch and tracking counts when available; shallow or unsupported Git leaves counts blank (observed on Git 2.43.0, which lacks the fetch guard). Refresh leaves workspaces in their existing order. (Directly observed.)
- Selecting and dragging workspaces, cycling and focusing agents, pinning and unpinning, switching sort modes, folding groups and helpers, and each agent status; settings, add-machine, and palette open the correct native surfaces. (Owner-confirmed interaction tests.)
- The offline regression suite passes (`tests/`, run without Herdr). It covers the Git fetch-guard boundary, the panel policy, and the install-check failure propagation; it cannot prove live runtime behaviour.
- The package installs alongside existing layouts without disturbing the personal Herdr environment (directly observed). Removal was not exercised; the removal steps are instructions only. Remote-machine behaviour, including the remote-panel rules, is not verified live for v1.0.0; the panel policy is covered offline by `tests/check-mod-behaviour.mjs`.
- The gallery screenshots (`preview.png`, `preview-latte.png`, `preview-compact.png`) passed visual, privacy, and transfer-integrity review; they show synthetic demonstration agents, not live AI workloads.
- Still open before publication: comprehensive remote runtime compatibility is unverified for v1.0.0, and the Apache-2.0 section 4(b) attribution question for JSON themes and manifests (see NOTICE).
