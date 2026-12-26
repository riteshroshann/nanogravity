import fs from "node:fs";

/** nothing is added past this, and there is room above it, so a log that was written can be read */
const FULL = 100_000_000;
const MAX = 200_000_000;

/**
 * A file of JSON lines that several programs add to at once. Each write is one append, and what
 * others wrote is read from where the last read stopped.
 */
export class Log {
  private offset = 0;
  private born = 0;

  constructor(readonly file: string) {}

  /** the lines added since the last time, or null when it is another file now */
  read(): unknown[] | null {
    const stat = fs.statSync(this.file, { throwIfNoEntry: false });
    if (!stat) {
      if (!this.offset) return [];
      this.offset = 0;
      return null;
    }
    if (stat.size < this.offset || (this.born && stat.ino !== this.born)) {
      this.offset = this.born = 0;
      return null;
    }
    this.born = stat.ino;
    if (stat.size > MAX) throw new Error("This project's tracker has grown too large to open.");
    if (stat.size === this.offset) return [];
    const data = Buffer.alloc(stat.size - this.offset);
    const handle = fs.openSync(this.file, "r");
    let length = 0;
    try {
      length = fs.readSync(handle, data, 0, data.length, this.offset);
    } finally {
      fs.closeSync(handle);
    }
    // someone may be halfway through a line; the rest is read next time
    const end = data.subarray(0, length).lastIndexOf(10) + 1;
    this.offset += end;
    return data
      .toString("utf8", 0, end)
      .split("\n")
      .flatMap((line) => {
        try {
          return line ? [JSON.parse(line)] : [];
        } catch {
          return []; // a crash can leave half a line; the rest is fine
        }
      });
  }

  /** how full it is, from 0 to 1 */
  get used(): number {
    return (fs.statSync(this.file, { throwIfNoEntry: false })?.size ?? 0) / FULL;
  }

  append(lines: unknown[]): void {
    if (!lines.length) return;
    const text = lines.map((line) => `${JSON.stringify(line)}\n`).join("");
    // starts on a line of its own, even after a write that a crash cut short
    const stat = fs.statSync(this.file, { throwIfNoEntry: false });
    if ((stat?.size ?? 0) + Buffer.byteLength(text) > FULL)
      throw new Error("This project's tracker is full, so nothing was added.");
    fs.appendFileSync(this.file, stat?.size && !this.endsClean(stat.size) ? `\n${text}` : text, {
      mode: 0o600,
    });
  }

  private endsClean(size: number): boolean {
    const last = Buffer.alloc(1);
    const handle = fs.openSync(this.file, "r");
    try {
      fs.readSync(handle, last, 0, 1, size - 1);
    } finally {
      fs.closeSync(handle);
    }
    return last[0] === 10;
  }
}
