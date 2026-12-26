import { useState } from "preact/hooks";
import type { Fields, Item, State } from "../../tracker/types";
import { isWork } from "../../tracker/types";
import { Icon } from "../icons";
import { Facts, Heard, Nothing, PriorityMark, STATE_NAMES, StateMark, Who } from "./bits";
import { useDraggable, useZone } from "./drag";
import { useFocus, words } from "./fields";
import { put, type Shown, send, state } from "./store";

const COLUMNS: State[] = ["backlog", "todo", "doing", "review", "done"];
/** a column of everything ever done would only be slow */
const SHOWN = 40;

export function Board({ shown }: { shown: Shown }) {
  if (state.query && !shown.items.some((i) => COLUMNS.includes(i.state) && isWork(i)))
    return <Nothing title="Nothing matches" />;
  return (
    <div class="columns">
      {COLUMNS.map((column) => (
        <Column key={column} column={column} shown={shown} />
      ))}
    </div>
  );
}

function Column({ column, shown }: { column: State; shown: Shown }) {
  const [all, setAll] = useState(false);
  const list = shown.items.filter((i) => i.state === column && isWork(i));
  if (column === "done") list.sort((a, b) => (b.finished ?? 0) - (a.finished ?? 0));
  const { ref, over } = useZone({ set: { state: column }, list, sorted: column === "done" });
  const visible = all ? list : list.slice(0, column === "done" ? SHOWN : 200);
  return (
    <section
      ref={ref}
      class={`column ${over ? "over" : ""}`}
      aria-label={`${STATE_NAMES[column]}, ${list.length}`}
    >
      <h2>
        <StateMark state={column} />
        {STATE_NAMES[column]}
        <span class="count">{list.length}</span>
      </h2>
      <div class="cards">
        {visible.map((item) => (
          <Card key={item.id} item={item} shown={shown} />
        ))}
        {visible.length < list.length && (
          <button type="button" class="text-button more" onClick={() => setAll(true)}>
            Show {list.length - visible.length} more
          </button>
        )}
      </div>
      <QuickAdd fields={{ state: column }} />
    </section>
  );
}

function Card({ item, shown }: { item: Item; shown: Shown }) {
  const { ref, lifted, edge } = useDraggable(item);
  const parent = item.parent ? shown.byId.get(item.parent) : undefined;
  return (
    <div
      ref={ref}
      class={`item-card ${lifted ? "lifted-card" : ""} ${edge && item.state !== "done" ? `edge-${edge}` : ""}`}
      data-item={item.id}
      role="button"
      tabIndex={0}
      aria-current={state.open === item.id}
      onClick={() => put({ open: item.id })}
    >
      <span class="card-top">
        <span class="key">{item.key}</span>
        <Heard item={item} />
        {parent && <span class="clip part-of">{parent.title}</span>}
        <span class="spacer" />
        {item.priority !== "none" && <PriorityMark priority={item.priority} />}
        <Who name={item.assignee} />
      </span>
      <span class="card-title" dir="auto">
        {item.title}
      </span>
      <span class="facts">
        <Facts item={item} shown={shown} />
      </span>
    </div>
  );
}

/** a line to type in; it stays, so several can be added in a row */
export function QuickAdd({ fields, label = "Add" }: { fields: Partial<Fields>; label?: string }) {
  const [at, setAt] = useState<"shut" | "open" | "left">("shut");
  const input = useFocus<HTMLInputElement>(at === "open");
  const opener = useFocus<HTMLButtonElement>(at === "left");
  const mine = `add ${JSON.stringify(fields)}`;
  if (at !== "open")
    return (
      <button type="button" class="quick-add" ref={opener} onClick={() => setAt("open")}>
        <Icon name="plus" size={14} />
        {label}
      </button>
    );
  return (
    <input
      class="quick-field"
      ref={input}
      dir="auto"
      maxLength={300}
      placeholder="What needs doing?"
      aria-label={label}
      defaultValue={words.get(mine)}
      onInput={(event) => words.set(mine, event.currentTarget.value)}
      onBlur={(event) => !event.currentTarget.value.trim() && setAt("shut")}
      onKeyDown={(event) => {
        const field = event.currentTarget;
        if (event.key === "Escape") {
          event.stopPropagation();
          setAt("left");
        }
        if (event.key !== "Enter" || event.isComposing || !field.value.trim()) return;
        words.delete(mine);
        void send(field, { on: "item", set: { ...fields, title: field.value } }).then(
          () => field.value && words.set(mine, field.value),
        );
      }}
    />
  );
}
