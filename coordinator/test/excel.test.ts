import { beforeAll, expect, test } from "bun:test";
import { initSync } from "@ironcalc/wasm";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { Book } from "../src/ui/excel/book";
import { at, File, key } from "../src/ui/excel/file";
import { letters, place, range, shift } from "../src/ui/excel/refs";

beforeAll(async () => {
  initSync({
    module: await Bun.file("node_modules/@ironcalc/wasm/wasm_bg.wasm").arrayBuffer(),
  });
});

const X = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const rels = (...to: string[]) =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${to
    .map((t, i) => `<Relationship Id="rId${i + 1}" Type="x" Target="${t}"/>`)
    .join("")}</Relationships>`;
const SHEET = `<worksheet ${X} ${R}><dimension ref="A1:D9"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="20" customWidth="1"/></cols><sheetData>
<row r="1" spans="1:4"><c r="A1" s="1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>
<row r="2"><c r="A2"><v>0.1</v></c><c r="B2"><f t="shared" ref="B2:B4" si="0">A2*$A$2</f><v>0.01</v></c><c r="C2" s="2"><v>45658</v></c></row>
<row r="3"><c r="A3"><v>2</v></c><c r="B3"><f t="shared" si="0"/><v>0.2</v></c><c r="C3" t="str"><f>CUBEVALUE("x",A2)</f><v>from a cube</v></c></row>
<row r="4" ht="30" customHeight="1"><c r="A4"><v>3</v></c><c r="B4"><f t="shared" si="0"/><v>0.3</v></c><c r="C4" t="str"><f>C3&amp;"!"</f><v>from a cube!</v></c></row>
<row r="5"><c r="A5"><f>SUM(A2:A4)</f><v>5.1</v></c><c r="D5"><f t="array" ref="D5:D6">A2:A3*2</f><v>0.2</v></c></row>
<row r="6"><c r="D6"><v>4</v></c></row>
</sheetData><mergeCells count="1"><mergeCell ref="A8:B9"/></mergeCells><drawing r:id="rId1"/></worksheet>`;
const PARTS = {
  "[Content_Types].xml": `<Types><Override PartName="/xl/calcChain.xml" ContentType="c"/><Override PartName="/xl/workbook.xml" ContentType="w"/></Types>`,
  "xl/workbook.xml": `<workbook ${X} ${R}><sheets><sheet name="First &amp; last" sheetId="1" r:id="rId1"/><sheet name="Other" sheetId="2" r:id="rId2"/></sheets><definedNames><definedName name="rate">'First &amp; last'!$A$2</definedName></definedNames><calcPr calcId="191029"/></workbook>`,
  "xl/_rels/workbook.xml.rels": rels(
    "worksheets/sheet1.xml",
    "/xl/worksheets/sheet2.xml",
    "calcChain.xml",
  ),
  "xl/calcChain.xml": "<calcChain/>",
  "xl/sharedStrings.xml": `<sst ${X}><si><t>Height</t></si><si><r><t>Two </t></r><r><rPr><b/></rPr><t>runs &lt;3</t></r></si></sst>`,
  "xl/styles.xml": `<styleSheet ${X}><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border><left/></border></borders><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0"><alignment horizontal="center"/></xf><xf numFmtId="14" fontId="0" fillId="0" borderId="0"/></cellXfs><cellStyles count="0"/></styleSheet>`,
  "xl/worksheets/sheet1.xml": SHEET,
  "xl/worksheets/_rels/sheet1.xml.rels": rels("../drawings/drawing1.xml"),
  "xl/worksheets/sheet2.xml": `<worksheet ${X}><sheetData><row r="1"><c r="A1"><f>'First &amp; last'!A5*10</f><v>51</v></c><c r="B1"><f>rate*2</f></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>Name</t></is></c></row></sheetData></worksheet>`,
  "xl/worksheets/_rels/sheet2.xml.rels": rels("../tables/table1.xml"),
  "xl/tables/table1.xml": `<table ${X} ref="A3:B5"/>`,
  "xl/drawings/drawing1.xml": "<chart>here</chart>",
  "xl/charts/chart1.xml": "<c:chart>é untouched</c:chart>",
  "xl/vbaProject.bin": "\0\x01macro",
};
const made = (parts: Record<string, string> = PARTS) =>
  zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strToU8(v)])));
const open = (bytes = made()) => new Book(new File(bytes));
const k = (name: string) => {
  const r = range(name);
  if (!r) throw new Error(name);
  return key(r.top, r.left);
};
const shown = (book: Book, name: string, sheet = 0) =>
  book.show(sheet, range(name) ?? { top: 1, left: 1, bottom: 1, right: 1 }).get(k(name))?.text;
const part = (bytes: Uint8Array, name: string) =>
  strFromU8(unzipSync(bytes)[name] ?? new Uint8Array());

test("places have names, and formulas follow when they are copied", () => {
  expect([1, 26, 27, 702, 703, 16384].map(letters)).toEqual(["A", "Z", "AA", "ZZ", "AAA", "XFD"]);
  expect(at(key(1048576, 16384))).toEqual([1048576, 16384]);
  expect(range("b2:A10")).toEqual({ top: 2, left: 1, bottom: 10, right: 2 });
  expect(range("XFE1")).toBeUndefined();
  expect(shift("A1+$B2+C$3+$D$4", 1, 1)).toBe("B2+$B3+D$3+$D$4");
  expect(shift("\"A1\"&'A1 b'!A1&LOG10(A1)&T1_x", 1, 0)).toBe("\"A1\"&'A1 b'!A2&LOG10(A2)&T1_x");
  expect(shift("SUM(A:A,2:3,$A:B)", 1, 1)).toBe("SUM(B:B,3:4,$A:C)");
  expect(shift("A1", -1, 0)).toBe("#REF!");
  expect(shift("Table1[A1]+Sheet1!A1", 1, 0)).toBe("Table1[A1]+Sheet1!A2");
});

test("a workbook opens with what Excel last showed", () => {
  const book = open();
  const [sheet] = book.file.sheets;
  expect(book.file.sheets.map((s) => s.name)).toEqual(["First & last", "Other"]);
  expect(sheet?.frozen).toEqual({ rows: 1, columns: 0 });
  expect(sheet?.merged).toEqual([{ top: 8, left: 1, bottom: 9, right: 2 }]);
  expect(shown(book, "B1")).toBe("Two runs <3");
  expect(shown(book, "B4")).toBe("0.3");
  expect(shown(book, "C2")).toBe("1/1/2025");
  expect(shown(book, "D6")).toBe("4");
  expect(shown(book, "A1", 1)).toBe("51");
  expect(shown(book, "B1", 1)).toBe("0.2");
  // only Excel knows these two; the second follows from the first
  expect(shown(book, "C3")).toBe("from a cube");
  expect(shown(book, "C4")).toBe("from a cube!");
  expect(book.unsure[0]?.size).toBe(1);
  expect(book.typed(0, k("B3"))).toBe("=A3*$A$2");
  expect(book.typed(0, k("C2"))).toBe("1/1/2025");
  expect(book.file.unseen).toEqual(["1 chart"]);
});

test("a change is worked out everywhere, and goes back on undo", () => {
  const book = open();
  book.type(0, [[k("A2"), "1"]]);
  expect([shown(book, "B4"), shown(book, "A5"), shown(book, "A1", 1)]).toEqual(["3", "6", "60"]);
  book.undo();
  expect([shown(book, "B4"), shown(book, "A1", 1)]).toEqual(["0.3", "51"]);
  book.redo();
  expect(shown(book, "A1", 1)).toBe("60");
  book.type(0, [[k("C3"), "typed over"]]);
  expect(shown(book, "C4")).toBe("typed over!");
  book.undo();
  expect(shown(book, "C3")).toBe("from a cube");
});

test("what is typed is understood", () => {
  const book = open();
  const type = (input: string, name = "E1") => {
    book.type(0, [[k(name), input]]);
    return [shown(book, name), book.cell(0, k(name))?.value];
  };
  expect(type("00123")).toEqual(["123", { type: "number", value: 123 }]);
  expect(type("'00123")).toEqual(["00123", { type: "text", value: "00123" }]);
  expect(type("5%", "E2")).toEqual(["5%", { type: "number", value: 0.05 }]);
  expect(book.typed(0, k("E2"))).toBe("5%");
  expect(type("1/2/2025", "E3")).toEqual(["1/2/2025", { type: "number", value: 45659 }]);
  expect(type("true")).toEqual(["TRUE", { type: "truth", value: true }]);
  expect(type("=sum(A2:A3")[0]).toBe("2.1");
  expect(type("=1/3")[0]).toBe("0.333333333");
  expect(() => type("=1+*")).toThrow("isn't complete");
  expect(() => type("=LET(x,1,x)")).toThrow("only written in Excel");
  expect(type("=")).toEqual(["=", { type: "text", value: "=" }]);
  expect(shown(book, "E1")).toBe("=");
});

test("cells that Excel keeps together can't be broken here", () => {
  const book = open();
  expect(() => book.type(0, [[k("D6"), "1"]])).toThrow("One formula fills");
  expect(() => book.type(1, [[k("A3"), "1"]])).toThrow("table's heading");
  expect(shown(book, "D6")).toBe("4");
});

test("a save changes the cells that changed and nothing else", () => {
  const bytes = made();
  const book = open(bytes);
  book.type(0, [
    [k("A2"), "1"],
    [k("B3"), "a < b & c"],
    [k("F12"), "=XLOOKUP(2,A2:A4,A2:A4)"],
  ]);
  const saved = book.write();
  const [before, after] = [unzipSync(bytes), unzipSync(saved)];
  for (const name of [
    "xl/charts/chart1.xml",
    "xl/vbaProject.bin",
    "xl/drawings/drawing1.xml",
    "xl/styles.xml",
    "xl/sharedStrings.xml",
    "xl/tables/table1.xml",
  ])
    expect(after[name]).toEqual(before[name] as Uint8Array<ArrayBuffer>);
  const xml = part(saved, "xl/worksheets/sheet1.xml");
  expect(xml).toContain('<c r="A2"><v>1</v></c>');
  expect(xml).toContain(
    '<c r="B3" t="inlineStr"><is><t xml:space="preserve">a &lt; b &amp; c</t></is></c>',
  );
  // the others that shared its formula have their own now
  expect(xml).toContain('<c r="B2"><f>A2*$A$2</f><v>1</v></c>');
  expect(xml).toContain('<c r="B4"><f>A4*$A$2</f><v>3</v></c>');
  expect(xml).toContain(
    '<row r="12"><c r="F12"><f>_xlfn.XLOOKUP(2,A2:A4,A2:A4)</f><v>2</v></c></row>',
  );
  expect(xml).toContain('<f>CUBEVALUE("x",A2)</f><v>from a cube</v>');
  expect(xml).toContain('<dimension ref="A1:F12"/>');
  expect(xml).toContain('<drawing r:id="rId1"/>');
  expect(part(saved, "xl/worksheets/sheet2.xml")).toContain("<v>60</v>");
  expect(part(saved, "xl/workbook.xml")).toContain('<calcPr calcId="191029" fullCalcOnLoad="1"/>');
  expect(part(saved, "[Content_Types].xml")).not.toContain("calcChain");
  expect(after["xl/calcChain.xml"]).toBeUndefined();

  const again = open(saved);
  expect(["A2", "B3", "B4", "C3", "D6", "F12"].map((n) => shown(again, n))).toEqual([
    "1",
    "a < b & c",
    "3",
    "from a cube",
    "4",
    "2",
  ]);
  // and once more, with nothing changed but by then a different file
  expect(part(open(saved).write(), "xl/worksheets/sheet1.xml")).toBe(xml);
});

test("looks are added to the file, not changed in it", () => {
  const book = open();
  book.restyle(0, [k("A1"), k("A2")], { italic: true });
  book.restyle(0, [k("A2")], { bold: true });
  book.type(0, [[k("E3"), "12.5%"]]);
  const saved = book.write();
  const again = open(saved);
  expect(again.look(0, k("A1"))).toMatchObject({ bold: true, italic: true, align: "center" });
  expect(again.look(0, k("A2"))).toMatchObject({ bold: true, italic: true });
  expect(again.look(0, k("B2"))).toMatchObject({ bold: false, italic: false });
  expect(shown(again, "E3")).toBe(shown(book, "E3"));
  expect(part(saved, "xl/styles.xml")).toContain("<b/><i/>");
});

test("copies carry their formulas along", () => {
  const book = open();
  const area = range("B2:B3");
  const to = range("B7:B10");
  if (!area || !to) throw new Error();
  expect(() => book.copy(0, area, 0, to)).not.toThrow();
  expect(book.typed(0, k("B9"))).toBe("=A9*$A$2");
  expect(book.sums(0, range("A2:A4") ?? area)).toEqual({ count: 3, sum: "5.1", average: "1.7" });
});

test("what isn't a workbook says so", () => {
  expect(() => new File(strToU8("PK no"))).toThrow("damaged");
  expect(() => new File(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toThrow("password");
  expect(() => new File(zipSync({ a: strToU8("b") }))).toThrow("damaged");
});

test("fifty thousand cells open and change quickly", () => {
  const rows = Array.from(
    { length: 5000 },
    (_, r) =>
      `<row r="${r + 1}">${Array.from({ length: 9 }, (_, c) => `<c r="${place(r + 1, c + 1)}"><v>${r * c}</v></c>`).join("")}<c r="J${r + 1}"><f>SUM(A${r + 1}:I${r + 1})</f><v>${r * 36}</v></c></row>`,
  );
  const bytes = made({
    ...PARTS,
    "xl/worksheets/sheet1.xml": `<worksheet ${X}><sheetData>${rows.join("")}</sheetData></worksheet>`,
  });
  const start = performance.now();
  const book = open(bytes);
  const opened = performance.now();
  book.type(0, [[k("B2"), "100"]]);
  const typed = performance.now();
  const saved = book.write();
  const done = performance.now();
  console.log(
    `open ${Math.round(opened - start)} ms, type ${Math.round(typed - opened)} ms, save ${Math.round(done - typed)} ms`,
  );
  expect(part(saved, "xl/worksheets/sheet1.xml")).toContain("<f>SUM(A2:I2)</f><v>135</v>");
  expect(done - start).toBeLessThan(20_000);
});
