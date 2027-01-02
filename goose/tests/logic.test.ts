import { expect, test } from "bun:test";
import { baseName, contextShare, markOf, marks, neighbour, openTab, rank, rows, splitTool } from "../theme/ui/logic";

test("git's answer colours files and the folders above them", () => {
  const found = marks([" M src/ui/a.ts", "?? new/", "!! dist/", " M other/x"], "");
  expect(found.get("src/ui/a.ts")).toBe("changed");
  expect(found.get("src")).toBe("changed");
  expect(found.get("new")).toBe("new");
  expect(markOf(found, "dist/deep/file.js")).toBe("ignored");
  expect(markOf(found, "src/other.ts")).toBeUndefined();
});

test("in a folder below the repository's root, paths are relative to that folder", () => {
  const found = marks([" M app/src/a.ts", " M outside.ts"], "app/");
  expect([...found.keys()].sort()).toEqual(["src", "src/a.ts"]);
});

test("the tree shows what is inside open folders only", () => {
  const listing = {
    "": [
      { name: "src", dir: true },
      { name: "a.md", dir: false },
    ],
    src: [{ name: "b.ts", dir: false }],
  };
  expect(rows(listing, new Set()).map((r) => r.path)).toEqual(["src", "a.md"]);
  expect(rows(listing, new Set(["src"])).map((r) => [r.path, r.depth])).toEqual([
    ["src", 0],
    ["src/b.ts", 1],
    ["a.md", 0],
  ]);
});

test("a chat opens one tab, and closing it goes to its neighbour", () => {
  const tabs = openTab(openTab(openTab([], "a", "A"), "b", "B"), "a", "again");
  expect(tabs.map((t) => t.title)).toEqual(["A", "B"]);
  expect(neighbour(tabs, "a")).toContain("=b");
  expect(neighbour(tabs, "b")).toContain("=a");
  expect(neighbour(openTab([], "a", "A"), "a")).toBe("/");
});

test("quick open wants every word and puts names first", () => {
  const hit = (name: string, detail: string) => ({ key: name, icon: "file" as const, name, detail, run: () => {} });
  const all = [hit("x.ts", "main"), hit("domain.ts", "src"), hit("main.ts", "src")];
  expect(rank(all, "main").map((h) => h.name)).toEqual(["main.ts", "domain.ts", "x.ts"]);
  expect(rank(all, "main src").map((h) => h.name)).toEqual(["main.ts", "domain.ts"]);
  expect(rank(all, "nope")).toEqual([]);
});

test("the stylesheet has no :has(), which makes long chats crawl", async () => {
  expect(await Bun.file(`${import.meta.dir}/../theme/ui/style.css`).text()).not.toContain(":has(");
});

test("labels and numbers from goose's own text", () => {
  expect(splitTool("Shell command: git log: all")).toEqual(["Shell", "git log: all"]);
  expect(splitTool("Listing files")).toEqual(["Listing files", ""]);
  expect(contextShare("23k / 1M")).toBe(2.3);
  expect(contextShare("0 / 0")).toBe(0);
  expect(baseName("C:\\Users\\me\\app\\")).toBe("app");
});
