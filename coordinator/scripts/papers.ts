// opens documents, changes them, saves them and opens what was saved, in the shell the editor gets:
// bun scripts/papers.ts
import { mkdirSync } from "node:fs";
import type { Page } from "playwright-core";
import { dressed, shells } from "./editor";
import { browser, type Theme } from "./page";

const types: Record<string, string> = { mjs: "text/javascript", wasm: "application/wasm" };
const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(request) {
    const { pathname, origin, searchParams } = new URL(request.url);
    if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
    if (pathname !== "/") {
      const file = Bun.file(`dist${pathname}`);
      if (!(await file.exists())) {
        problems.push(`${pathname} is missing`);
        return new Response(null, { status: 404 });
      }
      const type = types[pathname.split(".").at(-1) ?? ""] ?? file.type;
      return new Response(file, { headers: { "content-type": type } });
    }
    const webview = { cspSource: origin, asWebviewUri: (uri: string) => uri };
    const kind = searchParams.get("kind") ?? "";
    const html = shells.paperPage(webview as never, origin as never, kind, kind);
    return new Response(dressed(html, searchParams.get("theme") as Theme), {
      headers: { "content-type": "text/html" },
    });
  },
});

const problems: string[] = [];
const check = (right: boolean, what: string) => void (right || problems.push(what));
mkdirSync(".shots/papers", { recursive: true });

type Said = { type: string; id?: number; bytes?: string; why?: string };

/** a page, and the editor's side of it */
class Desk {
  said: Said[] = [];
  private constructor(
    readonly page: Page,
    readonly name: string,
  ) {}

  static async open(kind: string, name: string, theme: Theme = "light", width = 900) {
    const page = await browser.newPage({ viewport: { width, height: 760 } });
    page.setDefaultTimeout(6000);
    const desk = new Desk(page, name);
    page.on("pageerror", (e) => problems.push(`${name}: ${e.message}`));
    page.on("console", (m) => {
      // the cleaner takes a handler apart in a document nothing runs in, and Chrome mentions it
      const cleaning = name === "hostile text" && m.text().startsWith("Executing inline event");
      if (m.type() === "error" && !cleaning) problems.push(`${name}: ${m.text()}`);
    });
    page.on("request", (r) => {
      if (!r.url().startsWith(server.url.origin) && !/^(data|blob):/.test(r.url()))
        problems.push(`${name}: asked ${r.url()}`);
    });
    await page.exposeFunction("toHost", (said: Said) => void desk.said.push(said));
    await page.addInitScript(() => {
      const host = window as unknown as { toHost: (m: unknown) => void };
      let kept: unknown;
      Object.assign(window, {
        acquireVsCodeApi: () => ({
          getState: () => kept,
          setState: (s: unknown) => {
            kept = s;
          },
          postMessage: (m: { bytes?: Uint8Array }) =>
            host.toHost(m.bytes ? { ...m, bytes: m.bytes.toBase64() } : m),
        }),
      });
    });
    await page.goto(`${server.url}?kind=${kind}&theme=${theme}`);
    await desk.until(() => desk.heard("ready"), "never ready");
    return desk;
  }

  heard = (type: string) => this.said.some((s) => s.type === type);
  async until(right: () => boolean, what: string) {
    for (let i = 0; i < 200 && !right(); i++) await Bun.sleep(25);
    check(right(), `${this.name}: ${what}`);
  }
  async give(bytes: Uint8Array, readonly = false, name = "") {
    await this.page.evaluate(
      ([b, r, n]) =>
        window.postMessage(
          {
            type: "open",
            bytes: Uint8Array.fromBase64(b),
            readonly: r,
            from: { name: n, near: `${location.origin}/pets/` },
          },
          "*",
        ),
      [bytes.toBase64(), readonly, name] as const,
    );
    await this.page.waitForSelector('body:is([data-state="ready"], [data-state="broken"])');
    await this.page.waitForTimeout(500);
  }
  save = (quiet = false) => this.ask({ type: "save", quiet });
  async ask(what: object): Promise<Uint8Array> {
    const id = this.said.length + 1000;
    await this.page.evaluate((m) => window.postMessage(m, "*"), { ...what, id });
    const answer = () => this.said.find((s) => s.id === id);
    await this.until(() => !!answer(), "never answered a save");
    check(!answer()?.why, `${this.name}: ${answer()?.why}`);
    return Uint8Array.fromBase64(answer()?.bytes ?? "");
  }
  shot = (name: string) => this.page.screenshot({ path: `.shots/papers/${name}.png` });
  text = (selector: string) => this.page.textContent(selector);
}

async function pdf() {
  const press = await browser.newPage();
  await press.setContent(
    Array.from(
      { length: 12 },
      (_, i) => `<section style="break-after:page;font:16px Georgia">
        <h1>Chapter ${i + 1}</h1><p>The kite leans on the wind, and the wind leans back.</p>
        <p>Line ${i + 1} of a long afternoon.</p></section>`,
    ).join(""),
  );
  const made = new Uint8Array(
    await press.pdf({ format: "A4", margin: { top: "60px", left: "60px" } }),
  );
  await press.close();

  const desk = await Desk.open("pdf", "pdf");
  const { page } = desk;
  await desk.give(made);
  await page.waitForSelector(".textLayer span");
  await page.mouse.move(400, 300);
  await page.waitForTimeout(300);
  await desk.shot("pdf-light");
  check((await desk.text("#count")) === "of 12", "pdf: the wrong number of pages");
  check(!desk.heard("changed"), "pdf: opening one changes it");
  check((await desk.save()).length === made.length, "pdf: saving an untouched one changes it");

  await page.fill("#page", "7");
  await page.press("#page", "Enter");
  await page.waitForTimeout(300);
  check((await page.inputValue("#page")) === "7", "pdf: it doesn't go to a page");

  await page.keyboard.press("Control+f");
  await page.keyboard.type("afternoon");
  await page.waitForFunction(() =>
    /of 12/.test(document.getElementById("found")?.textContent ?? ""),
  );
  await page.waitForTimeout(300);
  await desk.shot("pdf-find");
  await page.keyboard.press("Escape");
  check(await page.isHidden("#find"), "pdf: esc doesn't close finding");

  await page.fill("#page", "1");
  await page.press("#page", "Enter");
  await page.waitForTimeout(300);
  await page.keyboard.press("t");
  check((await page.getAttribute("#type", "aria-pressed")) === "true", "pdf: T isn't text");
  await page.mouse.click(420, 420);
  await page.keyboard.type("Signed, h and t and d");
  await desk.until(() => desk.heard("changed"), "typing doesn't mark it unsaved");
  // a backup in the middle of a sentence doesn't end it
  await desk.save(true);
  await page.keyboard.type("!");
  check(
    /and d!/.test((await desk.text(".freeTextEditor")) ?? ""),
    "pdf: a backup interrupts typing",
  );
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.keyboard.press("h");
  const line = await page.locator(".textLayer span", { hasText: "leans on" }).first().boundingBox();
  if (line) {
    await page.mouse.move(line.x + 2, line.y + line.height / 2);
    await page.mouse.down();
    await page.mouse.move(line.x + 180, line.y + line.height / 2, { steps: 8 });
    await page.mouse.up();
  }
  await page.waitForTimeout(300);
  await page.keyboard.press("d");
  await page.mouse.move(430, 520);
  await page.mouse.down();
  for (let i = 0; i < 30; i++) await page.mouse.move(430 + i * 4, 520 + Math.sin(i / 2) * 20);
  await page.mouse.up();
  await page.waitForTimeout(300);
  await desk.shot("pdf-edited");
  const saved = await desk.save();
  check(saved.length > made.length, "pdf: a save leaves the edits out");
  await Bun.write(".shots/papers/edited.pdf", saved);

  const again = await Desk.open("pdf", "pdf again", "dark", 560);
  await again.give(saved);
  await again.page.waitForTimeout(600);
  const kinds = await again.page.evaluate(() =>
    [...document.querySelectorAll(".annotationLayer section")].map(
      (s) => s.className.split(" ")[0],
    ),
  );
  for (const kind of ["freeTextAnnotation", "highlightAnnotation", "inkAnnotation"])
    check(kinds.includes(kind), `pdf: the saved file has no ${kind}, only ${kinds}`);
  await again.page.mouse.move(200, 300);
  await again.page.waitForTimeout(300);
  await again.shot("pdf-again-dark");

  const odd = await Desk.open("pdf", "odd pdf");
  await odd.give(new TextEncoder().encode("%PDF-1.7 not really"));
  check(await odd.page.isVisible("#note"), "pdf: a damaged one says nothing");
  await odd.shot("pdf-damaged");
  await odd.give(made, true);
  check(await odd.page.isHidden("#type"), "pdf: a read-only one offers tools");
}

async function word() {
  const made = await Bun.file("scripts/samples/notes.docx").bytes();
  const desk = await Desk.open("word", "word");
  const { page } = desk;
  await desk.give(made);
  await page.waitForTimeout(1500);
  await desk.shot("word-light");
  check(!desk.heard("changed"), "word: opening one changes it");
  check((await desk.save()).length === made.length, "word: saving an untouched one changes it");

  const line = page.getByText("A last line.").first();
  await line.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" And one more");
  await desk.until(() => desk.heard("changed"), "typing doesn't mark it unsaved");
  // a backup in the middle of a sentence doesn't end it
  await desk.save(true);
  await page.keyboard.type(", typed here.");
  await page.waitForTimeout(300);
  await desk.shot("word-edited");
  await page.locator(".docx-toolbar__more button").first().click();
  await page.waitForTimeout(300);
  await desk.shot("word-more");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+f");
  await page.keyboard.type("wind");
  await page.waitForTimeout(500);
  await desk.shot("word-find");
  const saved = await desk.save();
  await Bun.write(".shots/papers/edited.docx", saved);

  const again = await Desk.open("word", "word again", "dark", 560);
  await again.give(saved);
  await again.page.waitForTimeout(1500);
  const text = (await again.text("#root")) ?? "";
  for (const part of ["A last line. And one more, typed here.", "Field notes", "40 m"])
    check(text.replace(/\s+/g, " ").includes(part), `word: the saved file lost "${part}"`);
  await again.shot("word-again-dark");

  const odd = await Desk.open("word", "odd word");
  await odd.give(new TextEncoder().encode("PK not really"));
  check(await odd.page.isVisible("#note"), "word: a damaged one says nothing");
  await odd.shot("word-damaged");
}

async function excel() {
  const made = await Bun.file("scripts/samples/budget.xlsx").bytes();
  const desk = await Desk.open("excel", "excel");
  const { page } = desk;
  await desk.give(made);
  await page.waitForTimeout(400);
  await desk.shot("excel-light");
  check(!desk.heard("changed"), "excel: opening one changes it");
  check((await desk.save()).length === made.length, "excel: saving an untouched one changes it");
  const says = () => page.inputValue("#says");
  const goes = async (to: string) => {
    await page.fill("#where", to);
    await page.press("#where", "Enter");
  };
  const keys = async (...all: string[]) => {
    for (const k of all) await page.keyboard.press(k);
  };

  // the first cell to be worked on is found with the pointer: D4 is the count of string
  await page.mouse.click(40 + 187 + 103 + 64 + 30, 40 + 24 + 20 * 3 + 12);
  check(
    (await page.inputValue("#where")) === "D4",
    `excel: a click lands on ${await page.inputValue("#where")}`,
  );
  check((await says()) === "40", `excel: D4 says ${await says()}`);
  await page.keyboard.type("100");
  check((await says()) === "100", "excel: typing doesn't show above");
  await keys("Enter");
  await desk.until(() => desk.heard("changed"), "typing doesn't mark it unsaved");
  check((await page.inputValue("#where")) === "D5", "excel: enter doesn't go down");
  await goes("E4");
  check((await says()) === "=C4*D4", `excel: E4 says ${await says()}`);

  // a formula made by pointing
  await goes("D16");
  await page.keyboard.type("=sum(");
  await page.mouse.move(40 + 187 + 103 + 64 + 30, 40 + 24 + 20 * 3 + 12);
  await page.mouse.down();
  await page.mouse.move(40 + 187 + 103 + 64 + 30, 40 + 24 + 20 * 5 + 12, { steps: 4 });
  await page.mouse.up();
  check((await says()) === "=sum(D4:D6", `excel: pointing writes ${await says()}`);
  await keys("Enter");
  await goes("D16");
  check((await says()) === "=SUM(D4:D6)", `excel: the formula became ${await says()}`);

  // what can't be read stays to be put right
  await goes("D17");
  await page.keyboard.type("=1+*");
  await keys("Enter");
  check(
    /isn't complete/.test((await desk.text("#say")) ?? ""),
    "excel: a broken formula says nothing",
  );
  await desk.shot("excel-wrong");
  await keys("Escape");
  check((await says()) === "", "excel: esc doesn't drop it");

  // bold, copy, undo
  await goes("C4:C6");
  await keys("Control+b");
  check((await page.getAttribute("#bold", "aria-pressed")) === "true", "excel: bold isn't");
  await goes("D5");
  await keys("Delete", "Control+z");
  check((await says()) === "24", "excel: undo doesn't bring it back");
  await goes("D4:E8");
  await page.waitForTimeout(250);
  check(
    /Count 10/.test((await desk.text("#sums")) ?? ""),
    `excel: sums say ${await desk.text("#sums")}`,
  );
  await desk.shot("excel-edited");

  await keys("Control+f");
  await page.keyboard.type("paper");
  await page.waitForTimeout(200);
  check(
    (await desk.text("#count")) === "1 of 1",
    `excel: finding says ${await desk.text("#count")}`,
  );
  await desk.shot("excel-find");
  await keys("Escape");
  const saved = await desk.save();
  await Bun.write(".shots/papers/edited.xlsx", saved);

  const again = await Desk.open("excel", "excel again", "dark", 620);
  await again.give(saved);
  await again.page.fill("#where", "D16");
  await again.page.press("#where", "Enter");
  check(
    (await again.page.inputValue("#says")) === "=SUM(D4:D6)",
    "excel: a save leaves the formula out",
  );
  await again.page.mouse.move(300, 400);
  await again.page.mouse.wheel(0, 140);
  await again.page.waitForTimeout(300);
  await again.shot("excel-again-dark");
  await again.page.getByRole("tab", { name: "Flights" }).click();
  await again.page.waitForTimeout(200);
  await again.shot("excel-second-dark");

  const odd = await Desk.open("excel", "odd excel");
  await odd.give(new TextEncoder().encode("PK not really"));
  check(await odd.page.isVisible("#note"), "excel: a damaged one says nothing");
  await odd.give(made, true);
  check(await odd.page.isHidden("#looks"), "excel: a read-only one offers changes");
}

async function text() {
  const made = await Bun.file("scripts/samples/kites.md").bytes();
  const words = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
  const desk = await Desk.open("text", "text");
  const { page } = desk;
  await desk.give(made, false, "kites.md");
  await page.waitForTimeout(300);
  await desk.shot("text-light");
  check(!desk.heard("changed"), "text: opening one changes it");
  check(words(await desk.save()) === words(made), "text: saving an untouched one changes it");
  const seen = await page.innerText(".cm-content");
  for (const mark of ["**", "# Kites", "](", "| Kite", "$$", "- [ ]"])
    check(!seen.includes(mark), `text: "${mark}" is still to be seen`);
  check((await page.locator(".drawn table tr").count()) === 4, "text: the table isn't drawn");
  check(
    await page
      .waitForFunction(
        () =>
          (document.querySelector("#desk img[alt]:not(.cm-widgetBuffer)") as HTMLImageElement)
            ?.width > 9,
      )
      .then(
        () => true,
        () => false,
      ),
    "text: the picture beside it isn't shown",
  );
  check((await desk.text(".missing")) === "a badge", "text: a picture from the web has no words");

  await page.evaluate(() => document.querySelector(".cm-scroller")?.scrollTo(0, 900));
  await page.waitForTimeout(300);
  await desk.shot("text-below");
  check((await page.locator(".cm-content .katex").count()) === 2, "text: the maths isn't drawn");
  // a box is ticked with the pointer, and nothing else in the file moves
  await page.locator(".mark input").nth(1).click();
  await desk.until(() => desk.heard("changed"), "ticking doesn't mark it unsaved");
  const ticked = words(made).replace("- [ ] Find a hill", "- [x] Find a hill");
  check(words(await desk.save()) === ticked, "text: ticking changes more than its box");
  await page.keyboard.press("Control+z");
  check(words(await desk.save()) === words(made), "text: undo doesn't untick it");

  await page.evaluate(() => document.querySelector(".cm-scroller")?.scrollTo(0, 0));
  const line = page.getByText("leans on the wind").first();
  await line.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Typed here");
  await desk.save(true);
  await page.keyboard.type(", and on.");
  await page.keyboard.press("Shift+Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Control+Shift+ArrowLeft");
  await page.keyboard.press("Control+Shift+ArrowLeft");
  await page.click("#bold");
  await page.waitForTimeout(200);
  await desk.shot("text-edited");
  const saved = words(await desk.save());
  check(/Typed here, and \*\*on\.\*\*/.test(saved), "text: bold isn't put around what is chosen");
  check(saved.includes("| Delta | 2 |"), "text: a change elsewhere rewrote the table");

  await page.keyboard.press("Control+f");
  await page.keyboard.type("kite");
  await page.waitForTimeout(200);
  check(/^\d+ of \d+$/.test((await desk.text("#found")) ?? ""), "text: finding counts nothing");
  check((await page.inputValue("#words")) === "kite", "text: finding loses letters");
  await desk.shot("text-find");
  await page.keyboard.press("Escape");
  check((await page.locator("#find").count()) === 0, "text: esc doesn't close finding");

  // a newer version from disk comes in without a change being claimed
  const before = desk.said.filter((s) => s.type === "changed").length;
  await desk.give(new TextEncoder().encode(`${words(made)}\nFrom elsewhere.\n`));
  check(/From elsewhere/.test((await desk.text(".cm-content")) ?? ""), "text: no newer version");
  check(desk.said.filter((s) => s.type === "changed").length === before, "text: that was a change");

  const { printed, sheet, toPdf, officePdf, officeThere } = await import("../src/engine/paper");
  const html = words(await desk.ask({ type: "print", kind: "pdf" }));
  check(html.includes('src="data:image/png'), "text: the picture isn't inside what is printed");
  check(!/src="(?!data:)/.test(html), "text: what is printed points elsewhere");
  const starts = async (file: string) => (await Bun.file(file).text()).slice(0, 5) === "%PDF-";
  await toPdf(sheet("kites.md", html, printed("dist")), ".shots/papers/kites.pdf");
  check(await starts(".shots/papers/kites.pdf"), "text: the PDF isn't one");
  if (officeThere())
    await Promise.all(
      ["notes.docx", "budget.xlsx"].map(async (name) => {
        const to = `.shots/papers/${name}.pdf`;
        const kind = name.split(".").at(-1) ?? "";
        await officePdf(await Bun.file(`scripts/samples/${name}`).bytes(), kind, to);
        check(await starts(to), `${name}: the PDF isn't one`);
      }),
    );

  const dark = await Desk.open("text", "text again", "dark", 520);
  await dark.give(made, true, "kites.md");
  await dark.shot("text-dark");
  check(await dark.page.isHidden("#looks"), "text: a read-only one offers changes");
  const plain = await Desk.open("text", "plain text");
  const list = "Packing list\r\n\r\n  # not a heading\r\n  * string\r\n";
  await plain.give(new TextEncoder().encode(list), false, "packing.txt");
  await plain.shot("text-plain");
  await plain.page.click(".cm-content");
  await plain.page.keyboard.press("Control+End");
  await plain.page.keyboard.type("tape");
  check(words(await plain.save()) === `${list}tape`, "text: a plain one changes its line ends");
  const odd = await Desk.open("text", "odd text");
  await odd.give(new Uint8Array([0x89, 0x50, 0, 0xff]), false, "odd.txt");
  check(await odd.page.isVisible("#note"), "text: what isn't text says nothing");

  // a document may come from anyone: nothing in it runs, and nothing is asked of the web
  const bad = await Desk.open("text", "hostile text");
  const hostile = [
    "<img src=fox.png onerror=\"document.title='ran'\"><script>document.title='ran'</script>",
    "<p><img src='https://example.com/who.png' srcset='https://example.com/2.png 2x'><iframe src='https://example.com'></iframe></p>",
    '<div style="background:url(https://example.com/a)"><svg onload="document.title=\'ran\'"></svg><a href="javascript:document.title=\'ran\'">go</a></div>',
    "| a |\n|---|\n| <img src='//example.com/t.png'> |",
    "![x](https://example.com/b.png) [z](javascript:alert(1))",
  ].join("\n\n");
  await bad.give(new TextEncoder().encode(hostile), false, "bad.md");
  for (const one of await bad.page.locator(".cm-content a").all()) await one.click();
  const given = words(await bad.ask({ type: "print", kind: "pdf" }));
  await bad.page.waitForTimeout(300);
  check((await bad.page.title()) !== "ran", "text: a script in a document ran");
  const left = await bad.page.evaluate(() =>
    [...document.querySelectorAll(".cm-content *")].flatMap((node) =>
      [...node.attributes]
        .map((a) => `${a.name}=${a.value}`)
        .filter((a) => /^on|^href=(?!#)/.test(a)),
    ),
  );
  check(!left.length, `text: the page kept ${left}`);
  check(
    !/<script|<iframe|onerror|javascript:|srcset|url\(http|src="http/.test(given),
    `text: what is printed is hostile: ${given}`,
  );

  // typing stays quick in a long one
  const long = await Desk.open("text", "long text");
  await long.give(new TextEncoder().encode(words(made).repeat(150)), false, "long.md");
  await long.page.getByText("leans on the wind").first().click();
  const took = await long.page.evaluate(async () => {
    const all: number[] = [];
    for (let i = 0; i < 30; i++) {
      const began = performance.now();
      document.execCommand("insertText", false, "a");
      await new Promise(requestAnimationFrame);
      all.push(performance.now() - began);
    }
    return all.sort((a, b) => a - b)[15] ?? 0;
  });
  console.log(
    `text: a letter in ${Math.round((made.length * 150) / 1024)} kB takes ${took.toFixed(0)} ms`,
  );
}

const kinds: Record<string, () => Promise<void>> = { pdf, word, excel, text };
const [only] = process.argv.slice(2);
try {
  await Promise.all(Object.entries(kinds).map(([name, use]) => (only && only !== name) || use()));
} catch (error) {
  problems.push(String(error));
} finally {
  await browser.close();
  server.stop(true);
}
if (problems.length) {
  console.error([...new Set(problems)].join("\n"));
  process.exit(1);
}
console.log("documents open, change and save");
