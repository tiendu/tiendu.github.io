# Whisper 0.9.1 — session continuity

Both devices must show BROKER / 0901. The packet PHY stays at 18.5 kHz, presence/knock at 18 kHz. No audible fallback, new modulation, FEC, gain or wire changes. High frequencies can still be audible to some people or animals. Keep volume low and stop if anyone is disturbed.

- Switching tabs does not deliberately close the room. Recoverable AudioContext suspension/interruption or temporary microphone mute preserves the protocol object and RAM queues. Return to the page; use Resume audio if needed. Browser/OS background execution is not guaranteed. A terminated microphone track, closed audio context, reload, page eviction, real navigation or explicit Stop still ends the local session. No microphone permission is silently reacquired.
- Audio generations invalidate in-flight transmissions and old worker results. Member waits for a fresh WINDOW; an interrupted uplink does not consume its retry count. Host respects previously reserved airtime before issuing new traffic and reschedules an interrupted event. Timers are still not hard real-time. No changes to the 15-minute membership expiry, five-minute admission lifetime or volatile storage; expired members still need to rejoin.
- Host retains the full reserved JOIN window to avoid collisions among guests; member retries with the same nonce and treats resumed presence only as a retry hint. Plaintext PIN admission is not authentication. No changes to broker storage, message fragmentation or shared window timing.
- JSON diagnostics add lifecycle events, worker stage totals and acquisition counts. Scan counters may include repeated overlapping windows, not unique frames. Failure clips remain opt-in, in RAM, may contain private audio and do not cover header acquisition failures.

Tests: node --test --test-concurrency=1 tests/whisper-v0*.test.mjs

Hardware: join with both pages visible; switch tabs briefly on each device in turn, return, then exchange dummy messages. Repeat on iPhone with a short app switch. Export host and member JSON. A browser may require a tap to resume audio; no hardware guarantee is implied.
