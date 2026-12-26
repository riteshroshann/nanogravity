import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { Capture } from "../src/artifacts/capture";
import { diff } from "../src/artifacts/diff";
import { Embedder } from "../src/artifacts/embed";
import { Memory } from "../src/artifacts/memory";
import { isSecretFile, redact } from "../src/artifacts/redact";
import { Vault } from "../src/artifacts/vault";
import { Views } from "../src/artifacts/views";
import { history } from "./history";

const embedder = new Embedder(path.join(import.meta.dir, "..", "media", "model.bin"));
const config = process.env.CLAUDE_CONFIG_DIR;
const open = new Set<Memory>();
let base = "";

// not under temp, which the vault treats as one project, nor in this repository, whose
// .git would claim every plain folder
beforeAll(() => {
  base = fs.mkdtempSync(path.join(os.homedir(), ".artifacts-test-"));
  delete process.env.CLAUDE_CONFIG_DIR;
});
afterEach(() => {
  for (const memory of open) memory.close();
  open.clear();
});
afterAll(() => {
  if (config !== undefined) process.env.CLAUDE_CONFIG_DIR = config;
  fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

function world(dir = fs.mkdtempSync(path.join(base, "w-"))) {
  const vault = new Vault(path.join(dir, "vault"));
  const memory = new Memory(vault, embedder);
  open.add(memory);
  const views = new Views(memory, () => null);
  const home = path.join(dir, "home");
  const capture = new Capture(memory, () => {}, home);
  const folder = (name: string) => {
    const made = path.join(dir, name);
    fs.mkdirSync(made, { recursive: true });
    return made;
  };
  const count = () => memory.one<{ n: number }>("SELECT count(*) AS n FROM events")?.n ?? 0;
  const close = () => {
    memory.close();
    open.delete(memory);
  };
  return { dir, vault, memory, views, home, capture, folder, count, close };
}
type World = ReturnType<typeof world>;

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
    cwd,
    windowsHide: true,
    stdio: "pipe",
  });

let clock = Date.now() - 60_000;
/** saves with a time of its own, as two real saves would have */
function write(file: string, content: string | Buffer): string {
  fs.writeFileSync(file, content);
  clock += 1000;
  fs.utimesSync(file, new Date(clock), new Date(clock));
  return file;
}

const note = (w: World, project: string, content: string, over = {}) =>
  w.views.saveNote({
    project,
    artifact: null,
    title: "",
    content,
    parent: null,
    branch: "main",
    agent: "you",
    ...over,
  });

/** every byte the vault holds, unzipped */
function everything(folder: string): string {
  return fs
    .readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && !e.name.startsWith("index.sqlite"))
    .map((e) => {
      const data = fs.readFileSync(path.join(e.parentPath, e.name));
      return (e.name.endsWith(".gz") ? gunzipSync(data) : data).toString("utf8");
    })
    .join("\n");
}

/** puts a unified diff back onto the old text */
function apply(before: string[], text: string): string[] {
  const out: string[] = [];
  let at = 0;
  for (const line of text ? text.split("\n") : []) {
    const head = line.match(/^@@ -(\d+),(\d+) \+(\d+),(\d+) @@$/);
    if (head) {
      const start = Number(head[1]) - (head[2] === "0" ? 0 : 1);
      out.push(...before.slice(at, start));
      at = start;
      expect(out.length).toBe(Number(head[3]) - (head[4] === "0" ? 0 : 1));
    } else if (line[0] === "+") out.push(line.slice(1));
    else {
      expect(line.slice(1)).toBe(before[at] as string);
      if (line[0] === " ") out.push(line.slice(1));
      at++;
    }
  }
  return [...out, ...before.slice(at)];
}

describe("diff", () => {
  test("applying a diff to the old text gives the new one", () => {
    let seed = 7;
    const random = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    const line = () => `l${random(6)}`;
    for (let run = 0; run < 400; run++) {
      const before = Array.from({ length: random(40) }, line);
      const after = [...before];
      for (let edit = random(8); edit > 0; edit--)
        after.splice(
          random(after.length + 1),
          random(4),
          ...Array.from({ length: random(4) }, line),
        );
      const result = diff(before.join("\n"), after.join("\n"));
      expect(apply(before, result.text)).toEqual(after);
      const signs = result.text.split("\n").map((l) => l[0]);
      expect(result.added).toBe(signs.filter((s) => s === "+").length);
      expect(result.removed).toBe(signs.filter((s) => s === "-").length);
      expect(result.added - result.removed).toBe(after.length - before.length);
    }
  });

  test("texts too different to match are replaced whole", () => {
    const before = Array.from({ length: 2000 }, (_, i) => `a${i}`);
    const after = Array.from({ length: 1800 }, (_, i) => `b${i}`);
    const result = diff(before.join("\n"), after.join("\n"));
    expect(result).toMatchObject({ added: 1800, removed: 2000 });
    expect(apply(before, result.text)).toEqual(after);
    expect(diff("a\r\nb\r\n", "a\nb\n")).toMatchObject({ added: 0, removed: 0 });
  });
});

describe("redact", () => {
  test("common secrets are removed", () => {
    const x = "A1b2C3d4E5f6G7h8J9k0L1m2N3p4Q5r6S7t8";
    const secrets = [
      `sk-ant-${x}`,
      `ghp_${x}`,
      "AKIAIOSFODNN7EXAMPLE",
      `AIza${x.slice(0, 35)}`,
      `xoxb-${x}`,
      `eyJ${x}.${x}.${x}`,
      `-----BEGIN RSA PRIVATE KEY-----\n${x}\n-----END RSA PRIVATE KEY-----`,
    ];
    for (const secret of secrets) expect(redact(`use ${secret} now`)).not.toContain(secret);
    expect(redact(`Authorization: Bearer ${x}`)).not.toContain(x);
    expect(redact("postgres://me:hunter2pass@db/x")).not.toContain("hunter2pass");
    expect(redact('password = "c0rrect-h0rse-9"')).not.toContain("c0rrect");
    expect(redact(`API_KEY=${x}`)).not.toContain(x);
  });

  test("code that only names a secret is untouched", () => {
    const code = [
      "const token = process.env.GITHUB_TOKEN;",
      "const password = getPassword();",
      "function login(user: string, password: string) {}",
      "const secret = config.clientSecret;",
      "api_key: $API_KEY",
      "const max_tokens = 4096;",
    ].join("\n");
    expect(redact(code)).toBe(code);
  });

  test("indexing and snake_case names are not mistaken for secrets", () => {
    for (const code of [
      "const token = tokens[index];",
      "const password = form.confirm_password;",
      'const token = req.headers["authorization"];',
    ])
      expect(redact(code)).toBe(code);
  });

  test("files made to hold secrets are known by name", () => {
    for (const file of [".env", "a/.env.local", "id_rsa", "server.pem", "credentials.json"])
      expect(isSecretFile(file)).toBe(true);
    for (const file of [".env.example", "src/environment.ts", "tokens.css", "README.md"])
      expect(isSecretFile(file)).toBe(false);
  });
});

describe("identity", () => {
  test("a repository keeps its id when it is moved or copied elsewhere", () => {
    const w = world();
    const repo = w.folder("repo");
    git(repo, "init", "-q");
    const id = w.vault.mark(repo);
    const moved = path.join(w.folder("elsewhere"), "moved");
    // a copy has a new inode, so only the mark can say what it is
    fs.cpSync(repo, moved, { recursive: true });
    fs.rmSync(repo, { recursive: true, force: true });
    expect(new Vault(w.vault.root).resolve(moved)).toBe(id);
  });

  test("a plain folder keeps its id and takes its new name", () => {
    const w = world();
    const before = w.folder("draft");
    const id = w.vault.resolve(before);
    const after = path.join(w.dir, "final");
    fs.renameSync(before, after);
    const vault = new Vault(w.vault.root);
    expect(vault.resolve(after)).toBe(id);
    expect(vault.get(id)?.name).toBe("final");
    expect(vault.list()).toHaveLength(1);
  });

  test("worktrees belong to the main checkout, even after they are gone", () => {
    const w = world();
    const repo = w.folder("main");
    git(repo, "init", "-q");
    git(repo, "commit", "-q", "--allow-empty", "-m", "start");
    const tree = path.join(w.dir, "tree");
    git(repo, "worktree", "add", "-q", tree);
    const id = w.vault.resolve(repo);
    expect(w.vault.resolve(tree)).toBe(id);
    expect(w.vault.resolve(path.join(repo, ".claude", "worktrees", "gone"))).toBe(id);
  });

  test("find never creates a project", () => {
    const w = world();
    const known = w.folder("known");
    expect(w.vault.find(known)).toBeNull();
    expect(w.vault.find(path.join(w.dir, "missing"))).toBeNull();
    expect(w.vault.list()).toHaveLength(0);
    const id = w.vault.resolve(known);
    expect(w.vault.find(w.folder("known/deep"))).toBe(id);
    expect(w.vault.list()).toHaveLength(1);
  });

  test("merging shows a project's events under the target", () => {
    const w = world();
    const from = w.vault.resolve(w.folder("old"));
    const into = w.vault.resolve(w.folder("new"));
    const old = w.vault.get(from);
    if (old) w.vault.save({ ...old, mergedInto: into });
    note(w, from, "Ship the pelican feature");
    expect(w.vault.list().map((p) => p.id)).toEqual([into]);
    expect(w.views.artifacts(into)).toHaveLength(1);
    expect(w.views.search("pelican", into)[0]?.entry.project).toBe(into);
    const rows = w.views.timeline(into, null).days.flatMap((d) => d.rows);
    expect(rows).toMatchObject([{ type: "event", entry: { kind: "note" } }]);
    expect(w.vault.find(path.join(w.dir, "old"))).toBe(into);
  });
});

/** one finished turn with a file written and a choice made */
async function talk(w: World) {
  const cwd = w.folder("app");
  const h = history(w.home, "s1", cwd);
  h.write(
    h.ask("Add a dark theme to the settings page"),
    ...h.created(path.join(cwd, "theme.css"), "body {\n  color: white;\n}\n"),
    ...h.decide("Which accent colour?", "Teal"),
    h.reply("The dark theme is in."),
  );
  await w.capture.readTranscript(h.file);
  return { h, cwd, project: w.vault.resolve(cwd) };
}

describe("transcripts", () => {
  test("prompt, edit, decision and reply are read once", async () => {
    const w = world();
    const { h, project } = await talk(w);
    const view = w.views.session("s1");
    expect(view?.session).toMatchObject({ project, turns: 1, added: 3 });
    expect(view?.entries.map((e) => e.kind)).toEqual([
      "prompt",
      "edit",
      "decision",
      "reply",
      "checkpoint",
    ]);
    expect(view?.entries[1]).toMatchObject({ path: "theme.css", title: "Created" });
    expect(w.views.decisions(project)[0]).toMatchObject({
      title: "Which accent colour?",
      text: "Teal",
    });
    const before = w.count();
    await w.capture.readTranscript(h.file);
    w.memory.db.exec("DELETE FROM sources");
    await w.capture.readTranscript(h.file);
    expect(w.count()).toBe(before);
    expect([...w.vault.events(project)]).toHaveLength(before);
  });

  test("appended lines are picked up", async () => {
    const w = world();
    const { h } = await talk(w);
    const before = w.count();
    h.write(h.ask("Now the sidebar too"));
    await w.capture.readTranscript(h.file);
    expect(w.count()).toBe(before + 1);
    expect(w.views.session("s1")?.session.turns).toBe(2);
  });

  test("a session that starts with another's messages is its branch", async () => {
    const w = world();
    const { h, cwd } = await talk(w);
    const second = history(w.home, "s2", cwd);
    second.write(
      ...fs
        .readFileSync(h.file, "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l) as object),
      second.ask("Try a light theme instead"),
    );
    await w.capture.readTranscript(second.file);
    const view = w.views.session("s2");
    expect(view?.session).toMatchObject({ parent: "s1", parentEvent: "s1-6:end" });
    expect(view?.entries.map((e) => e.text)).toEqual(["Try a light theme instead"]);
    expect(w.views.session("s1")?.children.map((c) => c.id)).toEqual(["s2"]);
  });
});

describe("saved files", () => {
  test("a save keeps a version; binary, secret and ignored files are left alone", async () => {
    const w = world();
    const repo = w.folder("repo");
    git(repo, "init", "-q");
    fs.writeFileSync(path.join(repo, ".gitignore"), "private.txt\n");
    const file = write(path.join(repo, "a.txt"), "one\n");
    await w.capture.readFile(file);
    await w.capture.readFile(write(file, "one\ntwo\n"));
    const project = w.vault.resolve(repo);
    const view = w.views.artifact(project, "file:a.txt");
    expect(view?.versions.map((v) => v.added)).toEqual([0, 1]);
    expect(w.views.version(view?.versions[0]?.id ?? "")?.content).toBe("one\n");
    expect(w.views.version(view?.versions[1]?.id ?? "")?.diff).toContain("+two");
    const before = w.count();
    for (const [name, content] of [
      ["b.bin", Buffer.from([1, 0, 2])],
      [".env", "A=1"],
      ["private.txt", "mine"],
    ] as const)
      await w.capture.readFile(write(path.join(repo, name), content));
    expect(w.count()).toBe(before);
  });

  test("a secret in a saved file never reaches the vault", async () => {
    const w = world();
    const key = `ghp_${"a1B2".repeat(9)}`;
    const file = write(path.join(w.folder("plain"), "app.ts"), "export {};\n");
    await w.capture.readFile(file);
    await w.capture.readFile(write(file, `const k = "${key}";\n`));
    expect(w.count()).toBe(2);
    expect(everything(w.vault.root)).not.toContain(key);
  });

  for (const first of ["transcript", "disk"] as const)
    test(`an agent's edit and its save count once, ${first} first`, async () => {
      const w = world();
      const cwd = w.folder("app");
      const file = path.join(cwd, "x.ts");
      fs.writeFileSync(file, "export const x = 1;\n");
      const h = history(w.home, "s1", cwd);
      h.write(h.ask("Write x"), ...h.created(file, "export const x = 1;\n"));
      const steps = [() => w.capture.readTranscript(h.file), () => w.capture.readFile(file)];
      for (const step of first === "disk" ? steps.reverse() : steps) await step();
      const view = w.views.artifact(w.vault.resolve(cwd), "file:x.ts");
      expect(view?.versions.map((v) => v.session)).toEqual(["s1"]);
    });
});

describe("notes", () => {
  test("versions branch from an old one and diff against their parent", () => {
    const w = world();
    const project = w.vault.resolve(w.folder("p"));
    const one = note(w, project, "# Plan\nfirst");
    const over = { artifact: one.artifact, parent: one.version };
    note(w, project, "# Plan\nfirst\nsecond", over);
    const other = note(w, project, "# Plan\nanother", { ...over, branch: "idea" });
    const view = w.views.artifact(project, one.artifact);
    expect(view?.artifact).toMatchObject({ kind: "note", title: "Plan", versions: 3 });
    expect(view?.versions[2]).toMatchObject({ parent: one.version, branch: "idea" });
    const shown = w.views.version(other.version);
    expect(shown?.content).toBe("# Plan\nanother");
    expect(shown?.diff).toContain("-first\n+another");
    expect(shown?.diff).not.toContain("second");
  });

  test("a paused project refuses, and forget removes everything", () => {
    const w = world();
    const project = w.vault.resolve(w.folder("p"));
    note(w, project, "walrus migration notes");
    w.views.pauseProject(project, true);
    expect(() => note(w, project, "more")).toThrow("paused");
    expect(w.count()).toBe(1);
    w.views.forget(project);
    expect(w.count()).toBe(0);
    expect(fs.existsSync(path.join(w.vault.projectsDir, project))).toBe(false);
    expect(w.views.search("walrus", null)).toEqual([]);
    expect(w.views.overview().projects).toEqual([]);
  });

  test("a secret in a note never reaches the vault", () => {
    const w = world();
    const key = `ghp_${"a1B2".repeat(9)}`;
    note(w, w.vault.resolve(w.folder("p")), `Deploy with ${key}`);
    expect(everything(w.vault.root)).not.toContain(key);
  });
});

test("search finds by word and by meaning, within a project", () => {
  const w = world();
  const web = w.vault.resolve(w.folder("web"));
  const food = w.vault.resolve(w.folder("food"));
  note(w, web, "The automobile engine needs repair");
  note(w, food, "A recipe for banana bread with walnuts");
  const titles = (query: string, project: string | null = null) =>
    w.views.search(query, project).map((h) => h.entry.title);
  expect(titles("banana")).toEqual(["A recipe for banana bread with walnuts"]);
  expect(titles("fix my car motor")[0]).toBe("The automobile engine needs repair");
  expect(titles("banana", web)).toEqual([]);
  expect(titles("fix my car motor", food)).toEqual([]);
});

test("export, import and a rebuilt index all hold the same memory", async () => {
  const w = world();
  const { project, cwd } = await talk(w);
  const long = "a long line of notes\n".repeat(1500);
  const { version } = note(w, project, long);
  await w.capture.readFile(write(path.join(cwd, "extra.md"), "# Extra\n"));
  const events = (at: World) =>
    [...at.vault.events(project)].sort((a, b) => (a.id < b.id ? -1 : 1));
  const target = w.views.exportProject(project, w.folder("out"));

  const fresh = world();
  expect(fresh.views.importFolder(target)).toBe(w.count());
  // anyone can write an export, so a note in one only says that it is yours
  const signed = events(w).map((e) => (e.kind === "note" ? { ...e, agent: "you (imported)" } : e));
  expect(events(fresh)).toEqual(signed);
  expect(fresh.views.version(version)?.content).toBe(long);
  for (const { body } of events(w))
    if (body) expect(fresh.vault.read(project, body)).toEqual(w.vault.read(project, body));
  expect(fresh.views.importFolder(target)).toBe(0);

  const count = w.count();
  w.close();
  for (const end of ["", "-wal", "-shm"])
    fs.rmSync(path.join(w.vault.root, `index.sqlite${end}`), { force: true });
  const again = world(w.dir);
  expect(again.count()).toBe(count);
  expect(again.views.version(version)?.content).toBe(long);
  expect(again.views.session("s1")?.session.turns).toBe(1);
});

test("a pack tells the story, and the session that opens it branches from there", async () => {
  const w = world();
  const { cwd } = await talk(w);
  const { file, prompt } = w.views.pack("s1-6:0");
  const text = fs.readFileSync(file, "utf8");
  expect(text).toContain("Add a dark theme to the settings page");
  expect(text).toContain("Which accent colour? **Teal**");
  expect(prompt).toContain("(artifacts:s1-6:0)");
  const next = history(w.home, "s3", cwd);
  next.write(next.ask(prompt));
  await w.capture.readTranscript(next.file);
  expect(w.views.session("s3")?.session).toMatchObject({ parent: "s1", parentEvent: "s1-6:0" });
});

/** two projects, each with a document of its own, and one conversation from each */
async function pair(w: World) {
  const make = async (name: string) => {
    const cwd = w.folder(name);
    const project = w.vault.resolve(cwd);
    const h = history(w.home, name, cwd);
    h.write(
      h.ask(`Plan the ${name} launch`),
      ...h.created(path.join(cwd, `${name}.md`), `# The ${name} plan\n\nShip ${name} first.\n`),
      ...h.decide(`When does ${name} ship?`, "Friday"),
      h.reply(`The ${name} plan is written.`),
    );
    await w.capture.readTranscript(h.file);
    return { cwd, project, h };
  };
  return { alpha: await make("alpha"), beta: await make("beta") };
}

/** what a board shows, as names */
const shown = (w: World, project: string) => {
  const board = w.views.board(project);
  return {
    papers: board.papers.map((p) => p.title),
    documents: board.documents,
    sessions: board.sessions.map((s) => [s.session.id, s.papers.map((p) => p.title)]),
  };
};

describe("one project at a time", () => {
  test("a board, search and decisions hold only their own project", async () => {
    const w = world();
    const { alpha, beta } = await pair(w);
    for (const [own, name] of [
      [alpha, "alpha"],
      [beta, "beta"],
    ] as const) {
      const title = `The ${name} plan`;
      expect(shown(w, own.project)).toEqual({
        papers: [title],
        documents: 1,
        sessions: [[name, [title]]],
      });
      const hits = w.views.search("plan launch ship", own.project);
      expect(hits.length).toBeGreaterThan(0);
      expect(new Set(hits.map((h) => h.entry.project))).toEqual(new Set([own.project]));
      expect(w.views.decisions(own.project).map((d) => d.title)).toEqual([
        `When does ${name} ship?`,
      ]);
    }
  });

  test("a conversation from elsewhere brings only the document it changed here", async () => {
    const w = world();
    const { alpha, beta } = await pair(w);
    alpha.h.write(
      alpha.h.ask("Tell beta about it"),
      ...alpha.h.created(path.join(beta.cwd, "handover.md"), "# Handover\n\nOver to you.\n"),
    );
    await w.capture.readTranscript(alpha.h.file);
    const board = shown(w, beta.project);
    expect(board.papers.sort()).toEqual(["Handover", "The beta plan"]);
    expect(board.documents).toBe(2);
    expect(board.sessions).toEqual([["beta", ["The beta plan"]]]);
    expect(w.views.brief(beta.project)).not.toContain("alpha");
    expect(w.views.decisions(beta.project)).toHaveLength(1);
    const found = w.views.search("alpha beta handover", beta.project);
    expect(found.map((h) => h.sessionTitle)).not.toContain("Plan the alpha launch");
    expect(w.views.artifact(beta.project, "file:handover.md")?.versions[0]?.session).toBeNull();
    const rows = w.views.timeline(beta.project, null).days.flatMap((d) => d.rows);
    expect(rows.map((r) => r.type).sort()).toEqual(["files", "session"]);
    expect(shown(w, alpha.project).papers).toEqual(["The alpha plan"]);
  });

  test("a file outside every project is not one of its files", async () => {
    const w = world();
    const { alpha } = await pair(w);
    alpha.h.write(...alpha.h.created(path.join(w.dir, "loose.md"), "# Loose\n"));
    await w.capture.readTranscript(alpha.h.file);
    expect(shown(w, alpha.project).papers).toEqual(["The alpha plan"]);
  });

  test("a file made to hold secrets is never previewed", async () => {
    const w = world();
    const { alpha } = await pair(w);
    const file = write(path.join(alpha.cwd, "secrets.md"), "# Keys\n\nhunter2 is the password\n");
    alpha.h.write(...alpha.h.created(file, fs.readFileSync(file, "utf8")));
    await w.capture.readTranscript(alpha.h.file);
    expect(JSON.stringify(w.views.board(alpha.project))).not.toContain("hunter2");
  });

  test("a subagent's document belongs to the conversation that sent it", async () => {
    const w = world();
    const { alpha, beta } = await pair(w);
    const sub = history(w.home, "alpha/subagents/agent-1", alpha.cwd);
    sub.write(
      sub.ask("Write up the research"),
      ...sub.created(path.join(alpha.cwd, "research.md"), "# Research\n\nFindings.\n"),
    );
    await w.capture.readTranscript(sub.file);
    const board = shown(w, alpha.project);
    expect(board.sessions).toHaveLength(1);
    expect(board.sessions[0]?.[0]).toBe("alpha");
    expect([...(board.sessions[0]?.[1] ?? [])].sort()).toEqual(["Research", "The alpha plan"]);
    expect(shown(w, beta.project).papers).toEqual(["The beta plan"]);
  });
});

test("a document is named and opened by what it says", async () => {
  const w = world();
  const cwd = w.folder("app");
  for (const [name, content] of [
    ["heading.md", "# The **big** idea\n\nIt starts here.\n"],
    ["matter.md", "---\nlayout: post\n---\n\n# After the matter\n\nBody text.\n"],
    ["page.html", "<head><title>Launch page</title><style>p{}</style></head><p>Hello there</p>"],
    ["bare.txt", "No heading at all.\n"],
  ] as const)
    await w.capture.readFile(write(path.join(cwd, name), content));
  const papers = w.views.board(w.vault.resolve(cwd)).papers;
  expect(Object.fromEntries(papers.map((p) => [p.artifact.path, [p.title, p.start]]))).toEqual({
    "heading.md": ["The big idea", "It starts here."],
    "matter.md": ["After the matter", "Body text."],
    "page.html": ["Launch page", "Hello there"],
    "bare.txt": ["bare.txt", "No heading at all."],
  });
});
