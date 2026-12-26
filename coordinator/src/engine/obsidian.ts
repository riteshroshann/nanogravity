import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readGit } from "./program";
import { writeAtomic } from "./store";

// one project, one vault. obsidian's graph, search and links all stop at the edge of a vault,
// so nothing here has to filter anything

export interface Vault {
  path: string;
  ts: number;
  open?: boolean;
}
export interface Registry {
  vaults?: Record<string, Vault>;
  [setting: string]: unknown;
}

const HEAVY = ["node_modules", "venv", "site-packages", "vendor", "target", "dist", "build"];

// an arc reactor: sky and electric blues, orange and gold against them, then greys
const SHADES = [
  0x38bdf8, 0xff8a1f, 0x2f8dff, 0xffb92e, 0xb4bdc6, 0x1fe5ff, 0xff6418, 0x7c8793, 0x7ddcff,
  0xffe14d,
];

export const read = (file: string): Registry => JSON.parse(fs.readFileSync(file, "utf8"));

/** where a path really leads, or would once it exists */
function real(at: string): string {
  try {
    return fs.realpathSync(at);
  } catch {
    return path.join(fs.realpathSync(path.dirname(at)), path.basename(at));
  }
}

const inside = (parent: string, child: string): boolean => {
  const way = path.relative(parent, child);
  return way === "" || (way.split(path.sep)[0] !== ".." && !path.isAbsolute(way));
};

/** a vault around this folder that holds other projects too: a shelf, or one with repositories in it */
function shared(vault: string, folder: string): boolean {
  if (path.relative(vault, folder) === "") return false;
  if (isShelf(vault, {})) return true;
  for (let at = folder; path.relative(vault, at) !== ""; at = path.dirname(at))
    if (fs.existsSync(path.join(at, ".git"))) return true;
  return false;
}

/** the vault a folder lives in, the closest one if they are nested, and never one it shares */
export function vaultOf(folder: string, { vaults = {} }: Registry): string | null {
  const around = Object.entries(vaults).filter(
    ([, vault]) => inside(vault.path, folder) && !shared(vault.path, folder),
  );
  around.sort(([, a], [, b]) => b.path.length - a.path.length);
  return around[0]?.[0] ?? null;
}

/** a folder of projects, not a project: as one vault it would mix them all */
export function isShelf(folder: string, { vaults = {} }: Registry, home = os.homedir()): boolean {
  const shelves = [home, ...["Desktop", "Documents", "Downloads"].map((n) => path.join(home, n))];
  return [...shelves, ...Object.values(vaults).map((vault) => vault.path)].some((place) =>
    shelves.includes(place) ? inside(folder, place) : folder !== place && inside(folder, place),
  );
}

export const projectsIn = (folder: string): string[] =>
  fs
    .readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => entry.name);

function hasNotes(folder: string, depth = 4): boolean {
  const entries = fs.readdirSync(folder, { withFileTypes: true });
  if (entries.some((entry) => entry.isFile() && entry.name.endsWith(".md"))) return true;
  return (
    depth > 0 &&
    entries.some(
      (entry) =>
        entry.isDirectory() &&
        !entry.name.startsWith(".") &&
        !HEAVY.includes(entry.name) &&
        hasNotes(path.join(folder, entry.name), depth - 1),
    )
  );
}

/** makes a folder a vault: the theme, a graph coloured by folder, and a first note if it has none */
export async function plant(folder: string, theme: string): Promise<void> {
  const config = path.join(folder, ".obsidian");
  if (fs.lstatSync(config, { throwIfNoEntry: false })) return; // someone's own setup stays as it is
  const noted = hasNotes(folder);
  const colorGroups = projectsIn(folder)
    .filter((name) => !HEAVY.includes(name) && !name.includes('"'))
    .map((name, i) => ({
      query: `path:"${name}/"`,
      color: { a: 1, rgb: SHADES[i % SHADES.length] },
    }));
  const files = {
    "app.json": {
      alwaysUpdateLinks: true,
      userIgnoreFilters: [`/(^|\\/)(${HEAVY.join("|")})\\//`],
    },
    "appearance.json": { cssTheme: "Vanta" },
    "graph.json": { close: true, showOrphans: true, hideUnresolved: true, colorGroups },
  };
  fs.mkdirSync(config);
  for (const [name, value] of Object.entries(files))
    fs.writeFileSync(path.join(config, name), JSON.stringify(value, null, 2));
  fs.cpSync(theme, path.join(config, "themes", "Vanta"), { recursive: true });
  if (!noted) {
    const note = path.join(folder, `${path.basename(folder)}.md`);
    // a link of that name would be written through
    if (!fs.lstatSync(note, { throwIfNoEntry: false }))
      fs.writeFileSync(
        note,
        "Notes on this project start here. Link one with [[ and the graph grows.\n",
      );
  }
  await hide(folder);
}

/** black or white, to match the editor. an open vault notices and changes on the spot */
export function dress(folder: string, light: boolean): void {
  const file = path.join(folder, ".obsidian", "appearance.json");
  if (!inside(real(folder), real(file))) return;
  let look: Record<string, unknown> = {};
  try {
    look = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    // no choices made yet
  }
  const theme = light ? "moonstone" : "obsidian";
  if (look.theme !== theme) writeAtomic(file, JSON.stringify({ ...look, theme }, null, 2));
}

/** keeps .obsidian out of commits through git's private exclude file, so the project never sees it */
async function hide(folder: string): Promise<void> {
  const args = ["rev-parse", "--path-format=absolute", "--git-path", "info/exclude"];
  const file = (await readGit(folder, args).catch(() => "")).trim();
  if (!file) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // a repository could make this a link to a file somewhere else
  if (real(file) !== path.join(real(path.dirname(file)), "exclude")) return;
  const open = fs.openSync(file, "a+");
  try {
    const now = fs.readFileSync(open, "utf8");
    if (now.split(/\r?\n/).includes(".obsidian/")) return;
    fs.writeSync(open, `${now && !now.endsWith("\n") ? "\n" : ""}.obsidian/\n`);
  } finally {
    fs.closeSync(open);
  }
}

/** tells obsidian about a new vault. it must be closed, as it writes this file from memory */
export function register(file: string, folder: string, before: Registry): string {
  const id = randomBytes(8).toString("hex");
  // before, not now: closing a window also forgets that it was open
  const vaults = { ...before.vaults, [id]: { path: folder, ts: Date.now(), open: true } };
  writeAtomic(file, JSON.stringify({ ...read(file), vaults }));
  return id;
}

interface Pane {
  id?: string;
  type?: string;
  children?: Pane[];
  currentTab?: number;
  state?: { type?: string; state?: unknown; icon?: string; title?: string };
}

const tabsIn = (pane: Pane): Pane[] =>
  pane.type === "tabs" ? [pane] : (pane.children ?? []).flatMap(tabsIn);

/** puts the graph in front for the next time a closed vault opens */
export function frontGraph(folder: string): void {
  const file = path.join(folder, ".obsidian", "workspace.json");
  const id = () => randomBytes(8).toString("hex");
  if (!inside(real(folder), real(file))) return;
  let space: { main?: Pane; active?: string };
  try {
    space = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    // a new vault, so it has no layout yet
    space = { main: { id: id(), type: "split", children: [{ id: id(), type: "tabs" }] } };
  }
  const groups = tabsIn(space.main ?? {});
  const isGraph = (leaf: Pane) => leaf.state?.type === "graph";
  const group = groups.find((tabs) => tabs.children?.some(isGraph)) ?? groups[0];
  if (!group) return;
  group.children ??= [];
  if (!group.children.some(isGraph))
    group.children.push({ id: id(), type: "leaf", state: { type: "graph", state: {} } });
  group.currentTab = group.children.findIndex(isGraph);
  space.active = group.children[group.currentTab]?.id;
  writeAtomic(file, JSON.stringify(space, null, 2));
}
