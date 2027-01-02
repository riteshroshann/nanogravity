/** how a picture moves. A scale is kept as its logarithm, so zooming in and out feel the same */

export interface Moving {
  at: number;
  speed: number;
}

/** one step of a spring that never overshoots, from wherever it is and however fast it goes */
export function spring({ at, speed }: Moving, to: number, dt: number, response: number): Moving {
  const w = (2 * Math.PI) / response;
  const off = at - to;
  const pull = speed + w * off;
  const fade = Math.exp(-w * dt);
  return { at: to + (off + pull * dt) * fade, speed: (speed - w * pull * dt) * fade };
}

/** one step of gliding: it slows down inside the edges and is drawn back from beyond them */
export function glide(now: Moving, edge: number, dt: number, friction: number): Moving {
  const inside = clamp(now.at, -edge, edge);
  if (now.at !== inside) {
    const next = spring(now, inside, dt, 0.4);
    const done = Math.abs(next.at - inside) < 0.3 && Math.abs(next.speed) < 10;
    return done ? { at: inside, speed: 0 } : next;
  }
  const fade = Math.exp(-friction * dt);
  const speed = now.speed * fade;
  return {
    at: now.at + (now.speed * (1 - fade)) / friction,
    speed: Math.abs(speed) < 5 ? 0 : speed,
  };
}

const GIVE = 0.55;
/** past an edge the picture follows less and less, and never further than the pane is wide */
export function resist(at: number, edge: number, pane: number): number {
  const over = Math.abs(at) - edge;
  if (over <= 0) return at;
  return Math.sign(at) * (edge + (over * pane * GIVE) / (pane + GIVE * over));
}

/** where the hand must be for the picture to be here: what resist did, undone */
export function unresist(at: number, edge: number, pane: number): number {
  const over = Math.min(Math.abs(at) - edge, pane * 0.95);
  if (over <= 0) return at;
  return Math.sign(at) * (edge + (over * pane) / (GIVE * (pane - over)));
}

/** how far the middle of a picture may leave the middle of its pane */
export const reach = (size: number, scale: number, pane: number): number =>
  Math.max(0, (size * scale - pane) / 2);

/** the largest scale that shows all of it with some air around, and never more than life size */
export const fitting = (size: [number, number], pane: [number, number], air: number): number =>
  Math.min(1, Math.max(1, pane[0] - 2 * air) / size[0], Math.max(1, pane[1] - 2 * air) / size[1]);

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);
