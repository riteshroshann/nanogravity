import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { column, fromFile, letters, place, type Range, range, shift, toFile } from "./refs";

/** Reads a workbook, and writes one by changing only what was changed in the file it came from.
 * Charts, pivots, macros and whatever else isn't understood here go back exactly as they came. */

export type Value =
  | { type: "number"; value: number }
  | { type: "text" | "error"; value: string }
  | { type: "truth"; value: boolean };

export interface Cell {
  style: number;
  value?: Value;
  /** without its equals sign */
  formula?: string;
  /** one formula written once for many cells */
  shared?: string;
  /** the cells that one formula fills */
  reach?: string;
}
export interface Look {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  size: number;
  ink?: string;
  fill?: string;
  format: string;
  align?: string;
  up?: string;
  wrap: boolean;
  indent: number;
  locked: boolean;
  /** the edges that have a line: top, right, bottom, left */
  edges: [boolean, boolean, boolean, boolean];
}
export interface Sheet {
  name: string;
  path: string;
  hidden: boolean;
  cells: Map<number, Cell>;
  rows: number;
  columns: number;
  widths: { from: number; to: number; width: number; style: number }[];
  width: number;
  heights: Map<number, number>;
  height: number;
  merged: Range[];
  frozen: { rows: number; columns: number };
  lines: boolean;
  /** what can't be typed over, and why */
  closed: { range: Range; why: string }[];
  guarded: boolean;
}
export interface Change {
  sheet: number;
  row: number;
  column: number;
  cell: Cell | undefined;
}

export const key = (row: number, col: number): number => row * 16_385 + col;
export const at = (k: number): [row: number, column: number] => [
  Math.floor(k / 16_385),
  k % 16_385,
];

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plain = (text: string): string =>
  text
    .replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) =>
      name
        ? (ENTITIES[name] ?? all)
        : String.fromCodePoint(Number.parseInt(hex ?? dec, hex ? 16 : 10)),
    )
    .replace(/_x([\dA-F]{4})_/g, (_, code) => String.fromCharCode(Number.parseInt(code, 16)));
const escaped = (text: string): string =>
  text
    .replace(/_x[\dA-F]{4}_/g, (all) => `_x005F${all}`)
    .replace(/[&<>"]/g, (c) => `&${{ "&": "amp", "<": "lt", ">": "gt", '"': "quot" }[c]};`)
    // what XML can't hold
    .replace(/\p{Cc}/gu, (c) =>
      "\t\n\r".includes(c) || c >= "\x7f"
        ? c
        : `_x${c.charCodeAt(0).toString(16).padStart(4, "0").toUpperCase()}_`,
    );

const attr = (tag: string, name: string): string | undefined => {
  const found = tag.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`));
  return found ? plain(found[1] ?? found[2] ?? "") : undefined;
};
const yes = (value: string | undefined): boolean => value === "1" || value === "true";
/** every element of a name, as its attributes and what is inside */
function* each(
  xml: string,
  name: string,
): Generator<[attributes: string, inside: string, all: string]> {
  const pattern = new RegExp(`<${name}(?=[\\s/>])([^>]*?)(?:/>|>([\\s\\S]*?)</${name}>)`, "g");
  for (const [all, attributes = "", inside = ""] of xml.matchAll(pattern))
    yield [attributes, inside, all];
}
const first = (xml: string, name: string): [string, string, string] | undefined =>
  each(xml, name).next().value ?? undefined;
const words = (xml: string): string =>
  [...each(xml.replace(/<rPh[\s\S]*?<\/rPh>/g, ""), "t")].map(([, text]) => plain(text)).join("");

const BUILT_IN: Record<number, string> = {
  1: "0",
  2: "0.00",
  3: "#,##0",
  4: "#,##0.00",
  5: '"$"#,##0_);("$"#,##0)',
  6: '"$"#,##0_);[Red]("$"#,##0)',
  7: '"$"#,##0.00_);("$"#,##0.00)',
  8: '"$"#,##0.00_);[Red]("$"#,##0.00)',
  9: "0%",
  10: "0.00%",
  11: "0.00E+00",
  12: "# ?/?",
  13: "# ??/??",
  14: "m/d/yyyy",
  15: "d-mmm-yy",
  16: "d-mmm",
  17: "mmm-yy",
  18: "h:mm AM/PM",
  19: "h:mm:ss AM/PM",
  20: "h:mm",
  21: "h:mm:ss",
  22: "m/d/yyyy h:mm",
  37: "#,##0_);(#,##0)",
  38: "#,##0_);[Red](#,##0)",
  39: "#,##0.00_);(#,##0.00)",
  40: "#,##0.00_);[Red](#,##0.00)",
  45: "mm:ss",
  46: "[h]:mm:ss",
  47: "mm:ss.0",
  48: "##0.0E+0",
  49: "@",
};
const OLD_COLOURS =
  "000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF 000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333".split(
    " ",
  );

/** a theme's colours keep their places, and are lightened or darkened by parts */
function tinted(hex: string, tint: number): string {
  const parts = [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  const to = tint < 0 ? 0 : 255;
  return `#${parts
    .map((c) =>
      Math.round(c + (to - c) * Math.abs(tint))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

export class File {
  readonly sheets: Sheet[] = [];
  readonly looks: Look[] = [];
  readonly names: { name: string; formula: string; sheet?: number }[] = [];
  readonly since1904: boolean;
  /** what is in the file and isn't drawn here */
  readonly unseen: string[] = [];
  private parts: Record<string, Uint8Array>;
  private styles: string;
  private made = new Map<string, number>();
  private theme: string[] = [];

  constructor(bytes: Uint8Array) {
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf)
      throw new Error("This workbook has a password, or is from before 2007. Excel can open it.");
    try {
      this.parts = unzipSync(bytes);
    } catch {
      throw new Error("This workbook is damaged or isn't one.");
    }
    const book = this.text("xl/workbook.xml");
    if (!book.includes("<sheet ")) throw new Error("This workbook is damaged or isn't one.");
    this.since1904 = yes(attr(first(book, "workbookPr")?.[0] ?? "", "date1904"));
    this.styles = this.text("xl/styles.xml");
    for (const [, inside] of each(
      first(this.text(this.named("theme")), "a:clrScheme")?.[1] ?? "",
      "a:\\w+",
    ))
      this.theme.push(inside.match(/(?:lastClr|srgbClr val)="([\dA-Fa-f]{6})"/)?.[1] ?? "000000");
    this.looks = this.readLooks();
    const shared = [...each(this.text("xl/sharedStrings.xml"), "si")].map(([, si]) => words(si));
    const to = this.links("xl/workbook.xml");
    for (const [tag] of each(first(book, "sheets")?.[1] ?? "", "sheet")) {
      const path = to.get(attr(tag, "r:id") ?? "");
      if (!path || !this.parts[path]?.length) continue;
      const sheet = this.readSheet(path, shared);
      if (!sheet) continue;
      this.sheets.push({
        ...sheet,
        name: attr(tag, "name") ?? "",
        hidden: !!attr(tag, "state") && attr(tag, "state") !== "visible",
      });
    }
    if (!this.sheets.length) throw new Error("This workbook has no sheets of cells.");
    for (const [tag, formula] of each(first(book, "definedNames")?.[1] ?? "", "definedName")) {
      const sheet = attr(tag, "localSheetId");
      const name = attr(tag, "name") ?? "";
      if (!name.startsWith("_xlnm."))
        this.names.push({
          name,
          formula: fromFile(plain(formula)),
          ...(sheet ? { sheet: Number(sheet) } : {}),
        });
    }
    const count = (pattern: RegExp, one: string, many: string) => {
      const n = Object.keys(this.parts).filter((p) => pattern.test(p)).length;
      if (n) this.unseen.push(n === 1 ? `1 ${one}` : `${n} ${many}`);
    };
    count(/^xl\/charts\/chart\d*\.xml$/, "chart", "charts");
    count(/^xl\/media\//, "picture", "pictures");
  }

  private text(path: string): string {
    const part = this.parts[path];
    return part ? strFromU8(part).replace(/^\uFEFF/, "") : "";
  }
  private named(kind: string): string {
    return (
      Object.keys(this.parts).find((p) => p.startsWith(`xl/${kind}/`) && p.endsWith(".xml")) ?? ""
    );
  }
  /** where each of a part's links leads */
  private links(path: string): Map<string, string> {
    const cut = path.lastIndexOf("/");
    const from = path.slice(0, cut);
    const to = new Map<string, string>();
    for (const [tag] of each(
      this.text(`${from}/_rels/${path.slice(cut + 1)}.rels`),
      "Relationship",
    )) {
      const target = attr(tag, "Target") ?? "";
      const full = target.startsWith("/") ? target : `/${from}/${target}`;
      to.set(attr(tag, "Id") ?? "", new URL(full, "file:///").pathname.slice(1));
    }
    return to;
  }

  private colour(tag: string | undefined): string | undefined {
    if (!tag) return;
    const tint = Number(attr(tag, "tint") ?? 0);
    const rgb = attr(tag, "rgb");
    if (rgb) return tinted(rgb.slice(-6), tint);
    const old = attr(tag, "indexed");
    if (old) return OLD_COLOURS[Number(old)] && `#${OLD_COLOURS[Number(old)]}`;
    const theme = attr(tag, "theme");
    // the file swaps the first two pairs: light comes before dark
    const where = [1, 0, 3, 2][Number(theme)] ?? Number(theme);
    return theme && this.theme[where] ? tinted(this.theme[where], tint) : undefined;
  }

  private readLooks(): Look[] {
    const list = (name: string, of: string) => [...each(first(this.styles, name)?.[1] ?? "", of)];
    const formats = new Map(
      list("numFmts", "numFmt").map(([tag]) => [
        Number(attr(tag, "numFmtId")),
        attr(tag, "formatCode") ?? "",
      ]),
    );
    const on = (xml: string, name: string) => {
      const tag = first(xml, name)?.[0];
      return tag !== undefined && !["0", "false", "none"].includes(attr(tag, "val") ?? "1");
    };
    const fonts = list("fonts", "font").map(([, f]) => ({
      bold: on(f, "b"),
      italic: on(f, "i"),
      underline: on(f, "u"),
      strike: on(f, "strike"),
      size: Number(attr(first(f, "sz")?.[0] ?? "", "val") ?? 11),
      ink: this.colour(first(f, "color")?.[0]),
    }));
    const fills = list("fills", "fill").map(([, f]) => {
      const pattern = first(f, "patternFill");
      const kind = pattern && attr(pattern[0], "patternType");
      if (!kind || kind === "none") return undefined;
      return this.colour(first(pattern[1], kind === "solid" ? "fgColor" : "bgColor")?.[0]);
    });
    const borders = list("borders", "border").map(([, b]) =>
      ["top", "right", "bottom", "left"].map((side) => {
        const style = attr(first(b, side)?.[0] ?? "", "style");
        return !!style && style !== "none";
      }),
    );
    return list("cellXfs", "xf").map(([tag, inside]) => {
      const align = first(inside, "alignment")?.[0] ?? "";
      const id = Number(attr(tag, "numFmtId") ?? 0);
      const font = fonts[Number(attr(tag, "fontId") ?? 0)] ?? {
        bold: false,
        italic: false,
        underline: false,
        strike: false,
        size: 11,
        ink: undefined,
      };
      const fill = fills[Number(attr(tag, "fillId") ?? 0)];
      return {
        ...font,
        fill,
        format: formats.get(id) ?? BUILT_IN[id] ?? "general",
        align: attr(align, "horizontal"),
        up: attr(align, "vertical"),
        wrap: yes(attr(align, "wrapText")),
        indent: Number(attr(align, "indent") ?? 0),
        locked: attr(first(inside, "protection")?.[0] ?? "", "locked") !== "0",
        edges: (borders[Number(attr(tag, "borderId") ?? 0)] ?? [
          false,
          false,
          false,
          false,
        ]) as Look["edges"],
      };
    });
  }

  private readSheet(path: string, strings: string[]): Omit<Sheet, "name" | "hidden"> | undefined {
    const xml = this.text(path);
    const start = xml.search(/<sheetData[\s/>]/);
    if (start < 0) return;
    const head = xml.slice(0, start);
    const tail = xml.slice(Math.max(start, xml.indexOf("</sheetData>")));
    const cells = new Map<number, Cell>();
    const heights = new Map<number, number>();
    const masters = new Map<string, { formula: string; row: number; column: number }>();
    const blocks: Range[] = [];
    let [row, rows, columns] = [0, 0, 0];
    for (const [tag, inside] of each(first(xml, "sheetData")?.[1] ?? "", "row")) {
      row = Number(attr(tag, "r") ?? row + 1);
      const height = attr(tag, "ht");
      if (yes(attr(tag, "hidden"))) heights.set(row, 0);
      else if (height) heights.set(row, (Number(height) * 4) / 3);
      let col = 0;
      for (const [c, body] of each(inside, "c")) {
        const r = attr(c, "r");
        col = r ? column(r.replace(/\d+/, "")) : col + 1;
        const cell: Cell = { style: Number(attr(c, "s") ?? 0) };
        const value = first(body, "v")?.[1];
        const type = attr(c, "t");
        if (type === "inlineStr") cell.value = { type: "text", value: words(body) };
        else if (value !== undefined && value !== "") cell.value = read(type, value, strings);
        const f = first(body, "f");
        if (f) {
          const [about, text] = f;
          const kind = attr(about, "t");
          if (kind === "shared") {
            const id = attr(about, "si") ?? "";
            if (text) masters.set(id, { formula: fromFile(plain(text)), row, column: col });
            const from = masters.get(id);
            cell.shared = id;
            cell.formula = from && shift(from.formula, row - from.row, col - from.column);
          } else if (kind === "array" || kind === "dataTable") {
            const all = range(attr(about, "ref") ?? "");
            if (all && (all.top < all.bottom || all.left < all.right)) blocks.push(all);
            if (kind === "array") {
              cell.formula = fromFile(plain(text));
              cell.reach = attr(about, "ref");
            }
          } else if (text) cell.formula = fromFile(plain(text));
        }
        cells.set(key(row, col), cell);
        // a row without a height of its own is as tall as its largest words
        const { size = 11 } = this.looks[cell.style] ?? {};
        if (size > 11 && cell.value && !height && heights.get(row) !== 0)
          heights.set(row, Math.max(heights.get(row) ?? 0, Math.ceil(size * 1.72)));
        if (cell.value || cell.formula)
          [rows, columns] = [Math.max(rows, row), Math.max(columns, col)];
      }
    }
    const format = first(head, "sheetFormatPr")?.[0] ?? "";
    const pane = first(head, "pane")?.[0] ?? "";
    const frozen = (attr(pane, "state") ?? "").startsWith("frozen");
    const wide = (characters: number) => Math.round(characters * 7 + 5);
    const closed: Sheet["closed"] = blocks.map((range) => ({
      range,
      why: "One formula fills these cells together, so they only change in Excel.",
    }));
    for (const part of this.links(path).values()) {
      const inside = this.text(part);
      const area = range(attr(first(inside, "table")?.[0] ?? "", "ref") ?? "");
      if (
        /\/tables\//.test(part) &&
        area &&
        attr(first(inside, "table")?.[0] ?? "", "headerRowCount") !== "0"
      )
        closed.push({
          range: { ...area, bottom: area.top },
          why: "This is a table's heading. Formulas use it by name, so it only changes in Excel.",
        });
      const pivot = range(attr(first(inside, "location")?.[0] ?? "", "ref") ?? "");
      if (/\/pivotTables\//.test(part) && pivot)
        closed.push({ range: pivot, why: "A pivot table writes these cells itself." });
    }
    return {
      path,
      cells,
      rows,
      columns,
      heights,
      closed,
      height: (Number(attr(format, "defaultRowHeight") ?? 15) * 4) / 3,
      width: wide(Number(attr(format, "defaultColWidth") ?? 8.43)),
      widths: [...each(first(head, "cols")?.[1] ?? "", "col")].map(([c]) => ({
        from: Number(attr(c, "min")),
        to: Number(attr(c, "max")),
        width: yes(attr(c, "hidden")) ? 0 : wide(Number(attr(c, "width") ?? 8.43) - 0.71),
        style: Number(attr(c, "style") ?? 0),
      })),
      merged: [...each(first(tail, "mergeCells")?.[1] ?? "", "mergeCell")].flatMap(
        ([m]) => range(attr(m, "ref") ?? "") ?? [],
      ),
      frozen: {
        rows: frozen ? Number(attr(pane, "ySplit") ?? 0) : 0,
        columns: frozen ? Number(attr(pane, "xSplit") ?? 0) : 0,
      },
      lines: attr(first(head, "sheetView")?.[0] ?? "", "showGridLines") !== "0",
      guarded: yes(attr(first(tail, "sheetProtection")?.[0] ?? "", "sheet")),
    };
  }

  /** the style that is like this one but for what is named */
  restyle(style: number, change: Partial<Pick<Look, "bold" | "italic" | "format">>): number {
    const look = this.looks[style];
    const name = JSON.stringify([style, change]);
    const had = this.made.get(name);
    if (had !== undefined) return had;
    if (!look) return style;
    if (Object.entries(change).every(([k, v]) => look[k as keyof Look] === v)) return style;
    const [tag = "", inside = ""] =
      [...each(first(this.styles, "cellXfs")?.[1] ?? "", "xf")][style] ?? [];
    let next = tag;
    const set = (name: string, value: number) => {
      next = `${next.replace(new RegExp(`\\s${name}="[^"]*"`), "").trimEnd()} ${name}="${value}"`;
    };
    if (change.format !== undefined) {
      set("numFmtId", this.format(change.format));
      set("applyNumberFormat", 1);
    }
    if (change.bold !== undefined || change.italic !== undefined) {
      let font =
        [...each(first(this.styles, "fonts")?.[1] ?? "", "font")][
          Number(attr(tag, "fontId") ?? 0)
        ]?.[1] ?? "";
      for (const [on, mark] of [
        [change.italic, "i"],
        [change.bold, "b"],
      ] as const) {
        if (on === undefined) continue;
        font = font.replace(new RegExp(`<${mark}(\\s[^>]*)?/>`), "");
        if (on) font = `<${mark}/>${font}`;
      }
      // bold comes before italic, or Excel calls the file damaged
      font = font.replace("<i/><b/>", "<b/><i/>");
      set("fontId", this.append("fonts", `<font>${font}</font>`));
      set("applyFont", 1);
    }
    const made = this.append("cellXfs", inside ? `<xf${next}>${inside}</xf>` : `<xf${next}/>`);
    this.looks[made] = { ...look, ...change };
    this.made.set(name, made);
    return made;
  }

  private format(code: string): number {
    for (const [id, built] of Object.entries(BUILT_IN)) if (built === code) return Number(id);
    const all = [...each(first(this.styles, "numFmts")?.[1] ?? "", "numFmt")];
    const had = all.find(([tag]) => attr(tag, "formatCode") === code);
    if (had) return Number(attr(had[0], "numFmtId"));
    const id = Math.max(163, ...all.map(([tag]) => Number(attr(tag, "numFmtId")))) + 1;
    if (!/<numFmts[\s>]/.test(this.styles))
      this.styles = this.styles.replace(
        /<fonts[\s>]/,
        (next) => `<numFmts count="0"></numFmts>${next}`,
      );
    this.append("numFmts", `<numFmt numFmtId="${id}" formatCode="${escaped(code)}"/>`);
    return id;
  }

  /** adds one to a list of styles, and says which it is */
  private append(list: string, xml: string): number {
    const found = first(this.styles, list);
    if (!found) throw new Error("This workbook keeps its styles in a way that can't be added to.");
    const [tag, inside, all] = found;
    const count = [...each(inside, list === "cellXfs" ? "xf" : list.slice(0, -1))].length;
    const open = `<${list}${tag.replace(/\scount="[^"]*"/, "")} count="${count + 1}">`;
    this.styles = this.styles.replace(all, () => `${open}${inside}${xml}</${list}>`);
    return count;
  }

  /** the whole workbook with these cells changed, and with what formulas now come to */
  write(changes: Change[], results: Change[]): Uint8Array<ArrayBuffer> {
    const parts = { ...this.parts };
    const put = (path: string, text: string) => {
      parts[path] = strToU8(text);
    };
    const bySheet = Map.groupBy(
      [
        ...results.map((c) => ({ ...c, only: true })),
        ...changes.map((c) => ({ ...c, only: false })),
      ],
      (c) => c.sheet,
    );
    for (const [index, all] of bySheet) {
      const sheet = this.sheets[index];
      if (sheet) put(sheet.path, this.patch(sheet, all));
    }
    if (this.made.size) put("xl/styles.xml", this.styles);
    // Excel keeps its own order of sums; without it, it makes a new one and works everything out
    const book = this.text("xl/workbook.xml");
    const calc = first(book, "calcPr");
    const fresh = (tag: string) =>
      `<calcPr${tag.replace(/\sfullCalcOnLoad="[^"]*"/, "").trimEnd()} fullCalcOnLoad="1"/>`;
    put(
      "xl/workbook.xml",
      calc
        ? book.replace(calc[2], () => fresh(calc[0]))
        : // it has a place in the order of things, or Excel calls the file damaged
          book.replace(
            /^[\s\S]*(?:<\/definedNames>|<\/externalReferences>|<\/functionGroups>|<\/sheets>)/,
            (before) => before + fresh(""),
          ),
    );
    if (parts["xl/calcChain.xml"]) {
      delete parts["xl/calcChain.xml"];
      const without = (path: string) =>
        put(
          path,
          this.text(path).replace(/<(?:Override|Relationship)\s[^>]*calcChain[^>]*\/>/g, ""),
        );
      without("[Content_Types].xml");
      without("xl/_rels/workbook.xml.rels");
    }
    return zipSync(parts, { level: 6 });
  }

  private patch(sheet: Sheet, all: (Change & { only: boolean })[]): string {
    const xml = this.text(sheet.path);
    const edits = new Map(all.map((c) => [key(c.row, c.column), c]));
    // a formula written once for many cells is written out in each before one of them goes its own way
    const open = new Set(
      all.flatMap((c) => (c.only ? [] : (sheet.cells.get(key(c.row, c.column))?.shared ?? []))),
    );
    const found = first(xml, "sheetData");
    if (!found) throw new Error("This sheet is written in a way that can't be changed.");
    const rows = new Map<number, [tag: string, inside: string, raw: string]>();
    let n = 0;
    for (const [tag, inside, raw] of each(found[1], "row")) {
      n = Number(attr(tag, "r") ?? n + 1);
      rows.set(n, [tag, inside, raw]);
    }
    const touched = new Set(all.map((c) => c.row));
    if (open.size)
      for (const [k, cell] of sheet.cells)
        if (cell.shared && open.has(cell.shared)) touched.add(at(k)[0]);
    for (const row of touched) {
      const [tag, inside] = rows.get(row) ?? [` r="${row}"`, ""];
      const cells = new Map<number, string>();
      let col = 0;
      for (const [c, body, raw] of each(inside, "c")) {
        const r = attr(c, "r");
        col = r ? column(r.replace(/\d+/, "")) : col + 1;
        const own = sheet.cells.get(key(row, col));
        const plainly = own?.shared && open.has(own.shared) && own.formula !== undefined;
        cells.set(
          col,
          plainly
            ? `<c${c}>${body.replace(/<f[\s>/][\s\S]*?(?:<\/f>|\/>)/, () => `<f>${escaped(toFile(own.formula ?? ""))}</f>`)}</c>`
            : raw,
        );
      }
      for (const edit of edits.values()) {
        if (edit.row !== row) continue;
        const had = cells.get(edit.column);
        const next = edit.only && had ? result(had, edit.cell?.value) : written(edit);
        if (next) cells.set(edit.column, next);
        else cells.delete(edit.column);
      }
      const inner = [...cells]
        .sort(([a], [b]) => a - b)
        .map(([, c]) => c)
        .join("");
      const open2 = `<row${tag.replace(/\sspans="[^"]*"/, "").trimEnd()}`;
      if (inner || tag.trim() !== `r="${row}"`)
        rows.set(row, [tag, inner, inner ? `${open2}>${inner}</row>` : `${open2}/>`]);
      else rows.delete(row);
    }
    const body = [...rows]
      .sort(([a], [b]) => a - b)
      .map(([, [, , raw]]) => raw)
      .join("");
    return xml
      .replace(found[2], () => `<sheetData>${body}</sheetData>`)
      .replace(/<dimension\s[^>]*\/>/, (tag) => grown(tag, all));
  }
}

function read(type: string | undefined, value: string, strings: string[]): Value {
  if (type === "s") return { type: "text", value: strings[Number(value)] ?? "" };
  if (type === "str" || type === "d") return { type: "text", value: plain(value) };
  if (type === "e") return { type: "error", value: plain(value) };
  if (type === "b") return { type: "truth", value: value.trim() === "1" };
  return { type: "number", value: Number(value) };
}

function worth(value: Value | undefined): [type: string, xml: string] {
  if (!value) return ["", ""];
  const v = `<v>${escaped(value.type === "truth" ? String(Number(value.value)) : String(value.value))}</v>`;
  return [{ number: "", text: ' t="str"', error: ' t="e"', truth: ' t="b"' }[value.type], v];
}

function written({ row, column: col, cell }: Change): string {
  if (!cell || (!cell.value && cell.formula === undefined && !cell.style)) return "";
  const open = `<c r="${place(row, col)}"${cell.style ? ` s="${cell.style}"` : ""}`;
  const [type, v] = worth(cell.value);
  if (cell.formula !== undefined) {
    const f = cell.reach ? `<f t="array" ref="${cell.reach}">` : "<f>";
    return `${open}${type}>${f}${escaped(toFile(cell.formula))}</f>${v}</c>`;
  }
  if (cell.value?.type === "text")
    return `${open} t="inlineStr"><is><t xml:space="preserve">${escaped(cell.value.value)}</t></is></c>`;
  return v ? `${open}${type}>${v}</c>` : `${open}/>`;
}

/** the same cell and formula, with what it comes to now */
function result(raw: string, value: Value | undefined): string {
  const [type, v] = worth(value);
  const [tag = "", inside = ""] = first(raw, "c") ?? [];
  return `<c${tag.replace(/\st="[^"]*"/, "").trimEnd()}${type}>${inside.replace(/<v[\s>/][\s\S]*?(?:<\/v>|\/>)|<v\/>/, "")}${v}</c>`;
}

function grown(tag: string, all: Change[]): string {
  const was = range(attr(tag, "ref") ?? "");
  if (!was) return tag;
  for (const { row, column: col, cell } of all) {
    if (!cell) continue;
    was.top = Math.min(was.top, row);
    was.bottom = Math.max(was.bottom, row);
    was.left = Math.min(was.left, col);
    was.right = Math.max(was.right, col);
  }
  return `<dimension ref="${letters(was.left)}${was.top}:${letters(was.right)}${was.bottom}"/>`;
}
