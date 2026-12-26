import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Entry, SessionRow } from "../../artifacts/types";
import { plural } from "../format";
import { Icon, IconButton } from "../icons";
import { Markdown } from "../markdown";
import { Menu } from "../menu";
import { ask, attempt, useAnswer } from "./api";
import { Diff } from "./diff";
import { back, show } from "./nav";
import { about, clock, dayName, dayOf, lines, stepName, when, who } from "./words";

const PAGE = 30;
const STEPS = new Set<Entry["kind"]>(["thinking", "command", "action", "edit"]);

interface Turn {
  id: string;
  asked: Entry | null;
  /** steps in a row are told as one */
  parts: (Entry | Entry[])[];
}

function turnsOf(entries: Entry[]): Turn[] {
  const turns: Turn[] = [];
  for (const entry of entries) {
    if (entry.kind === "checkpoint") continue;
    if (entry.kind === "prompt" || entry.kind === "summary" || !turns.length) {
      turns.push({ id: entry.id, asked: entry.kind === "prompt" ? entry : null, parts: [] });
      if (entry.kind === "prompt") continue;
    }
    const parts = turns.at(-1)?.parts ?? [];
    const last = parts.at(-1);
    if (!STEPS.has(entry.kind)) parts.push(entry);
    else if (Array.isArray(last)) last.push(entry);
    else parts.push([entry]);
  }
  return turns;
}

function Picture({ project, hash }: { project: string; hash: string }) {
  const data = useAnswer(() => ask.image(project, hash), `image ${hash}`, false);
  return data ? <img class="kept-picture" src={data} alt="Attached to this message" /> : null;
}

/** long text comes whole only when asked for */
function Whole({ entry, class: extra = "" }: { entry: Entry; class?: string }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <div class={extra}>
      <Markdown text={text ?? entry.text} />
      {entry.cut && text === null && (
        <button
          type="button"
          class="text-button small"
          onClick={() =>
            attempt(ask.event(entry.id)).then((full) => setText(full?.text ?? entry.text))
          }
        >
          Show all of it
        </button>
      )}
    </div>
  );
}

function Step({ entry }: { entry: Entry }) {
  const [text, setText] = useState<string | null>(null);
  const { artifact } = entry;
  return (
    <details
      class="tool"
      id={`e-${entry.id}`}
      onToggle={(event) => {
        if (event.currentTarget.open && text === null)
          void attempt(ask.event(entry.id)).then((full) => setText(full?.text ?? ""));
      }}
    >
      <summary>
        <span class="clip">{stepName(entry)}</span>
        {lines(entry) && <span class="step-lines">{lines(entry)}</span>}
      </summary>
      {text !== null &&
        (entry.kind === "edit" ? (
          <>
            {text ? <Diff text={text} /> : <p class="muted small">Its changes weren't recorded.</p>}
            {artifact && (
              <button
                type="button"
                class="text-button small"
                onClick={() =>
                  show({
                    type: "document",
                    project: entry.touches ?? entry.project,
                    id: artifact,
                    version: entry.id,
                  })
                }
              >
                All versions of this file
              </button>
            )}
          </>
        ) : (
          <pre>{text || "Nothing was recorded."}</pre>
        ))}
    </details>
  );
}

function Steps({ entries, target }: { entries: Entry[]; target?: string }) {
  const edits = entries.filter((e) => e.kind === "edit");
  const files = new Set(edits.map((e) => e.path)).size;
  const sum = {
    added: edits.reduce((n, e) => n + (e.added ?? 0), 0),
    removed: edits.reduce((n, e) => n + (e.removed ?? 0), 0),
  };
  const [open, setOpen] = useState(entries.some((e) => e.id === target));
  return (
    <details class="tools" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <Icon name="forward" size={12} />
        <span class="clip">
          {[plural(entries.length, "step"), files && plural(files, "file"), lines(sum)]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </summary>
      {open && (
        <div class="tool-list">
          {entries.map((e) => (
            <Step key={e.id} entry={e} />
          ))}
        </div>
      )}
    </details>
  );
}

function Part({ entry }: { entry: Entry }) {
  if (entry.kind === "decision")
    return (
      <div class="decided" id={`e-${entry.id}`}>
        <span class="muted">{entry.title}</span>
        <span>{entry.text}</span>
      </div>
    );
  if (entry.kind === "summary")
    return (
      <details class="brief" id={`e-${entry.id}`}>
        <summary>
          <Icon name="forward" size={12} />
          Summary of everything before this
        </summary>
        <Whole entry={entry} />
      </details>
    );
  if (entry.kind === "commit") return null;
  return (
    <div id={`e-${entry.id}`}>
      {entry.kind === "plan" && <p class="muted small">Plan</p>}
      <Whole entry={entry} />
    </div>
  );
}

function TurnView({
  turn,
  target,
  branches,
}: {
  turn: Turn;
  target?: string;
  branches: SessionRow[];
}) {
  const { asked } = turn;
  // a moment is the end of its turn, so carrying on from it includes the answer
  const last = turn.parts.flat().at(-1) ?? asked;
  return (
    <article class="turn">
      {asked && (
        <div class="user-message" id={`e-${asked.id}`}>
          <div class="bubble">
            <Whole entry={asked} />
            {asked.images?.map((hash) => (
              <Picture key={hash} project={asked.project} hash={hash} />
            ))}
          </div>
        </div>
      )}
      {turn.parts.map((part) =>
        Array.isArray(part) ? (
          <Steps key={part[0]?.id} entries={part} target={target} />
        ) : (
          <Part key={part.id} entry={part} />
        ),
      )}
      {branches.map((b) => (
        <button
          type="button"
          key={b.id}
          class="thread-chip"
          onClick={() => show({ type: "session", id: b.id })}
        >
          <Icon name="branch" />
          <span class="clip">{b.title}</span>
          <span class="chip-line">
            {b.agent === "subagent" ? "subagent" : "branched from here"}
          </span>
        </button>
      ))}
      {last && (
        <div class="turn-tools">
          <time>{clock(last.at)}</time>
          <button type="button" onClick={() => attempt(ask.continueFrom(last.id))}>
            Continue from here
          </button>
          <button
            type="button"
            onClick={() =>
              attempt(ask.copyContext(last.id), () => "Copied. Paste it to any agent.")
            }
          >
            Copy for another agent
          </button>
        </div>
      )}
    </article>
  );
}

export function Session({
  id,
  event,
  here,
  names,
}: {
  id: string;
  event?: string;
  here: string | null;
  names: Map<string, string>;
}) {
  const view = useAnswer(() => ask.session(id), `session ${id}`);
  const scroller = useRef<HTMLDivElement>(null);
  const turns = useMemo(() => turnsOf(view?.entries ?? []), [view]);
  const [from, setFrom] = useState<number | null>(null);
  const landed = useRef("");
  const height = useRef(0);

  const target = turns.findIndex(
    (t) => t.asked?.id === event || t.parts.flat().some((e) => e.id === event),
  );
  const start = Math.max(
    0,
    Math.min(
      from ?? Number.POSITIVE_INFINITY,
      turns.length - PAGE,
      target >= 0 ? target : Infinity,
    ),
  );

  // opens at the moment that was looked for, or at the end
  useLayoutEffect(() => {
    const box = scroller.current;
    const key = `${id} ${event ?? ""}`;
    if (!box || !turns.length || landed.current === key) return;
    landed.current = key;
    const node = event && document.getElementById(`e-${event}`);
    if (node) {
      node.scrollIntoView({ block: "center" });
      node.classList.add("found");
    } else box.scrollTop = box.scrollHeight;
  }, [turns, id, event]);

  // earlier turns are added above without moving what you are reading
  useLayoutEffect(() => {
    const box = scroller.current;
    if (box && height.current) box.scrollTop += box.scrollHeight - height.current;
    height.current = 0;
  }, [start]);
  useEffect(() => setFrom(null), [id]);

  if (!view) return null;
  const { session, parent, children } = view;
  const at = (turn: Turn) => {
    const ids = new Set([turn.id, ...turn.parts.flat().map((e) => e.id)]);
    return children.filter((c) => c.parentEvent !== null && ids.has(c.parentEvent));
  };
  const placed = new Set(turns.flatMap((t) => at(t).map((c) => c.id)));
  const loose = children.filter((c) => !placed.has(c.id));
  const last = view.entries.at(-1);
  const resumable = session.agent === "claude" && session.project === here;
  let day = "";
  return (
    <>
      <header class="opened">
        <IconButton icon="back" label="Back" onClick={back} />
        <div class="opened-text">
          <h1 class="clip">{session.title}</h1>
          <p class="muted small clip">
            {[names.get(session.project), about(session), when(session.last), who(session.agent)]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        {last && (
          <button
            type="button"
            class="button primary"
            title="Opens a new Claude chat that knows all of this"
            onClick={() => attempt(ask.continueFrom(last.id))}
          >
            Continue
          </button>
        )}
        <Menu
          label="Conversation options"
          align="end"
          entries={[
            resumable
              ? {
                  label: "Open the conversation itself",
                  run: () => attempt(ask.openSession(session.id)),
                }
              : null,
            last
              ? {
                  label: "Copy for another agent",
                  run: () =>
                    attempt(ask.copyContext(last.id), () => "Copied. Paste it to any agent."),
                }
              : null,
          ]}
        />
      </header>
      <div class="scroller" ref={scroller}>
        <div class="content memory-session">
          {parent && !start && (
            <button
              type="button"
              class="thread-chip"
              onClick={() =>
                show({
                  type: "session",
                  id: parent.id,
                  event: session.parentEvent ?? undefined,
                })
              }
            >
              <Icon name="branch" />
              <span class="clip">Continues from {parent.title}</span>
            </button>
          )}
          {start > 0 && (
            <button
              type="button"
              class="text-button small earlier"
              onClick={() => {
                height.current = scroller.current?.scrollHeight ?? 0;
                setFrom(Math.max(0, start - PAGE));
              }}
            >
              Show earlier, {plural(start, "more turn")}
            </button>
          )}
          {turns.slice(start).map((turn) => {
            const own = dayOf((turn.asked ?? turn.parts.flat()[0])?.at ?? session.started);
            const fresh = own !== day;
            day = own;
            return (
              <>
                {fresh && (
                  <div class="divider" key={own}>
                    <span class="wave" />
                    {dayName(own)}
                    <span class="wave" />
                  </div>
                )}
                <TurnView key={turn.id} turn={turn} target={event} branches={at(turn)} />
              </>
            );
          })}
          {loose.length > 0 && (
            <details class="tools">
              <summary>
                <Icon name="forward" size={12} />
                {plural(loose.length, "conversation")} started from this one
              </summary>
              <div class="tool-list">
                {loose.map((c) => (
                  <button
                    type="button"
                    key={c.id}
                    class="text-button small clip"
                    onClick={() => show({ type: "session", id: c.id })}
                  >
                    {c.title}
                  </button>
                ))}
              </div>
            </details>
          )}
        </div>
      </div>
    </>
  );
}
