import { useState } from "preact/hooks";
import type { Type } from "../../tracker/types";
import { isWork } from "../../tracker/types";
import { age } from "../format";
import { Markdown } from "../markdown";
import { Label, Nothing, TypeMark } from "./bits";
import { act, isOpen, put, type Shown, set, state } from "./store";

/** things worth keeping that aren't work yet */
export function Ideas({ shown }: { shown: Shown }) {
  const [type, setType] = useState<Type>("idea");
  const kept = shown.items
    .filter((i) => !isWork(i) && isOpen(i))
    .sort((a, b) => b.updated - a.updated);
  const keep = (field: HTMLTextAreaElement) => {
    const [title = "", ...rest] = field.value.trim().split("\n");
    if (!title) return;
    void act([
      { on: "item", set: { type, title: title.slice(0, 300), body: rest.join("\n").trim() } },
    ]);
    field.value = "";
  };
  return (
    <div class="tracker-page">
      <form
        class="capture"
        onSubmit={(event) => {
          event.preventDefault();
          keep((event.currentTarget as HTMLFormElement).elements[0] as HTMLTextAreaElement);
        }}
      >
        <textarea
          rows={2}
          aria-label={type === "idea" ? "New idea" : "New note"}
          placeholder={type === "idea" ? "What if…" : "Worth remembering…"}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
            event.preventDefault();
            keep(event.currentTarget);
          }}
        />
        <span class="capture-end">
          <span class="segments">
            {(["idea", "note"] as const).map((t) => (
              <button type="button" key={t} aria-pressed={type === t} onClick={() => setType(t)}>
                {t === "idea" ? "Idea" : "Note"}
              </button>
            ))}
          </span>
          <button type="submit" class="button" title="Ctrl+Enter">
            Keep it
          </button>
        </span>
      </form>
      {kept.length ? (
        <div class="ideas">
          {kept.map((item) => (
            <div
              key={item.id}
              class="idea-card"
              data-item={item.id}
              role="button"
              tabIndex={0}
              aria-current={state.open === item.id}
              onClick={() => put({ open: item.id })}
            >
              <h3>
                <TypeMark type={item.type} />
                <span>{item.title}</span>
              </h3>
              {item.body && (
                <div class="idea-body">
                  <Markdown text={item.body.slice(0, 600)} />
                </div>
              )}
              <span class="facts">
                {item.labels.map((l) => (
                  <Label key={l} name={l} />
                ))}
                <time class="muted">{age(item.updated)}</time>
                <span class="spacer" />
                <button
                  type="button"
                  class="text-button"
                  onClick={(event) => {
                    event.stopPropagation();
                    void set([item], { type: "task" }, `${item.key} is a task in the backlog now`);
                  }}
                >
                  Make it a task
                </button>
              </span>
            </div>
          ))}
        </div>
      ) : (
        <Nothing title={state.query ? "Nothing matches" : "No ideas yet"} />
      )}
    </div>
  );
}
