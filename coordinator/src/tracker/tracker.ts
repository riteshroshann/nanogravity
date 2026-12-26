import { randomUUID } from "node:crypto";
import { z } from "zod";
import { redact } from "../artifacts/redact";
import { Log } from "./log";
import {
  type Change,
  type Comment,
  type Cycle,
  currentCycle,
  dayOf,
  daysBetween,
  type Edit,
  type Item,
  isFinished,
  isWork,
  KINDS,
  MOST_LABELS,
  type Moment,
  type On,
  PRIORITIES,
  RULES,
  type Rule,
  type SavedView,
  STATES,
  TYPES,
  type Written,
} from "./types";

const YOU = "you";
/** names an agent can't sign with */
const RESERVED = new Set([YOU, "rule", "git"]);
/** the owner of a tracker that was brought in, who may not be the owner here */
const IMPORTED = "you (imported)";
/** how many things one call may change */
const MAX_EDITS = 5000;
/** what an agent may write in one call, and how full the log may get before only you can write */
const AGENT = { edits: 500, size: 1_000_000, full: 0.5 };

const day = z
  .string()
  // a roadmap from the year 1 would have a column for every month since
  .regex(/^(?:19|20)\d{2}-\d{2}-\d{2}$/, "That day is too far away.")
  .refine((d) => dayOf(Date.parse(`${d}T12:00`)) === d, "That day doesn't exist.");
const id = z.string().regex(/^[\w:.-]{1,80}$/);
const ids = z.array(id).max(100).transform(unique);
/** taking a secret out can make a text longer, and what is written has to be readable again */
const clean = (max: number) => (text: string) => redact(text).slice(0, max);
const words = (max: number) => z.string().max(max).transform(clean(max));
/** marks that turn text around or can't be seen, and nothing a language needs */
const UNSEEN = /[\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;
/** a single line, so it can't pass for more than one */
const line = (max: number) =>
  z
    .string()
    .transform((s) => s.replace(UNSEEN, "").replace(/\s+/g, " ").trim())
    .pipe(z.string().max(max).transform(clean(max)));
const name = (max: number) => line(max).refine((s) => s.length > 0, "It can't be empty.");
const address = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .transform(clean(2000))
  // anything with a scheme has to be the web; the rest is a path, checked again when opened
  .refine((to) => /^https?:\/\//i.test(to) || !/^[a-z][\w+.-]*:|^[\\/]{2}/i.test(to), {
    message: "A link has to be a web address or a file in the project.",
  });

/** what each kind of thing can hold. Reading and writing both go through this */
const SHAPES = {
  item: z.object({
    title: name(300),
    body: words(200_000),
    type: z.enum(TYPES),
    state: z.enum(STATES),
    priority: z.enum(PRIORITIES),
    labels: z.array(name(40)).max(MOST_LABELS).transform(unique),
    parent: id.nullable(),
    cycle: id.nullable(),
    start: day.nullable(),
    due: day.nullable(),
    estimate: z.number().min(0).max(1000).nullable(),
    blockedBy: ids,
    related: ids,
    links: z.array(z.object({ title: line(300), to: address })).max(100),
    assignee: line(60),
    gate: z.boolean(),
    order: z.number().finite(),
    removed: z.boolean(),
  }),
  cycle: z.object({
    name: name(120),
    goal: words(2000),
    start: day,
    end: day,
    removed: z.boolean(),
  }),
  view: z.object({ name: name(80), query: words(500), removed: z.boolean() }),
  comment: z.object({
    item: id,
    text: z.string().trim().min(1).max(50_000).transform(clean(50_000)),
    removed: z.boolean(),
  }),
  project: z.object({
    key: z.string().regex(/^[A-Z][A-Z0-9]{0,7}$/),
    rules: z.array(z.enum(RULES)).transform(unique),
  }),
} as const;
const PARTIAL = {
  item: SHAPES.item.partial(),
  cycle: SHAPES.cycle.partial(),
  view: SHAPES.view.partial(),
  comment: SHAPES.comment.partial(),
  project: SHAPES.project.partial(),
} satisfies Record<On, z.ZodType>;

/** without these there is nothing to show */
const NEEDS: Record<On, string[]> = {
  item: ["title"],
  cycle: ["name", "start", "end"],
  view: ["name", "query"],
  comment: ["item", "text"],
  project: [],
};
const lacks = (on: On, set: Thing): string | undefined => NEEDS[on].find((k) => !set[k]);

/** what can't be true, however it got into the log */
function impossible(on: On, thing: Thing): string | undefined {
  const { start, end, due } = thing as { start?: string; end?: string; due?: string };
  if (on === "item" && start && due && due < start) return "It can't be due before it starts.";
  if (on !== "cycle" || !start || !end) return undefined;
  if (end < start) return "A cycle can't end before it starts.";
  return daysBetween(start, end) > 366 ? "A cycle can't be longer than a year." : undefined;
}

const Line = z.object({
  id: z.string().min(1).max(200),
  at: z.number().min(0).max(8.64e15),
  // no name this writes has more in it, and one that has may be made to look like yours
  by: z.string().regex(/^[\w. ()-]{1,60}$/),
  on: z.enum(KINDS),
  target: id,
  set: z.record(z.string(), z.unknown()),
});

/** what an item says it is */
const SAID = ["title", "body", "links"] as const;
const changed = (a: unknown, b: unknown): boolean => JSON.stringify(a) !== JSON.stringify(b);

/** plain letters only: a name that merely looks like the owner's is a lie too */
function signed(called: string, otherwise: string): string {
  const by = called
    .replace(/[^\w.-]+/g, " ")
    .trim()
    .slice(0, 40)
    .trim();
  const [first = ""] = by.toLowerCase().match(/[a-z\d]+/) ?? [];
  return !first || RESERVED.has(first) ? otherwise : by;
}
const isOwner = (by: string): boolean => by === YOU || by === IMPORTED;
const isState = (field: { name: string }): boolean => field.name === "state";

function unique<T>(list: T[]): T[] {
  return [...new Set(list)];
}

type Thing = Record<string, unknown>;

const partOf = ({ parent }: Item): string[] => (parent ? [parent] : []);
const waitsFor = ({ blockedBy }: Item): string[] => blockedBy;

/** NANO for nanogravity, MSD for my-second-draft */
export function keyFor(name: string): string {
  const parts = name.toUpperCase().match(/[A-Z][A-Z0-9]*/g) ?? [];
  const short = parts.length > 1 ? parts.map((p) => p[0]).join("") : (parts[0] ?? "");
  return short.slice(0, 4) || "ITEM";
}

/**
 * The tracker of one project. The log is the truth: everything here comes from reading it from
 * the top, which also makes history and undo free. An item's number is its place in the log, so
 * two programs adding at once never give out the same one.
 */
export class Tracker {
  private log: Log;
  private seen = new Set<string>();
  private items = new Map<string, Item>();
  private cycles = new Map<string, Cycle>();
  private views = new Map<string, SavedView>();
  private comments = new Map<string, Comment>();
  private moments = new Map<string, Moment[]>();
  private project: { key: string; rules: Rule[] } | null = null;
  private count = 0;
  /** cycles from another copy, which nothing here moves into by itself */
  private foreign = new Set<string>();

  constructor(
    file: string,
    private called: () => string,
  ) {
    this.log = new Log(file);
  }

  /** reads what this or another program added */
  sync(): this {
    let lines = this.log.read();
    if (!lines) {
      // deleted or replaced, so start over
      this.seen.clear();
      for (const map of [this.items, this.cycles, this.views, this.comments, this.moments])
        map.clear();
      this.foreign.clear();
      this.project = null;
      this.count = 0;
      lines = this.log.read() ?? [];
    }
    for (const line of lines) {
      const change = parse(line);
      if (change) this.apply(change);
    }
    return this;
  }

  get key(): string {
    return this.project?.key ?? keyFor(this.called());
  }

  get rules(): Rule[] {
    return this.project?.rules ?? [...RULES];
  }

  all(): Item[] {
    return [...this.items.values()].filter((i) => !i.removed);
  }

  allCycles(): Cycle[] {
    return [...this.cycles.values()]
      .filter((c) => !c.removed)
      .sort((a, b) => a.start.localeCompare(b.start));
  }

  allViews(): SavedView[] {
    return [...this.views.values()].filter((v) => !v.removed);
  }

  item(id: string): Item | undefined {
    const item = this.items.get(id);
    return item?.removed ? undefined : item;
  }

  /** by key, whatever its case, or by id */
  find(named: string): Item | undefined {
    const wanted = named.trim().toUpperCase();
    return this.item(named) ?? this.all().find((i) => i.key === wanted);
  }

  history(item: string): Moment[] {
    return (this.moments.get(item) ?? []).filter(
      (m) => m.text === undefined || !this.comments.get(m.id)?.removed,
    );
  }

  /** what the owner does; the only way to finish something that waits for them */
  change(edits: Edit[]): Written {
    if (edits.length > MAX_EDITS) throw new Error(`At most ${MAX_EDITS} changes at a time.`);
    return this.write(YOU, edits);
  }

  /** what an agent does, under its own name and within its limits */
  agent(called: string, edits: Edit[]): Written {
    if (edits.length > AGENT.edits || JSON.stringify(edits).length > AGENT.size)
      throw new Error("That is too much at once. Save it in smaller parts.");
    if (this.log.used > AGENT.full)
      throw new Error("The tracker is nearly full, so only the owner can add to it.");
    return this.write(signed(called, "agent"), edits);
  }

  /** a commit that names items: "fixes NANO-4" finishes it, a bare NANO-4 means it was begun */
  commit(hash: string, message: string, at: number): void {
    if (!this.rules.includes("commits") || this.log.used > 0.99) return;
    const named = new RegExp(
      `(?:\\b(fix(?:e[sd])?|close[sd]?|resolve[sd]?|finish(?:e[sd])?)[ :]+#?)?\\b${this.key}-(\\d{1,7})\\b`,
      "gi",
    );
    for (const [, ends, number] of message.matchAll(named)) {
      const item = this.find(`${this.key}-${number}`);
      const id = `git:${hash}:${item?.id}`;
      // git counts in whole seconds
      if (!item || item.created > at + 1000 || this.seen.has(id) || isFinished(item.state))
        continue;
      // whoever moved it after this commit knew better
      const moved = this.moments.get(item.id)?.findLast((m) => m.fields?.some(isState))?.at ?? 0;
      if (moved > at + 1000) continue;
      const state = ends ? "done" : item.state === "review" ? "review" : "doing";
      this.write("git", [{ on: "item", target: item.id, set: { state } }], id);
    }
  }

  /** what doesn't fit in a cycle that is over moves to the one that runs now, or the next */
  settle(today = dayOf()): void {
    if (!this.rules.includes("carry") || this.log.used > 0.99) return;
    const cycles = this.allCycles();
    const own = cycles.filter((c) => !this.foreign.has(c.id));
    const next = currentCycle(own, today) ?? own.find((c) => c.start > today);
    if (!next) return;
    const over = new Set(cycles.filter((c) => c.end < today).map((c) => c.id));
    const left = this.all().filter((i) => i.cycle && over.has(i.cycle) && !isFinished(i.state));
    this.write(
      "rule",
      left.map((i) => ({ on: "item", target: i.id, set: { cycle: next.id } })),
    );
  }

  /**
   * Joins another copy of a tracker to this one. It can be anyone's, so it only ever adds: what is
   * here already stays as it is, and nothing in it is signed as you.
   */
  merge(lines: Iterable<unknown>): number {
    this.sync();
    const fresh = [...lines].flatMap((line) => {
      const change = parse(line);
      if (!change || change.on === "project" || this.seen.has(change.id)) return [];
      if (this.things(change.on).has(change.target)) return [];
      const by = isOwner(change.by.trim().toLowerCase()) ? IMPORTED : signed(change.by, "import");
      // a cycle has no owner to show, so its line says where it came from
      return [{ ...change, by: change.on === "cycle" ? IMPORTED : by }];
    });
    this.log.append(fresh);
    this.sync();
    return fresh.length;
  }

  private write(by: string, edits: Edit[], id?: string): Written {
    this.sync();
    const at = Date.now();
    // each is checked as if those before it were already there
    const draft = new Map<string, Thing>();
    const changes = edits.flatMap((edit): Change[] => {
      const { on, target } = edit;
      if (!KINDS.includes(on)) throw new Error("There is no such thing to change.");
      const made = on === "project" ? "project" : (target ?? randomUUID());
      const set = this.checked(by, on, target, made, edit.set, draft);
      draft.set(made, { ...draft.get(made), ...set });
      return Object.keys(set).length
        ? [{ id: id ?? randomUUID(), at, by, on, target: made, set }]
        : [];
    });
    if (!changes.length) return { targets: [], undo: [] };
    // its name can change later, but the keys already written down can't
    if (!this.project && changes.some((c) => c.on === "item"))
      changes.unshift({
        id: randomUUID(),
        at,
        by: "rule",
        on: "project",
        target: "project",
        set: { key: this.key },
      });
    // better to say so now than to find it gone later
    if (changes.some((c) => !parse(c))) throw new Error("That can't be kept as it is.");
    const undo = changes.toReversed().flatMap((c) => this.inverse(c));
    this.log.append(changes);
    this.sync();
    const targets = changes.filter((c) => c.by === by).map((c) => c.target);
    return { targets, undo: [...this.follow(changes), ...undo] };
  }

  private things(on: On): Map<string, Item | Cycle | SavedView | Comment> {
    if (on === "item") return this.items;
    if (on === "cycle") return this.cycles;
    return on === "view" ? this.views : this.comments;
  }

  /** the change that takes a change back */
  private inverse({ on, target, set }: Change): Edit[] {
    const thing =
      on === "project"
        ? this.project && { ...this.project }
        : (this.things(on).get(target) as Thing | undefined);
    if (!thing) return on === "project" ? [] : [{ on, target, set: { removed: true } }];
    const was = Object.fromEntries(Object.keys(set).map((k) => [k, (thing as Thing)[k]]));
    return [{ on, target, set: was }];
  }

  /** what may be written: the right shape, about things that exist, by someone who may */
  private checked(
    by: string,
    on: On,
    target: string | undefined,
    made: string,
    given: unknown,
    draft: Map<string, Thing>,
  ) {
    const known = target !== undefined;
    if (on !== "project" && known && !this.things(on).has(target))
      throw new Error("That isn't here any more.");
    const parsed = PARTIAL[on].safeParse(given);
    if (!parsed.success) throw new Error(explain(parsed.error));
    const set = parsed.data as Thing;
    if (by !== YOU && by !== "rule") this.allowed(on, target, set);
    if (on === "item") this.fits(made, set, draft);
    const wrong =
      on !== "project" &&
      impossible(on, { ...this.things(on).get(made), ...draft.get(made), ...set });
    if (wrong) throw new Error(wrong);
    if (on === "comment" && set.item && !this.item(set.item as string))
      throw new Error("That item isn't here any more.");
    const missing = known ? undefined : lacks(on, set);
    if (missing) throw new Error(`A new ${on} needs a ${missing}.`);
    return set;
  }

  /** agents add and move work; what was agreed with the owner stays theirs */
  private allowed(on: On, target: string | undefined, set: Thing): void {
    if (on === "project") throw new Error("Only the owner changes how the tracker works.");
    if (set.removed) throw new Error("Only the owner removes things. Cancel the item instead.");
    if (on === "comment" && target) throw new Error("A comment can't be changed.");
    if (on !== "item") return;
    const item = target ? this.items.get(target) : undefined;
    if (item?.gate) {
      if (set.type && set.type !== item.type)
        throw new Error(`Only the owner can make ${item.key} something else.`);
      if (set.gate === false)
        throw new Error(`${item.key} waits for the owner's approval, and only they can lift that.`);
      const same = (k: "state" | (typeof SAID)[number]) =>
        set[k] === undefined || !changed(set[k], item[k]);
      if (isFinished(item.state) && !(same("state") && SAID.every(same)))
        throw new Error(`The owner settled ${item.key}. Ask them before changing it.`);
    }
    if ((item?.gate || set.gate) && !isFinished(item?.state ?? "todo")) {
      if (set.state === "cancelled")
        throw new Error(`Only the owner can cancel ${item?.key ?? "something that is gated"}.`);
      if (set.state === "done") set.state = "review";
    }
  }

  /** no item inside itself, waiting on itself, or tied to something that isn't there */
  private fits(made: string, set: Thing, draft: Map<string, Thing>): void {
    const parent = set.parent as string | null | undefined;
    if (parent) {
      if (!this.item(parent)) throw new Error("The item it should be part of isn't here.");
      if (this.reaches(parent, made, partOf, draft))
        throw new Error("An item can't be part of itself.");
    }
    if (set.cycle && !this.cycles.has(set.cycle as string))
      throw new Error("That cycle isn't here any more.");
    for (const other of [
      ...((set.blockedBy as string[]) ?? []),
      ...((set.related as string[]) ?? []),
    ])
      if (other === made) throw new Error("An item can't be tied to itself.");
      else if (!this.items.has(other)) throw new Error("One of those items isn't here any more.");
    for (const other of (set.blockedBy as string[]) ?? [])
      if (this.reaches(other, made, waitsFor, draft))
        throw new Error("Those two would wait for each other forever.");
  }

  private reaches(
    from: string,
    to: string,
    next: (item: Item) => string[],
    draft?: Map<string, Thing>,
  ): boolean {
    const seen = new Set<string>();
    const left = [from];
    for (let at = left.pop(); at; at = left.pop()) {
      if (at === to) return true;
      if (seen.has(at)) continue;
      seen.add(at);
      const item = this.items.get(at);
      if (item) left.push(...next({ ...item, ...draft?.get(at) }));
    }
    return false;
  }

  /** what a change sets in motion, and how to take that back */
  private follow(changes: Change[]): Edit[] {
    const edits = new Map<string, Edit>();
    for (const { id, on, target, set } of changes) {
      // something written down after it was done finishes nothing
      const made = this.moments.get(target)?.[0]?.id === id;
      const item = on === "item" && set.state ? this.item(target) : undefined;
      const parent = item?.parent ? this.item(item.parent) : undefined;
      if (!item || !parent || isFinished(parent.state)) continue;
      const parts = this.all().filter((i) => i.parent === parent.id && isWork(i));
      let state: Item["state"] | null = null;
      if (this.rules.includes("start") && ["backlog", "todo"].includes(parent.state))
        if (item.state === "doing" || item.state === "review") state = "doing";
      if (
        this.rules.includes("finish") &&
        !made &&
        parts.every((i) => isFinished(i.state)) &&
        parts.some((i) => i.state === "done")
      )
        state = parent.gate ? "review" : "done";
      if (state && state !== parent.state)
        edits.set(parent.id, { on: "item", target: parent.id, set: { state } });
    }
    // each step up the tree finishes or starts something, so this ends
    return edits.size ? this.write("rule", [...edits.values()]).undo : [];
  }

  private apply(change: Change): void {
    if (this.seen.has(change.id)) return;
    this.seen.add(change.id);
    const { on, target, set, by } = change;
    // checked when it was written too, but this is what makes it so
    if (!isOwner(by)) {
      delete set.removed;
      if (on === "project" && by !== "rule") return;
      if (on === "comment" && this.comments.has(target)) return;
    }
    if (on === "project") {
      const next = set as Partial<{ key: string; rules: Rule[] }>;
      this.project = {
        key: next.key ?? this.key,
        rules: next.rules ?? this.rules,
      };
      if (next.key)
        for (const item of this.items.values())
          item.key = `${next.key}-${item.key.slice(item.key.lastIndexOf("-") + 1)}`;
      return;
    }
    if (on === "item") {
      this.applyItem(change);
      return;
    }
    const things = this.things(on) as Map<string, unknown>;
    const known = things.get(target) as Thing | undefined;
    if ((!known && lacks(on, set)) || impossible(on, { ...known, ...set })) return;
    if (on === "comment") this.told(change, known as Comment | undefined);
    if (on === "cycle")
      if (by === IMPORTED) this.foreign.add(target);
      else if (by === YOU) this.foreign.delete(target);
    things.set(target, { goal: "", removed: false, ...known, ...set, id: target });
  }

  /** a comment stays with its item, and counts for as long as it is there */
  private told({ at, by, target, set }: Change, known: Comment | undefined): void {
    if (known) delete set.item;
    const owner = this.items.get(known?.item ?? (set.item as string));
    if (!owner) return;
    const was = known && !known.removed ? 1 : 0;
    owner.comments += ((set.removed ?? known?.removed) ? 0 : 1) - was;
    owner.updated = at;
    if (!known) this.moments.get(owner.id)?.push({ id: target, at, by, text: set.text as string });
  }

  private applyItem({ id, at, by, target, set }: Change): void {
    const next = set as Partial<Item>;
    let item = this.items.get(target);
    if (impossible("item", { ...item, ...set })) return;
    // two programs can each write half of a circle
    if (next.parent && this.reaches(next.parent, target, partOf)) delete next.parent;
    if (next.blockedBy)
      next.blockedBy = next.blockedBy.filter((other) => !this.reaches(other, target, waitsFor));
    // the owner may have gated it in the moment this was written
    if (item?.gate && !isOwner(by)) {
      delete next.gate;
      delete next.type;
      // what you approved is what it said then
      if (isFinished(item.state)) for (const field of SAID) delete next[field];
      if (next.state && isFinished(next.state) && !isFinished(item.state)) next.state = "review";
    }
    if (!item) {
      if (lacks("item", set)) return;
      const number = ++this.count;
      item = {
        id: target,
        key: `${this.key}-${number}`,
        title: next.title as string,
        body: "",
        type: "task",
        state: "backlog",
        priority: "none",
        labels: [],
        parent: null,
        cycle: null,
        start: null,
        due: null,
        estimate: null,
        blockedBy: [],
        related: [],
        links: [],
        assignee: "",
        gate: false,
        order: number * 1024,
        removed: false,
        by,
        created: at,
        updated: at,
        started: null,
        finished: null,
        comments: 0,
      };
      this.items.set(target, item);
      this.moments.set(target, [{ id, at, by, fields: [] }]);
    } else {
      const was = item as unknown as Thing;
      const fields = Object.entries(set)
        .filter(([k, v]) => k !== "order" && changed(was[k], v))
        .map(([k, v]) => ({
          name: k,
          // the whole text twice would be most of the page
          from: k === "body" ? "" : was[k],
          to: k === "body" ? "" : v,
        }));
      if (fields.length) this.moments.get(target)?.push({ id, at, by, fields });
    }
    const { state } = next;
    if (state && state !== item.state) {
      if (state === "doing" || state === "review") item.started ??= at;
      item.finished = isFinished(state) ? at : null;
    }
    Object.assign(item, next, { updated: at });
  }
}

/** a line someone wrote, or null when it isn't one this could have written */
function parse(line: unknown): Change | null {
  const change = Line.safeParse(line);
  if (!change.success) return null;
  const set = PARTIAL[change.data.on].safeParse(change.data.set);
  return set.success ? { ...change.data, set: set.data as Thing } : null;
}

function explain(error: z.ZodError): string {
  const [issue] = error.issues;
  const field = issue?.path.join(".") ?? "";
  if (issue?.code === "custom") return issue.message;
  return `${field || "That"} isn't something the tracker can keep: ${issue?.message ?? "wrong shape"}`;
}
