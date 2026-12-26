import { useEffect, useRef, useState } from "preact/hooks";
import type { Board as Glance, Paper } from "../../artifacts/types";
import { age } from "../format";
import { Icon, IconButton } from "../icons";
import { Markdown } from "../markdown";
import { ask, useAnswer } from "./api";
import { go, show } from "./nav";
import { shortDay } from "./words";

const DAY = 86_400_000;
type Work = Glance["sessions"][number];

const open = ({ artifact }: Paper) =>
  show({ type: "document", project: artifact.project, id: artifact.id });

/** the first page of a document, small; the button around it says its name */
function Sheet({ paper }: { paper: Paper }) {
  return (
    <span class="sheet" aria-hidden="true" inert>
      <span class="sheet-title">{paper.title}</span>
      <span class="sheet-date">{shortDay(paper.artifact.last)}</span>
      {paper.start ? (
        <Markdown text={paper.start} page />
      ) : (
        <span class="sheet-none">{paper.artifact.path?.split(".").at(-1)?.toUpperCase()}</span>
      )}
    </span>
  );
}

/** a heading that folds what is under it */
function Fold(props: {
  title: string;
  count?: number;
  closed?: boolean;
  children: preact.ComponentChildren;
}) {
  return (
    <details class="fold" open={!props.closed}>
      <summary>
        {props.title}
        {props.count !== undefined && ` · ${props.count}`}
        <Icon name="down" />
      </summary>
      {props.children}
    </details>
  );
}

function Shelf({ papers, documents }: { papers: Paper[]; documents: number }) {
  const row = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  const look = () => {
    const node = row.current;
    if (!node) return;
    const left = node.scrollLeft > 4;
    const right = node.scrollLeft + node.clientWidth < node.scrollWidth - 4;
    setMore((was) => (was.left === left && was.right === right ? was : { left, right }));
  };
  useEffect(() => {
    if (!row.current) return;
    const watcher = new ResizeObserver(look);
    watcher.observe(row.current);
    return () => watcher.disconnect();
  }, []);
  const slide = (way: number) =>
    row.current?.scrollBy({ left: way * row.current.clientWidth * 0.8, behavior: "smooth" });
  return (
    <div class={`memory-shelf ${more.left ? "more-left" : ""} ${more.right ? "more-right" : ""}`}>
      <div class="memory-shelf-row" ref={row} onScroll={look}>
        {papers.map((paper) => (
          <button
            type="button"
            key={paper.artifact.id}
            class="memory-card"
            title={paper.artifact.path ?? paper.title}
            onClick={() => open(paper)}
          >
            <span class="memory-card-stack">
              <Sheet paper={paper} />
            </span>
            <span class="memory-card-name">
              <span class="clip">{paper.title}</span>
              <time>{age(paper.artifact.last)}</time>
            </span>
          </button>
        ))}
        <button type="button" class="memory-card view-all" onClick={() => go({ tab: "library" })}>
          View all {documents}
        </button>
      </div>
      {more.left && <IconButton icon="back" label="Earlier cards" onClick={() => slide(-1)} />}
      {more.right && <IconButton icon="forward" label="More cards" onClick={() => slide(1)} />}
    </div>
  );
}

function Conversation({ work: { session, line, papers }, busy }: { work: Work; busy: boolean }) {
  return (
    <div class={`talk ${busy ? "busy" : ""}`}>
      <button
        type="button"
        class="talk-open"
        onClick={() => show({ type: "session", id: session.id })}
      >
        <svg class="talk-ring" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="6.5" pathLength="8" />
        </svg>
        <span class="talk-title clip">{session.title}</span>
        <time>{age(session.last)}</time>
        {line && <span class="talk-line clip">{line}</span>}
      </button>
      {papers.length > 0 && (
        <div class="talk-papers">
          {papers.map((paper) => (
            <button
              type="button"
              key={paper.artifact.id}
              class="leaf"
              aria-label={paper.title}
              title={paper.artifact.path ?? paper.title}
              onClick={() => open(paper)}
            >
              <Sheet paper={paper} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Board({ project }: { project: string }) {
  const board = useAnswer(() => ask.board(project), `board ${project}`);
  if (!board) return null;
  const { papers, documents, sessions } = board;
  if (!papers.length && !sessions.length)
    return (
      <div class="empty">
        <h2>Nothing here yet</h2>
        <p>Conversations and documents from this project show up here as they happen.</p>
      </div>
    );
  const now = Date.now();
  const groups = Map.groupBy(sessions, ({ session: { last } }) =>
    now - last < 2 * 60_000 ? "Working" : now - last < 14 * DAY ? "Idle" : "Earlier",
  );
  return (
    <div class="board">
      {papers.length > 0 && (
        <Fold title="Artifacts">
          <Shelf papers={papers} documents={documents} />
        </Fold>
      )}
      {(["Working", "Idle", "Earlier"] as const).map((name) => {
        const list = groups.get(name);
        return (
          list && (
            <Fold
              key={name}
              title={name}
              count={list.length}
              closed={name === "Earlier" && groups.size > 1}
            >
              {list.map((work) => (
                <Conversation key={work.session.id} work={work} busy={name === "Working"} />
              ))}
            </Fold>
          )
        );
      })}
    </div>
  );
}
