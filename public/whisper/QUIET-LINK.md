# Whisper 0.7 — Quiet multi-band acoustic link

Experimental, plaintext, browser-only acoustic data transport. Use dummy data.
Quiet is near-ultrasonic, **not guaranteed inaudible or harmless**. Keep device
volume low, do not use headphones, and stop if anyone or any animal is disturbed.
No automatic increase of hardware or digital volume. This is not a covert or
secure channel.

## Quick test

1. Update both pages to 0.7.0, and wait for the offline cache to be ready.
2. Keep both pages in the foreground, disconnect Bluetooth audio, start with the
   devices close together (20–50 cm, not against ears) and volume low.
3. On the receiver, select Receive and Start listening. Leave **Allow audible
   fallback** unchecked on both devices. On the sender, Transmit automatically.
4. A successful cold transaction is PROBE → CONFIG → DATA → ACK. Check the
   reported band and copy session diagnostics from both devices.
5. Send a second dummy message, then reload both pages, start Receive and send
   again. A valid saved TX should skip PROBE/CONFIG and use DATA → ACK.
6. Reverse the application direction and test separately. A saved forward
   configuration does not mean the reverse application direction is calibrated.
7. If Quiet fails, do not keep increasing volume. Use the spectrum diagnostic
   below. If audible sound is acceptable, stop both links and explicitly enable
   Allow audible fallback on both pages before restarting Receive and Send.

## Bands and modulation

| Setting | Quiet | Compatible |
|---|---|---|
| Sync chirp | 18.6–20.5 kHz | 1.2–5 kHz |
| Fixed header tones | 18.625 / 18.875 / 19.125 / 19.375 kHz | 1.25 / 1.75 / 2.25 / 2.75 kHz |
| Adaptive tone pool | 18.5–20.25 kHz, 250 Hz steps | 1–4.5 kHz, 500 Hz steps |
| Adaptive symbol/guard pairs | 8+4, 8+8, 8+16, 16+16 ms | 4+2, 4+4, 4+8, 8+8 ms |
| Control bootstrap | Trained 8 then the existing two alternate masks | Same |
| Auto output digital gain | 0.20 | 0.15 |

The waveform generator has nominal amplitude 0.65. Gain is applied by a Web
Audio GainNode, not a calibrated sound-pressure limit. Actual acoustic output
and audibility depend on the hardware, OS, environment and listener. Quiet
requires capture and context sample rates of at least 43 kHz (normally 44.1 or
48 kHz). A high reported sample rate does not prove that a microphone or speaker
supports the upper band. Quiet uses a separate bandpass and intentional
bandpass-sampled sync correlation with full-rate refinement, and windowed-sinc
resampling for non-48 kHz captures. Compatible waveforms are unchanged.

## Negotiation and cache

The v0.6.1 binary envelope, frame CRC, FEC, addressed message IDs and ACK
semantics are retained. The band is identified by the physical decoder; it is
not a new envelope field. A receiver can listen to both permitted bands and
answers on the band on which it received the packet. A single transaction uses
one band in both directions; mixed-band control replies are not implemented.
Independent application-direction TX caches are retained.

On cold start, Quiet is tried first, then Compatible only if both pages permit
it. A saved permitted TX is tried first instead. A successful CONFIG confirms a
control exchange, not a guarantee that DATA will pass. Only a matching ACK
confirms delivery. Failed warm attempts trigger bounded retry/recalibration;
permitted band fallback retains the same message ID to avoid duplicate display.
There is no silent fallback into audible frequencies without explicit consent.

The existing localStorage cache adds an optional `tx.band` property to each
peer, with the existing 24-hour calibration TTL and maximum of eight peers.
Older entries without `band` are interpreted as Compatible, and are **never**
used without current page consent. Consent is not persisted by the app. On
reload it defaults off. Reconfigure discards the cached TX and tries Quiet
first again (if supported). Forget saved links clears the peer configurations,
not the device ID. No messages are persisted. Old application versions do not
understand the new band field; update both devices and clear cached links if
rolling back.

## Quiet spectrum (independent of sync)

Open Lab mode on both devices. In Receive → Channel sweep & WAV import, select
Record quiet spectrum. On the other device choose Send → Channel test → Play
quiet spectrum sweep. Stop after playback, then Save channel JSON. The sweep
uses eight tapered tones with fixed low digital gain, and has no audible marker.
The analyzer reports peak bin level and median bin level over the capture even
if sync is impossible. Ambient sound can contribute; this is not a decoded
probe, calibrated SNR, hardware frequency-response measurement, or SPL reading.
It is useful to compare relative levels with the same device positions and
volume. Record no more than 30 seconds; the Lab stops after about 28 seconds.

## Limits

- Hardware and Safari have not been validated by the automated tests. Quiet
  may fail entirely on some devices; do not compensate with excessive volume.
- Fixed conservative gains, no adaptive gain ladder or mixed-band ACK yet.
- No intermediate 12–16 kHz band; it may still be conspicuously audible.
- 128-byte Auto message limit remains. Retry is whole-message; fragment-level
  resume is planned for 0.7.1. An interrupted page reload loses deduplication.
- The transport is unauthenticated and unencrypted. CRC is not authentication.
- The old one-way Lab profiles are still deliberately audible and unchanged.

For the current 0.7.1 Auto interface and Fast ACK protocol, see [PEER-SESSION.md](PEER-SESSION.md). The instructions above describe earlier releases.
