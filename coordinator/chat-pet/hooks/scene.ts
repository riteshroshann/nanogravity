import type { Mood } from "../types";
import { type Animal, CLIPS, HEIGHT, JOY, type Pose, SHEETS, SIGN, SIGNS, WIDTH } from "./frames";

type Sign = keyof typeof SIGNS;
type Act = { pose: Pose; ms?: number; to?: number; sign?: Sign };
/** one clip playing for a while; in a journey it also moves */
type Step = {
  pose: Pose;
  start: number;
  ms: number;
  backwards: boolean;
  from: number;
  to: number;
  way: 1 | -1;
  sign?: Sign;
};

/** how wide it roams, in pixels, and how much of the empty air above it is kept */
const LANE = 520;
const TALL = 62;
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

const DOWN: Pose[] = ["settle", "rest"];

function plan(mood: Mood, from: number, facing: 1 | -1): { steps: Step[]; total: number } {
  const steps: Step[] = [];
  let at = from;
  let way = facing;
  let start = 0;
  let pose: Pose = PLAYS[mood][0]?.pose ?? "sit";
  const push = (next: Pose, ms: number, more: Partial<Step> = {}) => {
    steps.push({ pose: next, start, ms, backwards: false, from: at, to: at, way, ...more });
    start += ms;
    at = more.to ?? at;
    pose = next;
  };
  const once = (next: Pose, backwards = false) =>
    push(next, CLIPS[next].frames * CLIPS[next].pace, { backwards });
  /** down on its haunches, further down to sleep, and up again */
  const reach = (level: number) => {
    const now = CLIPS[pose].level;
    for (const next of DOWN.slice(now, level)) once(next);
    for (const next of DOWN.slice(level, now).reverse()) once(next, true);
  };
  const face = (to: 1 | -1) => {
    if (way === to) return;
    reach(0);
    once("turn");
    way = to;
    once("turn", true);
  };
  const act = ({ pose: next, ms, to, sign }: Act) => {
    const { frames, pace, level, stride } = CLIPS[next];
    const cycle = frames * pace;
    if (to === undefined) {
      reach(level);
      // whole frames only, so one clip hands over to the next cleanly
      push(next, Math.round((ms ?? cycle) / pace) * pace, { sign });
      return;
    }
    // whole strides only, so its paws are under it when it stops
    const strides = Math.round((Math.abs(to - at) * SPAN) / stride);
    const length = Math.min(strides, Math.floor(((to < at ? at : 1 - at) * SPAN + 0.01) / stride));
    if (!length) return;
    face(to < at ? -1 : 1);
    reach(0);
    once(next === "run" ? "dash" : "off");
    push(next, length * cycle, { sign, to: at + (way * length * stride) / SPAN });
    once(next === "run" ? "dash" : "off", true);
  };
  for (const next of PLAYS[mood]) act(next);
  if (Math.abs(at - from) * SPAN > CLIPS.walk.stride / 2)
    act({ pose: mood === "play" ? "run" : "walk", to: from });
  face(facing);
  reach(CLIPS[steps[0]?.pose ?? "sit"].level);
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

export const height = TALL;
export const width = LANE;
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
        const [first, last] = step.backwards ? [frames - 1, frames - run] : [0, run - 1];
        const y = (row: number) => `transform:translateY(${-row * HEIGHT}px)`;
        const flow = run > 1 ? `steps(${run},jump-none)` : "step-end";
        marks.push(
          `${pct(begin)}{${y(first)};animation-timing-function:${flow}}`,
          `${pct(begin + run * pace - 0.1)}{${y(last)};animation-timing-function:step-end}`,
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
    const step = steps.find((s) => s.sign === name);
    const level = step ? CLIPS[step.pose].level : 0;
    // beside the ear, wherever the head is
    const x = level === 1 ? 76 : 86;
    const y = TALL - (level === 2 ? 34 : 58);
    signs.push(
      `<g class="s-${name}"><g transform="translate(${x} ${y}) scale(1.5)"><svg width="${SIGN}" height="${SIGN}"><path class="r-${name}" fill="${ink}" d="${art}"/></svg></g></g>`,
    );
  }

  const x = (share: number) => `translateX(${Math.round(share * SPAN * 100) / 100}px)`;
  const moves = steps.map((s) => `${pct(s.start)}{transform:${x(s.from)}}`);
  const turns = steps.map((s) => `${pct(s.start)}{transform:scaleX(${s.way})}`);
  css.push(
    `@keyframes go{${moves.join("")}100%{transform:${x(from)}}}.go{animation:go ${long} linear infinite}`,
    `@keyframes turn{${turns.join("")}}.turn{transform-origin:${WIDTH / 2}px 0;animation:turn ${long} step-end infinite}`,
    `.go{transform:${x(from)}}image{image-rendering:pixelated}`,
    `@media(prefers-reduced-motion:reduce){*{animation:none!important}image~image{display:none}}`,
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${LANE}" height="${TALL}" viewBox="0 0 ${LANE} ${TALL}" shape-rendering="crispEdges"><style>${css.join("")}</style><g class="go"><g class="turn"><svg y="${TALL - HEIGHT}" width="${WIDTH}" height="${HEIGHT}">${films.join("")}</svg>${signs.join("")}</g></g></svg>`;
};
