// Just enough of Electron's asar format to edit one in place.
// Layout: [4][pickle size] pickle{payload size, string length, header json, pad} then file data.
import { createHash } from "node:crypto";

export type Integrity = { algorithm: "SHA256"; hash: string; blockSize: number; blocks: string[] };
export type Entry = { offset?: string; size?: number; files?: Record<string, Entry>; integrity?: Integrity };

const BLOCK = 4 * 1024 * 1024;

export const sha = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");

// the hash Electron compares against the record in the exe: the raw header, byte for byte
export const headerHash = (asar: Buffer) => sha(asar.subarray(16, 16 + asar.readUInt32LE(12)));

export function readAsar(asar: Buffer) {
  const header = JSON.parse(asar.subarray(16, 16 + asar.readUInt32LE(12)).toString()) as Entry;
  return { header, data: asar.subarray(8 + asar.readUInt32LE(4)) };
}

export function writeAsar(header: Entry, data: Buffer): Buffer {
  const json = Buffer.from(JSON.stringify(header));
  const padded = (json.length + 3) & ~3;
  const head = Buffer.alloc(16 + padded);
  head.writeUInt32LE(4, 0);
  head.writeUInt32LE(8 + padded, 4);
  head.writeUInt32LE(4 + padded, 8);
  head.writeUInt32LE(json.length, 12);
  json.copy(head, 16);
  return Buffer.concat([head, data]);
}

export function integrity(content: Buffer): Integrity {
  const blocks: string[] = [];
  for (let i = 0; i < Math.max(content.length, 1); i += BLOCK) blocks.push(sha(content.subarray(i, i + BLOCK)));
  return { algorithm: "SHA256", hash: sha(content), blockSize: BLOCK, blocks };
}

export function entryAt(header: Entry, path: string): Entry {
  let node = header;
  for (const part of path.split("/")) {
    const next = node.files?.[part];
    if (!next) throw new Error(`${path} not found in app.asar`);
    node = next;
  }
  return node;
}

export const contentOf = (data: Buffer, e: Entry) => data.subarray(Number(e.offset), Number(e.offset) + (e.size ?? 0));

// Goose.exe embeds the asar header hash in a small JSON record; overwrite its 64 hex chars
const record = Buffer.from(String.raw`[{"file":"resources\\app.asar","alg":"SHA256","value":"`);
export function stamp(exe: Buffer, hash: string) {
  const at = exe.indexOf(record);
  if (at < 0) throw new Error("asar integrity record not found in the exe");
  exe.write(hash, at + record.length);
}
