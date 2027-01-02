import type { Axis } from "./axis";
import type { Book } from "./book";
import { key } from "./file";
import { letters, type Range, within } from "./refs";

/** draws a sheet: what stays in place first, then each part that scrolls, each in its own frame */

export interface View {
  book: Book;
  sheet: number;
  rows: Axis;
  columns: Axis;
  x: number;
  y: number;
  width: number;
  height: number;
  chosen: Range;
  active: { row: number; column: number };
  /** every cell of a merged area, and the area */
  merged: Map<number, Range>;
  found: Set<number>;
}

export const TOP = 24;
export const side = (row: number): number => Math.max(40, String(row).length * 7 + 18);

const LETTERS = '"YouTube Marquee", "Artifacts", sans-serif';
const PAD = 6;

interface Ink {
  ground: string;
  ink: string;
  soft: string;
  line: string;
  strong: string;
  edge: string;
  band: string;
  chosen: string;
  found: string;
}
export function inks(): Ink {
  const look = getComputedStyle(document.body);
  const paint = document.createElement("canvas").getContext("2d");
  const colour = (name: string) => look.getPropertyValue(name).trim();
  const [ground, ink] = [colour("--bg") || "#fff", colour("--fg") || "#000"];
  const mix = (share: number) => {
    if (!paint) return ink;
    paint.globalAlpha = 1;
    paint.fillStyle = ground;
    paint.fillRect(0, 0, 1, 1);
    paint.globalAlpha = share;
    paint.fillStyle = ink;
    paint.fillRect(0, 0, 1, 1);
    const [r, g, b] = paint.getImageData(0, 0, 1, 1).data;
    return `rgb(${r} ${g} ${b})`;
  };
  return {
    ground: mix(0),
    ink: mix(1),
    soft: mix(0.62),
    line: mix(0.1),
    strong: mix(0.55),
    edge: mix(0.24),
    band: mix(0.035),
    chosen: mix(0.14),
    found: "rgb(255 214 0 / 38%)",
  };
}

const dark = (hex: string): boolean => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 < 140;
};

export function draw(ctx: CanvasRenderingContext2D, view: View, ink: Ink): void {
  const { rows, columns, width, height, x, y } = view;
  const its = view.book.file.sheets[view.sheet];
  if (!its) return;
  const { frozen } = its;
  const ends = rows.at(y + height);
  const left = side(ends);
  const [still, high] = [columns.start(frozen.columns + 1), rows.start(frozen.rows + 1)];
  ctx.fillStyle = ink.ground;
  ctx.fillRect(0, 0, width, height);

  const across = (from: number, far: number, to: number): [number, number, number] => [
    from,
    columns.at(far),
    to,
  ];
  const down = (from: number, far: number, to: number): [number, number, number] => [
    from,
    rows.at(far),
    to,
  ];
  // what scrolls starts after what doesn't
  const moving = {
    columns: across(columns.at(still + x), still + x + Math.max(0, width - left - still), left - x),
    rows: down(rows.at(high + y), high + y + Math.max(0, height - TOP - high), TOP - y),
  };
  const fixed = {
    columns: [1, frozen.columns, left] as const,
    rows: [1, frozen.rows, TOP] as const,
  };
  const part = (
    r: readonly number[],
    c: readonly number[],
    box: [number, number, number, number],
  ) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(...box);
    ctx.clip();
    cells(ctx, view, ink, r as [number, number, number], c as [number, number, number]);
    ctx.restore();
  };
  part(moving.rows, moving.columns, [left + still, TOP + high, width, height]);
  if (frozen.rows) part(fixed.rows, moving.columns, [left + still, TOP, width, high]);
  if (frozen.columns) part(moving.rows, fixed.columns, [left, TOP + high, still, height]);
  if (frozen.rows && frozen.columns) part(fixed.rows, fixed.columns, [left, TOP, still, high]);

  heads(ctx, view, ink, left, [fixed, moving], still, high);
  ctx.fillStyle = ink.edge;
  if (frozen.rows) ctx.fillRect(0, TOP + high - 1, width, 1);
  if (frozen.columns) ctx.fillRect(left + still - 1, 0, 1, height);
}

function cells(
  ctx: CanvasRenderingContext2D,
  { book, sheet, rows, columns, chosen, active, merged, found }: View,
  ink: Ink,
  [top, bottom, dy]: [number, number, number],
  [left, right, dx]: [number, number, number],
): void {
  if (bottom < top || right < left) return;
  const its = book.file.sheets[sheet];
  // a long text can start left of what is seen
  const from = Math.max(1, left - 12);
  const shown = book.show(sheet, { top, left: from, bottom, right });
  const box = (row: number, col: number, all?: Range): [number, number, number, number] => {
    const [x, y] = [columns.start(all?.left ?? col) + dx, rows.start(all?.top ?? row) + dy];
    return [
      x,
      y,
      columns.start((all?.right ?? col) + 1) + dx - x,
      rows.start((all?.bottom ?? row) + 1) + dy - y,
    ];
  };
  if (its?.lines) {
    ctx.fillStyle = ink.line;
    for (let row = top; row <= bottom; row++)
      ctx.fillRect(
        columns.start(left) + dx,
        rows.start(row + 1) + dy - 1,
        columns.start(right + 1) - columns.start(left),
        1,
      );
    for (let col = left; col <= right; col++)
      ctx.fillRect(
        columns.start(col + 1) + dx - 1,
        rows.start(top) + dy,
        1,
        rows.start(bottom + 1) - rows.start(top),
      );
  }
  const areas = new Set<Range>();
  const each = (use: (row: number, col: number, all: Range | undefined) => void) => {
    areas.clear();
    for (let row = top; row <= bottom; row++) {
      if (!rows.size(row)) continue;
      for (let col = from; col <= right; col++) {
        if (!columns.size(col)) continue;
        const all = merged.get(key(row, col));
        if (all && areas.has(all)) continue;
        if (all) areas.add(all);
        use(all?.top ?? row, all?.left ?? col, all);
      }
    }
  };
  each((row, col, all) => {
    const k = key(row, col);
    const look = book.look(sheet, k);
    if (look?.fill || all) {
      const [x, y, w, h] = box(row, col, all);
      ctx.fillStyle = look?.fill ?? ink.ground;
      // the line of the cell before stays
      ctx.fillRect(
        look?.fill ? x - 1 : x,
        look?.fill ? y - 1 : y,
        look?.fill ? w + 1 : w - 1,
        look?.fill ? h + 1 : h - 1,
      );
    }
    if (found.has(k)) {
      ctx.fillStyle = ink.found;
      ctx.fillRect(...box(row, col, all));
    }
  });
  const single = chosen.top === chosen.bottom && chosen.left === chosen.right;
  const around = merged.get(key(active.row, active.column));
  if (!single && !(around && JSON.stringify(around) === JSON.stringify(chosen))) {
    const [x, y] = box(Math.max(chosen.top, top), Math.max(chosen.left, left));
    const [x2, y2, w2, h2] = box(Math.min(chosen.bottom, bottom), Math.min(chosen.right, right));
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, x2 + w2 - x, y2 + h2 - y);
    // the one being worked on stays clear
    ctx.rect(...box(active.row, active.column, around));
    ctx.clip("evenodd");
    ctx.globalAlpha = 0.09;
    ctx.fillStyle = ink.ink;
    if (x2 + w2 > x && y2 + h2 > y) ctx.fillRect(x, y, x2 + w2 - x, y2 + h2 - y);
    ctx.restore();
  }
  ctx.textBaseline = "alphabetic";
  each((row, col, all) => {
    const k = key(row, col);
    const look = book.look(sheet, k);
    const [x, y, w, h] = box(row, col, all);
    if (look?.edges.some(Boolean)) {
      ctx.fillStyle = ink.strong;
      const [t, r, b, l] = look.edges;
      if (t) ctx.fillRect(x - 1, y - 1, w + 1, 1);
      if (r) ctx.fillRect(x + w - 1, y - 1, 1, h + 1);
      if (b) ctx.fillRect(x - 1, y + h - 1, w + 1, 1);
      if (l) ctx.fillRect(x - 1, y - 1, 1, h + 1);
    }
    const cell =
      shown.get(k) ??
      (all && (row < top || col < from)
        ? book.show(sheet, { top: row, left: col, bottom: row, right: col }).get(k)
        : undefined);
    if (!cell?.text || !look) return;
    const size = Math.round((look.size / 11) * 13.5 * 2) / 2;
    ctx.font = `${look.italic ? "italic " : ""}${look.bold ? 640 : 420} ${size}px ${LETTERS}`;
    ctx.fontStretch = "semi-condensed";
    const own = cell.colour ?? look.ink;
    ctx.fillStyle = look.fill
      ? (own ?? (dark(look.fill) ? "#ffffff" : "#000000"))
      : readable(own, ink);
    if (book.unsure[sheet]?.has(k) && !look.fill) ctx.fillStyle = ink.soft;
    const align =
      look.align === "right" || look.align === "center" || look.align === "left"
        ? look.align
        : look.align === "centerContinuous"
          ? "center"
          : cell.side;
    const indent = look.indent * 9;
    const room = w - PAD * 2 - indent;
    let lines = cell.text.split(/\r?\n/);
    if (look.wrap && !cell.number) lines = lines.flatMap((line) => wrapped(ctx, line, room));
    else if (lines.length > 1 && !look.wrap) lines = [lines.join(" ")];
    const long = lines.length === 1 ? ctx.measureText(lines[0] ?? "").width : 0;
    let [clipLeft, clipRight] = [x, x + w - 1];
    if (long > room) {
      if (cell.number)
        lines = ["#".repeat(Math.max(1, Math.floor(room / ctx.measureText("#").width)))];
      else if (!look.wrap && !all) {
        // it runs on over what is empty
        const empty = (c: number) =>
          c >= 1 && !shown.get(key(row, c))?.text && !merged.has(key(row, c));
        const over = align === "center" ? (long - room) / 2 : long - room;
        if (align !== "right")
          for (let c = col + 1; c <= right + 1 && clipRight < x + w + over && empty(c); c++)
            clipRight += columns.size(c);
        if (align !== "left")
          for (let c = col - 1; c >= from && clipLeft > x - over && empty(c); c--)
            clipLeft -= columns.size(c);
      }
    }
    if (clipRight < columns.start(left) + dx) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(clipLeft, y, clipRight - clipLeft, h - 1);
    ctx.clip();
    ctx.textAlign = align as CanvasTextAlign;
    const px =
      align === "left" ? x + PAD + indent : align === "right" ? x + w - PAD - indent : x + w / 2;
    const tall = size * 1.3;
    const all2 = lines.length * tall;
    const first =
      look.up === "top"
        ? y + 2
        : look.up === "center"
          ? y + (h - all2) / 2
          : Math.max(y + (h - all2) / 2, y + h - all2 - 3);
    lines.forEach((line, i) => {
      const base = first + i * tall + size * 0.98;
      ctx.fillText(line, px, base);
      if (!look.underline && !look.strike) return;
      const wide = ctx.measureText(line).width;
      const start = align === "left" ? px : align === "right" ? px - wide : px - wide / 2;
      if (look.underline) ctx.fillRect(start, Math.round(base + 2), wide, 1);
      if (look.strike) ctx.fillRect(start, Math.round(base - size * 0.3), wide, 1);
    });
    ctx.restore();
  });

  const [x, y] = box(chosen.top, chosen.left);
  const [x2, y2, w2, h2] = box(chosen.bottom, chosen.right);
  ctx.strokeStyle = ink.ink;
  ctx.lineWidth = single || around ? 2 : 1;
  ctx.strokeRect(x - 0.5, y - 0.5, x2 + w2 - x, y2 + h2 - y);
}

/** a file's colours are chosen for white paper: black means the editor's own ink, and on a dark
 * ground the rest are lightened until they can be read */
function readable(own: string | undefined, ink: Ink): string {
  if (!own || /^#(000000|ffffff)$/i.test(own)) return ink.ink;
  if (!dark(hex(ink.ground)) || !dark(own)) return own;
  const parts = [1, 3, 5].map((i) => Number.parseInt(own.slice(i, i + 2), 16));
  return `rgb(${parts.map((c) => Math.round(c + (255 - c) * 0.5)).join(" ")})`;
}

const hex = (rgb: string): string =>
  `#${(rgb.match(/\d+/g) ?? [])
    .slice(0, 3)
    .map((n) => Number(n).toString(16).padStart(2, "0"))
    .join("")}`;

function wrapped(ctx: CanvasRenderingContext2D, text: string, room: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/(?<=\s)/)) {
    if (line && ctx.measureText((line + word).trimEnd()).width > room) {
      lines.push(line.trimEnd());
      line = "";
    }
    line += word;
  }
  return [...lines, line.trimEnd()];
}

type Part = { rows: readonly number[]; columns: readonly number[] };
function heads(
  ctx: CanvasRenderingContext2D,
  { rows, columns, width, height, chosen }: View,
  ink: Ink,
  left: number,
  parts: [Part, Part],
  still: number,
  high: number,
): void {
  ctx.fillStyle = ink.band;
  ctx.fillRect(0, 0, width, TOP);
  ctx.fillRect(0, 0, left, height);
  ctx.font = `520 11.5px ${LETTERS}`;
  ctx.fontStretch = "semi-condensed";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  parts.forEach(({ rows: [r0 = 1, r1 = 0, dy = 0], columns: [c0 = 1, c1 = 0, dx = 0] }, i) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(i ? left + still : left, 0, i ? width : still, TOP);
    ctx.clip();
    for (let col = c0; col <= c1; col++) {
      const [x, w] = [columns.start(col) + dx, columns.size(col)];
      if (!w) continue;
      const lit = within(chosen.top, col, chosen);
      if (lit) {
        ctx.fillStyle = ink.chosen;
        ctx.fillRect(x - 1, 0, w, TOP);
      }
      ctx.fillStyle = lit ? ink.ink : ink.soft;
      ctx.fillText(letters(col), x + w / 2, TOP / 2 + 0.5);
      ctx.fillStyle = ink.line;
      ctx.fillRect(x + w - 1, 0, 1, TOP);
    }
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, i ? TOP + high : TOP, left, i ? height : high);
    ctx.clip();
    for (let row = r0; row <= r1; row++) {
      const [y, h] = [rows.start(row) + dy, rows.size(row)];
      if (!h) continue;
      const lit = within(row, chosen.left, chosen);
      if (lit) {
        ctx.fillStyle = ink.chosen;
        ctx.fillRect(0, y - 1, left, h);
      }
      ctx.fillStyle = lit ? ink.ink : ink.soft;
      ctx.fillText(String(row), left / 2, y + h / 2);
      ctx.fillStyle = ink.line;
      ctx.fillRect(0, y + h - 1, left, 1);
    }
    ctx.restore();
  });
  ctx.fillStyle = ink.line;
  ctx.fillRect(0, TOP - 1, width, 1);
  ctx.fillRect(left - 1, 0, 1, height);
}
