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
import type { Pick } from "./picker";

export const VIEWS = ["board", "list", "cycles", "roadmap", "ideas", "insights"] as const;
export type View = (typeof VIEWS)[number];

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
  pick: null,
  help: false,
};

const listeners = new Set<() => void>();
const undos: Edit[][] = [];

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

/** reads everything again. Only the latest answer counts */
export async function load(): Promise<void> {
  const mine = ++asked;
  try {
    here = (await ask.overview()).here;
    const work = here ? await ask.work(here) : null;
    if (mine !== asked) return;
    // nothing of one project stays on screen in another
    const moved = state.work && work?.project !== state.work.project;
    if (moved) undos.length = 0;
    put({
      work,
      problem: "",
      ...(moved ? { open: null, query: "", draft: null, pick: null } : {}),
    });
  } catch (error) {
    if (mine === asked) put({ problem: error instanceof Error ? error.message : String(error) });
  }
}

/** does something, shows it at once, and remembers how to take it back */
export async function act(edits: Edit[], done?: string): Promise<string[]> {
  if (!here || !edits.length) return [];
  preview(edits);
  const written = await attempt(ask.change(here, edits), () => done ?? null);
  if (written?.undo.length) undos.push(written.undo);
  await load();
  return written?.targets ?? [];
}

export const set = (items: Item[], fields: Partial<Fields>, done?: string): Promise<string[]> =>
  act(
    items.map((i) => ({ on: "item", target: i.id, set: fields })),
    done,
  );

export async function undo(): Promise<void> {
  const edits = undos.pop();
  if (!edits) return say("There is nothing to undo.");
  if (here) await attempt(ask.change(here, edits), () => "Undone");
  await load();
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
