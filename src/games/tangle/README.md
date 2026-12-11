# Tangle 1.0

Circular, monochrome, procedural. No server, new dependency, or legacy square engine.

- `engine/puzzle.mjs`: frozen T1 seed format and catalogue. `C` is a zero-based per-difficulty index; `G` is a 32-bit hexadecimal generation seed. Never reorder the T1 catalogue or change generation budgets without a new seed version. Generation failure never substitutes another board under the same seed.
- `engine/generate-puzzle.mjs`: constructive generation, fixed-budget suffix refinement, difficulty and fairness screening, strict Evil certification. The 478 bundled research boards include 22 Easy and 34 Medium checkpoints with provisional difficulty calibration, 218 Hard and 204 Evil. Legacy research Evil boards are not all strict-certified; the new generator requires strict certification for Evil.
- `engine/motion.mjs`: exact radial and circular arc geometry, followed by a straight escape ray. Collision distance is a conservative visual approximation; legality uses the dependency graph. Only one shot animates at a time.
- `client/puzzle-buffer.mjs`: one Worker, two ready boards, bounded 30s per attempt, two unsuccessful attempts per active round, instant catalogue fallback for Next. Explicit generated seed opening may require waiting. New puzzles are not persisted separately; the seed is deterministic.
- `client/session.mjs`: new T1 storage namespace. Old scores and unfinished rounds are intentionally not migrated.
- `client/viewport.mjs`: stable bounds, pointer-based pinch/pan and nearest-stroke hit detection. Double tap empty space at zoom to reset. Keyboard Enter/Space shoots the focused arrow.

Run `node --test src/games/tangle/tests/*.test.mjs` and `make verify` from the site checkout. Difficulty calibration and long-run mobile generator yield remain research questions. No legacy URLs or seed decoders.
