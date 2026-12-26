import { useEffect, useRef, useState } from "preact/hooks";
import { type Hit, keywords } from "../../artifacts/types";
import { baseName } from "../format";
import { Icon, type IconName } from "../icons";
import { ask, useAnswer } from "./api";
import { show, usePlace } from "./nav";
import { Alone } from "./timeline";
import { shortDay } from "./words";

const ICONS: Partial<Record<Hit["entry"]["kind"], IconName>> = {
  prompt: "bubble",
  reply: "bubble",
  decision: "check",
  note: "note",
  plan: "book",
  edit: "file",
  commit: "commit",
};

/** the words that were looked for stand out */
function Marked({ text, query }: { text: string; query: string }) {
  const words = keywords(query).filter((w) => w.length > 1);
  if (!words.length) return <>{text}</>;
  const parts = text.split(new RegExp(`(?<![\\p{L}\\p{N}_])(${words.join("|")})`, "giu"));
  return <>{parts.map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}</>;
}

/** code found by its file's name says nothing by itself */
const mentions = (text: string, query: string) =>
  keywords(query).some((word) => text.toLowerCase().includes(word.toLowerCase()));

function open({ entry }: Hit): void {
  // changed from another project, so only the file is this one's
  if (entry.session && !entry.touches)
    show({ type: "session", id: entry.session, event: entry.id });
  else if (entry.artifact)
    show({
      type: "document",
      project: entry.touches ?? entry.project,
      id: entry.artifact,
      version: entry.id,
    });
}

export function Search({ project }: { project: string }) {
  const { query } = usePlace();
  const [settled, setSettled] = useState(query);
  // waits for a pause in the typing
  useEffect(() => {
    const timer = setTimeout(() => setSettled(query), 110);
    return () => clearTimeout(timer);
  }, [query]);
  const hits = useAnswer(() => ask.search(settled, project), `search ${project} ${settled}`, false);
  // the last results stay until the new ones are here
  const last = useRef<{ hits: Hit[]; query: string }>({ hits: [], query: "" });
  if (hits) last.current = { hits, query: settled };
  const { hits: list, query: found } = last.current;
  return (
    <div
      class="results"
      onKeyDown={(event) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(".hit, .moment")];
        const at = rows.indexOf(document.activeElement as HTMLElement);
        rows[at + (event.key === "ArrowDown" ? 1 : -1)]?.focus();
        event.preventDefault();
      }}
    >
      {list.map((hit) => {
        const { entry, sessionTitle } = hit;
        if (!entry.session && !entry.artifact) return <Alone key={entry.id} entry={entry} />;
        const name = entry.kind === "edit" ? baseName(entry.path ?? "") : sessionTitle;
        const title = name || entry.title || "Untitled";
        const line =
          entry.kind === "decision"
            ? `${entry.title ?? ""} ${entry.text}`
            : entry.kind === "edit" && !mentions(entry.text, found)
              ? (entry.path ?? "")
              : entry.text;
        return (
          <button type="button" key={entry.id} class="hit" onClick={() => open(hit)}>
            <Icon name={ICONS[entry.kind] ?? "threads"} />
            <span class="hit-title clip">
              <Marked text={title} query={found} />
            </span>
            <time>{shortDay(entry.at)}</time>
            <span class="hit-line">
              <Marked text={line} query={found} />
            </span>
          </button>
        );
      })}
      {hits && !list.length && (
        <div class="empty">
          <h2>Nothing found</h2>
          <p>Try other words. Search understands meaning too, not only exact text.</p>
        </div>
      )}
    </div>
  );
}
