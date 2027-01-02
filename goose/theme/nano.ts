// Gives Goose the nanogravity look: both themes, the title bar, tabs, explorer, composer, launcher and
// pet (ui/, bundled here). It also lets the backend talk to Fable 5.2 (fable.ts).
// Usage: bun theme/nano.ts <Goose folder> [--restore]   (close that Goose first)
// Goose enforces asar integrity, so every touched file gets fresh hashes and the
// header hash embedded in Goose.exe is restamped. --restore puts the original back.
import { closeSync, openSync } from "node:fs";
import { join } from "node:path";
import { contentOf, type Entry, entryAt, headerHash, integrity, readAsar, stamp, writeAsar } from "./asar";
import { supportFable52 } from "./fable";
import { dark, light, retheme } from "./palette";
import { frameless, MAIN_SNIPPET, PRELOAD_SNIPPET } from "./window";
import { ZOOM_SNIPPET } from "./zoom";

const args = process.argv.slice(2);
const restore = args.includes("--restore");
const gooseDir = args.find((a) => !a.startsWith("--"));
if (!gooseDir) throw new Error("say where Goose is: bun theme/nano.ts <Goose folder>");
const asarPath = join(gooseDir, "resources", "app.asar");
const exePath = join(gooseDir, "Goose.exe");
const cliPath = join(gooseDir, "resources", "bin", "goose.exe"); // the backend the app talks to
// the untouched app.asar of the Goose this was made for; every run starts from it
const stockPath = join(import.meta.dir, "..", "stock", "app.asar");

const read = async (path: string) => Buffer.from(await Bun.file(path).arrayBuffer());
const versionOf = (asar: Buffer) => {
  const { header, data } = readAsar(asar);
  return (JSON.parse(contentOf(data, entryAt(header, "package.json")).toString()) as { version: string }).version;
};

// fail before touching anything if Goose still holds its files
for (const path of [exePath, asarPath, cliPath]) closeSync(openSync(path, "r+"));

const [stock, live] = await Promise.all([read(stockPath), read(asarPath)]);
if (versionOf(stock) !== versionOf(live))
  throw new Error(`this was made for Goose ${versionOf(stock)}, but that folder holds ${versionOf(live)}`);

const exe = await read(exePath);

async function install(asar: Buffer) {
  const cli = await read(cliPath);
  if (supportFable52(cli, !restore)) await Bun.write(cliPath, cli);
  stamp(exe, headerHash(asar));
  await Bun.write(exePath, exe);
  await Bun.write(asarPath, asar);
}

if (restore) {
  await install(stock);
  console.log("Goose is back to stock.");
  process.exit(0);
}

const { header, data } = readAsar(stock);
const rendererDir = ".vite/renderer/main_window";
const textOf = (entry: Entry) => contentOf(data, entry).toString();

// changed files go at the end and their old bytes stay behind, so no other file ever moves
const tail: Buffer[] = [];
let end = data.length;
function append(content: string | Uint8Array): Entry {
  const bytes = Buffer.from(content as Uint8Array);
  const entry: Entry = { size: bytes.length, offset: String(end), integrity: integrity(bytes) };
  tail.push(bytes);
  end += bytes.length;
  return entry;
}
const change = (entry: Entry, edit: (text: string) => string) => Object.assign(entry, append(edit(textOf(entry))));

const indexEntry = entryAt(header, `${rendererDir}/index.html`);
const indexHtml = textOf(indexEntry);
const bundleName = indexHtml.match(/src="\.\/assets\/(index-[\w-]+\.js)"/)?.[1];
if (!bundleName) throw new Error("main bundle not found in index.html");
change(entryAt(header, `${rendererDir}/assets/${bundleName}`), (js) => retheme(retheme(js, "fW", light), "pW", dark));

const built = await Bun.build({
  entrypoints: [join(import.meta.dir, "ui", "main.tsx")],
  target: "browser",
  format: "iife",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  loader: { ".css": "text" },
});
const ui = built.outputs[0];
if (!built.success || !ui) throw new AggregateError(built.logs, "the interface did not build");
const assets = entryAt(header, `${rendererDir}/assets`);
if (!assets.files) throw new Error("assets folder missing in app.asar");
assets.files["nano.js"] = append(new Uint8Array(await ui.arrayBuffer()));
// it goes ahead of Goose's bundle so the mode picker can tap the backend socket as it opens
const moduleTag = '<script type="module"';
if (!indexHtml.includes(moduleTag)) throw new Error("module script tag not found in index.html");
change(indexEntry, (html) => html.replace(moduleTag, `<script src="./assets/nano.js"></script>\n    ${moduleTag}`));

change(entryAt(header, ".vite/build/main.js"), (js) => frameless(js) + ZOOM_SNIPPET + MAIN_SNIPPET);
change(entryAt(header, ".vite/build/preload.js"), (js) => js + PRELOAD_SNIPPET);

await install(writeAsar(header, Buffer.concat([data, ...tail])));
console.log("Goose restyled. Start it from its shortcut.");
