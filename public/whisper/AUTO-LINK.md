# Whisper 0.6.0 — adaptive acoustic link

> For v0.7 band negotiation, gain policy and hardware testing, see [QUIET-LINK.md](QUIET-LINK.md). This document describes the original compatible-band design.

Base repository: `tiendu/tiendu.github.io`, commit
`bd23efa0752d5d3330f1f68b0379a34226cc02f9`.

**Experimental plaintext. No authentication, encryption or protection against
forged packets. Never use with real secrets.** Keep speaker volume comfortable.

## Use

Deploy `public/whisper/` via the existing Astro build. Reload both devices until
both show 0.6.0 (the service worker caches the app). The main page defaults to
Auto; the original one-way UI is at `lab.html` (Advanced laboratory).

1. On one device, choose Receive, Start listening, and grant mic permission.
2. On the other, choose Send, enter a dummy message (1–128 UTF-8 bytes), and
   Transmit automatically. Grant mic permission on this device too.
3. Both speakers must be enabled. Keep both tabs foregrounded. They take turns
   transmitting; do not touch volume or move either device during a trial.
4. Confirm the sender says Delivery confirmed and the receiver shows the exact
   text. A CRC-valid data packet is displayed once; the receiver stays ready
   to re-ACK duplicate DATA until CLOSE or timeout. Stop link cancels locally.
5. Copy session diagnostics from both devices. This records state transitions,
   negotiated configuration, the receive-side probe training and final packet
   quality (not message contents). Report direction, device distance, volume
   and orientation separately. Test each direction independently.

Start at a comfortable volume and 20–50 cm, then 1 m and 2 m. Use the same
message and 20 attempts per condition. Record confirmed delivery count,
end-to-end elapsed time and which control/data attempts were required. Do not
raise volume to uncomfortable levels. There is no real hardware benchmark yet.

## Protocol

All traffic is acoustic, half-duplex. No backend or network signaling. Auto
uses a random 64-bit session ID and one logical data sequence per session
(implicit sequence 0). Multiple messages/fragmentation are future work.

    PROBE → CONFIG → DATA → ACK → CLOSE (best effort)

Control envelope: `57 41 01 TYPE SESSION_ID[8] BODY...`; types 1 PROBE, 2 CONFIG,
3 DATA, 4 ACK, 5 NACK, 6 CLOSE. PROBE/NACK/CLOSE have empty bodies. CONFIG body:
`primary tone mask, timing code, fallback two-tone mask`. ACK body: confidence
and weak-symbol fraction, each quantized to 0–255. DATA body: 1–128 bytes.
CRC-32 in the modem frame validates transmission errors, not sender identity.

The first bootstrap path is wire v1 `trained8`. If it does not yield CONFIG,
try two fixed wire v2 four-tone control masks (0x5c, then 0x66), both with 8 ms
active + 8 ms guard. CONFIG uses the latest PROBE path. Duplicate DATA can
receive ACK over alternate known control paths. A receiver accepts only these
fixed paths for control messages. There is no guarantee any bootstrap path
works under arbitrary channel fading, especially if the shared trained header
fails. A received CONFIG establishes the forward channel; the reverse path
is not independently optimized yet.

Wire v2 preserves the wire v1 training and header waveform. Six header bytes:
`57 48 02 MASK TIMING_LENGTH_HIGH LENGTH_LOW`, followed by CRC-32. MASK bits
0..7 select 1000,1500,...4500 Hz in ascending order. Exactly 2, 4 or 8 set bits
are valid. High five bits of byte 4 contain the timing code; low three bits
and byte 5 contain the payload length (maximum 1024 at physical layer).
Timing codes 0..3 are active/guard durations in ms: 4/2, 4/4, 4/8, 8/8.
The body is Hamming-FEC/interleaved MFSK, with padding on the final symbol
as in wire v1; CRC-32 covers the body bytes. Existing wire v0/v1 encoders
retain their waveform. Auto data uses v2; legacy Lab tests remain available.

The tuner scores received tone power, purity and tone-minus-residual dB.
These are relative measures, not calibrated SNR. It chooses eight tones if
all pass thresholds, four if at least four pass, otherwise the best pair.
A retry increases guard/timing and ultimately uses a negotiated two-tone
fallback. This is a deterministic heuristic, not continuous learning or
independent estimation of impulse response. A 2-tone fallback is not
necessarily better. The receiver checks DATA config against the negotiated
set and re-ACKs identical retries without displaying duplicates. It rejects
conflicting retries. PROBE and DATA have three attempts each, control reply
timeout is 14 s, initial receive 90 s, data wait 65 s and duplicate linger
75 s; receive has a bounded event count. The app reports unconfirmed delivery
if no matching ACK arrives, even if the peer might already have received it.
CLOSE loss does not undo an ACK-confirmed result. No simultaneous-send or
multi-peer collision resolution; one sender and one receiver per test.

## Tests

    node --test tests/whisper-v0{3,4,5,6}.test.mjs

60 tests passed in the creation environment: 45 old + 15 new, including
2/4/8-FSK wire v2 roundtrips, invalid frames, streaming at 44.1/48 kHz,
weak-tone selection, omitted unused training tones, binary control validation,
full protocol over independently distorted synthetic PCM, control-path fallback,
lost CONFIG/DATA/ACK, bounded failure, session mismatch and deduplication.

JavaScript syntax checks passed. Chromium local smoke test was attempted but
navigation was blocked by the environment (ERR_BLOCKED_BY_ADMINISTRATOR).
No real browser audio routing or iOS permission/half-duplex test was performed.
The 500 ms turnaround and timeout budgets are initial hypotheses. iOS may
change playback routing or capture gain when microphone is active. A working
one-way modem does not imply a working bidirectional channel. No hardware
success-rate or throughput claims are made. Python CLI is unchanged.

For v0.6.1 and the current Auto protocol, see [PERSISTENT-LINK.md](PERSISTENT-LINK.md). The v0.6.0 description above is historical.

For the current 0.7.1 Auto interface and Fast ACK protocol, see [PEER-SESSION.md](PEER-SESSION.md). The instructions above describe earlier releases.
