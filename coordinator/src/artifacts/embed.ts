import fs from "node:fs";

/** where each part of model.bin starts; see scripts/model.ts */
interface Model {
  dims: number;
  words: Map<string, number>;
  scales: Float32Array;
  weights: Int8Array;
}

/**
 * Turns text into a direction, so that text with a similar meaning points a similar way.
 * It is a table of words made by Minish Lab (potion-base-8M, MIT) and an average:
 * no network, no model server, a fraction of a millisecond.
 */
export class Embedder {
  private model: Model | null = null;

  constructor(private file: string) {}

  get dims(): number {
    return this.load().dims;
  }

  private load(): Model {
    if (this.model) return this.model;
    const data = fs.readFileSync(this.file);
    const [count = 0, dims = 0, names = 0] = new Uint32Array(
      data.buffer.slice(data.byteOffset, data.byteOffset + 12),
    );
    let at = 12;
    const words = new Map(
      data
        .subarray(at, at + names)
        .toString("utf8")
        .split("\n")
        .map((word, i) => [word, i]),
    );
    at += names;
    const scales = new Float32Array(
      data.buffer.slice(data.byteOffset + at, data.byteOffset + at + count * 4),
    );
    at += count * 4;
    const weights = new Int8Array(
      data.buffer.slice(data.byteOffset + at, data.byteOffset + at + count * dims),
    );
    this.model = { dims, words, scales, weights };
    return this.model;
  }

  tokens(text: string): number[] {
    const { words } = this.load();
    const plain = text
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{Mn}/gu, "");
    const out: number[] = [];
    for (const [word] of plain.matchAll(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu)) {
      const pieces: number[] = [];
      let start = 0;
      while (start < word.length && word.length <= 100) {
        let end = word.length;
        let found: number | undefined;
        for (; end > start; end--) {
          found = words.get((start ? "##" : "") + word.slice(start, end));
          if (found !== undefined) break;
        }
        if (found === undefined) break;
        pieces.push(found);
        start = end;
      }
      // a word with an unknown part says nothing
      if (start === word.length) out.push(...pieces);
    }
    return out;
  }

  /** null when the text has no known words */
  embed(text: string): Int8Array | null {
    const { dims, scales, weights } = this.load();
    const sum = new Float32Array(dims);
    const tokens = this.tokens(text.slice(0, 6000));
    if (!tokens.length) return null;
    for (const token of tokens) {
      const scale = scales[token] ?? 0;
      const row = token * dims;
      for (let d = 0; d < dims; d++) sum[d] = (sum[d] ?? 0) + (weights[row + d] ?? 0) * scale;
    }
    const length = Math.hypot(...sum);
    return length ? Int8Array.from(sum, (v) => Math.round((v / length) * 127)) : null;
  }
}
