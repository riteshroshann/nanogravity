import type { Entry, SessionRow } from "../../artifacts/types";
import { plural } from "../format";

const DAY = 86_400_000;

export const dayOf = (at: number): string => new Date(at).toLocaleDateString("sv-SE");

/** Today, Yesterday, Thursday 18 December */
export function dayName(day: string, now = Date.now()): string {
  if (day === dayOf(now)) return "Today";
  if (day === dayOf(now - DAY)) return "Yesterday";
  const date = new Date(`${day}T12:00`);
  return date.toLocaleDateString([], {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(date.getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }),
  });
}

/** 22 Dec */
export const shortDay = (at: number): string =>
  new Date(at).toLocaleDateString([], { day: "numeric", month: "short" });

export const clock = (at: number): string =>
  new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

export const when = (at: number): string => `${dayName(dayOf(at))}, ${clock(at)}`;

const NAMES: Record<string, string> = {
  claude: "Claude",
  subagent: "A subagent",
  antigravity: "Antigravity",
  you: "You",
};
export const who = (agent: string | undefined): string => NAMES[agent ?? ""] ?? agent ?? "";

export function size(bytes: number): string {
  if (bytes < 1_000_000) return `${Math.max(1, Math.round(bytes / 1000))} kB`;
  if (bytes < 1_000_000_000) return `${Math.round(bytes / 1_000_000)} MB`;
  return `${(bytes / 1_000_000_000).toFixed(1)} GB`;
}

export const lines = (row: { added?: number; removed?: number }): string =>
  row.added || row.removed ? `+${row.added ?? 0} −${row.removed ?? 0}` : "";

export const about = (s: SessionRow): string =>
  [plural(s.turns, "message"), lines(s)].filter(Boolean).join(" · ");

/** what a step did, in one line */
export function stepName(entry: Entry): string {
  if (entry.kind === "thinking") return "Thought about it";
  if (entry.kind === "edit") return `${entry.title ?? "Changed"} ${entry.path ?? ""}`;
  return entry.title ?? entry.kind;
}
