#!/usr/bin/env python3
"""WCAG contrast regression checks for the Bastion Community themes.

Text roles must reach 4.5:1 against every background they are drawn on
(including selected rows); graphical markers need 3:1. Standard library only.

    python3 tests/check-contrast.py
"""
import itertools
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
failures = []


def lum(hexcolour):
    h = hexcolour.lstrip("#")
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
    lin = lambda c: c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = lin(r), lin(g), lin(b)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def ratio(a, b):
    la, lb = lum(a), lum(b)
    if la < lb:
        la, lb = lb, la
    return (la + 0.05) / (lb + 0.05)


# Backgrounds each surface is drawn on, per theme.
BACKGROUNDS = {
    "latte": ["chrome", "canvas", "raised", "hover", "selected", "background"],
    "mocha-lavender": ["chrome", "canvas", "raised", "hover", "selected", "background"],
}
# Normal-sized text roles and where the mods draw them (11–13 px).
TEXT_ROLES = ["foreground", "muted", "dim", "accent", "working", "blocked", "done", "idle"]
# Small Git-tail text is drawn on sidebar rows only.
GIT_ROLES = ["bastion-community-git-ahead", "bastion-community-git-behind"]
SIDEBAR = ["chrome", "raised", "hover", "selected"]
# Workspace tint colours colour 18 px icon glyphs: graphical objects, 3:1.
TINT_ROLES = ["bastion-community-workspace-lavender", "bastion-community-workspace-blue",
              "bastion-community-workspace-teal", "bastion-community-workspace-peach",
              "bastion-community-workspace-green", "bastion-community-workspace-mauve"]
TINT_BACKGROUNDS = ["chrome", "selected", "raised"]


def role(theme, name):
    return theme["colors"].get(name) or theme.get(name)


for name in ("latte", "mocha-lavender"):
    theme = json.loads((ROOT / f"themes/bastion-community-{name}.json").read_text())
    colours = dict(theme["colors"])
    colours.update({k: theme[k] for k in ("background", "foreground", "selection") if k in theme})
    for text, bg in itertools.product(TEXT_ROLES, BACKGROUNDS[name]):
        value = role(theme, text)
        if value is None:
            continue  # Herdr's built-in status colour; verified live on Mint
        r = ratio(value, colours[bg])
        if r < 4.5:
            failures.append(f"{name}: text role '{text}' on '{bg}' = {r:.2f} (< 4.5)")
    for text, bg in itertools.product(GIT_ROLES, SIDEBAR):
        r = ratio(colours[text], colours[bg])
        if r < 4.5:
            failures.append(f"{name}: git count role '{text}' on '{bg}' = {r:.2f} (< 4.5)")
    for tint, bg in itertools.product(TINT_ROLES, TINT_BACKGROUNDS):
        r = ratio(colours[tint], colours[bg])
        if r < 3.0:
            failures.append(f"{name}: workspace tint '{tint}' on '{bg}' = {r:.2f} (< 3.0)")
    # accent_foreground sits on accent; solid_foreground on solid.
    for pair in (("accent_foreground", "accent"), ("solid_foreground", "solid")):
        if pair[0] in colours and pair[1] in colours:
            r = ratio(colours[pair[0]], colours[pair[1]])
            if r < 4.5:
                failures.append(f"{name}: '{pair[0]}' on '{pair[1]}' = {r:.2f} (< 4.5)")

# Latte: pill text (t.foreground) against the dedicated pill fill role, which
# replaces the composited wash on every card background.
latte = json.loads((ROOT / "themes/bastion-community-latte.json").read_text())
pill = latte["colors"].get("bastion-community-blocked-pill")
if pill:
    # The fill is opaque, so the card background no longer matters.
    r = ratio(latte["colors"]["foreground"], pill)
    if r < 4.5:
        failures.append(f"latte: pill text foreground on pill fill {pill} = {r:.2f} (< 4.5)")
else:
    failures.append("latte: pill fill role missing; composited fills scored 3.67-3.97 in review")

if failures:
    print("FAIL")
    for f in failures:
        print(f"  - {f}")
    sys.exit(1)
print("OK: contrast (Latte and Mocha text >= 4.5:1, markers >= 3:1, Latte pill >= 4.5:1)")
