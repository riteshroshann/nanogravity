/** how a text file is written down, so it goes back the way it came */
export interface Hand {
  wide: boolean;
  mark: boolean;
  ends: "\n" | "\r\n";
}

export function read(bytes: Uint8Array): { text: string; hand: Hand } {
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe;
  let text: string;
  try {
    text = new TextDecoder(wide ? "utf-16le" : "utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    throw new Error("This isn't written in a way that can be shown here.");
  }
  if (text.includes("\0")) throw new Error("This isn't a text file.");
  const mark = text.startsWith("\uFEFF");
  if (mark) text = text.slice(1);
  const returns = text.split("\r\n").length - 1;
  const lines = text.split("\n").length - 1;
  return {
    text: text.replace(/\r\n?/g, "\n"),
    hand: { wide, mark, ends: returns * 2 > lines ? "\r\n" : "\n" },
  };
}

export function write(text: string, { wide, mark, ends }: Hand): Uint8Array {
  const all = (mark ? "\uFEFF" : "") + (ends === "\n" ? text : text.replaceAll("\n", ends));
  if (!wide) return new TextEncoder().encode(all);
  const bytes = new DataView(new ArrayBuffer(all.length * 2));
  for (let i = 0; i < all.length; i++) bytes.setUint16(i * 2, all.charCodeAt(i), true);
  return new Uint8Array(bytes.buffer);
}

/** the one stretch that differs, so a newer version of a file doesn't move what is being read */
export function difference(was: string, is: string): { from: number; to: number; insert: string } {
  const least = Math.min(was.length, is.length);
  let from = 0;
  while (from < least && was[from] === is[from]) from++;
  let end = 0;
  while (end < least - from && was[was.length - 1 - end] === is[is.length - 1 - end]) end++;
  return { from, to: was.length - end, insert: is.slice(from, is.length - end) };
}
