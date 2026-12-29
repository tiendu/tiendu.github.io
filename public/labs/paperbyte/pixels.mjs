/* PaperByte v2: opaque RGB pixels, a length-delimited file, reversible
 * visual scrambling and CRC32. This is NOT encryption. */
import { crc32, safeName } from "./codec.mjs?v=2";

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_CARRIER_BYTES = 32 * 1024 * 1024;
const MAGIC = Uint8Array.of(80, 66, 89, 84, 69, 50, 26, 10); // PBYTE2\x1a\n
const HEADER_BYTES = 24;
const MAX_METADATA = 1024;
const MIN_SIDE = 64;
export const MAX_SIDE = Math.ceil(Math.sqrt((HEADER_BYTES + MAX_METADATA + MAX_FILE_BYTES) / 3));
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", {fatal:true});

function sideFor(size) {
  return Math.max(MIN_SIDE, Math.ceil(Math.sqrt(size / 3)));
}
const rgbIndex = i => i + Math.floor(i / 3);
export function isPixelCarrier(rgba) {
  return rgba.length >= 12 && MAGIC.every((byte,i) => rgba[rgbIndex(i)] === byte);
}

// The seed is public in the header. Xorshift only makes all payloads look
// like noise (including text and zero-filled files); it provides no secrecy.
function noise(seed) {
  let state = seed >>> 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state & 255;
  };
}

export function encodePixels({name,mime,bytes}, seed = crypto.getRandomValues(new Uint32Array(1))[0] || 1) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError("Expected file bytes.");
  if (bytes.length > MAX_FILE_BYTES) throw new Error("Choose a file up to 20 MiB.");
  seed = (seed >>> 0) || 1;
  const metadata = encoder.encode(JSON.stringify({name:safeName(name),mime:String(mime || "application/octet-stream").slice(0,100)}));
  if (metadata.length > MAX_METADATA) throw new Error("Filename or metadata is too large.");
  const payload = new Uint8Array(metadata.length + bytes.length);
  payload.set(metadata);
  payload.set(bytes,metadata.length);

  const checksum = crc32(payload);
  const header = new Uint8Array(HEADER_BYTES);
  const view = new DataView(header.buffer);
  header.set(MAGIC);
  view.setUint32(8,seed);
  view.setUint32(12,metadata.length);
  view.setUint32(16,bytes.length);
  view.setUint32(20,checksum);
  const side = sideFor(HEADER_BYTES + payload.length);
  const rgba = new Uint8ClampedArray(side * side * 4);
  const capacity = side * side * 3;
  const next = noise(seed);
  for (let i=0; i<capacity; i++) {
    rgba[rgbIndex(i)] = i < HEADER_BYTES ? header[i] :
      (i - HEADER_BYTES < payload.length ? payload[i - HEADER_BYTES] : 0) ^ next();
  }
  for (let i=3; i<rgba.length; i+=4) rgba[i] = 255;
  return {width:side,height:side,data:rgba,id:checksum.toString(16).padStart(8,"0")};
}

export function decodePixels({width,height,data}) {
  if (!isPixelCarrier(data)) return null;
  const invalid = "This PaperByte image is damaged. Use the original PNG file, without resizing or compression.";
  if (!Number.isInteger(width) || width !== height || width < MIN_SIDE || width > MAX_SIDE ||
      data.length !== width * height * 4) throw new Error(invalid);
  const header = Uint8Array.from({length:HEADER_BYTES},(_,i) => data[rgbIndex(i)]);
  const view = new DataView(header.buffer);
  const seed = view.getUint32(8), metaSize = view.getUint32(12), fileSize = view.getUint32(16), checksum = view.getUint32(20);
  const size = metaSize + fileSize;
  if (!seed || metaSize < 2 || metaSize > MAX_METADATA || fileSize > MAX_FILE_BYTES ||
      sideFor(HEADER_BYTES + size) !== width || HEADER_BYTES + size > width*height*3) throw new Error(invalid);
  const payload = new Uint8Array(size);
  const next = noise(seed);
  for (let i=0; i<size; i++) payload[i] = data[rgbIndex(HEADER_BYTES + i)] ^ next();
  if (crc32(payload) !== checksum) throw new Error(invalid);
  let metadata;
  try { metadata = JSON.parse(decoder.decode(payload.subarray(0,metaSize))); }
  catch { throw new Error(invalid); }
  if (typeof metadata?.name !== "string" || typeof metadata?.mime !== "string") throw new Error(invalid);
  return {name:safeName(metadata.name),mime:metadata.mime.slice(0,100),bytes:payload.subarray(metaSize)};
}
