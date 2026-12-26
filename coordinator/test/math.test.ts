import { expect, test } from "bun:test";
import katex from "katex";
import { plainMath, typeset } from "../src/ui/math";

const found = (text: string) =>
  plainMath(text).flatMap((part) => (typeof part === "string" ? [] : [part.source]));
const tex = (text: string) =>
  plainMath(text)
    .map((part) => (typeof part === "string" ? part : part.tex))
    .join("")
    .replace(/\s+/g, " ");

test("maths typed in plain text becomes TeX", () => {
  const cases = {
    S_AB: "S_{AB}",
    "sqrt(S_AA S_BB)": "\\sqrt{S_{AA}\\,S_{BB}}",
    "S = E[C(x_1..x_K)]": "S = \\mathbb{E}[C(x_{1},\\ldots,x_{K})]",
    "C = 1[x=y]": "C = \\mathbf{1}[x=y]",
    "(K_e - 1) H_{K_e}": "(K_{e} - 1)\\,H_{K_{e}}",
    "S(inf)^(1-1/N) <= S(N)": "S(\\infty )^{1-1/N} \\le S(N)",
    "pass^k": "\\text{pass}^{k}",
    "m = max p": "m = \\max p",
    "Σ_j w_j ≤ θ": "\\sum _{j} w_{j} \\le \\theta ",
    "P(all agree)": "P(\\text{all}\\ \\text{agree})",
  };
  for (const [plain, set] of Object.entries(cases)) {
    expect(tex(plain)).toBe(set);
    expect(() => katex.renderToString(set, { throwOnError: true })).not.toThrow();
  }
});

test("only the maths in a sentence is taken", () => {
  expect(found("caps S_AB at sqrt(S_AA S_BB), and S_AB equals the mean.")).toEqual([
    "S_AB",
    "sqrt(S_AA S_BB)",
    "S_AB",
  ]);
  expect(found("so (k-1)h <= -log c(k) <= kh <= 2(k-1)h. Hence")).toEqual([
    "(k-1)h <= -log c(k) <= kh <= 2(k-1)h",
  ]);
  expect(
    plainMath("a S_x b")
      .map((p) => (typeof p === "string" ? p : p.source))
      .join(""),
  ).toBe("a S_x b");
});

test("prose, code and numbers stay as they are", () => {
  for (const text of [
    "A plan is a file, and I read it.",
    "It costs $0.0043/min, or 47.1%, on 2026-12-23.",
    "Set min_p 0.0, top_k 20 and max_tokens 10.",
    "coop_wo_comm and my_file.py in src/ui/math.ts",
    "option(s) and/or w/o the 1-D array (see above)",
    "k-way, N-agent, pre-fork, e.g. this one (2606.02646, 2502.00674)",
    "Docs -> Vision -> Demo",
    "0.60 → 1.00",
  ])
    expect(found(text)).toEqual([]);
});

test("a hostile page can't hang it, link out or bring html", () => {
  const start = performance.now();
  for (const piece of ["(", "|-", "S_x(", "a ", "^", "P(a ", "x_1 + "])
    plainMath(piece.repeat(20_000));
  expect(performance.now() - start).toBeLessThan(5000);
  const html = typeset('\\href{javascript:alert(1)}{x}\\htmlClass{a}{b}"><img src=x>');
  expect(html).not.toContain("<img");
  expect(html).not.toMatch(/href=/);
});
