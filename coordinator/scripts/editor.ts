// stands in for the editor around a file's page: its module, and the workspace's styles for every panel
import { readFileSync } from "node:fs";
import { THEMES, type Theme } from "./page";

Bun.plugin({
  name: "the editor",
  setup: (build) =>
    void build.module("vscode", () => ({
      exports: { Uri: { joinPath: (base: string, name: string) => `${base}/${name}` } },
      loader: "object",
    })),
});
const settings = Bun.JSONC.parse(readFileSync("../settings.json", "utf8")) as Record<
  string,
  Record<string, Record<string, string>>
>;
/** what settings.json puts on every panel, in the order the editor does */
const everywhere = Object.entries(settings["custom-ui-style.webview.stylesheet"] ?? {})
  .map(
    ([selector, rules]) =>
      `${selector}{${Object.entries(rules)
        .map((r) => r.join(":"))
        .join(";")}}`,
  )
  .join("\n");

/** a shell as the editor would show it */
export function dressed(html: string, theme: Theme): string {
  const colours = Object.entries(THEMES[theme]).map(([k, v]) => `--vscode-${k}:${v}`);
  return html
    .replace("<html", `<html style="${colours.join(";")}"`)
    .replace("<head>", `<head><style>${everywhere}</style>`)
    .replace("<body", `<body class="vscode-${theme}"`);
}
export const shells = await import("../src/extension/page");
