# Whisper 0.10.1 — receiver stabilization experiment

Same broadcast-v1/robust wire format, same 18.5 kHz 4-FSK waveform, CRC32 and SECDED. No connection, host, room, ACK, audible fallback or change to message limits. Older broker and room scanners are unchanged.

The broadcast receiver retains up to 12 seconds of PCM, scans the latest 6 seconds approximately every 300 ms (at chunk boundaries), rejects lengths outside 9–20 bytes and tracks up to eight independently acquired candidate headers. It does not discard the presumed body of a false header. It decodes at most two complete candidates per callback and rejects non-broadcast payloads. Capture gaps invalidate pending candidates. The same physical frame is suppressed within a short timing tolerance; logical messages are still deduplicated by the peer engine. More scanning can increase CPU cost: compare worker timings and capture gaps against 0.10.0.

## Test in both directions

1. Open the new build on both devices, disconnect Bluetooth audio, keep both tabs visible, use moderate volume, and stop if anyone or any animal is disturbed. Near-ultrasonic is not guaranteed inaudible.
2. Choose one copy and the default 0.35 s extra receive interval. Use the same short nickname and short ASCII message. Keep one device receive-only; send ten separate messages from the other. Wait until the sender queue drains, then export both JSON logs.
3. Repeat using 3 s extra receive interval (plus the existing random backoff). Keep other variables unchanged. Swap sender and receiver and repeat. Do not infer delivery from local playback completion.
4. For channel response, stop chat and open the existing Ultrasonic research lab (`ultrasonic.html`) on both devices. Select Spectrum sweep on TX and RX, start RX capture before TX, export the receiver result. Repeat in the opposite direction. This is a separate experiment, not a chat-mode change.

`frame-diagnostic` events include candidate length, timing, outcome and per-tone 95th-percentile / 25th-percentile powers in dBFS. Contrast is a proxy, not calibrated SNR. Acquisition counters count attempts, not unique over-the-air frames. Compare successful message IDs against sender logs.

Failed-frame WAV recording is opt-in before starting. Only the last two clips are kept in memory, and the export button saves the most recent. Clips can include speech and private information; review before sharing. No clip is available when no header is acquired. Normal JSON contains no PCM or message text. Starting a new session clears the clips.

Run `node --test --test-concurrency=1 tests/whisper-v0*.test.mjs`. The scanner-core tests use deterministic mock acquisition; the PHY integration suite uses real modem-generated PCM. Real devices remain the final test.
