# Tangle — Untangle

Tap a strand to slide it along the direction of its head. Angular motion follows the ring; radial motion follows a ray through the centre or off the board. Physical shaft length is preserved. External collision stops at the last safe checkpoint. Self-contact, a complete orbit, or escape removes a strand. Victory means every remaining shaft is one continuous circular arc, on a single radius and in a single direction. Straightened strands remain blockers until victory. Undo/restart are available; there is no penalty or automatic ring release during play.

## Presentation

`Game.astro` retains T3's layout, original `tangle.css`, `Mascot.astro`, camera/inspection, audio and kinetic effects. `untangle.css` adds only the new presentation needs; lattice dots have explicit `stroke: none`. The client has one authoritative transition engine (`engine/engine.mjs`). Motion frames are presentation, never a second legality test.

## Puzzles and seeds

`data/catalog.json` is a small curated bootstrap. Every board has a replay certificate in `research/certificates.json`. The stricter shared admission gates in `research/live-quality.mjs` require initial tangled fractions of 60/70/80/80% (Easy/Medium/Hard/Evil), strand-count limits, 88/88/88/86% lattice occupancy and an actual straighten in a winning witness. The Evil occupancy floor is provisional. No claim that bot labels are human-calibrated. Earlier low-tangle catalogues are intentionally replaced.

Unplayed puzzles are preferred. When the local supply runs low, a bounded module worker attempts generation from certified parent boards, with multiple geometry edits and a shared replay check. The worker is cancelled on page hide/menu changes and timed out after 18 seconds. Failed generation is normal: retry or explicitly replay. There is no automatic repeat and no promise of unlimited distinct puzzles. The cache holds at most 24 generated puzzles per level; canonical symmetry exclusion covers the latest 120 known portable seeds, not an unbounded history. Generated `U1-…` links contain the ordered node paths and witness (not a random seed requiring a particular generator version); import validates in a worker before play. Saved sessions use action journals. Old T3 seeds and rejected preview puzzles are not migrated.

## Development

```sh
node --test src/games/tangle/tests/*.test.mjs
node src/games/tangle/research/expand-cli.mjs --rounds=3 --attempts=120 --per-level=40 --output=/tmp/tangle-expansion
```

Offline expansion uses the same admission gate. It does not overwrite production data. Review the report and run `make verify` before adopting a catalogue. Production bundles only the runtime and a separately loaded worker, not Node CLI modules. The solver is bounded; failure to find a witness does not prove unsolvability. The motion model is conservative at grazing contacts. No new package dependency.
