// writes dist/sbom.cdx.json: every package in bun.lock, and which ones end up in what is installed
import { readFileSync } from "node:fs";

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
