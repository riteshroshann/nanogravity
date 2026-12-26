import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { isShelf } from "../engine/obsidian";
import { program } from "../engine/program";
import { writeAtomic } from "../engine/store";
import type { Event, ProjectFile } from "./types";

const STAT = { throwIfNoEntry: false } as const;
const SCRATCH = "00000000-0000-4000-8000-000000000000";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const key = (folder: string): string => {
  const full = path.resolve(folder);
  return process.platform === "win32" ? full.toLowerCase() : full;
};

export const inside = (folder: string, file: string): boolean => {
  const relative = path.relative(key(folder), key(file));
  return !relative.startsWith("..") && !path.isAbsolute(relative);
};

/** a path on another machine, or one that skips the usual rules, such as \\?\ */
export const remote = (file: string): boolean => /^[\\/]([\\/]|\?\?[\\/])/.test(file);

/** nothing kept is larger; more is a file made to fill the memory */
const MAX_OBJECT = 64_000_000;

const TEMP = [os.tmpdir(), path.join(process.env.SystemRoot ?? os.tmpdir(), "TEMP")];
export const temporary = (at: string): boolean => TEMP.some((folder) => inside(folder, at));

const readText = (file: string): string => {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

/** the same place on the disk, whatever links or short names lead there */
const same = (one: string, two: string): boolean =>
  fs.existsSync(one) &&
  fs.existsSync(two) &&
  key(fs.realpathSync.native(one)) === key(fs.realpathSync.native(two));

/** where a path ends once links and short names are followed, even if its last part isn't there */
function settled(file: string): string {
  if (fs.existsSync(file)) return fs.realpathSync.native(file);
  const parent = path.dirname(file);
  return parent === file ? file : path.join(settled(parent), path.basename(file));
}

/**
 * Opens a file only if what was opened is really inside the folder, so that swapping a link in
 * after the check gains nothing. The caller closes it.
 */
export function openInside(folder: string, file: string): { handle: number; real: string } | null {
  let handle: number;
  try {
    handle = fs.openSync(file, "r");
  } catch {
    return null;
  }
  try {
    const real = fs.realpathSync.native(file);
    const opened = fs.fstatSync(handle, { bigint: true });
    const checked = fs.statSync(real, { bigint: true });
    if (
      opened.isFile() &&
      opened.ino === checked.ino &&
      opened.dev === checked.dev &&
      inside(fs.realpathSync.native(folder), real)
    )
      return { handle, real };
  } catch {
    // gone or changed since it was opened
  }
  fs.closeSync(handle);
  return null;
}

/** git's own folder, however Windows lets it be spelled: a file in it can name programs to run */
const inGit = (relative: string): boolean =>
  relative.split(/[\\/]/).some((part) => /^(\.git|git~\d+)[. ]*$/i.test(part));

/** the number the disk gives a folder; it survives renames and moves on the same drive */
function inode(folder: string): string {
  const stat = fs.statSync(folder, { throwIfNoEntry: false, bigint: true });
  return stat?.isDirectory() ? `${stat.dev}:${stat.ino}` : "";
}

/** the top of the working copy a folder is in */
function checkout(folder: string): string | null {
  for (let at = folder; ; at = path.dirname(at)) {
    if (fs.existsSync(path.join(at, ".git"))) return at;
    if (path.dirname(at) === at) return null;
  }
}

/** where a .git file leads, if what it leads to says the same; anyone can write one that lies */
function linked(at: string, dot: string): { root: string; git: string } | null {
  const link = readText(dot)
    .match(/^gitdir: (.+)$/m)?.[1]
    ?.trim();
  if (!link || remote(link)) return null;
  const git = path.resolve(at, link);
  const main = git.match(/^(.*)[\\/]\.git[\\/]worktrees[\\/][^\\/]+$/)?.[1];
  const back = main
    ? readText(path.join(git, "gitdir")).trim()
    : readText(path.join(git, "config"))
        .match(/^[ \t]*worktree[ \t]*=[ \t]*(.+)$/m)?.[1]
        ?.trim();
  if (!back || remote(back) || !same(path.resolve(git, back), main ? dot : at)) return null;
  return main ? { root: main, git: path.join(main, ".git") } : { root: at, git };
}

/**
 * The repository a folder belongs to; every worktree leads to the main checkout. Without `git`,
 * its .git can't be believed and only the folder itself counts.
 */
export function repository(folder: string): { root: string; git: string | null } | null {
  for (let at = path.resolve(folder); ; at = path.dirname(at)) {
    const dot = path.join(at, ".git");
    const stat = fs.lstatSync(dot, STAT);
    if (stat?.isDirectory()) return { root: at, git: dot };
    if (stat) return (stat.isFile() && linked(at, dot)) || { root: at, git: null };
    if (path.dirname(at) === at) return null;
  }
}

/**
 * The memory on disk: a folder per project, named by UUID, holding plain JSONL, Markdown and
 * gzipped content named by its hash. Everything else is derived and can be rebuilt from this.
 */
export class Vault {
  private projects = new Map<string, ProjectFile>();
  private resolved = new Map<string, string>();
  private stamp = "";

  constructor(readonly root: string) {
    fs.mkdirSync(this.projectsDir, { recursive: true, mode: 0o700 });
    this.reload();
  }

  get projectsDir(): string {
    return path.join(this.root, "projects");
  }

  dir(id: string): string {
    if (!UUID.test(id)) throw new Error("That isn't a project.");
    return path.join(this.projectsDir, id);
  }

  reload(): void {
    this.projects.clear();
    this.resolved.clear();
    for (const id of fs.readdirSync(this.projectsDir)) {
      try {
        const file = path.join(this.projectsDir, id, "project.json");
        const project = projectFile(id, JSON.parse(fs.readFileSync(file, "utf8")));
        if (project) this.projects.set(id, project);
      } catch {
        // not a project
      }
    }
  }

  /** reads the projects again if another window changed one */
  refresh(): void {
    const stamp = fs
      .readdirSync(this.projectsDir)
      .map((id) => fs.statSync(path.join(this.projectsDir, id, "project.json"), STAT)?.mtimeMs)
      .join();
    if (stamp !== this.stamp) this.reload();
    this.stamp = stamp;
  }

  list(): ProjectFile[] {
    return [...this.projects.values()].filter((p) => !p.mergedInto);
  }

  get(id: string): ProjectFile | null {
    return this.projects.get(id) ?? null;
  }

  /** follows merges, so old names lead to the project they became */
  current(id: string): string {
    const seen = new Set<string>();
    let at = id;
    for (let into: string | null | undefined = id; into && !seen.has(into); ) {
      seen.add(into);
      at = into;
      into = this.projects.get(into)?.mergedInto;
    }
    return at;
  }

  /** a project and everything merged into it */
  family(id: string): string[] {
    return [...this.projects.keys()].filter((p) => this.current(p) === id);
  }

  save(project: ProjectFile): void {
    this.projects.set(project.id, project);
    this.resolved.clear();
    writeAtomic(path.join(this.dir(project.id), "project.json"), JSON.stringify(project, null, 2));
  }

  remove(id: string): void {
    for (const member of this.family(id)) {
      fs.rmSync(this.dir(member), { recursive: true, force: true });
      this.projects.delete(member);
    }
    this.resolved.clear();
  }

  /** the folder this project was last seen in */
  folder(id: string): string {
    const paths = this.family(id).flatMap((p) => this.get(p)?.folders ?? []);
    return paths.findLast((f) => fs.existsSync(f.path))?.path ?? paths.at(-1)?.path ?? "";
  }

  /** the project a folder belongs to, made on first sight */
  resolve(folder: string): string {
    const known = this.resolved.get(key(folder));
    if (known) return known;
    const id = this.current(this.identify(folder));
    this.resolved.set(key(folder), id);
    return id;
  }

  /** the project a folder is in, without making one */
  find(folder: string): string | null {
    const repo = fs.existsSync(folder) ? repository(folder) : null;
    const root = repo?.root ?? folder;
    const known = [...this.projects.values()].find((p) =>
      p.folders.some((f) => key(f.path) === key(root)),
    );
    if (known) return this.current(known.id);
    // a repository nobody has met is not a part of the folder it was cloned into
    // nor is a folder on the desktop a part of whatever was done on the desktop
    return repo ? null : this.nearest(path.join(folder, "x"), (root) => isShelf(root, {}));
  }

  private identify(folder: string): string {
    if (temporary(folder)) return this.scratch();
    // worktrees that are gone still say where they came from
    const place = folder.replace(/[\\/]\.claude[\\/]worktrees[\\/].*$/, "");
    const repo = fs.existsSync(place) ? repository(place) : null;
    const root = path.resolve(repo?.root ?? place);
    // another window may have met it first
    this.refresh();
    const marked = repo && readMark(repo.git);
    if (marked) {
      this.remember(marked, root);
      return marked;
    }
    const byPath = [...this.projects.values()].find((p) =>
      p.folders.some((f) => key(f.path) === key(root)),
    );
    if (byPath) return byPath.id;
    const ino = inode(root);
    const moved =
      ino &&
      [...this.projects.values()].find((p) =>
        p.folders.some((f) => f.ino === ino && !fs.existsSync(f.path)),
      );
    const id = moved ? moved.id : randomUUID();
    this.remember(id, root);
    return id;
  }

  private remember(id: string, root: string): void {
    const project = this.projects.get(id) ?? blank(id, path.basename(root) || root);
    const last = project.folders.at(-1);
    if (this.projects.has(id) && last && key(last.path) === key(root)) return;
    // the newest place is last, and keeps the project's own name in step with a rename
    const renamed = last && project.name === path.basename(last.path) && !fs.existsSync(last.path);
    this.save({
      ...project,
      name: renamed ? path.basename(root) : project.name,
      folders: [
        ...project.folders.filter((f) => key(f.path) !== key(root)),
        { path: root, ino: inode(root) },
      ],
    });
  }

  private scratch(): string {
    if (!this.projects.has(SCRATCH)) this.save(blank(SCRATCH, "Temporary folders"));
    return SCRATCH;
  }

  /** gives a repository its UUID in its own git config, so it travels with the folder */
  mark(folder: string): string {
    const id = this.resolve(folder);
    const repo = repository(folder);
    if (repo?.git && id !== SCRATCH && readMark(repo.git) !== id) {
      try {
        execFileSync(
          program("git"),
          ["config", "--file", path.join(repo.git, "config"), "artifacts.project", id],
          {
            windowsHide: true,
          },
        );
      } catch {
        // without git the path and the inode still find it
      }
    }
    return id;
  }

  /** the nearest known project around a file, or null when only a session can say */
  owner(file: string): string | null {
    const folder = path.dirname(file);
    if (fs.existsSync(folder) && repository(folder)) return this.resolve(folder);
    return this.nearest(file);
  }

  private nearest(file: string, skip = (_root: string) => false): string | null {
    // a scratch file belongs to the work that made it, not to the home folder around it
    if (temporary(file)) return null;
    let best: { id: string; length: number } | null = null;
    for (const project of this.projects.values())
      for (const { path: root } of project.folders)
        if (root.length > (best?.length ?? 0) && inside(root, file) && !skip(root))
          best = { id: this.current(project.id), length: root.length };
    return best?.id ?? null;
  }

  /** the file a path in a project stands for, or null when it leads out of it */
  place(project: string, relative: string | null): string | null {
    const folder = this.folder(project);
    if (!folder || !relative || remote(relative) || relative.includes(":")) return null;
    const file = path.resolve(folder, relative);
    if (path.relative(folder, file) === "" || !inside(folder, file)) return null;
    const top = settled(folder);
    const real = settled(file);
    return !inside(top, real) || inGit(relative) || inGit(path.relative(top, real)) ? null : file;
  }

  /** where a file sits in its project, the same on every machine and in every worktree */
  relative(project: string, file: string): string {
    const plain = file.replace(/[\\/]\.claude[\\/]worktrees[\\/][^\\/]+/, "");
    const root =
      this.family(project)
        .flatMap((p) => this.get(p)?.folders ?? [])
        .find((f) => inside(f.path, plain))?.path ?? checkout(path.dirname(file));
    return (root ? path.relative(root, plain) : plain).replaceAll("\\", "/");
  }

  append(project: string, events: Event[]): void {
    const byMonth = new Map<string, string[]>();
    for (const event of events) {
      const month = new Date(event.at).toISOString().slice(0, 7);
      byMonth.set(month, [...(byMonth.get(month) ?? []), JSON.stringify(event)]);
    }
    const folder = path.join(this.dir(project), "events");
    fs.mkdirSync(folder, { recursive: true });
    // one write per file: other windows append to it too
    for (const [month, lines] of byMonth)
      fs.appendFileSync(path.join(folder, `${month}.jsonl`), `${lines.join("\n")}\n`);
  }

  *events(project: string, from = this.dir(project)): Generator<Event> {
    const folder = path.join(from, "events");
    if (!fs.existsSync(folder)) return;
    for (const name of fs.readdirSync(folder).sort())
      for (const line of fs.readFileSync(path.join(folder, name), "utf8").split("\n")) {
        try {
          const event = line && (JSON.parse(line) as Event | null);
          if (event && typeof event.id === "string") yield event;
        } catch {
          // a crash can leave half a line; the rest is fine
        }
      }
  }

  /** the same content is only ever kept once */
  put(project: string, content: string | Buffer): string {
    const hash = digest(content);
    const file = this.object(project, hash);
    if (!fs.existsSync(file)) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}`;
      fs.writeFileSync(tmp, gzipSync(content));
      fs.renameSync(tmp, file);
    }
    return hash;
  }

  read(project: string, hash: string): Buffer | null {
    for (const member of this.family(this.current(project)))
      try {
        const data = unpack(fs.readFileSync(this.object(member, hash)));
        if (digest(data) === hash) return data;
      } catch {
        // another member may have it
      }
    return null;
  }

  private object(project: string, hash: string): string {
    if (!isHash(hash)) throw new Error("That isn't kept content.");
    return path.join(this.dir(project), "objects", hash.slice(0, 2), `${hash.slice(2)}.gz`);
  }
}

export const unpack = (data: Buffer): Buffer => gunzipSync(data, { maxOutputLength: MAX_OBJECT });

export const digest = (content: string | Buffer): string =>
  createHash("sha256").update(content).digest("hex");

/** a project as it is on disk, which another program or an import may have written */
export function projectFile(id: string, value: unknown): ProjectFile | null {
  if (!UUID.test(id) || typeof value !== "object" || !value) return null;
  const { name, folders, created, paused, mergedInto } = value as Partial<ProjectFile>;
  return {
    id,
    name: typeof name === "string" && name ? name.slice(0, 80) : "Untitled",
    folders: (Array.isArray(folders) ? folders : []).filter(
      (f) => typeof f?.path === "string" && typeof f.ino === "string",
    ),
    created: Number(created) || 0,
    paused: paused === true,
    mergedInto: typeof mergedInto === "string" && UUID.test(mergedInto) ? mergedInto : null,
  };
}

export const isHash = (hash: unknown): hash is string =>
  typeof hash === "string" && /^[0-9a-f]{64}$/.test(hash);

const blank = (id: string, name: string): ProjectFile => ({
  id,
  name,
  folders: [],
  created: Date.now(),
  paused: false,
  mergedInto: null,
});

function readMark(git: string | null): string | null {
  const id =
    git &&
    readText(path.join(git, "config"))
      .match(/^\[artifacts\][^[]*?^[ \t]*project[ \t]*=[ \t]*(\S+)/ms)?.[1]
      ?.toLowerCase();
  return id && UUID.test(id) ? id : null;
}
