import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { currentCycle, type Item, PRIORITIES, STATES, TYPES } from "../../tracker/types";
import { Icon } from "../icons";
import { keepFocus, place } from "../menu";
import {
  LabelDot,
  PRIORITY_NAMES,
  PriorityMark,
  STATE_NAMES,
  StateMark,
  TYPE_NAMES,
  TypeMark,
  Who,
  whose,
} from "./bits";
import { labelsOf, put, set, state } from "./store";

export interface Option {
  id: string;
  label: string;
  mark?: ComponentChildren;
  /** shown at the end, and searched too */
  hint?: string;
  on?: boolean;
}

export interface Pick {
  title: string;
  options: Option[];
  /** stays open, for choosing several */
  many?: boolean;
  /** what typing something new does, if anything */
  make?: (text: string) => void;
  choose: (id: string, on: boolean) => void;
  /** opens beside this, or in the middle */
  from?: DOMRect;
}

export const pick = (value: Pick): void => put({ pick: value });
export const beside = (event: Event): DOMRect =>
  (event.currentTarget as HTMLElement).getBoundingClientRect();

/** one searchable list for every choice there is */
export function Picker({ pick }: { pick: Pick }) {
  const { title, options, many, make, choose, from } = pick;
  const [text, setText] = useState("");
  const [at, setAt] = useState(() =>
    Math.max(
      0,
      options.findIndex((o) => o.on),
    ),
  );
  const [flipped, setFlipped] = useState<Record<string, boolean>>({});
  const box = useRef<HTMLDivElement>(null);
  const before = useRef(document.activeElement as HTMLElement | null);
  const wanted = text.trim().toLowerCase();
  const found = options.filter((o) => `${o.label}\n${o.hint ?? ""}`.toLowerCase().includes(wanted));
  const makes = make && wanted && !options.some((o) => o.label.toLowerCase() === wanted);
  const count = found.length + (makes ? 1 : 0);
  // when some have a mark, the names of all of them still line up
  const marked = options.some((o) => o.mark) || makes;

  const close = () => {
    put({ pick: null });
    before.current?.focus();
  };
  const run = (index: number) => {
    const option = found[index];
    if (!option) {
      if (!makes || !make) return;
      make(text.trim());
      if (!many) return close();
      setText("");
      return;
    }
    const on = !(flipped[option.id] ?? option.on ?? false);
    if (!many) close();
    else setFlipped({ ...flipped, [option.id]: on });
    choose(option.id, on);
  };

  useLayoutEffect(() => {
    const layer = box.current;
    if (!layer || !from) return;
    place(layer, from);
  }, [from]);
  useEffect(() => {
    box.current?.querySelector(".aimed")?.scrollIntoView({ block: "nearest" });
  }, [at]);

  return (
    <div class="veil" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div
        ref={box}
        class={`choices ${from ? "" : "middle"}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={(event) => {
          event.stopPropagation();
          keepFocus(event);
          if (event.key === "Escape") close();
          if (event.key === "Enter") {
            event.preventDefault();
            run(at);
          }
          const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
          if (!step || !count) return;
          event.preventDefault();
          setAt((at + step + count) % count);
        }}
      >
        <input
          ref={(input) => {
            if (
              input &&
              document.activeElement !== input &&
              !box.current?.contains(document.activeElement)
            )
              input.focus();
          }}
          type="text"
          role="combobox"
          aria-expanded={count > 0}
          aria-controls="options"
          aria-activedescendant={count ? `option-${at}` : undefined}
          aria-label={title}
          placeholder={title}
          value={text}
          onInput={(event) => {
            setText(event.currentTarget.value);
            setAt(0);
          }}
        />
        <div id="options" role="listbox" aria-label={title} hidden={!count}>
          {found.slice(0, 200).map((option, i) => (
            <div
              key={option.id}
              id={`option-${i}`}
              role="option"
              tabIndex={-1}
              aria-selected={flipped[option.id] ?? option.on ?? false}
              class={`choice ${i === at ? "aimed" : ""}`}
              onPointerMove={() => at !== i && setAt(i)}
              onClick={() => run(i)}
            >
              {marked && <span class="choice-mark">{option.mark}</span>}
              <span class="clip">{option.label}</span>
              {option.hint && <span class="hint">{option.hint}</span>}
              {(flipped[option.id] ?? option.on) && <Icon name="check" size={14} />}
            </div>
          ))}
          {makes && (
            <div
              id={`option-${found.length}`}
              role="option"
              tabIndex={-1}
              aria-selected={false}
              class={`choice ${at === found.length ? "aimed" : ""}`}
              onClick={() => run(found.length)}
            >
              <span class="choice-mark">
                <Icon name="plus" size={14} />
              </span>
              <span class="clip">Add “{text.trim()}”</span>
            </div>
          )}
        </div>
        {!count && (
          <p class="no-choice">{options.length ? "Nothing matches" : "Type a name to add it"}</p>
        )}
      </div>
    </div>
  );
}

export const stateOptions = (on?: string): Option[] =>
  STATES.map((s) => ({
    id: s,
    label: STATE_NAMES[s],
    mark: <StateMark state={s} />,
    on: s === on,
  }));
export const priorityOptions = (on?: string): Option[] =>
  PRIORITIES.toReversed().map((p) => ({
    id: p,
    label: PRIORITY_NAMES[p],
    mark: <PriorityMark priority={p} />,
    on: p === on,
  }));
export const typeOptions = (on?: string): Option[] =>
  TYPES.map((t) => ({ id: t, label: TYPE_NAMES[t], mark: <TypeMark type={t} />, on: t === on }));
export const itemOptions = (items: Item[], on: string[] = []): Option[] =>
  items.map((i) => ({
    id: i.id,
    label: i.title,
    hint: i.key,
    mark: <StateMark state={i.state} />,
    on: on.includes(i.id),
  }));
export const cycleOptions = (on?: string | null): Option[] => {
  const cycles = state.work?.cycles ?? [];
  const now = currentCycle(cycles)?.id;
  return [
    { id: "", label: "No cycle", mark: <Icon name="cycle" />, on: !on },
    ...cycles.toReversed().map((c) => ({
      id: c.id,
      label: c.name,
      mark: <Icon name="cycle" />,
      hint: c.id === now ? "current" : "",
      on: c.id === on,
    })),
  ];
};
export const assigneeOptions = (on: string): Option[] => {
  const known = new Set(["you", "claude", ...(state.work?.items ?? []).map((i) => i.assignee)]);
  known.delete("");
  return [
    { id: "", label: "Nobody", mark: <Icon name="person" />, on: !on },
    ...[...known].map((name) => ({
      id: name,
      label: whose(name),
      mark: <Who name={name} />,
      on: name === on,
    })),
  ];
};

type Choice = "state" | "priority" | "assignee" | "labels" | "cycle" | "type";

/** opens the list for one field of an item, from a click or a key */
export function choose(item: Item, field: Choice, from?: DOMRect): void {
  const one = (title: string, options: Option[], empty: string | null = "") =>
    pick({
      title,
      options,
      from,
      choose: (id) => void set([item], { [field]: id || empty }),
    });
  if (field === "state") one("Set state", stateOptions(item.state));
  if (field === "priority") one("Set priority", priorityOptions(item.priority));
  if (field === "type") one("Change type", typeOptions(item.type));
  if (field === "assignee") one("Assign to", assigneeOptions(item.assignee));
  if (field === "cycle") one("Move to cycle", cycleOptions(item.cycle), null);
  if (field === "labels") {
    let labels = item.labels;
    const save = (next: string[]) => {
      labels = next;
      void set([item], { labels });
    };
    pick({
      title: "Add labels",
      many: true,
      from,
      options: labelsOf(state.work?.items ?? []).map((l) => ({
        id: l,
        label: l,
        mark: <LabelDot name={l} />,
        on: labels.includes(l),
      })),
      choose: (label, on) => save(on ? [...labels, label] : labels.filter((l) => l !== label)),
      make: (label) => save([...labels, label]),
    });
  }
}
