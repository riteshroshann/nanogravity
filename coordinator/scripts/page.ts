// opens the page in a bare Chromium, with the editor's colours and no editor
import { readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, type Page } from "playwright-core";

export const THEMES = {
  light: {
    "editor-background": "#ffffff",
    foreground: "#3b3b3b",
    "textLink-foreground": "#005fb8",
  },
  dark: { "editor-background": "#000000", foreground: "#e6f1f7", "textLink-foreground": "#4fc3e8" },
};
export const SIZES = { wide: [1600, 960], narrow: [560, 900] } as const;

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

const css = await Bun.file("dist/ui.css").text();

export type Theme = keyof typeof THEMES;

export async function mount(page: Page, theme: Theme, script = "ui"): Promise<void> {
  const vars = Object.entries(THEMES[theme])
    .map(([k, v]) => `--vscode-${k}:${v}`)
    .join(";");
  await page.setContent(
    `<html style="${vars};--vscode-font-family:'Google Sans','Segoe UI',sans-serif"><head><style>${css}</style></head>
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
