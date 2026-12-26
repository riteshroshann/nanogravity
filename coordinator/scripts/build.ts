import { copyFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { film, LOOKS, type Species, WIDTH } from "../src/ui/pet/art";
import { png } from "../src/ui/pet/png";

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
const script = (entry: string, name: string) =>
  Bun.build({
    entrypoints: [entry],
    outdir: "dist",
    naming: name,
    target: "browser",
    format: "iife",
    minify,
  });

const builds = await Promise.all([
  program("src/extension/main.ts", "extension.js"),
  program("src/artifacts/worker.ts", "memory.js"),
  program("src/artifacts/mcp.ts", "mcp.js"),
  script("src/ui/main.tsx", "ui.js"),
  script("src/ui/artifacts/main.tsx", "artifacts.js"),
  Bun.build({
    entrypoints: ["src/ui/styles.css"],
    outdir: "dist",
    naming: "ui.css",
    external: ["*.woff2"],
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
        },
      },
    ],
    minify,
  }),
]);
copyFileSync("media/model.bin", "dist/model.bin");

mkdirSync("dist/fonts");
for (const from of ["media/fonts", "node_modules/katex/dist/fonts"])
  for (const font of readdirSync(from).filter((file) => file.endsWith(".woff2")))
    copyFileSync(`${from}/${font}`, `dist/fonts/${font}`);

// a few seconds of each animal sitting, for the title bar's panel
mkdirSync("dist/pets");
for (const species of Object.keys(LOOKS) as Species[])
  await Bun.write(`dist/pets/${species}.png`, png(film(species, "sit"), WIDTH));

for (const { outputs } of builds)
  for (const file of outputs)
    console.log(`${file.path.split(/[\\/]/).at(-1)} ${Math.round(file.size / 1024)} kB`);
