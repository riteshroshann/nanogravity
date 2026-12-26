import { addDays, type Cycle, dayOf, daysBetween, type Item, isFinished, isWork } from "./types";

/** what an item counts for in a cycle; one without an estimate still counts */
const weight = (item: Item): number => item.estimate ?? 1;

/** the word after a sum of them, once anything has an estimate */
export const unit = (items: Item[]): string => (items.some((i) => i.estimate) ? " points" : "");

export interface Progress {
  done: number;
  total: number;
}

/** cancelled work was never going to be done, so it counts for neither */
export function progress(items: Item[]): Progress {
  const real = items.filter((i) => i.state !== "cancelled");
  return {
    done: real.filter((i) => i.state === "done").reduce((sum, i) => sum + weight(i), 0),
    total: real.reduce((sum, i) => sum + weight(i), 0),
  };
}

/** what was left at the end of each day of a cycle, up to today */
export function burndown(
  cycle: Cycle,
  items: Item[],
  today = dayOf(),
): { day: string; left: number }[] {
  const mine = items.filter((i) => i.cycle === cycle.id && i.state !== "cancelled");
  const days = Array.from({ length: daysBetween(cycle.start, cycle.end) + 1 }, (_, i) =>
    addDays(cycle.start, i),
  );
  return days.flatMap((day) => {
    if (day > today) return [];
    const left = mine
      .filter((m) => !(m.finished && dayOf(m.finished) <= day))
      .reduce((sum, m) => sum + weight(m), 0);
    return { day, left };
  });
}

export interface Week {
  /** its Monday */
  start: string;
  made: number;
  done: number;
}

export function weeks(items: Item[], count: number, today = dayOf()): Week[] {
  const weekday = (new Date(`${today}T12:00`).getDay() + 6) % 7;
  const monday = addDays(today, -weekday);
  const all = Array.from(
    { length: count },
    (_, i): Week => ({ start: addDays(monday, (i + 1 - count) * 7), made: 0, done: 0 }),
  );
  const at = (moment: number) =>
    all[count - 1 + Math.floor(daysBetween(monday, dayOf(moment)) / 7)];
  for (const item of items.filter(isWork)) {
    const made = at(item.created);
    if (made) made.made++;
    const done = item.state === "done" && item.finished ? at(item.finished) : undefined;
    if (done) done.done++;
  }
  return all;
}

/** the middle of how many days things took once they were begun */
export function pace(items: Item[]): number | null {
  const took = items
    .flatMap((i) =>
      i.state === "done" && i.started && i.finished ? [(i.finished - i.started) / 86_400_000] : [],
    )
    .sort((a, b) => a - b);
  if (!took.length) return null;
  const middle = took.length >> 1;
  const high = took[middle] ?? 0;
  return took.length % 2 ? high : (high + (took[middle - 1] ?? 0)) / 2;
}

/** open work and what is late, for the numbers at the top */
export function now(items: Item[], today = dayOf()) {
  const work = items.filter(isWork);
  const open = work.filter((i) => !isFinished(i.state));
  const week = addDays(today, -6);
  return {
    open: open.length,
    doing: open.filter((i) => i.state === "doing").length,
    waiting: open.filter((i) => i.state === "review").length,
    overdue: open.filter((i) => i.due && i.due < today).length,
    done: work.filter((i) => i.state === "done" && i.finished && dayOf(i.finished) >= week).length,
  };
}
