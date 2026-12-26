import { useEffect, useRef, useState } from "preact/hooks";
import type { Day, DayRow, Entry } from "../../artifacts/types";
import { baseName, plural } from "../format";
import { Icon, type IconName } from "../icons";
import { Markdown } from "../markdown";
import { ask, attempt, useAnswer } from "./api";
import { go, show, usePlace } from "./nav";
import { about, clock, dayName, dayOf, lines, shortDay, who } from "./words";

const DAYS = 182;

/** half a year at a glance: one line per day, as tall as the day was busy */
export function Activity({ project }: { project: string | null }) {
  const counts = useAnswer(() => ask.activity(project), `activity ${project}`);
  const known = new Map(counts?.map((c) => [c.day, c.count]));
  const most = Math.max(1, ...known.values());
  const [day, setDay] = useState<string | null>(null);
  const days = Array.from({ length: DAYS }, (_, i) =>
    dayOf(Date.now() - (DAYS - 1 - i) * 86_400_000),
  );
  const total = [...known.values()].reduce((sum, n) => sum + n, 0);
  return (
    <div class="activity" onPointerLeave={() => setDay(null)}>
      <div class="activity-days">
        {days.map((d) => {
          const count = known.get(d) ?? 0;
          return (
            <button
              type="button"
              key={d}
              tabIndex={count ? 0 : -1}
              disabled={!count}
              aria-label={`${dayName(d)}: ${plural(count, "thing")} done`}
              onPointerEnter={() => setDay(d)}
              onFocus={() => setDay(d)}
              onClick={() =>
                go({
                  tab: "timeline",
                  before: dayOf(new Date(`${d}T12:00`).getTime() + 86_400_000),
                })
              }
            >
              <span style={{ height: `${count ? 12 + 88 * Math.sqrt(count / most) : 4}%` }} />
            </button>
          );
        })}
      </div>
      <p class="muted small">
        {day
          ? `${dayName(day)}: ${plural(known.get(day) ?? 0, "thing")} done`
          : `${total.toLocaleString()} things done in half a year`}
      </p>
    </div>
  );
}

const ICONS: Partial<Record<Entry["kind"], IconName>> = {
  commit: "commit",
  note: "note",
  plan: "book",
};

/** a commit or a note, standing on its own in a day */
export function Alone({ entry, place }: { entry: Entry; place?: string }) {
  const [text, setText] = useState<string | null>(null);
  const { artifact } = entry;
  const body = (
    <>
      <Icon name={ICONS[entry.kind] ?? "file"} />
      <span class="moment-title clip">{entry.title}</span>
      <span class="moment-about">
        {[place, entry.ref?.slice(0, 7), lines(entry)].filter(Boolean).join(" · ")}
      </span>
      <time>{clock(entry.at)}</time>
    </>
  );
  if (artifact)
    return (
      <button
        type="button"
        class="moment"
        onClick={() =>
          show({
            type: "document",
            project: entry.touches ?? entry.project,
            id: artifact,
            version: entry.id,
          })
        }
      >
        {body}
      </button>
    );
  return (
    <details
      class="moment-details"
      onToggle={(event) => {
        if (event.currentTarget.open && text === null)
          void attempt(ask.event(entry.id)).then((full) => setText(full?.text ?? ""));
      }}
    >
      <summary class="moment">{body}</summary>
      <div class="moment-body">
        <pre>{text || `By ${who(entry.agent)}`}</pre>
      </div>
    </details>
  );
}

function Row({ row, names }: { row: DayRow; names: Map<string, string> | null }) {
  if (row.type === "event")
    return <Alone entry={row.entry} place={names?.get(row.entry.project)} />;
  if (row.type === "files")
    return (
      <details class="moment-details">
        <summary class="moment">
          <Icon name="file" />
          <span class="moment-title clip">{plural(row.paths.length, "file")} saved by hand</span>
          <time>{clock(row.at)}</time>
        </summary>
        <div class="moment-body files">
          {row.paths.map((p) => (
            <span key={p.artifact} class="clip">
              {p.path}
              {p.count > 1 && <span class="muted"> {p.count} times</span>}
            </span>
          ))}
        </div>
      </details>
    );
  const { session } = row;
  return (
    <button
      type="button"
      class="moment session"
      onClick={() => show({ type: "session", id: session.id })}
    >
      <Icon name="bubble" />
      <span class="moment-title clip">{session.title}</span>
      <span class="moment-about">
        {[names?.get(session.project), about({ ...session, ...row })].filter(Boolean).join(" · ")}
      </span>
      <time>{clock(row.to)}</time>
      {row.line && <span class="moment-line">{row.line}</span>}
    </button>
  );
}

export function Timeline({
  project,
  names,
}: {
  project: string | null;
  names: Map<string, string>;
}) {
  const { before } = usePlace();
  const first = useAnswer(() => ask.timeline(project, before), `timeline ${project} ${before}`);
  const [older, setOlder] = useState<{ days: Day[]; next: string | null } | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => setOlder(null), [project, before]);
  const next = older ? older.next : (first?.next ?? null);

  // older days come in as you near the end
  useEffect(() => {
    const node = end.current;
    if (!node || !next) return;
    const watcher = new IntersectionObserver(
      ([seen]) => {
        if (!seen?.isIntersecting) return;
        watcher.disconnect();
        void attempt(ask.timeline(project, next)).then(
          (more) =>
            more &&
            setOlder((o) => ({ days: [...(o?.days ?? []), ...more.days], next: more.next })),
        );
      },
      { rootMargin: "600px" },
    );
    watcher.observe(node);
    return () => watcher.disconnect();
  }, [next, project]);

  if (!first) return null;
  const days = [...first.days, ...(older?.days ?? [])];
  if (!days.length)
    return (
      <div class="empty">
        <h2>Nothing here yet</h2>
        <p>Work in this project shows up here as it happens.</p>
      </div>
    );
  return (
    <div class="timeline">
      {before && (
        <button type="button" class="text-button small" onClick={() => go({ before: null })}>
          Back to the latest
        </button>
      )}
      {days.map(({ day, rows }) => (
        <section key={day}>
          <h2>{dayName(day)}</h2>
          {rows.map((row) => (
            <Row
              key={
                row.type === "session" ? row.session.id : row.type === "event" ? row.entry.id : "f"
              }
              row={row}
              names={project ? null : names}
            />
          ))}
        </section>
      ))}
      <div ref={end} />
    </div>
  );
}

export function Decisions({
  project,
  names,
}: {
  project: string | null;
  names: Map<string, string>;
}) {
  const list = useAnswer(() => ask.decisions(project), `decisions ${project}`);
  if (!list) return null;
  if (!list.length)
    return (
      <div class="empty">
        <h2>No decisions yet</h2>
        <p>When an agent asks and you choose, the question and your answer are kept here.</p>
      </div>
    );
  const days = Map.groupBy(list, (d) => dayOf(d.at));
  return (
    <div class="timeline">
      {[...days].map(([day, decisions]) => (
        <section key={day}>
          <h2>{dayName(day)}</h2>
          {decisions.map((d) => (
            <button
              type="button"
              key={d.id}
              class="decision"
              onClick={() => d.session && show({ type: "session", id: d.session, event: d.id })}
            >
              <span class="decision-question">{d.title}</span>
              <span class="decision-answer">{d.text.replaceAll(" (Recommended)", "")}</span>
              {!project && <span class="muted small">{names.get(d.project)}</span>}
            </button>
          ))}
        </section>
      ))}
    </div>
  );
}

export function Brief({ project }: { project: string }) {
  const text = useAnswer(() => ask.brief(project), `brief ${project}`);
  if (text === null) return null;
  return (
    <div class="reading">
      <div class="reading-note">
        <p class="muted small">
          What any agent should know before it starts, always up to date. Connected agents read it
          by themselves.
        </p>
        <button
          type="button"
          class="button"
          onClick={() => attempt(ask.copy(text), () => "Copied")}
        >
          Copy
        </button>
      </div>
      <Markdown text={text.replace(/^# .*\n+/, "")} />
    </div>
  );
}

export function Library({ project }: { project: string | null }) {
  const [kind, setKind] = useState<"note" | "file">("note");
  const [filter, setFilter] = useState("");
  const all = useAnswer(() => ask.artifacts(project), `artifacts ${project}`);
  if (!all) return null;
  const documents = all.filter((a) => a.kind !== "file");
  const files = all.filter((a) => a.kind === "file");
  const list = (kind === "note" ? documents : files).filter((a) =>
    `${a.title} ${a.path ?? ""}`.toLowerCase().includes(filter.toLowerCase()),
  );
  return (
    <div class="library">
      <div class="library-head">
        <fieldset class="segments" aria-label="What to show">
          <button type="button" aria-pressed={kind === "note"} onClick={() => setKind("note")}>
            Notes and plans <span>{documents.length}</span>
          </button>
          <button type="button" aria-pressed={kind === "file"} onClick={() => setKind("file")}>
            Files <span>{files.length}</span>
          </button>
        </fieldset>
        {(kind === "file" || documents.length > 8) && (
          <label class="search">
            <Icon name="filter" />
            <input
              value={filter}
              placeholder="Filter by name"
              aria-label="Filter by name"
              onInput={(event) => setFilter(event.currentTarget.value)}
            />
          </label>
        )}
        <span class="spacer" />
        {project && (
          <button
            type="button"
            class="button primary"
            onClick={() => show({ type: "write", project })}
          >
            New note
          </button>
        )}
      </div>
      {list.map((a) => (
        <button
          type="button"
          key={`${a.project} ${a.id}`}
          class="moment"
          onClick={() => show({ type: "document", project: a.project, id: a.id })}
        >
          <Icon name={a.kind === "note" ? "note" : a.kind === "plan" ? "book" : "file"} />
          <span class="moment-title clip">{a.title}</span>
          <span class="moment-about clip">
            {a.kind === "file"
              ? (a.path ?? "").slice(0, -baseName(a.path ?? "").length)
              : who(a.agent)}
          </span>
          <time>
            {plural(a.versions, "version")}, {shortDay(a.last)}
          </time>
        </button>
      ))}
      {!list.length && (
        <div class="empty">
          <h2>
            {filter ? "Nothing by that name" : kind === "note" ? "No notes yet" : "No files yet"}
          </h2>
          <p>
            {filter
              ? "Try part of the name or its folder."
              : kind === "note"
                ? project
                  ? "Write down what every later session should know. Agents read it first."
                  : "Choose a project to write a note for it."
                : "Every version of a file that you or an agent changes is kept here."}
          </p>
        </div>
      )}
    </div>
  );
}
