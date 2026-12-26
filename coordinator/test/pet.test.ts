import { expect, test } from "bun:test";
import { SHEETS } from "../chat-pet/hooks/frames";
import { placeAt, scene } from "../chat-pet/hooks/scene";
import { film, HEIGHT, LOOKS, type Pose, type Species, WIDTH } from "../src/ui/pet/art";
import { type Mood, NAP_AFTER, next } from "../src/ui/pet/brain";
import { png } from "../src/ui/pet/png";
import { between, CLIPS } from "../src/ui/pet/rig";
import { pared } from "../src/ui/pet/sheets";

const species = Object.keys(LOOKS) as Species[];
const poses = Object.keys(CLIPS) as Pose[];

test.each(species)("every frame of the %s fits its box, clear of the sides", (kind) => {
  for (const pose of poses)
    for (const [n, frame] of film(kind, pose).entries()) {
      const where = `${pose} ${n}`;
      expect(frame.length).toBe(WIDTH * HEIGHT);
      const drawn = frame.reduce((sum, color) => sum + (color ? 1 : 0), 0);
      expect(drawn, where).toBeGreaterThan(500);
      const edge = frame.findIndex(
        (color, i) => color && (i < WIDTH || i % WIDTH === 0 || i % WIDTH === WIDTH - 1),
      );
      expect(edge, where).toBe(-1);
    }
});

test("a paw on the ground stays on the spot while the body moves on", () => {
  for (const [pose, stride] of [
    ["walk", 27],
    ["run", 86],
  ] as const) {
    const { frames, pose: at } = CLIPS[pose];
    for (let paw = 0; paw < 4; paw++)
      for (let n = 1; n < frames; n++) {
        const [was, is] = [at((n - 1) / frames), at(n / frames)].map((rig) => rig.paws[paw]);
        if (!was || !is || was[2] !== 0 || is[2] !== 0) continue;
        expect(is[0] - was[0]).toBeCloseTo(-stride / frames, 5);
      }
  }
});

test("it sits and lies down step by step, and gets up the same way", () => {
  expect(between("walk", "sleep").map((m) => m.pose)).toEqual(["off", "settle", "rest"]);
  expect(between("sleep", "run")).toEqual([
    { pose: "rest", backwards: true },
    { pose: "settle", backwards: true },
    { pose: "dash", backwards: false },
  ]);
  expect(between("sit", "think")).toEqual([]);
});

test("each mood looks different, and nobody walks off the edge", () => {
  const usual: Record<Mood, Pose[]> = {
    idle: ["walk", "sit", "stand"],
    thinking: ["think", "walk"],
    executing: ["run", "walk", "stand"],
    waiting: ["howl", "sit"],
    done: ["joy"],
    calm: ["sit", "think"],
    play: ["joy", "run", "walk", "sit"],
    sleep: ["sleep"],
  };
  for (const mood of Object.keys(usual) as Mood[])
    for (let i = 0; i < 400; i++) {
      const act = next({ mood, at: Math.random(), turn: i, quiet: 0 }, Math.random);
      expect(usual[mood]).toContain(act.pose);
      if (act.to === undefined) expect(act.ms).toBeGreaterThan(500);
      else expect(act.to >= 0 && act.to <= 1).toBe(true);
    }
});

test("it calls once when something needs you, then waits quietly", () => {
  const acts = [0, 1, 2, 3, 4, 5].map((turn) =>
    next({ mood: "waiting", at: 0.5, turn, quiet: 0 }, Math.random),
  );
  expect(acts.filter((a) => a.pose === "howl").length).toBe(1);
  expect(acts.every((a) => a.sign === "alert")).toBe(true);
});

test("it naps when nothing happens for a while", () => {
  const act = next({ mood: "idle", at: 0.5, turn: 9, quiet: NAP_AFTER + 1 }, Math.random);
  expect(act.pose).toBe("sleep");
});

const moods: Mood[] = ["idle", "thinking", "executing", "waiting", "done", "calm", "play", "sleep"];

test("the chat takes every scene, and the next one starts where the last one was", () => {
  for (const mood of moods)
    for (const from of [0, 0.08, 0.5, 1]) {
      for (const animal of species) {
        const source = scene(animal, mood, from, 1);
        // Claude Code refuses anything longer
        expect(source.length, `${animal} ${mood}`).toBeLessThan(131_072);
        expect(source.replace(/base64,[^"]+/g, "")).not.toMatch(/NaN|undefined|Infinity/);
      }
      for (const elapsed of [0, 777, 9_000, 61_234, 500_000]) {
        const place = placeAt(mood, from, -1, elapsed);
        expect(place.from >= 0 && place.from <= 1).toBe(true);
      }
    }
});

test.each(species)("the chat's %s is the one drawn here", (kind) => {
  for (const pose of ["turn", "rest", "run"] as const)
    expect(SHEETS[kind][pose]).toBe(
      png(film(kind, pose, pared(pose).frames).flat(), WIDTH).toString("base64"),
    );
});
