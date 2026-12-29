# PaperByte — paper and digital storage

Paper mode converts photos into a true **1-bit grayscale PNG** (black and
white pixels only) using Floyd–Steinberg dithering. The largest tested
image size that fits the 64 KiB envelope is selected. The monochrome PNG
is then stored byte-for-byte in the existing PB1 QR format below. Color
and source resolution may be lost during conversion; decoding exactly
restores the resulting monochrome PNG, not the original photo.

Use Print to produce up to six large QR codes per A4 page, or Save PNG
to save the compact complete QR sheet. Scan the individual QR codes in
any order; duplicates are harmless. On screen, use the individual-code
viewer to advance from code to code. All required codes must be intact.
Paper copies are not encrypted. Keep a local copy of the decoder and
this specification for long-term storage.

Digital mode continues to store original files byte-for-byte in a PB2
noise PNG. That format is for digital transfer, not camera or print.

---

# PaperByte v2 — pixel images

A noise-like PNG contains the actual original file bytes, not a URL. The
decoder runs locally. The format is **not encrypted**: anyone who has
the PNG and decoder can recover the contents.

## Wire format

The carrier is an opaque, square, 8-bit RGB PNG. Read the RGB channels
in row-major order, R then G then B, and ignore the alpha channel (255).
Integers below are unsigned, big-endian.

The first 24 RGB bytes are an unscrambled header:

| Offset | Size | Field |
|---:|---:|---|
| 0 | 8 | Magic: ASCII PBYTE2 followed by 0x1a and 0x0a |
| 8 | 4 | Nonzero random xorshift32 seed |
| 12 | 4 | UTF-8 JSON metadata byte length, max 1024 |
| 16 | 4 | File byte length, max 20 MiB |
| 20 | 4 | IEEE CRC32 of the original metadata bytes followed by file bytes |

Metadata is UTF-8 JSON with string fields `name` and `mime`. The
payload is the metadata followed by the exact original file bytes.
All RGB bytes after the header are XORed against a public noise stream:
start the 32-bit unsigned state at the header seed; for each byte apply
`state ^= state << 13; state ^= state >>> 17; state ^= state << 5`
(with 32-bit truncation) and use the low eight bits of the new state.
The bytes after the payload are zero before XOR. Padding is not part of
the checksum. The square side length is
`max(64, ceil(sqrt((24 + metadata length + file length) / 3)))`.

To decode, validate the header, dimensions and bounds, undo the XOR for
the declared metadata/file lengths, check the CRC32, parse metadata and
return the original bytes. CRC32 detects accidental corruption, not
authenticity. The noise stream is reversible without a secret.

## Sharing and limitations

- Saving or uploading a file preserves its exact bytes. A clipboard
  photo may already be converted by the operating system before paste.
- Share the original carrier PNG **as a file**, not a screenshot or
  an image that a chat service may resize or re-encode as JPEG.
  Lossless pixel-preserving PNG re-encoding is fine.
- Pixel images do not work with a camera or on paper. Use the old QR
  decoder for version 1 codes.
- The first visit needs internet for the offline app cache.
- Maximum original file size: 20 MiB. The PNG is usually about the same
  size as the data, plus metadata, padding, and PNG overhead.
- No encryption or error correction beyond the checksum.

---

# PaperByte v1 — QR codes

A QR is a container, not a URL. This experimental format stores actual bytes.
No server is involved. There is no secrecy: anyone with a code can decode it.

## Wire format

1. Build a file envelope: an unsigned 16-bit big-endian byte length of metadata,
   followed by that many bytes of UTF-8 JSON (fields `name` and `mime`), then the
   raw file bytes. The metadata is limited to 1024 bytes. An image optimized to fit the full 32-code budget may be newly compressed, not an exact copy of the source.
2. Calculate the standard IEEE CRC32 of the entire envelope.
3. Split into chunks of 2048 bytes, except the final chunk. Limit: 32 chunks.
4. For each chunk, prepend the 4-byte big-endian CRC32, then a 2-byte
   big-endian total chunk count, then a 2-byte big-endian zero-based chunk index.
5. Encode the packet with RFC 9285 Base45 (alphabet
   `0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:`). Prefix with `PB1:`.
6. Generate a standard QR code using alphanumeric mode and error correction M.

To decode, gather unique chunks (any order), validate matching checksum/count,
concatenate in index order and verify the CRC32 before unpacking metadata and
payload. Duplicate packets are harmless; conflicting packets must be rejected.
CRC32 detects accidental corruption, not deliberate tampering or sender identity.

## Limitations

- A single QR stores roughly 2 KiB minus metadata. A full file envelope may use
  up to 32 codes (64 KiB including metadata).
- Original photo bytes are retained when they fit the full 32-code envelope. Larger photos are optimized locally across sizes and WebP/JPEG quality settings. For original bytes only, turn fitting off.
- The exported PNG sheet uses 640-pixel square tiles in a 1-, 2-, 4- or 6-column grid; 25–32 codes use a 6-column sheet (up to 3840 × 3840 pixels). Legacy 4-column sheets also decode. The app can scan the original sheet directly and attempts proportionally resized copies. For best results, share the original PNG as a file. For paper or arbitrary photos,
  scan each QR individually. Dense codes need good light and a sharp camera.
- Copied images or notes can be pasted directly in the app; pasted QR screenshots are decoded locally. Clipboard access is only requested on a user-initiated paste.
- After a completed decode, the next scan or paste replaces the current result. Clear discards any incomplete scan or recovered result without a page reload.
- The first visit needs internet to cache the static decoder. Save the decoder
  and this open format for long-term preservation.
- No encryption, animated QR or cross-code redundancy in v1.
- Do not treat the app as your only copy of an important file.

## Vendored dependencies

- [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator), MIT
  (`vendor/qrcode-LICENSE.txt`).
- [jsQR](https://github.com/cozmo/jsQR), Apache 2.0
  (`vendor/jsQR-LICENSE.txt`).

Both libraries are local to the app and cached for offline use.

Source snapshots: qrcode-generator `js/dist/qrcode.mjs` Git blob
`444522524987df3a4e37c2a5150dc5c8a052bd44`; jsQR `dist/jsQR.js` Git blob
`99ea9df26907009e5553233ffe03c529c1521739`.
