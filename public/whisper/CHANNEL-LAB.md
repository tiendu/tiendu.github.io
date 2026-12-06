# Whisper Acoustic Lab 0.4.0 — physical-layer experiments

## Compatibility

Wire v0 framing is retained. The original Robust (0), Fast (1) and Burst (2) waveforms are unchanged; the new profile IDs 3–5 require v0.4 on both devices. The existing Python CLI does not support these new profiles. No new dependencies. This is still plaintext, not secure secret transfer.

| Profile | Modulation | Tone / symbol | Net payload B/s before framing |
|---|---|---:|---:|
| Robust | 4-FSK, Hamming FEC | 8 / 8 ms | 15.625 |
| Fast | 16-FSK, Hamming FEC | 4 / 4 ms | 62.5 |
| Burst (baseline) | 16-FSK, no FEC | 4 / 4 ms | 125 |
| Wide (3) | 8-FSK, Hamming FEC, 1–4.5 kHz, 500 Hz spacing | 4 / 4 ms | 46.875 |
| Guarded (4) | same 8-FSK, with silent guard | 4 / 6 ms | 31.25 |
| Low (5) | 4-FSK, Hamming FEC, 1–3.25 kHz, 750 Hz spacing | 4 / 4 ms | 31.25 |

Wire bytes are MSB-first; for 8-FSK, the final 3-bit symbol is padded with zero low bits if required. The original Hamming coding/interleaving and payload CRC are unchanged. The guard is exactly 96 zero samples following a 192-sample tone at 48 kHz. The robust header still uses the original waveform. Rate estimates in the UI include all frame padding, preamble, header, CRC and silence.

## Hardware test — iPhone 16e and laptop

1. Update both pages until the footer reads 0.4.0. Leave AGC off; keep the devices in the foreground.
2. At 1 m and a comfortable fixed speaker volume (e.g. 50% on the same laptop), start listening, then transmit the same 20–23-byte dummy text using Fast, Wide, Guarded and Low. Try Burst as a comparison only. Do not increase the volume to an uncomfortable level.
3. Test 10–20 separate sends per profile with the receiver reset between attempts. Repeat with the 256-byte sample and two phone orientations. Count all attempted sends, including cases where no header is detected. Export JSON and WAV from a failure using Stop & decode.
4. For a channel test, in Receive open **Channel sweep & WAV import** and click **Record sweep**. In Send open **Channel test** and click **Play frequency sweep**. Wait until playback finishes (~9 seconds); then press Stop & decode on the receiver. Export **Save channel JSON**. Repeat in each orientation without changing volume or distance. The sweep starts with a CRC-validated Robust marker, then 19 tones (1–5.5 kHz in 250 Hz steps). If the marker itself fails, the sweep cannot be aligned; save the WAV and report that failure.
5. Import previously saved PCM16 WAV recordings under the same Receive details panel. Select Decode packet for normal recordings or Analyze sweep for sweep recordings. WAV files are analyzed locally in a worker; files are not uploaded. WAV audio may contain private conversations; use dummy recordings.

Sweep tone dBFS is an uncalibrated narrowband RMS estimate. Relative dB is referenced to the strongest measured tone; T/Q is the ratio to the same frequency in a quiet gap, not a calibrated channel SNR. JSON includes early/late tail RMS after the tone (a coarse reverberation proxy, not a measured impulse response). Clipping and AGC can invalidate comparisons. The sweep is diagnostic only; it does not automatically retune the modem.

## Receiver changes

- Reuse a validated header using the same sample-window origin. Retry alternate timing/equalization and enforce payload CRC if the first hypothesis fails.
- Advance the search past rejected preambles rather than repeatedly rediscovering the same header. Counts describe live validated headers/rejected bodies, not attempted transmissions; manual recovery can bypass them. Header candidates with invalid CRC are not counted as detected frames. Failure details preserve body failures when later sync candidates have invalid headers.
- AGC remains optional and off by default. The iOS permission flow and AudioWorklet fallback are unchanged.

## Synthetic checks

`node --test tests/whisper-v03.test.mjs tests/whisper-v04.test.mjs`

`node tests/whisper-channel-benchmark.mjs`

256 bytes, five seeded trials per condition. Channel taps and noise parameters are in the benchmark source. These results are not measurements from an iPhone.

| Profile | Audio seconds | Clean | Weak + hum | Short echo | Long echo | Strong echo |
|---|---:|---:|---:|---:|---:|---:|
| Robust | 17.600 | 5/5 | 5/5 | 5/5 | 5/5 | 0/5 |
| Fast | 5.120 | 5/5 | 5/5 | 5/5 | 5/5 | 0/5 |
| Burst | 3.040 | 5/5 | 5/5 | 5/5 | 0/5 | 0/5 |
| Wide | 6.508 | 5/5 | 5/5 | 5/5 | 5/5 | 0/5 |
| Guarded | 9.282 | 5/5 | 5/5 | 5/5 | 5/5 | 0/5 |
| Low | 9.280 | 5/5 | 5/5 | 5/5 | 0/5 | 0/5 |

No evidence yet that Wide or Guarded beats Fast on real hardware. All six profiles fail the strongest synthetic multipath condition. The next decision should use the sweep and hardware delivery rates, not raw bitrate. New FEC, measured impulse response, automatic adaptation, encryption and changes to the common preamble/header are deferred.
