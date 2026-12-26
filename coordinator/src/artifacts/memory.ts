import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue, type StatementSync } from "node:sqlite";
import type { Raw } from "./claude";
import type { Embedder } from "./embed";
import { isSecretFile, redact } from "./redact";
import type { Event } from "./types";
import type { Vault } from "./vault";

const SCHEMA = 1;
const INLINE = 16_000;
/** larger files are left to git */
export const MAX_FILE = 256_000;

const MEANINGFUL = new Set(["prompt", "reply", "summary", "decision", "plan", "note", "commit"]);

const TABLES = `
CREATE TABLE IF NOT EXISTS sources (path TEXT PRIMARY KEY, offset INTEGER, size INTEGER) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS events (
  row INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, project TEXT NOT NULL, place TEXT NOT NULL,
  session TEXT, at INTEGER NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL, agent TEXT, model TEXT,
  path TEXT, artifact TEXT, parent TEXT, branch TEXT, added INTEGER, removed INTEGER,
  body TEXT, ref TEXT, images TEXT
);
CREATE INDEX IF NOT EXISTS by_project ON events (project, day);
CREATE INDEX IF NOT EXISTS by_session ON events (session, at);
CREATE INDEX IF NOT EXISTS by_day ON events (day);
CREATE INDEX IF NOT EXISTS by_kind ON events (kind, at);
CREATE INDEX IF NOT EXISTS by_artifact ON events (place, artifact, at) WHERE artifact IS NOT NULL;
CREATE VIRTUAL TABLE IF NOT EXISTS texts USING fts5(title, text, tokenize = 'porter unicode61');
CREATE TABLE IF NOT EXISTS vectors (row INTEGER PRIMARY KEY, v BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS links (project TEXT, session TEXT, PRIMARY KEY (project, session)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, project TEXT, title TEXT, rank INTEGER, agent TEXT, model TEXT,
  parent TEXT, parentEvent TEXT, started INTEGER, last INTEGER,
  turns INTEGER DEFAULT 0, added INTEGER DEFAULT 0, removed INTEGER DEFAULT 0
) WITHOUT ROWID;`;

const DERIVED = ["events", "texts", "vectors", "links", "sessions"];

export const localDay = (at: number): string => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const TITLE_RANK: Record<string, number> = { asked: 1, generated: 2, chosen: 3 };

/** writes events to the vault and keeps an index of them, which can always be rebuilt */
export class Memory {
  readonly db: DatabaseSync;
  private statements = new Map<string, StatementSync>();

  constructor(
    readonly vault: Vault,
    readonly embedder: Embedder,
  ) {
    this.db = new DatabaseSync(path.join(vault.root, "index.sqlite"), { timeout: 15_000 });
    // several windows share this file
    this.db.exec(
      "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA cache_size = -32000",
    );
    const { user_version: version } = this.db.prepare("PRAGMA user_version").get() as {
      user_version: number;
    };
    if (version !== SCHEMA) this.rebuild();
  }

  close(): void {
    this.db.close();
  }

  sql(text: string): StatementSync {
    let statement = this.statements.get(text);
    if (!statement) {
      statement = this.db.prepare(text);
      this.statements.set(text, statement);
    }
    return statement;
  }

  all<T>(text: string, ...args: SQLInputValue[]): T[] {
    return this.sql(text).all(...args) as T[];
  }

  one<T>(text: string, ...args: SQLInputValue[]): T | undefined {
    return this.sql(text).get(...args) as T | undefined;
  }

  meta<T extends number | string>(key: string, fallback: T): T {
    return this.one<{ value: T }>("SELECT value FROM meta WHERE key = ?", key)?.value ?? fallback;
  }

  setMeta(key: string, value: number | string): void {
    this.sql("INSERT OR REPLACE INTO meta VALUES (?, ?)").run(key, value);
  }

  transaction<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /** drops everything derived and reads the vault again */
  rebuild(): void {
    this.statements.clear();
    this.db.exec("BEGIN IMMEDIATE");
    for (const table of DERIVED) this.db.exec(`DROP TABLE IF EXISTS ${table}`);
    this.db.exec(`${TABLES} PRAGMA user_version = ${SCHEMA};`);
    this.db.exec("COMMIT");
    this.vault.reload();
    for (const { id } of this.vault.list())
      for (const member of this.vault.family(id)) this.index(member, this.vault.events(member));
    this.changedAll();
  }

  /** other windows hold a copy of the vectors; this tells them to read it again */
  changedAll(): void {
    this.setMeta("generation", Date.now());
  }

  /** adds to the index what the vault already holds */
  index(project: string, events: Iterable<Event>): number {
    let batch: Event[] = [];
    let count = 0;
    const flush = () => {
      this.transaction(() => {
        for (const event of batch) if (this.insert(project, event)) count++;
      });
      batch = [];
    };
    for (const event of events) if (batch.push(event) >= 2000) flush();
    flush();
    return count;
  }

  /** keeps what is new, vault first, so a crash in between is repaired by reading again */
  ingest(
    home: string,
    raws: Raw[],
    source?: { path: string; offset: number; size: number },
  ): Event[] {
    const paused = this.vault.get(home)?.paused;
    const events: Event[] = [];
    const seen = new Set<string>();
    for (const raw of paused ? [] : raws) {
      if (seen.has(raw.id)) continue;
      seen.add(raw.id);
      const before = this.one<{ session: string | null }>(
        "SELECT session FROM events WHERE id = ?",
        raw.id,
      );
      if (!before) events.push(this.settle(home, raw));
      // a session that starts with another one's messages grew out of it
      else if (raw.session && before.session && before.session !== raw.session)
        events.push(...this.branched(raw, before.session));
    }
    for (const event of [...events]) events.push(...this.continued(event));
    const fresh = events.filter((e, i) => events.findLastIndex((other) => other.id === e.id) === i);
    if (fresh.length) this.vault.append(home, fresh);
    if (fresh.length || source)
      this.transaction(() => {
        for (const event of fresh) this.insert(home, event);
        if (source)
          this.sql("INSERT OR REPLACE INTO sources VALUES (?, ?, ?)").run(
            source.path,
            source.offset,
            source.size,
          );
      });
    return fresh;
  }

  private branched(raw: Raw, parent: string): Event[] {
    const known = this.one<{ parent: string | null }>(
      "SELECT parent FROM sessions WHERE id = ?",
      raw.session as string,
    );
    // copies of a parent's messages arrive in order, so the last one is where they part
    if (known?.parent && known.parent !== parent) return [];
    return [
      {
        id: `branch:${raw.session}`,
        at: raw.at,
        kind: "session",
        session: raw.session,
        agent: raw.agent,
        parent,
        ref: raw.id,
      },
    ];
  }

  /** a prompt that opened a context pack names the moment it carries on from */
  private continued(event: Event): Event[] {
    const from = event.kind === "prompt" && event.text?.match(/\(artifacts:([^\s)]+)\)/)?.[1];
    const source = from
      ? this.one<{ session: string | null }>("SELECT session FROM events WHERE id = ?", from)
          ?.session
      : null;
    if (!from || !source || source === event.session) return [];
    return [
      {
        id: `branch:${event.session}`,
        at: event.at,
        kind: "session",
        session: event.session,
        agent: event.agent === "you" ? "claude" : event.agent,
        parent: source,
        ref: from,
      },
    ];
  }

  private settle(home: string, raw: Raw): Event {
    const { file, content, pictures, ...rest } = raw;
    const event: Event = rest;
    if (event.title) event.title = redact(event.title).slice(0, 300);
    if (event.text !== undefined) {
      const text = redact(event.text);
      event.text = text;
      if (text.length > INLINE) {
        event.text = text.slice(0, INLINE);
        if (content === undefined) event.body = this.put(home, text);
      }
    }
    if (pictures) event.images = pictures.map((p) => this.put(home, Buffer.from(p, "base64")));
    if (file) {
      const place = this.vault.owner(file) ?? home;
      event.path = this.vault.relative(place, file);
      event.artifact = `file:${event.path}`;
      if (place !== home) event.touches = place;
      const secret = isSecretFile(file);
      if (secret) event.text = "";
      // a file with a secret in it is not kept: putting it back would write the redacted copy
      if (
        content !== undefined &&
        !secret &&
        content.length <= MAX_FILE &&
        redact(content) === content
      )
        event.body = this.put(place, content);
    }
    return event;
  }

  private put(project: string, content: string | Buffer): string {
    return this.vault.put(project, content);
  }

  /** what the memory takes up on disk, measured now and then */
  measure(): void {
    let bytes = 0;
    const visit = (folder: string) => {
      for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        const at = path.join(folder, entry.name);
        if (entry.isDirectory()) visit(at);
        else bytes += fs.statSync(at, { throwIfNoEntry: false })?.size ?? 0;
      }
    };
    visit(this.vault.root);
    this.setMeta("bytes", bytes);
  }

  private insert(member: string, event: Event): boolean {
    const project = this.vault.current(member);
    const place = event.touches ? this.vault.current(event.touches) : project;
    if (event.kind === "edit" && this.echo(place, event)) return false;
    const branchPoint = event.kind === "session" && event.parent !== undefined;
    const { changes, lastInsertRowid: row } = this.sql(
      `INSERT INTO events (id, project, place, session, at, day, kind, agent, model, path, artifact,
         parent, branch, added, removed, body, ref, images)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
    ).run(
      event.id,
      project,
      place,
      event.session ?? null,
      event.at,
      localDay(event.at),
      event.kind,
      event.agent ?? null,
      event.model ?? null,
      event.path ?? null,
      event.artifact ?? null,
      event.parent ?? null,
      event.branch ?? null,
      event.added ?? null,
      event.removed ?? null,
      event.body ?? null,
      event.ref ?? null,
      event.images ? JSON.stringify(event.images) : null,
    );
    if (!changes) {
      // the branch point moves forward as more of the shared part is read
      if (branchPoint) this.session(project, event);
      return false;
    }
    const { title = "", text = "", path: file = "" } = event;
    this.sql("INSERT INTO texts (rowid, title, text) VALUES (?, ?, ?)").run(
      row,
      file ? `${title} ${file}` : title,
      event.kind === "command" ? text.slice(0, 4000) : text,
    );
    if (MEANINGFUL.has(event.kind)) {
      const vector = this.embedder.embed(`${title}\n${text}`);
      if (vector) this.sql("INSERT INTO vectors VALUES (?, ?)").run(row, vector);
    }
    if (event.session) {
      this.session(project, event);
      if (place !== project)
        this.sql("INSERT OR IGNORE INTO links VALUES (?, ?)").run(place, event.session);
    }
    return true;
  }

  /** an agent's edit is seen twice, by its transcript and on disk; the one that knows who wins */
  private echo(place: string, event: Event): boolean {
    if (!event.body || !event.artifact) return false;
    const twin = this.one<{ row: number; session: string | null }>(
      `SELECT row, session FROM events WHERE place = ? AND artifact = ? AND body = ?
         AND at BETWEEN ? AND ? AND id != ? LIMIT 1`,
      place,
      event.artifact,
      event.body,
      event.at - 300_000,
      event.at + 300_000,
      event.id,
    );
    if (!twin) return false;
    if (!event.session) return true;
    if (twin.session) return false;
    this.sql("DELETE FROM events WHERE row = ?").run(twin.row);
    this.sql("DELETE FROM texts WHERE rowid = ?").run(twin.row);
    return false;
  }

  private session(project: string, event: Event): void {
    const asked = event.kind === "prompt" ? (event.text ?? "") : "";
    const title = event.kind === "session" ? (event.title ?? "") : titleFrom(asked);
    const rank = title
      ? (TITLE_RANK[event.kind === "session" ? (event.ref ?? "") : "asked"] ?? 1)
      : 0;
    const news = event.kind !== "session";
    this.sql(
      `INSERT INTO sessions (id, project, title, rank, agent, model, parent, parentEvent, started, last, turns, added, removed)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9, ?10, ?11, ?12)
       ON CONFLICT (id) DO UPDATE SET
         title = CASE WHEN ?4 > rank OR (?4 = rank AND ?4 > 1) THEN ?3 ELSE title END,
         rank = max(rank, ?4),
         agent = CASE WHEN ?5 = 'you' THEN agent ELSE coalesce(?5, agent) END,
         model = coalesce(?6, model),
         parent = coalesce(?7, parent), parentEvent = coalesce(?8, parentEvent),
         started = CASE WHEN ?13 THEN min(started, ?9) ELSE started END,
         last = CASE WHEN ?13 THEN max(last, ?9) ELSE last END,
         turns = turns + ?10, added = added + ?11, removed = removed + ?12`,
    ).run(
      event.session as string,
      project,
      title,
      rank,
      event.agent === "you" ? null : (event.agent ?? null),
      event.model || null,
      event.kind === "session" ? (event.parent ?? null) : null,
      event.kind === "session" && event.parent ? (event.ref ?? null) : null,
      event.at,
      event.kind === "prompt" ? 1 : 0,
      event.added ?? 0,
      event.removed ?? 0,
      news ? 1 : 0,
    );
  }

  /** follows a merge or a rename of ids through the index */
  move(from: string, into: string): void {
    this.transaction(() => {
      this.sql("UPDATE events SET project = ? WHERE project = ?").run(into, from);
      this.sql("UPDATE events SET place = ? WHERE place = ?").run(into, from);
      this.sql("UPDATE sessions SET project = ? WHERE project = ?").run(into, from);
      this.sql("UPDATE OR IGNORE links SET project = ? WHERE project = ?").run(into, from);
    });
  }

  forget(project: string): void {
    this.transaction(() => {
      for (const table of ["texts", "vectors"])
        this.sql(
          `DELETE FROM ${table} WHERE rowid IN (SELECT row FROM events WHERE project = ?)`,
        ).run(project);
      this.sql("DELETE FROM events WHERE project = ?").run(project);
      this.sql("DELETE FROM sessions WHERE project = ?").run(project);
      this.sql(
        "DELETE FROM links WHERE project = ? OR session NOT IN (SELECT id FROM sessions)",
      ).run(project);
    });
    this.changedAll();
  }
}

/** the first thing asked, without the tags a coordinator wraps it in */
const titleFrom = (text: string): string => {
  const brief = text.match(/<brief>\s*([\s\S]*?)\s*<\/brief>/)?.[1] ?? text;
  const plain = brief
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > 90 ? `${plain.slice(0, 88).replace(/\s\S*$/, "")}…` : plain;
};
