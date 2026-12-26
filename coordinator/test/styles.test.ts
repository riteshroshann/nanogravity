import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Glob } from "bun";

const read = (file: string): string => readFileSync(file, "utf8");
const files = (pattern: string): string[] =>
  [...new Glob(pattern).scanSync("src/ui")].map((f) => `src/ui/${f.replaceAll("\\", "/")}`);

/** the classes a sheet gives a look of their own, wherever they are used */
const owned = (sheet: string): Set<string> =>
  new Set(
    [
      ...read(sheet)
        .replace(/\/\*.*?\*\//gs, "")
        .matchAll(/([^{}]+)\{/g),
    ]
      .flatMap((m) => (m[1] ?? "").split(","))
      .flatMap((selector) => /^\s*\.([\w-]+)\s*$/.exec(selector)?.[1] ?? []),
  );

/** the classes these parts ask for; a word in a template counts too */
const used = (pattern: string): Set<string> =>
  new Set(
    files(pattern)
      .flatMap((f) => [...read(f).matchAll(/class(?:=|:\s*)(?:"([^"]*)"|\{(`[^`]*`|[^}]*)\})/g)])
      .flatMap((m) =>
        m[1] === undefined
          ? [...(m[2] ?? "").matchAll(/["`]([^"`$]*)/g)].map((q) => q[1] ?? "")
          : [m[1]],
      )
      .flatMap((words) => words.split(/\s+/))
      .filter(Boolean),
  );

// one page is built from three sheets. What they mean to share is listed here; a name that turns up
// in two of them by accident once drew every menu in the tracker as a grid of pets
const COMMON =
  "button clip empty icon icon-button menu-item muted popover scroller search segments small spacer tab text-button toast unseen";
const PAGE = "memory memory-header memory-search memory-tabs";
// Artifacts draws a past conversation the way the chat did
const CHAT =
  "bubble chip-line content divider rename thread-chip tool tool-list tools user-message wave";

test("no part wears a class that another part's sheet owns", () => {
  const base = owned("src/ui/styles.css");
  const artifacts = owned("src/ui/artifacts/styles.css");
  const tracker = owned("src/ui/tracker/styles.css");
  const clash = (wears: Set<string>, sheets: Set<string>[], meant: string) =>
    [...wears].filter((c) => sheets.some((s) => s.has(c)) && !meant.split(" ").includes(c)).sort();

  expect(clash(used("tracker/*.tsx"), [base, artifacts], `${COMMON} ${PAGE}`)).toEqual([]);
  expect(clash(used("artifacts/*.tsx"), [base, tracker], `${COMMON} ${CHAT}`)).toEqual([]);
  expect(clash(used("*.tsx"), [artifacts, tracker], COMMON)).toEqual([]);
  expect([...tracker].filter((c) => base.has(c) || artifacts.has(c))).toEqual([]);
});
