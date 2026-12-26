import fs from "node:fs";
import path from "node:path";
import {
  type ContextFile,
  DEFAULT_MODELS,
  groupOf,
  type ModelOption,
  type NewProject,
  type Preview,
  type ProjectCard,
} from "../shared/types";
import { slug } from "./git";
import { Project, type ProjectHooks } from "./project";
import type { OpenSession } from "./session";
import { createMeta, ProjectStore, writeAtomic } from "./store";

/** the ids made here; nothing else may name a folder */
const ID = /^[a-z0-9][a-z0-9-]*$/i;

/** every project on this computer, and the ones open in this window */
export class Hub {
  readonly open = new Map<string, Project>();
  models: ModelOption[];

  constructor(
    readonly root: string,
    private sessions: OpenSession,
    /** earlier work that has to do with a task */
    private recall: ProjectHooks["recall"] = async () => "",
  ) {
    this.models = this.readModels();
  }

  list(): ProjectCard[] {
    if (!fs.existsSync(this.projectsDir)) return [];
    return fs
      .readdirSync(this.projectsDir, { withFileTypes: true })
      .flatMap((entry) => (entry.isDirectory() && ID.test(entry.name) ? entry.name : []))
      .flatMap((id) => {
        const live = this.open.get(id);
        const store = this.store(id);
        const meta = live?.meta ?? store.readMeta();
        if (!meta) return [];
        const threads = live?.threads ?? store.peekThreads();
        const groups = threads.map(groupOf);
        return [
          {
            id,
            name: meta.name,
            color: meta.color,
            icon: meta.icon,
            folder: meta.folder,
            goal: meta.goal,
            archived: meta.archived,
            updatedAt: meta.updatedAt,
            waiting: groups.filter((g) => g === "waiting").length + (live?.state.pending ? 1 : 0),
            working: live ? groups.filter((g) => g === "working").length : 0,
          },
        ];
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  create(input: NewProject): string {
    const { folder, color, icon } = input;
    const name = input.name.trim();
    if (!name) throw new Error("Give the project a name.");
    if (!fs.statSync(input.folder, { throwIfNoEntry: false })?.isDirectory())
      throw new Error("Choose a folder that exists.");
    const id = `${slug(name)}-${Date.now().toString(36)}`;
    const store = this.store(id);
    store.writeMeta(
      createMeta(id, { name, goal: input.goal.trim(), folder, color, icon }, Date.now()),
    );
    store.flush();
    return id;
  }

  /** null when another window has it */
  load(id: string, hooks: ProjectHooks): Project | null {
    const live = this.open.get(id);
    if (live) return live;
    const store = this.store(id);
    const meta = store.readMeta();
    if (!meta) throw new Error("That project no longer exists.");
    if (!store.lock()) return null;
    const project = new Project(meta, store, this.sessions, {
      ...hooks,
      recall: this.recall,
      models: (models) => {
        this.saveModels(models);
        hooks.models(models);
      },
    });
    this.open.set(id, project);
    return project;
  }

  archive(id: string, archived: boolean): void {
    const live = this.open.get(id);
    if (live) {
      live.meta.archived = archived;
      if (archived) this.unload(id);
    }
    const store = this.store(id);
    const meta = live?.meta ?? store.readMeta();
    if (!meta) return;
    store.writeMeta({ ...meta, archived });
    store.flush();
  }

  /** removes the project's own records; the owner's folder is never touched */
  delete(id: string): void {
    this.unload(id);
    const store = this.store(id);
    if (!store.lock()) throw new Error("This project is open in another window.");
    fs.rmSync(store.dir, { recursive: true, force: true });
  }

  /** worktrees sit inside a project's records and may hold the only copy of some work */
  worktrees(id: string): string[] {
    const threads = this.open.get(id)?.threads ?? this.store(id).peekThreads();
    return threads.flatMap((t) => (t.worktree && fs.existsSync(t.worktree.path) ? [t.title] : []));
  }

  unload(id: string): void {
    this.open.get(id)?.close();
    this.open.delete(id);
  }

  dispose(): void {
    for (const id of [...this.open.keys()]) this.unload(id);
  }

  store(id: string): ProjectStore {
    if (!ID.test(id)) throw new Error("That isn't a project.");
    return new ProjectStore(path.join(this.projectsDir, id));
  }

  private get projectsDir(): string {
    return path.join(this.root, "projects");
  }

  private readModels(): ModelOption[] {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.root, "models.json"), "utf8"));
    } catch {
      return DEFAULT_MODELS;
    }
  }

  private saveModels(models: ModelOption[]): void {
    if (!models.length) return;
    this.models = models;
    writeAtomic(path.join(this.root, "models.json"), JSON.stringify(models));
  }
}

const IMAGES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};

/** enough of a file to draw its card */
export function previewFile(file: string): Preview {
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat) return { kind: "missing", body: "" };
  if (stat.isDirectory()) return { kind: "other", body: "Folder" };
  const mime = IMAGES[path.extname(file).toLowerCase()];
  if (mime && stat.size < 2_000_000)
    return {
      kind: "image",
      body: `data:${mime};base64,${fs.readFileSync(file).toString("base64")}`,
    };
  const handle = fs.openSync(file, "r");
  try {
    const buffer = Buffer.alloc(1600);
    const length = fs.readSync(handle, buffer, 0, buffer.length, 0);
    const head = buffer.subarray(0, length);
    if (head.includes(0) || head.subarray(0, 4).toString() === "%PDF")
      return { kind: "other", body: path.extname(file).slice(1).toUpperCase() };
    return { kind: "text", body: head.toString("utf8") };
  } finally {
    fs.closeSync(handle);
  }
}

export const ownerFile = (target: string, kind: ContextFile["kind"]): ContextFile => ({
  path: target,
  title: path.basename(target) || target,
  kind,
  from: null,
  at: Date.now(),
});
