# Tangle — Untangle

Tap a strand to slide it along the direction of its head. Angular motion follows the ring; radial motion follows a ray through the centre or off the board. Physical shaft length is preserved. External collision stops at the last safe checkpoint. Self-contact, a complete orbit, or escape removes a strand. Victory means every remaining shaft is one continuous circular arc, on a single radius and in a single direction. Straightened strands remain blockers until victory. Undo/restart are available; there is no penalty or automatic ring release during play.

## Presentation

`Game.astro` retains T3's layout, original `tangle.css`, `Mascot.astro`, camera/inspection, audio and kinetic effects. `untangle.css` adds only the new presentation needs; lattice dots have explicit `stroke: none`. The client has one authoritative transition engine (`engine/engine.mjs`). Motion frames are presentation, never a second legality test.

## Puzzles and seeds

`data/catalog.json` is the curated bootstrap for the constrained-opening policy. Earlier boards which failed the new admission gate are intentionally removed. Geometry and the ordered paths of retained IDs do not change. Every board must replay a complete winning witness with an actual straighten. All four levels require 100% initially tangled strands, no immediately available self-contact/orbit dissolution, and 70–90% lattice occupancy. The maximum fraction of initial taps that escape is 25/15/8/5% (Easy/Medium/Hard/Evil); the same cap applies to outward radial heads on the outermost layer. The escape-only closure may remove at most 45/35/25/20% respectively before a shift is required to make further progress. These thresholds use real engine transitions; occupancy is an aesthetic range, not a difficulty reward. The closure counts escapes only, not self-contact or orbit. Certificates include the opening profile. Bot labels remain provisional, not human-calibrated. Tutorial geometry is exempt. Gameplay, victory and movement rules are unchanged. Removed seed IDs and generated puzzles that fail the new policy are not migrated.

Unplayed puzzles are preferred (already validated boards first). When fewer than three unplayed alternatives remain, prefetch starts a bounded module worker. A pending same-level generation survives the victory animation, result screen and Next; Next awaits that same promise and its original deadline rather than restarting it. Changing difficulty, leaving the game, pausing or hiding the tab cancels the job. Explicit validation of an untrusted seed may also replace a job. There is one worker at a time, with an 18-second hard timeout and a 14.5-second cooperative search budget (individual synchronous solves can overrun the cooperative budget). Failed generation is normal: retry or explicitly replay. There is no automatic repeat and no promise of unlimited distinct puzzles.

Live proposals use direction-preserving cut slides, local rewiring, regional crossover and seed-free ring partitions. Local edits are biased towards multiple radial crossings, varied turn motifs and fewer outward exits, but these are soft preferences, not extra gameplay rules. Certified intermediate candidates can accumulate structural changes; inherited action journals are hints, not authority. A new board must pass the strict initial tangling, no initial dissolution, occupancy, count, constrained-opening and complete witness replay checks. Compare undirected lattice-edge Jaccard distance against every bootstrap board of that level and the latest 120 known portable seeds, minimizing over common rotations/reflections. A head reversal alone cannot pass. Live target/floor: Easy 10/10%, Medium 10/10%, Hard 8/5%, Evil 6/4.5%. The lower floor is only used for the best verified candidate after exhausting the search. Larger layouts have many more edges, and requiring 10% for every live result caused repeated timeouts. The offline catalogue keeps the 10% threshold. These are structural novelty measures, not human difficulty ratings or proof of independent families.

A new generated-cache namespace prevents older low-tangle or free-escape-heavy boards from reappearing in the pool. The cache holds at most 24 generated puzzles per level; the comparison window is bounded, not an unbounded history. Generated `U1-…` links contain the ordered node paths and witness (not a random seed requiring a particular generator version); import validates in a worker before play. Saved sessions use action journals. Old T3 seeds and rejected preview puzzles are not migrated.

## Development

```sh
node --test src/games/tangle/tests/*.test.mjs
node src/games/tangle/research/expand-cli.mjs --rounds=3 --attempts=120 --per-level=75 --output=/tmp/tangle-expansion
```

The offline factory also supports targeted structural exploration with the full 10% novelty gate:

```sh
node src/games/tangle/research/factory-cli.mjs --strategy=diverse --level=all --attempts=160 --budget=120 --beam=3 --output=/tmp/tangle-diverse.json
```

The report can be passed to `catalog-cli.mjs` as a candidate input. It may contain no new boards for some difficulties. Offline expansion uses the same admission gate. It does not overwrite production data. Review the report and run `make verify` before adopting a catalogue. Production bundles only the runtime and a separately loaded worker, not Node CLI modules. The solver is bounded; failure to find a witness does not prove unsolvability. The motion model is conservative at grazing contacts. No new package dependency.
