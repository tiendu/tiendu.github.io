# Tangle — unified engine (T3)

One physical engine, one offline factory, one production catalogue, four difficulty profiles. No legacy replay engines, generated-seed compatibility, worker or experimental mode. No new dependencies.

## Runtime

- `engine/physics.mjs` is the unchanged continuous swept-ink implementation. Shaft .105, head stroke .145, head length .38, wing half-span .15, neck .17; arc error <= .002. Strict margins: clear .20, blocked .08, static .08.
- `engine/geometry.mjs` and `profiles.mjs` define the four nested layouts (12/18/28/42 arrows). `certify.mjs` is the single shared admission boundary: valid nonoverlapping lattice paths, strict audit and acyclic dependencies, occupancy >=95%, per-ring >=85%, maximum empty arc <=15%, length CV <=.30, min/max .5–1.6 times mean, arcs >=60%. Practice intentionally uses six arrows and skips full-board packing gates.
- `data/catalog.mjs` starts with the 131 existing, certified production geometries, not a new difficulty claim. Runtime re-certifies each selected board. `client/catalog-selection.mjs` prefers unseen entries, avoids an immediate repeat, and then prefers a different family. No procedural search in the browser.
- Seeds are `T3-<EMHX>-C<8 hex digits>` only. Per-level catalogue indices are append-only from this release onward. Never reorder or overwrite existing entries. Older codes and R recipes are deliberately unsupported. The P2 penalty and UI, collision motion, tutorial, audio and mascot remain. New local storage keys: `tangle:t3:p2:session`, `tangle:t3:recent`. No migration; older local storage is ignored, not erased. New rounds still resume normally.

## Offline factory

`generator/factory.mjs` is the only generation entry point. It loads production data and the 424 non-Single-Thread research candidate records from v16/v22/v28 (not necessarily distinct), re-certifies and canonicalizes them. `bank.mjs` builds a unified, layout-aware index of directed pieces and layer × sector modules with footprint and external blocker witnesses. It assembles modules in core-to-outer slot order with exact matching footprints, preserving complete bridge paths. At closure it recomputes all dependencies rather than trusting saved ports. If assembly is unsuccessful, bounded mutation uses the same strict referee. The existing four difficulty screens run offline. `research/focus.mjs` and `information.mjs` provide anti-peeling and observation proxies; final candidates are ranked by trace effort, focus lower bound and queries. These are not human difficulty guarantees. `research/motifs.json` preserves observational corridor and antagonistic motifs as evidence, not certified generative rules.

```sh
node src/games/tangle/generator/factory.mjs evil 901 20 /tmp/tangle-candidates.json 120
# arguments: level, integer seed, attempts, output file, mutation budget per attempt
node --test src/games/tangle/tests/*.test.mjs
make verify
```

Output contains certified candidate geometries, ancestry, balance metrics and provisional difficulty scores. The factory never edits the production catalogue. Review candidates with blind human playtests before appending them to the appropriate production level; do not change old T3 indices. There is no forced unique-solution constraint. The current assembly is exact-footprint recombination, not a complete constraint-first solver from an empty lattice; the old experimental generators and their duplicate engines are not shipped. Full human calibration and stronger connector synthesis remain research, not production features.
