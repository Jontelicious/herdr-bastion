# Changelog

## v1.0.0 — pending publication

- Add the Bastion Community layout with Mocha Lavender and Latte themes.
- Add configurable workspace glyphs and colours, machine headings, and two-line agent cards.
- Use Herdr’s Files, Changes, and machine interfaces. The status bar spans the work area without a usage meter.
- Keep automatic Git monitoring local. Remote workspace rows use Herdr’s reported branch.
- Omit Git counts for shallow or incomplete history and Git versions without the fetch guard. Restore Files and Changes only for local workspaces.
- Add installation and removal instructions, the gallery recipe, upstream notices, regression tests, and gallery screenshots (synthetic demonstration agents).
- Latte "Needs you" pills use a dedicated theme-role fill so their text keeps at least 4.5:1 contrast on every card background, including selected rows.
- Machine headings read their fold state at click time so repeated clicks always toggle, in both sidebar widths.
- Ahead/behind counts additionally require Git 2.31+ metadata support; older Git falls back to Herdr's reported branch.
- Verified on Linux Mint 22.3 (Herdr Desktop 0.1.21, Herdr Core 0.1.23, Git 2.43.0). Remote-machine behaviour is not fully verified live.
- Target Herdr Desktop 0.1.21. Publication awaits the owner's approval and the open licensing question in NOTICE.
