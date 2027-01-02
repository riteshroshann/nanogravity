import { afterAll, beforeAll, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chores, recipes } from "../src/engine/chores";
import { branchBack, branchOut, worktrees } from "../src/engine/git";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "chores-"));
const repo = path.join(root, "kite");
const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
};
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@b.c", ...args], {
    cwd,
    stdio: "pipe",
  });
beforeAll(() => {
  write(
    "package.json",
    JSON.stringify({ scripts: { lint: "biome", test: "bun test", "x; rm -rf /": "no", bad: 3 } }),
  );
  write("bun.lock", "");
  write("app/justfile", "# Put it together\nbuild: clean\n    echo\n");
  write("node_modules/a/package.json", JSON.stringify({ scripts: { evil: "no" } }));
  write("Makefile", "CC := gcc\nall: a.o\n\tcc\n.PHONY: all\n");
  git(repo, "init", "-q", "-b", "main");
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "first");
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

test("recipes that need nothing more are the ones to offer", () => {
  const just = `set shell := ["bash"]
x := "1"
default: check

# Everything that must pass
check: build
    echo
test *args:
    echo
memory folder: build
    echo
@quiet way="fast":
    echo
# Not for people
[private]
hidden:
    echo
_also:
    echo`;
  expect(recipes(just)).toEqual([
    { name: "default", about: "" },
    { name: "check", about: "Everything that must pass" },
    { name: "test", about: "" },
    { name: "quiet", about: "" },
  ]);
});

test("a project says what it can do, and a name can't carry a command along", async () => {
  const all = await chores(repo);
  expect(all.map(({ where, command, args }) => [where, command, ...args].join(" "))).toEqual([
    " bun run test",
    " bun run lint",
    " make all",
    "app just build",
  ]);
  expect(all.at(-1)).toMatchObject({ about: "Put it together", cwd: path.join(repo, "app") });
  expect(await chores(path.join(root, "nowhere"))).toEqual([]);
});

test("a branch gets a folder, and putting it away never loses work", async () => {
  const at = await branchOut(repo, "fix/string");
  expect(path.basename(at)).toBe("kite--fix-string");
  const [main, mine] = await worktrees(repo);
  if (!main || !mine) throw new Error("no worktrees");
  expect([main.branch, mine.branch]).toEqual(["main", "fix/string"]);

  fs.writeFileSync(path.join(at, "new.txt"), "work");
  expect(await branchBack(mine, main.path)).toBe("kept");
  expect(fs.existsSync(path.join(at, "new.txt"))).toBe(true);

  git(at, "add", ".");
  git(at, "commit", "-qm", "work");
  expect(await branchBack(mine, main.path)).toBe("branch");
  expect(git(repo, "branch", "--list", "fix/string").toString()).toContain("fix/string");

  const other = await branchOut(repo, "merged");
  const its = (await worktrees(repo)).find((w) => w.branch === "merged");
  if (!its) throw new Error("no worktree");
  expect(await branchBack(its, main.path)).toBe("gone");
  expect(fs.existsSync(other)).toBe(false);
});
