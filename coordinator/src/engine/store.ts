import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  emptyUsage,
  type Item,
  type NewProject,
  type ProjectMeta,
  type Thread,
} from "../shared/types";

const LOCK = "window.lock";

/** write to a sibling, then rename, so a crash never leaves half a file */
export function writeAtomic(file: string, data: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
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
    return readJson<Thread[]>(path.join(this.dir, "threads.json")) ?? [];
  }

  writeThreads(threads: Thread[]): void {
    this.later("threads.json", () => JSON.stringify(threads, null, 2));
  }

  readItems(channel: string): Item[] {
    return readJson<Item[]>(path.join(this.dir, "channels", `${channel}.json`)) ?? [];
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
    const owner = Number(readJson<number>(file) ?? 0);
    if (owner && owner !== process.pid && isAlive(owner)) return false;
    writeAtomic(file, String(process.pid));
    return true;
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
