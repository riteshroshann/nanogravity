// plays a whole turn, saves frames, and fails if frames drop, text jumps or marks show half-written
import { mkdirSync } from "node:fs";
import type { Item, ProjectState, Thread, ToView } from "../src/shared/types";
import { project, scenes } from "../test/fixture";
import { browser, mount } from "./page";

const sample = project.threads.find((t) => t.id === "t2");
if (!sample) throw new Error("the fixture lost its working thread");

const calm = process.argv.includes("--calm");
const theme = process.argv.includes("--dark") ? "dark" : "light";
const dir = `.shots/motion-${calm ? "calm" : theme}`;

mkdirSync(dir, { recursive: true });

const page = await browser.newPage({
  viewport: { width: 1280, height: 860 },
  reducedMotion: calm ? "reduce" : "no-preference",
});
const problems: string[] = [];
page.on("pageerror", (e) => problems.push(e.message));
page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
await mount(page, theme);

const send = (message: ToView) => page.evaluate((m) => window.postMessage(m, "*"), message);
let frame = 0;
const look = async (name: string) =>
  page.screenshot({ path: `${dir}/${String(frame++).padStart(2, "0")}-${name}.png` });
const item = (value: Record<string, unknown>) =>
  send({ type: "item", channel: "main", item: { at: Date.now(), ...value } as Item });
const show = (over: Partial<ProjectState>) =>
  send({ type: "project", state: { ...project, ...over }, models: [] });
const withThread = (id: string, over: Partial<Thread>, threads = project.threads) =>
  threads.map((t) => (t.id === id ? { ...t, ...over } : t));

for (const message of scenes.threads?.messages ?? []) await send(message);
await page.waitForTimeout(600);

await page.evaluate(() => {
  const log = { frames: [] as number[], marks: 0, back: 0, running: 0 };
  Object.assign(window, { log });
  let last = performance.now();
  let top = 0;
  const tick = (now: number) => {
    log.frames.push(now - last);
    last = now;
    const live = [...document.querySelectorAll(".main .assistant-message .prose")].at(-1);
    if (live?.querySelector(".fresh-words") && /\*\*|\]\(/.test(live.textContent ?? ""))
      log.marks++;
    const box = document.querySelector(".main .scroller");
    if (box && box.scrollTop < top - 1) log.back++;
    top = box?.scrollTop ?? 0;
    log.running = Math.max(log.running, document.getAnimations().length);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});

await item({
  id: "m1",
  type: "user",
  text: "Write the launch post and add a results page.",
  files: [],
});
await page.waitForTimeout(70);
await look("message-lands");
await show({ busy: true });
await page.waitForTimeout(1000);
await look("thinking");
const reply =
  "Two pieces that stand on their own, so **each gets its own thread**. The post draws on [the notes](notes.md), and the page reads `results.json` directly.\n\n- The post is a first draft for you to edit\n- The page updates itself when a run finishes";
// uneven, the way a network delivers it
for (let at = 0, step = 0; at < reply.length; step++) {
  at = Math.min(reply.length, at + ([6, 31, 3, 58, 14][step % 5] ?? 0));
  await item({
    id: "m2",
    type: "assistant",
    text: reply.slice(0, at),
    streaming: at < reply.length,
  });
  await page.waitForTimeout([40, 130, 60, 210, 90][step % 5] ?? 0);
  if (step === 4 || step === 7) await look("writing");
}
const started = [
  {
    ...sample,
    id: "n1",
    title: "Write the launch post",
    line: "Reading the notes",
    steps: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    seenAt: Date.now(),
  },
  {
    ...sample,
    id: "n2",
    title: "Add a results page",
    line: "Opening results.json",
    steps: [],
    createdAt: Date.now() - 1,
    updatedAt: Date.now(),
    seenAt: Date.now(),
  },
];
let threads = [...started, ...project.threads];
await show({ busy: true, threads });
await item({ id: "m3", type: "started", threads: ["n1", "n2"] });
await page.waitForTimeout(150);
await look("threads-landing");
await page.waitForTimeout(500);
await look("threads-landed");
await show({ busy: false, threads });
await page.waitForTimeout(700);
threads = withThread(
  "n1",
  { status: "idle", line: "Draft is ready", updatedAt: Date.now() },
  threads,
);
threads = withThread(
  "t2",
  { status: "idle", line: "Four notes linked", updatedAt: Date.now() },
  threads,
);
await show({ threads });
await page.waitForTimeout(170);
await look("gliding");
await page.waitForTimeout(500);
await look("glided");
await page.locator(".thread-main", { hasText: "Update Obsidian" }).click();
await page.waitForTimeout(60);
await look("opening");
await send({ type: "items", channel: "t2", items: [], seenAt: Date.now() });
await page.waitForTimeout(400);
const steps = sample.steps.map((s, i) => ({ ...s, state: i < 3 ? "done" : "active" }) as const);
await show({ threads: withThread("t2", { steps }, threads) });
await page.waitForTimeout(280);
await look("step-done");
await page.waitForTimeout(600);
await look("step-settled");

const log = await page.evaluate(
  () =>
    (
      window as unknown as {
        log: { frames: number[]; marks: number; back: number; running: number };
      }
    ).log,
);
const slow = log.frames.filter((f) => f > 34).length;
const share = slow / log.frames.length;
if (log.marks) problems.push(`half-written marks were visible in ${log.marks} frames`);
if (log.back) problems.push(`the text jumped backwards ${log.back} times`);
if (share > 0.03) problems.push(`${Math.round(share * 100)}% of frames were late`);
console.log(`${log.frames.length} frames, ${slow} late, up to ${log.running} animations at once`);
await browser.close();
for (const problem of problems) console.error(problem);
console.log(problems.length ? `${problems.length} problems` : "clean");
process.exit(problems.length ? 1 : 0);
