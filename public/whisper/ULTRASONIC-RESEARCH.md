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

## 0.7.3 — Weak-signal comparison lab

The chat/session/ACK implementation remains unchanged. Standard 28 ms probes are bit-compatible with 0.7.2. This is an opt-in research lab, not a replacement for Auto mode. All playback still requires a local tap, remains at peak digital amplitude <= 0.13 and never falls back to audible frequencies. Longer probes increase exposure duration, so keep volume low and stop at any disturbance. Do not use headphones or increase gain to force a result.

### Quick test (Mac Air transmitter, iPhone Safari receiver)

1. Update both devices to RESEARCH / 073. Disconnect chat first. Keep both devices in the foreground, same position, distance and low volume. On iPhone leave the default Benchmark recording type, Chirp, 19.5 kHz, Standard and 3 expected repeats. Capture profile Raw requested, Audio session Unchanged. Leave Expected TX token blank. Optionally note direction, distance and volume.
2. Start recording on iPhone and wait for `Recording`. On Mac leave Chirp, 19.5 kHz, Standard, 3 repeats, then Play benchmark. Wait until playback completes (18.03 s). Stop & analyze on iPhone. All three decoder strategies run locally on exactly the same captured samples. Copy JSON even when all fail.
3. Mac displays the random `tokenHex`. To verify attribution, enter it in Expected TX token on iPhone and Re-analyze recording (no new capture). `verifiedCount` is null until a token is supplied; `crcValid` counts distinct CRC-valid arrivals examined, `packets` contains the matching arrivals if a token was supplied, `unexpectedTokens` reports mismatches. `expectedRepeats` is the operator's configured count, not automatically observed TX telemetry. A truncated recording can reduce observed success; ensure playback finishes before stop. `recordingShorterThanPlayback` only detects the obvious case, not every clipped recording. No CRC or token is authentication.
4. Repeat the same test with Browser default capture and then Strict off. Keep audio session unchanged while comparing capture constraints. Strict only requests `exact:false` on processing flags reported supported; errors are surfaced instead of silently retrying. Then, optionally try Play and record / Auto audio-session types if available; these are experiments, not DSP bypass guarantees. Reset settings between trials. Do not change geometry and capture profile simultaneously. Run Ambient baseline separately with no playback to record in-band peak/median digital energy, not calibrated noise or SPL.
5. If Standard remains unreliable, choose Robust (56 ms, at most 2 repetitions) on both devices, then Ultra (112 ms, 1 repetition) if necessary. For further testing try DSSS at 18.5 or 19.5 kHz, or 20.5 kHz if supported. Re-analyze a recording with the corresponding profile, not a different transmitted waveform. Repeat iPhone-to-Mac direction after any improvement.
6. Export Float32 WAV if needed, only if the recording contains no private audio. PCM16 or IEEE Float32 mono/stereo WAV may be imported, limited to 30 seconds and 44.1–96 kHz. Float32 preserves samples below PCM16 quantization; it does not bypass earlier hardware or OS conversion. Nothing is uploaded or saved automatically. Discard results removes the page's references to the recording and report. Reload also clears them.

### Comparison implementation

- Hard: original hard-decision SECDED algorithm and clock/timing hypotheses, evaluated within the new shared bounded multi-frame candidate scan. Original probe analysis still runs the unmodified single-result search per center; its exact search order is not identical to the benchmark scan.
- Soft: for each received symbol, retain signed normalized matched-energy difference, then choose the most compatible of the 16 legal Hamming (8,4) codewords using weighted agreement. This is a heuristic reliability metric, not a calibrated likelihood. Reject tied words and require CRC32. `corrected` counts words differing from the hard decisions. A passing CRC is still required even when confidence is high.
- Matched: fit a short, regularized complex FIR from the known first preamble chirp, then convolve ideal symbol templates with this estimated channel. Apply the same soft decoder. Training may be inaccurate because the preamble is short, noise/echo may be present, and its bandwidth differs from data. It can make decoding worse; the report deliberately retains the independent hard and soft results. No demonstrated hardware improvement is implied.
- Standard 5.776 s; Robust 11.152 s; Ultra 21.904 s per 8-byte probe. They use the same amplitude, 15-chip codes, fixed dual-chirp sync, Hamming/CRC and proportionally longer active/guard periods. The lower DSSS chip rate narrows its spectrum; chirp sweep bandwidth is unchanged. Nonstandard profile is bound to the CRC and must be selected on both ends. These are longer symbols, not additional spreading chips. The 30-second cap permits up to 4/2/1 repeated frames respectively, separated by 0.35 s. Every repeated frame in a run uses the same random token and waveform. The receiver scans bounded candidate groups and deduplicates by time; it can miss genuine frames, especially at low signal levels. It cannot infer missing slots from the token alone.
- `audioDiagnostics` includes requested constraints, supported fields, capability ranges, constraints/settings reported by the track, context rate, requested/reported AudioSession type and browser user agent. Missing fields remain missing, not false. No hardware device IDs or labels. Browser defaults and Strict requests do not prove that filtering or DSP is disabled.
- No expanded sync search, new timing hypotheses, wider frequency band, adaptive chat negotiation or streaming decoder is introduced. Those require hardware evidence and a separate design. The benchmark can be CPU-intensive on phones; cancel is available. Results are synthetic-test validated only until hardware trials are completed.

Run `node --test tests/whisper-v0{3,4,5,6,61,7,71,72,73}.test.mjs` for the regression suite and weak-signal tests.

## 0.7.4 — Compact research UI and capture diagnostics

Open Research / 074 on both devices. Receiver: leave Receive / Quick benchmark selected and tap Start listening. Transmitter: tap Transmit / Run test. The default is Chirp, 19.5 kHz, Standard, three repetitions on both sides. After playback ends, tap Stop & analyze or let the receiver finish at 30 seconds; tap Copy diagnostics. Advanced settings are optional, collapsed by default; custom benchmark settings still need to match on both devices. Original probe continues to auto-detect standard carrier and modulation. No new auto-negotiation or modem changes.

For capture failures, copy diagnostics even if no PCM was recorded. The app shows context and reported track rates separately, requests a 48 kHz context by default (native fallback if the constructor rejects it), and requests 48 kHz track rate when the constraint is supported and the selected profile is not Browser default. Native is available in Advanced settings. A 48 kHz context does not restore a filtered microphone path; unsupported carriers remain rejected, with explicit rates. Microphone diagnostics opens the mic and reports settings without recording or transmitting. No gain changes.

## 0.7.5 — Capture health and repeat combining

Same two-button benchmark: receiver starts listening, transmitter runs the default test, receiver stops after playback (or at the 30 s cap) and copies diagnostics. Both devices should show Research / 075. No added dropdowns, waveform changes, automatic transmissions, output gain changes, or chat protocol changes. Use the built-in speaker/mic, disconnect Bluetooth audio, keep volume low, and stop if any sound disturbs anyone or animals.

Native sample rate is now the default; the explicit 48 kHz request remains an advanced experiment. Low reported rates cause a warning to disconnect hands-free/Bluetooth audio, not automatic resampling or a claim that Bluetooth is certainly active. The user-selected AudioSession mode is still restored when capture ends. No automatic route switching or retries. Microphone diagnostics now samples up to two seconds of PCM (including low-rate input) without playback. The first second of live PCM updates the capture summary. `captureHealth` reports full-band digital RMS/peak, exact-zero fraction, longest zero run, clipping, invalid samples and sample count. `captureContinuity` reports chunk count, largest callback gap, elapsed wall time, mute events, context and track state. Callback gaps measure JS delivery timing, not necessarily missing audio. Neither these metrics nor nominal sample rate establish ultrasonic bandwidth or acoustic SPL. A quiet microphone may be healthy. For actual high-frequency response, run Spectrum sweep or a probe. `research-playback` reports the generated PCM, rate, token and local completion state; it does not prove sound left the speaker.

The existing independent hard, soft and matched results are retained. `combining` is a separate experimental group result for a benchmark intentionally transmitting identical bytes. A bounded repeat-lattice search uses nominal frame spacing and actual dual-chirp correlations (same 0.32 threshold), preferring a CRC-valid anchor if available. It can locate candidates missed by a segmented scan. Each selected slot has its own bounded timing hypotheses, including +/-3 baseband samples; choose a hypothesis using correlation quality and signed soft evidence, then combine the normalized weighted metrics and run soft Hamming + CRC. There is no symbol-level continuous timing loop and no lower global sync threshold. Contradictory CRC tokens reject the group; an expected TX token, when supplied, must match. Without it, a CRC-valid group remains unverified TX. `recoveredWithoutIndividual` means no independent decoder recovered a frame. `slots` are evidence used, not successful packet counts; one combined group cannot count as several deliveries. A missing repeat stays missing. Combining cannot establish which transmission was sent without an expected token and can fail if the timing hypothesis is wrong or errors are correlated.

Everything stays in RAM except the existing offline app cache. No automatic recording export, no new settings persistence. Hardware verification is still required; synthetic tests cover complementary errors, silence, missing repeats, conflicting tokens and low sample rates.

## v0.7.6 — Timing and live research preview

The regular Quick benchmark is unchanged on the wire for the existing Standard
(28 ms), Robust (56 ms), and Ultra (112 ms) profiles. Fast (14 ms) and Medium
(42 ms) are additional experimental profiles with distinct CRC profile tags.
All profiles retain the same fixed peak digital amplitude (0.13). A successful
probe is not evidence of inaudibility, safe SPL, or a reliable two-way link.

**Timing benchmark:** choose this single test on both devices, start listening,
then run the transmitter. It sends one identical-payload Chirp probe at each of
14, 28, and 56 ms, on a fixed 19.5 kHz carrier, taking about 20.72 s. No advanced
settings need to match. Medium and Ultra remain available in Quick benchmark's
advanced settings. The report lists CRC-valid results and the fastest observed
profile, not an estimate of reliability; use repeated Quick benchmarks to
validate a candidate. The optional TX token is checked when supplied. Conflicting
tokens suppress the fastest-profile suggestion. This does not configure chat.

**Live preview:** Quick benchmark alone attempts CRC-checked decoding during
capture. One worker processes one bounded start interval at a time, with enough
lookahead for a complete probe. It tries soft decoding first, then matched
fallback; overlapping start intervals are deduplicated by arrival time. It is
not continuous symbol-level clock recovery or a guaranteed real-time decoder.
On Stop & analyze, the preview worker is terminated and the full offline Hard /
Soft / Matched / Combined comparison runs independently. Preview may lag or miss
frames; it does not count toward final results. The JSON includes preview progress
and whether a preview job was pending at stop. Mixed timing trials are offline.

**Capture timeline:** AudioWorklet attaches `currentFrame` and a monotonic
sequence to each chunk, flushing on missing input or render-frame discontinuity.
The report distinguishes frame gaps, overlaps, sequence gaps, missing timestamps,
and missing flush metadata from main-thread callback latency. These describe the
Web Audio render clock and delivered messages, not the physical ADC clock; context
suspension can stop the render clock, and browser/OS loss may be hidden. ScriptProcessor
fallback has no worklet timestamps. Discontinuities are reported, not repaired;
analysis still uses the captured PCM, and all successes require CRC. No audio is
saved or transmitted over the network automatically.

## v0.7.7 — Capture integrity and bounded timing recovery

Quick and Timing benchmark now compare the exact concatenated raw PCM with a
second fixed-decoder pass on a timestamp-preserving reconstruction when there
are interior render-frame gaps. No gap means no duplicate fixed decoding.
`timelineComparison` reports the status, raw and repaired results, inserted
frame count and individual gap ranges (relative to the first captured frame,
with the raw sample offset). The raw result remains the top-level baseline.
Zero placeholders do not recover lost samples; they preserve the hypothesized
render timing. The reconstruction rejects ambiguous/mixed timestamps, overlaps,
length mismatches and render spans exceeding 30 seconds. Unknown leading or
trailing loss is not synthesized. This is a Web Audio clock hypothesis, not
proof of a physical microphone dropout; clocks can diverge from wall time.

The gap-aware soft and matched decoders assign zero signed reliability to any
symbol window touching a gap, including the downconversion filter support.
Hard decoding skips candidates with erased symbols rather than guessing hard
bits. Sync and channel fitting also exclude affected windows. Repeat combining
normalizes by the available evidence for each symbol, never voting on known
missing samples. CRC and optional expected TX token remain mandatory as before.
The energy of reconstructed PCM includes zero placeholders and should not be
interpreted as measured sound during the gaps. `corrected` is a codeword-change
count against hard slicing (including ties); `erasedSymbols` identifies masked
symbol observations separately.

A separate bounded soft timing fallback tries small local shifts (at most four
baseband samples relative to the global timing hypothesis, and at most four
sync candidates per failed profile). It is not a full clock-tracking PLL. Its
CRC-checked results are reported separately under `timelineComparison.tracking`,
not counted as additional independent packet deliveries. Timing trial reports
now include overall in-band energy and per-profile best confidence and eligible
sync-candidate counts; those candidates are hypotheses, not confirmed slot
assignments. The baseline fixed decoder still runs its original search.

Live preview is **off by default** in Quick benchmark to isolate capture from
concurrent decoder load. Advanced settings has one optional checkbox to enable
it; the preview uses raw PCM only, and does not alter the final offline results.
Both benchmark modes accept an optional expected TX token in Advanced settings.
The WAV export remains the original concatenated capture; the JSON contains gap
ranges for offline reconstruction. An imported ordinary WAV has no timestamps,
so no timestamp-based repair is attempted. Original probe and sweep retain
legacy analysis. Chat, waveform, transmit gain and timing profiles are unchanged.

Synthetic regression tests delete 40 ms from within a probe and timing trial,
confirm raw failure and CRC-valid repaired decoding, and verify recovery from
complementary erasures across repeats. They also check missing entire payloads,
invalid timestamps, bounded allocation and wrong tokens. Hardware improvement
and any correlation between live decoding and render discontinuities still need
controlled repeat tests. No automatic volume increase is introduced.

## v0.7.8 — modulation benchmark and capture warm-up

Select **Modulation benchmark** on both devices (now the default). Start listening,
wait until the receiver says **Recording**, then start playback manually. The batch
uses one random eight-byte token, four probes in fixed order at 19.5 kHz and
0.13 digital peak gain, with 350 ms between probes. The 28 ms slot and 22.5 ms
active interval are shared. Chirp and DSSS are bit-for-bit the existing Standard
waveforms. Noncoherent 2-FSK uses ±350 Hz; Gray-mapped 4-FSK uses −525, −175,
+175, +525 Hz, with two coded bits per symbol. FSK modes have distinct CRC tags.
The existing Hamming SECDED interleaving and CRC32 are retained. All modes share
the same two-chirp preamble, so the test isolates payload modulation, not sync.

| Mode | Coded bits per symbol | Probe duration |
|---|---:|---:|
| Chirp | 1 | 5.776 s |
| DSSS | 1 | 5.776 s |
| 2-FSK | 1 | 5.776 s |
| 4-FSK | 2 | 3.088 s |

Total nominal playback is 21.466 seconds. The TX report includes per-mode
payload digital energy per information bit (sum of squared normalized samples
/ sample rate / 64) and a symbol-average estimate of the central 99% spectral
bandwidth, weighted by transmitted symbol counts. This excludes the preamble
and cross-symbol interference; neither metric measures acoustic energy or SPL.
Equal peak gain is **not** equal energy per bit. 4-FSK has half the payload
symbol count. Each mode uses the same bounded clock/shift search and soft FEC;
no channel-trained tone equalizer is used in this trial. The fixed trial order
and one observation per mode do not establish a reliability ranking. Repeat
under similar geometry and both directions before choosing a PHY. The optional
expected TX token still checks identity independently of CRC.

Quick, Timing, and Modulation benchmarks discard startup PCM until at least
750 ms of contiguous samples and one second of wall time have been observed.
The user must wait for Recording before transmitting. The five-second timeout
stops a capture that does not stabilize. ScriptProcessor fallback cannot
verify frame continuity. Warmup report includes discarded frames, render gaps,
and qualification; benchmark sequence numbers and no-input counts are rebased.
This does not prove the physical microphone bandwidth or guarantee uninterrupted
capture. Later discontinuities retain the raw versus reconstructed comparison.
The modulation trial uses erasure-aware soft decoding, with no additional
tracking/combining fallback. Old Quick/Timing comparisons remain available.
Streaming remains opt-in and is not active during the modulation benchmark.
No chat protocol, playback amplitude, or automatic transmission changes.

## v0.7.9 — channel training (default test)

Select **Channel training** on both devices (default). Wait for **Recording** on the receiver, then run the transmitter test. The fixed 19.5 kHz batch lasts about 14.86 s. It uses the same 0.13 peak digital gain and 28 ms slots. Existing modulation and timing benchmarks remain available; the main chat PHY is unchanged.

Each of the two scheduled frames (2-FSK, then Gray-coded 4-FSK) contains:

- Legacy two-chirp preamble (80 ms slot span), followed by a separate 16-tone native FSK preamble (448 ms slot span). Both acquisition scores are reported, but these different lengths/statistics are **not** an equal-energy or head-to-head sync reliability comparison.
- 32 balanced calibration symbols, using that mode's tone bank (2-FSK: 19150/19850 Hz; 4-FSK: 18975/19325/19675/20025 Hz).
- 48 different balanced held-out symbols. Report raw and calibrated confusion matrices (rows transmitted, columns decided), hard bit/symbol error rates among decided symbols, coverage and erasures separately. Never use the holdout or random payload to select alignment or estimate tone gain.
- An independent random 8-byte payload with the existing interleaved Hamming/CRC32 structure and training-specific CRC domain tags. Raw and calibrated results are separate hypotheses for the same transmission, not two deliveries. Paste the transmitter token in Advanced settings if independent verification is needed.

Acquisition uses a bounded native-tone search and chirp candidates, fixed frame offsets, and calibration sequence evidence. Unaligned/insufficient calibration is not assigned a BER. Per-tone received power is a digital correlation proxy, not calibrated SPL or physical channel gain. Tone gain normalization is bounded to 16x in **receiver power metrics only**; it does not change playback gain. It is not a noise covariance estimate or a full equalizer. Compare held-out BER and coverage before trusting calibration, and use CRC to assess actual random payload delivery. One frame per mode is not a reliability ranking. The reported chirp/native scores are different statistics, and global peaks may include false candidates. Continuous timeline and gap-aware repair remain available; the raw and repaired reports use the same captured PCM.

Synthetic tests cover silence/noise, both sample rates, missing frames, chirp removal, separate known-symbol errors/erasures, tone imbalance with interference, wrong tokens, and timestamp-gap repair. Hardware validation, multiple-carrier selection, and automatic chat adaptation remain future work. Keep playback at low volume; stop if it causes audible disturbance. Do not increase volume to force decoding.

## v0.7.10 — Channel discovery

Default research test on both roles: **Channel discovery**. Start the receiver,
wait for Recording (after microphone warm-up), then manually run the transmitter.
Stop after playback completes. Leave device volume low; stop if sound disturbs
anyone or any animal. No automated playback or gain changes.

The 14.8-second fixed schedule visits 18–22 kHz in 250 Hz increments twice,
first ascending and then permuted. Each 400 ms slot contains a 240 ms tapered
single-tone burst at the existing 0.13 peak digital amplitude. Unsupported
frequencies (less than 500 Hz below Nyquist) remain silent slots; the schedule
never changes with the sample rate. At 44.1 kHz the supported subset ends at
21.5 kHz. The receiver also respects the reported effective capture rate.
There is no chirp/FSK preamble, payload, token, or CRC in this experiment.

The worker uses 40 ms Hann spectra at 20 ms hops, searches nominal frequencies
within ±90 Hz, and estimates peak offsets using parabolic interpolation. A
bounded search for the known tone-on/off schedule requires repeated evidence
at two or more frequencies and rejects competing schedule alignments. This is
schedule acquisition, not data synchronization. It uses the same measurements
for detection and characterization, not a held-out reliability estimate.
Unscheduled peaks and medians remain available even when acquisition fails.
Stationary interference, different playback, short recordings, and weak
signals may prevent acquisition; thresholds are experimental, not a guarantee.

Each qualified tone reports per-pass digital peak power, off-slot in-band
peak power, contrast, local side-bin contrast, frequency offset, within-burst
frequency spread, and repeat power difference. Off-slot and side-bin contrast
are noise/interference proxies, **not calibrated SNR or SPL**; an offset may
reflect clock mismatch, motion or interference and is not a direct ADC clock
measurement. Zero padding improves spectral interpolation, not the intrinsic
40 ms resolution. Windows touching reconstructed erasures are excluded.

`alignment.status`, `rows`, `bestPair`, `narrowPair` (250–500 Hz), `widePair`
(750–1500 Hz) and `topPairs` are the key result fields. Pair ranking favors
worst repeated contrast (capped at 40 dB) and balanced received levels. Only
repeatable tones can participate. A pair is an unverified suggestion for a
future payload test, not a proven modem configuration or permission to increase
volume. There is no narrow/wide payload comparison or automatic chat adaptation
in this release. The existing channel training and all older benchmarks remain
selectable with unchanged waveforms. Raw/reconstructed results remain separate;
no real samples are recovered by reconstruction.

### v0.7.11 — Candidate FSK benchmark

The default research test uses the four repeatable tones observed in one v0.7.10 MacBook-to-iPhone discovery recording. This is **not** automatic negotiation or a general-purpose carrier recommendation. Select Channel discovery to survey another acoustic path. The chat PHY and previous test waveforms are unchanged.

Each of three fixed-order frames starts with a 12-slot on/off 18 kHz bootstrap (80 ms slots, 56 ms active tone), followed by 32 balanced calibration symbols, 48 separate held-out validation symbols, then a random eight-byte payload with the existing interleaved SECDED and CRC32 (separate wire tag per configuration). Payload and training use 28 ms slots (22.5 ms active). The three configurations are:

| ID | Tones (Hz) | Bits/symbol | Frame duration |
|---|---|---:|---:|
| narrow | 18250, 18500 | 1 | 8.952 s |
| alternate | 18500, 18750 | 1 | 8.952 s |
| quad | 18000, 18250, 18500, 18750 | 2 | 6.264 s |

Total playback is 24.868 seconds including two 350 ms gaps. Start receiver capture, wait for **Recording**, promptly start transmitter, and let receiver auto-stop at 30 seconds. Use the same version and test on both devices. Do not raise volume to force a result; these frequencies may be audible. Stop if anyone or any animal is disturbed. The fixed digital peak gain is unchanged (0.13).

The receiver searches for the on/off bootstrap independently of chirp sync, uses calibration only to select scheduled frame alignments and timing hypotheses, then evaluates held-out BER/SER, coverage, confusion matrix, tone power and normalization. Raw and normalized payload metrics are independently CRC-checked. A successful expected-token match requires providing the optional transmitter token. An unaligned or incomplete holdout has no trusted BER; a low BER on a short sequence is not a reliability estimate. The two binary configurations use the same slot length as quad; the latter carries two bits per symbol and is not an equal-energy comparison. One frame per configuration per run is a screening trial only. The acquisition search uses the nominal bootstrap frequency and does not yet estimate large frequency offsets. Timeline repair remains a separate result; zero placeholders are erasures, not recovered audio. No automatic carrier negotiation, caching, timing selection, gain escalation or chat integration is introduced.

`node --test --test-concurrency=1 tests/whisper-v0*.test.mjs` exercises synthetic PCM; real-device reliability still needs measurement.

### v0.7.12 — FSK reliability and timing benchmark

The new default test is **FSK reliability · 28 ms**. The same existing test
selector also offers 14 ms and 56 ms. Select the same timing and version on
both devices. Wait for Recording on RX after microphone warm-up, promptly
start TX, and let RX finish at 30 seconds. For the 28 ms test, start TX within
about two seconds of Ready to leave room for the 27.002 s schedule. Keep the
device volume low; stop if anyone or any animal is disturbed. No gain changes
or automatic playback. The v0.7.11 Candidate FSK benchmark remains selectable
with identical waveforms and decoder. This is research only, not chat traffic.

| Timing | Alternate (18500/18750 Hz) | Quad (18000/18250/18500/18750 Hz) | Playback including gaps |
|---|---:|---:|---:|
| 14 ms | 2 x 4.584 s | 2 x 3.240 s | 16.698 s |
| 28 ms | 2 x 7.832 s | 2 x 5.144 s | 27.002 s |
| 56 ms | 1 x 14.328 s | 1 x 8.952 s | 23.630 s |

The two-repeat schedules use alternate/quad/quad/alternate order to vary the
position of each mode. The robust schedule uses one frame per mode to fit the
30-second capture limit: repeat the complete test for additional observations.
Each frame retains the 18 kHz bootstrap, reduces training to 16 calibration
and 24 separate validation symbols, and carries the same eight-byte random
run token with the existing SECDED and CRC32. Symbol active duration scales
with timing, while bootstrap and pad are fixed. CRC tags bind frame identity
and timing; each identity can be counted at most once. These are not equal
energy tests or directly controlled comparisons against the longer training in
v0.7.11.

The receiver independently scans for bootstrap candidates and identifies them
using distinct known calibration sequences. No global schedule or holdout
symbols are used to choose alignment. The bounded scanner also considers
partially captured bootstrap starts if enough on/off windows remain (at least
six on and four off). Candidate assignment is greedy and non-overlapping;
ambiguous/noisy acquisitions can still fail, and clipped payloads cannot be
recovered merely by finding a later frame. Calibration still tests a bounded
set of timing hypotheses and normalizes receiver metrics only. Raw and
calibrated decode attempts are reported separately and CRC is mandatory.

Inspect `rows` for frame ID, alignment, BER, coverage, erasures, CRC and
payload, and `summary` for mode-specific delivery counts, aggregate validation
counts and observed payload rates. Missing or untrusted holdouts are
`unmeasuredSymbols`, not zero-error observations. The aggregate BER denominator
is decided bits only; coverage uses all planned holdout symbols. `deliveryRate`
counts distinct CRC-valid frame IDs over planned frames (raw OR calibrated,
never twice). `runStatus: conflicting-tokens` means the run must not be treated
as successful, even if individual CRCs pass. For independent TX verification,
copy the transmitter token into Advanced settings on RX or reanalyze a saved
recording with that token. With no expected token CRC is not TX verification.
Per-mode nominal/observed payload rates include per-frame overhead and exclude
gaps; overall observed rate includes gaps. Repeated bytes are not unique
application goodput. No statistical reliability ranking, auto timing selection,
channel cache, automatic negotiation, or chat integration is claimed. Use
multiple recordings for each timing and both directions before selecting a
profile. Keep the original candidate test as a baseline if compact training
fails. Synthetic PCM tests are not a substitute for hardware trials.

### v0.7.13 — passive signal diagnostics

No waveform, gain, FEC, timing or acceptance threshold changes. Use the same
28 ms reliability selection on both devices or the retained Candidate FSK
benchmark. RX runs the selected decoder plus the other decoder on the same
raw PCM; their wire formats and CRC domains differ, so cross-format CRC
failure is expected. Compare bootstrap evidence rather than CRC counts.
The selected decoder and existing timeline comparison remain authoritative.

The new `signalDiagnostics` field contains a 17.5–19.5 kHz Hann spectrogram
(40 ms windows, 80 ms hop), four tone-level time series, and independent
bootstrap hypotheses at nominal frequency and offsets from −75 to +75 Hz
in 5 Hz steps. It reports individual ON/OFF burst power and coherence even
on failure. The diagnostic score penalizes missing ON bursts and OFF leakage;
it is not the legacy bootstrap score. Neither the best offset nor any score
is used to accept packets. Spectral levels are uncalibrated digital proxies;
no physical SPL, clock error, or valid transmission is inferred.

Optional Live spectrum is off by default to avoid additional capture load.
The recorded spectrogram is always available for adaptive/reliability tests.
TX JSON includes the actual quantized PCM fingerprint and a canonical 48 kHz
fixture fingerprint. RX UI and worker compare build/version and canonical
waveform fingerprints. The fingerprint is a noncryptographic consistency
check, not a guarantee all modules match or a measurement of acoustic output.
Reload both devices after a cache update; do not delete recordings to refresh.

Export diagnostic ZIP after analysis: `recording.wav` (original Float32 PCM),
`rx.json` (results, including spectra), and `capture.json` (analysis options
and raw chunk positions). TX JSON is exported separately from the transmitter.
The ZIP is local, uncompressed, and contains potentially private audio;
inspect it before sharing. No upload or transmission is automatic.

Run `node --test --test-concurrency=1 tests/whisper-v0*.test.mjs`. Synthetic
fixtures do not establish real-device performance. Collect matching TX JSON
and RX ZIP for hardware regression fixtures, with consent to retain audio.

### v0.7.14 — Replay and build consistency

The receiver checks a versioned analysis worker with a `hello` request before
capture becomes ready, and again before sending PCM for final analysis. A stale
worker that responds with `Invalid analysis type` or a different build is
rejected before recording. The service worker reloads cache entries on install,
rejects explicitly mismatched build URLs, and asks for a page reload on a
controller update. An old page already served by an older service worker may
still need a reload. These checks are not cryptographic integrity checks.

Import a previously exported diagnostic ZIP under Advanced settings. The local
reader accepts only the three-entry, uncompressed Whisper archive format, checks
entry CRCs and WAV/capture metadata, and replays the recorded kind, options and
chunk positions. An explicitly entered TX token overrides the saved token.
The original analysis error/version is preserved separately from replay results.
No network upload, playback or microphone access is needed to replay a ZIP.

For reliability frames only, a candidate whose frame starts before the recording
requires calibration acquisition score >= 0.55 rather than 0.20. This is a
conservative heuristic to suppress an observed false alignment, not a recovery
of missing samples. It may reject a genuine weak cropped frame. All waveforms,
gain, FEC, CRC domains and complete-frame thresholds are unchanged. The legacy
adaptive decoder is retained unchanged.

Optional local hardware regression: set `WHISPER_NEGATIVE_ZIP` and
`WHISPER_POSITIVE_ZIP` to the original two diagnostic archives, then run
`node --test tests/whisper-v0714.test.mjs`. Do not commit private recordings.
The known reverse-direction fixture should retain 3 CRC-valid frames while the
previous misleading first-frame alignment is rejected; the weak forward fixture
should remain 0/4. This is replay validation, not a fresh hardware measurement.
Direction-specific profile caching and automatic timing selection remain future
work.

### v0.7.15 — directional link benchmark (not a duplex protocol)

The v0.7.14 bidirectional recordings delivered 3/4 and 4/4 CRC-valid frames; both 4-FSK frames passed in each direction. The first missing frame was consistent with capture starting late. These are small observations, not reliability estimates, and the TX token was not independently supplied. Preserve all earlier wire formats for replay.

New guarded benchmark choices (select the same kind on both devices):

| Profile | Symbols | Frames | Total including 1.5 s silence and 350 ms interframe gaps |
|---|---:|---:|---:|
| Link primary (default), 4-FSK | 28 ms | 4 | 23.126 s |
| Link fast (experimental), 4-FSK | 14 ms | 4 | 15.510 s |
| Link fallback (manual), 2-FSK | 28 ms | 3 | 25.696 s |

All retain 18 kHz bootstrap, 16 calibration and 24 holdout symbols per frame, 8-byte repeated random token, existing FEC/CRC scheme, and fixed digital gain 0.13. Primary/fast tones are 18000/18250/18500/18750 Hz, fallback 18500/18750 Hz. New CRC domains identify profile and frame; these new waveforms are not wire-compatible with the earlier mixed benchmark. The initial guard is silence, not a substitute for waiting for Recording. Leave RX running for its existing 30 s budget and start TX promptly after Ready. No automatic gain increase; these frequencies may be audible. Stop if anyone is uncomfortable.

Label devices A/B consistently and select the corresponding direction on the receiver. After playback, paste TX tokenHex in Expected TX token and Re-analyze recording; then optionally Save verified direction profile. This stores only a last-run summary per direction/profile in localStorage, not the token, audio or cumulative delivery count. It requires a continuous timeline, a matching token, at least one valid frame and no conflicting tokens. Changing direction requires reanalysis; selecting a saved profile never changes the modem automatically. Clear local profiles removes these snapshots. No remote sync. Replaying the same recording replaces a snapshot, not an additional independent observation. ACK, retransmission, automatic fallback/negotiation and chat integration remain future work.

Optional private hardware replay: set WHISPER_MAC_TO_IPHONE_ZIP and WHISPER_IPHONE_TO_MAC_ZIP to the respective v0.7.14 diagnostic bundle paths before running tests. Never commit private WAV data. These tests verify legacy replay, not new guarded waveform performance. Test the new primary profile on real devices before evaluating fast/fallback.

## v0.7.16: Quiet Link (`link.html`)

Experimental foreground-only stop-and-wait text transport, separate from the existing chat and research lab. A Controller initiates HELLO and sends DATA or POLL; a Responder replies only. Connect the Responder first, then Controller. For the reverse direction, queue a message on Responder and choose Check peer messages on Controller. An optional three-check cycle is spaced by 30 seconds after each completed check. No idle transmissions by default. Disconnect both devices before changing roles or after an uncertain failure. No volume increase or audible fallback.

The single-frame PHY retains 4-FSK 28 ms, primary training/holdout, existing SECDED and CRC32. Dedicated CRC tag 168 prevents benchmark packets being interpreted as link packets. 5.144 s frame + 1.5 s silent guard on every transmission + 350 ms turnaround; a successful request/reply is at least ~14 s plus worker scan latency. Raw-first, calibrated fallback only after CRC failure. Rolling 8 s worker buffer, 0.75 s scan interval, render-clock gap resets and bounded backlog. No synthetic insertion. Stop on page hide. Browser microphone/playback coexistence and actual RTT require hardware testing.

Eight-byte envelope: high nibble type, low bits length (0–3) and final flag, 24-bit session ID, 8-bit per-direction sequence (0–254), 3-byte fragment, zero padding. HELLO/HELLO_ACK, DATA/ACK, POLL/EMPTY; CLOSE reserved, no graceful close handshake. CRC is not authentication. At most 24 UTF-8 bytes (eight fragments) per message, three queued responder messages, no sequence wrap. Stop-and-wait retries max three total attempts with 16 s response timeout after playback, 350 ms retry backoff. Receiver ACKs identical previous fragment without redelivery; next expected sequence in POLL implicitly acknowledges lost reverse ACK. Reverse final delivery remains uncertain on Responder until ACK or subsequent poll. If request times out, stop/reconnect; no exactly-once guarantee across reloads. Acknowledged means peer accepted fragments, not identity verification or durable storage. No encryption, unsolicited responder transmissions, adaptive timeout, negotiation or background listening.

Direction profile snapshots from the research lab are displayed for reference only. Fixed primary profile; no automatic speed change. Session JSON export excludes text and PCM; local diagnostic benchmark ZIP/replay remains available. Do not publish private recordings. Both devices must use the same build; worker fingerprint handshake precedes microphone capture.

## v0.8.0 — Experimental rooms and variable-length transport

The main page (`index.html`, also `link.html`) is now Create Room / Join Room. `legacy.html` preserves Auto chat; `link-legacy.html` preserves the fixed 8-byte Quiet Link. Research benchmarks and original modulation are unchanged. Both peers must use the same room build; room wire frames cannot be decoded as the older fixed-frame wire.

**Security limitation:** six-digit PIN admission is plaintext, with explicit host approval, five-minute invitation expiry and five wrong-PIN requests before the room must be reopened. The PIN is transmitted acoustically, can be intercepted, and is not authentication or encryption. Do not reuse a PIN or send private data. Room IDs, CRCs and sequence counters do not authenticate peers. A reviewed offline PAKE integration (e.g. RFC 9382 SPAKE2 or another reviewed PAKE), mutual key confirmation, AEAD, authenticated ACKs and cryptographic replay protection are deferred. No homemade password-derived encryption. No external dependencies or servers. No claim of privacy or physical proximity. Closing locally stops audio; no guaranteed remote close notice.

Host starts first and waits for JOIN; member enters the PIN and sends JOIN; host explicitly approves and sends ACCEPT; member replies READY. Only host schedules requests after admission, and the member responds to DATA or POLL. Session capacity is two devices. DATA carries up to 58 UTF-8 bytes in a 6–64-byte envelope (6-byte header: type/flags, 24-bit session, 16-bit sequence). Advanced offers 58/26/12-byte outgoing blocks; already queued blocks retain their size. Up to 512 UTF-8 bytes per message, 32 queued messages, cancellation before first block starts, no sequence wrap. Strict in-order reassembly and last-block duplicate detection; at most three attempts; an unacknowledged block stops the session with delivery uncertainty. A subsequent poll can acknowledge a previously lost reverse ACK. A host can check manually or opt into automatic checks, bounded to three consecutive empty responses; no idle emissions once paused. Host queue is interleaved with due polls at block boundaries. Messages and PIN stay in RAM on the application side; diagnostics omit text, PIN and PCM.

PHY: fixed low digital gain 0.13, 4-FSK, 28 ms, same 18–18.75 kHz tones, 12-slot 18 kHz bootstrap and 16 calibration symbols. No held-out validation symbols in room frames; experimental two-byte SECDED-protected length/complement header and a length-bound CRC32 over the body, with variable-size SECDED interleave. JOIN/ACCEPT retain 1.5 s guard; subsequent room frames use 0.5 s guard. The incremental acquisition state scans a short 3.6 s PCM window every 600 ms, then waits for the declared body length before trying CRC; raw first, calibrated fallback. PCM gap resets partial frame; preallocated bounded buffer, stale-worker rejection, worker timing summaries. This is staged acquisition, not a fully incremental DSP implementation. No automatic gain changes or speed negotiation.

Nominal playback: 6-byte control ~4.97 s; 24-byte DATA message (30-byte envelope) ~10.35 s; 58-byte DATA block (64-byte envelope) ~17.96 s. Add 350 ms turnaround per transmission plus capture/decoder latency. A 24-byte message needs one DATA/ACK pair (~16.02 s minimum) rather than eight pairs (~112 s), before handshake, polling or retries. 512 bytes still needs nine blocks and takes minutes. These are modelled, not hardware-measured. Use dummy messages only; high-frequency sound may be audible. Keep both pages foreground and volume low; stop if anyone or animals are disturbed.

Test first: open `/whisper/` on both devices, create room on host and wait for Ready; enter PIN on member; approve request on host. Send a short dummy message, then one >24 bytes, then queue a reply on member and check from host. Export room diagnostics from Advanced on both. Browser integration and new waveform are not yet validated on actual devices. Existing hardware replay tests validate the old PHY, not the new room PHY.

## v0.8.1 — Nearby rooms (experimental room-v2 envelope)

The landing page and `link.html` now use the nearby room application. The former
v0.8.0 two-device interface remains available as `room-legacy.html` under
Advanced. No wire/codec changes to the existing research and room-v1 PHY.
Both group peers must use the new build. All assets remain local/offline.

- Tap Scan nearby to grant microphone access; thereafter listen passively for
  BEACON packets. Directory entries identify rooms by public 24-bit ID, alias,
  count and capacity (four devices **including host**), not PIN. Expire unseen
  entries after 150 seconds. Discovery is not instantaneous; long transactions
  may delay advertising and cause entries to temporarily disappear.
- Host advertises only when discoverable and the five-minute invitation is
  valid. A beacon opens a 15-second contention window. A selected guest waits
  for the next eligible beacon, applies randomized delay and transmits JOIN.
  Host waits for the entire window before selecting at most one valid request,
  asks for approval, exchanges ACCEPT/READY with a random join nonce, then
  polls the assigned member. The nonce disambiguates joins; it is not a MAC.
  Full rooms advertise their full status once and do not open another window.
  Beacon quiet interval is 30–35 seconds after the contention window; busy
  rooms can take longer. Five incorrect PIN attempts close the invitation.
- Addressed polling and acknowledgment, one transmitter at a time within a
  cooperative room. Unrelated rooms and overlapping JOINs can still collide.
  Host tracks member-specific uplink sequences and never reuses member IDs
  during its lifetime. Missed polls can remove a member after three failures.
- Each group DATA fragment is broadcast once initially, then host sends
  addressed CHECK grants. Only the addressed member responds GACK/MISS.
  Retry a missing fragment at most once, suppress duplicates at receivers,
  and remove a persistently unconfirmed member to avoid corrupt reassembly.
  Host receives per-member confirmation IDs and counts; an uplink ACK means
  the host accepted the block, not that all members have received the message.
  Relayed messages preserve sender nickname; sender suppresses its own echo.
- Host roster is authoritative. Member counts are refreshed by notices and
  polls; notices and close/leave messages are best-effort. Leave requests
  wait for an addressed poll. Stop microphone now closes immediately locally.
  Polling pauses after three empty rounds, requiring host resume/manual check.
- 512 UTF-8 byte messages, 32 queued messages, 12/26/55 byte DATA fragments
  (26 default). Group message metadata consumes additional bytes. Queue and
  received messages are RAM-only. Diagnostic JSON includes packet type, byte
  count, estimated playback airtime and worker timing, not PINs, names, text
  or PCM. Diagnostic counts are not delivery guarantees.
- Existing 4-FSK 28 ms variable-length modem, fixed gain 0.13, CRC32 and
  SECDED are unchanged. The new control envelope is eight bytes minimum;
  e.g. CHECK/GACK each take 4.92 s frame + 0.5 s guard + 0.35 s turnaround.
  A group broadcast plus three CHECK/GACK exchanges therefore has substantial
  latency. Dedicated compact-control PHY, piggybacked group ACK scheduling,
  automatic timing adaptation, host migration, and cryptographic PAKE/AEAD
  are **not implemented**. This is plaintext admission, not authentication.
- Foreground only. Keep volume low, stop if anyone or any animal is disturbed.
  No automatic gain increase. Real three/four-device tests are still needed.

## v0.8.2 — Faster discovery and experimental dual control PHY

The nearby-room envelope is unchanged. The main app and `link.html` now use a dual receiver (room PHY plus compact control PHY). Data (`UP`, `GROUP`) always uses the existing 4-FSK 28 ms waveform, gain 0.13, length header, SECDED and CRC32. The experimental compact control PHY uses 14 ms symbols, a distinct 12-slot 40 ms burst pattern, independent 16-symbol training, the same length/FEC format, and CRC domain 202 instead of 201. It accepts at most 32 payload bytes. Both receive paths verify CRC; the nearby worker rejects non-control compact frames. The existing benchmark and legacy room waveform are unchanged. Compact control is not yet verified over real speakers/microphones.

Discovery starts with a compact beacon, then alternates compact and robust beacons. An 8-byte control frame takes 2.960 s (compact) versus 5.420 s (robust), including the 0.5 s guard but excluding turnaround. The beacon carries a 1–16 UTF-8 byte alias, so compact beacon airtime is 3.296–4.976 s. The robust beacon uses its original 1.5 s guard. Host join windows are 8.5 s (compact) or 14.5 s (robust), allowing the largest JOIN, turnaround, decoder buffering and randomized backoff. Between windows the idle host waits 2.5 s plus up to 1 s jitter; with members it waits at least 10 s after a window to leave room for polling. A busy room can take longer. This is a bounded passive schedule, not a guarantee of discovery in under 10 seconds. The directory TTL is 65 s; busy rooms may disappear until a fresh beacon arrives.

A member can reuse a recently decoded invitation only if the conservative airtime budget fits the remaining join window, otherwise it waits for a fresh beacon. The join packet follows the received beacon PHY. A host accepts JOIN only in the advertised window and on the corresponding PHY; approval, capacity and PIN limits remain unchanged. The host displays a public six-hex-digit Room ID for manual selection. Manual selection still waits for a valid beacon, never emits an unsolicited JOIN. No active discovery request is introduced: an unscheduled request could collide with existing traffic on the shared acoustic channel. Compact replies follow received control requests; repeated exchanges use robust control, polls use robust after a miss, and CHECK retries use robust. In Advanced, select robust 28 ms transmit before opening a room if compact control proves unreliable. Both modes receive both PHYs. The old two-device room remains available under Advanced.

The versioned cache and worker handshake include both waveform fingerprints. Nearby diagnostics record received and transmitted PHY, packet byte counts, scheduled/actual local playback duration, discovery events and worker execution times; not PINs, nicknames, messages or recordings. The protocol is plaintext admission, not authentication. Keep pages in the foreground and volume low; stop if any person or animal is disturbed. Do not increase gain to force a result.

## v0.8.3 — staged presence and admission

Nearby Rooms defaults to the measured 28 ms room PHY. 14 ms control remains an explicit experiment. Discovery first plays two independent 13-slot coded 18 kHz on/off signatures (45 ms slots, 32 ms tapered active bursts, 1.53 s including pads and repetition). Fixed gain 0.13. The receiver requires both repeated signatures at 705 ms spacing (±4 ms refinement) and uses narrowband correlation at offsets -45, -22.5, 0, +22.5, +45 Hz, ON coherence and OFF contrast. Presence is neither CRC-validated identity nor proof of a device: the UI shows acoustic presence while waiting for an identity, and presence alone **never** authorizes transmission. It is not a room count, distance, or authentication measurement.

After presence, the normal robust identity packet contains only the eight-byte room envelope plus count/capacity (10 bytes total). The Room ID shown on the host is the discovery label; the local room label is not broadcast. The previous named beacon decoder still works. Identity and presence are independently processed; a valid identity can be received even if presence is missed. Invitations retain the safe silent JOIN window and bounded cadence; repeated signatures only occur on the host's scheduled discovery turns, never during data, ACKs or an open join window. A valid recent identity is needed before JOIN; host verifies the plaintext PIN and explicitly approves, then ACCEPT/READY/POLL confirm the link. The first poll is prioritized over roster notices. ACCEPT and CHECK response timeouts are bounded by the expected robust response airtime plus four seconds (POLL still allows long DATA). No cryptographic authentication or new channel negotiation is claimed. Data, FEC, gain, and prior waveforms remain unchanged.

Advanced → Keep last two failed-frame microphone clips is disabled by default. When explicitly enabled before opening a room, a CRC failure *after a valid length header* retains the candidate PCM slice (up to two clips in RAM) and the decoder's PHY/length/coarse clock estimate. Export private failure ZIP includes session.json, clips.json and Float32 WAVs. Use only dummy text and review privacy locally before sharing: raw microphone PCM can contain speech, PINs or messages. Discard clips removes references; starting a new room/scan clears prior clips. Header misses do not currently retain raw audio. JSON diagnostics do not contain PCM. Failure clips can be replayed offline with `findRoomHeaders`/`decodeRoomFrame` or compact equivalents; automatic browser import of this new ZIP is not implemented.

This is a staged discovery stability experiment, not a guaranteed latency or reliability improvement. The presence offset scan is not continuous packet timing/frequency recovery. A long identity or join can still fail on a weak acoustic channel, and repeated presence is limited by host scheduling. Update both devices; older clients cannot interpret the shortened identity. No gain increase; stop if audible or disturbing to people or animals. Keep the app foreground, and disable discoverability or stop the microphone when not using it.

For private failure replay, extract the ZIP locally and run `node tests/whisper-replay-failure.mjs /path/to/failure-1.wav` from the repository root. The CLI tries both packet PHYs and reports headers, CRC results and presence evidence without printing decoded payloads.

Nominal robust identity playback is 6.868 s including its guard (formerly 9.332 s for the default 21-byte named beacon). The repeated presence train is 1.530 s; therefore the scheduled presence-plus-identity discovery cycle is still limited by the silent 14.5 s JOIN window. Presence can appear earlier than a joinable room; it is not a promise of sub-second admission. Test the same direction and distance at the existing low gain, with compact control disabled initially.

## v0.8.4 — Knock-first rendezvous and scheduled member requests

The main Nearby Rooms app now uses `RendezvousHost` and `RendezvousMember`.
The host repeats only the previously measured 1.53 s presence train, then
listens for a 4.5 s knock window. When nobody responds it waits another
1.2–2.2 s (plus 350 ms turnaround) before repeating. This removes the periodic
full identity packet and its 14.5 s JOIN window from idle discovery. Idle
nominal cycle: 7.58–8.58 s, not a measured time to discovery. Both signature
patterns use 18 kHz, gain 0.13, two repeated coded patterns and the same detector.
The new KNOCK pattern is different, and has not been qualified on new hardware.

A scan can now display **Nearby device detected** without requiring a decoded
identity. Presence is anonymous, not a count or a reliable device identifier.
Select the detected signal, enter the six-digit PIN, and join. The member waits
for a fresh presence and sends KNOCK after a short randomized delay. The host
then stops advertising while it sends a 10-byte INVITE carrying its Room ID,
count and capacity, opens a bounded JOIN window, verifies PIN, asks for host
approval, then sends ACCEPT and waits for READY. An unanswered INVITE may be
retried once with its same transaction sequence; ACCEPT retries preserve nonce
and assigned ID. A later valid WINDOW listing that member confirms membership.
The PIN and nonce are transmitted in plaintext. A manual public Room ID can
restrict which INVITE the member accepts; without one it may attempt the first
inviting host. Do not use sensitive PINs or messages. Multiple nearby rooms and
simultaneous KNOCK/JOIN attempts are not collision-proof. The entire JOIN window
is reserved before accepting to avoid interrupting another guest's transmission.
A failed invitation eventually returns to presence scanning with bounded retries.

For existing members, a single WINDOW control frame lists up to three member
IDs in slot order. Each slot lasts 3.5 s; only members with a queued or pending
message or leave request emit KNOCK in their own slot. Host waits through the
whole window and grants turns only to detected requesters using addressed POLL.
No routine per-member EMPTY response is needed. DATA, ACK, group broadcast,
CHECK/GACK, deduplication, per-member sequence numbers and retry behavior remain
as before. The UI queues messages asynchronously; the physical channel remains
half-duplex and serialized. A pending uplink retries in a later request window.
WINDOW frames also refresh membership count. Automatic windows continue (9 s
quiet interval after the transaction); disabling them prevents automatic
uplink service, but a host can open one manually. A silent disconnected member
may occupy a slot until explicit leave, failed delivery, or room restart; idle
presence/liveness detection and reliable host migration are not implemented.
Pairing, long group broadcasts, and grant exchanges can defer other traffic.
Request slots use approximate receive timing and are not hard real-time; new
multi-device hardware tests are required.

Both main-room transmit profiles are fixed to robust 28 ms; the old compact
receiver and research/legacy modes remain for regression and investigation.
No increase in gain, no new cryptography, no continuous tracking changes. Use
only with pages visible, low volume, and stop if people or animals are disturbed.
Both devices must reload into ROOMS / 0804. Diagnostic events distinguish
presence, knock, pairing, invite, request window, grant and packet failures.
Opt-in failure audio retains the previous privacy warning; review clips before
sharing. The new signatures and timed slots are experimental until hardware
validation; a clean synthetic round trip is not evidence of acoustic reliability.

## v0.9.0 — experimental event broker

The original group-room implementation is retained at `nearby-legacy.html` (0.8.4). New main pages use incompatible broker wire types 40–48, with the existing robust room 4-FSK/28 ms, SECDED and CRC32; only the trailing silence is increased from 0.5 s to 0.85 s. The receiver listens only for robust packets plus the two existing presence/knock signatures. No gain increase. No cryptography: PIN admission is plaintext and packets can be forged. Use dummy messages only.

### Invariants

- Admission and delivery are independent. No member is removed due to a missing DATA packet or ACK. Membership expires after 15 minutes without a valid member transmission, or on explicit leave. Host admission is limited to four total devices, five minutes and five invalid PIN requests; an existing admission nonce maps to the same ID for the life of the room. All state is volatile.
- Discovery is presence/knock; a short INVITE opens a reserved JOIN window. Host approval commits admission and sends up to two copies of ACCEPT. No READY or mandatory WINDOW confirmation. An ACCEPT lost twice can be recovered via a new invitation with the same nonce during admission lifetime. This is not authentication, nor does acceptance prove the other endpoint heard it.
- `broker-wire.mjs` describes independent datagrams. Indexed fragments are reassembled by message ID, not by a global ordered stream. `broker-store.mjs` holds up to 256 messages, 32 incomplete assemblies per endpoint, and 32 outgoing member messages. Host origins are retained until close (up to 65,534 IDs); IDs do not wrap. Host broadcasts one fragment per scheduling turn, rotating across pending events. No per-fragment ACK or CHECK. A missing event does not block newer events. A member retries each fragment at most five times; a host echo of the complete event confirms storage, not delivery to all devices. If the host evicts an event, old origin IDs still deduplicate but payload recovery is no longer possible. UI shows unconfirmed when attempts run out.
- Shared WINDOW carries retained event floor/high-water mark and member IDs. Each admitted member has a 15-second slot, can transmit one UP/SYNC/LEAVE datagram and otherwise remains silent. There is no per-member query/EMPTY exchange. Periodic WINDOW is still necessary to coordinate a half-duplex medium; this is not contention-free across rooms. One member may wait tens of seconds; three silent slots cost 45 seconds. Discovery/pairing can delay traffic, but new events and recovery share a rotating distribution queue. This deliberately prioritizes bounded, predictable behavior over speed. SYNC sends a 16-bit bitmap of received complete events and requests retransmission of missing retained events; it does not report aggregate delivery to the host. Recovery is best-effort and requires continued windows, retained payloads and a functioning link.
- Default fragment payload 12 bytes; optional 26 bytes. Message maximum 512 UTF-8 bytes. Larger messages may take minutes. Inactive silent members expire even when still physically present; no keepalive polling. No persistent storage, automatic reconnect after expiry, member delivery counts, adaptive PHY or encryption. Browser timers are not hard real-time; late slots are skipped. Multiple rooms and real acoustic collisions still need qualification.

### Test

`node --test --test-concurrency=1 tests/whisper-v090.test.mjs` runs independent wire/store tests, synthetic PCM and worker tests, and a virtual half-duplex simulator with airtime, deterministic loss and duplicates. The simulator does not model analog waveform errors, clock drift, AGC, hidden nodes or real browser scheduling. Run the full `tests/whisper-v0*.test.mjs` suite for regression. The older v0.8.4 build is available from Advanced. Both devices must show BROKER / 0900 for this experiment. Diagnostics contain packet types/lengths, not payload, PIN or nickname; failed-frame WAV retention is opt-in and may contain sensitive audio. Keep volume low, and stop if anyone or any animal is disturbed.
