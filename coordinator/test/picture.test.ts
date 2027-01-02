import { expect, test } from "bun:test";
import { fitting, glide, reach, resist, spring, unresist } from "../src/ui/picture/physics";

const run = (step: (now: { at: number; speed: number }) => { at: number; speed: number }) => {
  let now = { at: 0, speed: 0 };
  const path = [now];
  for (let i = 0; i < 300; i++) {
    now = step(now);
    path.push(now);
  }
  return path;
};

test("a spring arrives without passing its end, at any frame rate", () => {
  for (const dt of [1 / 30, 1 / 60, 1 / 240]) {
    const path = run((now) => spring(now, 100, dt, 0.28));
    expect(Math.max(...path.map((p) => p.at))).toBeLessThanOrEqual(100.0001);
    expect(spring({ at: 0, speed: 0 }, 100, 2, 0.28).at).toBeCloseTo(100, 3);
  }
});

test("a throw stops inside the edges, and one past them comes back to rest on the edge", () => {
  const end = (at: number, speed: number) => {
    let now = { at, speed };
    for (let i = 0; i < 600; i++) now = glide(now, 200, 1 / 60, 4);
    return now;
  };
  expect(end(0, 400).at).toBeCloseTo(100, -1);
  expect(end(0, 9000)).toEqual({ at: 200, speed: 0 });
  expect(end(-350, 0)).toEqual({ at: -200, speed: 0 });
});

test("an edge gives less and less, and a hand that takes hold past it feels no jump", () => {
  expect(resist(150, 200, 500)).toBe(150);
  expect(resist(100_000, 200, 500)).toBeLessThan(700);
  for (const pull of [-900, -201, 0, 230, 600])
    expect(unresist(resist(pull, 200, 500), 200, 500)).toBeCloseTo(pull, 6);
});

test("a picture fits with air around it, is never blown up, and survives a pane of no size", () => {
  expect(fitting([1000, 500], [548, 600], 24)).toBe(0.5);
  expect(fitting([16, 16], [548, 600], 24)).toBe(1);
  expect(fitting([1000, 500], [0, 0], 24)).toBeGreaterThan(0);
  expect(reach(1000, 0.5, 548)).toBe(0);
  expect(reach(1000, 1, 500)).toBe(250);
});
