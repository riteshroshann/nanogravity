import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { COLORS } from "../shared/marks";
import {
  emptyUsage,
  type Item,
  type NewProject,
  type ProjectMeta,
  type Thread,
} from "../shared/types";

const Choice = z.object({
  model: z.string().regex(/^[\w.[\]-]{1,80}$/),
  effort: z.enum(["low", "medium", "high", "xhigh", "max"]),
});

/** what the settings page may change; anything else in a patch is dropped, and a wrong value too */
export const Settings = z
  .object({
    name: z.string().max(200),
    color: z.custom<ProjectMeta["color"]>((c) => COLORS.includes(c as never)),
    icon: z.string().max(40),
    goal: z.string().max(20_000),
    instructions: z.string().max(100_000),
    coordinator: Choice,
    threads: Choice,
    permissionMode: z.enum(["auto", "acceptEdits", "default", "plan"]),
    maxParallel: z.number().transform((n) => Math.min(8, Math.max(1, Math.round(n)))),
    notifyFinished: z.boolean(),
    resumeAfterLimit: z.boolean(),
  })
  .partial();

const LOCK = "window.lock";

/** write to a sibling, then rename, so a crash never leaves half a file */
export function writeAtomic(file: string, data: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  // on the disk before it takes the old file's place, or a power cut could leave it empty
  fs.writeFileSync(tmp, data, { flush: true });
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (error) {
      // antivirus and indexers hold files open for a moment on windows
      if (attempt >= 5) {
        fs.rmSync(tmp, { force: true });
        throw error;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15 * (attempt + 1));
    }
  }
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means it exists but belongs to someone else
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** everything one project keeps on disk */
export class ProjectStore {
  private timers = new Map<string, { timer: NodeJS.Timeout; write: () => void }>();

  /** files that couldn't be read, by the name they were set aside under */
  readonly damaged: string[] = [];

  constructor(readonly dir: string) {}

  get uploads(): string {
    return path.join(this.dir, "uploads");
  }

  readMeta(): ProjectMeta | null {
    return readJson<ProjectMeta>(path.join(this.dir, "project.json"));
  }

  writeMeta(meta: ProjectMeta): void {
    this.later("project.json", () => JSON.stringify(meta, null, 2));
  }

  readThreads(): Thread[] {
    return this.readList<Thread>("threads.json");
  }

  /** for a look from outside, which leaves a damaged file for the project itself to report */
  peekThreads(): Thread[] {
    const threads = readJson<Thread[]>(path.join(this.dir, "threads.json"));
    return Array.isArray(threads) ? threads : [];
  }

  writeThreads(threads: Thread[]): void {
    this.later("threads.json", () => JSON.stringify(threads, null, 2));
  }

  readItems(channel: string): Item[] {
    return this.readList<Item>(path.join("channels", `${channel}.json`));
  }

  writeItems(channel: string, items: Item[]): void {
    this.later(path.join("channels", `${channel}.json`), () => JSON.stringify(items));
  }

  deleteItems(channel: string): void {
    const name = path.join("channels", `${channel}.json`);
    const queued = this.timers.get(name);
    if (queued) clearTimeout(queued.timer);
    this.timers.delete(name);
    fs.rmSync(path.join(this.dir, name), { force: true });
  }

  readMemory(): string {
    try {
      return fs.readFileSync(path.join(this.dir, "MEMORY.md"), "utf8");
    } catch {
      return "";
    }
  }

  writeMemory(text: string): void {
    writeAtomic(path.join(this.dir, "MEMORY.md"), text);
  }

  saveUpload(name: string, data: Buffer): string {
    const safe = path.basename(name).replace(/[^\w.-]+/g, "-");
    // a folder each, so the file keeps its own name
    const folder = path.join(this.uploads, randomUUID().slice(0, 8));
    const file = path.join(folder, safe);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(file, data);
    return file;
  }

  /** one window owns a project at a time; two writers would lose work */
  lock(): boolean {
    const file = path.join(this.dir, LOCK);
    fs.mkdirSync(this.dir, { recursive: true });
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        // only one of two windows can be the one that makes the file
        fs.writeFileSync(file, String(process.pid), { flag: "wx" });
        return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
      const owner = Number(readJson<number>(file) ?? 0);
      if (owner === process.pid) return true;
      if (owner && isAlive(owner)) return false;
      fs.rmSync(file, { force: true });
    }
    return false;
  }

  unlock(): void {
    const file = path.join(this.dir, LOCK);
    if (readJson<number>(file) === process.pid) fs.rmSync(file, { force: true });
  }

  flush(): void {
    for (const { timer, write } of [...this.timers.values()]) {
      clearTimeout(timer);
      write();
    }
  }

  /** a list that can't be read is set aside, never taken for an empty one and written over */
  private readList<T>(name: string): T[] {
    const file = path.join(this.dir, name);
    if (!fs.existsSync(file)) return [];
    const text = fs.readFileSync(file, "utf8");
    try {
      const list = JSON.parse(text);
      if (Array.isArray(list)) return list;
    } catch {
      // half a file, or not one of ours
    }
    const aside = `${file}.damaged-${Date.now()}`;
    fs.renameSync(file, aside);
    this.damaged.push(aside);
    return [];
  }

  // streaming touches these files many times a second
  private later(name: string, body: () => string): void {
    if (this.timers.has(name)) return;
    const write = () => {
      this.timers.delete(name);
      writeAtomic(path.join(this.dir, name), body());
    };
    this.timers.set(name, { timer: setTimeout(write, 400), write });
  }
}

export function createMeta(id: string, input: NewProject, now: number): ProjectMeta {
  return {
    id,
    ...input,
    instructions: "",
    coordinator: { model: "opus", effort: "low" },
    threads: { model: "sonnet", effort: "medium" },
    permissionMode: "auto",
    maxParallel: 3,
    notifyFinished: true,
    resumeAfterLimit: true,
    paused: false,
    archived: false,
    files: [],
    sessionId: null,
    usage: emptyUsage(),
    context: null,
    seenAt: now,
    createdAt: now,
    updatedAt: now,
    nextThread: 1,
    inbox: [],
    resumeAt: null,
  };
}
