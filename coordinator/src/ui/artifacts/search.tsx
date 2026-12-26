import { useEffect, useRef, useState } from "preact/hooks";
import type { Hit } from "../../artifacts/types";
import { Icon, type IconName } from "../icons";
import { ask, useAnswer } from "./api";
import { go, show, usePlace } from "./nav";
import { Alone } from "./timeline";
import { when } from "./words";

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
  const words = (query.match(/[\p{L}\p{N}_]+/gu) ?? []).filter((w) => w.length > 1);
  if (!words.length) return <>{text}</>;
  const parts = text.split(new RegExp(`(${words.join("|")})`, "giu"));
  return <>{parts.map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}</>;
}

function open({ entry }: Hit): void {
  if (entry.session) show({ type: "session", id: entry.session, event: entry.id });
  else if (entry.artifact)
    show({
      type: "document",
      project: entry.touches ?? entry.project,
      id: entry.artifact,
      version: entry.id,
    });
}

export function Search({ project, name }: { project: string | null; name: string }) {
  const { query, everywhere } = usePlace();
  const [settled, setSettled] = useState(query);
  // waits for a pause in the typing
  useEffect(() => {
    const timer = setTimeout(() => setSettled(query), 110);
    return () => clearTimeout(timer);
  }, [query]);
  const scope = everywhere ? null : project;
  const hits = useAnswer(() => ask.search(settled, scope), `search ${scope} ${settled}`, false);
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
      {project && (
        <fieldset class="segments" aria-label="Where to look">
          <button
            type="button"
            aria-pressed={!everywhere}
            onClick={() => go({ everywhere: false })}
          >
            {name}
          </button>
          <button type="button" aria-pressed={everywhere} onClick={() => go({ everywhere: true })}>
            Everywhere
          </button>
        </fieldset>
      )}
      {list.map((hit) => {
        const { entry, projectName, sessionTitle } = hit;
        if (!entry.session && !entry.artifact)
          return <Alone key={entry.id} entry={entry} place={projectName} />;
        return (
          <button type="button" key={entry.id} class="hit" onClick={() => open(hit)}>
            <Icon name={ICONS[entry.kind] ?? "threads"} />
            <span class="hit-text">
              <span class="hit-line">
                <Marked
                  text={
                    entry.kind === "decision" || !entry.text
                      ? `${entry.title ?? ""} ${entry.path ?? ""} ${entry.text}`
                      : entry.text
                  }
                  query={found}
                />
              </span>
              <span class="muted small clip">
                {[projectName, sessionTitle || entry.title, when(entry.at)]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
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
