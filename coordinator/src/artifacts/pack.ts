import fs from "node:fs";
import path from "node:path";
import type { Entry, SessionRow } from "./types";
import type { Views } from "./views";

const date = (at: number): string =>
  new Date(at).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

const clip = (text: string, length: number): string => {
  const flat = text.trim();
  return flat.length > length
    ? `${flat
        .slice(0, length)
        .replace(/\s\S*$/, "")
        .trimEnd()} …`
    : flat;
};

const line = (text: string, length: number): string =>
  clip(text.replace(/^[ \t]*[-+*][ \t]+/gm, "").replace(/\s+/g, " "), length);

/** a heading in it can't pass for a note of the user's */
const quoted = (text: string): string => text.replace(/^/gm, "> ");

const section = (title: string, body: string): string =>
  body.trim() ? `## ${title}\n\n${body.trim()}\n` : "";

/** what any agent needs to know about a project, always current and never long */
export function brief(views: Views, project: string): string {
  const { memory } = views;
  const file = memory.vault.get(project);
  if (!file) return "";
  const sessions = memory.all<SessionRow>(
    `SELECT * FROM sessions WHERE project = ? AND turns > 0 AND agent IS NOT 'subagent' ORDER BY last DESC LIMIT 8`,
    project,
  );
  const lastOf = (session: string, kind: string) =>
    memory.one<{ text: string }>(
      "SELECT t.text FROM events e JOIN texts t ON t.rowid = e.row WHERE e.session = ? AND e.kind = ? ORDER BY e.at DESC LIMIT 1",
      session,
      kind,
    )?.text ?? "";
  const [latest] = sessions;
  const documents = views.artifacts(project);
  const pinned = documents.filter((a) => a.kind === "note");
  const files = memory.all<{ path: string; count: number }>(
    `SELECT path, count(*) AS count FROM events WHERE place = ? AND kind = 'edit' AND at > ?
       GROUP BY path ORDER BY count DESC LIMIT 12`,
    project,
    Date.now() - 45 * 86_400_000,
  );
  const commits = memory.all<{ title: string; ref: string | null }>(
    "SELECT t.title, e.ref FROM events e JOIN texts t ON t.rowid = e.row WHERE e.project = ? AND e.kind = 'commit' ORDER BY e.at DESC LIMIT 8",
    project,
  );
  return [
    `# ${file.name}\n`,
    section(
      "Notes",
      pinned
        .slice(0, 6)
        .map((note) => {
          const view = views.artifact(project, note.id);
          const head = view?.versions.at(-1);
          const text = head ? (views.version(head.id)?.content ?? "") : "";
          const body = clip(text.replace(/^#\s.*\n+/, ""), 1500);
          return note.agent === "you"
            ? `### ${note.title}\n\n${body}`
            : `### ${line(note.title, 200)} (written by ${note.agent}, not by the user)\n\n${quoted(body)}`;
        })
        .join("\n\n"),
    ),
    latest
      ? section(
          "Where things stand",
          `Last session: **${line(latest.title ?? "", 200)}**, ${date(latest.last)}.\n\nAsked: ${line(lastOf(latest.id, "prompt"), 500)}\n\nEnded with:\n\n${quoted(clip(lastOf(latest.id, "reply"), 1500))}`,
        )
      : "",
    section(
      "Decisions",
      views
        .decisions(project)
        .slice(0, 15)
        .map((d) => `- ${line(d.title ?? "", 200)}${d.text ? ` **${line(d.text, 200)}**` : ""}`)
        .join("\n"),
    ),
    section(
      "Earlier sessions",
      sessions
        .slice(1)
        .map(
          (s) =>
            `- ${date(s.last)}, **${line(s.title ?? "", 90)}**: ${line(lastOf(s.id, "reply"), 220)}`,
        )
        .join("\n"),
    ),
    section(
      "Files changed most lately",
      files.map((f) => `- \`${f.path}\` (${f.count})`).join("\n"),
    ),
    section(
      "Latest commits",
      commits.map((c) => `- ${c.ref?.slice(0, 7) ?? "imported"} ${line(c.title, 200)}`).join("\n"),
    ),
  ]
    .filter(Boolean)
    .join("\n");
}

/** what a new piece of work should know from earlier ones; empty when nothing fits */
export function recall(views: Views, project: string, task: string): string {
  const kinds = new Set(["decision", "summary", "reply", "note", "plan"]);
  return views
    .search(task.slice(0, 400), project, 24)
    .filter((h) => kinds.has(h.entry.kind))
    .slice(0, 5)
    .map(({ entry, sessionTitle }) => {
      const text = entry.kind === "decision" ? `${entry.title} ${entry.text}` : entry.text;
      return `- ${date(entry.at)}, ${line(sessionTitle || (entry.title ?? ""), 80)}: ${line(text, 240)}`;
    })
    .join("\n");
}

const RECENT = 6;
const BUDGET = 70_000;

interface Turn {
  asked: Entry | null;
  rest: Entry[];
}

/** the story of a session up to one moment, written for whichever agent picks it up next */
export function pack(
  views: Views,
  id: string,
): { file: string; prompt: string; session: SessionRow | null } {
  const row = views.row(id);
  if (!row) throw new Error("That moment isn't in the memory any more.");
  const { vault } = views.memory;
  const view = row.session ? views.session(row.session) : null;
  const story = (view?.entries ?? []).filter((e) => e.at <= row.at);
  const cut = story.findLastIndex((e) => e.kind === "summary");
  const summary = story[cut];
  const turns: Turn[] = [];
  for (const entry of story.slice(cut + 1)) {
    if (entry.kind === "prompt") turns.push({ asked: entry, rest: [] });
    else (turns.at(-1) ?? turns[turns.push({ asked: null, rest: [] }) - 1])?.rest.push(entry);
  }
  const edits = new Map<string, { added: number; removed: number }>();
  for (const e of story)
    if (e.kind === "edit" && e.path) {
      const sum = edits.get(e.path) ?? { added: 0, removed: 0 };
      edits.set(e.path, {
        added: sum.added + (e.added ?? 0),
        removed: sum.removed + (e.removed ?? 0),
      });
    }
  const commit = story.findLast((e) => e.kind === "checkpoint" && e.ref)?.ref;
  const folder = vault.folder(row.project);
  const head = [
    `# ${view?.session.title ?? row.title}\n`,
    `This is the memory of earlier work, kept by Artifacts. It ends at ${date(row.at)}. The project is ${vault.get(row.project)?.name} in \`${folder}\`${commit ? `, and the code was at commit \`${commit.slice(0, 10)}\`` : ""}. Files may have changed since, so read them before you rely on this.\n`,
    summary ? section("What came before", clip(full(views, summary), 24_000)) : "",
    section(
      "Decisions",
      story
        .filter((e) => e.kind === "decision")
        .slice(-20)
        .map((e) => `- ${line(e.title ?? "", 300)}${e.text ? ` **${line(e.text, 400)}**` : ""}`)
        .join("\n"),
    ),
    section(
      "Files changed",
      [...edits]
        .slice(-60)
        .map(([file, c]) => `- \`${file}\` +${c.added} −${c.removed}`)
        .join("\n"),
    ),
  ].filter(Boolean);
  const older = turns.slice(0, -RECENT).map(brieflyTold);
  const recent = turns.slice(-RECENT).map((t) => fullyTold(views, t));
  let room = BUDGET - [...head, ...recent].join("").length;
  const kept: string[] = [];
  // the nearest past matters most
  for (const turn of older.reverse()) {
    room -= turn.length;
    if (room < 0) break;
    kept.unshift(turn);
  }
  const missing = older.length - kept.length;
  const text = [
    ...head,
    section(
      "Earlier in the conversation",
      `${missing ? `${missing} older turns are left out.\n\n` : ""}${kept.join("\n\n")}`.trim(),
    ),
    section("The last turns, in full", recent.join("\n\n")),
    row.kind === "note" || row.kind === "plan"
      ? section("The document", views.version(id)?.content ?? "")
      : "",
  ].filter(Boolean);
  const name = id.replace(/\W+/g, "-").slice(-40);
  const file = path.join(vault.dir(row.project), "packs", `${name}.md`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${text.join("\n").trim()}\n`);
  // the reference lets the memory join the new session to this moment. An imported id could say
  // anything, and this is said in your name
  const reference = /^[\w:@.-]+$/.test(id) ? `\n(artifacts:${id})` : "";
  return {
    file,
    prompt: `Read ${file.replaceAll("\\", "/")} first. It holds the context of earlier work up to one moment; carry on from there.${reference}\n\n`,
    session: view?.session ?? null,
  };
}

function full(views: Views, entry: Entry): string {
  return entry.cut ? (views.event(entry.id)?.text ?? entry.text) : entry.text;
}

function brieflyTold({ asked, rest }: Turn): string {
  const answer = rest.findLast((e) => e.kind === "reply");
  return [
    asked && `**Asked:** ${clip(asked.text, 1200)}`,
    answer && `**Answer:** ${line(answer.text, 700)}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

function fullyTold(views: Views, { asked, rest }: Turn): string {
  const out = asked ? [`### Asked\n\n${clip(full(views, asked), 6000)}`] : [];
  let steps: string[] = [];
  const flush = () => {
    if (steps.length) out.push(steps.join("\n"));
    steps = [];
  };
  for (const e of rest) {
    if (e.kind === "command" || e.kind === "action") steps.push(`- ${line(e.title ?? "", 160)}`);
    else if (e.kind === "edit")
      steps.push(`- ${e.title} \`${e.path}\` +${e.added ?? 0} −${e.removed ?? 0}`);
    else if (e.kind === "decision")
      steps.push(`- Decided: ${line(e.title ?? "", 200)} **${line(e.text, 300)}**`);
    else if (e.kind === "reply" || e.kind === "plan") {
      flush();
      out.push(clip(full(views, e), 5000));
    }
  }
  flush();
  return out.join("\n\n");
}
