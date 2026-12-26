import type { EngineInterface, Register } from "claude-code";
import { atom, read, update } from "claude-code";

import type { Mood, Pet, Scene } from "../types";
import { ANIMALS, type Animal } from "./frames";
import { height, hop, placeAt, scene, width } from "./scene";

const HOME: Scene = { mood: "idle", from: 0.08, facing: 1, since: 0 };
const now = atom({ plugin: "companion", key: "scene" } as const, HOME);
const chosen = atom(
  { plugin: "companion", key: "pet" } as const,
  { animal: "none", habit: "auto" } as Pet,
);

const isAnimal = (name: string): name is Animal => Object.hasOwn(ANIMALS, name);

/** these wait for a person, whatever the permission mode */
const ASKS = new Set(["AskUserQuestion", "ExitPlanMode"]);

const SAYS: Record<Mood, string> = {
  idle: "resting",
  thinking: "thinking along",
  executing: "running",
  waiting: "howling for you",
  done: "pleased",
  calm: "watching",
  play: "playing",
  sleep: "asleep",
};

let timer: { cancel: () => void } | undefined;
let open = 0;
/** what the conversation is doing, even while the pet does something else */
let work: Mood = "idle";

const show = async ($: EngineInterface, mood: Mood) => {
  const time = await $.clock.now();
  await update($, now, (was) =>
    was.mood === mood
      ? was
      : { mood, ...placeAt(was.mood, was.from, was.facing, time - was.since), since: time },
  );
};

const feel = async ($: EngineInterface, mood: Mood) => {
  timer?.cancel();
  timer = undefined;
  work = mood;
  const { habit } = await read($, chosen);
  await show($, habit === "auto" ? mood : habit);
};

/** a plugin loads in every Claude app on the machine; this animal lives in Antigravity's chat only */
const isHome = async ($: EngineInterface) =>
  (await $.env.get("CLAUDE_CODE_ENTRYPOINT")) === "claude-vscode" &&
  /antigravity/i.test((await $.env.get("VSCODE_CODE_CACHE_PATH")) ?? "");

/** the choice is a small file the Coordinator extension keeps; without it, the white wolf stays */
const follow = async ($: EngineInterface) => {
  const home = (await $.env.get("USERPROFILE")) ?? (await $.env.get("HOME"));
  const text = await $.fs.read(`${home}/.coordinator/pet.json`).catch(() => "");
  let pet: Partial<Pet> = {};
  try {
    pet = JSON.parse(text) ?? {};
  } catch {
    return;
  }
  const { animal = "snow", habit = "auto" } = pet;
  if (!isAnimal(animal) && animal !== "none") return;
  const was = await read($, chosen);
  if (was.animal === animal && was.habit === habit) return;
  await update($, chosen, () => ({ animal, habit }));
  await show($, habit === "auto" ? work : habit);
};

/** a mood that only comes if nothing else happens first */
const soon = ($: EngineInterface, mood: Mood, ms: number) => {
  timer?.cancel();
  timer = $.clock.after(ms, () => feel($, mood));
};

export const register: Register = (on) => {
  on("session.start", async ($, e, next) => {
    const home = await isHome($);
    await update($, chosen, () => ({ animal: home ? "snow" : "none", habit: "auto" }));
    if (!home) return next(e);
    await follow($);
    await feel($, "idle");
    $.clock.every(1500, () => follow($));
    return next(e);
  });

  on("turn.start", async ($, e, next) => {
    if (!e.agentId) {
      open = 0;
      await feel($, "thinking");
    }
    return next(e);
  });

  on("tool.call", async ($, e, next) => {
    if (e.agentId) return next(e);
    open += 1;
    await feel($, ASKS.has(e.tool) ? "waiting" : "executing");
    try {
      return await next(e);
    } finally {
      open = Math.max(0, open - 1);
      // calls follow each other closely; it only sits back down once they stop
      if (open === 0) soon($, "thinking", 1500);
    }
  });

  // a check that ends in a question nobody answers at once is waiting for you
  on("tool.check", async ($, e, next) => {
    const verdict = await next(e);
    if (verdict.decision === "ask" && e.tool_use_id && !e.agentId) soon($, "waiting", 2500);
    return verdict;
  });

  on("tool.run", async ($, e, next) => {
    if (!e.agentId && !ASKS.has(e.tool)) await feel($, "executing");
    return next(e);
  });

  on("turn.complete", async ($, e, next) => {
    if (!e.agentId) {
      open = 0;
      await feel($, e.reason === "answer" ? "done" : "idle");
      if (e.reason === "answer") soon($, "idle", hop + 200);
    }
    return next(e);
  });

  on("ui.render", { component: "AbovePrompt" }, async ($, e, next) => {
    // the terminal has no pictures, and a survey needs the room
    if (e.surface === "terminal" || e.props.hasSurvey || e.props.isCollapsed) return next(e);
    const { animal } = await read($, chosen);
    if (!isAnimal(animal)) return next(e);
    const { mood, from, facing } = await read($, now);
    const { Box, Svg } = $.ui.resolve(e);
    return (
      <Box>
        <Svg
          source={scene(animal, mood, from, facing)}
          alt={`Your companion, ${ANIMALS[animal]}, ${SAYS[mood]}`}
          width={width}
          height={height}
        />
      </Box>
    );
  });
};
