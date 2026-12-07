# Whisper 0.6.1 — persistent acoustic link

> For v0.7 band negotiation, gain policy and hardware testing, see [QUIET-LINK.md](QUIET-LINK.md). This document describes the original compatible-band design.

Patch base: `8051529953858dbf3ccc3726fa0b5379803f57aa` (v0.6.0).

**Experimental plaintext, no authentication. Device IDs are routing hints,
not proof of identity. Never use real secrets.** Keep volume comfortable.

## Usage

1. Deploy, reload both devices until both footers show 0.6.1. Auto 0.6.0 and
   0.6.1 cannot negotiate with each other; Lab waveforms are unchanged.
2. Start Receive once. It remains listening until Stop link, page close,
   audio failure, or the browser suspends capture. The latest text and count
   are displayed, not a persistent conversation history.
3. Send once: PROBE, CONFIG, DATA, ACK. Subsequent sends use DATA, ACK directly
   if the saved TX config is fresh. The sender opens/closes its microphone
   and audio context each send; the receiver remains open. No CLOSE packet.
4. Reload both devices, start Receive again, and send. The persisted device
   IDs allow warm DATA to be recognized without a prior in-memory session.
5. Reconfigure (Send mode): force PROBE/CONFIG only, no message transmitted.
   The next Send attempts the new config. Forget saved links removes all
   peer configurations on this browser, keeping its device ID.
6. To switch peers, Forget saved links on the sender first. Only one sender
   and one receiver should be active during discovery. Stop before swapping
   roles; the reverse direction must negotiate independently.

## Cache and failure policy

`localStorage` key `whisper-acoustic.link.v1`: schema, 64-bit random local
installation ID, preferred peer ID, up to eight peer records, each containing
last-seen time and optional outgoing configuration (tone mask, timing,
fallback mask, control path, calibration time, last successful use). The
browser never stores message text, credentials or encryption keys in this
cache. Storage failures degrade to in-memory operation and UI says so.
No backend. No storage guarantee in private browsing or across origins.

A 24-hour TTL is measured from actual calibration, not last use. A successful
fallback updates the preferred data configuration and observed ACK control
path without extending the calibration TTL. A warm send tries the cached
configuration twice (with alternate reply path) and then the conservative
fallback, at most three DATA attempts. Failure invalidates that TX config and
triggers up to three targeted PROBE attempts, then up to three DATA attempts.
The logical message ID is unchanged across retries and renegotiation. A cold
send starts at PROBE. A known peer remains the target even when its config
expires; forgetting the peer enables broadcast discovery. No ACK means
unconfirmed delivery, not proof the receiver did not receive the text.

Receiver decoding does not require a cached configuration: wire v2 includes
mask and timing in its protected physical header. The receiver accepts
addressed DATA and verifies CRC through the modem. It remembers the most
recent 256 `(source, message ID)` pairs and payloads in RAM for the active
listening run, re-ACKs identical duplicates and NACKs conflicting retries.
Dedup does not survive stopping/reloading the receiver, eviction or a new
manual Send (new ID). Cache does not persist payloads or replay IDs. There is
no authentication, concurrent peer discovery arbitration, multi-tab cache
synchronization or guarantee of exactly-once delivery across restarts.

## Auto envelope v2 (not a physical wire revision)

`57 41 02 TYPE MESSAGE_ID[8] SOURCE_ID[8] TARGET_ID[8] REPLY_PATH BODY...`

All IDs are 8-byte opaque values, rendered as lowercase hex in storage.
All-zero target is allowed only for broadcast PROBE. All other IDs must be
nonzero, and source != target. Reply path selects one of the three existing
control paths. Packet types retain their v0.6 numbers: 1 PROBE, 2 CONFIG,
3 DATA, 4 ACK, 5 NACK. CLOSE is removed. CONFIG body is mask/timing/fallback
mask; ACK is confidence/weak fraction (quantized bytes); DATA is 1–128 bytes.
PROBE and NACK have empty bodies. The sender only accepts responses matching
its message ID, destination, and the expected peer (or the first valid CONFIG
from discovery). The receiver chooses the CONFIG response path based on the
received PROBE and the ACK path based on DATA's reply-path field. Alternate
control paths are not an independently calibrated reverse data channel.

The PHY and nine legacy Lab profiles are unchanged; the old Auto transport
module remains for regression tests and shared timeout constants, not the new
UI. The larger addressed envelope costs 17 extra bytes per packet compared
to Auto v0.6, traded for persistent peer routing and safe retry correlation.

## Verification

    node --test tests/whisper-v0{3,4,5,6,61}.test.mjs

72 automated tests: 60 regression + 12 persistent-link tests. Covers cache
expiry, malformed and blocked storage, cache size, address validation, cold
and warm sends, reload, independent reverse TX, manual calibration and forget,
stale link recovery, lost ACK dedup across renegotiation, wrong peer rejection,
and cold/warm exchanges using real synthetic PCM with different gain/echo in
each direction. Actual Safari/microphone/audio routing and hardware throughput
remain untested in the creation environment. The 24-hour expiry and retry
policy are initial heuristics, not a measured channel coherence time.

For the current 0.7.1 Auto interface and Fast ACK protocol, see [PEER-SESSION.md](PEER-SESSION.md). The instructions above describe earlier releases.
