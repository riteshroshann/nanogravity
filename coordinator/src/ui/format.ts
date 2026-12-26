const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** 3m, 5h, 2d */
export function age(at: number, now = Date.now()): string {
  const gap = Math.max(0, now - at);
  if (gap < MINUTE) return "now";
  if (gap < HOUR) return `${Math.floor(gap / MINUTE)}m`;
  if (gap < DAY) return `${Math.floor(gap / HOUR)}h`;
  if (gap < 30 * DAY) return `${Math.floor(gap / DAY)}d`;
  return new Date(at).toLocaleDateString([], { month: "short", day: "numeric" });
}

const clock = (at: number): string =>
  new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

export function moment(at: number, now = Date.now()): string {
  const day = (time: number) => new Date(time).toDateString();
  if (day(at) === day(now)) return `Today at ${clock(at)}`;
  if (day(at) === day(now - DAY)) return `Yesterday at ${clock(at)}`;
  const date = new Date(at).toLocaleDateString([], { month: "short", day: "numeric" });
  return `${date}, ${clock(at)}`;
}

export function tokens(count: number): string {
  if (count < 1000) return String(count);
  if (count < 1_000_000) return `${(count / 1000).toFixed(count < 10_000 ? 1 : 0)}k`;
  return `${(count / 1_000_000).toFixed(1)}M`;
}

export const plural = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`;

export const baseName = (path: string): string =>
  path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

/** 12s, then 1m 04s */
export const elapsed = (ms: number): string => {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
};
