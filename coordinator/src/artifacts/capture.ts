import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readGit } from "../engine/program";
import { ClaudeReader, type Raw } from "./claude";
import { diff } from "./diff";
import { MAX_FILE, type Memory } from "./memory";
import { isSecretFile } from "./redact";
import { inside, openInside, remote, repository } from "./vault";

const rest = (ms: number) => new Promise((done) => setTimeout(done, ms));

const CHUNK = 2_000_000;
/** how long the reading window may go without a sign of life; it gives one every 20 seconds */
const LEASE = 10 * 60_000;
/** the bulk of a transcript is a copy of what was sent to the model, which says nothing new */
const BULK = [
  "api-request",
  "file-history",
  "call-started",
  "atis-latch",
  "last-prompt",
  "queue-operation",
].map((type) => Buffer.from(`{"type":"${type}`));

const NOISE =
  /(?:^|[\\/])(?:\.git|node_modules|\.venv|venv|__pycache__|dist|build|out|target|\.next|\.nuxt|\.turbo|\.cache|\.svelte-kit|coverage|\.pytest_cache|\.mypy_cache|\.ruff_cache|\.idea|\.gradle|\$RECYCLE\.BIN|AppData)(?:[\\/]|$)|(?:package-lock\.json|bun\.lockb?|yarn\.lock|pnpm-lock\.yaml|uv\.lock|Cargo\.lock|poetry\.lock|desktop\.ini|Thumbs\.db|\.log|\.tmp|~|\.sw[px]|\.crdownload)$|(?:^|[\\/])~\$/i;

interface Source {
  file: string;
  size: number;
  time: number;
}

/** watches everything worth keeping and hands it to the memory */
export class Capture {
  private watchers = new Map<string, fs.FSWatcher>();
  private pending = new Map<string, NodeJS.Timeout>();
  private queue = new Set<string>();
  private reading = false;
  private stopped = false;
  private sweep: NodeJS.Timeout | null = null;
  private lock: string;
  private started = Date.now();
  private measured = 0;
  folders: string[] = [];

  constructor(
    private memory: Memory,
    private changed: () => void,
    private home = os.homedir(),
  ) {
    this.lock = path.join(memory.vault.root, "reader.lock");
  }

  get claudeDir(): string {
    return path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(this.home, ".claude"), "projects");
  }

  get brainDirs(): string[] {
    return ["antigravity", "antigravity-ide"].map((d) =>
      path.join(this.home, ".gemini", d, "brain"),
    );
  }

  get paused(): boolean {
    return this.memory.meta<number>("paused", 0) === 1;
  }

  start(folders: string[]): void {
    this.watchFolders(folders);
    const tick = async () => {
      if (this.stopped) return;
      // another window may have renamed, paused or merged something
      this.memory.vault.refresh();
      if (this.leads()) {
        this.watchHistory();
        await this.catchUp();
        this.weigh();
      }
      if (!this.stopped) this.sweep = setTimeout(tick, 20_000);
    };
    void tick();
  }

  stop(): void {
    this.stopped = true;
    if (this.sweep) clearTimeout(this.sweep);
    for (const watcher of this.watchers.values()) watcher.close();
    for (const timer of this.pending.values()) clearTimeout(timer);
    if (this.leading) fs.rmSync(this.lock, { force: true });
  }

  private leading = false;

  /** every window watches its own folders, but only one reads the shared history */
  private leads(): boolean {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        fs.writeFileSync(this.lock, String(process.pid), { flag: "wx" });
        this.leading = true;
        return true;
      } catch {
        const owner = Number(readText(this.lock));
        const touched = fs.statSync(this.lock, { throwIfNoEntry: false })?.mtimeMs ?? 0;
        if (owner === process.pid && this.leading) {
          fs.utimesSync(this.lock, new Date(), new Date());
          return true;
        }
        // after a crash its number can go to another program, which would never touch the file
        if (owner && alive(owner) && Date.now() - touched < LEASE) return false;
        fs.rmSync(this.lock, { force: true });
      }
    }
    return false;
  }

  private watch(folder: string, seen: (file: string) => void): void {
    if (this.watchers.has(folder) || !fs.existsSync(folder)) return;
    try {
      const watcher = fs.watch(folder, { recursive: true }, (_, name) => {
        if (name) seen(path.join(folder, String(name)));
      });
      // a folder can be deleted or unplugged; the next sweep picks it up again
      watcher.on("error", () => {
        watcher.close();
        this.watchers.delete(folder);
      });
      this.watchers.set(folder, watcher);
    } catch {
      // the sweep still reads it
    }
  }

  // history

  private watchHistory(): void {
    this.watch(this.claudeDir, (file) => {
      if (file.endsWith(".jsonl")) this.soon(file, 700, () => this.enqueue(file));
    });
    for (const dir of this.brainDirs)
      this.watch(dir, (file) => {
        if (file.endsWith(".md")) this.soon(file, 1500, () => this.readBrain(file));
      });
  }

  private soon(key: string, delay: number, work: () => void): void {
    clearTimeout(this.pending.get(key));
    this.pending.set(
      key,
      setTimeout(() => {
        this.pending.delete(key);
        if (this.stopped || this.paused) return;
        try {
          work();
        } catch (error) {
          this.report(error);
        }
      }, delay),
    );
  }

  /** the size on disk, which takes a moment to add up */
  private weigh(): void {
    if (this.stopped || Date.now() - this.measured < 600_000) return;
    this.measured = Date.now();
    this.memory.measure();
    this.changed();
  }

  private report(error: unknown): void {
    this.memory.setMeta("problem", `${new Date().toISOString()} ${error}`);
  }

  /** everything not read yet, newest first, so recent work is there within moments */
  async catchUp(): Promise<void> {
    if (this.paused) return;
    for (const file of this.unread()) this.queue.add(file);
    await this.drain();
    if (this.paused || this.stopped) return;
    for (const dir of this.brainDirs)
      for (const file of brainFiles(dir)) {
        try {
          this.readBrain(file);
        } catch (error) {
          this.report(error);
        }
      }
    for (const { id } of this.memory.vault.list())
      await this.readCommits(this.memory.vault.folder(id), id);
  }

  private unread(): string[] {
    const read = new Map(
      this.memory
        .all<{ path: string; size: number }>("SELECT path, size FROM sources")
        .map((s) => [s.path, s.size]),
    );
    return transcripts(this.claudeDir)
      .filter((s) => read.get(s.file) !== s.size)
      .sort((a, b) => b.time - a.time)
      .map((s) => s.file);
  }

  private enqueue(file: string): void {
    this.queue.add(file);
    void this.drain();
  }

  private async drain(): Promise<void> {
    if (this.reading) return;
    this.reading = true;
    try {
      while (this.queue.size && !this.stopped && !this.paused) {
        const [file = ""] = this.queue;
        this.queue.delete(file);
        this.measure();
        try {
          await this.readTranscript(file);
        } catch (error) {
          this.report(error);
        }
      }
    } finally {
      this.reading = false;
      this.measure();
    }
  }

  private measure(): void {
    let remaining = 0;
    for (const file of this.queue) {
      const size = fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0;
      remaining += Math.max(0, size - this.offset(file));
    }
    // the most there was to read since it was last caught up, to show how far along it is
    const backlog = remaining && Math.max(remaining, this.memory.meta("backlog", 0));
    this.memory.setMeta("remaining", remaining);
    this.memory.setMeta("backlog", backlog);
    this.changed();
  }

  private offset(file: string): number {
    return (
      this.memory.one<{ offset: number }>("SELECT offset FROM sources WHERE path = ?", file)
        ?.offset ?? 0
    );
  }

  async readTranscript(file: string): Promise<void> {
    const size = fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0;
    const { session, agent, parent } = identify(file);
    const stored = this.offset(file);
    // a file that shrank was replaced
    let offset = stored > size ? 0 : stored;
    const time = fs.statSync(file).mtimeMs;
    // a reader remembers open tool calls, so one that lags behind starts again from the safe point
    const reader = new ClaudeReader(session, agent, () => time);
    const handle = await fs.promises.open(file);
    try {
      if (offset) reader.cwd = await this.placeOf(handle, session);
      let carry: Buffer = Buffer.alloc(0);
      let raws: Raw[] = parent && !offset ? [parent] : [];
      const buffer = Buffer.allocUnsafe(CHUNK);
      while (offset + carry.length < size && !this.stopped) {
        const began = performance.now();
        const { bytesRead } = await handle.read(buffer, 0, CHUNK, offset + carry.length);
        if (!bytesRead) break;
        const data = Buffer.concat([carry, buffer.subarray(0, bytesRead)]);
        let start = 0;
        for (let end = data.indexOf(10); end >= 0; end = data.indexOf(10, start)) {
          const line = data.subarray(start, end);
          const at = offset + start;
          start = end + 1;
          if (line.length < 3 || BULK.some((b) => line.subarray(0, b.length).equals(b))) continue;
          try {
            raws.push(...reader.read(JSON.parse(line.toString("utf8")), at));
          } catch {
            // a line another program is still writing, or one we can't read
          }
        }
        offset += start;
        carry = Buffer.from(data.subarray(start));
        if (reader.cwd) {
          const done = reader.safeOffset(offset);
          const settled = offset + carry.length >= size ? size : done;
          const fresh = this.memory.ingest(
            this.homeOf(session, reader.cwd),
            this.anchor(raws, reader.cwd),
            {
              path: file,
              offset: done,
              size: settled,
            },
          );
          raws = [];
          if (fresh.length) this.changed();
        }
        // never more than about a third of one core while catching up
        if (offset < size) await rest((performance.now() - began) * 2);
      }
    } finally {
      await handle.close();
    }
  }

  /** a session belongs to the project it was started in, wherever it wanders */
  private homeOf(session: string, cwd: string): string {
    const parent = session.split("/")[0] as string;
    const known = this.memory.one<{ project: string }>(
      "SELECT project FROM sessions WHERE id = ?",
      parent,
    );
    return known?.project ?? this.memory.vault.resolve(cwd);
  }

  private async placeOf(handle: fs.promises.FileHandle, session: string): Promise<string> {
    const known = this.memory.one<{ project: string }>(
      "SELECT project FROM sessions WHERE id = ?",
      session,
    );
    if (known) return this.memory.vault.folder(known.project) || this.home;
    const { buffer } = await handle.read(Buffer.alloc(200_000), 0, 200_000, 0);
    const cwd = buffer.toString("utf8").match(/"cwd":("(?:[^"\\]|\\.)*")/)?.[1];
    return cwd ? JSON.parse(cwd) : this.home;
  }

  /** live checkpoints also note the commit they were taken on */
  private anchor(raws: Raw[], cwd: string): Raw[] {
    for (const raw of raws)
      if (raw.kind === "checkpoint" && raw.at > this.started) {
        const repo = fs.existsSync(cwd) ? repository(cwd) : null;
        if (repo) raw.ref = head(repo.git);
      }
    return raws;
  }

  readBrain(file: string): void {
    const time = Math.round(fs.statSync(file).mtimeMs);
    const source = { path: file, offset: 0, size: time };
    if (this.memory.one("SELECT 1 FROM sources WHERE path = ? AND size = ?", file, time)) return;
    const content = readText(file);
    if (!content.trim()) return;
    const [conversation = "", name = ""] = file.split(/[\\/]/).slice(-2);
    const hash = createHash("sha256").update(content).digest("hex").slice(0, 16);
    const artifact = `brain:${conversation}/${name}`;
    const id = `${artifact}:${hash}`;
    const meta = parse<{ summary?: string; updatedAt?: string }>(readText(`${file}.metadata.json`));
    const last = this.memory.one<{ id: string }>(
      "SELECT id FROM events WHERE artifact = ? ORDER BY at DESC LIMIT 1",
      artifact,
    );
    const place = mentioned(content);
    this.memory.ingest(
      place
        ? (this.memory.vault.owner(path.join(place, "x")) ?? this.memory.vault.resolve(place))
        : this.memory.vault.resolve(this.home),
      [
        {
          id,
          at: Date.parse(meta?.updatedAt ?? "") || time,
          kind: "plan",
          agent: "antigravity",
          title: content.match(/^#+\s*(.+)$/m)?.[1] ?? name,
          text: content,
          artifact,
          parent: last?.id,
          branch: "main",
        },
      ],
      source,
    );
    this.changed();
  }

  // folders open in this window

  watchFolders(folders: string[]): void {
    for (const old of this.folders)
      if (!folders.includes(old)) {
        this.watchers.get(old)?.close();
        this.watchers.delete(old);
      }
    this.folders = folders;
    for (const folder of folders) {
      if (!this.paused) this.memory.vault.mark(folder);
      this.watch(folder, (file) => {
        if (/[\\/]\.git[\\/]logs[\\/]HEAD$/.test(file)) {
          const root = path.resolve(file, "../../..");
          this.soon(file, 1500, () => void this.readCommits(root, this.memory.vault.resolve(root)));
          return;
        }
        if (NOISE.test(path.relative(folder, file)) || inside(this.memory.vault.root, file)) return;
        // long enough for an agent's own transcript to say it made the change
        this.soon(file, 4000, () => void this.readFile(file).catch((error) => this.report(error)));
      });
    }
  }

  /** keeps a saved file, unless git ignores it, it is binary, or it holds secrets */
  async readFile(file: string): Promise<void> {
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    if (!stat?.isFile() || stat.size > MAX_FILE || isSecretFile(file)) return;
    const root = this.folders.find((f) => inside(f, file)) ?? path.dirname(file);
    const repo = repository(path.dirname(file));
    if (repo && (await ignored(file))) return;
    // a link inside the project may lead to something private outside it
    const opened = openInside(root, file);
    if (!opened) return;
    let data: Buffer;
    try {
      if (isSecretFile(opened.real)) return;
      data = fs.readFileSync(opened.handle);
    } finally {
      fs.closeSync(opened.handle);
    }
    if (data.length > MAX_FILE || data.includes(0)) return;
    const { vault } = this.memory;
    const content = data.toString("utf8");
    const project = vault.owner(file) ?? vault.resolve(root);
    const artifact = `file:${vault.relative(project, file)}`;
    const last = this.memory.one<{ body: string | null }>(
      "SELECT body FROM events WHERE place = ? AND artifact = ? AND body IS NOT NULL ORDER BY at DESC LIMIT 1",
      project,
      artifact,
    );
    const kept = last?.body ? vault.read(project, last.body)?.toString("utf8") : undefined;
    const before = kept ?? (repo ? await committed(file) : undefined);
    if (before === content) return;
    const { text, added, removed } =
      before === undefined ? { text: "", added: 0, removed: 0 } : diff(before, content);
    const at = Math.round(stat.mtimeMs);
    const fresh = this.memory.ingest(project, [
      {
        id: `save:${project}:${artifact}:${at}`,
        at,
        kind: "edit",
        agent: "you",
        title: before === undefined ? "First kept" : "Saved",
        file,
        content,
        text,
        added,
        removed,
      },
    ]);
    if (fresh.length) this.changed();
  }

  async readCommits(folder: string, project: string): Promise<void> {
    const repo = folder && fs.existsSync(folder) ? repository(folder) : null;
    if (!repo) return;
    const at = head(repo.git);
    const known = `head:${repo.root}`;
    if (!at || this.memory.meta(known, "") === at) return;
    try {
      const stdout = await readGit(
        repo.root,
        [
          "log",
          "-n",
          "2000",
          "--no-merges",
          "--numstat",
          "--no-ext-diff",
          "--no-textconv",
          "--format=%x01%H%x02%ct%x02%an%x02%s%x02%b%x02",
        ],
        { maxBuffer: 64_000_000 },
      );
      const commits = stdout
        .split("\x01")
        .slice(1)
        .map((entry): Raw => {
          const [hash = "", time = "", author = "", subject = "", body = "", stat = ""] =
            entry.split("\x02");
          const files = [...stat.matchAll(/^(\d+|-)\t(\d+|-)\t(.+)$/gm)];
          const sum = (n: 1 | 2) => files.reduce((total, f) => total + (Number(f[n]) || 0), 0);
          return {
            id: `commit:${hash}`,
            at: Number(time) * 1000,
            kind: "commit",
            agent: author,
            title: subject,
            text: `${body.trim()}\n\n${files
              .map((f) => f[3])
              .slice(0, 60)
              .join("\n")}`.trim(),
            ref: hash,
            added: sum(1),
            removed: sum(2),
          };
        });
      const fresh = this.memory.ingest(project, commits);
      this.memory.setMeta(known, at);
      if (fresh.length) this.changed();
    } catch {
      // an empty repository, or no git
    }
  }
}

function readText(file: string): string {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

function parse<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function transcripts(root: string): Source[] {
  const found: Source[] = [];
  const visit = (folder: string, depth: number) => {
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory() && (depth < 2 || entry.name === "subagents")) visit(file, depth + 1);
      else if (
        entry.name.endsWith(".jsonl") &&
        (depth === 1 || /[\\/]subagents[\\/]agent-/.test(file))
      ) {
        const stat = fs.statSync(file, { throwIfNoEntry: false });
        if (stat) found.push({ file, size: stat.size, time: stat.mtimeMs });
      }
    }
  };
  visit(root, 0);
  return found;
}

/** a subagent's transcript sits in its parent's folder and is a session of its own */
function identify(file: string): { session: string; agent: string; parent: Raw | null } {
  const name = path.basename(file, ".jsonl");
  const sub = file.match(/[\\/]([^\\/]+)[\\/]subagents[\\/]/);
  if (!sub) return { session: name, agent: "claude", parent: null };
  const session = `${sub[1]}/${name.replace(/^agent-/, "")}`;
  const meta = parse<{ description?: string }>(readText(file.replace(/\.jsonl$/, ".meta.json")));
  return {
    session,
    agent: "subagent",
    parent: {
      id: `branch:${session}`,
      at: fs.statSync(file).birthtimeMs,
      kind: "session",
      session,
      agent: "subagent",
      parent: sub[1],
      title: meta?.description ?? "",
      ref: "generated",
    },
  };
}

function* brainFiles(dir: string): Generator<string> {
  for (const conversation of list(dir))
    for (const name of list(path.join(dir, conversation)))
      if (name.endsWith(".md")) yield path.join(dir, conversation, name);
}

function list(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

/** Antigravity's plans don't say which project they are for, but they link to its files */
function mentioned(content: string): string | null {
  const counts = new Map<string, number>();
  for (const [, url = ""] of content.matchAll(/file:\/\/\/([^)\s"'`>]+)/g)) {
    let folder = "";
    try {
      folder = path.dirname(decodeURI(url));
    } catch {
      continue;
    }
    // only looking at a network path would sign in to whoever it names
    if (remote(folder) || !fs.existsSync(folder)) continue;
    const root = repository(folder)?.root ?? folder;
    counts.set(root, (counts.get(root) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** the commit a checkout is on, without starting git */
export function head(git: string | null): string {
  if (!git) return "";
  const text = readText(path.join(git, "HEAD")).trim();
  const ref = text.match(/^ref: (.+)$/)?.[1];
  const packed = ref ? readText(path.join(git, "packed-refs")) : "";
  const at = ref
    ? readText(path.join(git, ref)).trim() ||
      (packed.split("\n").find((l) => l.endsWith(` ${ref}`)) ?? "").split(" ")[0]
    : text;
  // HEAD can name any file, so only a commit is ever passed on
  return at && /^[0-9a-f]{40,64}$/.test(at) ? at : "";
}

async function ignored(file: string): Promise<boolean> {
  try {
    await readGit(path.dirname(file), ["check-ignore", "-q", file]);
    return true;
  } catch {
    return false;
  }
}

async function committed(file: string): Promise<string | undefined> {
  try {
    return await readGit(
      path.dirname(file),
      ["cat-file", "blob", `HEAD:./${path.basename(file)}`],
      { maxBuffer: MAX_FILE * 2 },
    );
  } catch {
    return undefined;
  }
}
