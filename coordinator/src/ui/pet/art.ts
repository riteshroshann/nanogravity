// every animal is drawn here, pixel by pixel, from a few parts and one set of moving legs
import type { Species } from "../../shared/types";

export type { Species };

export const WIDTH = 42;
export const HEIGHT = 30;
const GROUND = HEIGHT - 2;

export type Pose = "stand" | "walk" | "run" | "sit" | "think" | "howl" | "sleep" | "joy";

/** one letter per pixel; a dot is empty */
export type Frame = string[][];

interface Look {
  palette: Record<string, string>;
  head: string[];
  /** muzzle to the sky */
  headUp: string[];
  body: string[];
  sitting: string[];
  tail: string[];
  tailUp: string[];
  tailSat: string[];
  leg: number;
  /** where the hind and front legs meet the body */
  hips: [number, number];
}

const WOLF: Look = {
  palette: {
    O: "#23272f",
    D: "#4d5561",
    G: "#7f8894",
    L: "#b4bcc6",
    W: "#eceff2",
    F: "#3f4651",
    N: "#16181d",
    E: "#f3b53f",
    P: "#a98088",
  },
  head: [
    "..D...D......",
    "..DD..DD.....",
    ".DPD.DPDD....",
    ".DDDDDDDD....",
    "DDDGGGGGGD...",
    "DDGGGGENGG...",
    "DGGGGGGGGGGNN",
    "LLGGGWWWWWWWN",
    "LLLGWWWWWWWW.",
    ".LLLWWWWW....",
    "..LLLWW......",
  ],
  headUp: [
    ".........NN.",
    "........GWN.",
    ".......GGWW.",
    "......GGWW..",
    ".....GGWWW..",
    "D...GNGWW...",
    "DDDGGGGWW...",
    ".DDDGGGWW...",
    "DDDGGGGLW...",
    ".DDGGGLLL...",
    "..DGGLLL....",
  ],
  body: [
    "............DDDDD.",
    "..DDDDDDDDDDDDDDDD",
    ".DDDDDDDDDDDDDDDDD",
    "DDDGGDDDDDGGGGDDGG",
    "DGGGGGGGGGGGGGGGGL",
    "GGGGGGGGGGGGGGGLLL",
    "GGGGGGGGGGGGGLLLLL",
    "GGGGGLLLLLLGGLLLW.",
    ".GGG..LLWWWWLLWW..",
  ],
  sitting: [
    ".......DGGGG..",
    "......DDGGLLL.",
    ".....DDDGGLLW.",
    "....DDDGGGLWW.",
    "...DDDGGGGLWW.",
    "..DDDGGGGGLWW.",
    ".DDDGGGGGGLLL.",
    ".DDGGGGGGGGLG.",
    "DDGGGGGGGGGGG.",
    "DDGGGGGGGFGGG.",
    "DGGGGGGGGFGGG.",
    "DGGGGGGGLFGGL.",
    ".GLLLLLLLLLLLL",
  ],
  tail: [
    "........DD",
    "......DDDG",
    ".....DDGGG",
    "....DDGGG.",
    "...DDGGL..",
    "..DDGGL...",
    ".DDGLL....",
    ".DDLL.....",
    "..NN......",
  ],
  tailUp: [
    "..DD.......",
    ".DDDDD.....",
    "NDDGGDDDDDD",
    "NNDGGGGGGGG",
    "..NDLLLLGGG",
    "....LLLL...",
  ],
  tailSat: ["....DD", "NDDDDG", "NNDGGG", ".NLLL."],
  leg: 7,
  hips: [2, 13],
};

const FOX: Look = {
  ...WOLF,
  palette: {
    O: "#3a2018",
    D: "#b5501f",
    G: "#df7431",
    L: "#f2a566",
    W: "#fff3e6",
    F: "#6b3420",
    N: "#1d1513",
    E: "#df7431",
    P: "#8a3f34",
  },
  head: [
    "..N...N......",
    "..DN..ND.....",
    ".DPD.DPDD....",
    ".DDGDDGDD....",
    "DDGGGGGNGG...",
    "DGGGGGENGG...",
    "GGGGGGGGGGGNN",
    "WWGGGWWWWWWW.",
    ".WWWWWWWWW...",
    "..WWWWWW.....",
    "...WWW.......",
  ],
  tail: [
    ".........D",
    "......DDDG",
    "....DDDGGG",
    "..DDDGGGG.",
    ".DDGGGGG..",
    ".DGGGGG...",
    "WWGGGL....",
    "WWWWL.....",
    ".WWW......",
  ],
  tailUp: [
    "...DDD.....",
    ".WDDDDDD...",
    "WWGGGGGDDDD",
    "WWWGGGGGGGG",
    ".WWWLLLLGGG",
    "...LLLL....",
  ],
  tailSat: ["...DDD", "WDDGGG", "WWWGGG", ".WWLL."],
  leg: 6,
};

const CORGI: Look = {
  palette: {
    O: "#3b2415",
    D: "#b8691f",
    G: "#de9038",
    L: "#f6c98a",
    W: "#fffaf1",
    F: "#a55e22",
    N: "#1f1613",
    E: "#fffaf1",
    P: "#f0a9a0",
  },
  head: [
    ".DD....DD....",
    ".DPD..DPD....",
    ".DPPD.DPPD...",
    ".DGPGGGPGD...",
    ".GGGGWGNGG...",
    "GGGGWWENGG...",
    "GGGGGWWGGGNN.",
    "WGGGWWWWWWWN.",
    "WWWWWWWWWWW..",
    "WWWWWWWPP....",
    ".WWWWW.......",
  ],
  headUp: [
    "........NN..",
    ".......WWN..",
    "......GWWW..",
    ".....GWWW...",
    "D...GNWWW...",
    "DD.GGGWWW...",
    "PDDGGGWW....",
    "DPDGGGWW....",
    ".DGGGWWW....",
    "..GGWWWW....",
    "..GWWWW.....",
  ],
  body: [
    ".............DGGG.",
    "...DDDDDDDDDDGGGGG",
    ".DDDGGGGGGGGGGGGGW",
    "DDGGGGGGGGGGGGGGWW",
    "DGGGGGGGGGGGGGGWWW",
    "WGGGGGGGGGGGGGWWWW",
    "WWGGGGGGGGGGGGWWWW",
    "WWGGGGLLLLLLGGWWW.",
    ".WGGG.WWWWWWWWWW..",
  ],
  sitting: [
    ".......GGGGW..",
    "......DGGGWWW.",
    ".....DDGGGWWW.",
    "....DDGGGGWWW.",
    "...DDGGGGGWWW.",
    "..DDGGGGGGWWW.",
    ".DDGGGGGGGGWW.",
    ".DGGGGGGGGGWW.",
    "DDGGGGGGGFGGW.",
    "WGGGGGGGGFGGW.",
    "WWGGGGGGWWWWWW",
  ],
  tail: ["....DD", "...DGG", "...WGG", "....W."],
  tailUp: ["..DD..", "..DGGG", "...WGG"],
  tailSat: [".DD", "DGG", "WWG"],
  leg: 4,
  hips: [2, 13],
};

/** the same wolf in its winter coat */
const SNOW: Look = {
  ...WOLF,
  palette: {
    O: "#465062",
    D: "#cdd6df",
    G: "#e4eaf0",
    L: "#f2f5f8",
    W: "#ffffff",
    F: "#b3bfcc",
    N: "#1b2029",
    E: "#4aa3df",
    P: "#e0b4ba",
  },
};

export const LOOKS: Record<Species, Look> = { wolf: WOLF, snow: SNOW, corgi: CORGI, fox: FOX };

const blank = (): Frame => Array.from({ length: HEIGHT }, () => Array(WIDTH).fill("."));

function put(frame: Frame, x: number, y: number, color: string): void {
  const row = frame[Math.round(y)];
  if (row && x >= 0 && x < WIDTH) row[Math.round(x)] = color;
}

function stamp(frame: Frame, part: string[], x: number, y: number): void {
  for (const [dy, row] of part.entries())
    for (const [dx, color] of [...row].entries())
      if (color !== ".") put(frame, x + dx, y + dy, color);
}

/** a leg from hip to paw; `swing` moves the paw, `lift` raises it, and the knee follows */
function leg(
  frame: Frame,
  hip: { x: number; y: number },
  swing: number,
  lift: number,
  colors: { fur: string; paw: string },
  hind: boolean,
): void {
  const paw = GROUND - lift;
  const length = Math.max(1, paw - hip.y);
  for (let y = 0; y <= length; y++) {
    const t = y / length;
    const bend = Math.sin(t * Math.PI) * (hind ? -1 : 0.6) * (lift ? 1.6 : 0.8);
    const x = Math.round(hip.x + swing * t + bend);
    const width = t < 0.45 && hind ? 4 : 3;
    const color = t > 0.72 ? colors.paw : colors.fur;
    for (let i = 0; i < width; i++) put(frame, x + i, hip.y + y, color);
  }
  put(frame, Math.round(hip.x + swing) + 3, paw, colors.paw);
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

const closed = (head: string[]): string[] =>
  head.map((row, y) => {
    const eye = head[y]?.indexOf("EN") ?? -1;
    const under = head[y + 1]?.indexOf("EN") ?? -1;
    if (eye >= 0) return `${row.slice(0, eye)}DD${row.slice(eye + 2)}`;
    return under >= 0 && row[under + 1] === "N"
      ? `${row.slice(0, under + 1)}G${row.slice(under + 2)}`
      : row;
  });

interface Stance {
  /** paw swing and lift: near hind, near front, far hind, far front */
  legs: [number, number][];
  rise?: number;
  headX?: number;
  headY?: number;
  tail?: "low" | "up";
  tailY?: number;
  blink?: boolean;
}

function standing(look: Look, stance: Stance): Frame {
  const frame = blank();
  const rise = stance.rise ?? 0;
  const top = GROUND - look.leg - look.body.length + 2 - rise;
  const left = 12;
  const near = { fur: "G", paw: look === FOX ? "N" : "W" };
  const far = { fur: "F", paw: look === FOX ? "N" : "F" };
  const [hind, front] = look.hips;
  const hipY = top + look.body.length - 3;
  const at = (hip: number, i: number) => ({ x: left + hip + i, y: hipY });
  const [nh = [0, 0], nf = [0, 0], fh = [0, 0], ff = [0, 0]] = stance.legs;
  leg(frame, at(hind, 2), fh[0], fh[1] + rise, far, true);
  leg(frame, at(front, 1), ff[0], ff[1] + rise, far, false);
  const tail = stance.tail === "up" ? look.tailUp : look.tail;
  const width = tail[0]?.length ?? 0;
  stamp(frame, tail, left - width + 2, top + (stance.tail === "up" ? 0 : 2) + (stance.tailY ?? 0));
  stamp(frame, look.body, left, top);
  leg(frame, at(hind, -1), nh[0], nh[1] + rise, near, true);
  leg(frame, at(front, -1), nf[0], nf[1] + rise, near, false);
  const head = stance.blink ? closed(look.head) : look.head;
  stamp(frame, head, left + 13 + (stance.headX ?? 0), top - 7 + (stance.headY ?? 0));
  return outline(frame);
}

function seated(
  look: Look,
  { up = false, blink = false, tail = 0, headY = 0, headX = 0 } = {},
): Frame {
  const frame = blank();
  const top = GROUND - look.sitting.length + 1;
  const left = 13;
  stamp(
    frame,
    look.tailSat,
    left - (look.tailSat[0]?.length ?? 0) + 2,
    GROUND - look.tailSat.length + 1 - tail,
  );
  stamp(frame, look.sitting, left, top);
  const head = up ? look.headUp : blink ? closed(look.head) : look.head;
  stamp(frame, head, left + (up ? 5 : 4) + headX, top - (up ? 8 : 9) + headY);
  return outline(frame);
}

function lying(look: Look, breath: number): Frame {
  const frame = blank();
  const height = look.body.length - 1;
  const top = GROUND - height + 1;
  stamp(frame, look.tailSat, 5, GROUND - look.tailSat.length + 1);
  stamp(frame, look.body.slice(1), 8, top);
  if (breath) stamp(frame, ["DDDDDDDDD"], 12, top - 1);
  // paws out in front, chin on top of them
  stamp(frame, ["GGGGGGGWWW", "GGGGGGGWWW"], 24, GROUND - 1);
  const head = blank();
  stamp(head, closed(look.head), 24, GROUND - look.head.length + 1);
  // its own edge, so it doesn't melt into the body behind it
  stamp(
    frame,
    outline(head).map((row) => row.join("")),
    0,
    0,
  );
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
  const lift = look.leg > 5 ? 2 : 1;
  switch (pose) {
    case "stand":
      return frames(8, (n) =>
        standing(look, {
          legs: STILL,
          tailY: n % 4 === 1 ? -1 : 0,
          blink: n === 6,
          headY: n > 3 ? 1 : 0,
        }),
      );
    case "walk":
      // diagonal pairs, the way a wolf trots
      return frames(8, (n) => {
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
      });
    case "run":
      return frames(6, (n) => {
        const reach = [5, 3, -1, -4, -2, 2][n] ?? 0;
        const air = [2, 1, 0, 0, 0, 1][n] ?? 0;
        return standing(look, {
          legs: [
            [-reach, reach > 0 ? lift : 0],
            [reach, reach > 0 ? lift : 0],
            [-reach + 1, n === 2 ? lift : 0],
            [reach - 1, n === 4 ? lift : 0],
          ],
          rise: air,
          tail: "up",
          tailY: n < 3 ? 0 : 1,
          headX: 1,
          headY: n < 3 ? 2 : 3,
        });
      });
    case "sit":
      return frames(10, (n) =>
        seated(look, { blink: n === 4, tail: n === 7 || n === 9 ? 1 : 0, headY: n > 5 ? 1 : 0 }),
      );
    case "think":
      return frames(8, (n) =>
        seated(look, {
          headY: n < 4 ? -1 : 0,
          headX: n < 4 ? 0 : 1,
          blink: n === 3,
          tail: n % 4 === 2 ? 1 : 0,
        }),
      );
    case "howl":
      return frames(10, (n) =>
        seated(look, n < 2 ? { headY: 1 } : { up: true, headY: n % 4 === 0 ? 1 : 0 }),
      );
    case "sleep":
      return frames(2, (n) => lying(look, n));
    case "joy":
      return frames(8, (n) => {
        const rise = [0, 0, 3, 5, 5, 3, 0, 0][n] ?? 0; // one hop
        const low = n === 1 || n === 6 ? 1 : 0;
        return standing(look, {
          legs: rise
            ? [
                [-2, 0],
                [2, 0],
                [-1, 0],
                [3, 0],
              ]
            : STILL,
          rise,
          headY: low,
          tail: "up",
          tailY: n % 2 ? -2 : 0,
          blink: rise > 3,
        });
      });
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
