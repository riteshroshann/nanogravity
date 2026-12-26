import katex from "katex";
import type { TokenizerAndRendererExtension } from "marked";

/** typesets TeX. links, html and endless macros stay off, as a repository can write it too */
export function typeset(tex: string, display = false, source = tex): string {
  const label = source.replace(/[&"<>]/g, (c) => `&#${c.charCodeAt(0)};`);
  const html = katex.renderToString(tex, {
    displayMode: display,
    output: "html",
    throwOnError: false,
    trust: false,
    strict: false,
    maxSize: 20,
    maxExpand: 200,
  });
  return `<span role="math" aria-label="${label}">${html}</span>`;
}

const quoted = (tex: string) => tex.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);
const held = (tex: string, display: boolean) =>
  `<span data-tex="${display ? "block" : "inline"}">${quoted(tex.trim())}</span>`;

/** $a$, $$a$$, \(a\) and \[a\]. prices and shell variables have a space or a letter in the way */
export const dollars: TokenizerAndRendererExtension[] = [
  {
    name: "mathBlock",
    level: "block",
    start: (text) => text.match(/^ {0,3}(\$\$|\\\[)/m)?.index,
    tokenizer(raw) {
      const found = /^ {0,3}(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])[ \t]*(?:\n|$)/.exec(raw);
      if (found) return { type: "mathBlock", raw: found[0], text: found[1] ?? found[2] ?? "" };
    },
    renderer: (token) => `<p>${held(token.text, true)}</p>\n`,
  },
  {
    name: "math",
    level: "inline",
    start: (text) => text.match(/\$|\\[([]/)?.index,
    tokenizer(raw) {
      const found =
        /^\$\$([^$]+?)\$\$/.exec(raw) ??
        /^\$(?!\s)((?:\\.|[^$\\\n]|\n(?!\n))+?)(?<!\s)\$(?![\w$])/.exec(raw) ??
        /^\\\(([\s\S]+?)\\\)/.exec(raw) ??
        /^\\\[([\s\S]+?)\\\]/.exec(raw);
      if (found) return { type: "math", raw: found[0], text: found[1] ?? "" };
    },
    renderer: (token) => held(token.text, token.raw.startsWith("$$")),
  },
];

// notes are full of maths typed on a plain keyboard: S_AB <= sqrt(S_AA S_BB). what follows finds
// it and turns it into TeX. it has to be sure, because wrongly set prose is worse than plain maths

type Kind = "atom" | "op" | "relation" | "open" | "close" | "power" | "comma" | "words" | "space";
interface Token {
  kind: Kind;
  raw: string;
  tex: string;
  at: number;
  /** on its own enough to call the run maths */
  sure?: boolean;
}

const GREEK =
  "alpha|beta|gamma|delta|epsilon|theta|lambda|sigma|omega|rho|tau|phi|psi|mu|eta|Delta|Sigma|Omega|Phi";
const NAMED = "sum|prod|log|ln|exp|max|min";
const OPERATOR = new RegExp(`^(?:${NAMED}|[ΣΠ∑∏])(?:_|$)`);
const LABELS = "eff|max|min|total|opt|inf|avg";
const SUB = `_(?:\\{[^{}\\n]{1,40}\\}|(?:${LABELS})(?!\\w)|[A-Za-z0-9]{1,2}(?!\\w))`;
const LETTERS: Record<string, string> = {
  α: "alpha",
  β: "beta",
  γ: "gamma",
  δ: "delta",
  ε: "varepsilon",
  ζ: "zeta",
  η: "eta",
  θ: "theta",
  κ: "kappa",
  λ: "lambda",
  μ: "mu",
  ν: "nu",
  ξ: "xi",
  π: "pi",
  ρ: "rho",
  σ: "sigma",
  τ: "tau",
  φ: "varphi",
  χ: "chi",
  ψ: "psi",
  ω: "omega",
  Γ: "Gamma",
  Δ: "Delta",
  Θ: "Theta",
  Λ: "Lambda",
  Φ: "Phi",
  Ψ: "Psi",
  Ω: "Omega",
  Σ: "sum",
  Π: "prod",
  "∑": "sum",
  "∏": "prod",
  "∞": "infty",
};
const SIGMA = Object.keys(LETTERS).join("");
// min_p, min_df and max_tokens are settings, not maths
const SETTING = /(?:min|max)_(?:p\b|\w\w)/y;
const ID = new RegExp(`(${NAMED}|Var|${GREEK}|[A-Za-z${SIGMA}])(${SUB})?(?![A-Za-z0-9_'’])`, "y");
const PAIR = /([a-z])([A-Z])(?![A-Za-z0-9_'’])/y;
const NAME = /(?:TV|KL|Pr|Cov)(?=\()/y;
const NUMBER = /\d+(?:[.,]\d+)*%?(?![a-z_]|[A-Z]{2}|[.]\d)/y;
const WORD = /[A-Za-z][A-Za-z'’-]*/y;
const SIGN = /\.\.\.?|<=|>=|!=|->|[=<>~+\-*/|,^()[\]{}≤≥≠≈→∈·×−±…]/y;
const SIGNS: Record<string, [Kind, string]> = {
  "..": ["op", ",\\ldots,"],
  "...": ["op", ",\\ldots,"],
  "<=": ["relation", "\\le "],
  ">=": ["relation", "\\ge "],
  "!=": ["relation", "\\ne "],
  "->": ["relation", "\\to "],
  "=": ["relation", "="],
  "<": ["relation", "<"],
  ">": ["relation", ">"],
  "~": ["relation", "\\sim "],
  "≤": ["relation", "\\le "],
  "≥": ["relation", "\\ge "],
  "≠": ["relation", "\\ne "],
  "≈": ["relation", "\\approx "],
  "→": ["relation", "\\to "],
  "∈": ["relation", "\\in "],
  "·": ["op", "\\cdot "],
  "×": ["op", "\\times "],
  "−": ["op", "-"],
  "±": ["op", "\\pm "],
  "…": ["op", "\\ldots "],
  "+": ["op", "+"],
  "-": ["op", "-"],
  "*": ["op", "\\cdot "],
  "/": ["op", "/"],
  "|": ["op", "\\mid "],
  ",": ["comma", ","],
  "^": ["power", "^"],
  "(": ["open", "("],
  "[": ["open", "["],
  "{": ["open", "\\{"],
  ")": ["close", ")"],
  "]": ["close", "]"],
  "}": ["close", "\\}"],
};

const spelled = (text: string) => `\\text{${text.replace(/[\\{}$&#^_%~]/g, " ")}}`;

function subscript(raw: string): string {
  const inner = raw.replace(/^_\{?|\}$/g, "");
  if (/^[A-Za-z0-9](?:\s*[,=+-]\s*[A-Za-z0-9])*$|^[A-Z0-9]{2}$/.test(inner)) return `_{${inner}}`;
  const id = new RegExp(`^(${GREEK}|[A-Za-z])(${SUB})?$`).exec(inner);
  if (id) return `_{${identifier(id[1] ?? "", id[2], "")}}`;
  return `_{${spelled(inner)}}`;
}

function identifier(name: string, sub: string | undefined, next: string): string {
  const below = sub ? subscript(sub) : "";
  if (name === "Var") return `\\operatorname{Var}${below}`;
  if (name === "E" && (sub || next === "[")) return `\\mathbb{E}${below}`;
  const spelt = LETTERS[name] ?? (name.length > 1 ? name : "");
  return `${spelt ? `\\${spelt} ` : name}${below}`;
}

// no formula in a sentence is longer, and a wall of brackets must not take a second to refuse
const LONGEST = 160;

/** the longest stretch from here that reads as maths, before its loose ends are cut off */
function scan(text: string, from: number): Token[] {
  const tokens: Token[] = [];
  /** what each open bracket belongs to: words are fine inside P(...) and E[...] */
  const spoken: boolean[] = [];
  let at = from;
  const take = (pattern: RegExp) => {
    pattern.lastIndex = at;
    return pattern.exec(text);
  };
  const add = (kind: Kind, raw: string, tex: string, sure = false) => {
    tokens.push({ kind, raw, tex, at, sure });
    at += raw.length;
  };
  while (at < text.length && tokens.length < LONGEST) {
    const last = tokens.at(-1);
    const space = take(/\s+/y);
    if (space) {
      add("space", space[0], " ");
      continue;
    }
    // a word raised to something, as in pass^k, or something raised to a word
    const base = take(/[a-z]{2,}(?=\^)/y) ?? (last?.kind === "power" && take(/[A-Z][a-z]+/y));
    if (base) {
      add("atom", base[0], spelled(base[0]));
      continue;
    }
    const sqrt = take(/(?:sqrt|√)(?=\()/y);
    if (sqrt) {
      add("atom", sqrt[0], "\\sqrt", true);
      continue;
    }
    if (last?.raw === "(" && take(/inf(?=\))/y)) {
      add("atom", "inf", "\\infty ");
      continue;
    }
    const pair = take(PAIR);
    if (pair) {
      const [raw, a, b] = pair;
      add("atom", raw, a === "d" ? raw : `${a}_{${b}}`, text[at + 2] === "(");
      continue;
    }
    const name = take(NAME);
    if (name) {
      add("atom", name[0], `\\mathrm{${name[0]}}`, true);
      continue;
    }
    if (take(SETTING)) break;
    const id = take(ID);
    if (id) {
      const [raw, base = "", sub] = id;
      const next = text[at + raw.length] ?? "";
      const article =
        /^[aAI]$/.test(raw) &&
        !spoken.length &&
        !/^(?:[([^]|\s*[=<>~+*/|])/.test(text.slice(at + 1));
      if (article) break;
      const called = base.length === 1 && (next === "(" || next === "[");
      add("atom", raw, identifier(base, sub, next), Boolean(sub) || called);
      continue;
    }
    const number = take(NUMBER);
    if (number) {
      const one = number[0] === "1" && text[at + 1] === "[";
      add("atom", number[0], one ? "\\mathbf{1}" : number[0].replace("%", "\\%"), one);
      continue;
    }
    // two letters side by side multiply, but only between relations: a <= kh <= b
    const product =
      tokens.findLast((t) => t.kind !== "space")?.kind === "relation" &&
      take(/[a-z]{2}(?=\s*(?:[<>]=?|=|≤|≥))/y);
    if (product) {
      add("atom", product[0], product[0]);
      continue;
    }
    const word = take(WORD);
    if (word) {
      if (!spoken.at(-1)) break;
      add("words", word[0], spelled(word[0]));
      continue;
    }
    const sign = take(SIGN);
    if (!sign) break;
    const [kind, tex] = SIGNS[sign[0]] as [Kind, string];
    if (kind === "open") spoken.push(/^[PE](?:_|$)/.test(last?.raw ?? "") || !!spoken.at(-1));
    if (kind === "close" && !spoken.length) break;
    if (kind === "close") spoken.pop();
    if (kind === "comma" && !spoken.length) break;
    if (kind === "power" && last?.kind !== "atom" && last?.kind !== "close") break;
    add(kind, sign[0], tex, kind === "power");
  }
  return tokens;
}

const nesting = (t: Token): number => (t.kind === "open" ? 1 : t.kind === "close" ? -1 : 0);

/** cuts what a run can't start or end with, or gives up on it */
function trim(tokens: Token[]): Token[] {
  let [from, to] = [0, tokens.length];
  // kept up to date instead of counted again, or a wall of brackets takes seconds
  let depth = tokens.reduce((n, t) => n + nesting(t), 0);
  for (;;) {
    const first = tokens[from];
    const last = tokens[to - 1];
    if (from >= to || !first || !last) return [];
    const back = (n: number) => (to - n >= from ? tokens[to - n] : undefined);
    const minus = /^[-−]$/.test(first.raw) && from + 1 < to && tokens[from + 1]?.kind === "atom";
    const star = last.raw === "*" && back(2)?.kind === "atom";
    let cut: "first" | "last";
    if (!minus && !["atom", "open"].includes(first.kind)) cut = "first";
    else if (!star && !["atom", "close"].includes(last.kind)) cut = "last";
    else if (first.kind === "open" && depth > 0) cut = "first";
    // a loose number or letter after the maths belongs to the sentence
    else if (back(2)?.kind === "space" && !/op|relation/.test(back(3)?.kind ?? "op")) {
      if (last.sure || last.kind === "close" || OPERATOR.test(back(3)?.raw ?? "")) break;
      cut = "last";
    } else break;
    depth -= nesting(cut === "first" ? first : last);
    if (cut === "first") from++;
    else to--;
  }
  return depth > 0 ? [] : tokens.slice(from, to);
}

function certain(run: Token[]): boolean {
  const solid = run.filter((t) => t.kind !== "space");
  return solid.some((token, i) => {
    if (token.sure) return true;
    const [before, after] = [solid[i - 1], solid[i + 1]];
    const letter = (t?: Token) => t?.kind === "atom" && !/^[\d]/.test(t.raw);
    if (token.kind === "relation")
      return Boolean(before && after) && (letter(before) || letter(after));
    // 1-S, the rest of a probability; 1-D is a kind of array
    if (/^[-−]$/.test(token.raw))
      return before?.raw === "1" && /^[A-CE-Za-z]$/.test(after?.raw ?? "");
    if (token.raw === "/")
      return /^[A-Za-z](?:_|$)/.test(after?.raw ?? "") && /^\d+$/.test(before?.raw ?? "");
    return false;
  });
}

/** the index just past the bracket that opens at `from` */
function closing(run: Token[], from: number): number {
  let depth = 0;
  for (let i = from; i < run.length; i++) {
    if (run[i]?.kind === "open") depth++;
    if (run[i]?.kind === "close" && --depth === 0) return i + 1;
  }
  return run.length;
}

function toTex(run: Token[]): string {
  let tex = "";
  for (let i = 0; i < run.length; i++) {
    const token = run[i] as Token;
    const next = run[i + 1];
    if (token.tex === "\\sqrt" || (token.kind === "power" && next?.raw === "(")) {
      const end = closing(run, i + 1);
      tex += `${token.tex}{${toTex(run.slice(i + 2, end - 1))}}`;
      i = end - 1;
    } else if (token.kind === "power") {
      let end = i + (/^[-−]$/.test(next?.raw ?? "") ? 3 : 2);
      if (next?.raw === "|") end = run.findIndex((t, j) => j > i + 1 && t.raw === "|") + 1 || end;
      else if (run[end]?.kind === "open" && /^[-−]$/.test(next?.raw ?? "")) end = closing(run, end);
      const inner = run.slice(i + 1, end);
      tex += `^{${inner.map((t) => (t.raw === "|" ? "|" : t.tex)).join("")}}`;
      i = end - 1;
    } else if (token.raw === "*" && (!next || next.kind === "close" || next.kind === "comma")) {
      tex += tex.endsWith("}") ? "{}^{*}" : "^{*}";
    } else if (token.kind === "space") {
      const before = run[i - 1]?.kind ?? "";
      const words = before === "words" || next?.kind === "words";
      const apart =
        /atom|close/.test(before) &&
        /atom|open/.test(next?.kind ?? "") &&
        !OPERATOR.test(run[i - 1]?.raw ?? "");
      tex += words ? "\\ " : apart ? "\\," : " ";
    } else tex += token.tex;
  }
  return tex;
}

/** splits text into prose and the maths found in it */
export function plainMath(text: string): (string | { source: string; tex: string })[] {
  const parts: (string | { source: string; tex: string })[] = [];
  let done = 0;
  let at = 0;
  while (at < text.length) {
    const inWord = /[\w@/.'’\\-]/.test(text[at - 1] ?? "") && /\w/.test(text[at] ?? "");
    const found = inWord ? [] : scan(text, at);
    const tail = found.at(-1);
    if (tail && !certain(found)) {
      // nothing in it is maths, so no part of it is either
      at = tail.at + tail.raw.length;
      continue;
    }
    const run = trim(found);
    const first = run[0];
    const last = run.at(-1);
    if (!first || !last || !certain(run)) {
      // on to the next place maths could start
      at++;
      while (at < text.length && /\w/.test(text[at - 1] ?? "") && /\w/.test(text[at] ?? "")) at++;
      continue;
    }
    const end = last.at + last.raw.length;
    if (first.at > done) parts.push(text.slice(done, first.at));
    parts.push({ source: text.slice(first.at, end), tex: toTex(run) });
    done = at = end;
  }
  if (done < text.length) parts.push(text.slice(done));
  return parts;
}
