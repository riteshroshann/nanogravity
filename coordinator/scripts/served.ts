// serves the panels as the editor does: the shipped shells, with the policies they set
import { existsSync, readFileSync } from "node:fs";
import type { Page } from "playwright-core";
import { THEMES, type Theme } from "./page";

const source = readFileSync("src/extension/page.ts", "utf8");
const shell = (name: string): string =>
  source.match(new RegExp(`function ${name}\\([\\s\\S]*?return \`([\\s\\S]*?)\`;\\n}`))?.[1] ?? "";
const nonce = "only-this-page";

export const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch(request) {
    const { pathname, origin, searchParams } = new URL(request.url);
    const script = searchParams.get("panel");
    const file = `dist${pathname}`;
    if (!script)
      return existsSync(file) ? new Response(Bun.file(file)) : new Response("", { status: 404 });
    const theme = (searchParams.get("theme") ?? "light") as Theme;
    const vars = Object.entries(THEMES[theme])
      .map(([k, v]) => `--vscode-${k}:${v}`)
      .join(";");
    const html = shell(script === "whiteboard" ? "canvas" : "page")
      .replaceAll(`\${base}`, `${origin}/whiteboard`)
      .replaceAll(`\${uri("ui.css")}`, `${origin}/ui.css`)
      .replaceAll(`\${uri(\`\${script}.js\`)}`, `${origin}/${script}.js`)
      .replaceAll(/\$\{(from|webview\.cspSource)\}/g, origin)
      .replaceAll(`\${nonce}`, nonce)
      .replaceAll(`\${title}`, script)
      .replace("<html", `<html style="${vars};--vscode-font-family:'Segoe UI'"`)
      .replace(/<body( class="coordinator)?"?/, (_, own) =>
        own ? `<body class="coordinator vscode-${theme}"` : `<body class="vscode-${theme}"`,
      );
    if (html.includes("${")) throw new Error("The shell has a part this doesn't know.");
    return new Response(html, { headers: { "content-type": "text/html" } });
  },
});

export const home = server.url.origin;

/** the editor's side of the page, there before the page's own script asks for it */
export async function visit(page: Page, panel: string, theme: Theme): Promise<void> {
  await page.addInitScript(() => {
    const own = window as unknown as { toHost: (m: unknown) => void; acquireVsCodeApi: unknown };
    own.acquireVsCodeApi = () => ({
      postMessage: (m: unknown) => own.toHost(m),
      getState() {},
      setState() {},
    });
  });
  await page.goto(`${home}/?panel=${panel}&theme=${theme}`);
}
