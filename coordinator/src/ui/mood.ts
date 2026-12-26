import { groupOf, type Item, type ProjectState, type Thread } from "../shared/types";
import type { Mood } from "./pet/brain";

/** words or a tool on the move, rather than a pause to think */
const acting = (last: Item | undefined): boolean =>
  (last?.type === "assistant" && last.streaming) ||
  (last?.type === "tools" && last.entries.some((e) => e.state === "running"));

export function threadMood(thread: Thread, items: Item[]): Mood {
  const group = groupOf(thread);
  if (group === "waiting") return "waiting";
  if (group !== "working") return "idle";
  return acting(items.at(-1)) || thread.status !== "working" ? "executing" : "thinking";
}

/** the project's own mood: what needs you first, then the coordinator, then its threads */
export function projectMood(project: ProjectState, items: Item[]): Mood {
  const groups = project.threads.map(groupOf);
  if (project.pending || groups.includes("waiting")) return "waiting";
  if (project.busy) return acting(items.at(-1)) ? "executing" : "thinking";
  return groups.includes("working") ? "executing" : "idle";
}
