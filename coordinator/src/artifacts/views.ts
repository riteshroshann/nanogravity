import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { Trackers } from "../tracker/trackers";
import { diff } from "./diff";
import { localDay, type Memory } from "./memory";
import { brief, pack } from "./pack";
import { isSecretFile, redact } from "./redact";
import {
  type Api,
  type ArtifactRow,
  type Board,
  type Day,
  type DayRow,
  type Entry,
  type Event,
  type Hit,
  isDocument,
  KINDS,
  keywords,
  type NoteInput,
  type Overview,
  type Paper,
  type ProjectRow,
  type SessionRow,
  type Version,
} from "./types";
import { digest, isHash, openInside, projectFile, unpack } from "./vault";

export interface EventRow {
  row: number;
  id: string;
  project: string;
  place: string;
  session: string | null;
  at: number;
  day: string;
  kind: Entry["kind"];
  agent: string | null;
  model: string | null;
  path: string | null;
  artifact: string | null;
  parent: string | null;
  branch: string | null;
  added: number | null;
  removed: number | null;
  body: string | null;
  ref: string | null;
  images: string | null;
  title: string;
  text: string;
}

const EVENT = "SELECT e.*, t.title, t.text FROM events e JOIN texts t ON t.rowid = e.row";
const DAYS_PER_PAGE = 12;

/** how much of each kind is worth sending before anyone opens it */
const SHOWN: Partial<Record<Entry["kind"], number>> = {
  edit: 0,
  command: 0,
  action: 0,
  thinking: 4000,
};

function toEntry(row: EventRow, limit = SHOWN[row.kind] ?? 12_000): Entry {
  // the path is searchable as part of the title, but isn't part of it
  const title = row.path ? row.title.slice(0, -row.path.length).trimEnd() : row.title;
  return {
    id: row.id,
    project: row.project,
    at: row.at,
    kind: row.kind,
    session: row.session ?? undefined,
    agent: row.agent ?? undefined,
    model: row.model ?? undefined,
    title: title || undefined,
    path: row.path ?? undefined,
    artifact: row.artifact ?? undefined,
    added: row.added ?? undefined,
    removed: row.removed ?? undefined,
    body: row.body ?? undefined,
    ref: row.ref ?? undefined,
    branch: row.branch ?? undefined,
    touches: row.place === row.project ? undefined : row.place,
    images: row.images ? (JSON.parse(row.images) as string[]) : undefined,
    text: row.text.slice(0, limit),
    cut: row.text.length > limit,
  };
}

/** what happened in a project, and nothing of the conversations elsewhere that changed its files */
const scope = (project: string | null): { where: string; args: string[] } =>
  project ? { where: "e.place = ?", args: [project] } : { where: "1", args: [] };

const plain = (text: string): string =>
  text
    .replace(/<\/?[a-z][^<>]*>/gi, " ")
    .replace(/^[ \t]*[-+][ \t]+/gm, "")
    .replace(/```[\s\S]*?(?:```|$)/g, " ")
    .replace(/[*_`#>|]+/g, "")
    .replace(/\[([^[\]]+)\]\([^)[]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

/** the lines a diff adds */
const written = (diff: string): string =>
  diff
    .split("\n")
    .flatMap((line) => (line.startsWith("+") ? line.slice(1) : []))
    .join("\n");

/** answers every question the page and other agents ask */
export class Views implements Api {
  private vectors: { rows: number[]; data: Int8Array; generation: number; last: number } | null =
    null;

  readonly trackers: Trackers;

  constructor(
    readonly memory: Memory,
    private here: () => string | null,
  ) {
    this.trackers = new Trackers(memory);
  }

  private get vault() {
    return this.memory.vault;
  }

  overview(): Overview {
    this.vault.refresh();
    const counts = new Map(
      this.memory
        .all<{ project: string; sessions: number; last: number }>(
          "SELECT project, count(*) AS sessions, max(last) AS last FROM sessions WHERE agent IS NOT 'subagent' AND turns > 0 GROUP BY project",
        )
        .map((r) => [r.project, r]),
    );
    const latest = new Map(
      this.memory
        .all<{ project: string; last: number }>(
          // a project also counts as touched when work somewhere else changed its files
          `SELECT project, max(last) AS last FROM (
             SELECT project, max(at) AS last FROM events GROUP BY project
             UNION ALL SELECT place, max(at) FROM events WHERE artifact IS NOT NULL GROUP BY place
           ) GROUP BY project`,
        )
        .map((r) => [r.project, r.last]),
    );
    const projects = this.vault.list().map((p): ProjectRow => {
      const folder = this.vault.folder(p.id);
      return {
        id: p.id,
        name: p.name,
        folder,
        exists: fs.existsSync(folder),
        paused: p.paused,
        sessions: counts.get(p.id)?.sessions ?? 0,
        last: latest.get(p.id) ?? 0,
      };
    });
    const here = this.here();
    const { events } = this.memory.one<{ events: number }>(
      "SELECT coalesce(max(row), 0) AS events FROM events",
    ) ?? { events: 0 };
    return {
      projects: projects.filter((p) => p.last > 0 || p.id === here).sort((a, b) => b.last - a.last),
      here,
      status: {
        paused: this.memory.meta<number>("paused", 0) === 1,
        remaining: this.memory.meta("remaining", 0),
        total: this.memory.meta("backlog", 0),
        events,
        bytes: this.memory.meta("bytes", 0),
        problem: this.memory.meta("problem", ""),
      },
    };
  }

  timeline(project: string | null, before: string | null) {
    const { where, args } = scope(project);
    const days = this.memory
      .all<{ day: string }>(
        `SELECT DISTINCT e.day FROM events e WHERE ${where} AND e.day < ?
           AND (e.session IS NULL OR e.kind = 'prompt' OR e.project != e.place) ORDER BY e.day DESC LIMIT ${DAYS_PER_PAGE + 1}`,
        ...args,
        before ?? "9999",
      )
      .map((r) => r.day);
    const shown = days.slice(0, DAYS_PER_PAGE);
    const [first, last] = [shown.at(-1), shown[0]];
    if (!first || !last) return { days: [], next: null };

    const byDay = new Map<string, DayRow[]>(shown.map((day) => [day, []]));
    const sessions = this.memory.all<{
      day: string;
      session: string;
      start: number;
      end: number;
      turns: number;
      added: number;
      removed: number;
    }>(
      `SELECT e.day, e.session, min(e.at) AS start, max(e.at) AS end, sum(e.kind = 'prompt') AS turns,
           coalesce(sum(e.added), 0) AS added, coalesce(sum(e.removed), 0) AS removed
         FROM events e WHERE ${where} AND e.day BETWEEN ? AND ? AND e.session IS NOT NULL
         AND e.project = e.place AND e.kind != 'session' GROUP BY e.day, e.session HAVING turns > 0`,
      ...args,
      first,
      last,
    );
    for (const s of sessions) {
      const session = this.sessionRow(s.session);
      if (!session || session.agent === "subagent") continue;
      const reply = this.memory.one<{ text: string }>(
        `SELECT t.text FROM events e JOIN texts t ON t.rowid = e.row
           WHERE e.session = ? AND e.day = ? AND e.kind = 'reply' ORDER BY e.at DESC LIMIT 1`,
        s.session,
        s.day,
      );
      byDay.get(s.day)?.push({
        type: "session",
        session,
        from: s.start,
        to: s.end,
        turns: s.turns,
        added: s.added,
        removed: s.removed,
        line: plain(reply?.text ?? "").slice(0, 220),
      });
    }
    const alone = this.memory.all<EventRow>(
      `${EVENT} WHERE ${where} AND e.day BETWEEN ? AND ?
         AND (e.session IS NULL OR e.project != e.place) ORDER BY e.at DESC LIMIT 1500`,
      ...args,
      first,
      last,
    );
    for (const row of alone) {
      const rows = byDay.get(row.day);
      if (!rows) continue;
      if (row.kind !== "edit") {
        rows.push({ type: "event", entry: toEntry(row, 300) });
        continue;
      }
      let files = rows.find((r) => r.type === "files");
      if (!files) {
        files = { type: "files", at: row.at, paths: [] };
        rows.push(files);
      }
      const known = files.paths.find((p) => p.artifact === row.artifact);
      if (known) known.count++;
      else files.paths.push({ path: row.path ?? "", artifact: row.artifact ?? "", count: 1 });
    }
    const when = (r: DayRow) =>
      r.type === "session" ? r.to : r.type === "event" ? r.entry.at : r.at;
    const list: Day[] = shown.map((day) => ({
      day,
      rows: (byDay.get(day) ?? []).sort((a, b) => when(b) - when(a)),
    }));
    return {
      days: list.filter((d) => d.rows.length),
      next: days.length > DAYS_PER_PAGE ? first : null,
    };
  }

  decisions(project: string | null): Entry[] {
    const { where, args } = scope(project);
    return this.memory
      .all<EventRow>(
        `${EVENT} WHERE ${where} AND e.kind = 'decision' ORDER BY e.at DESC LIMIT 300`,
        ...args,
      )
      .map((r) => toEntry(r, 1000))
      .map((d) => ({ ...d, text: d.text.replaceAll(" (Recommended)", "") }));
  }

  artifacts(project: string | null): ArtifactRow[] {
    const rows = this.memory.all<{
      artifact: string;
      place: string;
      versions: number;
      last: number;
      row: number;
    }>(
      `SELECT artifact, place, count(*) AS versions, max(at) AS last, row FROM events
         WHERE artifact IS NOT NULL AND (?1 IS NULL OR place = ?1)
         GROUP BY place, artifact ORDER BY last DESC LIMIT 600`,
      project,
    );
    return rows.flatMap((r) => {
      const row = this.memory.one<EventRow>(`${EVENT} WHERE e.row = ?`, r.row);
      return row ? [artifactRow(row, r.versions, r.last)] : [];
    });
  }

  /** the newest documents, and the conversations with the documents each one wrote */
  board(project: string): Board {
    const documents = this.artifacts(project).filter(isDocument);
    const byId = new Map(documents.map((d) => [d.id, d]));
    const papers = new Map<string, Paper>();
    const paper = (artifact: ArtifactRow): Paper => {
      const made = papers.get(artifact.id) ?? this.paper(artifact);
      papers.set(artifact.id, made);
      return made;
    };
    const wrote = new Map<string, Set<string>>();
    for (const { session, artifact } of this.memory.all<{ session: string; artifact: string }>(
      `SELECT session, artifact FROM events WHERE place = ? AND artifact IS NOT NULL
         AND session IS NOT NULL GROUP BY session, artifact ORDER BY max(at) DESC`,
      project,
    )) {
      if (!byId.has(artifact)) continue;
      // what a subagent wrote belongs to the conversation that sent it
      const owner = session.split("/")[0] as string;
      wrote.set(owner, (wrote.get(owner) ?? new Set()).add(artifact));
    }
    const sessions = this.memory
      .all<{ id: string }>(
        `SELECT id FROM sessions WHERE project = ? AND agent IS NOT 'subagent' AND turns > 0 ORDER BY last DESC LIMIT 200`,
        project,
      )
      .flatMap(({ id }) => {
        const session = this.sessionRow(id);
        if (!session) return [];
        const reply = this.memory.one<{ text: string }>(
          `SELECT t.text FROM events e JOIN texts t ON t.rowid = e.row
             WHERE e.session = ? AND e.kind = 'reply' ORDER BY e.at DESC LIMIT 1`,
          id,
        );
        const own = [...(wrote.get(id) ?? [])].slice(0, 3).flatMap((a) => byId.get(a) ?? []);
        return { session, line: plain(reply?.text ?? "").slice(0, 160), papers: own.map(paper) };
      });
    return {
      papers: documents.slice(0, 12).map(paper),
      documents: documents.length,
      sessions,
    };
  }

  private paper(artifact: ArtifactRow): Paper {
    const row = this.memory.one<EventRow>(
      `${EVENT} WHERE e.place = ? AND e.artifact = ? ORDER BY e.at DESC, e.row DESC LIMIT 1`,
      artifact.project,
      artifact.id,
    );
    let content = row ? this.content(row) : "";
    // too big or too new to have been kept, but it is still on the disk
    const file = this.vault.place(artifact.project, artifact.path);
    if (!content && file && !isSecretFile(file)) {
      const opened = openInside(this.vault.folder(artifact.project), file);
      if (opened) {
        if (fs.fstatSync(opened.handle).size < 4_000_000 && !isSecretFile(opened.real))
          content = redact(fs.readFileSync(opened.handle, "utf8").slice(0, 400_000));
        fs.closeSync(opened.handle);
      }
    }
    // then the most any change wrote, which is usually the one that made it
    content ||= written(
      this.memory.one<{ text: string }>(
        `SELECT t.text FROM events e JOIN texts t ON t.rowid = e.row
           WHERE e.place = ? AND e.artifact = ? ORDER BY length(t.text) DESC LIMIT 1`,
        artifact.project,
        artifact.id,
      )?.text ?? "",
    );
    return { artifact, ...opening(content, artifact) };
  }

  private sessionRow(id: string): SessionRow | null {
    return (
      this.memory.one<SessionRow>(
        `SELECT id, project, coalesce(nullif(title, ''), 'Untitled') AS title, coalesce(agent, 'claude') AS agent,
           coalesce(model, '') AS model, parent, parentEvent, started, last, turns, added, removed
           FROM sessions WHERE id = ?`,
        id,
      ) ?? null
    );
  }

  private titleOf(session: string | null): string {
    return session ? (this.sessionRow(session)?.title ?? "") : "";
  }

  session(id: string) {
    const session = this.sessionRow(id);
    if (!session) return null;
    // a relative in another project stays there
    const own = (other: string) => {
      const row = this.sessionRow(other);
      return row?.project === session.project ? row : null;
    };
    return {
      session,
      entries: this.memory
        .all<EventRow>(
          `${EVENT} WHERE e.session = ? AND e.kind != 'session' ORDER BY e.at, e.row`,
          id,
        )
        .map((r) => toEntry(r)),
      parent: session.parent ? own(session.parent) : null,
      children: this.memory
        .all<{ id: string }>(
          "SELECT id FROM sessions WHERE parent = ? AND id != parent ORDER BY started",
          id,
        )
        .flatMap((c) => own(c.id) ?? []),
    };
  }

  row(id: string): EventRow | null {
    return this.memory.one<EventRow>(`${EVENT} WHERE e.id = ?`, id) ?? null;
  }

  event(id: string): Entry | null {
    const row = this.row(id);
    if (!row) return null;
    const entry = toEntry(row, Number.POSITIVE_INFINITY);
    // an edit's body is the whole file, which is a version of its own
    if (row.body && row.kind !== "edit" && row.kind !== "note")
      entry.text = this.vault.read(row.project, row.body)?.toString("utf8") ?? entry.text;
    return entry;
  }

  artifact(project: string, id: string) {
    const rows = this.memory.all<EventRow>(
      `${EVENT} WHERE e.place = ? AND e.artifact = ? ORDER BY e.at, e.row`,
      project,
      id,
    );
    const newest = rows.at(-1);
    if (!newest) return null;
    const versions = rows.map(
      (r, i): Version => ({
        id: r.id,
        at: r.at,
        agent: r.agent ?? "",
        session: r.project === project ? r.session : null,
        sessionTitle: r.project === project ? this.titleOf(r.session) : "",
        parent: r.parent ?? rows[i - 1]?.id ?? null,
        branch: r.branch ?? "main",
        added: r.added ?? 0,
        removed: r.removed ?? 0,
        kept: r.kind !== "edit" || r.body !== null,
      }),
    );
    return {
      artifact: artifactRow(newest, rows.length, newest.at),
      versions,
      file: this.fileOf(newest),
    };
  }

  /** the file an event changed, when it is there and inside its project */
  private fileOf(row: EventRow): string | null {
    const file = this.vault.place(row.place, row.path);
    return file && fs.existsSync(file) ? file : null;
  }

  content(row: EventRow): string {
    if (row.body) return this.vault.read(row.place, row.body)?.toString("utf8") ?? "";
    return row.kind === "edit" ? "" : row.text;
  }

  version(id: string) {
    const row = this.row(id);
    if (!row) return null;
    const content = this.content(row);
    const file = this.fileOf(row);
    if (row.kind === "edit" && row.text) return { id, content, diff: row.text, file };
    const named = row.parent ? this.row(row.parent) : null;
    const before =
      named?.place === row.place && named.artifact === row.artifact
        ? named
        : this.memory.one<EventRow>(
            `${EVENT} WHERE e.place = ? AND e.artifact = ? AND e.at < ? ORDER BY e.at DESC LIMIT 1`,
            row.place,
            row.artifact,
            row.at,
          );
    return { id, content, diff: before ? diff(this.content(before), content).text : "", file };
  }

  image(project: string, hash: string): string | null {
    const data = this.vault.read(project, hash);
    if (!data) return null;
    const type =
      data[0] === 0x89 ? "png" : data[0] === 0xff ? "jpeg" : data[0] === 0x47 ? "gif" : "webp";
    return `data:image/${type};base64,${data.toString("base64")}`;
  }

  /** words and meaning each rank everything; what does well in either comes first */
  search(query: string, project: string | null, limit = 40): Hit[] {
    const words = keywords(query);
    if (!words.length) return [];
    const { where, args } = scope(project);
    const score = new Map<number, number>();
    const rank = (rows: number[], weight: number) => {
      for (const [i, row] of rows.entries())
        score.set(row, (score.get(row) ?? 0) + weight / (20 + i));
    };
    // the last word may still be being typed
    const terms = words.map((w, i) => `"${w}"${i === words.length - 1 ? "*" : ""}`);
    const matching = (match: string, count: number) =>
      this.memory
        .all<{ row: number }>(
          `SELECT e.row FROM texts JOIN events e ON e.row = texts.rowid
             WHERE texts MATCH ? AND ${where} AND e.kind NOT IN ('session', 'checkpoint')
             ORDER BY bm25(texts, 4, 1) * CASE WHEN e.kind IN ('command', 'action', 'edit') THEN 0.3 ELSE 1 END LIMIT ${count}`,
          match,
          ...args,
        )
        .map((r) => r.row);
    const exact = matching(terms.join(" "), 150);
    rank(exact, 1.4);
    if (exact.length < 20 && terms.length > 1) rank(matching(terms.join(" OR "), 80), 0.6);
    rank(this.similar(query, project), 1);
    const best = [...score].sort((a, b) => b[1] - a[1]);

    const hits: Hit[] = [];
    const perPlace = new Map<string, number>();
    for (const [row] of best) {
      if (hits.length >= limit) break;
      const event = this.memory.one<EventRow>(`${EVENT} WHERE e.row = ?`, row);
      if (!event) continue;
      // one long conversation shouldn't fill the page
      const place = event.session ?? event.artifact ?? event.id;
      const seen = perPlace.get(place) ?? 0;
      if (seen >= 4) continue;
      perPlace.set(place, seen + 1);
      hits.push({
        entry: {
          ...toEntry(event, 0),
          text: excerpt(event.kind === "edit" ? written(event.text) : event.text, words),
        },
        projectName: this.vault.get(event.project)?.name ?? "",
        sessionTitle: event.project === event.place ? this.titleOf(event.session) : "",
      });
    }
    return hits;
  }

  private similar(query: string, project: string | null): number[] {
    const target = this.memory.embedder.embed(query);
    if (!target) return [];
    const { rows, data } = this.loadVectors();
    const allowed = project ? this.rowsOf(project) : null;
    const dims = target.length;
    const found: { row: number; score: number }[] = [];
    for (const [i, row] of rows.entries()) {
      if (allowed && !allowed.has(row)) continue;
      let sum = 0;
      for (let d = 0, at = i * dims; d < dims; d++) sum += (target[d] ?? 0) * (data[at + d] ?? 0);
      // below this, "similar" is noise
      if (sum > 0.32 * 127 * 127) found.push({ row, score: sum });
    }
    return found
      .sort((a, b) => b.score - a.score)
      .slice(0, 80)
      .map((f) => f.row);
  }

  private rowsOf(project: string): Set<number> {
    const { where, args } = scope(project);
    return new Set(
      this.memory
        .all<{ row: number }>(
          `SELECT e.row FROM events e WHERE ${where} AND e.kind IN ('prompt', 'reply', 'summary', 'decision', 'plan', 'note', 'commit')`,
          ...args,
        )
        .map((r) => r.row),
    );
  }

  private loadVectors(): { rows: number[]; data: Int8Array } {
    const generation = this.memory.meta("generation", 0);
    let cache = this.vectors;
    if (!cache || cache.generation !== generation)
      cache = { rows: [], data: new Int8Array(0), generation, last: 0 };
    const fresh = this.memory.all<{ row: number; v: Uint8Array }>(
      "SELECT row, v FROM vectors WHERE row > ? ORDER BY row",
      cache.last,
    );
    if (fresh.length) {
      const dims = this.memory.embedder.dims;
      const data = new Int8Array(cache.data.length + fresh.length * dims);
      data.set(cache.data);
      for (const [i, { v }] of fresh.entries())
        data.set(new Int8Array(v.buffer, v.byteOffset, v.length), cache.data.length + i * dims);
      cache.rows.push(...fresh.map((f) => f.row));
      cache.data = data;
      cache.last = fresh.at(-1)?.row ?? cache.last;
    }
    this.vectors = cache;
    return cache;
  }

  brief(project: string): string {
    return brief(this, project);
  }

  pack(event: string) {
    return pack(this, event);
  }

  saveNote(note: NoteInput) {
    const at = Date.now();
    const artifact = note.artifact ?? `note:${crypto.randomUUID()}`;
    const version = `${artifact}@${crypto.randomUUID()}`;
    const before = note.parent ? this.row(note.parent) : null;
    const change = diff(before ? this.content(before) : "", note.content);
    this.memory.ingest(note.project, [
      {
        id: version,
        at,
        kind: "note",
        agent: note.agent,
        title: note.title.trim() || headline(note.content) || "Untitled note",
        text: note.content,
        artifact,
        parent: note.parent ?? undefined,
        branch: note.branch,
        added: change.added,
        removed: change.removed,
      },
    ]);
    if (!this.row(version)) throw new Error("This project is paused, so the note wasn't saved.");
    this.mirror(
      note.project,
      artifact,
      redact(note.title.trim() || headline(note.content)),
      redact(note.content),
    );
    return { artifact, version };
  }

  /** notes are also plain files, readable without any of this */
  private mirror(project: string, artifact: string, title: string, content: string): void {
    const folder = path.join(this.vault.dir(project), "notes");
    const tag = artifact.replace(/\W/g, "").slice(-6);
    fs.mkdirSync(folder, { recursive: true });
    for (const old of fs.readdirSync(folder))
      if (old.endsWith(`-${tag}.md`)) fs.rmSync(path.join(folder, old));
    const name = title
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 50);
    fs.writeFileSync(path.join(folder, `${name || "note"}-${tag}.md`), content);
  }

  rename(project: string, name: string): void {
    const file = this.vault.get(project);
    if (file && name.trim()) this.vault.save({ ...file, name: name.trim().slice(0, 80) });
  }

  pauseProject(project: string, paused: boolean): void {
    const file = this.vault.get(project);
    if (file) this.vault.save({ ...file, paused });
  }

  forget(project: string): void {
    this.vault.remove(project);
    this.memory.forget(project);
  }

  exportProject(project: string, folder: string): string {
    const name = this.vault.get(project)?.name.replace(/[^\p{L}\p{N}]+/gu, "-") ?? "project";
    const target = path.join(folder, `${name}-artifacts-${localDay(Date.now())}`);
    if (fs.existsSync(target)) throw new Error(`${path.basename(target)} is already there.`);
    for (const member of this.vault.family(project))
      fs.cpSync(this.vault.dir(member), path.join(target, "projects", member), { recursive: true });
    fs.writeFileSync(path.join(target, "brief.md"), this.brief(project));
    fs.writeFileSync(path.join(target, "README.md"), PORTABLE);
    return target;
  }

  importFolder(folder: string): number {
    const root = fs.existsSync(path.join(folder, "projects"))
      ? path.join(folder, "projects")
      : folder;
    let added = 0;
    let found = false;
    let main: string | null = null;
    for (const id of fs.readdirSync(root)) {
      const source = path.join(root, id);
      const given = projectFile(id, readJson(path.join(source, "project.json")));
      if (!given) continue;
      found = true;
      const known = this.vault.get(id) !== null;
      const before = known
        ? new Set([...this.vault.events(id)].map((e) => e.id))
        : new Set<string>();
      // its folders were on another machine; what is imported joins the project that is open
      if (!known) this.vault.save({ ...given, folders: [], mergedInto: this.here() ?? main });
      main ??= this.vault.current(id);
      this.importObjects(id, path.join(source, "objects"));
      const fresh = [...this.vault.events(id, source)]
        .filter((e) => !before.has(e.id))
        .flatMap((e) => imported(e) ?? []);
      if (fresh.length) this.vault.append(id, fresh);
      added += this.memory.index(id, fresh);
      added += this.trackers.importFrom(source, id);
    }
    if (!found) throw new Error("There are no artifacts in that folder.");
    return added;
  }

  /** contents are read, checked and written again, so only what their names promise gets in */
  private importObjects(project: string, folder: string): void {
    if (!fs.existsSync(folder)) return;
    for (const entry of fs.readdirSync(folder, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".gz")) continue;
      const hash = `${path.basename(entry.parentPath)}${entry.name.slice(0, -3)}`;
      try {
        const data = unpack(fs.readFileSync(path.join(entry.parentPath, entry.name)));
        if (digest(data) === hash) this.vault.put(project, data);
      } catch {
        // damaged, or far larger than anything that is kept
      }
    }
  }
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

const EventShape = z.object({
  id: z.string().regex(/^[^\r\n]{1,500}$/),
  at: z.number().min(0).max(8.64e15).transform(Math.round),
  kind: z.enum(KINDS),
  session: z.string().max(300).optional(),
  agent: z.string().max(300).optional(),
  model: z.string().max(300).optional(),
  title: z.string().optional(),
  text: z.string().optional(),
  body: z.string().refine(isHash).optional(),
  images: z.array(z.string().refine(isHash)).optional(),
  path: z.string().max(4000).optional(),
  added: z.number().optional(),
  removed: z.number().optional(),
  artifact: z.string().max(4200).optional(),
  parent: z.string().max(4200).optional(),
  branch: z.string().max(300).optional(),
  ref: z.string().max(500).optional(),
  touches: z.uuid().optional(),
});

/** an event from someone else's file, or null when it isn't one this could have written */
function imported(value: unknown): Event | null {
  const { success, data } = EventShape.safeParse(value);
  if (!success) return null;
  if (data.title) data.title = redact(data.title).replace(/\s+/g, " ");
  if (data.text) data.text = redact(data.text);
  data.agent = data.agent?.replace(/\s+/g, " ").trim();
  // your own notes are read as your word, and this one only says it is yours
  if ((data.kind === "note" || data.kind === "plan") && data.agent === "you")
    data.agent = "you (imported)";
  // without a hash it is told of, and moves nothing: only git says what was committed here
  if (data.kind === "commit") delete data.ref;
  return data;
}

/** the title a document gives itself, and enough of what follows to recognise it */
function opening(content: string, { path: file, title }: ArtifactRow): Omit<Paper, "artifact"> {
  if (/\.html?$/i.test(file ?? "")) {
    // a piece of a page is only its code
    if (!/<(!doctype|html|head|body|title)\b/i.test(content)) return { title, start: "" };
    const named = content.match(/<title[^<>]*>([^<]+)/i)?.[1]?.trim();
    const text = content
      .replace(/<(script|style|head)\b[\s\S]*?(<\/\1>|$)/gi, " ")
      .replace(/<[^<>]*>/g, " ")
      .replace(/\s+/g, " ");
    return { title: named || title, start: text.trim().slice(0, 600) };
  }
  const text = content.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n/, "").trimStart();
  const named = text.match(/^#\s+(.+)/)?.[1];
  return {
    title: named ? plain(named) : title,
    start: (named ? text.replace(/^.*\n?/, "") : text).trim().slice(0, 600),
  };
}

function artifactRow(row: EventRow, versions: number, last: number): ArtifactRow {
  const entry = toEntry(row, 0);
  const kind = row.artifact?.startsWith("file:")
    ? "file"
    : row.artifact?.startsWith("note:")
      ? "note"
      : "plan";
  return {
    id: row.artifact ?? "",
    project: row.place,
    kind,
    title: kind === "file" ? path.basename(row.path ?? "") : (entry.title ?? "Untitled"),
    path: row.path,
    versions,
    last,
    agent: row.agent ?? "",
  };
}

const headline = (content: string): string =>
  redact(content.match(/^#+\s*(.+)$/m)?.[1] ?? content.trim().split("\n")[0] ?? "").slice(0, 80);

/** the part of a text around the first word that was looked for */
function excerpt(text: string, words: string[]): string {
  const flat = plain(text);
  const lower = flat.toLowerCase();
  const places = words.map((w) => lower.indexOf(w.toLowerCase())).filter((i) => i >= 0);
  const at = places.length ? Math.max(0, Math.min(...places) - 60) : 0;
  const start = at ? flat.indexOf(" ", at) + 1 : 0;
  return `${start ? "…" : ""}${flat.slice(start, start + 240)}`;
}

const PORTABLE = `# Exported artifacts

Everything here is plain and yours. \`brief.md\` is the short version, for a person or any agent.

- \`projects/<id>/events/*.jsonl\`: one line for each thing that happened, oldest first.
- \`projects/<id>/objects\`: full contents, gzipped and named by their SHA-256. An event's \`body\` is that name.
- \`projects/<id>/notes\`: your notes as Markdown.
- \`projects/<id>/tracker.jsonl\`: the tracker, one line for each change. Reading it from the top gives every item.
- \`projects/<id>/whiteboard.excalidraw\`: the whiteboard, which https://excalidraw.com opens too.

To bring it back, choose Import in Artifacts and pick this folder.
`;
