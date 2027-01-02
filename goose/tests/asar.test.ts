import { expect, test } from "bun:test";
import { contentOf, type Entry, entryAt, headerHash, integrity, readAsar, sha, stamp, writeAsar } from "../theme/asar";

const file = (content: Buffer, offset: number): Entry => ({
  size: content.length,
  offset: String(offset),
  integrity: integrity(content),
});

test("an asar survives a write and read", () => {
  const a = Buffer.from("<html></html>");
  const b = Buffer.from("console.log(1)");
  const header: Entry = { files: { "index.html": file(a, 0), assets: { files: { "main.js": file(b, a.length) } } } };
  const asar = writeAsar(header, Buffer.concat([a, b]));

  const back = readAsar(asar);
  expect(back.header).toEqual(header);
  expect(contentOf(back.data, entryAt(back.header, "assets/main.js")).toString()).toBe("console.log(1)");
  expect(headerHash(asar)).toBe(sha(JSON.stringify(header)));
});

test("integrity hashes the content and its blocks", () => {
  const content = Buffer.from("glacier");
  expect(integrity(content)).toEqual({
    algorithm: "SHA256",
    hash: sha(content),
    blockSize: 4 * 1024 * 1024,
    blocks: [sha(content)],
  });
});

test("a missing path names itself", () => {
  expect(() => entryAt({ files: {} }, "nope/file.js")).toThrow("nope/file.js not found");
});

test("stamp overwrites only the hash in the exe record", () => {
  const record = String.raw`[{"file":"resources\\app.asar","alg":"SHA256","value":"`;
  const exe = Buffer.from(`MZ..${record}${"0".repeat(64)}"}]..tail`);
  stamp(exe, "f".repeat(64));
  expect(exe.toString()).toBe(`MZ..${record}${"f".repeat(64)}"}]..tail`);
  expect(() => stamp(Buffer.from("no record here"), "f".repeat(64))).toThrow("integrity record not found");
});
