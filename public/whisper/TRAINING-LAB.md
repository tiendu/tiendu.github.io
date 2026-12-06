# Whisper Acoustic Lab 0.5 — channel training (experimental)

Motivation: iPhone 16e **sender** → MacBook **receiver** tests on v0.4 showed Guarded could pass, while Wide/Low often failed. This is not a controlled comparison and says nothing about the reverse direction. Guard intervals and channel equalization are hypotheses, not confirmed diagnoses. Keep AGC off initially; test on/off separately.

## Wire format

The six existing wire-v0 profiles (IDs 0–5) retain byte-for-byte identical waveforms. The browser receiver accepts v0 and v1; older receivers cannot decode v1. Both devices need v0.5 to test Trained. No Python CLI changes.

Wire v1 is a separate experimental frame layout at 48 kHz:

- 100 ms leading silence, existing 100 ms chirp (1200–5000 Hz), 20 ms guard.
- 360 ms training: 12 ordered slots, each 20 ms tapered tone and 10 ms silence. First four frequencies: 1250, 1750, 2250, 2750 Hz (header). Next eight: 1000, 1500, 2000, 2500, 3000, 3500, 4000, 4500 Hz (body). Peak digital amplitude 0.65.
- Header: existing six-byte prefix (`WH`, version=1, profile ID, big-endian payload length) plus CRC32, same interleaved Hamming(8,4) FEC, 4-FSK with 8 ms active tone + 4 ms guard. Duration 960 ms.
- Body: existing payload + CRC32, same interleaved Hamming FEC and MSB-first 8-FSK bit packing (zero-pad last symbol). Profile 6 `trained`: 4 ms active + 4 ms guard. Profile 7 `trained2`: 4 + 2 ms. Profile 8 `trained8`: 4 + 8 ms.
- 100 ms trailing silence. Maximum payload 1024 bytes.

Receiver checks the known training pattern (at least 9 of 12 tone slots exceed purity 0.30 and power 1e-12), estimates relative tone powers from their central 12 ms and clamps inverse-power gains to 0.125–8. Apply separate compensation to header and payload; try an uncompensated tapered-window payload fallback if needed. Existing bounded clock/phase search remains. No continuously tracked clock or impulse response estimation. Training tail levels are uncalibrated residual power (noise + reverberation), not SPL or SNR. A sync candidate is not a detected packet: scan-window counts include overlapping windows. Training currently requires recognizable tones; deeply faded training may prevent v1 detection. CRC is error detection, not authentication.

## Hardware test

1. Reload both devices, confirm footer 0.5.0. On MacBook select Receive, direction Phone → computer, and enter distance/volume/device notes. Keep AGC off and both devices foregrounded.
2. iPhone sends the same short sample (23 UTF-8 bytes) with Guarded, Trained 2, Trained (4 ms), Trained 8. At 50 cm start with comfortable volume. Repeat at 1 m, then reverse direction. Do not increase volume to discomfort.
3. Start a separate receive session for each attempt; send once and let playback finish. If no packet is decoded, use Stop & decode, then Save diagnostics JSON and Save recording. For comparison use 20 attempts per profile/condition, same orientation and volume. Try AGC on separately.
4. Use Copy diagnostics JSON or Save diagnostics JSON. Training measurements appear after a validated v1 header and are also attached to successful packets. On failure the last validated training may still be available. If no header validated, save WAV (dummy test only). Frequency sweep from v0.4 remains available.

## Verification

`node --test tests/whisper-v03.test.mjs tests/whisper-v04.test.mjs tests/whisper-v05.test.mjs`

`node tests/whisper-channel-benchmark.mjs`

45 automated tests pass, including streaming at 44.1/48 kHz, partial frames, damaged body, missing training and legacy profiles. Direct comparison of 256-byte waveforms against v0.4 confirmed exact equality for all six old profiles and decode compatibility both ways.

Synthetic benchmark (256 bytes, five seeded trials):

| Profile | Audio seconds | Clean | Weak | Short echo | Long echo | Strong echo |
|---|---:|---:|---:|---:|---:|---:|
| Guarded | 9.282 | 5/5 | 5/5 | 5/5 | 5/5 | 0/5 |
| Trained 2 | 9.962 | 5/5 | 5/5 | 5/5 | 5/5 | 5/5 |
| Trained (4 ms) | 12.736 | 5/5 | 5/5 | 5/5 | 5/5 | 5/5 |
| Trained 8 | 18.284 | 5/5 | 5/5 | 5/5 | 5/5 | 5/5 |

These are the same deterministic channels from v0.4, not real hardware results. Training and header changes are bundled, so this benchmark cannot isolate which change improved decoding. No new physical or Safari browser validation. Soft-decision FEC, continuous clock recovery, adaptive negotiation, ACK/retransmission, QR export and encryption remain future work. **PLAINTEXT: never send real credentials.**
