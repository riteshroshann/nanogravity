import fs from "node:fs/promises";
import path from "node:path";

/** something a project already knows how to do: build, test, start */
export interface Chore {
  name: string;
  about: string;
  /** the folder it belongs to, relative to the project */
  where: string;
  cwd: string;
  command: string;
  args: string[];
}

/** a name goes to a shell, and a repository chose it */
const SAFE = /^[A-Za-z0-9_][\w:.@/-]{0,80}$/;
const FIRST = ["build", "dev", "start", "test", "check", "lint"];

const read = (file: string): Promise<string> => fs.readFile(file, "utf8").catch(() => "");
const there = (file: string): Promise<boolean> =>
  fs.access(file).then(
    () => true,
    () => false,
  );

/** the recipes that run without being told more, with the comment above each */
export function recipes(justfile: string): { name: string; about: string }[] {
  const found: { name: string; about: string }[] = [];
  let [about, hidden] = ["", false];
  for (const line of justfile.split(/\r?\n/)) {
    const note = line.match(/^#\s*(.*)/);
    if (note) about = note[1] ?? "";
    else if (/^\[.*\]\s*$/.test(line)) hidden ||= line.includes("private");
    else {
      const [, name = "", needs = ""] =
        line.match(
          /^@?([A-Za-z][\w-]*)((?:\s+[^:=\s]+(?:=(?:"[^"]*"|'[^']*'|[^\s:]+))?)*)\s*:(?!=)/,
        ) ?? [];
      // a * or a default can be left out
      const must = needs
        .trim()
        .split(/\s+/)
        .some((n) => n && !n.startsWith("*") && !n.includes("="));
      if (name && !must && !hidden) found.push({ name, about });
      [about, hidden] = ["", false];
    }
  }
  return found;
}

async function inFolder(cwd: string, where: string): Promise<Chore[]> {
  const chore = (name: string, about: string, command: string, ...args: string[]): Chore => ({
    name,
    about,
    where,
    cwd,
    command,
    args,
  });
  const has = (file: string) => there(path.join(cwd, file));
  const all: Chore[] = [];
  for (const file of ["justfile", "Justfile", ".justfile"]) {
    const text = await read(path.join(cwd, file));
    if (!text) continue;
    all.push(...recipes(text).map(({ name, about }) => chore(name, about || "just", "just", name)));
    break;
  }
  try {
    const { scripts } = JSON.parse(await read(path.join(cwd, "package.json"))) as {
      scripts?: Record<string, unknown>;
    };
    const runner =
      (await has("bun.lock")) || (await has("bun.lockb"))
        ? "bun"
        : (await has("pnpm-lock.yaml"))
          ? "pnpm"
          : (await has("yarn.lock"))
            ? "yarn"
            : "npm";
    for (const [name, script] of Object.entries(scripts ?? {}))
      if (typeof script === "string") all.push(chore(name, script, runner, "run", name));
  } catch {
    // no package.json, or one that can't be read
  }
  const targets = (await read(path.join(cwd, "Makefile"))).matchAll(/^([A-Za-z][\w-]*)\s*:(?!=)/gm);
  for (const name of new Set([...targets].map(([, name = ""]) => name)))
    all.push(chore(name, "make", "make", name));
  if (await has("Cargo.toml"))
    for (const name of ["build", "test", "run"]) all.push(chore(name, "cargo", "cargo", name));
  if (await has("go.mod"))
    for (const name of ["build", "test"]) all.push(chore(name, "go", "go", name, "./..."));
  if ((await has("pyproject.toml")) && (await has("tests")))
    all.push(chore("test", "pytest", "uv", "run", "pytest"));
  return all.filter(({ name }) => SAFE.test(name));
}

/** everything a project and the folders right inside it can do, what is used most first */
export async function chores(folder: string): Promise<Chore[]> {
  const inside = await fs.readdir(folder, { withFileTypes: true }).catch(() => []);
  const folders = inside
    .filter(
      (d) => d.isDirectory() && !/^(\.|node_modules$|dist$|build$|target$|vendor$)/.test(d.name),
    )
    .slice(0, 60)
    .map((d) => d.name);
  const all = await Promise.all(
    ["", ...folders].map((name) => inFolder(path.join(folder, name), name)),
  );
  const rank = ({ name }: Chore) => FIRST.indexOf(name) + 1 || FIRST.length + 1;
  return all.flatMap((some) => some.sort((a, b) => rank(a) - rank(b)));
}
