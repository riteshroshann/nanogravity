import { afterAll, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { matcher } from "../src/tracker/query";
import { burndown, now, pace, progress, weeks } from "../src/tracker/stats";
import { keyFor, Tracker } from "../src/tracker/tracker";
import { addDays, dayOf, type Edit, type Item } from "../src/tracker/types";
import { Whiteboard } from "../src/tracker/whiteboard";

const base = fs.mkdtempSync(path.join(os.tmpdir(), "tracker-"));
let count = 0;
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

const fresh = () => path.join(base, `${count++}.jsonl`);
const open = (file = fresh()) => new Tracker(file, () => "nanogravity").sync();
const add = (tracker: Tracker, title: string, set: Partial<Item> = {}): Item => {
  const { targets } = tracker.change([{ on: "item", set: { title, ...set } }]);
  return tracker.item(targets[0] ?? "") as Item;
};
const set = (item: Item, fields: Partial<Item>): Edit[] => [
  { on: "item", target: item.id, set: fields },
];

describe("items", () => {
  test("are numbered in the order they were written, whoever writes them", () => {
    const file = fresh();
    const [mine, theirs] = [open(file), open(file)];
    add(mine, "one");
    theirs.agent("claude", [{ on: "item", set: { title: "two" } }]);
    add(mine, "three");
    const keys = (t: Tracker) =>
      t
        .sync()
        .all()
        .map((i) => `${i.key} ${i.title}`);
    expect(keys(mine)).toEqual(["NANO-1 one", "NANO-2 two", "NANO-3 three"]);
    expect(keys(theirs)).toEqual(keys(mine));
    expect(keys(open(file))).toEqual(keys(mine));
  });

  test("a short name for the project comes from its own", () => {
    expect(["nanogravity", "My second draft", "42", "a_b"].map(keyFor)).toEqual([
      "NANO",
      "MSD",
      "ITEM",
      "AB",
    ]);
  });

  test("keep their key when the project gets another name", () => {
    const file = fresh();
    add(new Tracker(file, () => "nanogravity"), "one");
    expect(new Tracker(file, () => "gravity").sync().all()[0]?.key).toBe("NANO-1");
  });

  test("everything can be taken back, and what followed from it too", () => {
    const tracker = open();
    const epic = add(tracker, "epic", { type: "epic" });
    const part = add(tracker, "part", { parent: epic.id });
    const before = JSON.stringify(tracker.all().map(({ updated, started, ...i }) => i));
    const { undo } = tracker.change(set(part, { state: "done", labels: ["ui"] }));
    expect(tracker.item(epic.id)?.state).toBe("done");
    tracker.change(undo);
    expect(JSON.stringify(tracker.all().map(({ updated, started, ...i }) => i))).toBe(before);
    const made = tracker.change([{ on: "item", set: { title: "oops" } }]);
    tracker.change(made.undo);
    expect(tracker.all().map((i) => i.title)).toEqual(["epic", "part"]);
  });

  test("history says what changed, and only what changed", () => {
    const tracker = open();
    const item = add(tracker, "one");
    tracker.change(set(item, { title: "one", priority: "high", order: 3 }));
    tracker.change([{ on: "comment", set: { item: item.id, text: "looks right" } }]);
    const [made, changed, said] = tracker.history(item.id);
    expect(made?.fields).toEqual([]);
    expect(changed?.fields).toEqual([{ name: "priority", from: "none", to: "high" }]);
    expect(said?.text).toBe("looks right");
    expect(tracker.item(item.id)?.comments).toBe(1);
  });

  test("can't be inside themselves, wait for themselves, or hold what isn't there", () => {
    const tracker = open();
    const a = add(tracker, "a");
    const b = add(tracker, "b", { parent: a.id, blockedBy: [a.id] });
    const refuse = (fields: object) =>
      expect(() => tracker.change(set(a, fields as Partial<Item>))).toThrow();
    refuse({ parent: b.id });
    refuse({ parent: a.id });
    refuse({ blockedBy: [b.id] });
    refuse({ blockedBy: ["nobody"] });
    refuse({ cycle: "nothing" });
    refuse({ start: "2026-02-02", due: "2026-02-01" });
    refuse({ due: "2026-02-31" });
    refuse({ state: "finished" });
    refuse({ title: "  " });
    refuse({ links: [{ title: "x", to: "javascript:alert(1)" }] });
    refuse({ links: [{ title: "x", to: "\\\\server\\share" }] });
    expect(tracker.item(a.id)).toEqual(a);
  });
});

describe("rules", () => {
  test("an item starts and finishes with its parts", () => {
    const tracker = open();
    const epic = add(tracker, "epic");
    const [a, b] = [add(tracker, "a", { parent: epic.id }), add(tracker, "b", { parent: epic.id })];
    const state = () => tracker.item(epic.id)?.state;
    tracker.change(set(a, { state: "doing" }));
    expect(state()).toBe("doing");
    tracker.change(set(a, { state: "done" }));
    expect(state()).toBe("doing");
    tracker.change(set(b, { state: "cancelled" }));
    expect(state()).toBe("done");
  });

  test("a part written down as done finishes nothing", () => {
    const tracker = open();
    const epic = add(tracker, "epic");
    add(tracker, "a", { parent: epic.id, state: "done" });
    expect(tracker.item(epic.id)?.state).toBe("backlog");
  });

  test("can be turned off", () => {
    const tracker = open();
    const epic = add(tracker, "epic");
    const part = add(tracker, "a", { parent: epic.id });
    tracker.change([{ on: "project", set: { rules: [] } }]);
    tracker.change(set(part, { state: "done" }));
    expect(tracker.item(epic.id)?.state).toBe("backlog");
  });

  test("commits begin and finish what they name, once", () => {
    const tracker = open();
    const [a, b, c] = [add(tracker, "a"), add(tracker, "b"), add(tracker, "c", { gate: true })];
    const later = Date.now() + 1000;
    const read = () => {
      tracker.commit("abc", "tidy nano-1, fixes NANO-2 and closes NANO-3\nNANO-99", later);
      return [a, b, c].map((i) => tracker.item(i.id)?.state);
    };
    expect(read()).toEqual(["doing", "done", "review"]);
    tracker.change(set(b, { state: "todo" }));
    expect(read()).toEqual(["doing", "todo", "review"]);
    tracker.commit("old", "fixes NANO-1", 5);
    expect(tracker.item(a.id)?.state).toBe("doing");
  });

  test("work left in a cycle that is over moves on", () => {
    const tracker = open();
    const [past, next] = tracker.change([
      { on: "cycle", set: { name: "one", start: "2026-01-01", end: "2026-01-14" } },
      { on: "cycle", set: { name: "two", start: "2026-01-15", end: "2026-01-28" } },
    ]).targets as [string, string];
    const left = add(tracker, "left", { cycle: past });
    const done = add(tracker, "done", { cycle: past, state: "done" });
    tracker.settle("2026-01-14");
    expect(tracker.item(left.id)?.cycle).toBe(past);
    tracker.settle("2026-01-15");
    expect([left, done].map((i) => tracker.item(i.id)?.cycle)).toEqual([next, past]);
  });
});

describe("agents", () => {
  test("take gated work to review, and only the owner takes it further", () => {
    const tracker = open();
    const item = add(tracker, "ship it", { gate: true });
    const ask = (fields: Partial<Item>) => tracker.agent("claude", set(item, fields));
    ask({ state: "done" });
    expect(tracker.item(item.id)?.state).toBe("review");
    expect(() => ask({ gate: false })).toThrow(/approval/);
    expect(() => ask({ gate: false, state: "done" })).toThrow(/approval/);
    expect(() => ask({ state: "cancelled" })).toThrow(/owner/);
    expect(() => ask({ removed: true })).toThrow(/owner/);
    tracker.change(set(item, { state: "done" }));
    expect(tracker.item(item.id)?.state).toBe("done");
    expect(() => ask({ state: "todo" })).toThrow(/settled/);
  });

  test("a gated item doesn't finish by itself when its parts do", () => {
    const tracker = open();
    const epic = add(tracker, "epic", { gate: true });
    const part = add(tracker, "part", { parent: epic.id });
    tracker.agent("claude", set(part, { state: "done" }));
    expect(tracker.item(epic.id)?.state).toBe("review");
  });

  test("can't pass for the owner, the rules or git, or change either", () => {
    const tracker = open();
    for (const name of ["you", "You", "rule", "git", " "]) {
      const { targets } = tracker.agent(
        name,
        [{ on: "item", set: { title: name || "x" } }].map(
          (e) => ({ ...e, set: { title: "x" } }) as Edit,
        ),
      );
      expect(tracker.item(targets[0] ?? "")?.by).toBe("agent");
    }
    expect(() => tracker.agent("claude", [{ on: "project", set: { rules: [] } }])).toThrow();
  });
});

describe("the log", () => {
  test("survives half a line, nonsense and things nobody should have written", () => {
    const file = fresh();
    add(open(file), "one");
    const line = { id: "x", at: 1, by: "you", on: "item", target: "t", set: { title: "bad" } };
    fs.appendFileSync(
      file,
      [
        JSON.stringify({ ...line, set: { title: 7 } }),
        JSON.stringify({ ...line, on: "constructor" }),
        JSON.stringify({ ...line, target: "../../x" }),
        `{"id":"p","at":1,"by":"you","on":"item","target":"__proto__","set":{"title":"proto","__proto__":{"x":1}}}`,
        "null",
        '{"id":"cut',
      ].join("\n"),
    );
    const again = open(file);
    add(again, "two");
    expect(
      open(file)
        .all()
        .map((i) => i.title),
    ).toEqual(["one", "proto", "two"]);
    expect(({} as { x?: number }).x).toBeUndefined();
  });

  test("starts over when the file goes away", () => {
    const file = fresh();
    const tracker = open(file);
    add(tracker, "one");
    fs.rmSync(file);
    expect(tracker.sync().all()).toEqual([]);
    expect(add(tracker, "again").key).toBe("NANO-1");
  });

  test("never holds a secret", () => {
    const file = fresh();
    const key = `ghp_${"a1B2".repeat(9)}`;
    const item = add(open(file), `use ${key}`, { body: key, labels: [key.slice(0, 40)] });
    open(file).change([{ on: "comment", set: { item: item.id, text: key } }]);
    expect(fs.readFileSync(file, "utf8")).not.toContain("a1B2a1B2");
  });

  test("two copies join without doubles", () => {
    const [here, there] = [fresh(), fresh()];
    const mine = open(here);
    add(mine, "mine");
    add(open(there), "theirs", { labels: ["x"] });
    const lines = fs
      .readFileSync(there, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    expect(mine.merge(lines)).toBe(1);
    expect(mine.merge(lines)).toBe(0);
    expect(mine.all().map((i) => i.key)).toEqual(["NANO-1", "NANO-2"]);
  });

  test("ten thousand items stay quick", () => {
    const tracker = open();
    for (let i = 0; i < 20; i++)
      tracker.change(
        Array.from({ length: 500 }, (_, j) => ({ on: "item", set: { title: `item ${i} ${j}` } })),
      );
    const start = performance.now();
    add(tracker, "one more");
    expect(performance.now() - start).toBeLessThan(100);
    expect(tracker.all()).toHaveLength(10_001);
  });
});

describe("search", () => {
  const tracker = open();
  const [cycle] = tracker.change([
    { on: "cycle", set: { name: "Launch", start: addDays(dayOf(), -2), end: addDays(dayOf(), 5) } },
  ]).targets as [string];
  const base = add(tracker, "Base layer", { state: "doing", labels: ["Core"], cycle });
  add(tracker, "Sign in page", { blockedBy: [base.id], priority: "high", due: "2020-01-01" });
  add(tracker, "Old thing", { state: "done", type: "bug", body: "about the sign in" });
  const find = (query: string) => {
    const match = matcher(query, { items: tracker.all(), cycles: tracker.allCycles() });
    return tracker
      .all()
      .filter(match)
      .map((i) => i.key)
      .join(" ");
  };
  test.each([
    ["", "NANO-1 NANO-2 NANO-3"],
    ["is:open", "NANO-1 NANO-2"],
    ["is:blocked", "NANO-2"],
    ["is:blocking", "NANO-1"],
    ["is:overdue", "NANO-2"],
    ["state:doing,done", "NANO-1 NANO-3"],
    ["-state:done label:core", "NANO-1"],
    ["cycle:current", "NANO-1"],
    ["cycle:launch", "NANO-1"],
    ["cycle:none type:bug", "NANO-3"],
    ['"sign in"', "NANO-2 NANO-3"],
    ["due:<today", "NANO-2"],
    ["nano-2", "NANO-2"],
    ["note:this", ""],
    ["is:", "NANO-1 NANO-2 NANO-3".slice(0, 0)],
    ['label:"cor', ""],
  ])("%p", (query, keys) => {
    expect(find(query)).toBe(keys);
  });
});

describe("numbers", () => {
  const at = (day: string) => Date.parse(`${day}T12:00`);
  const item = (fields: Partial<Item>) =>
    ({ state: "todo", type: "task", estimate: null, created: at("2026-03-02"), ...fields }) as Item;
  const cycle = {
    id: "c",
    name: "c",
    goal: "",
    start: "2026-03-02",
    end: "2026-03-08",
    removed: false,
  };
  const items = [
    item({
      cycle: "c",
      estimate: 3,
      state: "done",
      started: at("2026-03-02"),
      finished: at("2026-03-04"),
    }),
    item({ cycle: "c" }),
    item({ cycle: "c", state: "cancelled", estimate: 8, finished: at("2026-03-03") }),
    item({ due: "2026-03-01" }),
  ];

  test("add up", () => {
    expect(progress(items.slice(0, 3))).toEqual({ done: 3, total: 4 });
    expect(burndown(cycle, items, "2026-03-05").map((d) => d.left)).toEqual([4, 4, 1, 1]);
    expect(burndown(cycle, items, "2026-03-01")).toEqual([]);
    expect(pace(items)).toBe(2);
    expect(now(items, "2026-03-05")).toEqual({
      open: 2,
      doing: 0,
      waiting: 0,
      overdue: 1,
      done: 1,
    });
    expect(weeks(items, 2, "2026-03-05")).toEqual([
      { start: "2026-02-23", made: 0, done: 0 },
      { start: "2026-03-02", made: 4, done: 1 },
    ]);
  });
});

describe("the whiteboard", () => {
  const board = () => new Whiteboard(fs.mkdtempSync(path.join(base, "w-")));
  const scene = (elements: object[]) => JSON.stringify({ type: "excalidraw", elements });

  test("two windows never write over each other", () => {
    const mine = board();
    const empty = mine.read();
    const saved = mine.save(empty.version, scene([{ id: "a" }]));
    const late = mine.save(empty.version, scene([{ id: "b" }]));
    expect(late.version).toBe(saved.version);
    expect(late.content).toContain('"a"');
    expect(mine.read().content).toContain('"a"');
    expect(() => mine.save(saved.version, "{}")).toThrow();
  });

  test("reads as words and arrows", () => {
    const mine = board();
    mine.save(
      mine.read().version,
      scene([
        { id: "a", type: "rectangle" },
        { id: "b", type: "rectangle" },
        { id: "t", type: "text", text: "Log", containerId: "a" },
        { id: "u", type: "text", text: "Index", containerId: "b" },
        { id: "v", type: "text", text: "gone", isDeleted: true },
        { type: "arrow", startBinding: { elementId: "a" }, endBinding: { elementId: "b" } },
      ]),
    );
    expect(mine.outline().split("\n")).toEqual(["Log", "Index", "Log -> Index"]);
  });

  test("hands out each drawing once", () => {
    const mine = board();
    mine.leave("graph TD; A-->B");
    expect(mine.take()).toEqual(["graph TD; A-->B"]);
    expect(mine.take()).toEqual([]);
  });
});
