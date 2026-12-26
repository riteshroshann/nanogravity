// how the animals stand and move: a skeleton, and clips that pose it over time
import { GROUND } from "./fur";

type Spot = [x: number, y: number];
/** where a paw is, and how flat the foot lies: 0 on its toes, 1 on the ground, below 0 hanging */
type Paw = [x: number, y: number, flat: number];

/** a whole posture in numbers, so any two can be blended */
export interface Rig {
  hip: Spot;
  chest: Spot;
  head: Spot;
  /** nose up is negative */
  tilt: number;
  /** near hind, near front, far hind, far front */
  paws: [Paw, Paw, Paw, Paw];
  /** the way the tail leaves the body, how it bends, and how the tip swings */
  tail: [angle: number, bend: number, swing: number];
  /** 0 out, 1 in */
  breath: number;
  /** 1 is closed */
  lid: number;
  jaw: number;
  /** 0 pricked, 1 laid back */
  ear: number;
  /** 1 from the side, 0 facing you */
  side: number;
}

const STAND: Rig = {
  hip: [33, GROUND - 27],
  chest: [54, GROUND - 27.5],
  head: [66.5, GROUND - 40],
  tilt: 0.06,
  paws: [
    [29, GROUND, 0],
    [55, GROUND, 0],
    [34, GROUND, 0],
    [59, GROUND, 0],
  ],
  tail: [2.45, -0.09, 0],
  breath: 0,
  lid: 0,
  jaw: 0,
  ear: 0,
  side: 1,
};

const SIT: Rig = {
  ...STAND,
  hip: [36, GROUND - 10],
  chest: [50, GROUND - 23],
  head: [58, GROUND - 39],
  tilt: 0.02,
  paws: [
    [47, GROUND, 1],
    [55, GROUND, 0],
    [50, GROUND, 1],
    [59, GROUND, 0],
  ],
  tail: [2.3, 0.13, 0],
};

const LIE: Rig = {
  ...STAND,
  hip: [32, GROUND - 9],
  chest: [54, GROUND - 9],
  head: [68, GROUND - 8.5],
  tilt: 0.08,
  paws: [
    [43, GROUND, 1],
    [71, GROUND, 1],
    [46, GROUND, 1],
    [75, GROUND, 1],
  ],
  tail: [2.5, 0.1, 0],
  lid: 1,
  ear: 0.55,
};

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** halfway between two postures, or any other part of the way */
export function blend<T>(a: T, b: T, t: number): T {
  if (typeof a === "number") return mix(a, b as number, t) as T;
  if (Array.isArray(a)) return a.map((v, i) => blend(v, (b as unknown[])[i], t)) as T;
  const out = { ...a } as Record<string, unknown>;
  for (const key in out) out[key] = blend(out[key], (b as Record<string, unknown>)[key], t);
  return out as T;
}

const ease = (t: number): number => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};
/** up and down again between two moments */
const pulse = (t: number, from: number, to: number): number =>
  t > from && t < to ? Math.sin(((t - from) / (to - from)) * Math.PI) : 0;
const turn = (t: number): number => Math.sin(t * Math.PI * 2);
const shift = ([x, y]: Spot, dx: number, dy: number): Spot => [x + dx, y + dy];

interface Gait {
  /** ground covered in one full cycle */
  stride: number;
  /** the share of it a paw is down */
  down: number;
  /** when each paw lands, in the order of Rig.paws */
  beats: [number, number, number, number];
  lift: number;
}

/** four beats, one paw after another */
const WALK: Gait = { stride: 27, down: 0.62, beats: [0, 0.25, 0.5, 0.75], lift: 4.5 };
/** hind legs push together, front legs catch, and all four leave the ground */
const RUN: Gait = { stride: 86, down: 0.27, beats: [0, 0.46, 0.1, 0.56], lift: 9 };

function step(rest: Paw, { stride, down, lift }: Gait, at: number, reach: number): Paw {
  const t = ((at % 1) + 1) % 1;
  const half = (stride * down) / 2;
  // a paw that is down moves back exactly as fast as the animal moves on
  if (t < down) return [rest[0] + reach + half - (t / down) * 2 * half, GROUND, 0];
  const up = (t - down) / (1 - down);
  return [
    rest[0] + reach - half + ease(up) * 2 * half,
    GROUND - Math.sin(up ** 0.8 * Math.PI) * lift,
    -Math.sin(up * Math.PI) * (up < 0.6 ? 1 : 0.45),
  ];
}

const legs = (gait: Gait, t: number, reach = 0): Rig["paws"] =>
  STAND.paws.map((paw, i) =>
    step(paw, gait, t - (gait.beats[i] ?? 0), i % 2 ? reach : -reach),
  ) as Rig["paws"];

export interface Clip {
  frames: number;
  /** milliseconds for each frame */
  pace: number;
  pose: (t: number) => Rig;
  /** leads from one posture to another, so it plays once and ends on its last frame */
  change?: boolean;
}

/** a frame at sixty a second */
const TICK = 1000 / 60;

const walk = (t: number): Rig => {
  const bob = Math.cos(t * Math.PI * 4);
  return {
    ...STAND,
    hip: shift(STAND.hip, 0, bob * 0.7),
    chest: shift(STAND.chest, 0, -bob * 0.6),
    head: shift(STAND.head, turn(t * 2) * 0.5, 1.5 + Math.cos(t * Math.PI * 4 + 0.6) * 0.9),
    tilt: 0.12 + turn(t * 2 + 0.1) * 0.03,
    paws: legs(WALK, t),
    tail: [2.4 + turn(t) * 0.07, -0.08, turn(t - 0.2) * 0.16],
    breath: 0.5,
  };
};

const run = (t: number): Rig => {
  // gathered when the hind legs land, stretched when they push off
  const stretch = -Math.cos((t - 0.02) * Math.PI * 2);
  const pitch = turn(t - 0.05);
  return {
    ...STAND,
    hip: shift(STAND.hip, 1.5 - stretch * 3, 3.5 - pitch * 2.2 - Math.max(0, stretch) * 1.5),
    chest: shift(STAND.chest, stretch * 2.4, 3.5 + pitch * 2.2 - Math.max(0, stretch) * 1.5),
    head: shift(STAND.head, 4 + stretch * 2.5, 9 + pitch * 1.6),
    tilt: 0.16 + pitch * 0.07,
    paws: legs(RUN, t, 2),
    tail: [2.72 + pitch * 0.16, 0.05, turn(t - 0.3) * 0.14],
    breath: 0.5,
    jaw: 0.55 + pitch * 0.15,
    ear: 0.8,
  };
};

/** breathing, a blink, an ear: what an animal does when it does nothing */
const alive = (rig: Rig, t: number, { blinks = [0.62], wag = 0.12 } = {}): Rig => {
  const breath = 0.5 - 0.5 * Math.cos(t * Math.PI * 4);
  return {
    ...rig,
    chest: shift(rig.chest, 0, -breath * 0.7),
    head: shift(rig.head, 0, -breath * 0.6),
    breath,
    lid: Math.max(rig.lid, ...blinks.map((b) => (t > b && t < b + 0.05 ? 1 : 0))),
    ear: rig.ear + pulse(t, 0.3, 0.38) * 0.45,
    tail: [rig.tail[0], rig.tail[1], turn(t) * wag],
  };
};

const howl = (t: number): Rig => {
  // draws a breath, throws the head back, holds the note, lets go
  const up = ease((t - 0.08) / 0.2) - ease((t - 0.82) / 0.18);
  const sip = pulse(t, 0, 0.16);
  const note = up > 0.95 ? Math.sin(t * 60) * 0.25 : 0;
  return {
    ...SIT,
    chest: shift(SIT.chest, up * 0.5, -up * 1.2),
    head: shift(SIT.head, -up * 1.5 + sip, -up * 1.5 + sip * 2 + note),
    tilt: SIT.tilt - up * 1.02 + sip * 0.15,
    jaw: up * 0.6,
    lid: up > 0.6 ? 1 : 0,
    ear: up,
    breath: 1 - up * 0.6,
  };
};

const joy = (t: number): Rig => {
  // a play bow, then two hops
  const bow = ease(t / 0.16) - ease((t - 0.26) / 0.12);
  const first = pulse(t, 0.36, 0.6);
  const second = pulse(t, 0.66, 0.9);
  const hop = first * 8 + second * 6;
  const land = pulse(t, 0.58, 0.68) + pulse(t, 0.89, 1);
  const tuck = hop / 8;
  const wagging = ease(t / 0.12) - ease((t - 0.9) / 0.1);
  return {
    ...STAND,
    hip: shift(STAND.hip, 0, -bow * 1.5 - hop + land * 2.5),
    chest: shift(STAND.chest, -bow * 2, bow * 10 - hop * 1.15 + land * 3),
    head: shift(STAND.head, bow * 1, bow * 14 - hop * 1.2 + land * 3),
    tilt: -bow * 0.35 - tuck * 0.15,
    paws: STAND.paws.map((p, i) => [
      p[0] + (i % 2 ? bow * 7 + tuck * 4 : -tuck * 3),
      p[1] - hop * 0.95,
      i % 2 ? bow * 0.9 - tuck * 0.7 : -tuck * 0.6,
    ]) as Rig["paws"],
    tail: [
      mix(STAND.tail[0], 3.7, wagging),
      mix(STAND.tail[1], 0.1, wagging),
      Math.sin(t * Math.PI * 12) * 0.32 * wagging,
    ],
    jaw: 0.6 * wagging,
    breath: 0,
    lid: tuck > 0.5 ? 1 : 0,
    ear: tuck * 0.5,
  };
};

export const CLIPS = {
  stand: { frames: 48, pace: 66, pose: (t) => alive(STAND, t) },
  walk: { frames: 56, pace: TICK, pose: walk },
  run: { frames: 34, pace: TICK, pose: run },
  sit: { frames: 54, pace: 66, pose: (t) => alive(SIT, t, { blinks: [0.7], wag: 0.12 }) },
  think: {
    frames: 60,
    pace: 66,
    pose: (t) => {
      // looks up at the thought, then around it
      const gaze = ease((t - 0.05) / 0.12) - ease((t - 0.8) / 0.15);
      const rig = alive(SIT, t, { blinks: [0.52], wag: 0.22 });
      return {
        ...rig,
        head: shift(rig.head, -gaze * 0.8, -gaze * 0.8),
        tilt: rig.tilt - gaze * 0.3 + turn(t * 2) * 0.05 * gaze,
      };
    },
  },
  howl: { frames: 72, pace: 2 * TICK, pose: howl },
  sleep: {
    frames: 40,
    pace: 100,
    pose: (t) => {
      const breath = 0.5 - 0.5 * Math.cos(t * Math.PI * 2);
      return {
        ...LIE,
        hip: shift(LIE.hip, 0, -breath * 0.5),
        chest: shift(LIE.chest, 0, -breath * 1.1),
        ear: LIE.ear - pulse(t, 0.6, 0.7) * 0.3,
        breath,
      };
    },
  },
  joy: { frames: 96, pace: TICK, pose: joy },
  /** from standing to sitting; backwards it gets up */
  settle: { frames: 26, pace: TICK, change: true, pose: (t) => blend(STAND, SIT, ease(t)) },
  /** from sitting to lying */
  rest: {
    frames: 44,
    pace: TICK,
    change: true,
    pose: (t) => ({ ...blend(SIT, LIE, ease(t)), lid: t > 0.85 ? 1 : 0 }),
  },
  /** turns to face you; the other half is the same, mirrored and backwards */
  turn: {
    frames: 12,
    pace: TICK,
    change: true,
    pose: (t) => ({ ...STAND, side: Math.cos(ease(t * 0.5) * 2.2) }),
  },
  /** from standing into its first step, and into its first leap */
  off: { frames: 10, pace: TICK, change: true, pose: (t) => blend(STAND, walk(0), ease(t)) },
  dash: { frames: 12, pace: TICK, change: true, pose: (t) => blend(STAND, run(0), ease(t)) },
} satisfies Record<string, Clip>;

export type Pose = keyof typeof CLIPS;
export const clip = (pose: Pose): Clip => CLIPS[pose];

/** pixels it covers each time the clip plays, so its paws hold the ground they stand on */
export const STRIDE: Partial<Record<Pose, number>> = { walk: WALK.stride, run: RUN.stride };

/** how long a clip takes, in milliseconds */
export const lasts = (pose: Pose): number => CLIPS[pose].frames * CLIPS[pose].pace;

/** what it is up on, down on, or lying on; a change between two has clips of its own */
export const LEVEL: Record<Pose, 0 | 1 | 2> = {
  stand: 0,
  walk: 0,
  run: 0,
  joy: 0,
  turn: 0,
  settle: 0,
  off: 0,
  dash: 0,
  sit: 1,
  think: 1,
  howl: 1,
  rest: 1,
  sleep: 2,
};

export interface Move {
  pose: Pose;
  backwards: boolean;
}

const START: Partial<Record<Pose, Pose>> = { walk: "off", run: "dash" };

/** the clips that lead from one posture to another */
export function between(from: Pose, to: Pose): Move[] {
  if (from === to) return [];
  const [a, b] = [LEVEL[from], LEVEL[to]];
  const down: Pose[] = ["settle", "rest"];
  const stop = START[from];
  const start = START[to];
  return [
    ...(stop ? [{ pose: stop, backwards: true }] : []),
    ...down.slice(a, b).map((pose) => ({ pose, backwards: false })),
    ...down
      .slice(b, a)
      .reverse()
      .map((pose) => ({ pose, backwards: true })),
    ...(start ? [{ pose: start, backwards: false }] : []),
  ];
}
