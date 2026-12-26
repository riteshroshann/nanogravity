import { useLayoutEffect, useReducer } from "preact/hooks";
import { remember, remembered } from "./api";

export type Tab = "timeline" | "decisions" | "library" | "brief";

export type Open =
  | { type: "session"; id: string; event?: string }
  | { type: "document"; project: string; id: string; version?: string }
  | { type: "write"; project: string };

interface Place {
  project: string | null;
  tab: Tab;
  /** opened on top of each other; the last one shows */
  open: Open[];
  query: string;
  everywhere: boolean;
  sidebar: boolean;
  before: string | null;
}

const saved = remembered<Partial<Place>>();
export const place: Place = {
  project: null,
  tab: "timeline",
  open: [],
  query: "",
  everywhere: true,
  sidebar: window.innerWidth > 820,
  before: null,
  ...saved,
};
// a narrow page starts with what was asked for, not with the list
if (window.innerWidth <= 820) place.sidebar = false;

const listeners = new Set<() => void>();

export function go(patch: Partial<Place>): void {
  Object.assign(place, patch);
  remember({ project: place.project, tab: place.tab, open: place.open, sidebar: place.sidebar });
  for (const listener of listeners) listener();
}

export const show = (open: Open): void => go({ open: [...place.open, open] });
export const back = (): void => go({ open: place.open.slice(0, -1) });

export function openProject(project: string | null): void {
  go({
    project,
    open: [],
    query: "",
    before: null,
    ...(project ? {} : place.tab === "brief" ? { tab: "timeline" } : {}),
    ...(window.innerWidth <= 820 ? { sidebar: false } : {}),
  });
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
