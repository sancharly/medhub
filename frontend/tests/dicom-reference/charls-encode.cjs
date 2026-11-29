// JPEG-LS Lossless encoder for the reference set: raw little-endian 16-bit samples in, one JPEG-LS
// stream out, with the project's own codec (`@cornerstonejs/codec-charls`, the wasm the viewer decodes
// with). Usage: node charls-encode.cjs <raw16> <columns> <rows> <bits> <out>
const fs = require("node:fs");
const path = require("node:path");
const dist = path.join(__dirname, "../../node_modules/@cornerstonejs/codec-charls/dist");
const factory = require(path.join(dist, "charlswasm.js"));

async function main() {
  const [raw, columns, rows, bits, out] = process.argv.slice(2);
  const module = await factory({ locateFile: (file) => path.join(dist, file) });
  const encoder = new module.JpegLSEncoder();
  const data = fs.readFileSync(raw);
  const frameInfo = {
    width: Number(columns),
    height: Number(rows),
    bitsPerSample: Number(bits),
    componentCount: 1,
  };
  const buffer = encoder.getDecodedBuffer(frameInfo);
  buffer.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  encoder.setNearLossless(0);
  encoder.encode();
  fs.writeFileSync(out, Buffer.from(encoder.getEncodedBuffer()));
  encoder.delete();
}
main().catch((error) => {
  console.error(error);
  process.exit(1);
});
