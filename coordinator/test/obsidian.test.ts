import { afterEach, beforeEach, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { dress, frontGraph, isShelf, plant, read, register, vaultOf } from "../src/engine/obsidian";

const theme = path.join(import.meta.dir, "..", "media", "vanta");
let home: string;
const at = (...parts: string[]) => path.join(home, ...parts);
const make = (file: string, text = "") => {
  fs.mkdirSync(path.dirname(at(file)), { recursive: true });
  fs.writeFileSync(at(file), text);
};
const json = (file: string) => JSON.parse(fs.readFileSync(at(file), "utf8"));

beforeEach(() => {
  home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "obsidian-")));
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

test("a project never opens the vault of another", () => {
  const vaults = { a: { path: at("work", "app"), ts: 1 }, b: { path: at("notes"), ts: 1 } };
  expect(vaultOf(at("work", "app"), { vaults })).toBe("a");
  expect(vaultOf(at("work", "app", "src"), { vaults })).toBe("a");
  expect(vaultOf(at("work", "app-two"), { vaults })).toBeNull();
  expect(vaultOf(at("work"), { vaults })).toBeNull();
  expect(vaultOf(at("..app"), { vaults: { c: { path: at("x"), ts: 1 } } })).toBeNull();
});

test("a folder of projects is not a project", () => {
  const vaults = { a: { path: at("work", "app"), ts: 1 } };
  for (const shelf of [path.parse(home).root, home, at("Desktop"), at("work")])
    expect(isShelf(shelf, { vaults }, home)).toBe(true);
  for (const project of [at("Desktop", "app"), at("work", "app"), at("work", "other")])
    expect(isShelf(project, { vaults }, home)).toBe(false);
});

test("a new vault has the theme, colours by folder and a first note", async () => {
  make("app/src/main.ts");
  make("app/node_modules/x/readme.md");
  await plant(at("app"), theme);
  expect(json("app/.obsidian/appearance.json").cssTheme).toBe("Vanta");
  expect(fs.existsSync(at("app/.obsidian/themes/Vanta/theme.css"))).toBe(true);
  const groups = json("app/.obsidian/graph.json").colorGroups;
  expect(groups.map((g: { query: string }) => g.query)).toEqual(['path:"src/"']);
  expect(fs.existsSync(at("app/app.md"))).toBe(true);
});

test("notes and settings already there stay as they are", async () => {
  make("app/docs/plan.md", "mine");
  make("app/.obsidian/app.json", "mine");
  await plant(at("app"), theme);
  expect(fs.readdirSync(at("app/.obsidian"))).toEqual(["app.json"]);
  expect(fs.existsSync(at("app/app.md"))).toBe(false);
});

test("git never sees the vault", async () => {
  make("app/readme.md");
  execFileSync("git", ["init", "-q"], { cwd: at("app") });
  await plant(at("app"), theme);
  const status = execFileSync("git", ["status", "--porcelain"], { cwd: at("app") }).toString();
  expect(status).toBe("?? readme.md\n");
});

test("what the repository already hides stays hidden, and twice is once", async () => {
  make("app/readme.md");
  execFileSync("git", ["init", "-q"], { cwd: at("app") });
  make("app/.git/info/exclude", "secret.txt");
  await plant(at("app"), theme);
  fs.rmSync(at("app/.obsidian"), { recursive: true });
  await plant(at("app"), theme);
  expect(fs.readFileSync(at("app/.git/info/exclude"), "utf8")).toBe("secret.txt\n.obsidian/\n");
});

test("the vault wears the editor's theme and keeps its other choices", () => {
  make("app/.obsidian/appearance.json", '{"theme":"obsidian","cssTheme":"Mine","baseFontSize":18}');
  dress(at("app"), true);
  const look = { theme: "moonstone", cssTheme: "Mine", baseFontSize: 18 };
  expect(json("app/.obsidian/appearance.json")).toEqual(look);
  dress(at("app"), false);
  expect(json("app/.obsidian/appearance.json").theme).toBe("obsidian");
});

test("registering keeps every other vault, setting and open window", () => {
  const before = { theme: "x", vaults: { a: { path: at("a"), ts: 1, open: true } } };
  // obsidian forgets a window was open as it closes
  make("obsidian.json", JSON.stringify({ theme: "x", vaults: { a: { path: at("a"), ts: 1 } } }));
  const id = register(at("obsidian.json"), at("b"), before);
  const now = read(at("obsidian.json"));
  expect(id).toMatch(/^[0-9a-f]{16}$/);
  expect(now.theme).toBe("x");
  expect(now.vaults?.a?.open).toBe(true);
  expect(now.vaults?.[id]).toMatchObject({ path: at("b"), open: true });
});

test("the graph comes to the front and the other tabs stay", () => {
  const leaf = (id: string, type: string) => ({ id, type: "leaf", state: { type, state: {} } });
  const tabs = { id: "t", type: "tabs", children: [leaf("n", "markdown")] };
  const space = { main: { id: "m", type: "split", children: [tabs] }, left: { id: "l" } };
  make("app/.obsidian/workspace.json", JSON.stringify(space));
  frontGraph(at("app"));
  frontGraph(at("app"));
  const now = json("app/.obsidian/workspace.json");
  const [group] = now.main.children;
  expect(group.children.map((l: { state: { type: string } }) => l.state.type)).toEqual([
    "markdown",
    "graph",
  ]);
  expect(group.currentTab).toBe(1);
  expect(now.active).toBe(group.children[1].id);
  expect(now.left).toEqual({ id: "l" });
});

test("a linked .obsidian can't lead a write out of the project", async () => {
  make("other/workspace.json", '{"main":{"type":"tabs","children":[]}}');
  fs.mkdirSync(at("app"));
  fs.symlinkSync(at("other"), at("app/.obsidian"), "junction");
  await plant(at("app"), theme);
  frontGraph(at("app"));
  dress(at("app"), true);
  expect(fs.readdirSync(at("other"))).toEqual(["workspace.json"]);
  expect(json("other/workspace.json").main.children).toEqual([]);
});
