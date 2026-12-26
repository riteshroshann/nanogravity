import { expect, test } from "bun:test";
import { advance, mend } from "../src/ui/stream";

test("text is revealed in whole words and always finishes", () => {
  const text = "The six repos are built, pushed and green on every check we have.";
  let shown = 0;
  let ticks = 0;
  while (shown < text.length) {
    const next = advance(text, shown, true);
    expect(next).toBeGreaterThan(shown);
    expect(next === text.length || /\s/.test(text[next] ?? "")).toBe(true);
    shown = next;
    expect(++ticks).toBeLessThan(40);
  }
});

test("a word still being written waits for the rest of it", () => {
  expect(advance("Hello wor", 5, false)).toBe(5);
  expect(advance("Hello wor", 5, true)).toBe(9);
});

test("a long burst catches up within a second", () => {
  const text = "word ".repeat(2000);
  let shown = 0;
  let ticks = 0;
  while (shown < text.length - 60) {
    shown = advance(text, shown, false);
    ticks++;
  }
  expect(ticks).toBeLessThan(32);
});

test("half-written marks never show as symbols", () => {
  expect(mend("Which **probe sho")).toBe("Which **probe sho**");
  expect(mend("Which **")).toBe("Which ");
  expect(mend("Open `src/ma")).toBe("Open `src/ma`");
  expect(mend("Open `")).toBe("Open ");
  expect(mend("See [the notes](https://exa")).toBe("See the notes");
  expect(mend("See [the no")).toBe("See the no");
  expect(mend("**Done.** All `green`")).toBe("**Done.** All `green`");
  expect(mend("```ts\nconst a = `x")).toBe("```ts\nconst a = `x");
});
