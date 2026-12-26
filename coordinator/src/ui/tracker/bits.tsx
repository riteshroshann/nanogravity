import type { ComponentChildren } from "preact";
import { blockers } from "../../tracker/query";
import {
  dayOf,
  daysBetween,
  type Item,
  isFinished,
  type Priority,
  type State,
  type Type,
} from "../../tracker/types";
import { Icon, type IconName } from "../icons";
import { put, type Shown } from "./store";

export const STATE_NAMES: Record<State, string> = {
  backlog: "Backlog",
  todo: "To do",
  doing: "In progress",
  review: "In review",
  done: "Done",
  cancelled: "Cancelled",
};
export const TYPE_NAMES: Record<Type, string> = {
  task: "Task",
  bug: "Bug",
  epic: "Epic",
  idea: "Idea",
  note: "Note",
};
export const PRIORITY_NAMES: Record<Priority, string> = {
  none: "No priority",
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};
/** what the marks show, for those who hear it */
export const Heard = ({ item }: { item: Item }) => (
  <span class="unseen">
    {STATE_NAMES[item.state]}
    {item.priority === "none" ? "" : `, ${PRIORITY_NAMES[item.priority].toLowerCase()} priority`}
  </span>
);

const TYPE_ICONS: Record<Type, IconName> = {
  task: "task",
  bug: "bug",
  epic: "epic",
  idea: "bulb",
  note: "note",
};

/** a circle that fills as the work does */
export function StateMark({ state }: { state: State }) {
  return (
    <svg
      class={`state-mark ${state}`}
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="5.75" />
      {state === "doing" && <path class="pie" d="M8 5.5a2.5 2.5 0 0 1 0 5Z" />}
      {state === "review" && <path class="pie" d="M8 5.5a2.5 2.5 0 1 1-2.5 2.5H8Z" />}
      {state === "done" && <path class="tick" d="m5.5 8.2 1.8 1.8 3.3-3.7" />}
      {state === "cancelled" && <path class="tick" d="m6.2 6.2 3.6 3.6m0-3.6-3.6 3.6" />}
    </svg>
  );
}

const LEVEL: Record<Priority, number> = { none: 0, low: 1, medium: 2, high: 3, urgent: 4 };

export function PriorityMark({ priority }: { priority: Priority }) {
  const level = LEVEL[priority];
  return (
    <svg
      class={`priority-mark ${priority}`}
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
    >
      {level === 4 ? (
        <>
          <rect x="2" y="2" width="12" height="12" rx="3.5" />
          <path d="M8 5v3.5M8 11h.01" />
        </>
      ) : (
        // none is three dashes, so it can't be taken for low
        [0, 1, 2].map((i) => (
          <rect
            key={i}
            class={i < level ? "on" : ""}
            x={3 + i * 3.75}
            y={level ? 9.5 - i * 3 : 7.25}
            width="2.5"
            height={level ? 3.5 + i * 3 : 1.5}
            rx={level ? 1 : 0.75}
          />
        ))
      )}
    </svg>
  );
}

export const TypeMark = ({ type }: { type: Type }) => (
  <span class={`type-mark ${type}`} title={TYPE_NAMES[type]}>
    <Icon name={TYPE_ICONS[type]} />
  </span>
);

const TINTS = ["blue", "teal", "green", "purple", "magenta", "orange", "yellow", "red"];
/** the same label has the same colour everywhere */
const tint = (label: string): string => {
  let hash = 7;
  for (const c of label.toLowerCase()) hash = (hash * 31 + (c.codePointAt(0) ?? 0)) >>> 0;
  return TINTS[hash % TINTS.length] ?? "blue";
};

export const LabelDot = ({ name }: { name: string }) => (
  <span class="label-dot" data-tint={tint(name)} />
);

export const Label = ({ name }: { name: string }) => (
  <span class="label">
    <LabelDot name={name} />
    <span class="clip">{name}</span>
  </span>
);

export const whose = (name: string): string => (name[0]?.toUpperCase() ?? "") + name.slice(1);

/** a letter for a person or an agent; beside the name itself, only that is read out */
export function Who({ name, beside }: { name: string; beside?: boolean }) {
  if (!name) return null;
  const called = whose(name);
  return (
    <span
      class={`who ${name === "you" ? "" : "agent"}`}
      title={called}
      role="img"
      aria-label={beside ? undefined : `For ${called}`}
      aria-hidden={beside}
    >
      {called[0]}
    </span>
  );
}

const YEAR = new Date().getFullYear();
export function dayName(day: string): string {
  const gap = daysBetween(dayOf(), day);
  if (gap === 0) return "Today";
  if (gap === 1) return "Tomorrow";
  if (gap === -1) return "Yesterday";
  const date = new Date(`${day}T12:00`);
  return date.toLocaleDateString([], {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() === YEAR ? {} : { year: "numeric" }),
  });
}

export function Due({ item }: { item: Item }) {
  if (!item.due) return null;
  const gap = daysBetween(dayOf(), item.due);
  const urgency = isFinished(item.state) ? "" : gap < 0 ? "late" : gap < 2 ? "soon" : "";
  return (
    <time class={`due ${urgency}`} dateTime={item.due} title={`Due ${item.due}`}>
      {dayName(item.due)}
    </time>
  );
}

export const Bar = ({ done, total, label }: { done: number; total: number; label: string }) => (
  <span
    class="bar"
    role="progressbar"
    aria-label={label}
    aria-valuenow={done}
    aria-valuemin={0}
    aria-valuemax={total}
  >
    <span style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
  </span>
);

/** what else there is to know about an item at a glance; nothing when there is nothing */
export function Facts({ item, shown }: { item: Item; shown: Shown }) {
  const parts = shown.parts.get(item.id) ?? [];
  const waits = isFinished(item.state) ? [] : blockers(item, shown.byId);
  return (
    <>
      {item.type !== "task" && <TypeMark type={item.type} />}
      {item.gate && !isFinished(item.state) && (
        <span class="fact" title="Needs your approval">
          <Icon name="lock" size={14} />
          <span class="unseen">Needs your approval</span>
        </span>
      )}
      {waits.length > 0 && (
        <span class="fact waits" title={`Waits for ${waits.map((i) => i.key).join(", ")}`}>
          <Icon name="hand" size={14} />
          <span class="unseen">Waits for </span>
          {waits[0]?.key}
          {waits.length > 1 && ` +${waits.length - 1}`}
        </span>
      )}
      {parts.length > 0 && (
        <span class="fact" title="Parts done">
          {parts.filter((i) => isFinished(i.state)).length}/{parts.length}
          <span class="unseen"> parts done</span>
        </span>
      )}
      {item.comments > 0 && (
        <span class="fact" title="Comments">
          <Icon name="bubble" size={14} />
          {item.comments}
          <span class="unseen">{item.comments === 1 ? " comment" : " comments"}</span>
        </span>
      )}
      {item.labels.slice(0, 3).map((l) => (
        <Label key={l} name={l} />
      ))}
      {item.labels.length > 3 && <span class="fact more-labels">+{item.labels.length - 3}</span>}
      <Due item={item} />
    </>
  );
}

export function Nothing({ title, children }: { title: string; children?: ComponentChildren }) {
  return (
    <div class="empty">
      <h2>{title}</h2>
      {children}
    </div>
  );
}

export const NewButton = ({ label = "New item" }: { label?: string }) => (
  <button type="button" class="button primary" onClick={() => put({ draft: {} })}>
    {label}
  </button>
);
