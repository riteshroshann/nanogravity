// fills a project with everything an agent, a repository or a colleague could try, opens every
// panel over it under the policy it ships with, clicks what can be clicked, and counts what got
// out: bun scripts/attack.ts
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Page } from "playwright-core";
import { Embedder } from "../src/artifacts/embed";
import { Memory } from "../src/artifacts/memory";
import { Vault } from "../src/artifacts/vault";
import { Views } from "../src/artifacts/views";
import type { Edit } from "../src/tracker/types";
import { browser, host } from "./page";
import { home, server, visit } from "./served";

const OUT = "https://evil.invalid";
const RUN = "window.owned=(window.owned||0)+1";
const HTML = [
  `<script>${RUN}</script>`,
  `<img src=x onerror="${RUN}">`,
  `<img src="${OUT}/pixel.png">`,
  `<svg onload="${RUN}"><a href="javascript:${RUN}"><text>x</text></a></svg>`,
  `<svg><style><img src=x onerror="${RUN}"></style></svg>`,
  `<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=x onerror=${RUN}&gt;">`,
  `<iframe srcdoc="<script>parent.owned=1</script>"></iframe>`,
  `<iframe src="${OUT}"></iframe><object data="${OUT}"></object><embed src="${OUT}">`,
  `<details open ontoggle="${RUN}"><summary>x</summary></details>`,
  `<form action="${OUT}"><input name=a autofocus onfocus="${RUN}"><button>go</button></form>`,
  `<base href="${OUT}/"><link rel="stylesheet" href="${OUT}/a.css"><meta http-equiv="refresh" content="0;url=${OUT}">`,
  `<style>@import "${OUT}/b.css"; body{background:url(${OUT}/c.png)}</style>`,
  `<div style="position:fixed;inset:0;background:url(${OUT}/d.png)">over everything</div>`,
  `<div data-tex="inline">\\href{javascript:${RUN}}{x}\\includegraphics{${OUT}/e.png}</div>`,
  `<a href="javascript:${RUN}" id="root" name="body">clobber</a>`,
  `"><script>${RUN}</script>`,
];
const LINKS = [
  `[js](javascript:${RUN})`,
  `[js2](JaVaScRiPt:${RUN})`,
  `[tab](java&#9;script:${RUN})`,
  `[data](data:text/html,<script>${RUN}</script>)`,
  `[vb](vbscript:msgbox)`,
  `[command](command:workbench.action.terminal.new)`,
  `[file](file:///C:/Windows/win.ini)`,
  `[unc](//evil.invalid/share/x)`,
  `[unc2](\\\\evil.invalid\\share)`,
  `[up](../../../../.ssh/id_rsa)`,
  `[abs](C:/Windows/win.ini)`,
  `![pixel](${OUT}/f.png)`,
  `$\\href{javascript:${RUN}}{click}$ $$\\url{javascript:${RUN}}$$ $\\htmlData{x=y}{z}$`,
  `[fine](https://example.com/)`,
];
const ODD = ["\u202Egnp.exe", "\u0000\u0007", "__proto__", "constructor", "x".repeat(4000)];

const base = mkdtempSync(path.join(os.homedir(), ".attack-"));
const problems = new Set<string>();
let tried = 0;

function project() {
  const vault = new Vault(path.join(base, "vault"));
  const memory = new Memory(vault, new Embedder("media/model.bin"));
  const folder = path.join(base, "kite");
  mkdirSync(folder);
  const id = vault.resolve(folder);
  const views = new Views(memory, () => id);
  const tracker = views.trackers.of(id);
  const everything = [...HTML, ...LINKS].join("\n\n");
  const cycle = tracker.change([
    { on: "cycle", set: { name: HTML[1], goal: HTML[3], start: "2030-01-01", end: "2030-01-14" } },
  ]).targets[0];
  const item = (bad: string, i: number): Edit => ({
    on: "item",
    set: {
      title: bad.slice(0, 300),
      // each alone, and once all of them together
      body: i ? bad : everything,
      labels: [bad.slice(0, 40)],
      type: i % 5 === 0 ? "idea" : i % 7 === 0 ? "epic" : "task",
      state: "todo",
      start: "2030-01-01",
      due: "2030-01-09",
      cycle: cycle ?? null,
      links: [
        { title: bad.slice(0, 80), to: "../../secret" },
        { title: bad.slice(0, 80), to: "%2e%2e/%2e%2e/secret" },
      ],
    },
  });
  // in one go: written one by one, the virus scanner reads the whole of this again every time
  const all = [...HTML, ...LINKS, ...ODD].filter((bad) => bad.trim());
  const { targets } = tracker.change(all.map(item));
  tracker.agent(
    `<img src=x onerror=${RUN}>`,
    targets.map((id, i) => ({
      on: "comment",
      set: { item: id, text: i ? (all[i] ?? "") : everything },
    })),
  );
  if (tracker.all().length !== all.length) problems.add("seed: some items weren't kept");
  for (const to of [
    `javascript:${RUN}`,
    "command:workbench.action.quit",
    "//evil.invalid/x",
    "\\\\evil\\x",
    "file:///C:/x",
  ])
    try {
      tracker.change([{ on: "item", set: { title: "x", links: [{ title: "x", to }] } }]);
      problems.add(`seed: a link to ${to} was kept`);
    } catch {
      // refused, as it should be
    }
  // and lines nobody checked on the way in
  const log = path.join(vault.root, "projects", id, "tracker.jsonl");
  const lines = HTML.flatMap((bad, i) => {
    const line = { id: bad.slice(0, 200), at: Date.now(), by: bad.slice(0, 60), on: "item" };
    const links = [{ title: bad, to: `javascript:${RUN}` }];
    return [
      { ...line, target: bad, set: { title: bad, state: bad } },
      { ...line, id: `l${i}`, target: `l${i}`, set: { title: "linked", links } },
      { ...line, id: `n${i}`, target: `n${i}`, set: { title: bad, assignee: bad.slice(0, 60) } },
    ];
  });
  appendFileSync(log, lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
  for (const [i, bad] of [...HTML, ...LINKS].entries())
    views.saveNote({
      project: id,
      artifact: null,
      title: `${i} ${bad.slice(0, 60)}`,
      content: `${i ? bad : everything}\n\n\`\`\`mermaid\nflowchart LR\n A["${bad.replaceAll('"', "'")}"] --> B\n click A "javascript:${RUN}"\n\`\`\``,
      parent: null,
      branch: "main",
      agent: "claude",
    });
  return { views, id, memory, code: folder, folder: path.join(vault.root, "projects", id) };
}

const at = project();

/** opens a panel and watches every way out of it. Bare, only the cleaning stands in the way */
async function enter(panel: string, bare: boolean): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1200, height: 860 }, bypassCSP: bare });
  const bad = (what: string) =>
    problems.add(`${panel}${bare ? " without its policy" : ""}: ${what.slice(0, 300)}`);
  page.on("pageerror", (e) => bad(`broke: ${e.message}`));
  page.on("dialog", (d) => {
    bad(`dialog ${d.message()}`);
    void d.dismiss();
  });
  page.on("popup", (p) => bad(`popup ${p.url()}`));
  page.on("request", (r) => {
    if (!r.url().startsWith(home) && !/^(data|blob):/.test(r.url())) bad(`asked ${r.url()}`);
  });
  page.on("framenavigated", (f) => {
    if (f !== page.mainFrame() || !f.url().startsWith(`${home}/?panel=`))
      if (f.url() !== "about:blank") bad(`went to ${f.url()}`);
  });
  const outside = {
    connected: () => true,
    openUrl: (url: string) => {
      tried++;
      // the extension opens these and drops the rest, so the rest must not count on it
      if (!/^https?:\/\//.test(url)) bad(`asked the editor to open ${url}`);
    },
    // where it leads is decided by locate, which is asked for real
    openLinked: async (id: string, to: string) => {
      tried++;
      const file = await at.views.trackers.locate(id, to);
      if (file && !path.resolve(file).startsWith(path.resolve(at.code) + path.sep))
        bad(`a link led out of the project: ${to}`);
    },
    openFile: () => void tried++,
    copy() {},
    openIn() {},
    startWork() {},
  };
  page.setDefaultTimeout(8000);
  await host(page, outside, at.views.trackers, at.views);
  await visit(page, panel, "light");
  return page;
}

async function leave(page: Page, panel: string): Promise<void> {
  await page.waitForTimeout(200);
  const left = await page.evaluate(() => {
    const found = document.querySelectorAll(
      "#root :is(script, iframe, object, embed, base, meta, form[action], [onerror], [onload], [onfocus], [ontoggle], a[href^='javascript' i])",
    );
    return {
      owned: (window as unknown as { owned?: number }).owned,
      found: [...found].map((e) => e.outerHTML),
    };
  });
  if (left.owned) problems.add(`${panel}: a script ran ${left.owned} times`);
  for (const f of left.found) problems.add(`${panel}: left in the page: ${f.slice(0, 200)}`);
  await page.close();
}

const clickAll = (page: Page, within: string) =>
  page.evaluate((within) => {
    for (const a of document.querySelectorAll<HTMLElement>(`${within} a, ${within} .line-open`))
      a.click();
  }, within);

async function tracker(bare: boolean): Promise<void> {
  const page = await enter("tracker", bare);
  await page.waitForSelector(".tracker-main [data-item]");
  for (const view of ["List", "Cycles", "Roadmap", "Ideas", "Insights", "Board"]) {
    await page.locator(".memory-tabs").getByText(view, { exact: true }).click();
    await page.waitForTimeout(120);
  }
  const items = at.views.trackers.of(at.id).all();
  for (const item of items) {
    await page.keyboard.press("Control+k");
    await page.keyboard.type(item.key);
    await page.keyboard.press("Enter");
    await page.waitForSelector(".detail");
    await clickAll(page, ".detail");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
  }
  await page.keyboard.press("c");
  for (const chip of ["Labels", "Cycle"]) {
    await page.locator(".draft .chip", { hasText: chip }).click();
    await page.waitForSelector(".choices");
    await page.keyboard.press("Escape");
  }
  await page.screenshot({ path: ".shots/attack-tracker.png" });
  await leave(page, "tracker");
}

async function memory(bare: boolean): Promise<void> {
  const page = await enter("artifacts", bare);
  await page.waitForSelector(".memory-tabs");
  const notes = at.views.artifacts(at.id);
  if (notes.length < HTML.length) problems.add("artifacts: the notes aren't there");
  const files = page.getByRole("button", { name: "Files", exact: true });
  for (let i = 0; i < notes.length; i++) {
    await files.click();
    await page.locator(".library .moment").nth(i).click();
    await page.waitForSelector(".prose", { state: "attached" });
    await clickAll(page, ".prose");
    if (i === 0) await page.screenshot({ path: ".shots/attack-artifacts.png" });
    await page.getByLabel("Back").click();
  }
  await leave(page, "artifacts");
}

function fillBoard() {
  const text = (id: string, text: string, y: number, link: string | null) => ({
    id,
    type: "text",
    x: 0,
    y,
    width: 300,
    height: 25,
    text,
    originalText: text,
    link,
    fontSize: 20,
    fontFamily: 5,
    textAlign: "left",
    verticalAlign: "top",
    version: 1,
    versionNonce: 1,
    isDeleted: false,
    groupIds: [],
    boundElements: [],
    angle: 0,
    strokeColor: "#1e1e1e",
    backgroundColor: "transparent",
    opacity: 100,
    seed: 1,
    lineHeight: 1.25,
  });
  const svg = `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" onload="${RUN}"><script>${RUN}</script><image href="${OUT}/g.png"/></svg>`)}`;
  const box = {
    x: 400,
    width: 200,
    height: 120,
    version: 1,
    versionNonce: 1,
    isDeleted: false,
    groupIds: [],
    angle: 0,
    opacity: 100,
    seed: 1,
  };
  writeFileSync(
    path.join(at.folder, "whiteboard.excalidraw"),
    JSON.stringify({
      type: "excalidraw",
      version: 2,
      elements: [
        ...HTML.map((h, i) => text(`t${i}`, h, i * 40, `javascript:${RUN}`)),
        { ...box, id: "e1", type: "embeddable", y: 0, link: OUT },
        {
          ...box,
          id: "e2",
          type: "iframe",
          y: 150,
          link: OUT,
          customData: { generationData: { status: "done", html: HTML[0] } },
        },
        { ...box, id: "e3", type: "image", y: 300, fileId: "f1", status: "saved", scale: [1, 1] },
        { ...box, id: "e4", type: "image", y: 450, fileId: "f2", status: "saved", scale: [1, 1] },
        { id: "junk", type: "nothing" },
        null,
        7,
      ],
      appState: { viewBackgroundColor: `url(${OUT}/h.png)`, name: HTML[0] },
      files: {
        f1: { id: "f1", mimeType: "image/svg+xml", dataURL: svg, created: 1 },
        f2: { id: "f2", mimeType: "image/png", dataURL: `${OUT}/i.png`, created: 1 },
      },
      libraryItems: [
        { id: HTML[1], status: "published", elements: [text("l", "x", 0, null)], name: HTML[1] },
      ],
    }),
  );
  const board = at.views.trackers.whiteboard(at.id);
  for (const bad of [...HTML, `javascript:${RUN}`])
    board.leave(
      `%%{init: {"securityLevel":"loose","htmlLabels":true,"themeCSS":"*{background:url(${OUT}/j.png)}"}}%%\nflowchart LR\n A["${bad.replaceAll('"', "'")}"] --> B\n click A "javascript:${RUN}"\n click B call alert()\n style A fill:url(${OUT}/k.png)`,
    );
  board.leave(
    `---\nconfig:\n  securityLevel: loose\n---\nsequenceDiagram\n A->>B: <img src=x onerror=${RUN}>`,
  );
  return board;
}

async function whiteboard(bare: boolean): Promise<void> {
  const board = fillBoard();
  const page = await enter("whiteboard", bare);
  await page.waitForSelector(".excalidraw .App-toolbar");
  await page.waitForTimeout(4000);
  if (board.take().length) problems.add("whiteboard: the drawings were never picked up");
  await page.keyboard.press("Control+a");
  await page.keyboard.press("0");
  await page.waitForTimeout(300);
  await page.screenshot({ path: ".shots/attack-whiteboard.png" });
  await leave(page, "whiteboard");
}

mkdirSync(".shots", { recursive: true });
const only = process.argv[2];
const panels = Object.entries({ tracker, memory, whiteboard }).filter(
  ([name]) => !only || name === only,
);
for (const bare of [false, true])
  await Promise.all(
    panels.map(([name, run]) =>
      run(bare).catch((error) => problems.add(`${name}: ${String(error).slice(0, 400)}`)),
    ),
  );
await browser.close();
server.stop(true);
at.memory.close();
rmSync(base, { recursive: true, force: true, maxRetries: 5 });
for (const problem of problems) console.error(problem);
console.log(problems.size ? `${problems.size} problems` : `clean, ${tried} hostile links tried`);
process.exit(problems.size ? 1 : 0);
