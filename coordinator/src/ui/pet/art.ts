// the animals: one skeleton, different builds and coats
import type { Species } from "../../shared/types";
import { type Coat, GROUND, HEIGHT, type Point, type Ramp, Sheet, WIDTH } from "./fur";
import { CLIPS, clip, type Pose, type Rig } from "./rig";

export type { Pose, Species };
export { CLIPS, GROUND, HEIGHT, WIDTH };

/** a colour for every pixel, row by row */
export type Frame = (string | null)[];

interface Look {
  /** the edge around it, and the one underneath */
  edge: readonly [string, string];
  back: Ramp;
  side: Ramp;
  pale: Ramp;
  sock: Ramp;
  ear: Ramp;
  inner: Ramp;
  tip: Ramp;
  iris: string;
  /** how long the legs are, how round the body, how thick the fur */
  leg: number;
  girth: number;
  fluff: number;
  head: number;
  muzzle: number;
  ears: number;
  tail: { length: number; width: number };
}

const DARK = "#191c22";

const WOLF: Look = {
  edge: ["#3c434e", "#262b33"],
  back: ["#343b46", "#444c59", "#58616f", "#6f7987", "#8791a0"],
  side: ["#525b69", "#6e7887", "#8d97a5", "#a9b2be", "#c2c9d2"],
  pale: ["#8f98a5", "#b3bac4", "#d2d7dd", "#e8ebee", "#f8f9fa"],
  sock: ["#7b8492", "#a2aab5", "#c4cad2", "#dee2e6", "#f1f3f5"],
  ear: ["#2f3540", "#3f4753", "#545d6b", "#6b7583"],
  inner: ["#8f6f76", "#b3939a"],
  tip: ["#22262e", "#2f3540", "#3f4753"],
  iris: "#eeb03a",
  leg: 1,
  girth: 1,
  fluff: 1,
  head: 1,
  muzzle: 1,
  ears: 1,
  tail: { length: 25, width: 1 },
};

/** the winter coat: white, with snow light in its shadows */
const SNOW: Look = {
  ...WOLF,
  edge: ["#93a3b8", "#6d7f97"],
  back: ["#a9b8ca", "#c2cedc", "#d7e0ea", "#e8eef4", "#f7fafc"],
  side: ["#b4c2d3", "#cdd8e4", "#e1e9f1", "#f1f5f9", "#ffffff"],
  pale: ["#bccad9", "#d6e0ea", "#e9eff5", "#f8fafc", "#ffffff"],
  sock: ["#aebdcf", "#cad6e2", "#e0e8f0", "#f1f5f9", "#ffffff"],
  ear: ["#9fafc3", "#bccad9", "#d6e0ea", "#ebf1f6"],
  inner: ["#d3a4ad", "#ecc9cf"],
  tip: ["#b4c2d3", "#d2dce7", "#ebf1f6"],
  iris: "#4aa8e8",
  fluff: 1.3,
};

const FOX: Look = {
  ...WOLF,
  edge: ["#8a3f1c", "#5e2a14"],
  back: ["#9c4219", "#bd541f", "#d76a2a", "#e8823c", "#f29a55"],
  side: ["#ad4c1c", "#cc6126", "#e27a35", "#f09650", "#f8b174"],
  pale: ["#cbb19c", "#e5d2c0", "#f5e9dd", "#fdf7f0", "#ffffff"],
  sock: ["#2b1a15", "#3b241c", "#4d3126", "#604033"],
  ear: ["#38211a", "#6b2f17", "#b04f20", "#d76a2a"],
  inner: ["#e5d2c0", "#fdf7f0"],
  tip: ["#dccab9", "#f5e9dd", "#ffffff"],
  iris: "#d98a2b",
  leg: 0.84,
  girth: 0.82,
  fluff: 0.9,
  head: 0.9,
  muzzle: 0.94,
  ears: 1.2,
  tail: { length: 25, width: 1.35 },
};

const CORGI: Look = {
  ...WOLF,
  edge: ["#8a5522", "#5f3a18"],
  back: ["#a8641f", "#c67c2c", "#dd953f", "#eaab59", "#f4c27c"],
  side: ["#b87027", "#d38a36", "#e6a24b", "#f1b969", "#f9cf90"],
  pale: ["#cdbba6", "#e6d9c9", "#f6eee4", "#fdfaf6", "#ffffff"],
  sock: ["#cdbba6", "#e6d9c9", "#f6eee4", "#fdfaf6", "#ffffff"],
  ear: ["#8a5522", "#b87027", "#d38a36", "#e6a24b"],
  inner: ["#e8a59c", "#f6c9c2"],
  tip: ["#d38a36", "#e6a24b", "#f6eee4"],
  iris: "#5a3a22",
  leg: 0.34,
  girth: 1,
  fluff: 0.7,
  head: 1.06,
  muzzle: 0.86,
  ears: 1.3,
  tail: { length: 6, width: 0.9 },
};

export const LOOKS: Record<Species, Look> = { wolf: WOLF, snow: SNOW, corgi: CORGI, fox: FOX };

type Spot = readonly [number, number];

/** where the middle joint goes, given both ends and the length of each half */
function joint([ax, ay]: Spot, [bx, by]: Spot, upper: number, lower: number, way: 1 | -1): Spot {
  const reach = Math.max(0.1, Math.hypot(bx - ax, by - ay));
  const span = Math.min(reach, (upper + lower) * 0.995);
  const along = (upper * upper - lower * lower + span * span) / (2 * span);
  const out = Math.sqrt(Math.max(0, upper * upper - along * along)) * way;
  const [dx, dy] = [(bx - ax) / reach, (by - ay) / reach];
  return [ax + dx * along - dy * out, Math.min(GROUND - 1.5, ay + dy * along + dx * out)];
}

/** the heel or wrist above a paw */
function ankle([x, y, flat]: Rig["paws"][number], length: number, back: number): Spot {
  const angle = back + (flat > 0 ? flat * (1.45 - back) : -flat * -1.0);
  return [x - Math.sin(angle) * length, y - 1.2 - Math.cos(angle) * length];
}

export function draw(species: Species, rig: Rig): Frame {
  const look = LOOKS[species];
  const sheet = new Sheet();
  const { leg: tall, girth, fluff } = look;
  // seen from the front, everything along the body moves together
  const X = (x: number) => WIDTH / 2 + (x - 47) * rig.side;
  // short legs bring the body down, but not into the ground
  const Y = (y: number) => {
    const height = GROUND - y;
    return GROUND - (height > 9 ? 9 + (height - 9) * tall : height);
  };
  const drop = Y(rig.chest[1]) - rig.chest[1];
  const hip: Spot = [X(rig.hip[0]), Y(rig.hip[1])];
  const chest: Spot = [X(rig.chest[0]), Y(rig.chest[1])];
  const head: Spot = [
    X(rig.head[0] - (1 - look.head) * 6),
    Math.min(rig.head[1] + drop * (rig.head[1] < rig.chest[1] - 4 ? 1 : 0), GROUND - 6.5),
  ];
  const bone = 0.42 + tall * 0.58;

  const hind = (paw: Rig["paws"][number], near: boolean) => {
    const at: Rig["paws"][number] = [X(paw[0]), paw[1], paw[2]];
    const heel = ankle(at, 8.5 * bone, 0.3);
    const top: Spot = [hip[0] - 1 * rig.side, hip[1] + 2];
    const knee = joint(top, heel, 10.5 * bone, 11 * bone, -1);
    const light = near ? 0 : -0.24;
    const seed = near ? 3 : 4;
    sheet.limb(
      [
        [heel[0], heel[1], 2.1 * girth],
        [(heel[0] + at[0]) / 2, (heel[1] + at[1]) / 2 - 0.4, 1.8 * girth],
        [at[0], at[1] - 1.7, 2 * girth],
        [at[0] + 2.2 * rig.side, at[1] - 1.6, 1.8 * girth],
      ],
      { top: look.sock, light, seed, hair: 0.08 },
    );
    sheet.limb(
      [
        [top[0], top[1], (near ? 6.8 : 5.8) * girth],
        [(top[0] + knee[0]) / 2, (top[1] + knee[1]) / 2, 5.7 * girth],
        [knee[0], knee[1], 4.2 * girth],
        [(knee[0] + heel[0]) / 2, (knee[1] + heel[1]) / 2, 3.1 * girth],
        [heel[0], heel[1], 2.2 * girth],
      ],
      {
        top: look.side,
        under: look.sock,
        split: 0.75,
        fluff: [0.4 * fluff, 1.4 * fluff],
        light,
        seed,
      },
    );
  };

  const front = (paw: Rig["paws"][number], near: boolean) => {
    const at: Rig["paws"][number] = [X(paw[0]), paw[1], paw[2]];
    const wrist = ankle(at, 5 * bone, 0.05);
    const top: Spot = [chest[0] + (near ? 0 : 2) * rig.side, chest[1] + 4.5 * girth];
    const elbow = joint(top, wrist, 8 * bone, 8.6 * bone, 1);
    const light = near ? 0.02 : -0.24;
    const seed = near ? 5 : 6;
    sheet.limb(
      [
        [top[0], top[1], (near ? 5.2 : 4.4) * girth],
        [elbow[0], elbow[1], 3.5 * girth],
        [(elbow[0] + wrist[0]) / 2, (elbow[1] + wrist[1]) / 2, 2.6 * girth],
        [wrist[0], wrist[1], 2.1 * girth],
        [at[0], at[1] - 1.8, 2 * girth],
        [at[0] + 2.3 * rig.side, at[1] - 1.6, 1.8 * girth],
      ],
      { top: look.sock, fluff: [0.3 * fluff, 0.9 * fluff], light, seed, hair: 0.12 },
    );
  };

  const tail = () => {
    const { length, width } = look.tail;
    const [angle, bend, swing] = rig.tail;
    const points: Point[] = [];
    let [x, y] = [hip[0] - 5.8 * rig.side, hip[1] - 2.5];
    let way = angle;
    const PARTS = 6;
    const thick = [2.6, 3.6, 4.6, 4.8, 3.9, 2.4, 0.9];
    for (let i = 0; i <= PARTS; i++) {
      const r = (thick[i] ?? 1) * width * (0.9 + 0.1 * fluff);
      points.push([x, Math.min(y, GROUND - r * 0.8), r]);
      way += bend + swing * (i / PARTS);
      x += Math.cos(way) * (length / PARTS) * (0.25 + 0.75 * rig.side);
      y += Math.sin(way) * (length / PARTS);
    }
    sheet.limb(points, {
      top: look.back,
      under: look.pale,
      split: 0.55,
      fluff: [1.4 * fluff, 2 * fluff],
      seed: 7,
    });
    const end = points.slice(-3);
    if (length > 10) sheet.limb(end, { top: look.tip, fluff: [1.2 * fluff, 1.4 * fluff], seed: 7 });
  };

  hind(rig.paws[2], false);
  front(rig.paws[3], false);
  tail();
  const swell = rig.breath * 0.7;
  const sag = (hip[1] + chest[1]) / 2 - (hip[1] - chest[1]) * 0.12;
  const coat: Coat = {
    top: look.side,
    under: look.pale,
    split: 0.62,
    fluff: [0.9 * fluff, 2.4 * fluff],
  };
  const body: Point[] = [
    [hip[0], hip[1], 7.6 * girth],
    [hip[0] * 0.62 + chest[0] * 0.38, sag * 0.4 + hip[1] * 0.6 - 0.2, 6.9 * girth + swell * 0.5],
    [hip[0] * 0.3 + chest[0] * 0.7, sag * 0.4 + chest[1] * 0.6 + 0.2, 7.9 * girth + swell],
    [chest[0], chest[1], 8.8 * girth + swell],
  ];
  sheet.limb(body, { ...coat, seed: 1 });
  // the darker saddle lies along the back
  sheet.limb(
    body.map(([x, y, r], i) => {
      const lean = (chest[1] - hip[1]) / Math.max(8, chest[0] - hip[0]);
      return [x + lean * r * 0.5, y - r * 0.5, r * (i === 0 ? 0.5 : 0.56)] as Point;
    }),
    { top: look.back, fluff: [0.8 * fluff, 2.6 * fluff], light: 0.08, seed: 2 },
  );
  hind(rig.paws[0], true);
  front(rig.paws[1], true);
  drawHead(sheet, look, rig, head, chest);
  return sheet.finish(look.edge);
}

function drawHead(sheet: Sheet, look: Look, rig: Rig, head: Spot, chest: Spot): void {
  const { fluff, head: size, girth } = look;
  const [sin, cos] = [Math.sin(rig.tilt), Math.cos(rig.tilt)];
  // a point on the head, turned with it, and drawn narrower as it faces you
  const at = (x: number, y: number): [number, number] => [
    head[0] + (x * cos - y * sin) * size * rig.side,
    head[1] + (x * sin + y * cos) * size,
  ];
  const ball = (x: number, y: number, r: number): Point => [...at(x, y), r * size];

  // the ruff: from the shoulders up, the thickest fur on the animal
  const throat = at(-3.5, 4.5);
  const nape: Point[] = [
    [chest[0] + 0.5 * rig.side, chest[1] + 0.5, 8.6 * girth],
    [
      chest[0] * 0.5 + throat[0] * 0.5 + 1 * rig.side,
      chest[1] * 0.5 + throat[1] * 0.5 + 1,
      8.4 * girth,
    ],
    [throat[0], throat[1], 7.4 * size],
  ];
  sheet.limb(nape, {
    top: look.side,
    under: look.pale,
    split: 0.18,
    fluff: [1.8 * fluff, 3.2 * fluff],
    hair: 0.3,
    seed: 8,
  });

  const lay = rig.ear;
  const ear = (x: number, near: boolean) => {
    const long = 7.6 * look.ears;
    // laid back, the tip swings behind the head
    const tip = at(x + 0.6 - lay * 6, -4 - long * (1 - lay * 0.45));
    const base = [at(x - 4, -2), at(x + 3.6, -3.4)] as const;
    sheet.shape([base[0], tip, base[1]], look.ear, (v) => (near ? 0.85 : 0.45) - v * 0.35);
    if (!near) return;
    const inside = at(x + 0.7 - lay * 4.6, -4 - long * (0.7 - lay * 0.35));
    sheet.shape([at(x - 1.6, -2.6), inside, at(x + 2.2, -3.4)], look.inner, (v) => 0.9 - v * 0.8);
  };
  ear(3.1, false);

  sheet.limb([ball(-4.6, 3.6, 5), ball(-1, 4, 5.2)], {
    top: look.side,
    under: look.pale,
    split: -0.1,
    fluff: [0.6 * fluff, 2.4 * fluff],
    seed: 9,
  });
  const far = 10.4 * look.muzzle;
  if (rig.jaw > 0.12) {
    const open = rig.jaw * 4.2;
    sheet.limb([ball(3, 4.2 + open * 0.3, 2.2), ball(far - 2.4, 4.6 + open, 1.3)], {
      top: look.pale,
      light: -0.12,
      hair: 0,
    });
    sheet.limb([ball(4, 4 + open * 0.3, 1.1), ball(far - 2.2, 3.9 + open * 0.75, 0.9)], {
      top: ["#c4566a", "#e27b8c"],
      hair: 0,
    });
  }
  sheet.limb([ball(-0.6, 0.2, 6.3), ball(1.8, 0.6, 5.4)], {
    top: look.side,
    under: look.pale,
    split: 0.5,
    fluff: [0.5 * fluff, 0.8 * fluff],
    hair: 0.16,
    seed: 10,
  });
  sheet.limb([ball(-2.2, -2.6, 3.4), ball(2.6, -2.2, 3)], {
    top: look.back,
    hair: 0.18,
    light: 0.1,
  });
  sheet.limb([ball(3, 2, 3.7), ball(far * 0.68, 2.9, 2.7), ball(far, 3.1, 2)], {
    top: look.side,
    under: look.pale,
    split: -0.15,
    hair: 0.06,
    light: 0.06,
  });
  ear(-2.4, true);

  const spot = (x: number, y: number, color: string) => sheet.dot(...at(x, y), color);
  const [nx, ny] = at(far + 1.6, 1.8).map(Math.round) as [number, number];
  for (const [dx, dy] of [
    [0, 0],
    [-1, 0],
    [0, 1],
    [-1, 1],
    [-1, -1],
  ])
    sheet.dot(nx + (dx ?? 0) * Math.sign(rig.side || 1), ny + (dy ?? 0), DARK);
  if (rig.jaw <= 0.12) for (let x = far - 0.6; x > far * 0.5; x -= 0.8) spot(x, 4, look.edge[0]);

  const [ex, ey] = at(3.5, -0.4).map(Math.round) as [number, number];
  if (rig.lid > 0.5) {
    for (const dx of [-1, 0, 1]) sheet.dot(ex + dx, ey + (dx < 0 ? 0 : 1), DARK);
    return;
  }
  for (const [dx, dy, color] of [
    [-1, 0, DARK],
    [0, -1, DARK],
    [1, -1, DARK],
    [0, 0, look.iris],
    [1, 0, DARK],
    [0, 1, DARK],
    [1, 1, DARK],
    [1, -2, look.pale[3] ?? DARK],
  ] as const)
    sheet.dot(ex + dx, ey + dy, color);
}

/** every frame of a clip, or fewer where fewer can be shown */
export function film(species: Species, pose: Pose, count = CLIPS[pose].frames): Frame[] {
  const { pose: at, change } = clip(pose);
  // a loop comes back to its start by itself; a change ends on its last frame
  const last = change ? count - 1 : count;
  return Array.from({ length: count }, (_, n) => draw(species, at(n / last)));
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
