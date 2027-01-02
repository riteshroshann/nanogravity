/** places in a sheet, and the formulas that name them */

export interface Range {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

export const ROWS = 1_048_576;
export const COLUMNS = 16_384;

export function letters(column: number): string {
  let name = "";
  for (let n = column; n > 0; n = Math.floor((n - 1) / 26))
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}
export const column = (name: string): number =>
  [...name.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);

export const place = (row: number, col: number): string => letters(col) + row;

export function range(text: string): Range | undefined {
  const found = text
    .replaceAll("$", "")
    .trim()
    .match(/^([A-Za-z]{1,3})(\d{1,7})(?::([A-Za-z]{1,3})(\d{1,7}))?$/);
  if (!found) return;
  const [, c1 = "", r1 = "", c2 = c1, r2 = r1] = found;
  const [a, b, c, d] = [Number(r1), Number(r2), column(c1), column(c2)];
  const all = {
    top: Math.min(a, b),
    bottom: Math.max(a, b),
    left: Math.min(c, d),
    right: Math.max(c, d),
  };
  return all.top > 0 && all.bottom <= ROWS && all.right <= COLUMNS ? all : undefined;
}

export const within = (row: number, col: number, r: Range): boolean =>
  row >= r.top && row <= r.bottom && col >= r.left && col <= r.right;

/** text and quoted sheet names, which hold nothing that moves, then everything that can be a place */
const PARTS =
  /"(?:[^"]|"")*"|'(?:[^']|'')*'|\[[^\]]*\]|(?<![\w.$])(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})(?![\w(.!])|(?<![\w.$:])(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})(?![\w(.!])|(?<![\w.$:])(\$?)(\d{1,7}):(\$?)(\d{1,7})(?![\w(.!])/g;

/** the formula as it reads when its cell is copied so many rows down and columns across */
export function shift(formula: string, down: number, across: number): string {
  const col = (fixed: string, name: string) => {
    const to = fixed ? column(name) : column(name) + across;
    return to < 1 || to > COLUMNS ? undefined : fixed + letters(to);
  };
  const row = (fixed: string, n: string) => {
    const to = fixed ? Number(n) : Number(n) + down;
    return to < 1 || to > ROWS ? undefined : fixed + to;
  };
  const gone = "#REF!";
  return formula.replace(PARTS, (all, ...g: (string | undefined)[]) => {
    const [cd, c, rd, r, c1d, c1, c2d, c2, r1d, r1, r2d, r2] = g;
    if (c && r) {
      const [a, b] = [col(cd ?? "", c), row(rd ?? "", r)];
      return a && b ? a + b : gone;
    }
    if (c1 && c2) {
      const [a, b] = [col(c1d ?? "", c1), col(c2d ?? "", c2)];
      return a && b ? `${a}:${b}` : gone;
    }
    if (r1 && r2) {
      const [a, b] = [row(r1d ?? "", r1), row(r2d ?? "", r2)];
      return a && b ? `${a}:${b}` : gone;
    }
    return all;
  });
}

/** the areas a formula names, whatever sheet they are on */
export const mentions = (formula: string): Range[] =>
  [
    ...formula
      .replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'/g, "")
      .matchAll(/(?<![\w.])\$?[A-Za-z]{1,3}\$?\d{1,7}(?::\$?[A-Za-z]{1,3}\$?\d{1,7})?(?![\w(.!])/g),
  ].flatMap(([name]) => range(name) ?? []);

/** functions newer than the format, which a file must name in full or Excel won't know them */
const NEWER =
  /(?<![\w.])(XLOOKUP|XMATCH|FILTER|SORT|SORTBY|UNIQUE|SEQUENCE|RANDARRAY|TEXTJOIN|CONCAT|IFS|SWITCH|MAXIFS|MINIFS|IFNA|TEXTSPLIT|TEXTBEFORE|TEXTAFTER|VSTACK|HSTACK|TOROW|TOCOL|WRAPROWS|WRAPCOLS|TAKE|DROP|CHOOSEROWS|CHOOSECOLS|EXPAND|DAYS|ISOWEEKNUM|NUMBERVALUE|FORMULATEXT|SHEET|SHEETS|XOR|BITAND|BITOR|BITXOR|CEILING\.MATH|FLOOR\.MATH|STDEV\.S|STDEV\.P|VAR\.S|VAR\.P|RANK\.EQ|RANK\.AVG|PERCENTILE\.INC|PERCENTILE\.EXC|QUARTILE\.INC|QUARTILE\.EXC|MODE\.SNGL|NORM\.DIST|NORM\.INV|NORM\.S\.DIST|NORM\.S\.INV|T\.DIST|T\.INV|T\.TEST|CHISQ\.DIST|CHISQ\.TEST|F\.DIST|F\.TEST|CONFIDENCE\.NORM|CONFIDENCE\.T|COVARIANCE\.P|COVARIANCE\.S|BINOM\.DIST|POISSON\.DIST|EXPON\.DIST|AGGREGATE)\(/gi;

const outsideText = (formula: string, change: (part: string) => string): string =>
  formula
    .split(/("(?:[^"]|"")*")/)
    .map((part, i) => (i % 2 ? part : change(part)))
    .join("");

export const toFile = (formula: string): string =>
  outsideText(formula, (part) =>
    part.replace(NEWER, (_, name: string) => {
      const full = name.toUpperCase();
      return `_xlfn.${/^(FILTER|SORT)$/.test(full) ? "_xlws." : ""}${full}(`;
    }),
  );
export const fromFile = (formula: string): string =>
  outsideText(formula, (part) => part.replace(/_xlfn\.(_xlws\.)?|_xlpm\./g, ""));
