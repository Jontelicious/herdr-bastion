# Bastion for Herdr

Bastion Community brings a shield-branded sidebar, semantic workspace icons, and two-line agent cards to Herdr Desktop. It follows the app’s light/dark appearance with Catppuccin Mocha Lavender and Latte.

![Bastion for Herdr, dark Mocha Lavender](preview.png)

| Latte (light) | Compact rail |
| --- | --- |
| ![Bastion for Herdr in Latte](preview-latte.png) | ![Bastion for Herdr compact rail](preview-compact.png) |

The screenshots show synthetic demonstration agents and workspaces, not live AI workloads.

**Compatibility:** Herdr Desktop 0.1.21, verified on Linux Mint 22.3 with Herdr Core 0.1.23 and Git 2.43.0. **Directly observed:** Mocha Lavender and Latte rendering; semantic workspace icons and fallback styling; workspace navigation and reordering; the compact sidebar; the native Files and Changes panels; live non-default Git branch indicators; agent cards with machine-first metadata in working, blocked and idle states; safe omission of synchronization counts on a Git version without the fetch guard; preservation of the personal Herdr environment alongside the installation. **Owner-confirmed interactions:** folding machine and agent groups, pinning, sorting, and the settings, add-machine and palette surfaces. **Offline regression suite:** passes (below). **Untested for v1.0.0:** remote-machine behaviour has not been fully verified live, and installation-removal was not exercised (removal steps are instructions only). No extra runtime dependencies are needed; Git features use the Git already available to Herdr.

## Features

- Shield-branded sidebar with machine sections, independently scrolling Workspaces and Agents lists, and a Settings / Add machine footer.
- Workspaces: 30 px rows with tinted glyphs, an accent stripe on the active row, worktree indentation, and per-machine fold groups that work in the full sidebar and the compact rail.
- Agents: two-line cards with machine-first metadata, priority or grouped sorting, pinning, sub-agent trees, and working / blocked / idle / done states.
- Local Git metadata per workspace: branch, repository name, and ahead/behind counts, fetched only with Git’s fetch guard and refreshed on folder changes.
- Tab bar with program icons and working indicators, optional Files and Changes panels, and a full-width status bar with machine, branch, agent count, and palette shortcut.
- Catppuccin Mocha Lavender (Lavender accent) and Latte themes.

## Requirements

- Herdr Desktop 0.1.21 (tested against Herdr Core 0.1.23).
- Git, optional, for workspace Git metadata. Ahead/behind counts additionally need Git 2.45.0 or newer for `--no-lazy-fetch` and repository/branch metadata needs Git 2.31 or newer for `rev-parse --path-format=absolute`. Older Git falls back to the branch Herdr reports; counts are omitted. The verified runtime environment (Git 2.43.0) demonstrates this fallback: branch indicators show, counts are safely omitted.

## Install

1. Use a local copy of this repository and review `RECIPE.md` and the files below. Find your Herdr app home. On Linux it defaults to `${XDG_CONFIG_HOME:-$HOME/.config}/herdr-app`; `HERDR_APP_HOME` overrides it.
2. Match the directory names in the app home. Copy only `layouts/bastion-community.json`, the two `themes/bastion-community-*.json` files, and the five `mods/bastion-community-*` directories. If any destination exists, stop and inspect it before copying. Keep the existing layout, themes, mods, and key bindings.
3. Use the same `HERDR_APP_HOME` for the CLI and the window. Run these checks from a shell; a failed check stops the loop and the shell reports a nonzero status:

   ```sh
   set -e
   export HERDR_APP_HOME=${HERDR_APP_HOME:-${XDG_CONFIG_HOME:-$HOME/.config}/herdr-app}
   for mod in spaces agents chrome tabs status; do
     herdr-app check "$HERDR_APP_HOME/mods/bastion-community-$mod" || exit "$?"
   done
   ```

4. If all five checks pass, start Herdr Desktop and select **Bastion Community** in Settings → Look, or run `herdr-app do layout.switch '{"name":"bastion-community"}'` against that window. Use Herdr’s theme picker to select Mocha Lavender or Latte explicitly.

## Customize workspace icons and colours

Edit `content.props.workspaceStyles` on the `spaces` block in your installed `layouts/bastion-community.json`. Add or update entries such as:

```json
"workspaceStyles": {
  "Documentation": { "icon": "file-text", "color": "blue" },
  "Home Lab": { "icon": "flask", "color": "teal" }
}
```

Keep the entries you still want. Matching ignores case and surrounding whitespace. Workspace labels are displayed as Herdr reports them. If two keys normalize to the same name, the last entry wins.

- **Icons:** `folder`, `layers`, `file-text`, `flask`, `terminal`, `server`, `git-branch`, `monitor`.
- **Colours:** `lavender`, `blue`, `teal`, `peach`, `green`, `mauve`; colour names ignore case. The light and dark themes supply different shades for these names. Literal hex values are not accepted in `workspaceStyles`.
- Missing or invalid fields fall back independently to the folder glyph and the current theme’s accent. The Agents list uses the same workspace colour for monochrome program icons. Full-colour program icons keep their own colours.

## What it touches

- **Bastion:** The Spaces mod reads local Git metadata and watches local Git directories. Ahead/behind counts use local tracking refs and require non-shallow history plus a Git that accepts `--no-lazy-fetch` and `rev-list --missing=print`. Unsupported flags, missing history or tracking refs, missing objects, and command failures omit counts. Bastion never retries without the fetch guard. Repository and branch metadata additionally needs `rev-parse --path-format=absolute` (Git 2.31 or newer); on older Git the Spaces list falls back to the branch Herdr reports and shows no ahead/behind counts or repository name. Remote rows use branch information reported by Herdr.
  - Workspace names `main` and `master` are intentionally not repeated as branch labels: nearly every workspace sits on one, and the label adds nothing.
  - A repository name that the workspace name already says (a worktree named after its repo) is suppressed for the same reason.
- **Herdr:** Workspace and tab actions, agent focus and pinning, terminal panes, and machine setup are native. Machine controls open Herdr’s Add machine dialog or Machines settings; Herdr may read SSH configuration or contact a machine through its normal workflows. Bastion never removes or re-pairs machines.
- **Built-in Files and Changes:** Bastion remembers open panels for local workspaces only. On remote workspaces, click the panel button on each visit to open it. Herdr’s native panels can list or read files, watch folders, or run filesystem and Git commands through an existing connection. Changes can stage and commit when requested, which can run Git hooks. Native workspace menus can invoke Git worktree actions. These components keep their documented native capabilities.
- Bastion keeps machine folds and local panel choices in each community mod's `localStorage`, which Herdr scopes to one mod and its props. Sort and sidebar width use shared keys, which every mod can read and write; Bastion's keys are prefixed `bastion-community.` so they cannot collide with Herdr's or another layout's. Bastion reads Herdr's `workspace.panels` preference and closes a panel when that preference disables it. Terminal pins and keyboard agent navigation use native Herdr state. Bastion adds no telemetry or network service; Herdr controls its own updates and telemetry.

## Security and privacy

- Bastion’s automatic Git probes run local read-only Git commands on the workspace folders the sidebar shows, always under Git’s fetch guard, and never contact a remote host. See `tests/check-git-guard.sh` for the demonstrated boundary.
- Bastion adds no telemetry and no network service. Herdr Desktop itself controls its own updates and telemetry.
- Herdr mods are trusted executable code, not sandboxed extensions: a mod can run commands and use the network. Review any mod you install, including this one; the source is small and commented.
- The gallery screenshots contain synthetic demonstration agents and workspaces, not live AI workloads, and passed privacy review.

## Known limitations

- Ahead/behind counts are omitted for shallow repositories, when Git lacks the fetch guard, when history or tracking refs are missing, and whenever a guarded command fails. Counts never come from an unguarded walk.
- Remote-machine behaviour has not been fully verified live. Remote workspaces show only the branch Herdr reports, keep no panel state, and machine management is native. Test remote workspaces yourself before relying on them.
- Herdr can omit branch data; those rows show no branch.
- The Git tail gives way to the workspace name when the row is narrow; a long branch and a long name together may truncate.

## Regression tests

The five scripts in `tests/` are dependency-free (Python 3, POSIX shell, Node ≥ 18) and need no Herdr installation. From a copy of this repository:

```sh
python3 tests/check-structure.py    # JSON/SVG validity, references, allowlists, state isolation
python3 tests/check-contrast.py     # WCAG contrast for both themes
sh tests/check-git-guard.sh         # Git fetch-guard boundary (disposable local repos only)
sh tests/check-install-command.sh   # installation check failure propagation
node tests/check-mod-behaviour.mjs  # Git decision tree, slow refresh, panel policy
```

`tests/check-git-guard.sh` creates disposable repositories under the system temporary directory using `file://` transports only; it never contacts a remote host. The behavioural suite runs the real mod sources against a stubbed Herdr API, so it cannot prove live runtime behaviour — that is what the Mint verification above covers.

## Remove

Switch to your previous layout before deleting `layouts/bastion-community.json`, the two `themes/bastion-community-*.json` files, and the five `mods/bastion-community-*` directories you copied. Leave shared Herdr settings and state files in place. If you selected a Bastion theme on another layout, change that layout’s theme before removing its file.

See [RECIPE.md](RECIPE.md) for the layout and acceptance recipe, and [NOTICE](NOTICE) for source and licensing details.

## Project case study

[Engineering case study](https://github.com/Jontelicious/cybersecurity-portfolio/blob/main/projects/herdr-bastion.md) — development decisions, reported regression results, runtime verification and release limitations for v1.0.0.
