import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ProjectStore } from "../src/engine/store";

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "store-"));

test("a live window keeps its project; a dead one gives it up", () => {
  const dir = temp();
  const store = new ProjectStore(dir);
  const lock = path.join(dir, "window.lock");
  fs.writeFileSync(lock, String(process.ppid));
  expect(store.lock()).toBe(false);
  fs.writeFileSync(lock, "999999");
  expect(store.lock()).toBe(true);
  store.unlock();
  expect(fs.existsSync(lock)).toBe(false);
});

test("uploads can't escape their folder", () => {
  const store = new ProjectStore(temp());
  const file = store.saveUpload("../../evil name.png", Buffer.from("x"));
  expect(path.dirname(path.dirname(file))).toBe(store.uploads);
  expect(path.basename(file)).toBe("evil-name.png");
});
