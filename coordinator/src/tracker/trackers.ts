import fs from "node:fs";
import path from "node:path";
import type { Memory } from "../artifacts/memory";
import { Log } from "./log";
import { Tracker } from "./tracker";
import type { Edit, Mention, Snapshot, Trail, Written } from "./types";
import { importScene, type Saved, type Scene, Whiteboard } from "./whiteboard";

export const TRACKER = "tracker.jsonl";

/** what the pages can ask about a project's work */
export interface WorkApi {
  work(project: string): Snapshot;
  change(project: string, edits: Edit[]): Written;
  trail(project: string, item: string): Trail;
  scene(project: string): Scene;
  saveScene(project: string, base: string, content: string): Saved;
  takeDrawings(project: string): string[];
  /** the file a link stands for, or null when it leads out of the project */
  locate(project: string, relative: string): string | null;
}

/** the tracker and whiteboard of every project, kept beside its memory */
export class Trackers implements WorkApi {
  private open = new Map<string, Tracker>();

  constructor(private memory: Memory) {}

  private get vault() {
    return this.memory.vault;
  }

  private place(project: string): string {
    const id = this.vault.current(project);
    if (!this.vault.get(id)) throw new Error("That project isn't here any more.");
    return id;
  }

  of(project: string): Tracker {
    const id = this.place(project);
    let tracker = this.open.get(id);
    if (!tracker) {
      tracker = new Tracker(
        path.join(this.vault.dir(id), TRACKER),
        () => this.vault.get(id)?.name ?? "",
      );
      this.open.set(id, tracker);
    }
    return tracker.sync();
  }

  /** the tracker once it has caught up with git and the calendar */
  current(project: string): Tracker {
    const tracker = this.of(project);
    const commits = this.memory.all<{ ref: string; title: string; text: string; at: number }>(
      `SELECT e.ref, t.title, t.text, e.at FROM events e JOIN texts t ON t.rowid = e.row
         WHERE e.kind = 'commit' AND e.ref IS NOT NULL AND e.place = ? AND (t.title LIKE ? OR t.text LIKE ?) ORDER BY e.at`,
      this.place(project),
      `%${tracker.key}-%`,
      `%${tracker.key}-%`,
    );
    for (const { ref, title, text, at } of commits) tracker.commit(ref, `${title}\n${text}`, at);
    tracker.settle();
    return tracker;
  }

  work(project: string): Snapshot {
    const tracker = this.current(project);
    const id = this.place(project);
    return {
      project: id,
      name: this.vault.get(id)?.name ?? "",
      key: tracker.key,
      rules: tracker.rules,
      items: tracker.all(),
      cycles: tracker.allCycles(),
      views: tracker.allViews(),
    };
  }

  change(project: string, edits: Edit[]): Written {
    return this.of(project).change(edits);
  }

  trail(project: string, item: string): Trail {
    const tracker = this.of(project);
    const key = tracker.item(item)?.key;
    return {
      moments: tracker.history(item),
      mentions: key ? this.mentions(project, key) : [],
    };
  }

  /** conversations, commits and documents that name an item: nobody has to link them */
  private mentions(project: string, key: string): Mention[] {
    const rows = this.memory.all<Mention & { session: string | null; text: string }>(
      `SELECT CASE WHEN e.kind = 'commit' THEN 'commit' WHEN e.kind IN ('note', 'plan') THEN 'document'
              ELSE 'session' END AS kind,
              coalesce(e.ref, '') AS id, coalesce(e.artifact, '') AS artifact, e.session, e.at, t.text,
              coalesce(s.title, t.title) AS title, coalesce(e.agent, '') AS by
         FROM texts t JOIN events e ON e.row = t.rowid LEFT JOIN sessions s ON s.id = e.session AND e.kind != 'commit'
         WHERE texts MATCH ? AND e.place = ?
           AND (e.kind IN ('commit', 'note', 'plan') OR e.project = e.place) ORDER BY e.at DESC LIMIT 400`,
      `"${key.replace("-", " ")}"`,
      this.place(project),
    ) as (Mention & { session: string | null; text: string; artifact: string })[];
    const named = new RegExp(`\\b${key}\\b`, "i");
    const found = new Map<string, Mention>();
    for (const row of rows) {
      const { kind, at, by } = row;
      const id = kind === "session" ? row.session : kind === "document" ? row.artifact : row.id;
      if (!id || found.has(id) || !(named.test(row.text) || named.test(row.title))) continue;
      found.set(id, { kind, id, title: row.title || "Untitled", at, by });
      if (found.size === 30) break;
    }
    return [...found.values()];
  }

  whiteboard(project: string): Whiteboard {
    return new Whiteboard(this.vault.dir(this.place(project)));
  }

  scene(project: string): Scene {
    return this.whiteboard(project).read();
  }

  saveScene(project: string, base: string, content: string): Saved {
    return this.whiteboard(project).save(base, content);
  }

  takeDrawings(project: string): string[] {
    return this.whiteboard(project).take();
  }

  locate(project: string, relative: string): string | null {
    return this.vault.place(this.place(project), relative);
  }

  /** brings in what an exported project knew about its work */
  importFrom(folder: string, project: string): number {
    const added = this.of(project).merge(new Log(path.join(folder, TRACKER)).read() ?? []);
    if (fs.existsSync(folder)) importScene(folder, this.whiteboard(project));
    return added;
  }
}
