import type { Mood } from "../types";
import {
  type Animal,
  CLIPS,
  HEIGHT,
  JOY,
  type Pose,
  SHEETS,
  SIGN,
  SIGNS,
  TALL,
  WIDTH,
} from "./frames";

type Sign = keyof typeof SIGNS;
type Act = { pose: Pose; ms?: number; to?: number; sign?: Sign };
/** one clip playing for a while; in a journey it also moves */
type Step = {
  pose: Pose;
  start: number;
  ms: number;
  from: number;
  to: number;
  way: 1 | -1;
  sign?: Sign;
};

/** CSS pixels for one drawn pixel; how wide it roams, in drawn pixels */
const PX = 0.75;
const LANE = 520 / PX;
const SPAN = LANE - WIDTH;

/** each mood is a short play that ends where it began, so it can repeat */
const PLAYS: Record<Mood, Act[]> = {
  idle: [
    { pose: "sit", ms: 6000 },
    { pose: "walk", to: 0.42 },
    { pose: "stand", ms: 3200 },
    { pose: "sit", ms: 9000 },
    { pose: "walk", to: 0.16 },
    { pose: "sleep", ms: 40_000, sign: "zzz" },
    { pose: "stand", ms: 2400 },
    { pose: "walk", to: 0.7 },
    { pose: "sit", ms: 9000 },
  ],
  thinking: [
    { pose: "think", ms: 8000, sign: "dots" },
    { pose: "walk", to: 0.35 },
    { pose: "think", ms: 8000, sign: "dots" },
    { pose: "walk", to: 0.6 },
    { pose: "think", ms: 8000, sign: "dots" },
  ],
  executing: [
    { pose: "run", to: 0.95 },
    { pose: "stand", ms: 900 },
    { pose: "walk", to: 0.6 },
    { pose: "run", to: 0.04 },
    { pose: "stand", ms: 1300 },
    { pose: "run", to: 0.75 },
    { pose: "stand", ms: 700 },
  ],
  waiting: [
    { pose: "howl", sign: "alert" },
    { pose: "sit", ms: 14_000, sign: "alert" },
  ],
  done: [
    { pose: "joy", sign: "heart" },
    { pose: "sit", ms: 60_000 },
  ],
  calm: [
    { pose: "sit", ms: 14_000 },
    { pose: "think", ms: 8000 },
  ],
  play: [
    { pose: "run", to: 0.9 },
    { pose: "joy", sign: "heart" },
    { pose: "run", to: 0.05 },
    { pose: "run", to: 0.5 },
    { pose: "sit", ms: 4000 },
  ],
  sleep: [{ pose: "sleep", ms: 60_000, sign: "zzz" }],
};

function plan(mood: Mood, from: number, facing: 1 | -1): { steps: Step[]; total: number } {
  const steps: Step[] = [];
  let at = from;
  let way = facing;
  let start = 0;
  const push = (pose: Pose, ms: number, sign?: Sign, to = at) => {
    steps.push({ pose, start, ms, from: at, to, way, sign });
    start += ms;
    at = to;
  };
  const act = ({ pose, ms, to, sign }: Act) => {
    const { frames, pace, stride } = CLIPS[pose];
    // whole frames only, so one pose hands over to the next cleanly
    if (to === undefined) return push(pose, Math.round((ms ?? frames * pace) / pace) * pace, sign);
    // whole strides only, so its paws are under it when it stops
    const strides = Math.round((Math.abs(to - at) * SPAN) / stride);
    const length = Math.min(strides, Math.floor(((to < at ? at : 1 - at) * SPAN + 0.01) / stride));
    if (!length) return;
    way = to < at ? -1 : 1;
    push(pose, length * frames * pace, sign, at + (way * length * stride) / SPAN);
  };
  for (const next of PLAYS[mood]) act(next);
  if (Math.abs(at - from) * SPAN > CLIPS.walk.stride / 2)
    act({ pose: mood === "play" ? "run" : "walk", to: from });
  return { steps, total: start };
}

/** where it is after a while and the way it faces, so the next play can start from there */
export const placeAt = (
  mood: Mood,
  from: number,
  facing: 1 | -1,
  elapsed: number,
): { from: number; facing: 1 | -1 } => {
  const { steps, total } = plan(mood, from, facing);
  const now = Math.max(0, elapsed) % total;
  const step = steps.find((s) => now < s.start + s.ms) ?? steps[0];
  if (!step) return { from, facing };
  const share = (now - step.start) / step.ms;
  return { from: step.from + (step.to - step.from) * share, facing: step.way };
};

export const height = TALL * PX;
export const width = LANE * PX;
/** how long the hop of a finished turn takes */
export const hop = JOY;

/** one self-playing drawing; nothing runs outside it until the mood changes */
export const scene = (animal: Animal, mood: Mood, from: number, facing: 1 | -1): string => {
  const { steps, total } = plan(mood, from, facing);
  const long = `${total}ms`;
  const pct = (at: number) => `${Math.round((at / total) * 1e7) / 1e5}%`;
  const css: string[] = [];
  const films: string[] = [];
  const away = "transform:translateY(-99999px);animation-timing-function:step-end";
  for (const pose of new Set(steps.map((s) => s.pose))) {
    const { frames, pace } = CLIPS[pose];
    const marks: string[] = steps[0]?.pose === pose ? [] : [`0%{${away}}`];
    for (const step of steps.filter((s) => s.pose === pose)) {
      const count = Math.round(step.ms / pace);
      for (let done = 0; done < count; done += frames) {
        const run = Math.min(frames, count - done);
        const begin = step.start + done * pace;
        const y = (row: number) => `transform:translateY(${-row * HEIGHT}px)`;
        const flow = run > 1 ? `steps(${run},jump-none)` : "step-end";
        marks.push(
          `${pct(begin)}{${y(0)};animation-timing-function:${flow}}`,
          `${pct(begin + run * pace - 0.1)}{${y(run - 1)};animation-timing-function:step-end}`,
        );
      }
      // a hair after the next one is there, so there is never nobody
      const end = step.start + step.ms + 0.1;
      if (end < total && steps.find((s) => s.start > step.start)?.pose !== pose)
        marks.push(`${pct(end)}{${away}}`);
    }
    css.push(
      `@keyframes f-${pose}{${marks.join("")}}.f-${pose}{animation:f-${pose} ${long} infinite}`,
    );
    films.push(
      `<image class="f-${pose}" width="${WIDTH}" height="${HEIGHT * frames}" href="data:image/png;base64,${SHEETS[animal][pose]}"/>`,
    );
  }

  const signs: string[] = [];
  for (const name of new Set(steps.flatMap((s) => s.sign ?? []))) {
    const { count, ink, art } = SIGNS[name];
    const marks = steps.map((s) => `${pct(s.start)}{opacity:${s.sign === name ? 1 : 0}}`);
    css.push(
      `@keyframes s-${name}{${marks.join("")}}.s-${name}{animation:s-${name} ${long} step-end infinite}`,
      `@keyframes r-${name}{to{transform:translateX(${-count * SIGN}px)}}.r-${name}{animation:r-${name} ${count * 420}ms steps(${count}) infinite}`,
    );
    signs.push(
      `<g class="s-${name}"><svg x="${WIDTH - SIGN - 2}" width="${SIGN}" height="${SIGN}"><g class="turn back"><path class="r-${name}" fill="${ink}" d="${art}"/></g></svg></g>`,
    );
  }

  const x = (share: number) => `translateX(${Math.round(share * SPAN * 100) / 100}px)`;
  const moves = steps.map((s) => `${pct(s.start)}{transform:${x(s.from)}}`);
  const turns = steps.map((s) => `${pct(s.start)}{transform:scaleX(${s.way})}`);
  css.push(
    `@keyframes go{${moves.join("")}100%{transform:${x(from)}}}.go{animation:go ${long} linear infinite}`,
    `@keyframes turn{${turns.join("")}}.turn{transform-origin:${WIDTH / 2}px 0;animation:turn ${long} step-end infinite}`,
    // turned twice, a sign reads the right way round
    `.back{transform-origin:${SIGN / 2}px 0}`,
    `.go{transform:${x(from)}}image{image-rendering:pixelated}`,
    // too small for square pixels on an ordinary screen
    `@media(max-resolution:1.4dppx){image{image-rendering:auto}}`,
    `@media(prefers-reduced-motion:reduce){*{animation:none!important}image~image{display:none}}`,
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${LANE} ${TALL}" shape-rendering="crispEdges"><style>${css.join("")}</style><g class="go"><g class="turn"><svg width="${WIDTH}" height="${TALL}">${films.join("")}</svg>${signs.join("")}</g></g></svg>`;
};
