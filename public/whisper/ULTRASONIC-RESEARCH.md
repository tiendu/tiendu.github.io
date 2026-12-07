# Whisper 0.7.2 — Ultrasonic Research

Goal: determine whether built-in speakers and microphones can support low-disturbance, high-frequency communication, before replacing the existing chat PHY. No hardware result or inaudibility is assumed. The 0.7.1 peer session, Fast ACK, wire/envelope, gain limits, storage and audible-consent policy are unchanged. Compatible is still available only with explicit permission in Auto chat; this research page never falls back to it.

## Start here

Open `ultrasonic.html` on both devices over HTTPS (or localhost), using their built-in audio paths. Disconnect the main chat session first; keep both pages in the foreground. Use low device volume and normal orientation; stop if a person or animal is disturbed. Do not increase volume to force a result. The test output peak digital amplitude is limited to 0.13 (about -17.7 dBFS peak), which is **not** a calibrated physical SPL limit. Some people hear 18–20 kHz, and hardware can produce audible artifacts even above 20 kHz.

1. On the receiver, select Spectrum sweep, write the direction, distance and device volume in the note, then Start recording. On the transmitter, Play high-frequency sweep. When playback finishes, Stop & analyze. Save or copy JSON. Repeat in the opposite direction.
2. Select Probe on the receiver and start recording. On the transmitter choose DSSS and All supported centers (batch), then Play test probe(s). Stop after playback. Compare the decoded random token with the transmitter's displayed token. Copy JSON even if no packet is decoded.
3. Repeat with Chirp, keeping geometry and volume unchanged. Repeat both directions. A batch takes about 24.15 seconds at 48 kHz; start playback promptly (capture is capped at 30 seconds). For a shorter trial, select one center based on the sweep result. At 44.1 kHz only two centers pass the conservative margin.
4. If no CRC-valid packet is obtained, export the raw recording WAV only if it contains no private audio. It can be analyzed again locally with the WAV import. The recording and test bytes remain in page RAM unless explicitly exported. No new persistent cache, permission, networking or external service is used.

## Experimental physical layers

- Candidate carrier centers: 18.5, 19.5, 20.5, 21.5 kHz. Require at least 2 kHz headroom below Nyquist, so 44.1 kHz allows 18.5/19.5 kHz and 48 kHz allows all four. The sweep probes 18–22 kHz in 250 Hz increments, limited to at least 1 kHz below Nyquist. A sample-rate check does not prove that hardware can emit or capture these frequencies.
- Each 8-byte random test probe has a fixed-length 80 ms dual chirp preamble (up/down, phase-insensitive matching), 192 binary symbols and 160 ms leading/trailing silence. Symbol: 22.5 ms active + 5.5 ms guard. Peak amplitude 0.13, tapered endpoints. The two experimental modulations are a DSSS-inspired pair of 15-chip codewords with smoothly interpolated chip transitions, and binary opposite-direction chirps sweeping +/-350 Hz. These are original experimental waveforms, not a reproduction of Google's Nearby implementation. The DSSS spectrum is not a brick-wall confined band.
- CRC32 binds carrier index, modulation and eight bytes. Extended Hamming(8,4), interleaving across eight codewords, hard decisions. A valid CRC is integrity checking only, not authentication or encryption.
- Native-rate capture and synthesis avoid linear near-Nyquist resampling in the research code. Receiver performs complex downconversion, windowed-sinc low-pass filtering and decimation to approximately 3 kHz, followed by normalized complex matched correlation of the two preamble chirps. It tests the strongest bounded candidates, both modulation methods, seven clock-scale hypotheses (0, +/-500, +/-1000, +/-2000 ppm) and five small timing offsets. This is batch/offline decoding, not real-time chat synchronization. A recovered clock hypothesis is not a measurement of physical oscillator drift.
- Raw symbol rate about 35.7 bit/s; net test payload 8 bytes / 5.776 s = 1.39 B/s, including FEC, CRC, preamble and silence. This is intentionally a slow feasibility probe, below the future 5–10 B/s goal. There is no ACK or retry in this one-way test.

## Reading the report

- Sweep: `peakDbfs`, `baselineDbfs`, and `contrastDb` per tone. Suggested center is a heuristic ranking of the weakest tone contrast near each candidate center (with weakest tone level as tiebreaker). A >=6 dB contrast is required for a suggestion; ambient sound can produce false peaks. This is not a verified channel or calibrated SNR. Validate with CRC-valid probes.
- Probe: `peakDbfs`, `medianDbfs` (band energy, not calibrated noise), `bestSyncScore` (correlation, not a probability), `syncCandidates` (bounded, unverified), `stage`, `attempts`, `bestConfidence`. A sync candidate alone is not evidence of a valid frame. `packets` contains at most one CRC-valid result per scanned center, with decoded bytes, modulation, corrected codewords, timing hypothesis and confidence. Match the bytes to the transmitter's token to attribute the result to the current trial.
- A quiet failure can mean insufficient emitted/captured energy, filtering, timing error, noise/echo or a modem bug. These measurements cover the combined speaker/room/microphone path. They do not identify which individual component is responsible. One direction succeeding does not prove a bidirectional acoustic link.

## Next steps

Repeat trials at a fixed low volume and distance before comparing methods. Start around 20–50 cm, then 1 m only if the closer test works comfortably. Report device, direction, distance and volume with every JSON. Measure audibility separately without assuming ultrasonic energy is harmless. No automatic frequency negotiation for these waveforms, reverse ACK, transfer resume, soft-decision FEC, or real-time decoder is implemented here. Promote a modulation to the existing Auto PHY only after both directions repeatedly decode on physical devices; keep band preference and cache policies at the session layer.

## Tests

`node --test tests/whisper-v072.test.mjs` tests low peak amplitude and bounds, both modulations across supported native rates and centers, synthetic weak signal/echo/500 ppm, automatic batch decode, silence/ambient noise/truncation/CRC rejection, spectral ranking, worker and offline asset wiring. All existing regression tests can be run with `node --test tests/whisper-v0{3,4,5,6,61,7,71,72}.test.mjs`.
