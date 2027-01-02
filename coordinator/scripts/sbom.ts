// writes dist/sbom.cdx.json: every package in bun.lock, and which ones end up in what is installed.
// their licences go into dist/licenses.txt, and one that isn't permissive stops everything
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { PAGES, PAPERS, PROGRAMS, WHITEBOARD } from "./entries";

interface Meta {
  dependencies?: Record<string, string>;
}
const lock = Bun.JSONC.parse(readFileSync("bun.lock", "utf8")) as {
  packages: Record<string, [id: string, registry: string, meta: Meta, integrity: string]>;
};
const { name, version, license } = JSON.parse(readFileSync("package.json", "utf8"));

/** each for where it runs: a page never ships what only Node would load */
const parts = async (entrypoints: string[], target: "node" | "browser") =>
  Object.keys(
    (await Bun.build({ entrypoints, external: ["vscode"], target, metafile: true })).metafile
      ?.inputs ?? {},
  );
const files = [
  ...(await parts(Object.values(PROGRAMS), "node")),
  ...(await parts([...Object.values(PAGES), ...Object.values(PAPERS), WHITEBOARD], "browser")),
];
/** the folder of every package that ends up in a bundle, and one whose colours are copied by hand */
const folders = new Set(
  files.flatMap((file) => file.match(/.*node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0] ?? []),
).add("node_modules/@atlaskit/tokens");

const PERMISSIVE =
  /^(MIT|MIT-0|ISC|Apache-2\.0|BSD-[23]-Clause|0BSD|Unlicense|BlueOak-1\.0\.0|CC0-1\.0|OFL-1\.1|Python-2\.0|Zlib)$/;
/** nothing standard in the licence field, so each was read by hand */
const READ_BY_HAND: Record<string, string> = {
  khroma: "MIT, by its licence file",
  "@docx-editor.dev/fonts": "Apache-2.0, and its fonts OFL-1.1 or the GUST font licence",
  "@anthropic-ai/claude-agent-sdk":
    "Anthropic's terms, https://code.claude.com/docs/en/legal-and-compliance",
};
/** whose names belong on the packages that say MIT and leave the text out */
const HOLDERS: [name: RegExp, holder: string][] = [
  [/^@excalidraw\//, "2020 Excalidraw"],
  [/^@radix-ui\//, "2022 WorkOS"],
  [/^fastdom$/, "2016 Wilson Page"],
  [/^@nodable\//, "Amit Gupta"],
];
const mit = readFileSync("LICENSE", "utf8")
  .replace(/^Copyright .*$/m, "Copyright (c) @")
  .trim();
const licenses = new Map<string, string>();
const texts: string[] = [];
const bare: string[] = [];
for (const at of folders) {
  if (!existsSync(`${at}/package.json`)) continue;
  const its = JSON.parse(readFileSync(`${at}/package.json`, "utf8"));
  const kind = String(its.license?.type ?? its.license ?? its.licenses?.[0]?.type ?? "none");
  licenses.set(its.name, kind);
  // with a choice of licences one good one is enough, and with several all must be
  const choices = kind.replace(/[()]/g, "").split(" OR ");
  if (
    !choices.some((c) => c.split(" AND ").every((l) => PERMISSIVE.test(l))) &&
    !READ_BY_HAND[its.name]
  )
    throw new Error(`${its.name} has the licence ${kind}. Read it before shipping this.`);
  const text = readdirSync(at)
    .filter((file) => /^(licen[cs]e|notice|copying)/i.test(file))
    // some keep several, in a folder
    .flatMap((file) =>
      statSync(`${at}/${file}`).isDirectory()
        ? readdirSync(`${at}/${file}`).map((one) => `${file}/${one}`)
        : file,
    )
    .map((file) => readFileSync(`${at}/${file}`, "utf8").trim());
  const holder = HOLDERS.find(([name]) => name.test(its.name))?.[1];
  if (!text.length && kind === "MIT" && holder) text.push(mit.replace("@", holder));
  if (!text.length) bare.push(`${its.name} (${kind})`);
  const by = its.author?.name ?? its.author ?? "";
  texts.push(
    `${its.name} ${its.version} (${READ_BY_HAND[its.name] ?? kind})${by ? `, by ${by}` : ""}\n\n${text.join("\n\n")}`.trim(),
  );
}
if (bare.length)
  throw new Error(`These ship without the text of their licence: ${bare.join(", ")}`);
await Bun.write("dist/licenses.txt", `${texts.sort().join(`\n\n${"-".repeat(72)}\n\n`)}\n`);

const components = Object.entries(lock.packages).map(([key, [id, , , integrity]]) => {
  const at = id.lastIndexOf("@");
  const [full, release] = [id.slice(0, at), id.slice(at + 1)];
  const [algorithm = "", digest = ""] = (integrity ?? "").split("-");
  return {
    type: "library",
    "bom-ref": key,
    name: full,
    version: release,
    purl: `pkg:npm/${full.replace(/^@/, "%40")}@${release}`,
    ...(licenses.has(full) ? { licenses: [{ expression: licenses.get(full) }] } : {}),
    scope: licenses.has(full) ? "required" : "excluded",
    hashes: algorithm === "sha512" ? [{ alg: "SHA-512", content: hex(digest) }] : [],
  };
});
function hex(base64: string): string {
  return Buffer.from(base64, "base64").toString("hex");
}

await Bun.write(
  "dist/sbom.cdx.json",
  JSON.stringify(
    {
      bomFormat: "CycloneDX",
      specVersion: "1.6",
      version: 1,
      metadata: {
        component: { type: "application", name, version, licenses: [{ license: { id: license } }] },
      },
      components,
    },
    null,
    2,
  ),
);
const required = components.filter((c) => c.scope === "required");
console.log(`${components.length} packages, ${required.length} of them shipped:`);
console.log(required.map((c) => `${c.name} ${c.version}`).join(", "));
if (!required.length) throw new Error("Nothing is marked as shipped, so the list is wrong.");
if (components.some((c) => !c.hashes.length)) throw new Error("A package has no checksum.");
