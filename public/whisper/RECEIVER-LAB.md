# Whisper Acoustic Lab 0.3.0 — receiver experiments

Wire v0 is unchanged: existing Robust, Fast and Burst senders remain compatible.
This release changes the browser receiver, not the Python CLI or the encoder.
Burst still has no FEC; keep Robust/Fast for actual reliability experiments.

## What changed

- Zero-phase 800–6500 Hz receive band-pass, matched chirp template and adaptive correlation threshold.
- Bounded CRC-checked search over symbol timing offsets and clock scale (nominal and ±500/1000/2000 ppm); experimental chirp-derived tone compensation and tapered-window retry. This is a discrete search, not a continuously tracking timing loop.
- Receiver Lab: raw mic spectrum, peak and lowest chunk RMS in dBFS, clipping count in JSON, sync score, weak-symbol count, relative tone confidence, timing-search result, and failure details. These are uncalibrated measurements, not SPL, SNR or measured bit-error rate. The reported clock offset is the successful search hypothesis, not a calibrated clock measurement.
- Optional browser AGC request, off by default. Browsers can ignore preferred constraints. iOS permission flow and ScriptProcessor fallback are retained.
- Diagnostics JSON contains metadata, not payload or audio. WAV recordings contain raw microphone audio, including other sounds; share only dummy recordings.

## Hardware test

1. Reload both devices until footer says 0.3.0. Keep pages in foreground.
2. Test Fast and Burst using the same 256-byte sample; start at comfortable volume, 0.5 m apart. Compare at 25%, 50% or other comfortable levels on the same sender, then repeat at 1 m. Do not increase volume to painful levels.
3. Use 20 attempts per condition; record successes/attempts (CRC valid), direction, distance, volume, AGC choice. Compare AGC off/on separately; do not change other factors.
4. If decode fails, Stop & decode, then Save diagnostics JSON and Save recording. Use dummy data only.
5. The spectrum is the raw mic signal, not the filtered decoder input. The lowest chunk RMS is not a noise-floor estimate if the entire recording has signal.

## Automated checks

From repository root: `node --test tests/whisper-v03.test.mjs`.

Synthetic results (256 bytes, five seeded trials per condition; v0.2.1 vs v0.3):

| Channel | Profile | Old | New |
|---|---|---:|---:|
| Clean | Burst | 5/5 | 5/5 |
| Weak gain 0.008, 180 Hz hum 0.06, uniform noise amplitude 0.001 | Fast | 0/5 | 5/5 |
| +500 ppm, gain 0.06, noise 0.002 | Burst | 5/5 | 5/5 |
| -1000 ppm, gain 0.06, noise 0.002 | Burst | 0/5 | 5/5 |
| +2000 ppm, gain 0.06, noise 0.002 | Burst | 0/5 | 5/5 |
| Gain 0.05, noise 0.02, echo 0.35 at 133 samples | Burst | 5/5 | 5/5 |

These deliberately selected synthetic channels are not a real-world reliability estimate. No new browser or device hardware test was performed. Retries can add decoding CPU time, especially on damaged long frames. Anti-aliasing resampling, continuous timing recovery, ACK/retry over the air, FEC changes, and encryption remain future work. This is still plaintext: never send real secrets.
