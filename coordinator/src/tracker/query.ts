import {
  type Cycle,
  currentCycle,
  dayOf,
  type Item,
  isFinished,
  PRIORITIES,
  STATES,
  TYPES,
} from "./types";

export interface World {
  items: Item[];
  cycles: Cycle[];
}

type Test = (item: Item) => boolean;

/** words and `field:value` pairs, with quotes around anything that has spaces */
const TERM = /(-)?(?:([a-z]+):)?("[^"]*"?|[^\s"]+)/gi;

export const FIELDS = {
  state: STATES,
  type: TYPES,
  priority: PRIORITIES,
  is: ["open", "done", "blocked", "blocking", "overdue", "waiting", "gated", "loose"],
  cycle: ["current", "none"],
  label: [],
  assignee: ["you", "claude", "none"],
  by: ["you", "claude"],
  parent: [],
  due: [],
} as const satisfies Record<string, readonly string[]>;

/** items something still open waits for */
export function blockers(item: Item, byId: Map<string, Item>): Item[] {
  return item.blockedBy.flatMap((id) => {
    const other = byId.get(id);
    return other && !isFinished(other.state) ? [other] : [];
  });
}

/**
 * Everything has to match; commas inside one value mean any of them, a minus means not.
 * `state:todo,doing label:ui -priority:low "sign in"`
 */
export function matcher(query: string, { items, cycles }: World, today = dayOf()): Test {
  const byId = new Map(items.map((i) => [i.id, i]));
  const wanted = new Set(items.flatMap((i) => (isFinished(i.state) ? [] : i.blockedBy)));
  const tests: Test[] = [];
  for (const [whole, not, field, raw = ""] of query.matchAll(TERM)) {
    const value = raw.replaceAll('"', "").toLowerCase();
    if (!value) continue;
    const name = field?.toLowerCase() ?? "";
    const one = name in FIELDS ? fieldTest(name) : null;
    // an unknown field is only text with a colon in it
    const text = whole
      .slice(not ? 1 : 0)
      .replaceAll('"', "")
      .toLowerCase();
    const test: Test = one
      ? (item) => value.split(",").some((v) => v && one(item, v))
      : (item) => said(item).includes(text);
    tests.push(not ? (item) => !test(item) : test);
  }
  return (item) => tests.every((test) => test(item));

  function fieldTest(name: string): (item: Item, value: string) => boolean {
    switch (name) {
      case "is":
        return (item, value) => {
          const open = !isFinished(item.state);
          if (value === "open") return open;
          if (value === "done") return item.state === "done";
          if (value === "blocked") return open && blockers(item, byId).length > 0;
          if (value === "blocking") return open && wanted.has(item.id);
          if (value === "overdue") return open && item.due !== null && item.due < today;
          if (value === "waiting") return item.state === "review";
          if (value === "gated") return item.gate;
          return value === "loose" && !item.parent && !item.cycle;
        };
      case "cycle": {
        const now = currentCycle(cycles, today)?.id;
        return (item, value) => {
          if (value === "none") return !item.cycle;
          if (value === "current") return now !== undefined && item.cycle === now;
          const cycle = cycles.find((c) => c.id === item.cycle);
          return Boolean(cycle?.name.toLowerCase().includes(value));
        };
      }
      case "label":
        return (item, value) =>
          value === "none"
            ? !item.labels.length
            : item.labels.some((l) => l.toLowerCase() === value);
      case "assignee":
        return (item, value) => item.assignee.toLowerCase() === (value === "none" ? "" : value);
      case "by":
        return (item, value) => item.by.toLowerCase() === value;
      case "parent":
        return (item, value) =>
          value === "none"
            ? !item.parent
            : item.parent !== null && byId.get(item.parent)?.key.toLowerCase() === value;
      case "due":
        return (item, value) => {
          if (value === "none") return !item.due;
          const [, sign, day = ""] = value.match(/^([<>]?)(.+)$/) ?? [];
          const against = day === "today" ? today : day;
          if (!item.due) return false;
          return sign === "<"
            ? item.due < against
            : sign === ">"
              ? item.due > against
              : item.due === against;
        };
      default:
        return (item, value) => item[name as "state" | "type" | "priority"] === value;
    }
  }
}

const said = (item: Item): string =>
  `${item.key}\n${item.title}\n${item.labels.join("\n")}\n${item.body}`.toLowerCase();
