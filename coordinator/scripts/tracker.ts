// uses the tracker the way a person would, on a made-up project, then draws every view into
// .shots/tracker: bun scripts/tracker.ts [scenes]
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Page } from "playwright-core";
import { Embedder } from "../src/artifacts/embed";
import { Memory } from "../src/artifacts/memory";
import { Vault } from "../src/artifacts/vault";
import { Views } from "../src/artifacts/views";
import { addDays, dayOf, type Edit, type Fields } from "../src/tracker/types";
import { looks } from "./looks";
import { browser, host, mount, SIZES, type Theme } from "./page";

const only = process.argv[2]?.split(",");
const base = mkdtempSync(path.join(os.homedir(), ".tracker-shots-"));
const problems: string[] = [];
mkdirSync(".shots/tracker", { recursive: true });

function project(name: string, items: boolean) {
  const vault = new Vault(path.join(base, name));
  const memory = new Memory(vault, new Embedder("media/model.bin"));
  mkdirSync(path.join(base, `${name}-folder`), { recursive: true });
  const folder = path.join(base, `${name}-folder`, "kite");
  mkdirSync(folder, { recursive: true });
  const id = vault.resolve(folder);
  const views = new Views(memory, () => id);
  if (items) fill(views, id);
  return { views, id, memory };
}

function fill(views: Views, id: string): void {
  const tracker = views.trackers.of(id);
  const today = dayOf();
  const on = (days: number) => addDays(today, days);
  const one = (edit: Edit) => tracker.change([edit]).targets[0] ?? "";
  const item = (title: string, set: Partial<Fields> = {}) =>
    one({ on: "item", set: { title, ...set } });
  const now = one({
    on: "cycle",
    set: { name: "First flight", goal: "Someone else can fly it.", start: on(-6), end: on(7) },
  });
  one({ on: "cycle", set: { name: "Windy days", start: on(8), end: on(21) } });
  const steer = item("Steering that feels like one hand on a string", {
    type: "epic",
    state: "todo",
    start: on(-20),
    due: on(24),
  });
  const sky = item("Live weather over any beach", { type: "epic", start: on(10), due: on(62) });
  item("A shop for sails", { type: "epic" });
  const model = item("Model the drag of a tail", {
    parent: steer,
    state: "done",
    cycle: now,
    estimate: 3,
    start: on(-18),
    due: on(-8),
    labels: ["physics"],
  });
  const tension = item("Read line tension 60 times a second", {
    parent: steer,
    state: "doing",
    priority: "high",
    cycle: now,
    estimate: 5,
    start: on(-6),
    due: on(4),
    blockedBy: [model],
    labels: ["sensors", "physics"],
    assignee: "claude",
    body: "The sensor gives a voltage. Turn it into newtons, and drop readings where\n$|\\Delta T| > 3\\sigma$.\n\n- [x] Read the raw value\n- [ ] Calibrate against a known weight\n- [ ] Log it to `flight.csv`\n",
    links: [
      { title: "The sensor's manual", to: "https://example.com/manual" },
      { title: "", to: "src/tension.ts" },
    ],
  });
  item("Turn smoothly when the wind drops", {
    parent: steer,
    state: "todo",
    cycle: now,
    estimate: 3,
    start: on(5),
    due: on(18),
    blockedBy: [tension],
  });
  const release = item("Put version 1 in the shop", {
    state: "todo",
    priority: "urgent",
    gate: true,
    due: on(1),
    cycle: now,
    labels: ["release"],
  });
  item("Crash when the line is cut mid-flight", {
    type: "bug",
    state: "todo",
    priority: "high",
    due: on(-2),
    labels: ["physics"],
    assignee: "you",
  });
  item("Forecast tiles load slowly on hotel wifi", {
    type: "bug",
    parent: sky,
    priority: "medium",
    labels: ["weather", "speed", "maps", "offline"],
  });
  item("Pick a font for the altimeter", { priority: "low", labels: ["design"] });
  item("Write down how to launch in light wind", { state: "cancelled" });
  item("What if two kites could dance together?", {
    type: "idea",
    body: "One leads, the other follows half a second behind.\n\nNeeds a shared clock.",
    labels: ["someday"],
  });
  item("Salt water kills the servos in a week", {
    type: "note",
    body: "Rinse them after every beach.",
  });
  for (let i = 0; i < 9; i++)
    item(`Small fix ${i + 1}`, { state: "done", cycle: i < 3 ? now : null });
  tracker.agent("claude", [
    {
      on: "comment",
      set: {
        item: tension,
        text: "Calibrated with a 2 kg weight. It reads `19.6 N`, as it should.",
      },
    },
    { on: "item", target: release, set: { state: "done" } },
  ]);
}

async function open(
  at: ReturnType<typeof project>,
  name: string,
  theme: Theme,
  size: keyof typeof SIZES,
) {
  const [width, height] = SIZES[size];
  const page = await browser.newPage({ viewport: { width, height } });
  page.on("pageerror", (e) => problems.push(`${name}: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && problems.push(`${name}: ${m.text()}`));
  const asked: unknown[][] = [];
  const editor = Object.fromEntries(
    ["startWork", "openIn", "openUrl", "openLinked", "copy", "connect"].map((k) => [
      k,
      (...args: unknown[]) => void asked.push([k, ...args]),
    ]),
  );
  await host(page, { connected: () => true, ...editor }, at.views.trackers, at.views);
  await mount(page, theme, "tracker");
  await page.waitForSelector(".memory-header");
  return { page, asked };
}

const tab = (page: Page, name: string) =>
  page.locator(".memory-tabs").getByText(name, { exact: true }).click();
const card = (page: Page, title: string) =>
  page.locator(".tracker-main [data-item]", { hasText: title }).first();

/** everything a person does, checked against what ended up in the log */
async function walk(): Promise<void> {
  const at = project("walk", true);
  const { page, asked } = await open(at, "walk", "light", "wide");
  const all = () => at.views.trackers.of(at.id).all();
  const find = (title: string) => all().find((i) => i.title === title);
  const check = async (what: string, right: () => unknown) => {
    for (let i = 0; i < 40; i++) {
      if (right()) return;
      await page.waitForTimeout(25);
    }
    problems.push(`walk: ${what}`);
    await page.screenshot({ path: `.shots/tracker/failed-${what.replace(/\W+/g, "-")}.png` });
  };
  const step = async (what: string, run: () => Promise<unknown>, right: () => unknown) => {
    try {
      page.setDefaultTimeout(3000);
      await run();
    } catch (error) {
      problems.push(`walk: ${what}: ${String(error).split("\n")[0]}`);
    }
    await check(what, right);
  };
  const column = (name: string) => page.locator(".column", { hasText: name }).first();

  await step(
    "add with C",
    async () => {
      await page.keyboard.press("c");
      await page.keyboard.type("Sew a second sail");
      await page.locator(".draft .chip", { hasText: "Priority" }).click();
      await page.keyboard.type("hi");
      await page.keyboard.press("Enter");
      await page.locator(".draft .chip", { hasText: "Labels" }).click();
      await page.keyboard.type("craft");
      await page.keyboard.press("Enter");
      await page.keyboard.press("Escape");
      await page.locator(".draft-title").focus();
      await page.keyboard.press("Enter");
    },
    () => {
      const i = find("Sew a second sail");
      return i?.priority === "high" && i.labels[0] === "craft" && i.state === "todo";
    },
  );
  await step(
    "add two in a column",
    async () => {
      await column("Backlog").locator(".quick-add").click();
      await page.keyboard.type("One more");
      await page.keyboard.press("Enter");
      await page.keyboard.type("And another");
      await page.keyboard.press("Enter");
      await page.keyboard.press("Escape");
    },
    () => find("One more")?.state === "backlog" && find("And another"),
  );
  await step(
    "drag to another column",
    () =>
      card(page, "Sew a second sail").dragTo(card(page, "Read line tension"), {
        targetPosition: { x: 40, y: 6 },
      }),
    () => {
      const [a, b] = [find("Sew a second sail"), find("Read line tension 60 times a second")];
      return a?.state === "doing" && b && a.order < b.order;
    },
  );
  await step(
    "undo it",
    () => page.keyboard.press("Control+z"),
    () => find("Sew a second sail")?.state === "todo",
  );
  await step(
    "move with the keyboard",
    async () => {
      await column("To do").getByText("Sew a second sail").waitFor();
      await card(page, "Sew a second sail").focus();
      await page.keyboard.press("Alt+ArrowRight");
    },
    () => find("Sew a second sail")?.state === "doing",
  );
  await step(
    "set state from the list of states",
    async () => {
      await page.waitForTimeout(80);
      await card(page, "Sew a second sail").focus();
      await page.keyboard.press("s");
      await page.keyboard.type("review");
      await page.keyboard.press("Enter");
    },
    () => find("Sew a second sail")?.state === "review",
  );
  await step(
    "open and write",
    async () => {
      await card(page, "Sew a second sail").focus();
      await page.keyboard.press("Enter");
      await page.locator(".detail-title").fill("Sew two sails");
      await page.keyboard.press("Enter");
      await page.locator(".detail-text").click();
      await page.keyboard.type("Use **ripstop**.");
      await page.keyboard.press("Control+Enter");
      await page.locator(".detail input[aria-label=Due]").fill("2030-05-01");
      await page.locator(".detail input[aria-label=Estimate]").fill("2");
      await page.keyboard.press("Tab");
      await page.locator(".comment-box textarea").fill("Blue one first");
      await page.keyboard.press("Control+Enter");
    },
    () => {
      const i = find("Sew two sails");
      return (
        i?.body === "Use **ripstop**." &&
        i.due === "2030-05-01" &&
        i.estimate === 2 &&
        i.comments === 1
      );
    },
  );
  await step(
    "add a part, and wait for something",
    async () => {
      await page.locator(".detail .quick-add", { hasText: "Add a part" }).click();
      await page.keyboard.type("Buy thread");
      await page.keyboard.press("Enter");
      await page.locator(".detail .quick-add", { hasText: "Waits for" }).click();
      await page.keyboard.type("altimeter");
      await page.keyboard.press("Enter");
      await page.keyboard.press("Escape");
    },
    () => {
      const i = find("Sew two sails");
      return find("Buy thread")?.parent === i?.id && i?.blockedBy.length === 1;
    },
  );
  await step(
    "give it to Claude",
    () => page.getByText("Give it to Claude").click(),
    () => asked.some(([k, , , how]) => k === "startWork" && how === "do"),
  );
  await step(
    "approve what waits",
    async () => {
      await page.getByLabel("Close", { exact: true }).click();
      await card(page, "Put version 1 in the shop").click();
      await page.getByText("Approve", { exact: true }).click();
    },
    () => find("Put version 1 in the shop")?.state === "done",
  );
  await step(
    "remove, and bring back",
    async () => {
      await page.keyboard.press("Escape");
      await card(page, "One more").focus();
      await page.keyboard.press("Delete");
      await page.waitForTimeout(80);
      if (find("One more")) problems.push("walk: it wasn't removed");
      await page.keyboard.press("Control+z");
    },
    () => find("One more"),
  );
  await step(
    "make a cycle and fill it",
    async () => {
      await page.keyboard.press("3");
      await page.getByText("New cycle").click();
      await page.keyboard.type("Calm water");
      await page.getByText("Add cycle").click();
      await page.waitForTimeout(150);
      await card(page, "Pick a font for the altimeter").dragTo(
        page.locator(".group", { hasText: "Calm water" }),
      );
    },
    () => {
      const cycle = at.views.trackers
        .of(at.id)
        .allCycles()
        .find((c) => c.name === "Calm water");
      return cycle && find("Pick a font for the altimeter")?.cycle === cycle.id;
    },
  );
  const due = find("Live weather over any beach")?.due ?? "";
  await step(
    "move it on the roadmap",
    async () => {
      await page.keyboard.press("4");
      const bar = page.locator(".stretch", { hasText: "Live weather" });
      const box = await bar.boundingBox();
      if (!box) throw new Error("no bar");
      await page.mouse.move(box.x + 60, box.y + 10);
      await page.mouse.down();
      await page.mouse.move(box.x + 60 + 90, box.y + 12, { steps: 5 });
      await page.mouse.up();
    },
    () => find("Live weather over any beach")?.due === addDays(due, 10),
  );
  await step(
    "keep an idea, then make it work",
    async () => {
      await page.keyboard.press("5");
      await page.locator(".capture textarea").fill("Kites that glow\nLEDs in the seam");
      await page.keyboard.press("Control+Enter");
      await page
        .locator(".idea-card", { hasText: "Kites that glow" })
        .getByText("Make it a task")
        .click();
    },
    () =>
      find("Kites that glow")?.type === "task" &&
      find("Kites that glow")?.body === "LEDs in the seam",
  );
  await step(
    "search, save the search, and find it again",
    async () => {
      await page.keyboard.press("2");
      await page.keyboard.press("/");
      await page.keyboard.type("label:physics -is:done");
      await page.waitForTimeout(80);
      const rows = await page.locator(".item-row").count();
      if (rows !== 2) problems.push(`walk: the search found ${rows}, not 2`);
      await page.getByLabel("Saved searches").click();
      await page.getByText("Save this search").click();
    },
    () => at.views.trackers.of(at.id).allViews().length === 1,
  );
  await step(
    "find one with Ctrl K",
    async () => {
      await page.keyboard.press("Escape");
      await page.keyboard.press("Control+k");
      await page.keyboard.type("crash when");
      await page.keyboard.press("Enter");
      await page.waitForSelector(".detail");
      const title = await page.locator(".detail-title").inputValue();
      if (!title.startsWith("Crash")) problems.push(`walk: opened ${title}`);
    },
    () => true,
  );
  at.views.trackers
    .of(at.id)
    .agent("claude", [{ on: "item", set: { title: "From an agent", state: "doing" } }]);
  await step(
    "an agent's change shows by itself",
    async () => {
      await page.evaluate(() => window.postMessage({ changed: true }, "*"));
      await page.getByLabel("Search", { exact: true }).fill("");
      await page.keyboard.press("Escape");
      await page.waitForSelector("text=From an agent");
    },
    () => true,
  );
  const agent = async (set: Partial<Fields>, title = "Pick a font for the altimeter") => {
    const target = find(title)?.id;
    at.views.trackers.of(at.id).agent("claude", [{ on: "item", target, set }]);
    await page.evaluate(() => window.postMessage({ changed: true }, "*"));
    await page.waitForTimeout(120);
  };
  const focusOn = (selector: string) =>
    page.evaluate((s) => Boolean(document.activeElement?.matches(s)), selector);
  const says = async (what: string, right: Promise<boolean>) =>
    (await right) || problems.push(`walk: ${what}`);
  const FONT = "Pick a font for the altimeter";
  const font = () => find(FONT);
  await step(
    "three changes and two undos, faster than they are saved",
    async () => {
      await page.keyboard.press("1");
      await card(page, FONT).focus();
      for (const word of ["low", "medium", "high"]) {
        await page.keyboard.press("p");
        await page.keyboard.type(word);
        await page.keyboard.press("Enter");
      }
      await page.keyboard.press("Control+z");
      await page.keyboard.press("Control+z");
      await page.waitForTimeout(250);
    },
    () => font()?.priority === "low",
  );
  await step(
    "two steps to the right at once",
    async () => {
      await card(page, FONT).focus();
      await page.keyboard.press("Alt+ArrowRight");
      await page.keyboard.press("Alt+ArrowRight");
    },
    () => font()?.state === "doing",
  );
  await step(
    "a list of choices keeps the keys to itself",
    async () => {
      await card(page, FONT).focus();
      await page.keyboard.press("l");
      await page.getByRole("option", { name: "physics" }).click();
      await says("the search field lost the focus", focusOn("[role=combobox]"));
      await page.keyboard.press("Tab");
      await page.keyboard.press("3");
      await says("a key went past the list", page.locator(".choices").isVisible());
      await page.mouse.click(5, 400);
      await says("the card didn't get the focus back", focusOn("[data-item]"));
    },
    () => font()?.labels.includes("physics"),
  );
  await step(
    "a field left alone keeps what an agent wrote",
    async () => {
      await card(page, FONT).click();
      await page.getByLabel("Estimate").focus();
      await agent({ estimate: 8 });
      await page.getByLabel("Comment", { exact: true }).focus();
      await page.waitForTimeout(150);
      if ((await page.getByLabel("Estimate").inputValue()) !== "8")
        problems.push("walk: the agent's estimate doesn't show");
    },
    () => font()?.estimate === 8,
  );
  await step(
    "Escape goes from a field to the item, and then closes it",
    async () => {
      await page.locator(".detail-title").focus();
      await page.keyboard.press("Escape");
      await says("the item didn't get the focus", focusOn(".detail"));
      await page.getByLabel("Add a link").click();
      await page.keyboard.type("https://exam");
      await page.getByLabel("Comment", { exact: true }).focus();
      await page.getByLabel("Add a link").click();
      const kept = await page.getByLabel("Web address or file").inputValue();
      if (kept !== "https://exam") problems.push("walk: half a link was thrown away");
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "More", exact: true }).click();
      await page.getByLabel("Close", { exact: true }).focus();
      await says("a menu stayed open behind", page.locator(".popover").isHidden());
      await page.keyboard.press("Escape");
      await page.waitForTimeout(60);
      await says("the item stayed open", page.locator(".detail").isHidden());
    },
    () => true,
  );
  await step(
    "an idea added from the board says where it went",
    async () => {
      await page.keyboard.press("c");
      await page.keyboard.type("Kites that hum");
      await page.locator(".draft .chip", { hasText: "Task" }).click();
      await page.keyboard.type("idea");
      await page.keyboard.press("Enter");
      await page.locator(".draft-title").focus();
      await page.keyboard.press("Enter");
      await page.waitForSelector(".toast.on:text('Kept in Ideas')");
    },
    () => find("Kites that hum")?.type === "idea",
  );
  await step(
    "a list closes when its item is gone, and a search can find nothing",
    async () => {
      await card(page, FONT).focus();
      await page.keyboard.press("s");
      at.views.trackers
        .of(at.id)
        .change([{ on: "item", target: font()?.id, set: { removed: true } }]);
      await page.evaluate(() => window.postMessage({ changed: true }, "*"));
      await page.waitForSelector(".choices", { state: "detached" });
      await page.getByLabel("Search", { exact: true }).fill("zeppelin");
      await page.waitForSelector("text=Nothing matches");
    },
    () => !font(),
  );
  await page.close();
  at.memory.close();
}

const full = project("full", true);
const none = project("none", false);
const scenes: Record<string, (page: Page) => Promise<unknown>> = {
  board: async () => {},
  detail: async (page) => {
    await card(page, "Read line tension").click();
    await page.waitForSelector(".moments");
  },
  approval: async (page) => {
    await card(page, "Put version 1").click();
    await page.waitForSelector(".approval");
  },
  list: (page) => tab(page, "List"),
  cycles: (page) => tab(page, "Cycles"),
  roadmap: (page) => tab(page, "Roadmap"),
  ideas: (page) => tab(page, "Ideas"),
  insights: (page) => tab(page, "Insights"),
  draft: (page) => page.keyboard.press("c"),
  labels: async (page) => {
    await card(page, "Read line tension").focus();
    await page.keyboard.press("l");
  },
  find: (page) => page.keyboard.press("Control+k"),
  ...Object.fromEntries(
    ["State", "Type", "Priority", "Assignee", "Labels", "Cycle"].map((name) => [
      `choose-${name.toLowerCase()}`,
      async (page: Page) => {
        await page.keyboard.press("c");
        await page
          .locator(".draft .chip", {
            hasText: name === "State" ? "To do" : name === "Type" ? "Task" : name,
          })
          .click();
        await page.waitForSelector(".choices [role=option]");
      },
    ]),
  ),
  field: async (page) => {
    await card(page, "Read line tension").click();
    await page.locator(".fields dt:text('Priority') + dd button").click();
  },
  searches: (page) => page.getByLabel("Saved searches").click(),
  cycle: async (page) => {
    await tab(page, "Cycles");
    await page.getByText("New cycle").click();
  },
  help: (page) => page.keyboard.press("?"),
  settings: (page) => page.getByLabel("Settings").click(),
  empty: async () => {},
  "empty-labels": async (page) => {
    await page.keyboard.press("c");
    await page.locator(".draft .chip", { hasText: "Labels" }).click();
    await page.waitForSelector(".no-choice");
  },
};

async function shoot(scene: string, theme: Theme, size: keyof typeof SIZES): Promise<void> {
  const name = `${scene}-${theme}-${size}`;
  try {
    const { page } = await open(scene.startsWith("empty") ? none : full, name, theme, size);
    await scenes[scene]?.(page);
    await page.waitForTimeout(350);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (wide > 0) problems.push(`${name}: ${wide} px too wide`);
    for (const flaw of await looks(page)) problems.push(`${name}: ${flaw}`);
    await page.screenshot({ path: `.shots/tracker/${name}.png` });
    await page.close();
  } catch (error) {
    problems.push(`${name}: ${String(error).slice(0, 300)}`);
  }
}

if (!only || only.includes("walk")) await walk();
const jobs = Object.keys(scenes)
  .filter((s) => !only || only.includes(s))
  .flatMap((scene) => [
    () => shoot(scene, "light", "wide"),
    () => shoot(scene, "dark", "wide"),
    () => shoot(scene, "light", "window"),
    () => shoot(scene, "light", "narrow"),
  ]);
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) await job();
  }),
);
await browser.close();
full.memory.close();
none.memory.close();
rmSync(base, { recursive: true, force: true, maxRetries: 5 });
for (const problem of problems) console.error(problem);
console.log(problems.length ? `${problems.length} problems` : "clean");
process.exit(problems.length ? 1 : 0);
