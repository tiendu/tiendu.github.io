# Tangle / Pull RC 03

Release-candidate no-index route at `/tangle-lab/`. The Games card opens Pull RC; the original `/games/tangle/` remains available by its direct URL, with its engine, catalogue and saves untouched. No dependencies.

## Rules and controls

Drag either endpoint to adjacent empty dots (radial links only at matching angles, or adjacent ring nodes). Every atomic step adds a node at the leading end and retracts one from the other. Number of nodes stays constant, **not physical arc length**. Occupied nodes (including the trailing endpoint) cannot be entered. Distinct lattice edges do not cross. When a strand occupies a single ring it dissolves. There is no escape or self/orbit removal. The next legal nodes are marked during a pull; tap an endpoint and then a marked node to step if dragging is difficult. Tab to an endpoint, Enter to select it, arrow keys to move in an available direction. Pause stops the clock and obscures the board. retracing the current gesture reverses its steps. Undo restores the last completed pull, including any dissolved strand. Restart resets the board.

The game tracks both pulls and atomic steps, elapsed active time and undo count. Local browser storage saves the most recent board, up to 100 undo snapshots, seen catalogue boards and personal records; it pauses the timer while hidden and resumes on movement. Storage failures do not prevent playing. Next prefers unseen boards within the current difficulty. Share links use `?p=2-LEVEL-SEED` for v2 boards and `?p=3-LEVEL-SEED` for tightened v3 boards. v2 constructor and storage namespace are unchanged; old v2 shares and saves reconstruct their original board even if no longer listed in the catalogue. v1 lab seeds are not supported. Original Tangle saves are unaffected. Generate searches in a worker; it queues a ready puzzle without replacing the active board. Press Play generated to open it. Once the catalogue is exhausted, loading a board automatically starts one bounded search; Next uses a ready generated board if available. Switching boards cancels the pending search. Diversity checks include up to 12 recently opened non-catalogue layouts per level.

## Generator

Reverse construction inserts a straight arc into unused nodes and scrambles legal endpoint shifts. Interleaved moves of existing strands encourage cross-layer interaction. Longer strands on Hard/Evil, varied occupancy targets and shuffle lengths, and exact global-state loop removal reduce cosmetic repetition. All accepted boards are replayed with dissolve enabled. The constructor provides a solution, not necessarily a shortest solution.

Solo BFS keeps other strands fixed. A ring-capacity test first rejects impossible contiguous intervals; an exhaustive search can then prove `blocked`. `unknown` means budget exhaustion and is not evidence of impossibility. The bounded independent-clearing cascade repeatedly removes any strand found to be solo-clearable; it measures one class of strategies, not globally optimal difficulty. An exhausted cascade with any unknown remaining is inconclusive. `minClearLowerBound` bounds the number of atomic moves before the first dissolve based on the longest contiguous initial same-ring run. `openingStrands` is the number of strands touched by the certified witness before its first clear (an upper bound, not a proven minimum).

Catalogue: 160 boards (40 per level). Easy/Medium retain the v2 boards. Hard/Evil are selected from 2,900 additional deterministic construction attempts, with the v2 constructor preserved and a versioned `tighten` pass that optimizes ring congestion using reversible endpoint shifts. All 80 Hard/Evil boards satisfy **full opening coordination proof**: even granting each strand its own occupied nodes, keeping all other strands fixed leaves no contiguous ring interval long enough to hold it. Hence not one can dissolve by moving it alone, regardless of search budget or route. At least two distinct strands must move before the first dissolve. Hard additionally has a minimum single-strand clear lower bound of 2 atomic steps; Evil requires 3. These are necessary conditions, not proofs of a globally shortest solution or human difficulty. The conservative `coordinationCore` removes unknown/clearable strands optimistically; a nonempty residual core certifies that purely solo clearing cannot complete the board. For the strict opening, no optimistic removals are allowed. All boards remain within 48–86% occupancy, have connected contact graphs and meet v2 bounded-profile thresholds; new live Hard/Evil must satisfy the same proof gate. Diversity remains at least 18% undirected edge Jaccard distance under common rotations/reflections. Search budget exhaustion alone never qualifies a strict opening. Worker searches are time-limited, so difficult levels may return no result, especially on slow devices.

## Test and regenerate

```sh
node --test src/games/tangle/tests/pull-lab.test.mjs
node src/games/tangle/research/pull-rc-cli.mjs --level hard /tmp/pull-rc
node src/games/tangle/research/pull-rc-cli.mjs --level evil /tmp/pull-rc
node src/games/tangle/research/pull-rc-cli.mjs --merge /tmp/pull-rc
make verify
```

The two level jobs can run in parallel. The merge retains Easy/Medium and replaces Hard/Evil with up to 40 qualifying boards each. The archived v2 CLI is guarded by `PULL_ALLOW_V2_REBUILD=1` because it would otherwise overwrite the new catalogue. The new test is included in the existing `test:games` glob. Open `http://localhost:4321/tangle-lab/`. Full Astro build and real mobile Safari still require verification in the checkout. No new dependencies.
