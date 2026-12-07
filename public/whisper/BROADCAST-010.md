# Whisper 0.10.0 — broadcast

Equal peers, no admission, no host, no PIN, no connection, no delivery ACK. Each
page runs the same event-driven peer. UI enqueue is synchronous; RX is a callback;
one TX pump serializes half-duplex playback. Short randomized delays and
18–18.75 kHz carrier sensing reduce collisions but cannot prevent hidden nodes.

- Use `index.html` or `link.html`; `broker-legacy.html` preserves 0.9.1.
- Open on both devices, Start listening, send `hi`. Start with one copy for PHY
  diagnosis, then two copies; test both directions. Try three peers. Keep volume
  low; near-ultrasonic does not mean inaudible for everyone.
- Wire: magic B1, random 32-bit sender, monotonic 16-bit sequence, packed count
  and fragment index, 1–12 payload bytes. Existing robust modem supplies CRC32
  and SECDED. No additional checksum. UTF-8 nickname (max 8 bytes), text (max 32
  bytes), length prefix. No encryption or authentication. Distinct magic avoids
  interpreting legacy datagrams as chat.
- Two copies by default, round-robin across queued messages, independent fragments,
  receiver TTL 180 s, sender TTL 180 s, 16 outgoing messages, 64 partial assemblies,
  512 recent dedup entries, 128 UI messages. An interrupted TX does not consume
  a copy. No delivery claim. A tab switch never intentionally stops capture;
  browsers can still pause or kill the page. A real navigation or Stop ends audio.
- Same robust 18.5 kHz PHY as 0.9.1: this isolates protocol failures but does not fix
  hardware filtering or preamble acquisition. Expect seconds per frame, tens of
  seconds for fragmented text and repetitions. Keep messages short.
- Export diagnostics from each peer: TX complete, RX fragments, CRC misses, worker
  stages and acquisition counters. No nickname, message text or microphone PCM.

Run `node --test --test-concurrency=1 tests/whisper-v0*.test.mjs`.
