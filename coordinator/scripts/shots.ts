// draws every screen in light and dark, and fails on console errors or sideways scroll
import { mkdirSync } from "node:fs";
import { scenes } from "../test/fixture";
import { browser, mount, SIZES, type THEMES } from "./page";

const only = process.argv.slice(2);
mkdirSync(".shots", { recursive: true });
const problems: string[] = [];

async function shoot(scene: string, theme: keyof typeof THEMES, size: keyof typeof SIZES) {
  const name = `${scene}-${theme}-${size}`;
  const [width, height] = SIZES[size];
  const page = await browser.newPage({ viewport: { width, height } });
  page.on("pageerror", (e) => problems.push(`${name}: ${e.message} ${e.stack?.slice(0, 300)}`));
  page.on(
    "console",
    (m) => ["error", "warning"].includes(m.type()) && problems.push(`${name}: ${m.text()}`),
  );
  await mount(page, theme);
  for (const message of scenes[scene]?.messages ?? [])
    await page.evaluate((m) => window.postMessage(m, "*"), message);
  const labels = scenes[scene]?.click ?? [];
  const toggle = page.getByLabel("Show threads");
  if (labels.length && (await toggle.isVisible())) await toggle.click();
  for (const label of labels)
    await page.locator(".tabs").getByRole("button", { name: label, exact: true }).click();
  await page.waitForTimeout(350);
  const drawn = await page.evaluate(() => document.querySelectorAll("#root *").length);
  if (drawn < 10) problems.push(`${name}: nothing was drawn`);
  const sideways = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("body *")]
      .filter(
        (e) =>
          e.scrollWidth > e.clientWidth + 1 &&
          getComputedStyle(e).overflowX === "auto" &&
          !e.matches(".shelf, pre"),
      )
      .map((e) => e.className),
  );
  if (sideways.length) problems.push(`${name}: scrolls sideways in ${sideways.join(", ")}`);
  // a film squashed into one frame still draws something, so the eye alone can miss it
  const squashed = await page.evaluate(
    () =>
      [...document.querySelectorAll<HTMLImageElement>(".pet img:not([hidden])")].filter(
        (i) =>
          Math.abs(i.offsetHeight / i.offsetWidth / (i.naturalHeight / i.naturalWidth) - 1) > 0.05,
      ).length,
  );
  if (squashed) problems.push(`${name}: the pet is squashed`);
  // a capture can beat the first paint; a blank image compresses to almost nothing
  let image = await page.screenshot();
  if (image.length < 9000) {
    await page.waitForTimeout(500);
    image = await page.screenshot();
  }
  if (image.length < 9000) problems.push(`${name}: blank`);
  await Bun.write(`.shots/${name}.png`, image);
  await page.close();
}

const jobs = Object.keys(scenes)
  .filter((s) => !only.length || only.includes(s))
  .flatMap((scene) => [
    () => shoot(scene, "light", "wide"),
    () => shoot(scene, "dark", "wide"),
    () => shoot(scene, "light", "narrow"),
  ]);
// four at a time keeps the laptop responsive
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) await job();
  }),
);
await browser.close();
for (const problem of problems) console.error(problem);
console.log(problems.length ? `${problems.length} problems` : "clean");
process.exit(problems.length ? 1 : 0);
