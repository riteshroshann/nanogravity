import { Model } from "@ironcalc/wasm";
import { at, type Cell, type Change, type File, key, type Look, type Value } from "./file";
import { mentions, place, type Range, ROWS, range, shift, within } from "./refs";

/** a workbook being worked on: IronCalc works the formulas out, and the file it came from stays as it
 * was, next to a list of what has changed */

type Kept = Map<number, Cell | undefined>;
interface Step {
  sheet: number;
  before: Kept;
  after: Kept;
}
export interface Shown {
  text: string;
  /** numbers sit on the right, and what is true or wrong in the middle */
  side: "left" | "right" | "center";
  number: boolean;
  colour?: string;
}

/** enough digits to get every number back */
const EXACT = "0.0000000000000000E+00";
const [NUMBER, TEXT, TRUTH, ERROR] = [1, 2, 4, 16];
const ASIDE = "~nanogravity~";
/** these name things of their own, in a way only Excel can write down */
const OWN_NAMES = /(?<![\w.])(LET|LAMBDA|MAP|REDUCE|SCAN|BYROW|BYCOL|MAKEARRAY)\(/i;

export class Book {
  /** formulas this can't work out, which show what Excel last made of them */
  readonly unsure: Set<number>[] = [];
  readonly changed: Kept[];
  private model = new Model("book", "en", "UTC", "en");
  private past: Step[] = [];
  private future: Step[] = [];
  private loaded: Map<number, string>[];
  private aside: number;

  constructor(readonly file: File) {
    const { model } = this;
    this.changed = file.sheets.map(() => new Map());
    file.sheets.forEach(({ name }, i) => {
      if (i) model.newSheet();
      model.renameSheet(i, name);
    });
    this.aside = file.sheets.length;
    model.newSheet();
    model.renameSheet(this.aside, ASIDE);
    if (file.since1904) model.setDateSystem("Excel1904");
    model.pauseEvaluation();
    for (const { name, formula, sheet } of file.names)
      try {
        model.newDefinedName({ name, formula: `=${formula}`, scope: sheet ?? null });
      } catch {
        // a name this can't read makes formulas that use it unsure, which is dealt with below
      }
    file.sheets.forEach((sheet, i) => {
      this.unsure.push(new Set());
      // what a formula fills comes from it, not from the cells
      const filled = [...sheet.cells].flatMap(([k, { reach }]) => {
        const all = reach ? range(reach) : undefined;
        return all ? [[k, all] as const] : [];
      });
      for (const [k, cell] of sheet.cells)
        if (!filled.some(([from, all]) => k !== from && within(...at(k), all)))
          this.put(i, k, cell);
      this.dress(i);
    });
    model.resumeEvaluation();
    model.evaluate();
    this.trust();
    this.loaded = this.exactly((copy) => this.results(copy));
  }

  free(): void {
    this.model.free();
  }

  cell(sheet: number, k: number): Cell | undefined {
    const { [sheet]: changed } = this.changed;
    return changed?.has(k) ? changed.get(k) : this.file.sheets[sheet]?.cells.get(k);
  }
  look(sheet: number, k: number): Look | undefined {
    const at = this.cell(sheet, k)?.style ?? this.columnStyle(sheet, k);
    return this.file.looks[at] ?? this.file.looks[0];
  }
  private columnStyle(sheet: number, k: number): number {
    const [, col] = at(k);
    const all = this.file.sheets[sheet]?.widths;
    return all?.find((w) => col >= w.from && col <= w.to)?.style ?? 0;
  }
  private format(style: number): string {
    return this.file.looks[style]?.format ?? "general";
  }

  /** what the cells of an area show */
  show(sheet: number, { top, left, bottom, right }: Range): Map<number, Shown> {
    const shown = new Map<number, Shown>();
    const { texts } = this.model.getCellsBlock(
      sheet,
      top,
      left,
      right - left + 1,
      bottom - top + 1,
    );
    for (const { row, column: col, text, color, cell_type } of texts)
      shown.set(key(row, col), {
        text,
        side: cell_type === NUMBER ? "right" : cell_type === TEXT ? "left" : "center",
        number: cell_type === NUMBER,
        ...(color ? { colour: color } : {}),
      });
    return shown;
  }

  /** what a cell holds, as it would be typed */
  typed(sheet: number, k: number): string {
    const cell = this.cell(sheet, k);
    if (!cell) return "";
    if (cell.formula !== undefined) return `=${cell.formula}`;
    const { value } = cell;
    if (!value) return "";
    if (value.type === "truth") return value.value ? "TRUE" : "FALSE";
    if (value.type !== "number") return value.value;
    const format = this.format(cell.style);
    if (format.includes("%")) return `${Number((value.value * 100).toPrecision(15))}%`;
    const [row, col] = at(k);
    // a day is a number underneath, and nobody types those
    const typed = this.model.getCellContent(sheet, row, col);
    return typed && !typed.startsWith("'") ? typed : String(value.value);
  }

  /** why a cell can't be changed here, if it can't */
  closed(sheet: number, k: number): string | undefined {
    const its = this.file.sheets[sheet];
    const [row, col] = at(k);
    if (its?.guarded && this.look(sheet, k)?.locked)
      return "This sheet is protected. Take that off in Excel to change it.";
    return its?.closed.find(({ range }) => within(row, col, range))?.why;
  }

  type(sheet: number, inputs: [k: number, input: string][]): void {
    const after: Kept = new Map();
    for (const [k, input] of inputs) after.set(k, this.meant(sheet, k, input));
    this.change(sheet, after);
  }

  /** what was meant by what was typed */
  private meant(sheet: number, k: number, input: string): Cell | undefined {
    const style = this.cell(sheet, k)?.style ?? this.columnStyle(sheet, k);
    if (!input) return style ? { style } : undefined;
    const format = this.format(style);
    if (format === "@") return { style, value: { type: "text", value: input } };
    const [row, col] = at(k);
    if (/^=./.test(input)) return { style, formula: this.whole(row, col, input.slice(1)) };
    const { model, aside } = this;
    model.rangeClearAll(aside, 9, 1, 9, 1);
    model.setUserInput(aside, 9, 1, input);
    const kind = model.getCellType(aside, 9, 1);
    if (kind === TRUTH)
      return { style, value: { type: "truth", value: /^true$/i.test(input.trim()) } };
    if (kind === ERROR)
      return { style, value: { type: "error", value: input.trim().toUpperCase() } };
    if (kind !== NUMBER) return { style, value: { type: "text", value: input.replace(/^'/, "") } };
    const as = model.getCellStyle(aside, 9, 1).style.num_fmt;
    const content = Number(model.getCellContent(aside, 9, 1));
    const value = Number.isFinite(content) ? content : this.exact(model, aside, 9, 1);
    if (typeof value !== "number") return { style, value: { type: "text", value: input } };
    // a percentage or a day brings its own look, unless the cell already has one
    const next =
      format === "general" && as !== "general" ? this.file.restyle(style, { format: as }) : style;
    return { style: next, value: { type: "number", value } };
  }

  /** a formula Excel would take, or a reason why not */
  private whole(row: number, col: number, text: string): string {
    const bare = text.replace(/"(?:[^"]|"")*"/g, '""');
    if (OWN_NAMES.test(bare))
      throw new Error("LET and LAMBDA formulas can be read here, but only written in Excel.");
    const open = bare.split("(").length - bare.split(")").length;
    const formula = text.trim() + ")".repeat(Math.max(0, open));
    const { model, aside } = this;
    model.rangeClearAll(aside, 9, 1, 9, 1);
    try {
      model.setUserInput(aside, 9, 1, `=${formula}`);
    } catch {
      throw new Error(`The formula in ${place(row, col)} isn't complete.`);
    }
    const shown = model.getFormattedCellValue(aside, 9, 1);
    const read = model.getCellContent(aside, 9, 1);
    model.rangeClearAll(aside, 9, 1, 9, 1);
    if (shown === "#ERROR!" || !read.startsWith("=") || /^=\s*$/.test(read))
      throw new Error(`The formula in ${place(row, col)} isn't complete.`);
    return read.slice(1);
  }

  /** bold, italic or a way of writing numbers, for a whole area at once */
  restyle(sheet: number, all: Iterable<number>, how: Parameters<File["restyle"]>[1]): void {
    const after: Kept = new Map();
    for (const k of all) {
      const cell = this.cell(sheet, k);
      const style = this.file.restyle(cell?.style ?? this.columnStyle(sheet, k), how);
      after.set(k, { ...cell, style });
    }
    this.change(sheet, after);
  }

  /** the same cells somewhere else, with formulas that follow them */
  copy(from: number, source: Range, sheet: number, targets: Range): void {
    const [high, wide] = [source.bottom - source.top + 1, source.right - source.left + 1];
    const after: Kept = new Map();
    for (let row = targets.top; row <= targets.bottom; row++)
      for (let col = targets.left; col <= targets.right; col++) {
        const [r, c] = [
          source.top + ((row - targets.top) % high),
          source.left + ((col - targets.left) % wide),
        ];
        const cell = this.cell(from, key(r, c));
        if (!cell) after.set(key(row, col), undefined);
        else {
          const { shared: _, reach: __, ...own } = cell;
          const formula =
            own.formula !== undefined ? shift(own.formula, row - r, col - c) : undefined;
          after.set(key(row, col), { ...own, ...(formula !== undefined ? { formula } : {}) });
        }
      }
    this.change(sheet, after);
  }

  /** the same cells in another place on their sheet. What they say stays as it was */
  move(sheet: number, from: Range, row: number, col: number): void {
    const [cleared, moved]: [Kept, Kept] = [new Map(), new Map()];
    for (const k of inside(this, sheet, from)) {
      const [r, c] = at(k);
      const cell = this.cell(sheet, k);
      cleared.set(k, undefined);
      if (!cell) moved.set(key(row + r - from.top, col + c - from.left), undefined);
      else {
        const { shared: _, reach: __, ...own } = cell;
        moved.set(key(row + r - from.top, col + c - from.left), own);
      }
    }
    this.change(sheet, new Map([...cleared, ...moved]));
  }

  clear(sheet: number, all: Iterable<number>): void {
    const after: Kept = new Map();
    for (const k of all) {
      const cell = this.cell(sheet, k);
      if (cell?.value || cell?.formula !== undefined)
        after.set(k, cell.style ? { style: cell.style } : undefined);
    }
    this.change(sheet, after);
  }

  private change(sheet: number, after: Kept): void {
    for (const k of after.keys()) {
      const why = this.closed(sheet, k);
      if (why) throw new Error(why);
    }
    if (!after.size) return;
    const before: Kept = new Map([...after.keys()].map((k) => [k, this.cell(sheet, k)]));
    this.past.push({ sheet, before, after });
    this.future = [];
    this.make(sheet, after);
  }
  private make(sheet: number, all: Kept): void {
    this.model.pauseEvaluation();
    for (const [k, cell] of all) {
      this.changed[sheet]?.set(k, cell);
      this.unsure[sheet]?.delete(k);
      this.put(sheet, k, cell);
      const [row, col] = at(k);
      this.style(sheet, row, row, col, this.format(cell?.style ?? this.columnStyle(sheet, k)));
    }
    this.model.resumeEvaluation();
    this.model.evaluate();
    // what went back to how it came may be a formula that only Excel knows
    for (const [k, cell] of all)
      if (cell?.value && this.lost(sheet, k, cell)) this.hold(sheet, k, cell);
    this.model.evaluate();
  }

  undo(): Step | undefined {
    const step = this.past.pop();
    if (!step) return undefined;
    this.future.push(step);
    this.make(step.sheet, step.before);
    return step;
  }
  redo(): Step | undefined {
    const step = this.future.pop();
    if (!step) return undefined;
    this.past.push(step);
    this.make(step.sheet, step.after);
    return step;
  }

  /** what the numbers of an area come to, as they would be shown in it */
  sums(
    sheet: number,
    { top, left, bottom, right }: Range,
  ): { count: number; sum: string; average: string } {
    const { model, aside } = this;
    const name = `'${(this.file.sheets[sheet]?.name ?? "").replaceAll("'", "''")}'`;
    const area = `${name}!${place(top, left)}:${place(Math.min(bottom, ROWS), right)}`;
    ["COUNT", "SUM", "AVERAGE"].forEach((what, i) => {
      model.setUserInput(aside, i + 1, 1, `=${what}(${area})`);
    });
    const [count = "", sum = "", average = ""] = [1, 2, 3].map((r) =>
      model.getFormattedCellValue(aside, r, 1),
    );
    model.rangeClearAll(aside, 1, 1, 3, 1);
    return { count: Number(count), sum, average };
  }

  write(): Uint8Array<ArrayBuffer> {
    return this.exactly((copy) => this.written(copy));
  }
  private written(copy: Model): Uint8Array<ArrayBuffer> {
    const changes: Change[] = [];
    this.changed.forEach((all, sheet) => {
      for (const [k, cell] of all) {
        if (cell === this.file.sheets[sheet]?.cells.get(k)) continue;
        const [row, col] = at(k);
        changes.push({ sheet, row, column: col, cell: cell && this.final(copy, sheet, k, cell) });
      }
    });
    const results: Change[] = [];
    this.results(copy).forEach((now, sheet) => {
      for (const [k, text] of now) {
        if (text === this.loaded[sheet]?.get(k)) continue;
        const [row, col] = at(k);
        const cell = this.cell(sheet, k);
        if (cell)
          results.push({
            sheet,
            row,
            column: col,
            cell: { ...cell, value: JSON.parse(text) ?? undefined },
          });
      }
    });
    return this.file.write(changes, results);
  }

  private final(copy: Model, sheet: number, k: number, cell: Cell): Cell {
    if (cell.formula === undefined || this.unsure[sheet]?.has(k)) return cell;
    const [row, col] = at(k);
    const { value: _, ...own } = cell;
    const value = this.worth(copy, sheet, row, col);
    const fills = this.model.getCellArrayStructure(sheet, row, col);
    const size =
      typeof fills === "object" && "DynamicAnchor" in fills ? fills.DynamicAnchor : undefined;
    const reach = size
      ? `${place(row, col)}:${place(row + size[1] - 1, col + size[0] - 1)}`
      : cell.reach;
    return { ...own, ...(value ? { value } : {}), ...(reach ? { reach } : {}) };
  }

  /** puts a cell into the model the way it stands in the file */
  private put(sheet: number, k: number, cell: Cell | undefined): void {
    const [row, col] = at(k);
    const { model } = this;
    if (cell?.formula !== undefined) {
      try {
        const all = cell.reach ? range(cell.reach) : undefined;
        if (all) {
          const [wide, high] = [all.right - all.left + 1, all.bottom - all.top + 1];
          model.setUserArrayFormula(sheet, row, col, wide, high, `=${cell.formula}`);
        } else model.setUserInput(sheet, row, col, `=${cell.formula}`);
      } catch {
        this.hold(sheet, k, cell);
      }
      return;
    }
    const value = cell?.value;
    if (value) model.setUserInput(sheet, row, col, input(value));
    else if (this.model.getCellType(sheet, row, col) || this.changed[sheet]?.has(k))
      model.rangeClearContents(sheet, row, col, row, col);
  }

  /** tells the model how numbers are written, a stretch of a column at a time */
  private dress(sheet: number): void {
    const cells = this.file.sheets[sheet]?.cells ?? new Map<number, Cell>();
    const columns = new Map<number, [row: number, format: string][]>();
    for (const [k, { style, value, formula }] of cells) {
      if (!value && formula === undefined) continue;
      const [row, col] = at(k);
      const all = columns.get(col) ?? [];
      all.push([row, this.format(style)]);
      columns.set(col, all);
    }
    for (const [col, all] of columns) {
      let [from, last, format] = [0, 0, ""];
      for (const [row, next] of [...all.sort(([a], [b]) => a - b), [0, ""] as const]) {
        if (next === format && row === last + 1) {
          last = row;
          continue;
        }
        if (from && format !== "general") this.style(sheet, from, last, col, format);
        [from, last, format] = [row, row, next];
      }
    }
  }
  private style(sheet: number, from: number, to: number, col: number, format: string): void {
    const area = { sheet, row: from, column: col, width: 1, height: to - from + 1 };
    try {
      this.model.updateRangeStyle(area, "num_fmt", format);
    } catch {
      this.model.updateRangeStyle(area, "num_fmt", "general");
    }
  }

  /** Excel had an answer where this has none */
  private lost(sheet: number, k: number, { formula, value }: Cell): boolean {
    if (formula === undefined || !value || value.type === "error") return false;
    const [row, col] = at(k);
    return this.model.getCellType(sheet, row, col) === ERROR;
  }
  private hold(sheet: number, k: number, { value, reach }: Cell): void {
    const [row, col] = at(k);
    this.unsure[sheet]?.add(k);
    const all = reach ? range(reach) : undefined;
    if (all) {
      this.model.rangeClearContents(sheet, all.top, all.left, all.bottom, all.right);
      for (const one of inside(this, sheet, all))
        if (one !== k) this.put(sheet, one, this.cell(sheet, one));
    }
    this.model.setUserInput(sheet, row, col, value ? input(value) : "");
  }
  /** keeps Excel's answers where this has none: first where it went wrong, then whatever that leaves */
  private trust(): void {
    for (let round = 0; round < 20; round++) {
      const wrong = this.file.sheets.map(
        ({ cells }, sheet) =>
          new Map(
            [...cells].filter(
              ([k, cell]) => cell.formula !== undefined && this.lost(sheet, k, cell),
            ),
          ),
      );
      if (!wrong.some((all) => all.size)) return;
      const follows = (sheet: number, cell: Cell) =>
        mentions(cell.formula ?? "").some((area) => {
          for (const k of wrong[sheet]?.keys() ?? []) if (within(...at(k), area)) return true;
          return false;
        });
      const roots = wrong.map((all, sheet) => [...all].filter(([, cell]) => !follows(sheet, cell)));
      const all = round === 19 || !roots.some((found) => found.length);
      this.model.pauseEvaluation();
      (all ? wrong : roots).forEach((found, sheet) => {
        for (const [k, cell] of found) this.hold(sheet, k, cell);
      });
      this.model.resumeEvaluation();
      this.model.evaluate();
    }
  }

  /** a copy, where numbers can be written out in full without changing how they look */
  private exactly<T>(use: (copy: Model) => T): T {
    const copy = Model.fromBytes(this.model.toBytes(), "en");
    try {
      return use(copy);
    } finally {
      copy.free();
    }
  }
  private exact(model: Model, sheet: number, row: number, col: number): number | string {
    model.updateRangeStyle({ sheet, row, column: col, width: 1, height: 1 }, "num_fmt", EXACT);
    const text = model.getFormattedCellValue(sheet, row, col);
    // past a hundred digits it writes the power wrongly
    return /^-?\d\.\d+E[+-]\d{2}$/.test(text) ? Number(text) : text;
  }
  private worth(model: Model, sheet: number, row: number, col: number): Value | undefined {
    const kind = model.getCellType(sheet, row, col);
    if (kind === NUMBER) {
      const value = this.exact(model, sheet, row, col);
      return typeof value === "number" ? { type: "number", value } : undefined;
    }
    const value = model.getFormattedCellValue(sheet, row, col);
    if (kind === TRUTH) return { type: "truth", value: value === "TRUE" };
    return { type: kind === ERROR ? "error" : "text", value };
  }
  /** what every formula comes to */
  private results(model: Model): Map<number, string>[] {
    return this.file.sheets.map(({ cells }, sheet) => {
      const all = new Map<number, string>();
      for (const [k, { formula }] of cells) {
        if (formula === undefined || this.changed[sheet]?.has(k) || this.unsure[sheet]?.has(k))
          continue;
        const [row, col] = at(k);
        all.set(k, JSON.stringify(this.worth(model, sheet, row, col) ?? null));
      }
      return all;
    });
  }
}

const input = (value: Value): string =>
  value.type === "text"
    ? `'${value.value}`
    : value.type === "truth"
      ? String(value.value).toUpperCase()
      : String(value.value);

/** every filled cell of an area */
export function* inside(book: Book, sheet: number, area: Range): Generator<number> {
  const size = (area.bottom - area.top + 1) * (area.right - area.left + 1);
  const its = book.file.sheets[sheet];
  if (size > 20_000 && its) {
    for (const k of new Set([...its.cells.keys(), ...(book.changed[sheet]?.keys() ?? [])]))
      if (within(...at(k), area)) yield k;
    return;
  }
  for (let row = area.top; row <= area.bottom; row++)
    for (let col = area.left; col <= area.right; col++) yield key(row, col);
}
