// writes every animal's frames into chat-pet/hooks/frames.ts, from the drawings the panel uses
import {
  film,
  HEIGHT,
  LOOKS,
  SIGN_SIZE,
  SIGNS,
  type Sign,
  type Species,
  WIDTH,
} from "../src/ui/pet/art";
import { png } from "../src/ui/pet/png";
import { CLIPS, LEVEL, lasts, type Pose, STRIDE } from "../src/ui/pet/rig";
import { pared } from "../src/ui/pet/sheets";

const INKS: Record<Sign, string> = {
  dots: "#8b95a3",
  zzz: "#8b95a3",
  alert: "#d9703f",
  heart: "#e2557f",
};

/** one path for all frames, side by side, each run of equal pixels a rectangle */
const path = (frames: string[][]): string =>
  frames
    .flatMap((frame, n) =>
      frame.flatMap((row, y) =>
        [...row.matchAll(/X+/g)].map(
          ({ 0: run, index }) => `M${n * SIGN_SIZE + index} ${y}h${run.length}v1h-${run.length}z`,
        ),
      ),
    )
    .join("");

const clips = Object.fromEntries(
  (Object.keys(CLIPS) as Pose[]).map((pose) => [
    pose,
    {
      ...pared(pose),
      level: LEVEL[pose],
      stride: STRIDE[pose] ?? 0,
    },
  ]),
);
const signs = Object.fromEntries(
  (Object.keys(SIGNS) as Sign[]).map((sign) => [
    sign,
    { count: SIGNS[sign].frames.length, ink: INKS[sign], art: path(SIGNS[sign].frames) },
  ]),
);
const sheets = Object.fromEntries(
  (Object.keys(LOOKS) as Species[]).map((species) => [
    species,
    Object.fromEntries(
      (Object.keys(CLIPS) as Pose[]).map((pose) => [
        pose,
        png(film(species, pose, pared(pose).frames).flat(), WIDTH).toString("base64"),
      ]),
    ),
  ]),
);
const out = `// made by scripts/chat-pet.ts
export const WIDTH = ${WIDTH}
export const HEIGHT = ${HEIGHT}
export const SIGN = ${SIGN_SIZE}
export const JOY = ${lasts("joy")}
export type Clip = { frames: number; pace: number; level: number; stride: number }
export const CLIPS = ${JSON.stringify(clips)} as const satisfies Record<string, Clip>
export type Pose = keyof typeof CLIPS
export const SIGNS = ${JSON.stringify(signs)} as const
export type Animal = "snow" | "wolf" | "corgi" | "fox"
/** each clip as one tall PNG, a frame per row */
export const SHEETS: Record<Animal, Record<Pose, string>> = ${JSON.stringify(sheets)}
`;
await Bun.write("chat-pet/hooks/frames.ts", out);
console.log(`frames.ts ${Math.round(out.length / 1024)} kB`);
