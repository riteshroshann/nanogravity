import { useLayoutEffect, useMemo, useReducer } from "preact/hooks";
import { matcher } from "../../tracker/query";
import {
  type Cycle,
  type Edit,
  type Fields,
  type Item,
  isFinished,
  type Snapshot,
} from "../../tracker/types";
import { ask, attempt, remember, remembered, say } from "../artifacts/api";
import { words } from "./fields";
import type { Pick } from "./picker";

export const VIEW_NAMES = {
  board: "Board",
  list: "List",
  cycles: "Cycles",
  roadmap: "Roadmap",
  ideas: "Ideas",
  insights: "Insights",
};
export type View = keyof typeof VIEW_NAMES;
export const VIEWS = Object.keys(VIEW_NAMES) as View[];

interface State {
  work: Snapshot | null;
  /** loading went wrong, and this is why */
  problem: string;
  view: View;
  query: string;
  /** the item opened at the side */
  open: string | null;
  /** a new item being written, and what it starts with */
  draft: Partial<Fields> | null;
  /** what was typed when that closed without an answer, so Escape never costs any words */
  unsent: Partial<Fields>;
  pick: Pick | null;
  help: boolean;
}

const kept = remembered<Partial<State>>();
export const state: State = {
  work: null,
  problem: "",
  view: kept?.view ?? "board",
  query: kept?.query ?? "",
  open: kept?.open ?? null,
  draft: null,
  unsent: {},
  pick: null,
  help: false,
};

const listeners = new Set<() => void>();
interface Undo {
  edits: Edit[];
  /** what each of them would change, as it was left */
  left: string[];
}
const undos: Undo[] = [];

export function put(patch: Partial<State>): void {
  Object.assign(state, patch);
  remember({ view: state.view, query: state.query, open: state.open });
  for (const listener of listeners) listener();
}

export function useStore(): State {
  const [, draw] = useReducer((n: number) => n + 1, 0);
  useLayoutEffect(() => {
    const listener = () => draw(undefined as never);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return state;
}

let here: string | null = null;
let asked = 0;

const read = async (): Promise<Snapshot | null> => {
  here = (await ask.overview()).here;
  return here ? ask.work(here) : null;
};

/** reads everything again. Only the latest answer counts, and none older than what is being sent */
export async function load(): Promise<void> {
  const mine = ++asked;
  try {
    const work = await read();
    if (mine !== asked || busy) return;
    // nothing of one project stays on screen in another
    const moved = state.work && work?.project !== state.work.project;
    if (moved) {
      undos.length = 0;
      words.clear();
    }
    const about = state.pick?.about;
    const gone = about && !work?.items.some((i) => i.id === about);
    put({
      work,
      problem: "",
      ...(gone ? { pick: null } : {}),
      ...(moved ? { open: null, query: "", draft: null, unsent: {}, pick: null } : {}),
    });
  } catch (error) {
    if (mine === asked) put({ problem: error instanceof Error ? error.message : String(error) });
  }
}

/** changes go out one after the other, and the page is drawn again after the last */
let doing: Promise<unknown> = Promise.resolve();
let busy = 0;
function queue<T>(job: () => Promise<T>): Promise<T> {
  busy++;
  const run = doing.then(job).finally(() => (--busy ? undefined : load()));
  doing = run.catch(() => undefined);
  return run;
}

/** does something, shows it at once, and remembers how to take it back */
export function act(edits: Edit[], done?: string): Promise<string[]> {
  if (!here || !edits.length) return Promise.resolve([]);
  const project = here;
  preview(edits);
  return queue(async () => {
    const written = await attempt(ask.change(project, edits), () => done ?? null);
    if (written?.undo.length) {
      const work = await read();
      undos.push({ edits: written.undo, left: written.undo.map((e) => holds(e, work)) });
    }
    return written?.targets ?? [];
  });
}

/** sends what a field says and empties it; words that couldn't be kept come back */
export async function send(field: HTMLInputElement | HTMLTextAreaElement, edit: Edit) {
  const text = field.value;
  field.value = "";
  const made = await act([edit]);
  if (!made.length && !field.value) field.value = text;
}

export const set = (items: Item[], fields: Partial<Fields>, done?: string): Promise<string[]> =>
  act(
    items.map((i) => ({ on: "item", target: i.id, set: fields })),
    done,
  );

/** what the fields an edit is about hold */
function holds({ on, target, set }: Edit, work: Snapshot | null): string {
  const things = { item: work?.items, cycle: work?.cycles, view: work?.views, comment: [] };
  const thing = on === "project" ? work : things[on]?.find((t) => t.id === target);
  return JSON.stringify(Object.keys(set).map((k) => Reflect.get(thing ?? {}, k)));
}

/** takes back the last thing you did, unless someone has changed the same since */
export const undo = (): Promise<void> =>
  queue(async () => {
    const last = undos.pop();
    if (!last || !here) return say("There is nothing to undo.");
    const work = await read();
    const edits = last.edits.filter((edit, i) => holds(edit, work) === last.left[i]);
    if (!edits.length) return say("That has changed since, so it stays as it is.");
    await attempt(ask.change(here, edits), () => "Undone");
  });

/** an item as it is now, not as it was when something about it was opened */
export const current = (id: string | undefined): Item | undefined =>
  state.work?.items.find((i) => i.id === id);

/** the item about to have the focus, for a key that comes before it does */
export let next: string | undefined;

/** gives an item the focus, when what had it is gone */
export function focusItem(id: string | undefined): void {
  next = id;
  requestAnimationFrame(() => {
    next = undefined;
    if (!id || (document.activeElement && document.activeElement !== document.body)) return;
    document.querySelector<HTMLElement>(`.tracker-main [data-item="${CSS.escape(id)}"]`)?.focus();
  });
}

/** what the answer will most likely be, so nothing jumps back while it is on its way */
function preview(edits: Edit[]): void {
  const { work } = state;
  if (!work) return;
  const changes = new Map(
    edits.flatMap((e) => (e.on === "item" && e.target ? [[e.target, e.set]] : [])),
  );
  put({
    work: {
      ...work,
      items: work.items.flatMap((i) => {
        const next = { ...i, ...changes.get(i.id) };
        return next.removed ? [] : [next];
      }),
    },
  });
}

export interface Shown {
  work: Snapshot;
  /** every item, whatever the search says */
  byId: Map<string, Item>;
  /** what the search leaves, in the owner's order */
  items: Item[];
  parts: Map<string, Item[]>;
  cycles: Map<string, Cycle>;
}

export function useShown(work: Snapshot, query: string): Shown {
  return useMemo(() => {
    const byId = new Map(work.items.map((i) => [i.id, i]));
    const parts = new Map<string, Item[]>();
    for (const item of work.items)
      if (item.parent && byId.has(item.parent))
        parts.set(item.parent, [...(parts.get(item.parent) ?? []), item]);
    const items = work.items.filter(matcher(query, work)).sort((a, b) => a.order - b.order);
    return { work, byId, items, parts, cycles: new Map(work.cycles.map((c) => [c.id, c])) };
  }, [work, query]);
}

/** where an item goes when it is put between two others, moving the rest only when it must */
export function between(list: Item[], moved: Item, at: number, fields: Partial<Fields>): Edit[] {
  const others = list.filter((i) => i.id !== moved.id);
  const [before, after] = [others[at - 1], others[at]];
  const low = before?.order ?? (after ? after.order - 2048 : 0);
  const high = after?.order ?? low + 2048;
  const order = (low + high) / 2;
  if (order > low && order < high)
    return [{ on: "item", target: moved.id, set: { ...fields, order } }];
  const all = others.toSpliced(at, 0, moved);
  return all.map((i, n) => ({
    on: "item",
    target: i.id,
    set: { ...(i === moved ? fields : {}), order: (n + 1) * 1024 },
  }));
}

/** labels in use, most used first */
export function labelsOf(items: Item[]): string[] {
  const counts = new Map<string, number>();
  for (const label of items.flatMap((i) => i.labels))
    counts.set(label, (counts.get(label) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([label]) => label);
}

export const isOpen = (item: Item): boolean => !isFinished(item.state);
