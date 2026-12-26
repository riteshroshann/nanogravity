// packs potion-base-8M (Minish Lab, MIT) into media/model.bin: 30 MB of floats become 7.6 MB of bytes
// usage: bun scripts/model.ts model.safetensors vocab.txt
const [weightsFile = "", vocabFile = ""] = process.argv.slice(2);
const raw = await Bun.file(weightsFile).arrayBuffer();
const header = Number(new DataView(raw).getBigUint64(0, true));
const { embeddings } = JSON.parse(new TextDecoder().decode(raw.slice(8, 8 + header)));
const [count, dims] = embeddings.shape as [number, number];
const floats = new Float32Array(raw.slice(8 + header, 8 + header + count * dims * 4));
const words = new TextEncoder().encode((await Bun.file(vocabFile).text()).trimEnd());

const scales = new Float32Array(count);
const bytes = new Int8Array(count * dims);
for (let i = 0; i < count; i++) {
  const row = floats.subarray(i * dims, (i + 1) * dims);
  const scale = row.reduce((most, v) => Math.max(most, Math.abs(v)), 0) / 127 || 1;
  scales[i] = scale;
  for (let d = 0; d < dims; d++) bytes[i * dims + d] = Math.round((row[d] ?? 0) / scale);
}
await Bun.write(
  "media/model.bin",
  new Blob([new Uint32Array([count, dims, words.length]), words, scales, bytes]),
);
console.log(`${count} words, ${dims} dimensions`);

export {};
