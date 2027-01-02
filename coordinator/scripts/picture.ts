// looks at pictures the way a person would, in the shell the editor gets and under the workspace's
// own styles for every panel, and draws it into .shots: bun scripts/picture.ts
import { mkdirSync, readFileSync } from "node:fs";
import type { Page } from "playwright-core";
import { browser, THEMES, type Theme } from "./page";

Bun.plugin({
  name: "the editor",
  setup: (build) =>
    void build.module("vscode", () => ({
      exports: { Uri: { joinPath: (base: string, name: string) => `${base}/${name}` } },
      loader: "object",
    })),
});
const { picturePage } = await import("../src/extension/page");

const settings = Bun.JSONC.parse(readFileSync("../settings.json", "utf8")) as Record<
  string,
  Record<string, Record<string, string>>
>;
const everywhere = Object.entries(settings["custom-ui-style.webview.stylesheet"] ?? {})
  .map(
    ([selector, rules]) =>
      `${selector}{${Object.entries(rules)
        .map((r) => r.join(":"))
        .join(";")}}`,
  )
  .join("\n");

const svg = (w: number, h: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`;
const made: Record<string, string> = {
  "/icon.svg": svg(48, 48, '<circle cx="24" cy="24" r="18" fill="#1868db"/>'),
  "/wide.svg": svg(6000, 300, '<rect width="6000" height="300" fill="#e8b04a"/>'),
  "/white.svg": svg(1200, 800, '<rect width="1200" height="800" fill="#fff"/>'),
  "/broken.png": "not a picture",
};

const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch(request) {
    const { pathname, origin, searchParams } = new URL(request.url);
    if (pathname === "/") {
      const theme = searchParams.get("theme") as Theme;
      const src = searchParams.get("src") ?? "";
      const colours = Object.entries(THEMES[theme]).map(([k, v]) => `--vscode-${k}:${v}`);
      const webview = { cspSource: origin, asWebviewUri: (uri: string) => uri };
      const html = picturePage(webview as never, origin as never, src, {
        drawing: src.includes(".svg"),
        past: searchParams.has("past"),
      })
        .replace("<html", `<html style="${colours.join(";")}"`)
        .replace("<head>", `<head><style>${everywhere}</style>`)
        .replace("<body", `<body class="vscode-${theme}"`);
      return new Response(html, { headers: { "content-type": "text/html" } });
    }
    if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
    const drawn = made[pathname];
    if (drawn)
      return new Response(drawn, {
        headers: { "content-type": pathname.endsWith("svg") ? "image/svg+xml" : "image/png" },
      });
    return new Response(
      Bun.file(pathname.startsWith("/docs/") ? `..${pathname}` : `dist${pathname}`),
    );
  },
});

const problems: string[] = [];
const check = (right: boolean, what: string) => void (right || problems.push(what));
const near = (a: number, b: number, by = 1.5) => Math.abs(a - b) <= by;
mkdirSync(".shots/picture", { recursive: true });

async function open(src: string, theme: Theme = "light", more = "", kept?: object, calm = false) {
  const page = await browser.newPage({
    viewport: { width: 560, height: 650 },
    reducedMotion: calm ? "reduce" : "no-preference",
  });
  page.on("pageerror", (e) => problems.push(`${src}: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !src.includes("broken")) problems.push(`${src}: ${m.text()}`);
  });
  await page.addInitScript((state) => {
    Object.assign(window, {
      kept: state,
      posted: [],
      acquireVsCodeApi: () => ({
        getState: () => Reflect.get(window, "kept"),
        setState: (s: unknown) => Reflect.set(window, "kept", s),
        postMessage: (m: unknown) => Reflect.get(window, "posted").push(m),
      }),
    });
  }, kept);
  await page.goto(`${server.url}?theme=${theme}&src=${encodeURIComponent(src)}${more}`);
  await page.waitForSelector('body:not([data-state="loading"])');
  await page.waitForTimeout(250);
  return page;
}
const box = (page: Page) =>
  page.evaluate(() => {
    const { left, right, top, bottom, width } = (
      document.getElementById("picture") as HTMLElement
    ).getBoundingClientRect();
    return { left, right, top, bottom, width };
  });
const settle = async (page: Page) => {
  await page.waitForFunction(() => !document.querySelector(".moving"));
  return box(page);
};
const drag = async (page: Page, dx: number, dy: number, pause = 0) => {
  await page.mouse.move(280, 320);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) {
    await page.mouse.move(280 + (dx * i) / 8, 320 + (dy * i) / 8);
    await page.waitForTimeout(12);
  }
  await page.waitForTimeout(pause);
};
const shot = (page: Page, name: string) => page.screenshot({ path: `.shots/picture/${name}.png` });

const BOARD = "/docs/board-dark.png";

async function look(theme: Theme) {
  const page = await open(BOARD, theme);
  await page.mouse.move(300, 300);
  await page.waitForTimeout(300);
  await shot(page, `fit-${theme}`);
  const fit = await box(page);
  check(near(fit.left, 24) && near(fit.right, 536), "a wide picture doesn't fit its pane");

  // the point under the pointer stays under it
  await page.mouse.move(400, 330);
  const part = (b: typeof fit) => (400 - b.left) / b.width;
  await page.keyboard.down("Control");
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -60);
  await page.keyboard.up("Control");
  await page.waitForTimeout(200);
  const close = await settle(page);
  check(close.width > fit.width * 3, "ctrl and the wheel don't zoom");
  check(near(part(close), part(fit), 0.004), "zooming loses the point under the pointer");

  // held, it goes exactly where the hand goes, and a hand that stops throws nothing
  await drag(page, 90, 0, 120);
  const pulled = await box(page);
  check(near(pulled.left - close.left, 90), `a drag of 90 moved it ${pulled.left - close.left}`);
  await page.mouse.up();
  check(near((await settle(page)).left, pulled.left), "it moved after a hand that had stopped");
  await shot(page, `close-${theme}`);

  // thrown, it goes on by itself
  const before = await box(page);
  await drag(page, -120, 0);
  await page.mouse.up();
  const thrown = await settle(page);
  check(before.left - thrown.left > 160, "a throw doesn't glide");

  // every corner can be reached, and it never leaves the pane
  for (const [x, y] of [
    [-1, -1],
    [1, 1],
  ] as const) {
    for (let i = 0; i < 14; i++) await page.mouse.wheel(x * 900, y * 900);
    const b = await settle(page);
    const [h, v] = x < 0 ? [b.left, b.top] : [b.right - 560, b.bottom - 650];
    check(near(h, 0) && near(v, 0), `a corner is out of reach: ${h}, ${v}`);
  }
  // past the edge it gives, and comes back
  await drag(page, -200, 0, 60);
  const over = 560 - (await box(page)).right;
  check(over > 40 && over < 190, `the edge gave ${over} for a pull of 200`);
  await page.mouse.up();
  check(near((await settle(page)).right, 560), "it doesn't come back to the edge");

  await page.mouse.dblclick(280, 320);
  check(near((await settle(page)).width, fit.width), "a double click doesn't go back to all of it");
  await page.mouse.dblclick(280, 320);
  check(near((await settle(page)).width, 1600), "a double click doesn't go to life size");
  check((await page.textContent("#level")) === "100%", "the bar says the wrong scale");
  await page.close();
}

async function keys() {
  const page = await open(BOARD);
  await page.keyboard.press("1");
  const life = await settle(page);
  check(life.width === 1600, "1 isn't life size");
  await page.keyboard.press("ArrowRight");
  check(near(life.left - (await settle(page)).left, 120), "an arrow doesn't move it 120");
  await page.keyboard.press("Control+Equal");
  check(near((await settle(page)).width, 2400), "ctrl and + doesn't zoom");
  const kept = await page.evaluate(() => Reflect.get(window, "kept"));
  const again = await open(BOARD, "light", "", kept);
  const [a, b] = [await box(page), await box(again)];
  check(near(a.left, b.left) && near(a.width, b.width), "coming back to a tab loses the place");
  // a new version of the same size keeps the place too, and half a file changes nothing
  for (const src of ["/broken.png", `${BOARD}?v=2`]) {
    await again.evaluate((s) => window.postMessage({ type: "src", src: s }, "*"), src);
    await again.waitForTimeout(250);
    check(near((await box(again)).left, b.left), `${src} moved the picture`);
  }
  await page.keyboard.press("0");
  await settle(page);
  await page.setViewportSize({ width: 300, height: 500 });
  await page.waitForTimeout(100);
  const narrow = await box(page);
  check(near(narrow.left, 24) && near(narrow.right, 276), "a narrower pane doesn't fit it again");
  await page.mouse.move(100, 100);
  await page.waitForTimeout(300);
  await shot(page, "narrow");
  await page.waitForTimeout(2200);
  const shown = await page.evaluate(
    () => getComputedStyle(document.getElementById("bar") as HTMLElement).opacity,
  );
  check(shown === "0", "the bar stays when nothing moves");
  await page.close();
  await again.close();
}

async function others() {
  const icon = await open("/icon.svg", "dark");
  check((await box(icon)).width === 48, "a small picture is blown up");
  await icon.mouse.dblclick(280, 325);
  check(near((await settle(icon)).width, 120), "a small picture doesn't come closer");
  await icon.waitForTimeout(200);
  await shot(icon, "icon");
  await icon.click("#bar .as-text");
  const posted = await icon.evaluate(() => JSON.stringify(Reflect.get(window, "posted")));
  check(posted === '[{"type":"text"}]', `opening as text said ${posted}`);
  const broken = await open("/broken.png");
  check(await broken.isVisible("#note"), "a broken picture says nothing");
  await shot(broken, "broken");
  const empty = await open("", "dark", "&past");
  check(await empty.isVisible("#note"), "no picture says nothing");
  await shot(empty, "empty");
  await shot(await open("/white.svg"), "white");
  const wide = await open("/wide.svg", "light", "", undefined, true);
  await wide.keyboard.press("1");
  check((await box(wide)).width === 6000, "calm motion doesn't arrive at once");
  await wide.mouse.move(300, 300);
  await wide.mouse.wheel(20000, 0);
  await wide.waitForTimeout(100);
  check(near((await box(wide)).right, 560), "calm motion can't reach the end");
}

try {
  await Promise.all([look("light"), look("dark"), keys(), others()]);
} finally {
  await browser.close();
  server.stop(true);
}
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log("pictures move as they should");
