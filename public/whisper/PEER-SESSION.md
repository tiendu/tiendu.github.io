# Whisper 0.7.1 — Persistent peer session

Experimental plaintext protocol. Use dummy data only. Quiet is not necessarily
inaudible or harmless; keep volume low. No automatic power escalation.

## Quick start

1. Update both pages to 0.7.1; wait for the offline cache and keep both foregrounded.
2. If Quiet has not worked, explicitly enable **Allow audible fallback** on both
   pages before connecting. Permission is not persisted.
3. Press **Connect** on both devices. This opens one persistent AudioContext and
   microphone per page. Both listen. Press **Pair / verify peer** on either device
   (or send the first message, which initiates pairing automatically).
4. Once paired, send in either direction without switching modes. Messages are
   queued and acknowledged. Disconnect stops audio and retains the link cache.
5. If a message is Unconfirmed, Retry retains its transaction ID. The peer might
   already have received it. Reconnect both pages first if necessary.
6. Reconfigure forces new measurement; Forget saved links (while disconnected)
   removes saved peer configuration. A cached peer is pinned until forgotten.

## Protocol

Auto envelope v3 is deliberately distinct from 0.7.0. Ordinary physical frames
and Lab waveforms are unchanged. Both Auto peers need 0.7.1. Cold pairing is
PROBE → CONFIG → CONFIRM → full ACK. CONFIG training measures the reverse path;
CONFIRM communicates the reverse recommendation. Both devices save independent
TX and RX configurations (24h TTL, same band for both directions in this release).
A saved pair is not a live connection. Reconnect verifies it with HELLO → full ACK
before sending. Known compatible pairs bypass Quiet when audible permission is
present. Cold pairing tries one Quiet path when Compatible is allowed, then up
to three Compatible paths. Quiet-only mode retains three bootstrap attempts.

One scheduler owns the audio I/O. The idle listener can yield for outbound work
unless a header is already validated. Before transmission and retry, listen for
a randomized interval and service incoming control/data traffic. This is a
bounded contention mechanism, not collision-free MAC or simultaneous full-duplex.
The queue is capped at 16 waiting jobs. A failed delivery returns to listening.

## Fast acknowledgement

CHAT carries two bytes specifying the reverse ACK tone mask and timing, followed
by the message. The receiver sends a dedicated fixed-length frame: ordinary
band-specific sync chirp, guard, 8-byte token with Hamming(8,4) FEC, trailing
silence. The token is the first 64 bits of SHA-256 of the canonical CHAT envelope
(including addresses, ID, ACK config and content). Receiver and sender independently
compute it; sender accepts only an exact match to its pending transaction. There
is no separate CRC in this frame; the expected token is the integrity check.
This is **not authentication**, encryption, or resistance to intentional forgery.
Normal full packets still use CRC32 and Hamming FEC. No full header, training or
quality report is sent on Fast ACK. The detector uses chirp sync and bounded
clock/timing hypotheses, and is armed only when waiting for that token.

4-FSK uses measured four-tone subset and 4+4 ms symbols (Quiet doubles symbol
length); weak reverse links use the measured 2-tone fallback with 8+8 ms symbols.
Waveform lengths (excluding 500 ms turnaround and decode/scheduling time):

| Band | 4-FSK | 2-FSK |
|---|---:|---:|
| Compatible | 0.832 s | 2.368 s |
| Quiet | 1.344 s | 4.416 s |

If fast ACK is absent, a CHAT_FULL retry uses the same message ID and asks for a
normal addressed ACK. Repeated failure triggers bounded recalibration. Full
control frames during pairing and verification still carry the existing physical
header/training. Both bands retain existing low fixed gain; no audible emission
in Auto mode without explicit page-level permission.

## Storage and limitations

Only peer identity and channel metadata persist in localStorage. Chat history,
message bytes, pending retries and the bounded 256-ID deduplication table stay
in page RAM (including disconnect/reconnect, not reload). Duplicate suppression
is bounded, not exactly-once delivery across restarts. A partial packet is retried
whole; fragmentation/selective ACK/resume across reload are not implemented.
No live Safari/hardware validation is claimed. Synthetic PCM and strict simulated
half-duplex medium tests cover protocol logic; physical collisions/latency vary.

Run `node --test tests/whisper-v0{3,4,5,6,61,7,71}.test.mjs` from the repository root.
