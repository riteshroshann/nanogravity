import { useEffect, useRef, useState } from "preact/hooks";
import { type Day, type DayRow, type Entry, isDocument } from "../../artifacts/types";
import { baseName, plural } from "../format";
import { Icon, type IconName } from "../icons";
import { Markdown } from "../markdown";
import { ask, attempt, useAnswer } from "./api";
import { show } from "./nav";
import { clock, dayName, dayOf, lines, shortDay, who } from "./words";

const ICONS: Partial<Record<Entry["kind"], IconName>> = {
  commit: "commit",
  note: "note",
  plan: "book",
};

/** a commit or a note, standing on its own in a day */
export function Alone({ entry }: { entry: Entry }) {
  const [text, setText] = useState<string | null>(null);
  const { artifact } = entry;
  const body = (
    <>
      <Icon name={ICONS[entry.kind] ?? "file"} />
      <span class="moment-title clip">{entry.title}</span>
      <span class="moment-about">
        {[entry.ref?.slice(0, 7), lines(entry)].filter(Boolean).join(" · ")}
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

function Row({ row }: { row: DayRow }) {
  if (row.type === "event") return <Alone entry={row.entry} />;
  if (row.type === "files")
    return (
      <details class="moment-details">
        <summary class="moment">
          <Icon name="file" />
          <span class="moment-title clip">{plural(row.paths.length, "file")} changed</span>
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
    <button type="button" class="moment" onClick={() => show({ type: "session", id: session.id })}>
      <Icon name="bubble" />
      <span class="moment-title clip">{session.title}</span>
      <time>{clock(row.to)}</time>
    </button>
  );
}

/** a day's commits, folded into one row */
function Commits({ entries }: { entries: Entry[] }) {
  return (
    <details class="moment-details">
      <summary class="moment">
        <Icon name="commit" />
        <span class="moment-title clip">{plural(entries.length, "commit")}</span>
        <time>{clock(entries[0]?.at ?? 0)}</time>
      </summary>
      <div class="moment-body files">
        {entries.map((e) => (
          <span key={e.id} class="clip" title={e.text}>
            {e.title}
          </span>
        ))}
      </div>
    </details>
  );
}

/** conversations and notes in order, then what is only worth a line */
function DaySection({ day, rows }: Day) {
  const commits = rows.flatMap((r) =>
    r.type === "event" && r.entry.kind === "commit" ? [r.entry] : [],
  );
  return (
    <section>
      <h2>{dayName(day)}</h2>
      {rows.map((row) =>
        row.type === "event" && row.entry.kind === "commit" ? null : (
          <Row
            key={
              row.type === "session" ? row.session.id : row.type === "event" ? row.entry.id : "f"
            }
            row={row}
          />
        ),
      )}
      {commits.length > 0 && <Commits entries={commits} />}
    </section>
  );
}

export function Timeline({ project }: { project: string }) {
  const first = useAnswer(() => ask.timeline(project, null), `timeline ${project}`);
  const [older, setOlder] = useState<{ days: Day[]; next: string | null } | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => setOlder(null), [project]);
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
      {days.map((d) => (
        <DaySection key={d.day} {...d} />
      ))}
      <div ref={end} />
    </div>
  );
}

export function Decisions({ project }: { project: string }) {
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
              <span class="decision-answer">{d.text}</span>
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
        <div>
          <h2>Brief for agents</h2>
          <p class="muted small">What an agent should know before it starts, always up to date.</p>
        </div>
        <button
          type="button"
          class="button"
          onClick={() => attempt(ask.copy(text), () => "Copied")}
        >
          Copy
        </button>
      </div>
      <Markdown text={text.replace(/^# .*\n+/, "")} page />
    </div>
  );
}

export function Library({ project }: { project: string }) {
  const [kind, setKind] = useState<"note" | "file">("note");
  const [filter, setFilter] = useState("");
  const all = useAnswer(() => ask.artifacts(project), `artifacts ${project}`);
  if (!all) return null;
  const documents = all.filter(isDocument);
  const files = all.filter((a) => !isDocument(a));
  const list = (kind === "note" ? documents : files).filter((a) =>
    `${a.title} ${a.path ?? ""}`.toLowerCase().includes(filter.toLowerCase()),
  );
  return (
    <div class="library">
      <div class="library-head">
        <fieldset class="segments" aria-label="What to show">
          <button type="button" aria-pressed={kind === "note"} onClick={() => setKind("note")}>
            Documents <span>{documents.length}</span>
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
        <button
          type="button"
          class="button primary"
          onClick={() => show({ type: "write", project })}
        >
          New note
        </button>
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
            <bdi>
              {a.kind === "file"
                ? (a.path ?? "").slice(0, -baseName(a.path ?? "").length)
                : who(a.agent)}
            </bdi>
          </span>
          <time>
            {a.versions > 1 && `${a.versions} versions, `}
            {shortDay(a.last)}
          </time>
        </button>
      ))}
      {!list.length && (
        <div class="empty">
          <h2>
            {filter
              ? "Nothing by that name"
              : kind === "note"
                ? "No documents yet"
                : "No files yet"}
          </h2>
          <p>
            {filter
              ? "Try part of the name or its folder."
              : kind === "note"
                ? "Write down what every later session should know. Agents read it first."
                : "Every version of a file that you or an agent changes is kept here."}
          </p>
        </div>
      )}
    </div>
  );
}
