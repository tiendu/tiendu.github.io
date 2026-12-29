# PaperByte — paper and digital storage

Paper mode targets a single A4 page. Easy scan (PB4) is the default: 16 low-density QR-Q symbols, 320 bytes per chunk, up to 5 KiB. More detail (PB3) retains the 9 KiB profile. Photos are converted to
**grayscale** and compressed with WebP or JPEG, choosing the best tested
combination of resolution, codec and quality under the selected envelope budget.
The original color, resolution and some visual detail may be lost.
The decoder restores the compressed grayscale file byte-for-byte.

PB3 (More detail) is a print-friendly packet profile: at most 16 codes, a 4 × 4 grid,
576 bytes per chunk, Base45 alphanumeric encoding and QR error correction Q.
A full sheet uses up to 109 modules per QR (plus a four-module quiet zone).
At 186 mm printed width a full sheet has approximately 0.35 mm modules.
Use actual-size A4 printing, black ink, normal or high print quality.
PB4 uses at most 85 modules per QR, six raster pixels per module (~0.42 mm at 186 mm printed width). The older PB1 32-code sheets, PB3 sheets and 1-bit PNG files remain readable.

Save PNG or Print SuperQR produces one square sheet with four circular
fiducials. The decoder locates them, rectifies the photographed sheet
and reads its QR tiles. Use Single QR mode and aim one code inside the square guide, including the white border. Whole sheet mode tries the single QR reader first, then rectifies the sheet. Sweep across individual codes in any order; duplicates are harmless.
Print large codes produces up to six larger QR codes per A4 page when
the compact sheet is too dense. On screen, use the individual-code
viewer to advance from code to code. All required codes must be intact.
The live receiver deduplicates packets by file identity and chunk index.
It shows collected and missing positions in reading order, retaining partial
progress across camera pauses and input methods. Where sessionStorage is
available, incomplete packet strings survive reloads in the same tab.
The cache is removed on verified recovery or Clear, and no camera images
are stored. Paper copies are not encrypted. Keep a local copy of the decoder and
this specification for long-term storage.

Digital mode continues to store original files byte-for-byte in a PB2
noise PNG. That format is for digital transfer, not camera or print.

## SuperQR carrier geometry

The PB4, PB3 and legacy PB1 packet profiles use the same geometry. For N packets, use
`grid = ceil(sqrt(N))`, up to 4 × 4 for PB4/PB3 (6 × 6 for PB1). The square raster side is
`600 * grid + 288` pixels (at most 2688 for PB4/PB3, 3888 for PB1). The grid starts at (144,144).
Place each QR (including its four-module white quiet zone) centrally
in its 600 × 600 cell at an integer module scale; unused cells are white.
The four fiducial centers are 72 pixels from each adjoining edge.
Each fiducial is a black disk of radius 52, a white disk of radius 36,
and a black center disk of radius 18. Everything else is white.
The markers are not data; any compatible PB1/PB3/PB4 QR decoder can still recover
the individual tiles. The marker size helps infer the grid dimension.
The sheet can be decoded at any right-angle rotation. Perspective
correction uses the four centers. A photocopy or camera capture still
needs sufficient per-module resolution; dense full sheets may require
close-range scanning or the larger print layout.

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

# PaperByte v4 — easy camera QR codes

Identical to PB3 except for prefix `PB4:` and 320-byte chunks.
Maximum 16 chunks (5,120 bytes including file metadata), alphanumeric
QR encoding with error correction Q. A full chunk uses 85 modules.
This profile sacrifices some image resolution for larger printed modules.
Packet profiles must not be mixed in one receiver.

---

# PaperByte v3 — A4 QR codes

The envelope, CRC32 and packet structure are identical to PB1 below.
The changes are the prefix `PB3:`, fixed chunk size of 576 bytes
(except the final chunk), maximum 16 chunks and QR error correction Q.
The maximum envelope is 9,216 bytes including metadata. Decoders must
not mix PB1 and PB3 packets in the same receiver, even if their file
checksum matches. The CRC32 protects against accidental corruption.
Q provides more correction within each individual symbol, not
redundancy across missing QR codes; all chunks are required.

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
- Legacy Paper mode converted photos to monochrome PNG. Current PB3 Paper mode uses lossy grayscale WebP/JPEG; Digital mode preserves original file bytes.
- New exports use the SuperQR geometry above. Previous 640-pixel tile sheets (including 4-column legacy exports) remain readable. Dense codes need good light and a sharp camera. Use the original PNG or print large codes if the compact sheet is too dense.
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
