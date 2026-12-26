import { copyFileSync, mkdirSync, rmSync } from "node:fs";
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
  Bun.build({ entrypoints: ["src/ui/styles.css"], outdir: "dist", naming: "ui.css", minify }),
]);
copyFileSync("media/model.bin", "dist/model.bin");

// a few seconds of each animal sitting, for the title bar's panel
mkdirSync("dist/pets");
for (const species of Object.keys(LOOKS) as Species[])
  await Bun.write(`dist/pets/${species}.png`, png(film(species, "sit").flat(), WIDTH));

for (const { outputs } of builds)
  for (const file of outputs)
    console.log(`${file.path.split(/[\\/]/).at(-1)} ${Math.round(file.size / 1024)} kB`);
