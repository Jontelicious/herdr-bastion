// Behavioural regression checks for the Bastion Community mods, run outside
// Herdr against stubbed "herdr"/"gpui-kit"/"gpui-base" modules.
//
// Covers:
//   - Spaces.check(): the ahead/behind decision tree (shallow, old Git,
//     failed walk, malformed output, non-repo) and the fetch guard;
//   - Spaces.due(): negative (non-repo) detection results re-enter the slow
//     refresh, so externally initialized repos eventually appear;
//   - Tabs.syncPanel(): local-only panel restoration, reconciliation when the
//     workspace.panels preference disables an open panel, remote panels
//     opened only by an explicit click and never restored or persisted.
//
// Run: node tests/check-mod-behaviour.mjs
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import url from "node:url";

const ROOT = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), "..");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "bastion-modtest-"));

// -- module stubs -----------------------------------------------------------
const nm = path.join(scratch, "node_modules");
for (const name of ["gpui-kit", "gpui-base", "herdr"]) {
  fs.mkdirSync(path.join(nm, name), { recursive: true });
  fs.writeFileSync(path.join(nm, name, "package.json"), JSON.stringify({ name, type: "module", main: "index.js" }));
}

// Chainable stand-in for every element builder: any method returns itself.
const el = () => {
  const fn = function () { return proxy; };
  const proxy = new Proxy(fn, {
    get: (_t, p) => (p === Symbol.toPrimitive ? () => "el" : (..._a) => proxy),
    apply: () => proxy,
  });
  return proxy;
};

fs.writeFileSync(path.join(nm, "gpui-kit", "index.js"), `const el = ${el.toString()};
export class View {}
export const div = () => el();
export const svg = () => el();
export const image = () => el();
`);
fs.writeFileSync(path.join(nm, "gpui-base", "index.js"), `
export const v_flex = () => el();
export const h_flex = () => el();
export const ScrollHandle = { new: () => ({}) };
`);

// The herdr API: mutable state the tests drive.
fs.writeFileSync(path.join(nm, "herdr", "index.js"), `
const state = {
  spaces: [], panes: [], machines: [], agents: [], terminals: [],
  focused: null, theme: {}, props: null,
  window: { active: true, platform: "linux" },
  layoutTree: null, shared: new Map(), runs: [],
  checking: false,
  execHandler: () => ({ code: 1, stdout: "", stderr: "" }),
};
export const spaces = () => state.spaces;
export const machines = () => state.machines;
export const panes = () => state.panes;
export const agents = () => state.agents;
export const terminals = () => state.terminals;
export const focused = () => state.focused;
export const theme = () => state.theme;
export const props = () => state.props;
export const window = () => state.window;
export const layout = () => state.layoutTree;
export const settings = () => ({ zoom: 1 });
export const checking = () => state.checking;
export const shared = (k) => state.shared.get(k);
export const setShared = (k, v) => { state.shared.set(k, v); };
export const run = (cmd, args) => { state.runs.push([cmd, args]); };
export const openOverlay = (o) => { state.runs.push(["openOverlay", o]); };
export const closeOverlay = (o) => { state.runs.push(["closeOverlay", o]); };
export const setAgentOrder = (a) => { state.runs.push(["setAgentOrder", a]); };
export const watchFolder = () => new Promise(() => {});
export const exec = async (cmd, args, opts) => {
  state.execCalls.push([cmd, args, opts]);
  return state.execHandler(cmd, args, opts);
};
state.execCalls = [];
export const __state = state;
`);

// The mods read the localStorage global; provide it before importing them.
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
};

// Copy the candidate's real mod sources into the scratch tree.
for (const mod of ["bastion-community-spaces", "bastion-community-tabs"]) {
  fs.mkdirSync(path.join(scratch, mod), { recursive: true });
  fs.copyFileSync(path.join(ROOT, "mods", mod, "main.js"), path.join(scratch, mod, "main.js"));
}
fs.writeFileSync(path.join(scratch, "package.json"), JSON.stringify({ type: "module" }));

const { default: Spaces } = await import(path.join(scratch, "bastion-community-spaces", "main.js"));
const { default: Tabs } = await import(path.join(scratch, "bastion-community-tabs", "main.js"));
const herdr = await import(path.join(nm, "herdr", "index.js"));
const state = herdr.__state;

let failures = 0;
const ok = (m) => console.log(`  ok: ${m}`);
const bad = (m) => { console.log(`  FAIL: ${m}`); failures++; };
const check = (cond, m) => (cond ? ok(m) : bad(m));
const freshCx = () => ({ timer: { every() {} }, spawn() {}, notify() {} });

// -- Spaces: the ahead/behind decision tree ---------------------------------
console.log("== Spaces.check(): git decision tree");
const execReply = (byArgs) => (cmd, args) => {
  const key = args.join(" ");
  for (const [pattern, reply] of byArgs) {
    if (key.includes(pattern)) return typeof reply === "function" ? reply() : reply;
  }
  return { code: 1, stdout: "", stderr: "" };
};

async function checkScenario(byArgs, cwd = "/w/space") {
  const s = new Spaces();
  s.init({}, freshCx());
  state.execCalls.length = 0;
  state.execHandler = execReply(byArgs);
  await s.check(cwd, freshCx());
  return { s, calls: state.execCalls.map((c) => c[1].join(" ")) };
}

{
  const { s, calls } = await checkScenario([
    ["--show-toplevel", { code: 0, stdout: "/w/space\n" }],
    ["--git-common-dir", { code: 0, stdout: "/w/space/.git\n" }],
    ["symbolic-ref", { code: 0, stdout: "feature\n" }],
    ["is-shallow-repository", { code: 0, stdout: "false\n" }],
    ["rev-list", { code: 0, stdout: "2\t3\n" }],
  ]);
  const g = s.git["/w/space"];
  check(g && g.branch === "feature" && g.ahead === 2 && g.behind === 3 && g.repo === "/w/space/.git",
    "healthy repo: branch, ahead and behind parsed");
  check(calls.some((c) => c.startsWith("--no-lazy-fetch rev-list --missing=print")),
    "the walk runs only under --no-lazy-fetch --missing=print");
}

{
  const { s, calls } = await checkScenario([
    ["--show-toplevel", { code: 0, stdout: "/w/space\n" }],
    ["--git-common-dir", { code: 0, stdout: "/w/space/.git\n" }],
    ["is-shallow-repository", { code: 0, stdout: "true\n" }],
  ]);
  const g = s.git["/w/space"];
  check(g && g.ahead === undefined && g.behind === undefined, "shallow repo: counts omitted");
  check(!calls.some((c) => c.includes("--no-lazy-fetch")), "shallow repo: no object walk is attempted");
}

{
  // Old Git: is-shallow-repository unknown -> the probe fails (caught) -> counts omitted.
  const { s, calls } = await checkScenario([
    ["--show-toplevel", { code: 0, stdout: "/w/space\n" }],
    ["--git-common-dir", { code: 0, stdout: "/w/space/.git\n" }],
    ["is-shallow-repository", () => { throw new Error("unknown option"); }],
  ]);
  check(s.git["/w/space"] && s.git["/w/space"].ahead === undefined,
    "Git without is-shallow-repository: counts omitted");
  check(!calls.some((c) => c.includes("--no-lazy-fetch")), "old Git: no object walk is attempted");
}

{
  const { s } = await checkScenario([
    ["--show-toplevel", { code: 0, stdout: "/w/space\n" }],
    ["--git-common-dir", { code: 0, stdout: "/w/space/.git\n" }],
    ["is-shallow-repository", { code: 0, stdout: "false\n" }],
    ["rev-list", { code: 128, stdout: "", stderr: "fatal: bad object" }],
  ]);
  check(s.git["/w/space"].ahead === undefined && s.git["/w/space"].behind === undefined,
    "failed guarded walk: counts omitted");
}

{
  const { s } = await checkScenario([
    ["--show-toplevel", { code: 0, stdout: "/w/space\n" }],
    ["--git-common-dir", { code: 0, stdout: "/w/space/.git\n" }],
    ["is-shallow-repository", { code: 0, stdout: "false\n" }],
    // --missing=print output mixed into stdout must not parse as counts.
    ["rev-list", { code: 0, stdout: "?1234abcd 1\t2\n" }],
  ]);
  check(s.git["/w/space"].ahead === undefined, "missing-object output: counts omitted");
}

{
  const { s } = await checkScenario([
    ["--show-toplevel", { code: 1, stdout: "fatal: not a git repository\n" }],
    ["--git-common-dir", { code: 1, stdout: "fatal: not a git repository\n" }],
  ]);
  check(s.git["/w/space"] === null, "non-repo: stored as a negative result");
  check(typeof s.checked["/w/space"] === "number", "non-repo: timestamped for the slow refresh");
}

// -- Spaces.due(): negative results re-enter the slow refresh ---------------
console.log("== Spaces.due(): slow refresh includes negative detections");
{
  const s = new Spaces();
  s.init({}, freshCx());
  const now = Date.now();
  s.git = Object.assign(Object.create(null), {
    "/a": { repo: "/a/.git", branch: "main", ahead: 0, behind: 0 },
    "/b": null,
  });
  s.checked = Object.assign(Object.create(null), { "/a": now - 61000, "/b": now - 61000 });
  s.at = {}; s.busy = {}; s.watching = new Map();
  const sp = [{ id: "s1", folder: "/a" }, { id: "s2", folder: "/b" }, { id: "s3", folder: "/c" }];
  const due = s.due(now, sp, []);
  check(due.has("/a"), "known repo rechecked after the slow period");
  check(due.has("/b"), "negative (non-repo) detection rechecked after the slow period");
  check(due.has("/c"), "never-probed folder checked at once");
  s.checked["/a"] = now - 1000; s.checked["/b"] = now - 1000; s.git["/c"] = null; s.checked["/c"] = now - 1000;
  const quiet = s.due(now + 1000, sp, []);
  check(quiet.size === 0, "fresh results are not rechecked early");
}

// -- Tabs.syncPanel(): panel policy -----------------------------------------
console.log("== Tabs.syncPanel(): local restore, preference reconciliation, remote boundary");
const panelTree = (hidden, active) => ({
  id: "root",
  children: [{ id: "panel", hidden, children: [{ id: "panel-body", active }] }],
});

function newTabs(storedPanels) {
  store.clear();
  store.set("panels", JSON.stringify(storedPanels ?? {}));
  state.runs.length = 0;
  const t = new Tabs();
  t.init();
  return t;
}
const runs = () => state.runs.map((r) => r[0]);
const lastCommands = () => state.runs.filter((r) => ["layout.select", "layout.show", "layout.hide"].includes(r[0])).map((r) => r[0] + ":" + JSON.stringify(r[1]));

{
  const t = newTabs({ s1: "files" });
  state.layoutTree = panelTree(false, "files");
  state.shared.set("workspace.panels", ["files", "changes"]);
  t.syncPanel({ id: "s1" }, state.layoutTree.children[0], state.layoutTree.children[0].children[0], ["files", "changes"]);
  check(runs().filter((r) => r[0].startsWith("layout.")).length === 0,
    "local workspace: stored open panel already correct, no commands");
}

{
  const t = newTabs({ s1: "changes" });
  state.layoutTree = panelTree(true, null);
  t.syncPanel({ id: "s1" }, state.layoutTree.children[0], state.layoutTree.children[0].children[0], ["files", "changes"]);
  check(lastCommands().includes('layout.select:{"stack":"panel-body","child":"changes"}') &&
        lastCommands().includes('layout.show:{"id":"panel"}'),
    "local workspace: remembered panel restored after reload");
}

{
  // Preference disables "files" while it is open: reconciled closed, not just hidden from the toolbar.
  const t = newTabs({ s1: "files" });
  state.layoutTree = panelTree(false, "files");
  const panel = state.layoutTree.children[0], body = panel.children[0];
  t.syncPanel({ id: "s1" }, panel, body, ["files", "changes"]);
  state.runs.length = 0;
  state.shared.set("workspace.panels", ["changes"]);
  t.syncPanel({ id: "s1" }, panel, body, ["changes"]);
  check(lastCommands().includes('layout.hide:{"id":"panel"}'),
    "disabled panel preference closes the open panel");
  // Herdr applies the hide; the next render persists the reconciled choice.
  panel.hidden = true; body.active = null;
  t.syncPanel({ id: "s1" }, panel, body, ["changes"]);
  const saved = JSON.parse(store.get("panels"));
  check(saved.s1 === null, "closed panel choice is persisted as closed");
}

{
  // Switch from a local workspace with an open panel to a remote one: closed, never restored.
  const t = newTabs({ s1: "files" });
  state.layoutTree = panelTree(false, "files");
  t.syncPanel({ id: "s1" }, state.layoutTree.children[0], state.layoutTree.children[0].children[0], ["files", "changes"]);
  state.runs.length = 0;
  t.syncPanel({ id: "s2", machine: "vps" }, state.layoutTree.children[0], state.layoutTree.children[0].children[0], ["files", "changes"]);
  check(lastCommands().includes('layout.hide:{"id":"panel"}'), "remote workspace: inherited panel is closed");
  check(!runs().some((r) => r[0] === "layout.select"), "remote workspace: no panel restored automatically");
}

{
  // Remote panel stays open only after an explicit click, and is never persisted.
  const t = newTabs({});
  state.layoutTree = panelTree(false, "files");
  const panel = state.layoutTree.children[0], body = panel.children[0];
  t.syncPanel({ id: "s2", machine: "vps" }, panel, body, ["files", "changes"]);
  state.runs.length = 0;
  t.remotePanel = "files"; // what the Files button's click sets before setPanel
  t.syncPanel({ id: "s2", machine: "vps" }, panel, body, ["files", "changes"]);
  check(!runs().some((r) => r[0] === "layout.hide"), "remote workspace: explicitly opened panel stays open");
  check(!("s2" in JSON.parse(store.get("panels"))), "remote panel choice is not persisted");
  // A later render without the click closes it again once the settle window is past.
  t.remotePanel = null;
  if (t.pending) t.pending.until = 0;
  t.syncPanel({ id: "s2", machine: "vps" }, panel, body, ["files", "changes"]);
  check(lastCommands().includes('layout.hide:{"id":"panel"}'), "remote workspace: panel closes without the explicit click");
}

// -- cleanup ----------------------------------------------------------------
fs.rmSync(scratch, { recursive: true, force: true });
if (failures) {
  console.log("FAIL");
  process.exit(1);
}
console.log("OK: mod behaviour (git decision tree, slow refresh, panel policy)");
