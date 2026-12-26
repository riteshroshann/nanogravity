// draws on the whiteboard the way a person would, under the rules the editor sets, and checks what
// ends up on disk: bun scripts/whiteboard.ts
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Page } from "playwright-core";
import { Embedder } from "../src/artifacts/embed";
import { Memory } from "../src/artifacts/memory";
import { Vault } from "../src/artifacts/vault";
import { Views } from "../src/artifacts/views";
import { browser, host, THEMES, type Theme } from "./page";

const base = mkdtempSync(path.join(os.homedir(), ".whiteboard-shots-"));
const problems: string[] = [];
mkdirSync(".shots/whiteboard", { recursive: true });
mkdirSync(path.join(base, "kite"));
const vault = new Vault(path.join(base, "vault"));
const memory = new Memory(vault, new Embedder("media/model.bin"));
const id = vault.resolve(path.join(base, "kite"));
const views = new Views(memory, () => id);
const board = views.trackers.whiteboard(id);

// the page's own shell, so its security policy is the one being tested
const shell =
  readFileSync("src/extension/page.ts", "utf8").match(
    /function canvas[\s\S]*?return `([\s\S]*?)`;/,
  )?.[1] ?? "";
const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch(request) {
    const { pathname, origin, searchParams } = new URL(request.url);
    if (pathname !== "/") return new Response(Bun.file(`dist/whiteboard${pathname}`));
    const theme = (searchParams.get("theme") ?? "light") as Theme;
    const vars = Object.entries(THEMES[theme])
      .map(([k, v]) => `--vscode-${k}:${v}`)
      .join(";");
    const html = shell
      .replaceAll(`\${base}`, origin)
      .replaceAll(`\${from}`, origin)
      .replaceAll(`\${title}`, "Whiteboard")
      .replace("<html", `<html style="${vars};--vscode-font-family:'Segoe UI'"`)
      .replace("<body", `<body class="vscode-${theme}"`);
    return new Response(html, { headers: { "content-type": "text/html" } });
  },
});

async function open(name: string, theme: Theme): Promise<{ page: Page; saved: string[] }> {
  const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
  page.on("pageerror", (e) => problems.push(`${name}: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && problems.push(`${name}: ${m.text()}`));
  page.on("request", (r) => {
    if (!r.url().startsWith(server.url.origin) && !/^(data|blob):/.test(r.url()))
      problems.push(`${name}: asked ${r.url()}`);
  });
  const saved: string[] = [];
  await host(
    page,
    { saveImage: (kind: string, data: string) => void saved.push(kind, data) },
    views.trackers,
    views,
  );
  await page.addInitScript(() => {
    const own = window as unknown as { toHost: (m: unknown) => void; acquireVsCodeApi: unknown };
    own.acquireVsCodeApi = () => ({
      postMessage: (m: unknown) => own.toHost(m),
      getState() {},
      setState() {},
    });
  });
  await page.goto(`${server.url.origin}/?theme=${theme}`);
  await page.waitForSelector(".excalidraw .App-toolbar");
  await page.waitForTimeout(500);
  return { page, saved };
}

const count = (type: string): number => {
  const { content } = board.read();
  const { elements } = content ? JSON.parse(content) : { elements: [] };
  return elements.filter((e: { type: string }) => e.type === type).length;
};
const until = async (what: string, right: () => boolean) => {
  for (let i = 0; i < 100; i++) {
    if (right()) return;
    await Bun.sleep(50);
  }
  problems.push(what);
};
const box = async (page: Page, key: string, x: number, y: number) => {
  await page.keyboard.press("Escape");
  await page.keyboard.press(key);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 160, y + 80, { steps: 4 });
  await page.mouse.up();
};

try {
  const { page: one, saved } = await open("one", "light");
  await one.screenshot({ path: ".shots/whiteboard/empty-light.png" });
  await box(one, "r", 300, 300);
  await one.keyboard.press("Enter");
  await one.keyboard.type("Line tension");
  await one.keyboard.press("Escape");
  await until(
    "a box is saved",
    () => count("rectangle") === 1 && board.outline() === "Line tension",
  );

  // a second window, drawing at the same time
  const { page: two } = await open("two", "dark");
  await Promise.all([box(one, "o", 300, 500), box(two, "d", 700, 300)]);
  await until(
    "both windows' shapes are kept",
    () => count("ellipse") === 1 && count("diamond") === 1,
  );
  await two.close();

  board.leave("flowchart LR\n A[Sensor] --> B{Steady?}\n B -->|yes| C[Log]\n B -->|no| A");
  board.leave("flowchart LR\n A[[[broken");
  await one.evaluate(() => window.postMessage({ changed: true }, "*"));
  await until("an agent's diagram becomes shapes", () =>
    board.outline().includes("Sensor -> Steady?"),
  );
  await one.waitForTimeout(800);
  await one.screenshot({ path: ".shots/whiteboard/drawn-light.png" });
  await one.getByTestId("main-menu-trigger").click();
  await one.waitForTimeout(200);
  await one.screenshot({ path: ".shots/whiteboard/menu-light.png" });
  await one.getByText("Save as PNG").click();
  await until("a picture is made", () => saved[0] === "png" && (saved[1]?.length ?? 0) > 5000);
  await one.close();

  const { page: again } = await open("again", "dark");
  await again.screenshot({ path: ".shots/whiteboard/drawn-dark.png" });
  await again.close();
} catch (error) {
  problems.push(String(error).slice(0, 400));
}
await browser.close();
server.stop(true);
memory.close();
rmSync(base, { recursive: true, force: true, maxRetries: 5 });
for (const problem of new Set(problems)) console.error(problem.slice(0, 400));
console.log(problems.length ? `${problems.length} problems` : "clean");
process.exit(problems.length ? 1 : 0);
