import { useState } from "preact/hooks";
import type { Fields, Item, State } from "../../tracker/types";
import { isWork } from "../../tracker/types";
import { Icon } from "../icons";
import { Facts, PriorityMark, STATE_NAMES, StateMark, Who } from "./bits";
import { useDraggable, useZone } from "./drag";
import { act, put, type Shown, state } from "./store";

const COLUMNS: State[] = ["backlog", "todo", "doing", "review", "done"];
/** a column of everything ever done would only be slow */
const SHOWN = 40;

export function Board({ shown }: { shown: Shown }) {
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
  const { ref, over } = useZone({ set: { state: column }, list });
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
        <QuickAdd fields={{ state: column }} />
      </div>
    </section>
  );
}

function Card({ item, shown }: { item: Item; shown: Shown }) {
  const { ref, lifted, edge } = useDraggable(item);
  const parent = item.parent ? shown.byId.get(item.parent) : undefined;
  return (
    <div
      ref={ref}
      class={`item-card ${lifted ? "lifted-card" : ""} ${edge ? `edge-${edge}` : ""}`}
      data-item={item.id}
      role="button"
      tabIndex={0}
      aria-current={state.open === item.id}
      onClick={() => put({ open: item.id })}
    >
      <span class="card-top">
        <span class="key">{item.key}</span>
        {parent && <span class="clip part-of">{parent.title}</span>}
        <span class="spacer" />
        {item.priority !== "none" && <PriorityMark priority={item.priority} />}
        <Who name={item.assignee} />
      </span>
      <span class="card-title">{item.title}</span>
      <span class="facts">
        <Facts item={item} shown={shown} />
      </span>
    </div>
  );
}

/** a line to type in; it stays, so several can be added in a row */
export function QuickAdd({ fields, label = "Add" }: { fields: Partial<Fields>; label?: string }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" class="quick-add" onClick={() => setOpen(true)}>
        <Icon name="plus" size={14} />
        {label}
      </button>
    );
  return (
    <input
      class="quick-field"
      ref={(input) => input?.focus()}
      maxLength={300}
      placeholder="What needs doing?"
      aria-label={label}
      onBlur={(event) => !event.currentTarget.value.trim() && setOpen(false)}
      onKeyDown={(event) => {
        const field = event.currentTarget;
        if (event.key === "Escape") setOpen(false);
        if (event.key !== "Enter" || !field.value.trim()) return;
        void act([{ on: "item", set: { ...fields, title: field.value } }]);
        field.value = "";
      }}
    />
  );
}
