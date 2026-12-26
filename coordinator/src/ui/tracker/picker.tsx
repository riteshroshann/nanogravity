import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import {
  currentCycle,
  dayOf,
  type Item,
  MOST_LABELS,
  PRIORITIES,
  STATES,
  TYPES,
} from "../../tracker/types";
import { say } from "../artifacts/api";
import { Icon } from "../icons";
import { keepFocus, onVeil, place } from "../menu";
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
import { current, focusItem, labelsOf, put, set, state } from "./store";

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
  /** what typing something new does, if anything, and how to show it from then on */
  make?: (text: string) => Option;
  choose: (id: string, on: boolean) => void;
  /** no more than this many of them */
  most?: number;
  /** the item it is about; when that goes, so does this */
  about?: string;
  /** opens beside this, or in the middle */
  from?: DOMRect;
}

export const pick = (value: Pick): void => put({ pick: value });
export const beside = (event: Event): DOMRect =>
  (event.currentTarget as HTMLElement).getBoundingClientRect();

/** more than this is for searching, not for reading */
const MOST = 200;

/** one searchable list for every choice there is */
export function Picker({ pick }: { pick: Pick }) {
  const { title, many, most = Number.POSITIVE_INFINITY, make, choose, from } = pick;
  const [made, setMade] = useState<Option[]>([]);
  const options = [...pick.options, ...made];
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
  const all = options.filter((o) => `${o.label}\n${o.hint ?? ""}`.toLowerCase().includes(wanted));
  const found = all.slice(0, MOST);
  const makes = make && wanted && !options.some((o) => o.label.toLowerCase() === wanted);
  const count = found.length + (makes ? 1 : 0);
  // when some have a mark, the names of all of them still line up
  const marked = options.some((o) => o.mark) || makes;

  const close = () => {
    put({ pick: null });
    before.current?.focus();
  };
  const isOn = (option: Option) => flipped[option.id] ?? option.on ?? false;
  const run = (index: number) => {
    const option = found[index];
    if (!(option && isOn(option)) && many && options.filter(isOn).length >= most)
      return say(`There is room for ${most}. Take one off first.`);
    if (!option) {
      if (!makes || !make) return;
      const option = make(text.trim());
      if (!many) return close();
      setMade([...made, option]);
      setFlipped({ ...flipped, [option.id]: true });
      setText("");
      return;
    }
    const on = !isOn(option);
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
    <div class={`veil ${from ? "" : "shaded"}`} onMouseDown={(e) => onVeil(e, close)}>
      <div
        ref={box}
        class={`choices ${from ? "" : "middle"}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={(event) => {
          event.stopPropagation();
          keepFocus(event);
          if (event.isComposing) return;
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
        <div
          id="options"
          role="listbox"
          aria-label={title}
          aria-multiselectable={many}
          hidden={!count}
        >
          {found.map((option, i) => (
            <div
              key={option.id}
              id={`option-${i}`}
              role="option"
              tabIndex={-1}
              aria-selected={isOn(option)}
              class={`choice ${i === at ? "aimed" : ""}`}
              // the field keeps the focus, so typing goes on searching
              onMouseDown={(event) => event.preventDefault()}
              onPointerMove={() => at !== i && setAt(i)}
              onClick={() => run(i)}
            >
              {marked && (
                <span class="choice-mark" aria-hidden="true">
                  {option.mark}
                </span>
              )}
              <span class="clip">{option.label}</span>
              {option.hint && <span class="hint">{option.hint}</span>}
              {isOn(option) && <Icon name="check" size={14} />}
            </div>
          ))}
          {makes && (
            <div
              id={`option-${found.length}`}
              role="option"
              tabIndex={-1}
              aria-selected={false}
              class={`choice ${at === found.length ? "aimed" : ""}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => run(found.length)}
            >
              <span class="choice-mark">
                <Icon name="plus" size={14} />
              </span>
              <span class="clip">Add “{text.trim()}”</span>
            </div>
          )}
        </div>
        {all.length > MOST && <p class="no-choice">Type to find the other {all.length - MOST}</p>}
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
  const today = dayOf();
  // now, then what comes, then what was
  const over = cycles.filter((c) => c.end < today).toReversed();
  const ahead = cycles.filter((c) => c.end >= today);
  return [
    { id: "", label: "No cycle", mark: <Icon name="cycle" />, on: !on },
    ...[...ahead, ...over].map((c) => ({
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
    { id: "", label: "No assignee", mark: <Icon name="person" />, on: !on },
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
      about: item.id,
      choose: (id) => {
        void set([item], { [field]: id || empty });
        focusItem(item.id);
      },
    });
  if (field === "state") one("State", stateOptions(item.state));
  if (field === "priority") one("Priority", priorityOptions(item.priority));
  if (field === "type") one("Type", typeOptions(item.type));
  if (field === "assignee") one("Assignee", assigneeOptions(item.assignee));
  if (field === "cycle") one("Cycle", cycleOptions(item.cycle), null);
  if (field === "labels")
    pickLabels(
      item.labels,
      (change) => {
        const now = current(item.id);
        if (now) void set([now], { labels: change(now.labels) });
      },
      from,
      item.id,
    );
}

/** adds something to a list or takes it out, whatever else has happened to the list since */
export const toggled =
  (id: string, on: boolean) =>
  (list: string[]): string[] =>
    on ? [...new Set([...list, id])] : list.filter((x) => x !== id);

/** labels are chosen several at a time, and a new one is made by typing it */
export function pickLabels(
  now: string[],
  change: (edit: (labels: string[]) => string[]) => void,
  from?: DOMRect,
  about?: string,
): void {
  const option = (l: string): Option => ({
    id: l,
    label: l,
    mark: <LabelDot name={l} />,
    on: now.includes(l),
  });
  pick({
    title: "Labels",
    many: true,
    most: MOST_LABELS,
    from,
    about,
    options: [...new Set([...labelsOf(state.work?.items ?? []), ...now])].map(option),
    choose: (l, on) => change(toggled(l, on)),
    make: (l) => {
      change(toggled(l, true));
      return option(l);
    },
  });
}
