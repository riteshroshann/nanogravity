// runs while building: every clip of every animal, drawn as one tall picture with a frame per row
import { CLIPS, film, LOOKS, type Pose, type Species, WIDTH } from "./art";
import { png } from "./png";

export type Sheets = Record<Species, Record<Pose, string>>;

/** Claude Code draws a chat's pictures thirty times a second, so there half the frames do */
export function pared(pose: Pose): { frames: number; pace: number } {
  const { frames, pace } = CLIPS[pose];
  return pace < 20 ? { frames: frames / 2, pace: pace * 2 } : { frames, pace };
}

export function sheets(): Sheets {
  const each = <K extends string, V>(from: Record<K, unknown>, make: (key: K) => V) =>
    Object.fromEntries((Object.keys(from) as K[]).map((key) => [key, make(key)])) as Record<K, V>;
  return each(LOOKS, (species) =>
    each(CLIPS, (pose) => png(film(species, pose).flat(), WIDTH).toString("base64")),
  );
}
