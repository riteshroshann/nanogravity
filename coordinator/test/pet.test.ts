import { expect, test } from "bun:test";
import { SHEETS } from "../chat-pet/hooks/frames";
import { placeAt, scene } from "../chat-pet/hooks/scene";
import manifest from "../package.json";
import { COMPANIONS } from "../src/shared/types";
import {
  CLIPS,
  draw,
  film,
  HEIGHT,
  LOOKS,
  type Pose,
  type Species,
  WIDTH,
} from "../src/ui/pet/art";
import { type Mood, NAP_AFTER, next } from "../src/ui/pet/brain";
import { png } from "../src/ui/pet/png";

const species = Object.keys(LOOKS) as Species[];
const poses = Object.keys(CLIPS) as Pose[];

test.each(species)("every frame of the %s fits its box and uses known colours", (kind) => {
  for (const pose of poses) {
    const frames = draw(kind, pose);
    expect(frames.length).toBe(CLIPS[pose].frames);
    for (const frame of frames) {
      expect(frame.length).toBe(HEIGHT);
      for (const row of frame) {
        expect(row.length).toBe(WIDTH);
        // only the outline may touch the sides
        expect(".O").toContain(row[0] ?? "");
        expect(".O").toContain(row.at(-1) ?? "");
        for (const pixel of row) expect(pixel === "." || pixel in LOOKS[kind].palette).toBe(true);
      }
      // or the next frame would show a line of this one above its head
      expect(frame.at(-1)?.every((pixel) => pixel === ".")).toBe(true);
    }
  }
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
  for (const pose of poses)
    expect(SHEETS[kind][pose]).toBe(png(film(kind, pose), WIDTH).toString("base64"));
});

test("the title bar has a key for everyone, in the order they are shown", () => {
  const keys = manifest.contributes.keybindings.flatMap((k) =>
    k.command === "coordinator.pet" && k.args && "animal" in k.args ? [k] : [],
  );
  expect(keys.map((k) => k.args?.animal)).toEqual(COMPANIONS);
  expect(new Set(keys.map((k) => k.key)).size).toBe(COMPANIONS.length);
});
