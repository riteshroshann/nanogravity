export const STATES = ["backlog", "todo", "doing", "review", "done", "cancelled"] as const;
export type State = (typeof STATES)[number];
export const TYPES = ["task", "bug", "epic", "idea", "note"] as const;
/** as many as anyone could read on one item */
export const MOST_LABELS = 30;
export type Type = (typeof TYPES)[number];
export const PRIORITIES = ["none", "low", "medium", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const RULES = ["start", "finish", "commits", "carry"] as const;
export type Rule = (typeof RULES)[number];

/** what can be set on an item; everything else about it follows from its history */
export interface Fields {
  title: string;
  /** Markdown */
  body: string;
  type: Type;
  state: State;
  priority: Priority;
  labels: string[];
  /** the item this is a part of */
  parent: string | null;
  cycle: string | null;
  /** days, as 2026-12-31 */
  start: string | null;
  due: string | null;
  estimate: number | null;
  blockedBy: string[];
  related: string[];
  links: Link[];
  /** you, or an agent by name; empty for nobody */
  assignee: string;
  /** an agent can take it as far as review; only the owner finishes it */
  gate: boolean;
  order: number;
  removed: boolean;
}

export interface Link {
  title: string;
  /** a web address, or a file in the project */
  to: string;
}

export interface Item extends Fields {
  id: string;
  key: string;
  by: string;
  created: number;
  updated: number;
  /** when work on it began and ended, if it did */
  started: number | null;
  finished: number | null;
  comments: number;
}

export interface CycleFields {
  name: string;
  goal: string;
  start: string;
  end: string;
  removed: boolean;
}
export interface Cycle extends CycleFields {
  id: string;
}

export interface SavedView {
  id: string;
  name: string;
  query: string;
  removed: boolean;
}

export interface Comment {
  id: string;
  item: string;
  text: string;
  removed: boolean;
}

export const KINDS = ["item", "cycle", "view", "comment", "project"] as const;
export type On = (typeof KINDS)[number];

/** something to do; a new thing when it has no target */
export interface Edit {
  on: On;
  target?: string;
  set: Record<string, unknown>;
}

/** a line of the log: who set what, and when. Never changed once written */
export interface Change {
  id: string;
  at: number;
  by: string;
  on: On;
  target: string;
  set: Record<string, unknown>;
}

/** something that happened to an item, as its page shows it */
export interface Moment {
  id: string;
  at: number;
  by: string;
  /** a comment */
  text?: string;
  /** or a change: what each field was and became */
  fields?: { name: string; from: unknown; to: unknown }[];
}

export interface Snapshot {
  project: string;
  name: string;
  /** what comes before the number in every key */
  key: string;
  rules: Rule[];
  items: Item[];
  cycles: Cycle[];
  views: SavedView[];
}

export interface Written {
  /** what was made or changed, in the order it was asked for */
  targets: string[];
  /** doing these takes it back */
  undo: Edit[];
}

/** where else in this project's history an item comes up */
export interface Mention {
  kind: "session" | "commit" | "document";
  id: string;
  title: string;
  at: number;
  by: string;
}

export interface Trail {
  moments: Moment[];
  mentions: Mention[];
}

export const isFinished = (state: State): boolean => state === "done" || state === "cancelled";
/** ideas and notes are kept, not worked on */
export const isWork = ({ type }: Pick<Item, "type">): boolean => type !== "idea" && type !== "note";

/** today, or any moment, as 2026-12-31 where the owner is */
export function dayOf(at: number | Date = new Date()): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export const addDays = (day: string, count: number): string => {
  const [y = 0, m = 1, d = 1] = day.split("-").map(Number);
  return dayOf(new Date(y, m - 1, d + count));
};

/** whole days from one to the other, whatever the clocks did in between */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00Z`) - Date.parse(`${from}T00:00Z`)) / 86_400_000);

/** the cycle today falls in */
export const currentCycle = (cycles: Cycle[], today = dayOf()): Cycle | undefined =>
  cycles.find((c) => c.start <= today && today <= c.end);
