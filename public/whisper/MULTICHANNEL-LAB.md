# Multichannel lab 0.1.0

A standalone experiment. It does not change the chat, service worker, existing PHY, distributed protocol or scheduler. Online access is required to load this uncached page. Open `/whisper/multichannel-lab.html` after deploying, or run `python3 -m http.server 8000 --directory public` and open `http://localhost:8000/whisper/multichannel-lab.html` on the same machine. Remote devices need HTTPS for microphone access. Keep the tab foreground; stop if the sound is uncomfortable.

## Channel plan

| Channel | 0 bit | 1 bit |
| --- | --- | --- |
| 0 | 18000 Hz | 18150 Hz |
| 1 | 18350 Hz | 18500 Hz |

Both use 28 ms BFSK, a 24-symbol preamble, interleaved soft (8,4) extended Hamming code, 16-bit test token, 8-bit sequence, CRC16. 104 symbols and two 50 ms guards give 3.012 s per packet. This is a deliberately small fixed test packet, not a proposal for production throughput. Each channel has independent asynchronous acquisition and CRC validation. No global timing, shared preamble detector or shared RX lock. The lab uses one audio capture stream, four tone filters and two decoder states in a dedicated worker. It cannot receive during its own TX; the UI prevents simultaneous RX and TX.

## Hardware protocol (three devices)

Use the same positions and volume in steps 1–3. Record device type, approximate distance and system volume in notes. Assign TX0 token 1001, TX1 token 2002; keep the receiver passive. Export all three logs **for each round** and reset the sessions between rounds. A sequence is unique only within the chosen token and session. For all tests, wait for both senders to finish plus a second before stopping RX. Counts are for CRC-validated unique `(channel,token,seq)` tuples, not PDR until compared against sender exports.

1. Baseline: Start RX. On TX0 send 10 frames on channel 0; when done, TX1 sends 10 frames on channel 1. Both use gap 1 s and the same comfortable output setting. No overlap. If either baseline is poor, diagnose that channel before continuing.
2. Concurrent: Reset all sessions and start RX. Start 10-frame bursts from TX0 and TX1 (same channel assignments), within roughly a second of each other. The default 2 s start delay helps; no exact synchronization is needed. RX reports validated overlapping packet pairs using capture sample positions, not synchronized device clocks.
3. Near-far: Repeat step 2 with one transmitter farther away or quieter. Record the change; reverse roles and repeat. The digital level setting is not an acoustic measurement. Avoid clipping. If practical, also swap which physical device uses each channel.
4. Optional two-device test: a transmitter uses Both mode with offset 137 ms, relative level 0 dB, then -10 and -20 dB. The listener uses both channels. This tests one-speaker mixing, not independent-transmitter near-far behavior.
5. Optional same-channel control: both physical senders use channel 0 with distinct tokens. Repeat concurrent bursts. Overlap counter tracks cross-channel pairs only; compare received IDs with sender logs to quantify collisions.

Suggested gate before integration: in repeated matched rounds each channel should receive >=90% of completed baseline packets and >=80% during concurrency, with a substantial number of validated overlapping pairs. These are provisional engineering acceptance criteria, not a proven hardware capability. Compare delivery, per-channel loss, actual overlap and useful goodput. If overlapping reception is much worse, investigate filters, nonlinear audio processing and near-far before changing the MAC. Three devices all transmitting still means nobody listening. This experiment does not validate full duplex or replica convergence.

## Diagnostics

JSON includes run configuration, sender token/sequence and completed vs scheduled frames, receiver acquisition, CRC failure, decoded token/sequence, sample-domain start, preamble score, estimated tone power, confidence and FEC corrections; capture gaps, sample rates and microphone processing settings. No audio PCM or chat content. TX timestamps are estimates from the browser clock; receiver overlap uses the same capture timeline. A capture discontinuity resets both decoder states and increments a segment ID. The UI counts validated overlapping pairs, not all actual on-air collisions. Browser scheduling, hidden tabs and device DSP can affect the experiment.

## Tests

`node --test tests/whisper-multichannel-lab.test.mjs`

Synthetic PCM: both channels alone at 44.1 and 48 kHz, 9 combinations of offsets/relative levels with seeded noise, consecutive frames, silence/noise, invalid inputs, same-channel collision, cross-sample-rate resampling and asynchronous stream timing. These are linear digital mixtures, not hardware measurements. The initial browser smoke test was blocked by the build environment's localhost access policy; real microphone/AudioWorklet integration must be verified on device.
