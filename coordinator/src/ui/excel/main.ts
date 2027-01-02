import start from "@ironcalc/wasm";
import { broken, changed, connect } from "../paper";
import { Axis } from "./axis";
import { Book, inside } from "./book";
import { draw, inks, side, TOP, type View } from "./draw";
import { at, File, key } from "./file";
import { COLUMNS, letters, place, type Range, ROWS, range } from "./refs";

const svg = (path: string) =>
  `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${path}"/></svg>`;
const root = document.getElementById("root") as HTMLElement;
root.innerHTML = `
<div id="line">
  <input id="where" aria-label="Where you are. Type a place to go there" spellcheck="false" autocomplete="off">
  <input id="says" aria-label="What the cell holds" spellcheck="false" autocomplete="off">
  <span id="looks">
    <button id="bold" aria-pressed="false" title="Bold (Ctrl+B)">B</button>
    <button id="italic" aria-pressed="false" title="Italic (Ctrl+I)">I</button>
    <button id="percent" aria-pressed="false" title="As a percentage">%</button>
    <button id="money" aria-pressed="false" title="Two decimals, with thousands marked">.00</button>
  </span>
</div>
<div id="sheet">
  <canvas></canvas>
  <div id="scroll"><div id="size"></div></div>
  <textarea id="cell" rows="1" spellcheck="false" autocomplete="off" aria-label="Cell"></textarea>
</div>
<div id="say" role="status"></div>
<form id="find" role="search" hidden>
  <input id="words" placeholder="Find" aria-label="Find" spellcheck="false" autocomplete="off">
  <span id="count"></span>
  <button type="button" id="before" title="Previous (Shift+Enter)">${svg("M4 10l4-4 4 4")}</button>
  <button id="next" title="Next (Enter)">${svg("M4 6l4 4 4-4")}</button>
  <button type="button" id="close" title="Close (Esc)">${svg("M4.5 4.5l7 7M11.5 4.5l-7 7")}</button>
</form>
<div id="foot"><div id="tabs" role="tablist"></div><span id="sums"></span><span id="unseen"></span></div>`;

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = root.querySelector("canvas") as HTMLCanvasElement;
const ctx = canvas.getContext("2d", { alpha: false }) as CanvasRenderingContext2D;
const scroll = find("scroll");
const cell = find<HTMLTextAreaElement>("cell");
const says = find<HTMLInputElement>("says");
const where = find<HTMLInputElement>("where");
const words = find<HTMLInputElement>("words");

let ink = inks();
let view: View | undefined;
let readonly = false;
let opened: Uint8Array = new Uint8Array();
let touched = false;
/** "typing" began by typing over a cell, where arrows move on; "editing" went into it, where they don't */
let mode: "typing" | "editing" | null = null;
/** where a selection began, and where it has got to */
let from = { row: 1, column: 1 };
let to = { row: 1, column: 1 };
let places: { view: Pick<View, "chosen" | "active" | "x" | "y"> }[] = [];
let clip: { sheet: number; area: Range; text: string; cut: boolean } | null = null;
/** the stretch of a formula that pointing at cells fills in */
let pointing: { start: number; end: number; from: { row: number; column: number } } | null = null;

const engine = fetch(`${document.body.dataset.base}ironcalc.wasm`)
  .then((wasm) => wasm.arrayBuffer())
  .then((wasm) => start({ module_or_path: wasm }));

// ---- drawing

let due: number | null = null;
function redraw(): void {
  if (due !== null) return;
  due = requestAnimationFrame(() => {
    due = null;
    if (!view) return;
    const ratio = devicePixelRatio;
    const [w, h] = [Math.round(view.width * ratio), Math.round(view.height * ratio)];
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    draw(ctx, view, ink);
    sit();
  });
}

const merge = (row: number, col: number): Range | undefined => view?.merged.get(key(row, col));
const head = (v: View): number => side(v.rows.at(v.y + v.height));
const frozen = (v: View) => v.book.file.sheets[v.sheet]?.frozen ?? { rows: 0, columns: 0 };

/** where a cell is on the screen */
function box(row: number, col: number): { x: number; y: number; w: number; h: number } | undefined {
  if (!view) return;
  const { rows, columns } = view;
  const all = merge(row, col);
  const [r, c] = [all?.top ?? row, all?.left ?? col];
  const still = frozen(view);
  return {
    x: head(view) + columns.start(c) - (c > still.columns ? view.x : 0),
    y: TOP + rows.start(r) - (r > still.rows ? view.y : 0),
    w: columns.start((all?.right ?? c) + 1) - columns.start(c),
    h: rows.start((all?.bottom ?? r) + 1) - rows.start(r),
  };
}
/** which cell is under the pointer, and whether it is on a row's number or a column's letter */
function under(x: number, y: number) {
  if (!view) return;
  const { rows, columns } = view;
  const still = frozen(view);
  const left = head(view);
  const [fx, fy] = [x - left, y - TOP];
  const col = columns.at(fx < columns.start(still.columns + 1) ? Math.max(0, fx) : fx + view.x);
  const row = rows.at(fy < rows.start(still.rows + 1) ? Math.max(0, fy) : fy + view.y);
  return { row, column: col, onRows: fx < 0, onColumns: fy < 0 };
}

/** keeps the place to type over the cell */
function sit(): void {
  if (!view) return;
  const b = box(view.active.row, view.active.column);
  if (!b) return;
  const wide = mode ? Math.min(Math.max(b.w, cell.scrollWidth + 2, 40), view.width - b.x - 4) : b.w;
  Object.assign(cell.style, {
    transform: `translate(${b.x - 1}px, ${b.y - 1}px)`,
    width: `${mode ? Math.max(wide, b.w + 1) : 1}px`,
    height: `${mode ? Math.max(b.h + 1, cell.scrollHeight) : 1}px`,
  });
}

function measure(): void {
  if (!view) return;
  const area = find("sheet").getBoundingClientRect();
  Object.assign(view, { width: area.width, height: area.height });
  canvas.style.width = `${area.width}px`;
  canvas.style.height = `${area.height}px`;
  room();
  redraw();
}
/** there is always more sheet to scroll into */
function room(): void {
  if (!view) return;
  const its = view.book.file.sheets[view.sheet];
  const rows = Math.min(
    ROWS,
    Math.max(its?.rows ?? 0, view.active.row, view.rows.at(view.y + view.height)) + 60,
  );
  const columns = Math.min(
    COLUMNS,
    Math.max(its?.columns ?? 0, view.active.column, view.columns.at(view.x + view.width)) + 12,
  );
  const size = find("size");
  size.style.width = `${view.columns.start(columns + 1) + head(view)}px`;
  size.style.height = `${view.rows.start(rows + 1) + TOP}px`;
}
scroll.addEventListener("scroll", () => {
  if (!view) return;
  Object.assign(view, { x: scroll.scrollLeft, y: scroll.scrollTop });
  room();
  redraw();
});

// ---- choosing cells

/** grows an area until no merged one is cut */
function rounded(area: Range): Range {
  const all = new Set(view?.merged.values());
  let next = area;
  for (let again = true; again; ) {
    again = false;
    for (const m of all) {
      const apart =
        m.bottom < next.top || m.top > next.bottom || m.right < next.left || m.left > next.right;
      const held =
        m.top >= next.top &&
        m.bottom <= next.bottom &&
        m.left >= next.left &&
        m.right <= next.right;
      if (apart || held) continue;
      next = {
        top: Math.min(m.top, next.top),
        bottom: Math.max(m.bottom, next.bottom),
        left: Math.min(m.left, next.left),
        right: Math.max(m.right, next.right),
      };
      again = true;
    }
  }
  return next;
}
const between = (a: typeof from, b: typeof from): Range => ({
  top: Math.min(a.row, b.row),
  bottom: Math.max(a.row, b.row),
  left: Math.min(a.column, b.column),
  right: Math.max(a.column, b.column),
});

function go(row: number, col: number, extend = false): void {
  if (!view) return;
  to = { row: Math.min(ROWS, Math.max(1, row)), column: Math.min(COLUMNS, Math.max(1, col)) };
  if (!extend) {
    const all = merge(to.row, to.column);
    from = all ? { row: all.top, column: all.left } : to;
    view.active = from;
  }
  view.chosen = rounded(between(from, to));
  reveal(to.row, to.column);
  tell();
}
function choose(area: Range, active = { row: area.top, column: area.left }): void {
  if (!view) return;
  from = active;
  to = { row: area.bottom, column: area.right };
  view.active = active;
  view.chosen = area;
  tell();
}
function reveal(row: number, col: number): void {
  const b = box(row, col);
  if (!view || !b) return;
  const still = frozen(view);
  const left = head(view) + view.columns.start(still.columns + 1);
  const top = TOP + view.rows.start(still.rows + 1);
  const [right, bottom] = [view.width - 12, view.height - 12];
  room();
  if (col > still.columns)
    if (b.x < left) scroll.scrollLeft += b.x - left;
    else if (b.x + b.w > right) scroll.scrollLeft += Math.min(b.x + b.w - right, b.x - left);
  if (row > still.rows)
    if (b.y < top) scroll.scrollTop += b.y - top;
    else if (b.y + b.h > bottom) scroll.scrollTop += Math.min(b.y + b.h - bottom, b.y - top);
}

let counting = 0;
/** says where you are and what is there */
function tell(): void {
  if (!view) return;
  const { book, sheet, active, chosen } = view;
  const k = key(active.row, active.column);
  const [high, wide] = [chosen.bottom - chosen.top + 1, chosen.right - chosen.left + 1];
  const name = place(active.row, active.column);
  const single = high * wide === 1 || !!merge(active.row, active.column);
  where.value = single
    ? name
    : high === ROWS
      ? `${letters(chosen.left)}:${letters(chosen.right)}`
      : wide === COLUMNS
        ? `${chosen.top}:${chosen.bottom}`
        : `${name}:${place(chosen.bottom, chosen.right)}`;
  if (!mode) {
    says.value = book.typed(sheet, k).replace(/\r?\n/g, " ");
    cell.value = "";
    cell.setAttribute("aria-label", `${name}, ${says.value || "empty"}`);
  }
  says.title = book.unsure[sheet]?.has(k)
    ? "Only Excel can work this one out. This is what it last came to."
    : "";
  const look = book.look(sheet, k);
  const press = (id: string, on: boolean) => find(id).setAttribute("aria-pressed", String(on));
  press("bold", !!look?.bold);
  press("italic", !!look?.italic);
  press("percent", !!look?.format.includes("%"));
  press("money", look?.format === "#,##0.00");
  clearTimeout(counting);
  counting = window.setTimeout(() => {
    if (!view) return;
    const { count, sum, average } =
      high * wide > 1 ? book.sums(sheet, chosen) : { count: 0, sum: "", average: "" };
    find("sums").innerHTML =
      count > 1
        ? `<span>Sum <b>${sum}</b></span><span>Average <b>${average}</b></span><span>Count <b>${count}</b></span>`
        : "";
  }, 60);
  redraw();
}

let hush = 0;
function say(what: unknown): void {
  const note = find("say");
  note.textContent = what instanceof Error ? what.message : String(what);
  note.classList.add("on");
  clearTimeout(hush);
  hush = window.setTimeout(() => note.classList.remove("on"), 4200);
}

// ---- changing cells

/** makes a change, or says why not */
function make(change: (book: Book, sheet: number) => void): boolean {
  if (!view) return false;
  if (readonly) {
    say("This file can only be read.");
    return false;
  }
  try {
    change(view.book, view.sheet);
  } catch (error) {
    say(error);
    return false;
  }
  touched = true;
  changed();
  tell();
  return true;
}

function begin(how: "typing" | "editing", text?: string): void {
  if (!view || mode) return;
  const why = readonly
    ? "This file can only be read."
    : view.book.closed(view.sheet, key(view.active.row, view.active.column));
  if (why) {
    cell.value = "";
    say(why);
    return;
  }
  mode = how;
  cell.value = text ?? view.book.typed(view.sheet, key(view.active.row, view.active.column));
  says.value = cell.value;
  cell.classList.add("on");
  redraw();
}
function stop(): void {
  mode = null;
  find("say").classList.remove("on");
  pointing = null;
  cell.classList.remove("on");
  cell.value = "";
  cell.focus({ preventScroll: true });
  tell();
}
/** takes what was typed. When it can't be, it stays to be put right */
function take(): boolean {
  if (!mode || !view) return true;
  const k = key(view.active.row, view.active.column);
  const text = cell.value;
  if (
    text !== view.book.typed(view.sheet, k) &&
    !make((book, sheet) => book.type(sheet, [[k, text]]))
  )
    return false;
  stop();
  return true;
}
function step(down: number, across: number, extend = false): void {
  if (!view) return;
  const now = extend ? to : view.active;
  const all = extend ? undefined : merge(now.row, now.column);
  let row = down > 0 ? (all?.bottom ?? now.row) + down : now.row + down;
  let col = across > 0 ? (all?.right ?? now.column) + across : now.column + across;
  while (down && row > 1 && row < ROWS && !view.rows.size(row)) row += Math.sign(down);
  while (across && col > 1 && col < COLUMNS && !view.columns.size(col)) col += Math.sign(across);
  go(row, col, extend);
}
/** to the end of what is filled, or to the next that is */
function leap(down: number, across: number, extend: boolean): void {
  if (!view) return;
  const { book, sheet } = view;
  const its = book.file.sheets[sheet];
  let { row, column: col } = extend ? to : view.active;
  const full = (r: number, c: number) => {
    const it = book.cell(sheet, key(r, c));
    return !!it && (!!it.value || it.formula !== undefined);
  };
  const [lastRow, lastColumn] = [Math.max(its?.rows ?? 1, row), Math.max(its?.columns ?? 1, col)];
  const ok = (r: number, c: number) => r >= 1 && c >= 1 && r <= lastRow && c <= lastColumn;
  const run = full(row, col) && full(row + down, col + across);
  do {
    row += down;
    col += across;
  } while (
    ok(row + down, col + across) &&
    (run ? full(row + down, col + across) : !full(row, col))
  );
  go(Math.max(1, row), Math.max(1, col), extend);
}

cell.addEventListener("input", () => {
  if (!mode && cell.value) begin("typing", cell.value);
  if (!mode) return;
  says.value = cell.value;
  pointing = null;
  redraw();
});
says.addEventListener("focus", () => begin("editing"));
says.addEventListener("input", () => {
  cell.value = says.value;
  redraw();
});

const MOVES: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};
function typed(e: KeyboardEvent): void {
  if (e.isComposing) return;
  const move = MOVES[e.key];
  const ends =
    e.key === "Enter" && !e.altKey
      ? ([e.shiftKey ? -1 : 1, 0] as const)
      : e.key === "Tab"
        ? ([0, e.shiftKey ? -1 : 1] as const)
        : undefined;
  if (e.key === "Escape") stop();
  else if (e.key === "Enter" && e.altKey && e.target === cell) {
    cell.setRangeText("\n", cell.selectionStart, cell.selectionEnd, "end");
    says.value = cell.value;
    redraw();
  } else if (ends) {
    if (take()) step(ends[0], ends[1]);
  } else if (e.key === "F2") mode = mode === "typing" ? "editing" : "typing";
  else if (move && mode === "typing" && !e.ctrlKey && !/^[=+]/.test(cell.value)) {
    if (take()) step(move[0], move[1]);
  } else return;
  e.preventDefault();
}
says.addEventListener("keydown", typed);

cell.addEventListener("keydown", (e) => {
  if (mode) return typed(e);
  if (!view || e.isComposing) return;
  const { chosen, active } = view;
  const move = MOVES[e.key];
  const ctrl = e.ctrlKey || e.metaKey;
  const page = Math.max(1, Math.floor((view.height - TOP) / view.rows.usual) - 2);
  const its = view.book.file.sheets[view.sheet];
  const letter = ctrl && !e.altKey ? e.key.toLowerCase() : "";
  if (move) (ctrl ? leap : step)(move[0], move[1], e.shiftKey);
  else if (e.key === "Enter") step(e.shiftKey ? -1 : 1, 0);
  else if (e.key === "Tab") step(0, e.shiftKey ? -1 : 1);
  else if (e.key === "PageDown") ctrl ? turn(1) : step(page, 0, e.shiftKey);
  else if (e.key === "PageUp") ctrl ? turn(-1) : step(-page, 0, e.shiftKey);
  else if (e.key === "Home") go(ctrl ? 1 : (e.shiftKey ? to : active).row, 1, e.shiftKey);
  else if (e.key === "End" && ctrl) go(its?.rows || 1, its?.columns || 1, e.shiftKey);
  else if (e.key === "F2") {
    begin("editing");
    cell.setSelectionRange(cell.value.length, cell.value.length);
  } else if (e.key === "Delete" || e.key === "Backspace")
    make((book, sheet) => book.clear(sheet, inside(book, sheet, chosen)));
  else if (e.key === "Escape") {
    clip = null;
    return;
  } else if (letter === "a")
    choose(
      {
        top: 1,
        left: 1,
        bottom: Math.max(its?.rows ?? 1, 1),
        right: Math.max(its?.columns ?? 1, 1),
      },
      active,
    );
  else if (letter === "z" && !e.shiftKey) back("undo");
  else if (letter === "y" || letter === "z") back("redo");
  else if (letter === "b") press("bold");
  else if (letter === "i") press("italic");
  else if (letter === "d" && chosen.bottom > chosen.top)
    make((book, sheet) =>
      book.copy(sheet, { ...chosen, bottom: chosen.top }, sheet, {
        ...chosen,
        top: chosen.top + 1,
      }),
    );
  else if (letter === "r" && chosen.right > chosen.left)
    make((book, sheet) =>
      book.copy(sheet, { ...chosen, right: chosen.left }, sheet, {
        ...chosen,
        left: chosen.left + 1,
      }),
    );
  else return;
  e.preventDefault();
});

function back(way: "undo" | "redo"): void {
  if (!view || readonly) return;
  const step = view.book[way]();
  if (!step) return;
  touched = true;
  changed();
  if (step.sheet !== view.sheet) show(step.sheet);
  const spots = [...step.before.keys()].map(at);
  const [rows, columns] = [spots.map(([r]) => r), spots.map(([, c]) => c)];
  const least = (all: number[]) => all.reduce((a, b) => Math.min(a, b));
  const most = (all: number[]) => all.reduce((a, b) => Math.max(a, b));
  choose({ top: least(rows), left: least(columns), bottom: most(rows), right: most(columns) });
  reveal(view.active.row, view.active.column);
}

function press(id: "bold" | "italic" | "percent" | "money"): void {
  if (!view || !take()) return;
  const { chosen, active } = view;
  const look = view.book.look(view.sheet, key(active.row, active.column));
  const how = {
    bold: { bold: !look?.bold },
    italic: { italic: !look?.italic },
    percent: { format: look?.format.includes("%") ? "general" : "0%" },
    money: { format: look?.format === "#,##0.00" ? "general" : "#,##0.00" },
  }[id];
  make((book, sheet) => book.restyle(sheet, inside(book, sheet, chosen), how));
}
for (const id of ["bold", "italic", "percent", "money"] as const) {
  find(id).onmousedown = (e) => e.preventDefault();
  find(id).onclick = () => press(id);
}

where.addEventListener("keydown", (e) => {
  if (e.key === "Escape") stop();
  if (e.key !== "Enter") return;
  e.preventDefault();
  const area = range(where.value);
  if (!area) return say("That isn't a place in the sheet. Try B12 or A1:C9.");
  choose(area);
  reveal(area.top, area.left);
  cell.focus({ preventScroll: true });
});
where.addEventListener("focus", () => where.select());

// ---- copying

const quoted = (text: string): string =>
  /["\t\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
function table(text: string): string[][] {
  const rows: string[][] = [[""]];
  for (const [, quote, plain, end] of text
    .replace(/\r\n?/g, "\n")
    .matchAll(/(?:"((?:[^"]|"")*)"(?=[\t\n]|$)|([^\t\n]*))(\t|\n|$)/g)) {
    const row = rows.at(-1) as string[];
    row[row.length - 1] = quote?.replaceAll('""', '"') ?? plain ?? "";
    if (end === "\t") row.push("");
    else if (end === "\n") rows.push([""]);
    else break;
  }
  if (rows.length > 1 && rows.at(-1)?.join("") === "") rows.pop();
  return rows;
}
function copied(e: ClipboardEvent, cut: boolean): void {
  if (mode || !view || e.target !== cell) return;
  e.preventDefault();
  const { book, sheet, chosen } = view;
  const its = book.file.sheets[sheet];
  const area = {
    ...chosen,
    bottom: Math.min(chosen.bottom, Math.max(its?.rows ?? 1, chosen.top, view.active.row)),
    right: Math.min(chosen.right, Math.max(its?.columns ?? 1, chosen.left, view.active.column)),
  };
  const shown = book.show(sheet, area);
  const lines: string[] = [];
  for (let row = area.top; row <= area.bottom; row++) {
    const line: string[] = [];
    for (let col = area.left; col <= area.right; col++)
      line.push(quoted(shown.get(key(row, col))?.text ?? ""));
    lines.push(line.join("\t"));
  }
  const text = lines.join("\n");
  e.clipboardData?.setData("text/plain", text);
  clip = { sheet, area, text, cut };
}
document.addEventListener("copy", (e) => copied(e, false));
document.addEventListener("cut", (e) => copied(e, true));
document.addEventListener("paste", (e) => {
  if (mode || !view || e.target !== cell) return;
  e.preventDefault();
  const text = e.clipboardData?.getData("text/plain") ?? "";
  const { chosen } = view;
  const { top, left } = chosen;
  const same = clip && text.replace(/\r\n/g, "\n") === clip.text ? clip : null;
  if (!text && !same) return;
  const all = same ? [] : table(text);
  const high = same ? same.area.bottom - same.area.top + 1 : all.length;
  const wide = same
    ? same.area.right - same.area.left + 1
    : Math.max(...all.map((row) => row.length));
  // one thing fills everything chosen, as often as it fits
  const [down, across] = [chosen.bottom - top + 1, chosen.right - left + 1];
  const fills = down % high === 0 && across % wide === 0 && !same?.cut;
  const area = {
    top,
    left,
    bottom: Math.min(ROWS, top + (fills ? down : high) - 1),
    right: Math.min(COLUMNS, left + (fills ? across : wide) - 1),
  };
  const done = make((book, sheet) => {
    if (same?.cut && same.sheet === sheet) book.move(sheet, same.area, top, left);
    else if (same) book.copy(same.sheet, same.area, sheet, area);
    else {
      const inputs: [number, string][] = [];
      for (let row = area.top; row <= area.bottom; row++)
        for (let col = area.left; col <= area.right; col++)
          inputs.push([key(row, col), all[(row - top) % high]?.[(col - left) % wide] ?? ""]);
      book.type(sheet, inputs);
    }
  });
  if (!done) return;
  if (same?.cut) clip = null;
  choose(area);
});

// ---- the pointer

/** whether pointing at a cell now would put its name into the formula being typed */
function names(): boolean {
  if (!mode || !cell.value.startsWith("=")) return false;
  return (
    !!pointing || /[=+\-*/^&<>(,:;]\s*$/.test(cell.value.slice(0, field().selectionStart ?? 0))
  );
}
const field = () => (document.activeElement === says ? says : cell);
function point(spot: { row: number; column: number }, extend: boolean): void {
  const into = field();
  const caret = into.selectionStart ?? into.value.length;
  pointing ??= { start: caret, end: caret, from: spot };
  if (!extend) pointing.from = spot;
  const area = between(pointing.from, spot);
  const name =
    place(area.top, area.left) +
    (area.top === area.bottom && area.left === area.right
      ? ""
      : `:${place(area.bottom, area.right)}`);
  into.setRangeText(name, pointing.start, pointing.end, "end");
  pointing.end = pointing.start + name.length;
  cell.value = into.value;
  says.value = into.value;
  redraw();
}

let pull: ((e: PointerEvent) => void) | null = null;
let last: PointerEvent | null = null;
scroll.addEventListener("pointerdown", (e) => {
  if (!view || e.button) return;
  const area = scroll.getBoundingClientRect();
  const spot = under(e.clientX - area.left, e.clientY - area.top);
  // the bars at the edges are for scrolling
  if (
    !spot ||
    e.offsetX > scroll.scrollLeft + scroll.clientWidth ||
    e.offsetY > scroll.scrollTop + scroll.clientHeight
  )
    return;
  e.preventDefault();
  if (names()) {
    point(spot, e.shiftKey);
    pull = (to) => {
      const next = under(to.clientX - area.left, to.clientY - area.top);
      if (next) point(next, true);
    };
  } else {
    if (!take()) return;
    cell.focus({ preventScroll: true });
    const all = (spot: { row: number; column: number }): Range | undefined => {
      const line = between(from, spot);
      if (whole === "rows") return { ...line, left: 1, right: COLUMNS };
      if (whole === "columns") return { ...line, top: 1, bottom: ROWS };
      return undefined;
    };
    const whole =
      spot.onRows && spot.onColumns
        ? "all"
        : spot.onRows
          ? "rows"
          : spot.onColumns
            ? "columns"
            : null;
    if (whole === "all") return choose({ top: 1, left: 1, bottom: ROWS, right: COLUMNS });
    if (whole) {
      if (!e.shiftKey)
        from = {
          row: whole === "columns" ? 1 : spot.row,
          column: whole === "rows" ? 1 : spot.column,
        };
      const area = all(spot);
      if (area) {
        const first = from;
        choose(area, first);
      }
    } else go(spot.row, spot.column, e.shiftKey);
    pull = (at) => {
      const next = under(at.clientX - area.left, at.clientY - area.top);
      if (!next || !view) return;
      const line = all(next);
      if (line) {
        view.chosen = line;
        tell();
      } else if (next.row !== to.row || next.column !== to.column) go(next.row, next.column, true);
    };
  }
  scroll.setPointerCapture(e.pointerId);
  last = e;
  carry();
});
/** past the edge it keeps going, faster the further out */
function carry(): void {
  if (!pull || !last || !view) return;
  const area = scroll.getBoundingClientRect();
  const past = (at: number, low: number, high: number) =>
    at < low ? at - low : at > high ? at - high : 0;
  const [dx, dy] = [
    past(last.clientX, area.left + head(view), area.right),
    past(last.clientY, area.top + TOP, area.bottom),
  ];
  if (dx || dy) {
    scroll.scrollBy(dx / 3, dy / 3);
    pull(last);
  }
  requestAnimationFrame(carry);
}
scroll.addEventListener("pointermove", (e) => {
  last = e;
  pull?.(e);
});
for (const end of ["pointerup", "pointercancel"]) scroll.addEventListener(end, () => (pull = null));
scroll.addEventListener("dblclick", () => {
  begin("editing");
  cell.setSelectionRange(cell.value.length, cell.value.length);
});

// ---- sheets

function show(sheet: number): void {
  const { book } = view ?? {};
  if (!view || !book) return;
  places[view.sheet] = { view: { chosen: view.chosen, active: view.active, x: view.x, y: view.y } };
  put(book, sheet);
}
function turn(by: number): void {
  const open = view?.book.file.sheets.flatMap((s, i) => (s.hidden ? [] : i)) ?? [];
  const next = open[open.indexOf(view?.sheet ?? 0) + by];
  if (next !== undefined && take()) show(next);
}
function put(book: Book, sheet: number): void {
  const its = book.file.sheets[sheet];
  if (!its) return;
  const widths = new Map<number, number>();
  for (const { from, to, width } of its.widths)
    if (width !== its.width)
      for (let i = from; i <= Math.min(to, from + 2000); i++) widths.set(i, width);
  const merged = new Map<number, Range>();
  for (const all of its.merged)
    for (let row = all.top; row <= Math.min(all.bottom, all.top + 2000); row++)
      for (let col = all.left; col <= Math.min(all.right, all.left + 200); col++)
        merged.set(key(row, col), all);
  const kept = places[sheet]?.view;
  view = {
    book,
    sheet,
    rows: new Axis(its.height, its.heights, ROWS),
    columns: new Axis(its.width, widths, COLUMNS),
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    chosen: kept?.chosen ?? { top: 1, left: 1, bottom: 1, right: 1 },
    active: kept?.active ?? { row: 1, column: 1 },
    merged,
    found: new Set(),
  };
  from = view.active;
  to = { row: view.chosen.bottom, column: view.chosen.right };
  find("tabs").replaceChildren(
    ...book.file.sheets.flatMap(({ name, hidden }, i) => {
      if (hidden) return [];
      const tab = document.createElement("button");
      tab.textContent = name;
      tab.role = "tab";
      tab.ariaSelected = String(i === sheet);
      tab.onmousedown = (e) => e.preventDefault();
      tab.onclick = () => take() && show(i);
      return tab;
    }),
  );
  find("tabs")
    .querySelector('[aria-selected="true"]')
    ?.scrollIntoView({ inline: "nearest", block: "nearest" });
  measure();
  scroll.scrollTo(kept?.x ?? 0, kept?.y ?? 0);
  Object.assign(view, { x: scroll.scrollLeft, y: scroll.scrollTop });
  if (!find("find").hidden) look();
  tell();
}

// ---- finding

let hits: number[] = [];
function look(): void {
  if (!view) return;
  const its = view.book.file.sheets[view.sheet];
  const what = words.value.trim().toLowerCase();
  const all = what
    ? view.book.show(view.sheet, {
        top: 1,
        left: 1,
        bottom: Math.max(1, its?.rows ?? 1),
        right: Math.max(1, its?.columns ?? 1),
      })
    : new Map();
  hits = [...all]
    .filter(([, { text }]) => text.toLowerCase().includes(what))
    .map(([k]) => k)
    .sort((a, b) => a - b);
  view.found = new Set(hits);
  count();
  redraw();
}
function count(): void {
  const now = view ? hits.indexOf(key(view.active.row, view.active.column)) + 1 : 0;
  find("count").textContent = !words.value.trim()
    ? ""
    : !hits.length
      ? "None"
      : now
        ? `${now} of ${hits.length}`
        : String(hits.length);
}
function next(by: 1 | -1): void {
  if (!view || !hits.length) return;
  const here = key(view.active.row, view.active.column);
  const k =
    (by > 0 ? hits.find((h) => h > here) : hits.findLast((h) => h < here)) ??
    hits.at(by > 0 ? 0 : -1) ??
    0;
  const [row, col] = at(k);
  go(row, col);
  count();
}
function search(open: boolean): void {
  find("find").hidden = !open;
  if (open) {
    words.select();
    words.focus();
    look();
    return;
  }
  view?.found.clear();
  cell.focus({ preventScroll: true });
  redraw();
}
words.addEventListener("input", () => {
  look();
  if (view && hits.length && !view.found.has(key(view.active.row, view.active.column))) next(1);
});
words.addEventListener("keydown", (e) => {
  if (e.key === "Escape") search(false);
  else if (e.key === "Enter") next(e.shiftKey ? -1 : 1);
  else return;
  e.preventDefault();
});
find<HTMLFormElement>("find").onsubmit = (e) => {
  e.preventDefault();
  next(1);
};
find("before").onclick = () => next(-1);
find("close").onclick = () => search(false);
document.addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "f" || !view) return;
  e.preventDefault();
  if (take()) search(true);
});
addEventListener(
  "focus",
  () => document.activeElement === document.body && cell.focus({ preventScroll: true }),
);

new ResizeObserver(measure).observe(find("sheet"));
new MutationObserver(() => {
  ink = inks();
  redraw();
}).observe(document.body, { attributes: true, attributeFilter: ["class"] });
document.fonts.ready.then(redraw);
document.fonts.load('420 14px "Artifacts"').then(redraw, redraw);

// ---- the document

async function open(bytes: Uint8Array, only: boolean): Promise<void> {
  await engine;
  const book = new Book(new File(bytes));
  const was = view;
  if (mode) stop();
  readonly = only;
  opened = bytes;
  touched = false;
  clip = null;
  // a newer version of the same file opens where you were
  const first = book.file.sheets.findIndex((s) => !s.hidden);
  const now =
    was && book.file.sheets[was.sheet] && !book.file.sheets[was.sheet]?.hidden ? was.sheet : first;
  if (was)
    places[was.sheet] = { view: { chosen: was.chosen, active: was.active, x: was.x, y: was.y } };
  else places = [];
  root.classList.toggle("readonly", only);
  const { unseen } = book.file;
  find("unseen").textContent = unseen.length ? `${unseen.join(" and ")} kept, not shown` : "";
  put(book, Math.max(0, now));
  was?.book.free();
  cell.focus({ preventScroll: true });
}

async function save(quiet: boolean): Promise<Uint8Array> {
  if (!quiet && !take()) throw new Error("A formula isn't finished yet. Finish it or press Esc.");
  if (!touched || !view) return opened;
  return view.book.write();
}

engine.catch((error) => broken(String(error)));
connect({ open, save });
