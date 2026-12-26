// writes dist/sbom.cdx.json: every package in bun.lock, and which ones end up in what is installed.
// their licences go into dist/licenses.txt, and one that isn't permissive stops everything
import { existsSync, readdirSync, readFileSync } from "node:fs";

interface Meta {
  dependencies?: Record<string, string>;
}
const lock = Bun.JSONC.parse(readFileSync("bun.lock", "utf8")) as {
  packages: Record<string, [id: string, registry: string, meta: Meta, integrity: string]>;
};
const { name, version, license } = JSON.parse(readFileSync("package.json", "utf8"));

const { metafile } = await Bun.build({
  entrypoints: [
    "src/extension/main.ts",
    "src/artifacts/worker.ts",
    "src/artifacts/mcp.ts",
    "src/ui/main.tsx",
    "src/ui/artifacts/main.tsx",
    "src/ui/tracker/main.tsx",
    "src/ui/whiteboard/main.tsx",
  ],
  external: ["vscode"],
  target: "node",
  metafile: true,
});
const shipped = new Set(
  Object.keys(metafile?.inputs ?? {}).flatMap(
    (file) => file.match(/.*node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1] ?? [],
  ),
);

// its colours are copied into the styles, which a bundler can't see
shipped.add("@atlaskit/tokens");

const PERMISSIVE =
  /^(MIT|MIT-0|ISC|Apache-2\.0|BSD-[23]-Clause|0BSD|Unlicense|BlueOak-1\.0\.0|CC0-1\.0|OFL-1\.1|Python-2\.0|Zlib)$/;
/** nothing standard in the licence field, so each was read by hand */
const READ_BY_HAND: Record<string, string> = {
  khroma: "MIT, by its licence file",
  "@anthropic-ai/claude-agent-sdk":
    "Anthropic's terms, https://code.claude.com/docs/en/legal-and-compliance",
};
const licenses = new Map<string, string>();
const texts: string[] = [];
for (const at of new Set(
  Object.keys(metafile?.inputs ?? {}).flatMap(
    (file) => file.match(/.*node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0] ?? [],
  ),
).add("node_modules/@atlaskit/tokens")) {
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
    .map((file) => readFileSync(`${at}/${file}`, "utf8").trim());
  const by = its.author?.name ?? its.author ?? "";
  texts.push(
    `${its.name} ${its.version} (${READ_BY_HAND[its.name] ?? kind})${by ? `, by ${by}` : ""}\n\n${text.join("\n\n")}`.trim(),
  );
}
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
    scope: shipped.has(full) ? "required" : "excluded",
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
