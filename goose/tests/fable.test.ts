import { expect, test } from "bun:test";
import { supportFable52 } from "../theme/fable";

const list = (minor: number) => `..claude-opus-5claude-fable-5.${minor}claude-haiku-5.5-fable-5..`;

test("the swap trades fable 5.1 for 5.2 and back, at the same length", () => {
  const cli = Buffer.from(list(1));
  expect(supportFable52(cli, true)).toBe(true);
  expect(cli.toString()).toBe(list(2));
  expect(supportFable52(cli, true)).toBe(false); // second run leaves it alone
  expect(supportFable52(cli, false)).toBe(true);
  expect(cli.toString()).toBe(list(1));
});

test("a goose that already lists fable 5.2 is left alone", () => {
  const cli = Buffer.from(`${list(1)}claude-fable-5.2`);
  const before = cli.toString();
  expect(supportFable52(cli, true)).toBe(false);
  expect(cli.toString()).toBe(before);
});

test("an unknown binary is left alone", () => {
  expect(supportFable52(Buffer.from("nothing to see"), true)).toBe(false);
});
