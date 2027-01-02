// writes a few flat colours as a small PNG
import { deflateSync } from "node:zlib";

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (data: Uint8Array): number => {
  let c = 0xffffffff;
  for (const byte of data) c = (TABLE[(c ^ byte) & 255] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function chunk(type: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length);
  body.copy(out, 4);
  out.writeUInt32BE(crc(body), body.length + 4);
  return out;
}

export function png(pixels: (string | null)[], width: number): Buffer {
  const colors = [null, ...new Set(pixels.filter((p) => p !== null))];
  if (colors.length > 256) throw new Error("too many colours");
  const index = new Map(colors.map((c, i) => [c, i]));
  const height = pixels.length / width;
  const rows = Buffer.alloc((width + 1) * height);
  for (const [i, pixel] of pixels.entries())
    rows[Math.floor(i / width) * (width + 1) + 1 + (i % width)] = index.get(pixel) ?? 0;
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width);
  head.writeUInt32BE(height, 4);
  head.set([8, 3, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("PLTE", Buffer.from(colors.map((c) => c?.slice(1) ?? "000000").join(""), "hex")),
    chunk("tRNS", Buffer.from([0])),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", new Uint8Array()),
  ]);
}
