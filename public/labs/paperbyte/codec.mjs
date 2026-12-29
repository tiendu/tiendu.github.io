/* PB1 legacy, PB3 and PB4 print-friendly QR packets: indexed checksummed envelopes. */
export const CHUNK_BYTES = 2048;
export const MAX_CHUNKS = 32;
export const PREFIX = "PB1:";
export const PRINT_PREFIX = "PB3:";
export const EASY_PREFIX = "PB4:";
export const EASY_CHUNK_BYTES = 320;
export const EASY_BUDGET = EASY_CHUNK_BYTES * 16;
export const PRINT_CHUNK_BYTES = 576;
export const PRINT_MAX_CHUNKS = 16;
export const PRINT_BUDGET = PRINT_CHUNK_BYTES * PRINT_MAX_CHUNKS;
export function isPaperFrame(text) {
  return typeof text==="string"&&(text.startsWith(PREFIX)||text.startsWith(PRINT_PREFIX)||text.startsWith(EASY_PREFIX));
}
function packetFormat(prefix) {
  if(prefix===EASY_PREFIX)return {chunk:EASY_CHUNK_BYTES,max:PRINT_MAX_CHUNKS};
  return prefix===PRINT_PREFIX
    ? {chunk:PRINT_CHUNK_BYTES,max:PRINT_MAX_CHUNKS}
    : {chunk:CHUNK_BYTES,max:MAX_CHUNKS};
}
export function printBudget(name,mime,{easy=false}={}) {
  return (easy?EASY_BUDGET:PRINT_BUDGET) - pack({name,mime,bytes:new Uint8Array()}).length;
}
const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export function base45Encode(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 2) {
    if (i + 1 < bytes.length) {
      let value = bytes[i] * 256 + bytes[i + 1];
      out += alphabet[value % 45];
      value = Math.floor(value / 45);
      out += alphabet[value % 45] + alphabet[Math.floor(value / 45)];
    } else {
      out += alphabet[bytes[i] % 45] + alphabet[Math.floor(bytes[i] / 45)];
    }
  }
  return out;
}

export function base45Decode(text) {
  if (text.length % 3 === 1) throw new Error("Invalid Base45 length.");
  const out = [];
  for (let i = 0; i < text.length;) {
    const left = text.length - i;
    const count = left >= 3 ? 3 : 2;
    const digits = [...text.slice(i, i + count)].map(c => alphabet.indexOf(c));
    if (digits.some(n => n < 0)) throw new Error("Invalid Base45 character.");
    const value = digits[0] + digits[1] * 45 + (digits[2] ?? 0) * 2025;
    if (count === 3) {
      if (value > 65535) throw new Error("Invalid Base45 value.");
      out.push(value >> 8, value & 255);
    } else {
      if (value > 255) throw new Error("Invalid Base45 value.");
      out.push(value);
    }
    i += count;
  }
  return Uint8Array.from(out);
}

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function safeName(name) {
  return String(name || "file.bin").replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, "_")
    .replace(/^\.+/, "").slice(0, 120) || "file.bin";
}

export function pack({ name, mime, bytes }) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError("Expected bytes.");
  const meta = encoder.encode(JSON.stringify({ name: safeName(name), mime: String(mime || "application/octet-stream").slice(0, 100) }));
  const envelope = new Uint8Array(2 + meta.length + bytes.length);
  new DataView(envelope.buffer).setUint16(0, meta.length);
  envelope.set(meta, 2);
  envelope.set(bytes, 2 + meta.length);
  if (envelope.length > CHUNK_BYTES * MAX_CHUNKS) throw new Error("File is too large for 32 paper codes (approximately 64 KiB).");
  return envelope;
}

export function unpack(envelope) {
  if (envelope.length < 3) throw new Error("Incomplete file.");
  const size = new DataView(envelope.buffer, envelope.byteOffset, envelope.byteLength).getUint16(0);
  if (size < 2 || size > 1024 || size + 2 > envelope.length) throw new Error("Invalid file metadata.");
  const meta = JSON.parse(decoder.decode(envelope.subarray(2, 2 + size)));
  if (typeof meta?.name !== "string" || typeof meta?.mime !== "string") throw new Error("Invalid file metadata.");
  return { name: safeName(meta.name), mime: meta.mime.slice(0, 100), bytes: envelope.slice(size + 2) };
}

export function encodeFile(file,{print=false,easy=false}={}) {
  const prefix=easy?EASY_PREFIX:print?PRINT_PREFIX:PREFIX;
  const {chunk,max}=packetFormat(prefix);
  if((print||easy)&&file.bytes.length>printBudget(file.name,file.mime,{easy}))
    throw new Error("File does not fit 16 printable QR codes (about "+(easy?5:9)+" KiB). Choose More detail or Digital mode.");
  const data = pack(file);
  const id = crc32(data);
  const total = Math.ceil(data.length / chunk);
  if(total>max)throw new Error("Too many QR codes.");
  const frames = [];
  for (let i = 0; i < total; i++) {
    const slice = data.subarray(i * chunk, (i + 1) * chunk);
    const packet = new Uint8Array(8 + slice.length);
    const v = new DataView(packet.buffer);
    v.setUint32(0, id);
    v.setUint16(4, total);
    v.setUint16(6, i);
    packet.set(slice, 8);
    frames.push(prefix + base45Encode(packet));
  }
  return { frames, id: id.toString(16).padStart(8, "0") };
}

export function parseFrame(frame) {
  if (!isPaperFrame(frame)) throw new Error("Not a PaperByte QR code.");
  const prefix=frame.slice(0,4),{chunk,max}=packetFormat(prefix);
  if (frame.length > prefix.length + Math.ceil((8 + chunk) * 1.5)) throw new Error("QR payload is too large.");
  const packet = base45Decode(frame.slice(prefix.length));
  if (packet.length <= 8 || packet.length > chunk + 8) throw new Error("Invalid packet size.");
  const v = new DataView(packet.buffer);
  const id = v.getUint32(0), total = v.getUint16(4), index = v.getUint16(6);
  const bytes = packet.slice(8);
  if (total < 1 || total > max || index >= total ||
      (index < total - 1 && bytes.length !== chunk)) throw new Error("Invalid packet index or size.");
  return { id, total, index, bytes, prefix };
}

export class Receiver {
  constructor() { this.reset(); }
  reset() { this.id = null; this.prefix = null; this.total = 0; this.frames = new Map(); }
  add(text) {
    const f = parseFrame(text);
    if (this.id !== null && (this.id !== f.id || this.total !== f.total || this.prefix !== f.prefix)) throw new Error("This code belongs to a different file. Clear before scanning it.");
    this.id = f.id;
    this.prefix = f.prefix;
    this.total = f.total;
    const previous = this.frames.get(f.index);
    if (previous && (previous.length !== f.bytes.length || !previous.every((v, i) => v === f.bytes[i]))) throw new Error("Conflicting copy of a code. Clear and scan again.");
    this.frames.set(f.index, f.bytes);
    if (this.frames.size !== this.total) return { count: this.frames.size, total: this.total, file: null };
    const size = [...this.frames.values()].reduce((n, b) => n + b.length, 0);
    const envelope = new Uint8Array(size);
    let offset = 0;
    for (let i = 0; i < this.total; i++) {
      const bytes = this.frames.get(i);
      envelope.set(bytes, offset);
      offset += bytes.length;
    }
    if (crc32(envelope) !== this.id) throw new Error("Checksum failed. Clear and scan again.");
    const file = unpack(envelope);
    return { count: this.total, total: this.total, file };
  }
}
