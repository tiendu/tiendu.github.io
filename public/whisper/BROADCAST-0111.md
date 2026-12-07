# Whisper 0.11.1 — frequency-diverse, airtime-first broadcast

Base: `c6c34af0fd848e2b7604611c08f3644a58785c10` (0.11.0).
Update every device together and reload until `DISTRIBUTED / 01101` appears.
The service-worker build gate intentionally rejects old 01100 entry points.
Do not mix 0.11.0 and 0.11.1 sessions. 0.10.2 remains at broadcast-legacy.html.

## Design

- Common 18 kHz OOK bootstrap and bank-A training/robust header. DATA/REPAIR
  encode the bank in the high nibble of the protected k byte. A bank change
  adds 16 training symbols (448 ms) before the body. Body CRC32 and soft-cache
  identity ignore the bank and canonicalize REPAIR to DATA; the header CRC16
  still binds the transmitted bank. Same-profile combining only; normalized
  soft metrics, at most 3 observations, bounded cache as before.
- Banks A = 18000/18250/18500/18750, B = 18125/18375/18625/18875,
  C = 18000/18150/18300/18450 Hz. Bank C is limited to 28/21 ms symbols.
  No parallel bands, no full duplex, no extra volume. Common header remains
  vulnerable to bank-A fading; diversity addresses the body, not acquisition.
- Compact HAVE/WANT uses the complementary OOK pattern at the same frequency,
  the common training, and one 21 ms interleaved SECDED + CRC32 block with
  type, reporter, sequence, and control body. No DATA-only fields on air.
  Receiver validates the whole control before delivery. A third WANT uses
  the previous robust control waveform as fallback. No soft combining of
  mutable controls. Compact controls have no early protected RX reservation;
  the multiband energy detector still protects them on a best-effort basis.
- Auto starts robust A. Alternate banks on redundant frames even without
  feedback; bank/profile-specific directional DATA reports can promote a
  common qualified bank across observed reporters (>=4 observations,
  >=85% Balanced / >=95% Fast, mean corrections <=8; report TTL 300 s).
  Every fifth eligible redundant transmission can probe a faster profile;
  unknown channels stay conservative for speed. Missing reports discard
  stale positive evidence. Downgrade below 75% or strong correction burden;
  30 s speed promotion cooldown. Counts are acquired candidates, not PDR.
  REPAIR does not train the original sender's channel estimate. Manual
  override pins primary DATA profile/bank A; repair and control retain
  their own fixed robust/compact transmission rules.
- One proactive relay per received DATA message, randomized 10–20 s delay,
  one shard (systematic for k=1, parity otherwise), preserving origin.
  Overheard same-shard REPAIR suppresses redundant relay/repair. No relay
  of a message reconstructed from REPAIR alone. HAVE is coalesced and delayed
  (35–65 s, per-origin 60 s cooldown), not two announcements per reception.
  Fallback WANT requests are bounded to 3 transmissions and 150 s active
  recovery window, including a final response grace within that window.
  Replica retention is 600 s; late valid shards can still recover an expired
  message while cached. No global delivery or membership guarantee.
- Separate airtime credits: control starts 8 s, cap 12 s, earns 0.10 s/s;
  repair/relay starts 24 s, cap 24 s, earns 0.20 s/s. These are per-device
  leaky-bucket-style budgets, not an aggregate channel utilization guarantee.
  Requested repair and WANT may interrupt foreground after two frames;
  relay/HAVE wait for foreground to drain. Suppress duplicate requests and
  bound task queues. TX deferral consumes neither credit nor retry count.
- Carrier senses union of bank tones. Diversity mode uses median quiet floor,
  8x relative threshold, two marginal chunks or one strong chunk, 650 ms
  energy hold; validated RX reservations still override energy. Legacy
  broadcast retains its old carrier configuration. Hidden nodes and weak
  signals may still collide, and false busy behavior needs hardware testing.

## Airtime, excluding contention/backoff

| Frame | Old | New |
|---|---:|---:|
| WANT | 8.234 s | 5.994 s (compact) |
| HAVE | 9.130 s | 6.666 s (compact) |
| DATA 16-byte body, robust A | 9.802 s | 9.802 s |
| DATA 16-byte body, robust B/C | — | 10.250 s |

This is waveform duration, not measured delivery latency or goodput. Alternate
banks intentionally add calibration overhead. The aggregate control airtime
ratio below 15% remains a hardware benchmark target, not a guarantee.

## Test

`node --test --test-concurrency=1 tests/whisper-v0*.test.mjs`

For focused tests: `node --test tests/whisper-v0111.test.mjs`.

1. Reload all three devices. Keep Auto, 350 ms gap, the same safe volume and
   positions. Start all listeners before transmitting.
2. Send one short message per device, initially staggered. Then send three
   nearly simultaneous short messages. Finally test 25–40 byte messages.
3. Wait for foreground queues and active recovery to finish/expire. Export
   all three logs at approximately the same time. Enable failed PCM capture
   only if comfortable recording nearby audio; clips are exported explicitly.
4. Compare complete unique origin:seq sets, relay/repair outcomes, pending
   recovery states, bank/profile histograms, CRC and combining results,
   per-type committed airtime (distributed.airtime), actual tx-complete
   durations, and CPU scan timing. Do not count duplicate DATA or local TX
   complete as remote delivery. Compare against v0.11.0 at the same setup.

Diagnostics include bank, combinedBanks, relay-scheduled/suppressed/complete,
repair-scheduled/waiting/expired/exhausted, per-kind background counts and
separate credits. No message text or PCM in JSON. History remains RAM-only.

Synthetic PCM and protocol simulation cannot establish physical range,
frequency response, real receiver delivery, or aggregate control airtime.
