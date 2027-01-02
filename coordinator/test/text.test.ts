import { expect, test } from "bun:test";
import { difference, read, write } from "../src/ui/text/words";

const bytes = (text: string) => new TextEncoder().encode(text);

test("a text goes back the way it was written down", () => {
  const wide = new Uint8Array([0xff, 0xfe, 0x61, 0, 0x0d, 0, 0x0a, 0, 0x3d, 0xd8, 0x00, 0xde]);
  for (const file of [
    bytes(""),
    bytes("one\ntwo\n"),
    bytes("one\r\ntwo\r\n"),
    bytes("\uFEFFnamaste नमस्ते\r\n"),
    wide,
  ]) {
    const { text, hand } = read(file);
    expect(text).not.toContain("\r");
    expect(text).not.toContain("\uFEFF");
    expect(write(text, hand)).toEqual(file);
  }
});

test("what isn't text is turned down, not shown as noise", () => {
  expect(() => read(new Uint8Array([0x89, 0x50, 0xe9, 0x28]))).toThrow("isn't written");
  expect(() => read(new Uint8Array([0x61, 0, 0x62]))).toThrow("isn't a text");
});

test("only the stretch that differs is replaced", () => {
  for (const [was, is] of [
    ["one two three", "one 2 three"],
    ["aaa", "aaaa"],
    ["aaaa", "aaa"],
    ["", "new"],
    ["old", ""],
    ["same", "same"],
  ] as const) {
    const { from, to, insert } = difference(was, is);
    expect(was.slice(0, from) + insert + was.slice(to)).toBe(is);
  }
  expect(difference("one two three", "one 2 three")).toEqual({ from: 4, to: 7, insert: "2" });
});
