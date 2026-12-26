import { useLayoutEffect, useReducer } from "preact/hooks";
import { remember, remembered } from "./api";

export type Tab = "board" | "timeline" | "decisions" | "library" | "brief";

export type Open =
  | { type: "session"; id: string; event?: string }
  | { type: "document"; project: string; id: string; version?: string }
  | { type: "write"; project: string };

interface Place {
  /** the project this was about, so another folder starts fresh */
  project: string | null;
  tab: Tab;
  /** opened on top of each other; the last one shows */
  open: Open[];
  query: string;
}

const START: Omit<Place, "project"> = { tab: "board", open: [], query: "" };
export const place: Place = { project: null, ...START, ...remembered<Partial<Place>>() };

const listeners = new Set<() => void>();

export function go(patch: Partial<Place>): void {
  Object.assign(place, patch);
  remember({ project: place.project, tab: place.tab, open: place.open });
  for (const listener of listeners) listener();
}

export const show = (open: Open): void => go({ open: [...place.open, open] });
export const back = (): void => go({ open: place.open.slice(0, -1) });

/** nothing of one project stays on screen in another */
export function enter(project: string): void {
  if (place.project !== project) go({ ...START, project });
}

export function usePlace(): Place {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useLayoutEffect(() => {
    const listener = () => refresh(undefined as never);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return place;
}
