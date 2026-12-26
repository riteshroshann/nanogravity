// paints round, furry shapes into a small grid of pixels

export const WIDTH = 102;
export const HEIGHT = 66;
/** the last row anything stands on; the edge goes below it */
export const GROUND = HEIGHT - 3;

/** a coat, darkest first */
export type Ramp = readonly string[];
export type Point = readonly [x: number, y: number, r: number];

export interface Coat {
  top: Ramp;
  /** the colour underneath, and how far up it reaches: -1 is everywhere, 1 is nowhere */
  under?: Ramp;
  split?: number;
  /** how far the tufts stick out, in pixels, above and below */
  fluff?: [number, number];
  /** how strongly the hairs show */
  hair?: number;
  /** moves the light up or down, for a leg on the far side */
  light?: number;
  seed?: number;
}

const hash = (x: number, y: number): number => {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

const smooth = (t: number): number => t * t * (3 - 2 * t);

function noise(x: number, y: number): number {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [u, v] = [smooth(x - i), smooth(y - j)];
  const top = hash(i, j) * (1 - u) + hash(i + 1, j) * u;
  const low = hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u;
  return top * (1 - v) + low * v;
}

/** a saw of tufts, each one its own size, all leaning the same way */
function tuft(along: number, seed: number): number {
  const at = along / 3.4 + seed * 7.3;
  const tooth = Math.floor(at);
  return (1 - (at - tooth)) * (0.35 + 0.65 * hash(tooth, seed));
}

interface Knot {
  x: number;
  y: number;
  r: number;
  along: number;
  /** the way the fur flows */
  dx: number;
  dy: number;
}

function curve(points: Point[]): Knot[] {
  const out: Knot[] = [];
  const at = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))] as Point;
  const STEPS = 9;
  for (let i = 0; i < Math.max(1, points.length - 1); i++)
    for (let n = 0; n < STEPS; n++) {
      const t = n / STEPS;
      const mix = (k: 0 | 1 | 2) => {
        const [a, b, c, d] = [at(i - 1)[k], at(i)[k], at(i + 1)[k], at(i + 2)[k]];
        return (
          0.5 *
          (2 * b +
            (c - a) * t +
            (2 * a - 5 * b + 4 * c - d) * t * t +
            (3 * b - a - 3 * c + d) * t ** 3)
        );
      };
      out.push({ x: mix(0), y: mix(1), r: Math.max(0.6, mix(2)), along: 0, dx: 1, dy: 0 });
    }
  const [x, y, r] = at(points.length - 1);
  out.push({ x, y, r, along: 0, dx: 1, dy: 0 });
  for (let i = 1; i < out.length; i++) {
    const [a, b] = [out[i - 1] as Knot, out[i] as Knot];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    b.along = a.along + length;
    if (length > 0.01) {
      b.dx = (b.x - a.x) / length;
      b.dy = (b.y - a.y) / length;
      if (i === 1) Object.assign(a, { dx: b.dx, dy: b.dy });
    } else Object.assign(b, { dx: a.dx, dy: a.dy });
  }
  return out;
}

const LIGHT = [0.22, -0.72, 0.66] as const;

export class Sheet {
  /** a coat and a tone for every pixel, so later shapes can cast shade on earlier ones */
  private coats: (Ramp | null)[] = Array(WIDTH * HEIGHT).fill(null);
  private tones = new Float32Array(WIDTH * HEIGHT);
  /** which shape touched a pixel last */
  private marks = new Int32Array(WIDTH * HEIGHT);
  private round = 0;

  private index(x: number, y: number): number {
    return x >= 0 && y >= 0 && x < WIDTH && y < HEIGHT ? y * WIDTH + x : -1;
  }

  dot(x: number, y: number, color: string): void {
    const i = this.index(Math.round(x), Math.round(y));
    if (i < 0) return;
    this.coats[i] = [color];
    this.tones[i] = 0;
  }

  /** a limb, a body, a tail: a line that is thicker in some places */
  limb(points: Point[], coat: Coat): void {
    const { top, under = top, split = 1, fluff = [0, 0], hair = 0.22, light = 0, seed = 1 } = coat;
    const knots = curve(points);
    const most = Math.max(...fluff);
    const room = Math.max(...knots.map((k) => k.r)) + most + 1;
    const xs = knots.map((k) => k.x);
    const ys = knots.map((k) => k.y);
    const covered: number[] = [];
    for (let y = Math.floor(Math.min(...ys) - room); y <= Math.max(...ys) + room; y++)
      for (let x = Math.floor(Math.min(...xs) - room); x <= Math.max(...xs) + room; x++) {
        const i = this.index(x, y);
        if (i < 0 || y > GROUND) continue;
        let knot = knots[0] as Knot;
        let near = Number.POSITIVE_INFINITY;
        for (const k of knots) {
          const d = ((x - k.x) ** 2 + (y - k.y) ** 2) / (k.r * k.r);
          if (d < near) {
            near = d;
            knot = k;
          }
        }
        near = Math.sqrt(near);
        if ((near - 1) * knot.r > most) continue;
        const [ox, oy] = [x - knot.x, y - knot.y];
        const side = Math.sign(knot.dx * oy - knot.dy * ox) || 1;
        const reach = near * knot.r;
        const flow = knot.along + ox * knot.dx + oy * knot.dy;
        const long = (oy > 0 ? fluff[1] : fluff[0]) * tuft(flow + reach * 0.5, seed + side);
        if (reach > knot.r + long) continue;
        const [nx, ny] = [ox / knot.r, oy / knot.r];
        const nz = Math.sqrt(Math.max(0, 1 - Math.min(1, near * near)));
        const strand =
          noise(flow * 0.3 + near * 1.5, side * near * knot.r * 0.85 + seed * 13) - 0.5;
        const lit = nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2];
        this.tones[i] = 0.5 + lit * 0.48 + strand * hair * 2 + light;
        this.coats[i] = ny + strand * 0.7 > split ? under : top;
        covered.push(i);
      }
    this.shade(covered);
  }

  /** a flat shape with straight edges, such as an ear */
  shape(points: (readonly [number, number])[], coat: Ramp, tone: (y: number) => number): void {
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const covered: number[] = [];
    const [low, high] = [Math.min(...ys), Math.max(...ys)];
    for (let y = Math.floor(low); y <= high; y++)
      for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++) {
        let within = false;
        for (let a = 0, b = points.length - 1; a < points.length; b = a++) {
          const [ax, ay] = points[a] as [number, number];
          const [bx, by] = points[b] as [number, number];
          if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) within = !within;
        }
        const i = this.index(x, y);
        if (!within || i < 0) continue;
        this.coats[i] = coat;
        this.tones[i] = tone((y - low) / Math.max(1, high - low));
        covered.push(i);
      }
    this.shade(covered);
  }

  /** what a shape covers gets a soft shadow around it, so parts read apart without lines */
  private shade(covered: number[]): void {
    this.round++;
    for (const i of covered) this.marks[i] = this.round;
    for (const i of covered)
      for (const [step, depth] of [
        [-1, 0.2],
        [1, 0.2],
        [WIDTH, 0.3],
        [-WIDTH, 0.1],
      ] as const) {
        const j = i + step;
        if (this.marks[j] === this.round || !this.coats[j]) continue;
        this.marks[j] = this.round;
        this.tones[j] = (this.tones[j] ?? 0) - depth;
      }
  }

  /** the finished picture: a colour for each pixel, with a thin edge around the whole */
  finish([edge, shadow]: readonly [string, string]): (string | null)[] {
    return this.coats.map((coat, i) => {
      if (coat) {
        const tone = Math.max(0, Math.min(0.999, this.tones[i] ?? 0));
        return coat[Math.floor(tone * coat.length)] ?? null;
      }
      const x = i % WIDTH;
      const has = (j: number) => this.coats[j] != null;
      if (has(i - WIDTH)) return shadow;
      if (has(i + WIDTH) || (x > 0 && has(i - 1)) || (x < WIDTH - 1 && has(i + 1))) return edge;
      return null;
    });
  }
}
