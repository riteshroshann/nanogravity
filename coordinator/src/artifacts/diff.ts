/** where line i of `a` matches line j of `b`, by Myers' method; null when they are too different */
function matches(a: string[], b: string[]): [number, number][] | null {
  const LIMIT = 1500;
  const max = Math.min(a.length + b.length, LIMIT);
  const offset = max + 1;
  let reach = new Int32Array(2 * max + 3);
  const trail: Int32Array[] = [];
  for (let d = 0; d <= max; d++) {
    trail.push(reach.slice());
    const next = reach.slice();
    for (let k = -d; k <= d; k += 2) {
      const left = reach[offset + k - 1] ?? 0;
      const up = reach[offset + k + 1] ?? 0;
      let x = k === -d || (k !== d && left < up) ? up : left + 1;
      while (x < a.length && x - k < b.length && a[x] === b[x - k]) x++;
      next[offset + k] = x;
      if (x >= a.length && x - k >= b.length) return walk(trail, a, b, offset);
    }
    reach = next;
  }
  return null;
}

function walk(trail: Int32Array[], a: string[], b: string[], offset: number): [number, number][] {
  const pairs: [number, number][] = [];
  let x = a.length;
  let y = b.length;
  for (let d = trail.length - 1; d >= 0; d--) {
    const reach = trail[d] as Int32Array;
    const k = x - y;
    const left = reach[offset + k - 1] ?? 0;
    const up = reach[offset + k + 1] ?? 0;
    const from = k === -d || (k !== d && left < up) ? k + 1 : k - 1;
    const startX = d === 0 ? 0 : (reach[offset + from] ?? 0);
    const startY = d === 0 ? 0 : startX - from;
    while (x > startX && y > startY && x > 0 && y > 0 && a[x - 1] === b[y - 1]) {
      x--;
      y--;
      pairs.push([x, y]);
    }
    x = startX;
    y = startY;
  }
  return pairs.reverse();
}

export interface Diff {
  text: string;
  added: number;
  removed: number;
}

/** a unified diff with three lines around each change */
export function diff(before: string, after: string): Diff {
  if (before === after) return { text: "", added: 0, removed: 0 };
  const a = before ? before.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n") : [];
  const b = after ? after.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n") : [];
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  const [endA, endB] = [a.length - tail, b.length - tail];

  const lines: { sign: string; text: string; i: number; j: number }[] = [];
  let i = Math.max(0, head - 3);
  let j = i;
  const push = (sign: string) => {
    lines.push({ sign, text: (sign === "+" ? b[j] : a[i]) ?? "", i, j });
    if (sign !== "+") i++;
    if (sign !== "-") j++;
  };
  while (i < head) push(" ");
  // when the middle is too different to match up, it is replaced whole
  const kept = matches(a.slice(head, endA), b.slice(head, endB)) ?? [];
  for (const [x, y] of [...kept.map(([m, n]) => [m + head, n + head] as const), [endA, endB]]) {
    while (i < x) push("-");
    while (j < y) push("+");
    if (i < endA) push(" ");
  }
  for (let n = 0; n < Math.min(3, tail); n++) push(" ");

  return {
    text: hunks(lines),
    added: lines.filter((l) => l.sign === "+").length,
    removed: lines.filter((l) => l.sign === "-").length,
  };
}

function hunks(lines: { sign: string; text: string; i: number; j: number }[]): string {
  const near = lines.map((_, n) =>
    lines.slice(Math.max(0, n - 3), n + 4).some((l) => l.sign !== " "),
  );
  const out: string[] = [];
  for (let n = 0; n < lines.length; n++) {
    if (!near[n]) continue;
    let end = n;
    while (end < lines.length && near[end]) end++;
    const part = lines.slice(n, end);
    const first = part[0] as (typeof part)[number];
    const old = part.filter((l) => l.sign !== "+").length;
    const now = part.filter((l) => l.sign !== "-").length;
    out.push(`@@ -${old ? first.i + 1 : first.i},${old} +${now ? first.j + 1 : first.j},${now} @@`);
    for (const line of part) out.push(line.sign + line.text);
    n = end;
  }
  return out.join("\n");
}

export interface Hunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: string[];
}

export function fromHunks(list: Hunk[]): Diff {
  const lines = list.flatMap((h) => h.lines);
  return {
    text: list
      .map(
        (h) =>
          `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@\n${h.lines.join("\n")}`,
      )
      .join("\n"),
    added: lines.filter((l) => l.startsWith("+")).length,
    removed: lines.filter((l) => l.startsWith("-")).length,
  };
}
