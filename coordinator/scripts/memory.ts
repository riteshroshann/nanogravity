// draws the memory page over a real memory folder: bun scripts/memory.ts <folder> [scenes] [project]
import { mkdirSync } from "node:fs";
import type { Page } from "playwright-core";
import { Embedder } from "../src/artifacts/embed";
import { Memory } from "../src/artifacts/memory";
import type { Ask } from "../src/artifacts/types";
import { Vault } from "../src/artifacts/vault";
import { Views } from "../src/artifacts/views";
import { browser, mount, SIZES, type Theme } from "./page";

const [root = "", only = "", name = ""] = process.argv.slice(2);
const memory = new Memory(new Vault(root), new Embedder("media/model.bin"));
let here: string | null = null;
const views = new Views(memory, () => here);
const busiest = views.overview().projects.sort((a, b) => b.sessions - a.sessions);
here = (busiest.find((p) => p.name === name) ?? busiest[0])?.id ?? null;
const problems: string[] = [];
mkdirSync(".shots/memory", { recursive: true });

async function open(theme: Theme, size: keyof typeof SIZES, name: string): Promise<Page> {
  const [width, height] = SIZES[size];
  const page = await browser.newPage({ viewport: { width, height } });
  page.on("pageerror", (e) => problems.push(`${name}: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && problems.push(`${name}: ${m.text()}`));
  await page.exposeFunction("toHost", async ({ id, method, args }: Ask) => {
    let answer: object;
    try {
      const own = views as unknown as Record<string, (...args: unknown[]) => unknown>;
      const result = method === "connected" ? false : own[method]?.(...args);
      answer = { id, result };
    } catch (error) {
      answer = { id, error: String(error) };
    }
    await page.evaluate((a) => window.postMessage(a, "*"), answer).catch(() => {});
  });
  await mount(page, theme, "artifacts");
  await page.waitForSelector(".fold");
  return page;
}

const tab = (label: string) => (page: Page) =>
  page.getByRole("button", { name: label, exact: true }).click();
const scenes: Record<string, (page: Page) => Promise<void>> = {
  board: async () => {},
  timeline: tab("Timeline"),
  decisions: tab("Decisions"),
  library: async (page) => {
    await tab("Files")(page);
    await page.locator(".segments button").nth(1).click();
  },
  brief: async (page) => {
    await page.getByLabel("Project options").click();
    await page.getByText("Brief for agents").click();
  },
  session: async (page) => {
    await page.locator(".talk-open").first().click();
    await page.waitForSelector(".turn");
  },
  search: async (page) => {
    await page.getByLabel("Search this project").fill("what changed in the design");
    await page.waitForSelector(".hit");
  },
  file: async (page) => {
    await tab("Files")(page);
    await page.locator(".segments button").nth(1).click();
    const row = page.locator(".moment", { hasText: /[4-9] versions/ }).first();
    await row.click();
    await page.getByRole("button", { name: "Changes", exact: true }).click();
    await page.waitForSelector(".diff");
  },
  write: async (page) => {
    await tab("Files")(page);
    await page.getByRole("button", { name: "New note" }).click();
    await page
      .locator(".editor textarea")
      .fill("# How we ship\n\nRun `just check` first.\n\n- Look at the page\n- Then install it\n");
  },
};

async function shoot(scene: string, theme: Theme, size: keyof typeof SIZES): Promise<void> {
  const name = `${scene}-${theme}-${size}`;
  try {
    const page = await open(theme, size, name);
    await scenes[scene]?.(page);
    await page.waitForTimeout(400);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (wide > 0) problems.push(`${name}: ${wide} px too wide`);
    await page.screenshot({ path: `.shots/memory/${name}.png` });
    await page.close();
  } catch (error) {
    problems.push(`${name}: ${String(error).slice(0, 300)}`);
  }
}

const jobs = Object.keys(scenes)
  .filter((s) => !only || only.split(",").includes(s))
  .flatMap((scene) => [
    () => shoot(scene, "light", "wide"),
    () => shoot(scene, "dark", "wide"),
    () => shoot(scene, "light", "narrow"),
  ]);
await Promise.all(
  Array.from({ length: 3 }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) await job();
  }),
);
await browser.close();
memory.close();
for (const problem of problems) console.error(problem);
console.log(problems.length ? `${problems.length} problems` : "clean");
process.exit(problems.length ? 1 : 0);
