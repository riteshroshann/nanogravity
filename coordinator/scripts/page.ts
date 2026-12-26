// opens the page in a bare Chromium, with the editor's colours and no editor
import { readdirSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, type Page } from "playwright-core";
import type { Ask } from "../src/artifacts/types";

export const THEMES = {
  light: {
    "editor-background": "#ffffff",
    foreground: "#3b3b3b",
    "textLink-foreground": "#005fb8",
  },
  dark: { "editor-background": "#000000", foreground: "#e6f1f7", "textLink-foreground": "#4fc3e8" },
};
/** a big screen, the window the tracker opens in, and a panel beside code */
export const SIZES = { wide: [1600, 960], window: [1024, 768], narrow: [560, 900] } as const;

const cache = path.join(os.homedir(), "AppData/Local/ms-playwright");
const build =
  readdirSync(cache)
    .filter((d) => /^chromium-\d+$/.test(d))
    .sort()
    .at(-1) ?? "";
const chrome = readdirSync(path.join(cache, build)).find((d) => d.startsWith("chrome-win"));
export const browser = await chromium.launch({
  executablePath: path.join(cache, build, chrome ?? "", "chrome.exe"),
});

let css = await Bun.file("dist/ui.css").text();
// the page here has no address, so its fonts travel inside it
for (const [all, name] of css.matchAll(/url\("?\.?\/?(fonts\/[^")]+)"?\)/g))
  css = css.replaceAll(
    all,
    `url(data:font/woff2;base64,${readFileSync(`dist/${name}`, "base64")})`,
  );

/** what the editor puts under every panel's own styles; without it, a page can look right only here */
const EDITOR = `@layer vscode-default {
  body { overscroll-behavior-x: none; background-color: transparent; color: var(--vscode-editor-foreground);
    font-family: var(--vscode-font-family); font-weight: var(--vscode-font-weight);
    font-size: var(--vscode-font-size); margin: 0; padding: 0 16px !important; }
  img, video { max-width: 100%; max-height: 100%; }
  a, a code { color: var(--vscode-textLink-foreground); }
  p > a { text-decoration: var(--text-link-decoration); }
  a:hover { color: var(--vscode-textLink-activeForeground); }
  a:focus, input:focus, select:focus, textarea:focus { outline: 1px solid -webkit-focus-ring-color; outline-offset: -1px; }
  code { font-family: var(--monaco-monospace-font); color: var(--vscode-textPreformat-foreground);
    background-color: var(--vscode-textPreformat-background); padding: 1px 3px; border-radius: 4px; }
  pre code { padding: 0; }
  blockquote { background: var(--vscode-textBlockQuote-background); border-color: var(--vscode-textBlockQuote-border); }
  kbd { background-color: var(--vscode-keybindingLabel-background); color: var(--vscode-keybindingLabel-foreground);
    border: 1px solid var(--vscode-keybindingLabel-border); border-radius: 3px; vertical-align: middle; padding: 1px 3px; }
}`;

export type Theme = keyof typeof THEMES;

export async function mount(page: Page, theme: Theme, script = "ui"): Promise<void> {
  const vars = Object.entries(THEMES[theme])
    .map(([k, v]) => `--vscode-${k}:${v}`)
    .join(";");
  await page.setContent(
    `<!DOCTYPE html><html style="${vars};--vscode-font-family:'Google Sans','Segoe UI',sans-serif"><head><style>${EDITOR}</style><style>${css}</style></head>
     <body class="coordinator vscode-${theme}"><div id="root"></div></body></html>`,
  );
  await page.evaluate(() => {
    const host = window as unknown as { toHost?: (message: unknown) => void };
    Object.assign(window, {
      acquireVsCodeApi: () => ({
        postMessage: (message: unknown) => host.toHost?.(message),
        getState() {},
        setState() {},
      }),
    });
  });
  await page.addScriptTag({ content: await Bun.file(`dist/${script}.js`).text() });
}

/** answers the page from the first of these that knows how, as the extension would */
export async function host(page: Page, ...owners: object[]): Promise<void> {
  await page.exposeFunction("toHost", async ({ id, method, args }: Ask) => {
    let answer: object;
    try {
      const owner = owners.find((o) => method in o) as
        | Record<string, (...args: unknown[]) => unknown>
        | undefined;
      answer = { id, result: await owner?.[method]?.(...args) };
    } catch (error) {
      answer = { id, error: error instanceof Error ? error.message : String(error) };
    }
    await page.evaluate((a) => window.postMessage(a, "*"), answer).catch(() => {});
  });
}
