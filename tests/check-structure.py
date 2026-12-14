#!/usr/bin/env python3
"""Structural regression checks for the Bastion Community candidate.

Validates JSON and SVG syntax, layout/theme/manifest cross-references, the
workspaceStyles allowlist, bundled assets, and state-isolation conventions.
No dependencies beyond the standard library. Run from the candidate root:

    python3 tests/check-structure.py
"""
import json
import pathlib
import re
import sys
import xml.etree.ElementTree as ET

ROOT = pathlib.Path(__file__).resolve().parent.parent
failures = []


def check(condition, message):
    if not condition:
        failures.append(message)


def load_json(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception as e:
        failures.append(f"{path.name}: invalid JSON ({e})")
        return None


# --- JSON validity ---------------------------------------------------------
layout = load_json(ROOT / "layouts/bastion-community.json")
latte = load_json(ROOT / "themes/bastion-community-latte.json")
mocha = load_json(ROOT / "themes/bastion-community-mocha-lavender.json")
manifests = {}
for mod_dir in sorted((ROOT / "mods").iterdir()):
    if mod_dir.is_dir():
        manifests[mod_dir.name] = load_json(mod_dir / "mod.json")

# --- SVG validity and shield provenance ------------------------------------
shield = ROOT / "mods/bastion-community-chrome/shield.svg"
try:
    svg_root = ET.parse(shield).getroot()
    ns = "{http://www.w3.org/2000/svg}"
    check(svg_root.tag == f"{ns}svg", "shield.svg: root element must be svg")
    paths = svg_root.findall(f"{ns}path")
    check(len(paths) == 2, f"shield.svg: NOTICE records exactly two new SVG paths, found {len(paths)}")
except Exception as e:
    failures.append(f"shield.svg: invalid XML ({e})")

# --- Layout structure ------------------------------------------------------
if layout:
    def ids(node, acc):
        acc.append(node.get("id"))
        for child in node.get("children") or []:
            ids(child, acc)
        return acc

    found = ids(layout, [])
    for required in ["root", "sidebar", "brand", "sidebar-lists", "spaces", "agents",
                     "sidebar-footer", "work", "tabs", "work-body", "main", "panel",
                     "panel-body", "status"]:
        check(required in found, f"layout: missing required block id '{required}'")

    for appearance in ("light", "dark"):
        name = (layout.get("theme") or {}).get(appearance)
        check((ROOT / f"themes/{name}.json").exists(), f"layout: theme '{name}' ({appearance}) has no file")

    blocks = {}
    def mods_of(node, acc):
        content = node.get("content") or {}
        if content.get("mod"):
            acc.append(content["mod"])
        for child in node.get("children") or []:
            mods_of(child, acc)
        return acc

    used_mods = mods_of(layout, [])
    BUILT_IN = {"pane", "files", "changes", "menu", "picker", "machine-add", "new-menu", "peek"}
    for mod in used_mods:
        if mod in BUILT_IN:
            continue  # shipped with Herdr, resolved from the app home
        check((ROOT / "mods" / mod / "mod.json").exists(), f"layout: block references mod '{mod}' with no manifest")
    check("bastion-community-chrome" in used_mods and "files" in used_mods and "changes" in used_mods,
          "layout: brand, built-in Files and Changes blocks expected")

    brand = next((b for b in [layout] if b.get("id") == "brand"), None)
    def find_block(node, bid):
        if node.get("id") == bid:
            return node
        for child in node.get("children") or []:
            got = find_block(child, bid)
            if got:
                return got
        return None
    brand = find_block(layout, "brand")
    if brand:
        props = (brand.get("content") or {}).get("props") or {}
        notice = props.get("attribution", "")
        check("Bastion Community Edition" in notice and "See NOTICE" in notice,
              "layout: brand block must carry the in-file attribution notice")

    spaces_block = find_block(layout, "spaces")
    styles = ((spaces_block or {}).get("content") or {}).get("props", {}).get("workspaceStyles")
    ICONS = {"folder", "layers", "file-text", "flask", "terminal", "server", "git-branch", "monitor"}
    COLOURS = {"lavender", "blue", "teal", "peach", "green", "mauve"}
    check(isinstance(styles, dict) and styles, "layout: spaces block must author workspaceStyles")
    if isinstance(styles, dict):
        for name, style in styles.items():
            check(style.get("icon") in ICONS, f"layout: workspaceStyles['{name}'] icon outside the allowlist")
            check(str(style.get("color", "")).lower() in COLOURS, f"layout: workspaceStyles['{name}'] colour outside the allowlist")

# --- Theme structure -------------------------------------------------------
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
for name, theme in (("latte", latte), ("mocha-lavender", mocha)):
    if not theme:
        continue
    for key in ("background", "foreground", "selection", "colors"):
        check(key in theme, f"theme {name}: missing '{key}'")
    ansi = theme.get("ansi")
    check(isinstance(ansi, list) and len(ansi) == 16 and all(HEX.match(c) for c in ansi),
          f"theme {name}: ansi must be 16 #rrggbb colours")
    colours = theme.get("colors") or {}
    for key, value in colours.items():
        check(bool(HEX.match(str(value))), f"theme {name}: colour role '{key}' is not #rrggbb")
    for role in ("canvas", "chrome", "raised", "hover", "selected", "foreground", "muted", "dim",
                 "accent", "accent_foreground", "idle", "bastion-community-git-ahead",
                 "bastion-community-git-behind"):
        check(role in colours, f"theme {name}: missing role '{role}'")
    for colour in COLOURS:
        check(f"bastion-community-workspace-{colour}" in colours, f"theme {name}: missing workspace tint role '{colour}'")
    # The Latte pill role backs 4.5:1 text over the composited-fill look; Mocha
    # deliberately keeps the derived tint (dark fill, light text).
    if name == "latte":
        check("bastion-community-blocked-pill" in colours, "theme latte: missing the blocked-pill fill role")

# --- Manifests -------------------------------------------------------------
PLACES = {"none", "left", "right", "top", "bottom"}
for mod, manifest in manifests.items():
    if not manifest:
        continue
    check(manifest.get("place") in PLACES, f"{mod}/mod.json: place outside the documented set")
    check(mod == f"bastion-community-{manifest.get('title', '').split()[-1].lower()}",
          f"{mod}/mod.json: title does not name the mod")
    clone = manifest.get("cloned_from")
    check(isinstance(clone, dict) and clone.get("name") and clone.get("version"),
          f"{mod}/mod.json: cloned_from must record the upstream mod and Herdr version")

# --- Bundled and referenced assets -----------------------------------------
refs = set()
for js in ROOT.glob("mods/*/main.js"):
    for m in re.findall(r'\b(?:svg|image)\(\s*(["\'`])([^"\'`]+?)\1', js.read_text(encoding="utf-8")):
        # Template literals build names dynamically: keep the static prefix.
        refs.add(m[1].split("${")[0])
bundled = {str(p.relative_to(ROOT)) for p in (ROOT / "mods").rglob("*.svg")}
for ref in sorted(refs):
    if ref.startswith("mods/bastion-community-chrome/"):
        check(ref in bundled, f"referenced bundled asset missing: {ref}")
    elif ref.endswith("/"):
        check(re.match(r"^(mods/[a-z0-9-]+/|icons/)$", ref) is not None,
              f"asset reference outside the app-home layout: {ref}")
    elif ref.startswith("icons/"):
        check(re.match(r"^icons/[a-z0-9._-]+\.svg$", ref) is not None,
              f"asset reference outside the app-home layout: {ref}")
    else:
        check(re.match(r"^mods/[a-z0-9-]+/[a-z0-9._-]+\.svg$", ref) is not None,
              f"asset reference outside the app-home layout: {ref}")

# --- State isolation -------------------------------------------------------
for js in ROOT.glob("mods/*/main.js"):
    src = js.read_text(encoding="utf-8")
    for key in re.findall(r'\bsetShared\(\s*["\'`]([^"\'`]+)', src):
        check(key.startswith("bastion-community."),
              f"{js.parent.name}: written shared key '{key}' is not namespaced")
    for key in re.findall(r'\bshared\(\s*["\'`]([^"\'`]+)', src):
        check(key.startswith("bastion-community.") or key == "workspace.panels",
              f"{js.parent.name}: read shared key '{key}' is neither namespaced nor Herdr's documented preference")
    check('setShared("workspace.panels"' not in src and 'setShared(\'workspace.panels\'' not in src,
          f"{js.parent.name}: the workspace.panels preference must stay read-only")

# --- Git guard presence ----------------------------------------------------
spaces_js = (ROOT / "mods/bastion-community-spaces/main.js").read_text(encoding="utf-8")
check('"--no-lazy-fetch"' in spaces_js, "spaces: the fetch guard flag is missing")
check('"--missing=print"' in spaces_js, "spaces: the missing-object output guard is missing")
check(re.search(r'is-shallow-repository', spaces_js), "spaces: shallow detection is missing")
check(re.search(r'on_click\((_e, cx) => \{\s*\n\s*// Read the set at click time', spaces_js) or
      re.search(r'on_click\([^)]*\)\s*=>\s*\{[^}]*this\.folded\.has\(m\)', spaces_js, re.S),
      "spaces: machine heading fold must read its state at click time")

if failures:
    print("FAIL")
    for f in failures:
        print(f"  - {f}")
    sys.exit(1)
print(f"OK: structure, JSON/SVG validity, references, allowlists, state isolation ({len(refs)} asset refs checked)")
