import { copyFileSync, cpSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { film, LOOKS, type Species, WIDTH } from "../src/ui/pet/art";
import { png } from "../src/ui/pet/png";
import { PAGES, PAPERS, PROGRAMS, WHITEBOARD } from "./entries";

rmSync("dist", { recursive: true, force: true });

const minify = !process.argv.includes("--dev");

const program = (entry: string, name: string) =>
  Bun.build({
    entrypoints: [entry],
    outdir: "dist",
    naming: name,
    target: "node",
    format: "esm",
    external: ["vscode"],
    minify,
  });
const script = (entry: string, name: string, format: "iife" | "esm" = "iife") =>
  Bun.build({
    entrypoints: [entry],
    outdir: "dist",
    naming: name,
    target: "browser",
    format,
    // React as it ships, for the pages that use it
    define: { "process.env.NODE_ENV": '"production"' },
    minify,
  });

/** Atlassian's colours, light and dark, but only the ones the styles use */
async function tokens(css: string): Promise<string> {
  const used = new Set(css.match(/--ds-[\w-]+/g));
  const theme = async (mode: string) => {
    const from = `@atlaskit/tokens/dist/esm/artifacts/themes/atlassian-${mode}.js`;
    const { default: text } = (await import(from)) as { default: string };
    const lines = [...text.matchAll(/(--ds-[\w-]+):\s*([^;]+);/g)].filter(([, n]) =>
      used.has(n ?? ""),
    );
    if (lines.length < used.size) throw new Error("A colour the tracker uses is gone.");
    return lines.map(([, name, value]) => `${name}:${value}`).join(";");
  };
  return `:root{${await theme("light")}}body.vscode-dark{${await theme("dark")}}\n${css}`;
}

const builds = await Promise.all([
  ...Object.entries(PROGRAMS).map(([name, entry]) => program(entry, name)),
  ...Object.entries(PAGES).map(([name, entry]) => script(entry, name)),
  ...Object.entries(PAPERS).map(([name, entry]) => script(entry, name, "esm")),
  ...[
    ["src/ui/styles.css", "ui.css"],
    ["src/ui/print.css", "print.css"],
    ["src/ui/picture/styles.css", "picture.css"],
    ["src/ui/pdf/styles.css", "pdf.css"],
    ["src/ui/word/styles.css", "word.css"],
    ["src/ui/excel/styles.css", "excel.css"],
    ["src/ui/text/styles.css", "text.css"],
  ].map(([entry = "", naming = ""]) =>
    Bun.build({
      entrypoints: [entry],
      outdir: "dist",
      naming,
      external: ["*.woff2", "pdf/images/*"],
      plugins: [
        {
          // katex names every font three times, for browsers this never meets
          name: "woff2 only",
          setup(build) {
            build.onLoad({ filter: /katex\.min\.css$/ }, async ({ path }) => ({
              contents: (await Bun.file(path).text()).replace(
                /,url\([^)]+\.(?:woff|ttf)\) format\("[^"]+"\)/g,
                "",
              ),
              loader: "css",
            }));
            build.onLoad({ filter: /pdf_viewer\.css$/ }, async ({ path }) => ({
              contents: (await Bun.file(path).text())
                .replaceAll("url(images/", "url(pdf/images/")
                .replaceAll('url("images/', 'url("pdf/images/'),
              loader: "css",
            }));
            build.onLoad({ filter: /tracker[\\/]styles\.css$/ }, async ({ path }) => ({
              contents: await tokens(await Bun.file(path).text()),
              loader: "css",
            }));
          },
        },
      ],
      minify,
    }),
  ),
]);
// the whiteboard is a program of its own: React, and parts that load when they are needed
await Bun.build({
  entrypoints: [WHITEBOARD, "src/ui/whiteboard/styles.css"],
  outdir: "dist/whiteboard",
  naming: { entry: "[name].[ext]", chunk: "[name]-[hash].[ext]" },
  target: "browser",
  format: "esm",
  splitting: true,
  conditions: ["production"],
  define: { "process.env.NODE_ENV": '"production"', "process.env.IS_PREACT": '"false"' },
  external: ["*.woff2"],
  plugins: [
    {
      // it would ask a public server for any font it can't find here, and it carries the
      // addresses and key of its own cloud, which this never talks to
      name: "nothing from elsewhere",
      setup(build) {
        build.onLoad({ filter: /@excalidraw[\\/]excalidraw[\\/].*\.js$/ }, async ({ path }) => {
          const code = (await Bun.file(path).text()).replace(
            /(VITE_APP_FIREBASE_CONFIG:)'[^']*'/g,
            "$1'{}'",
          );
          if (!code.includes("https://esm.sh/")) return { contents: code, loader: "js" };
          const local = code.replace(
            /return (\w+)\.push\(new URL\(\w+,\w+\.ASSETS_FALLBACK_URL\)\),\1/,
            "return $1",
          );
          if (local === code) throw new Error("Excalidraw finds its fonts in a new way.");
          return { contents: local.replace("https://esm.sh/", ""), loader: "js" };
        });
      },
    },
  ],
  minify,
});
cpSync("node_modules/@excalidraw/excalidraw/dist/prod/fonts", "dist/whiteboard/fonts", {
  recursive: true,
  // thirteen megabytes of Chinese handwriting; the system's own font stands in
  filter: (file) => !file.endsWith("Xiaolai"),
});

// what pdf.js reads as it goes: letters of old fonts, colours, and decoders for rarer pictures
const reader = "node_modules/pdfjs-dist";
for (const part of ["cmaps", "standard_fonts", "wasm", "iccs"])
  cpSync(`${reader}/${part}`, `dist/pdf/${part}`, {
    recursive: true,
    // scripts inside a PDF never run here, so what would run them stays out
    filter: (file) => !/quickjs|QUICKJS|nowasm/.test(file),
  });
cpSync(`${reader}/legacy/web/images`, "dist/pdf/images", { recursive: true });
copyFileSync(`${reader}/legacy/build/pdf.worker.min.mjs`, "dist/pdf/pdf.worker.min.mjs");

// what Word's page shapes letters with, and fonts as wide as the ones Word itself uses
cpSync("node_modules/@docx-editor.dev/fonts/assets", "dist/word/fonts", { recursive: true });
copyFileSync("node_modules/@docx-editor.dev/core/dist/harfbuzz.wasm", "dist/word/harfbuzz.wasm");

mkdirSync("dist/excel");
copyFileSync("node_modules/@ironcalc/wasm/wasm_bg.wasm", "dist/excel/ironcalc.wasm");

copyFileSync("media/model.bin", "dist/model.bin");

mkdirSync("dist/fonts");
for (const from of ["media/fonts", "node_modules/katex/dist/fonts"])
  for (const font of readdirSync(from).filter((file) => file.endsWith(".woff2")))
    copyFileSync(`${from}/${font}`, `dist/fonts/${font}`);
copyFileSync(
  "media/fonts/archivo-latin-wdth-normal.woff2",
  "dist/whiteboard/fonts/archivo-latin-wdth-normal.woff2",
);

// a few seconds of each animal sitting, for the title bar's panel
mkdirSync("dist/pets");
for (const species of Object.keys(LOOKS) as Species[])
  await Bun.write(`dist/pets/${species}.png`, png(film(species, "sit"), WIDTH));

for (const { outputs } of builds)
  for (const file of outputs)
    console.log(`${file.path.split(/[\\/]/).at(-1)} ${Math.round(file.size / 1024)} kB`);
