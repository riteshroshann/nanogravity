import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { Fields, Item, State } from "../../tracker/types";
import { isWork } from "../../tracker/types";
import { Icon } from "../icons";
import {
  Facts,
  Heard,
  NewButton,
  Nothing,
  PriorityMark,
  STATE_NAMES,
  StateMark,
  Who,
} from "./bits";
import { useDraggable, useZone } from "./drag";
import { put, type Shown, state } from "./store";

const ORDER: State[] = ["doing", "review", "todo", "backlog", "done", "cancelled"];
const PAGE = 100;

export function List({ shown }: { shown: Shown }) {
  const groups = ORDER.map((s) => ({
    state: s,
    items: shown.items.filter((i) => i.state === s && isWork(i)),
  })).filter((g) => g.items.length);
  if (!groups.length)
    return (
      <Nothing title={state.query ? "Nothing matches" : "Nothing here yet"}>
        <NewButton />
      </Nothing>
    );
  const folded = (s: State) => (s === "done" || s === "cancelled") && !state.query;
  return (
    <div class="tracker-page">
      {groups.map((g) => (
        <Group
          // a search opens what is folded, or it would hide what it found
          key={`${g.state} ${folded(g.state)}`}
          title={STATE_NAMES[g.state]}
          mark={<StateMark state={g.state} />}
          items={g.items}
          into={{ state: g.state }}
          shown={shown}
          closed={folded(g.state)}
        />
      ))}
    </div>
  );
}

interface GroupProps {
  title: string;
  mark?: ComponentChildren;
  items: Item[];
  /** what dropping an item here makes of it */
  into: Partial<Fields>;
  shown: Shown;
  closed?: boolean;
  /** what sits beside the title */
  about?: ComponentChildren;
  /** and what comes before the rows */
  top?: ComponentChildren;
  children?: ComponentChildren;
}

/** rows under a title, which can be folded, and dropped into */
export function Group({
  title,
  mark,
  items,
  into,
  shown,
  closed,
  about,
  top,
  children,
}: GroupProps) {
  const [open, setOpen] = useState(!closed);
  const [count, setCount] = useState(PAGE);
  const { ref, over } = useZone({ set: into, list: items });
  return (
    <section ref={ref} class={`group ${over ? "over" : ""}`} aria-label={title}>
      <header>
        <button
          type="button"
          class={`group-name ${open ? "" : "closed"}`}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Icon name="down" size={14} />
          {mark}
          <h2>{title}</h2>
          <span class="count">{items.length}</span>
        </button>
        {about}
      </header>
      {open && (
        <>
          {top}
          {items.slice(0, count).map((item) => (
            <Row key={item.id} item={item} shown={shown} />
          ))}
          {items.length > count && (
            <button type="button" class="text-button more" onClick={() => setCount(count + PAGE)}>
              Show {Math.min(PAGE, items.length - count)} more
            </button>
          )}
          {children}
        </>
      )}
    </section>
  );
}

export function Row({ item, shown }: { item: Item; shown: Shown }) {
  const { ref, lifted, edge } = useDraggable(item);
  const parent = item.parent ? shown.byId.get(item.parent) : undefined;
  return (
    <div
      ref={ref}
      class={`item-row ${lifted ? "lifted-card" : ""} ${edge ? `edge-${edge}` : ""}`}
      data-item={item.id}
      role="button"
      tabIndex={0}
      aria-current={state.open === item.id}
      onClick={() => put({ open: item.id })}
    >
      <PriorityMark priority={item.priority} />
      <span class="key">{item.key}</span>
      <Heard item={item} />
      <StateMark state={item.state} />
      <span class="clip row-title" dir="auto">
        {item.title}
        {parent && <span class="part-of"> in {parent.title}</span>}
      </span>
      <span class="facts">
        <Facts item={item} shown={shown} />
      </span>
      <Who name={item.assignee} />
    </div>
  );
}
