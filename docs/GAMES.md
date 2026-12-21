# Browser games

- **RUMMY** — draw, meld, discard; local AI and online rooms for 2–6 seats.
- **SIX** — dice survival; local and online.
- **TANGLE** — circular single-player puzzle.
- **NUMBER** — pass-and-play number game with optional online rooms.
- **AQUARIUM** — a persistent single-player ASCII planted aquarium.

See [Rummy](RUMMY.md) for the card game rules and deployment. Retired games
Blackjack, Mines and Tank, their artwork and deployment files, and stale
Unfold infrastructure are preserved under `archived/games/` outside production.

Each game's source lives in `src/games/<name>/`; thin Astro routes live in
`src/pages/games/`. Shared hosting and transport utilities live under
`src/games/shared/`. Each game owns its protocol, game rules and private state
projection. Never broadcast raw card-game state, private hands or deck order.

## Checks

Run `make install` and `make verify` in the root. From `multiplayer/`, run
`npm ci`, `npm run check:number`, `npm run check:six` and `npm run check:rummy`.

## Deployment compatibility

`multiplayer/` owns the Node/Wrangler deployment wrappers. Do not casually
rename Worker entrypoints, Durable Object classes, namespaces, or migration tags
in a deployed service.

In particular, `multiplayer/wrangler.number.jsonc` still contains the historic
`v3` migration for `ChickenRoom`. The Chicken game has been removed, but the
migration remains part of the deployed Worker's history. Removing that class or
namespace requires an explicit Cloudflare migration, not simply deleting a
configuration entry.

## Tangle

Tangle is a circular, single-player browser puzzle at `/games/tangle/`.
Tap a strand to shift, straighten and dissolve, or escape. The game uses one
physics engine, a curated catalogue of 160 puzzles (40 per difficulty), and a
bounded live generator. The seed contract, runtime, and maintenance workflow
are described in `src/games/tangle/README.md`.

## Aquarium

Aquarium at `/games/aquarium/` is a browser-local animated ASCII ecosystem.
Feed and Clean are the only primary care actions; creatures, vegetation and
hardscape arrive spontaneously. It features growth, schooling, breeding,
heritable traits, algae, oxygen, decomposition, recovery, day/night lighting,
sound, monochrome and ambient modes. One tank day takes ten active minutes;
offline simulation is slower and capped. It saves to localStorage, migrates
older tanks and supports automatic recovery and JSON backup/import. No server
or account dependency.
See [Aquarium implementation](../src/games/aquarium/README.md).
