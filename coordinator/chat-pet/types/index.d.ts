import type { Animal } from "../hooks/frames";

export type Mood =
  "idle" | "thinking" | "executing" | "waiting" | "done" | "calm" | "play" | "sleep";

/** what it is doing, where it started from (0 to 1 across) and facing, and since when */
export type Scene = { mood: Mood; from: number; facing: 1 | -1; since: number };

/** who it is and what you asked of it, chosen in the title bar or in Coordinator */
export type Pet = {
  animal: Animal | "none";
  habit: "auto" | "calm" | "play" | "sleep";
};

declare module "claude-code" {
  interface PluginState {
    companion: { scene: Scene; pet: Pet };
  }
}
