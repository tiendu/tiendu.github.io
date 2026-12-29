# PaperByte v1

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
