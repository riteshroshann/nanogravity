// puts the animals together, frame by frame, from their parts and one set of moving legs
import type { Species } from "../../shared/types";
import { LOOKS, type Walker, type Whole } from "./animals";

export { LOOKS, type Species };

export const WIDTH = 42;
/** rows you see; the two below stay empty, so a neighbouring frame never shows at the edge */
export const TALL = 30;
export const HEIGHT = TALL + 2;
const GROUND = TALL - 2;

export type Pose = "stand" | "walk" | "run" | "sit" | "think" | "howl" | "sleep" | "joy";

/** one letter per pixel; a dot is empty */
export type Frame = string[][];

const blank = (): Frame => Array.from({ length: HEIGHT }, () => Array(WIDTH).fill("."));

function put(frame: Frame, x: number, y: number, color: string): void {
  const row = frame[Math.round(y)];
  if (row && x >= 0 && x < WIDTH) row[Math.round(x)] = color;
}

const wide = (part: string[]): number => Math.max(0, ...part.map((row) => row.length));

function stamp(frame: Frame, part: string[], x: number, y: number): void {
  for (const [dy, row] of part.entries())
    for (const [dx, color] of [...row].entries())
      if (color !== ".") put(frame, x + dx, y + dy, color);
}

interface Legs {
  fur: string;
  paw: string;
  wide: number;
}

/** a leg from hip to paw; `swing` moves the paw, `lift` raises it, and the knee follows */
function leg(
  frame: Frame,
  hip: { x: number; y: number },
  swing: number,
  lift: number,
  { fur, paw, wide }: Legs,
  hind: boolean,
): void {
  const floor = GROUND - lift;
  const length = Math.max(1, floor - hip.y);
  for (let y = 0; y <= length; y++) {
    const t = y / length;
    const bend = Math.sin(t * Math.PI) * (hind ? -1 : 0.6) * (lift ? 1.6 : 0.8);
    const x = Math.round(hip.x + swing * t + bend);
    const across = t < 0.45 && hind ? wide + 1 : wide;
    for (let i = 0; i < across; i++) put(frame, x + i, hip.y + y, t > 0.72 ? paw : fur);
  }
  put(frame, Math.round(hip.x + swing) + wide, floor, paw);
}

/** a one-pixel edge around everything, so the animal reads on any theme */
function outline(frame: Frame): Frame {
  const filled = (x: number, y: number) => (frame[y]?.[x] ?? ".") !== ".";
  return frame.map((row, y) =>
    row.map((color, x) =>
      color === "." &&
      (filled(x - 1, y) || filled(x + 1, y) || filled(x, y - 1) || filled(x, y + 1))
        ? "O"
        : color,
    ),
  );
}

/** the whole picture leaning: nose up when positive, nose down when negative */
function tilted(frame: Frame, amount: number): Frame {
  if (!amount) return frame;
  const out = blank();
  for (const [y, row] of frame.entries())
    for (const [x, color] of row.entries())
      if (color !== ".")
        put(out, x, Math.min(GROUND, y - Math.round(((x - WIDTH / 2) / 12) * amount)), color);
  return out;
}

/** eyes shut: what is above the last row of an eye takes the colour beside it */
const closed = (part: string[]): string[] =>
  part.map((row, y) => {
    const eye = row.indexOf("EN");
    const under = part[y + 1]?.indexOf("EN") ?? -1;
    if (eye >= 0) return `${row.slice(0, eye)}DD${row.slice(eye + 2)}`;
    if (under >= 0 && row[under + 1] === "N")
      return `${row.slice(0, under + 1)}G${row.slice(under + 2)}`;
    const keys = [...row];
    for (const [x, key] of keys.entries())
      if (key === "E" || (key === "I" && (part[y + 1]?.[x] === "I" || part[y - 1]?.[x] !== "I")))
        keys[x] = keys[x - 1] ?? key;
    return keys.join("");
  });

const paws = ({ legs: [fur, paw, far] = ["G", "W", "F"], stout }: Walker) => {
  const wide = stout ? 4 : 3;
  return { near: { fur, paw, wide }, far: { fur: far, paw: far, wide } };
};

/** where the body starts from the left */
const LEFT = 14;

interface Stance {
  /** paw swing and lift: near hind, near front, far hind, far front */
  legs: [number, number][];
  rise?: number;
  headX?: number;
  headY?: number;
  tail?: "low" | "up";
  tailY?: number;
  blink?: boolean;
  tilt?: number;
}

const headAt = ({ head, headAt = { x: 9, y: 4 - head.length } }: Walker) => headAt;

function standing(look: Walker, stance: Stance): Frame {
  const frame = blank();
  const rise = stance.rise ?? 0;
  const top = GROUND - look.leg - look.body.length + 2 - rise;
  const { near, far } = paws(look);
  const [hind, front] = look.hips;
  const hipY = top + look.body.length - 3;
  const at = (hip: number, i: number) => ({ x: LEFT + hip + i, y: hipY });
  const [nh = [0, 0], nf = [0, 0], fh = [0, 0], ff = [0, 0]] = stance.legs;
  leg(frame, at(hind, 2), fh[0], fh[1] + rise, far, true);
  leg(frame, at(front, 1), ff[0], ff[1] + rise, far, false);
  const up = stance.tail === "up" && look.tailUp;
  const tail = up || look.tail;
  const tailTop = up ? 3 - up.length : (look.tailAt ?? 2);
  stamp(frame, tail, LEFT - wide(tail) + 2, top + tailTop + (stance.tailY ?? 0));
  stamp(frame, look.body, LEFT, top);
  leg(frame, at(hind, -1), nh[0], nh[1] + rise, near, true);
  leg(frame, at(front, -1), nf[0], nf[1] + rise, near, false);
  const { x, y } = headAt(look);
  const head = stance.blink ? closed(look.head) : look.head;
  stamp(frame, head, LEFT + x + (stance.headX ?? 0), top + y + (stance.headY ?? 0));
  return outline(tilted(frame, stance.tilt ?? 0));
}

interface Seat {
  up?: boolean;
  blink?: boolean;
  tail?: number;
  headX?: number;
  headY?: number;
}

function seated(look: Walker, seat: Seat = {}): Frame {
  const { up = false, blink = false, tail = 0, headY = 0, headX = 0 } = seat;
  if (!look.sitting) return crouched(look, { ...seat, headY: headY - (up ? 1 : 0) });
  const frame = blank();
  const top = GROUND - look.sitting.length + 1;
  const left = 13;
  const behind = look.tailSat ?? look.tail;
  stamp(frame, behind, left - wide(behind) + 2, GROUND - behind.length + 1 - tail);
  stamp(frame, look.sitting, left, top);
  const back = up && look.headUp;
  const head = back || (blink || up ? closed(look.head) : look.head);
  const y = back ? top - 8 : top + 2 - head.length - (up ? 1 : 0);
  stamp(frame, head, left + (back ? 5 : 4) + headX, y + headY);
  return outline(frame);
}

/** down on its belly with its feet under it */
function crouched(look: Walker, { up, blink, tail = 0, headY = 0, headX = 0 }: Seat): Frame {
  const frame = blank();
  const top = GROUND - look.body.length + 1;
  const { near } = paws(look);
  stamp(frame, look.tail, LEFT - wide(look.tail) + 2, top + (look.tailAt ?? 2) - tail);
  stamp(frame, look.body, LEFT, top);
  for (const hip of look.hips) stamp(frame, [near.paw.repeat(near.wide + 1)], LEFT + hip, GROUND);
  const { x, y } = headAt(look);
  const head = blink || up ? closed(look.head) : look.head;
  // a long neck or trunk still ends above the ground
  stamp(frame, head, LEFT + x + headX, Math.min(top + y + headY, GROUND - head.length + 1));
  return outline(frame);
}

function lying(look: Walker, breath: number): Frame {
  if (!look.sitting) return crouched(look, { blink: true, headY: breath ? 2 : 3 });
  const frame = blank();
  const left = 11;
  const top = GROUND - look.body.length + 2;
  const { near } = paws(look);
  const behind = look.tailSat ?? look.tail;
  stamp(frame, behind, left - wide(behind) + 3, GROUND - behind.length + 1);
  stamp(frame, look.body.slice(1), left, top);
  if (breath) stamp(frame, [look.body[1]?.slice(3, 10) ?? ""], left + 3, top - 1);
  // paws out in front, chin on top of them
  const arm = near.fur.repeat(7) + near.paw.repeat(3);
  stamp(frame, [arm, arm], left + 12, GROUND - 1);
  const head = blank();
  stamp(head, closed(look.head), left + 11, GROUND - look.head.length + 1);
  // its own edge, so it doesn't melt into the body behind it
  stamp(
    frame,
    outline(head).map((row) => row.join("")),
    0,
    0,
  );
  return outline(frame);
}

interface Shape {
  /** near and far foot, as swing and lift */
  feet?: [number, number][];
  rise?: number;
  sit?: boolean;
  lean?: number;
  blink?: boolean;
  flap?: boolean;
  breath?: number;
  spout?: number;
}

function shaped(look: Whole, shape: Shape): Frame {
  const { feet = STILL, rise = 0, sit = false, lean = 0, breath = 0 } = shape;
  const frame = blank();
  let part = (shape.flap && look.flap) || look.body;
  if (shape.blink) part = look.asleep ?? closed(part);
  // breathing out makes it a row shorter
  if (breath) part = part.toSpliced(Math.round(part.length * 0.7), 1);
  const left = Math.round((WIDTH - wide(part)) / 2);
  const top = GROUND - part.length + 1 - rise - (look.feet ? (sit ? 1 : 2) : 0);
  for (const [i, x] of (look.feet ?? []).entries()) {
    const [swing, lift] = feet[i] ?? [0, 0];
    const floor = GROUND - rise - lift;
    stamp(frame, [".SS", ".SS", "SSSS"], left + x + swing + (sit ? 1 : 0), floor - 2);
  }
  for (const [y, row] of part.entries())
    stamp(frame, [row], left + Math.round((lean * (part.length - y)) / part.length), top + y);
  if (look.spout && shape.spout !== undefined) {
    const { at, frames } = look.spout;
    stamp(frame, frames[shape.spout % frames.length] ?? [], left + at.x, top + at.y);
  }
  return outline(frame);
}

const wave = (n: number, of: number, size: number, shift = 0): number =>
  Math.round(Math.sin(((n + shift) / of) * Math.PI * 2) * size);
const frames = (count: number, draw: (n: number) => Frame): Frame[] =>
  Array.from({ length: count }, (_, n) => draw(n));
const STILL: [number, number][] = [
  [0, 0],
  [0, 0],
  [0, 0],
  [0, 0],
];

/** how many frames a pose has, and how long each one stays, in milliseconds */
export const CLIPS: Record<Pose, { frames: number; pace: number }> = {
  stand: { frames: 8, pace: 260 },
  walk: { frames: 8, pace: 110 },
  run: { frames: 6, pace: 70 },
  sit: { frames: 10, pace: 300 },
  think: { frames: 8, pace: 260 },
  howl: { frames: 10, pace: 220 },
  sleep: { frames: 2, pace: 900 },
  joy: { frames: 8, pace: 90 },
};

/** pixels covered by one round of steps, so its paws don't slide */
export const STRIDE: Partial<Record<Pose, number>> = { walk: 12, run: 24 };

/** one round of a pose, in milliseconds */
export const lasts = (pose: Pose): number => CLIPS[pose].frames * CLIPS[pose].pace;

export function draw(species: Species, pose: Pose): Frame[] {
  const look = LOOKS[species];
  const { frames: count } = CLIPS[pose];
  return frames(count, (n) =>
    look.kind === "whole" ? whole(look, pose, n) : walker(look, pose, n),
  );
}

/** one jump: how high, and which way it leans on the way up and down */
const JUMP = [0, 0, 0.6, 1, 1, 0.6, 0, 0];
const POUNCE = [0, 0, 3, 2, -1, -2, 0, 0];

function walker(look: Walker, pose: Pose, n: number): Frame {
  const lift = look.leg > 5 ? 2 : 1;
  const hop = look.hop ?? 5;
  switch (pose) {
    case "stand":
      return standing(look, {
        legs: STILL,
        tailY: n % 4 === 1 ? -1 : 0,
        blink: n === 6,
        headY: n > 3 ? 1 : 0,
      });
    case "walk": {
      // diagonal pairs, the way a wolf trots
      const step = (shift: number): [number, number] => [
        wave(n, 8, 3, shift),
        Math.cos(((n + shift) / 8) * Math.PI * 2) > 0.3 ? lift : 0,
      ];
      return standing(look, {
        legs: [step(0), step(4), step(4), step(0)],
        rise: n % 4 === 1 ? 1 : 0,
        headY: n % 4 === 3 ? 1 : 0,
        tailY: n % 4 === 1 ? -1 : 0,
      });
    }
    case "run": {
      const reach = [4, 2, -1, -3, -2, 1][n] ?? 0;
      return standing(look, {
        legs: [
          [-reach, reach > 0 ? lift : 0],
          [reach, reach > 0 ? lift : 0],
          [-reach + 1, n === 2 ? lift : 0],
          [reach - 1, n === 4 ? lift : 0],
        ],
        rise: hop > 3 ? ([2, 1, 0, 0, 0, 1][n] ?? 0) : 0,
        tail: "up",
        tailY: n < 3 ? 0 : 1,
        headY: n < 3 ? 1 : 2,
        tilt: hop > 3 ? ([1, 0, -1, -1, 0, 1][n] ?? 0) : 0,
      });
    }
    case "sit":
      return seated(look, {
        blink: n === 4,
        tail: n === 7 || n === 9 ? 1 : 0,
        headY: n > 5 ? 1 : 0,
      });
    case "think":
      return seated(look, {
        headY: n < 4 ? -1 : 0,
        headX: n < 4 ? 0 : 1,
        blink: n === 3,
        tail: n % 4 === 2 ? 1 : 0,
      });
    case "howl":
      return seated(look, n < 2 ? { headY: 1 } : { up: true, headY: n % 4 === 0 ? 1 : 0 });
    case "sleep":
      return lying(look, n);
    case "joy": {
      const rise = Math.round((JUMP[n] ?? 0) * hop);
      return standing(look, {
        // feet tucked in while it is in the air
        legs: rise
          ? [
              [1, 1],
              [1, 2],
              [2, 1],
              [2, 2],
            ]
          : STILL,
        rise,
        headY: n === 1 || n === 6 ? 1 : 0,
        tail: "up",
        tailY: n % 2 ? -1 : 0,
        blink: n === 3 || n === 4,
        tilt: hop > 3 ? POUNCE[n] : 0,
      });
    }
  }
}

function whole(look: Whole, pose: Pose, n: number): Frame {
  // without feet it swims, up and down a little and with its tail
  const swims = !look.feet;
  const float = swims ? 2 + wave(n, 8, 1) : 0;
  switch (pose) {
    case "stand":
      return shaped(look, { rise: float, blink: n === 6, flap: swims && n % 4 > 1 });
    case "walk": {
      const step = (shift: number): [number, number] => [
        wave(n, 8, 2, shift),
        Math.cos(((n + shift) / 8) * Math.PI * 2) > 0.3 ? 1 : 0,
      ];
      return shaped(look, {
        feet: [step(0), step(4)],
        rise: swims ? float : n % 4 === 1 ? 1 : 0,
        flap: swims && n % 4 > 1,
      });
    }
    case "run": {
      const reach = [3, 1, -1, -3, -1, 1][n] ?? 0;
      return shaped(look, {
        feet: [
          [reach, reach > 0 ? 1 : 0],
          [-reach, reach < 0 ? 1 : 0],
        ],
        rise: (swims ? 2 : 0) + ([2, 1, 0, 2, 1, 0][n] ?? 0),
        lean: swims ? 0 : 2,
        flap: n % 3 !== 0,
      });
    }
    case "sit":
      return shaped(look, { sit: true, blink: n === 4, breath: n > 5 ? 1 : 0 });
    case "think":
      return shaped(look, { sit: true, blink: n === 3, lean: n < 4 ? 0 : 1 });
    case "howl":
      return shaped(look, {
        sit: true,
        rise: n % 4 === 3 ? 1 : 0,
        flap: n > 1 && n % 4 > 1,
        blink: !look.asleep && n > 1,
        spout: n > 1 ? n : undefined,
      });
    case "sleep":
      return shaped(look, { sit: true, blink: true, breath: n });
    case "joy": {
      const rise = Math.round((JUMP[n] ?? 0) * 5);
      return shaped(look, {
        rise,
        flap: rise > 0 && n !== 4,
        breath: n === 1 || n === 6 ? 1 : 0,
        feet: rise
          ? [
              [0, -1],
              [0, -1],
            ]
          : STILL,
        spout: look.spout && rise ? n : undefined,
      });
    }
  }
}

/** a pose as colours, every pixel of every frame, row by row */
export function film(species: Species, pose: Pose): (string | null)[] {
  const { palette } = LOOKS[species];
  return draw(species, pose)
    .flat(2)
    .map((key) => palette[key] ?? null);
}

/** what floats above the head */
export type Sign = "dots" | "alert" | "zzz" | "heart";

export const SIGN_SIZE = 9;
export const SIGNS: Record<Sign, { color: string; frames: string[][] }> = {
  dots: {
    color: "muted",
    frames: [
      [".........", ".........", ".........", ".........", "XX.......", "XX......."],
      [".........", ".........", ".........", ".........", "XX.XX....", "XX.XX...."],
      [".........", ".........", ".........", ".........", "XX.XX.XX.", "XX.XX.XX."],
      [],
    ],
  },
  alert: {
    color: "attention",
    frames: [
      ["...XX....", "...XX....", "...XX....", "...XX....", ".........", "...XX....", "...XX...."],
      [
        ".........",
        "...XX....",
        "...XX....",
        "...XX....",
        "...XX....",
        ".........",
        "...XX....",
        "...XX....",
      ],
    ],
  },
  zzz: {
    color: "muted",
    frames: [
      [
        ".........",
        ".........",
        ".........",
        ".........",
        ".........",
        "XXX......",
        ".X.......",
        "XXX......",
      ],
      [
        ".........",
        "...XXXX..",
        ".....X...",
        "....X....",
        "...XXXX..",
        "XXX......",
        ".X.......",
        "XXX......",
      ],
      ["...XXXX..", ".....X...", "....X....", "...XXXX.."],
      [],
    ],
  },
  heart: {
    color: "ink",
    frames: [
      [".........", ".........", "..X.X....", ".XXXXX...", ".XXXXX...", "..XXX....", "...X....."],
      [".........", "..X.X....", ".XXXXX...", ".XXXXX...", "..XXX....", "...X....."],
    ],
  },
};
