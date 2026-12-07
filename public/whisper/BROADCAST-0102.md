# Whisper 0.10.2 — listen before talk

Base: `d9215035006b7c777819f14391a067d4797e5e23` (0.10.1). The broadcast wire, 18.5 kHz 4-FSK modem, 28 ms symbols, gain, waveform fingerprint and FEC/CRC are unchanged. No new handshake, ACK, room, security layer or network dependency. The legacy transports and shared AudioWorklet are untouched.

## What changed

- The TX pump requires a continuously idle random backoff, not merely a clear channel at its end. Incoming energy or a newly acquired candidate invalidates the attempt. The 350 ms turnaround now listens before handing off to playback. Busy deferrals do not use up the copy budget.
- Carrier sensing uses the same narrow-band energy estimator, a lower absolute power gate (1e-13), a 4x adaptive floor threshold and a 900 ms energy hold. The floor does not learn active bursts. A candidate reserves the channel through its estimated body end plus 750 ms, bounded to 10 seconds, and releases explicitly with a 350 ms guard. Fresh PCM is required after scanner/transport resets. Continuous interference can intentionally defer transmission until TTL; this is not a guarantee of eventual delivery.
- Positive gaps of at most 256 samples (also bounded by 6 ms) are zero-filled; overlaps of the same size are trimmed or dropped. This preserves the capture time axis, not lost signal information. Larger gaps still reset the scanner. All repairs are logged as `capture-repaired`; initial capture startup gaps are not synthesized. Only broadcast uses the repair.
- Acquisition interval remains 300 ms when idle, and becomes 600 ms while a candidate is pending. Body decoding still occurs on each eligible chunk. This reduces redundant work without disabling independent candidate tracking. The 6 s acquisition window remains unchanged.
- Export includes carrier floor/last power, energy hit and reservation counts (since the last transport-generation reset), and readiness/busy state. `channel-deferred` records busy, interrupted backoff, and final-turnaround deferrals; `tx` / `tx-complete` still represent actual local playback lifecycle. `broadcasting` represents the attempted queue dispatch, which may be deferred before playback.

Listen-before-talk remains best effort. Two senders may start at nearly the same time, a sender's initial silent guard is still present, and hidden/weak nodes may be undetectable. A conservative busy gate can also increase queue latency. The waveform and airtime have not been optimized; copy diversity, soft combining, and faster PHY remain future experiments.

## Hardware comparison

1. Reload all devices and confirm 0.10.2. Keep placement, orientation, volume and device set unchanged from 0.10.1. Disconnect Bluetooth audio and use moderate volume; stop if anyone or any animal is disturbed.
2. Start all three receivers; queue 3 short messages per device at roughly the same time. Use two copies and 350 ms extra RX interval, matching the previous three-device test. Wait until each queue drains or expires, then export JSON from all devices.
3. Compare unique message IDs per sender/receiver, `tx`/`tx-complete` overlap (allow for clock skew), `channel-deferred`, `capture-repaired`, capture gaps, candidate/CRC outcomes and worker timings. A completed local TX is not a delivery receipt.
4. Separately test one sender and one passive receiver with one copy. Repeat in reverse. Enable failed-frame WAV capture only if comfortable; audio may contain private speech. Keep the existing lab available for spectrum sweeps.

## Tests

`node --test --test-concurrency=1 tests/whisper-v0*.test.mjs`

Standalone tests cover bounded carrier reservations, weak energy, persistent energy, contiguous capture repairs, continuous-idle preflight, preserved copy budgets, and three peers on an idealized virtual shared channel. They are not a proof of real-device collision avoidance. The existing real-modem PCM and worker/cache integration suite still needs to be run on the full checkout.
