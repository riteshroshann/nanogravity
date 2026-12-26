import type { Habit } from "../../shared/types";
import type { Sign } from "./art";
import { lasts, type Pose } from "./rig";

/** what the conversation is doing, as far as a pet can tell, or how you asked it to be */
export type Mood = "idle" | "thinking" | "executing" | "waiting" | "done" | Exclude<Habit, "auto">;

/** one thing to do next */
export interface Act {
  pose: Pose;
  /** how long to hold it; a journey takes as long as it takes */
  ms: number;
  /** where to go, as a share of the way across */
  to?: number;
  sign?: Sign;
}

export interface Memory {
  mood: Mood;
  /** where it stands, from 0 on the left to 1 on the right */
  at: number;
  /** acts so far in this mood */
  turn: number;
  /** how long nothing has happened, in milliseconds */
  quiet: number;
}

export const NAP_AFTER = 45_000;

/** the whole state machine: a mood and a little memory in, the next act out */
export function next({ mood, at, turn, quiet }: Memory, random: () => number): Act {
  const between = (low: number, high: number) => Math.round(low + random() * (high - low));
  const elsewhere = () => {
    const far = 0.15 + random() * 0.35;
    const right = at + far <= 1 && (at - far < 0 || random() < 0.5);
    return right ? at + far : Math.max(0, at - far);
  };
  switch (mood) {
    case "done":
      return { pose: "joy", ms: lasts("joy"), sign: "heart" };
    case "waiting":
      // one call for attention, then patience
      return turn % 6 === 0
        ? { pose: "howl", ms: lasts("howl"), sign: "alert" }
        : { pose: "sit", ms: 4000, sign: "alert" };
    case "thinking":
      return turn % 4 === 3
        ? { pose: "walk", ms: 0, to: elsewhere(), sign: "dots" }
        : { pose: "think", ms: between(2600, 4200), sign: "dots" };
    case "executing": {
      if (turn % 2) return { pose: "stand", ms: between(900, 2600) };
      const across = at < 0.5 ? 0.62 + random() * 0.38 : random() * 0.38;
      return { pose: turn % 4 === 0 ? "run" : "walk", ms: 0, to: across };
    }
    case "idle": {
      if (quiet > NAP_AFTER) return { pose: "sleep", ms: 30_000, sign: "zzz" };
      const roll = random();
      if (roll < 0.4) return { pose: "walk", ms: 0, to: elsewhere() };
      if (roll < 0.7) return { pose: "sit", ms: between(4000, 8000) };
      return { pose: "stand", ms: between(2000, 4500) };
    }
    case "calm":
      return quiet > NAP_AFTER * 4
        ? { pose: "sleep", ms: 30_000, sign: "zzz" }
        : { pose: turn % 5 === 4 ? "think" : "sit", ms: between(6000, 12_000) };
    case "play": {
      const roll = random();
      if (roll < 0.35) return { pose: "joy", ms: lasts("joy") * 2, sign: "heart" };
      if (roll < 0.45) return { pose: "sit", ms: between(1200, 2400) };
      const across = at < 0.5 ? 0.6 + random() * 0.4 : random() * 0.4;
      return { pose: roll < 0.85 ? "run" : "walk", ms: 0, to: across };
    }
    case "sleep":
      return { pose: "sleep", ms: 60_000, sign: "zzz" };
  }
}
