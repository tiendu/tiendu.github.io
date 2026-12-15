# TANK

A top-down arcade tank game inspired by Battle City, with original pixel art,
no external assets, and no additional npm dependencies. Public beta v0.10.0:
`/games/tank/`. Online play requires the Cloudflare Worker described below.

## Rules and controls

- Solo is one human. Online co-op is two to four humans, with one seat per
  device. There are no allied bots. Protect the allied HQ and keep at least
  one player with lives remaining. Friendly shells pass through teammates but
  can damage the allied HQ.
- Stages 1–5 have a finite enemy quota. Stages 6–10 are authored siege maps.
  Stages 11+ use seeded procedural layouts. Siege has one enemy HQ until Stage
  21, two until Stage 41, and three thereafter. Destroying an enemy HQ stops its
  own spawns; all enemy HQs must be destroyed to clear a siege stage.
- Use WASD/arrows and Space, a gamepad D-pad/left stick and A/right trigger, or
  the floating digital touch pad and independent red FIRE button. Touch anywhere
  on the pad to set its origin, drag at least 8 CSS pixels to move, and return
  within 5 pixels of the floating origin to stop. The origin follows long
  drags (28px travel limit); direction hysteresis prevents diagonal jitter.
  Release to finish the current cell. No analog movement or alternate touch layouts.
- Movement is one committed cell at a time, animated smoothly. At normal
  speed, four cells per second means 250 ms per cell. Release completes the
  current cell. A brief changed-direction tap queues one turn at the next
  center; the newest requested direction wins. Blocked turns stop rather than
  steering automatically. Both endpoints remain reserved during traversal.
- Mud slows traversal to 65%; ice permits one additional cell on release.
  Freeze pauses enemies immediately, even mid-cell, until thaw; their current
  reservations remain in place. Bullets use continuous physics with shared
  substeps and swept opposing-shell collision. Impacts on terrain/tanks/HQs
  take precedence within each small substep.
- Portrait places touch controls below the arena; landscape puts them on its
  sides. Sound, haptics and left-handed mode are stored locally. PAUSE stops
  solo; online MENU never stops the room. Blur, backgrounding, rotation and
  disconnect reset controls. Gameplay blocks browser pinch/editing gestures
  where possible; system-level iOS gestures may still interrupt a web game.
  Fullscreen or adding the page to the home screen is optional, where supported.
- The HUD always has a Games link. Leaving an active match requires confirmation.
  Game over shows the defeat reason, score and PLAY AGAIN (solo or online host;
  online guests wait for the host). Solo replay starts a fresh game, and online
  replay starts a new match in the same room.

## Arena and combat

The arena is 15 × 15 cells, drawn on a 480 × 480 pixel canvas. The first ten
layouts have about 24–30% non-plain terrain. Later seeded urban, forest, river,
frozen, fortress and open themes preserve their cover; the generator carves
necessary connections only when required. Spawn points and HQ approaches are
reachable without destroying steel. River layouts retain exactly two bridges.
Tanks reserve whole cells; the visual sprite is drawn at its original 32px
size, independently of the .34-cell collision half-width.

| Terrain | Tanks | Shells |
| --- | --- | --- |
| Brick | Blocked until all quadrants cleared | Light removes 1–2 quadrants; Striker/Twin clear the struck face; Titan clears the tile |
| Steel | Blocked until destroyed | Only Titan damages steel; three hits destroy one tile |
| Forest | Normal; conceals tanks from distant AI | Pass through |
| Water | Blocked | Pass through |
| Ice | One extra committed cell after release | Pass through |
| Mud | 65% speed | Pass through |
| Bridge | Normal | Pass through |

Brick uses four 16 × 16 quadrants. A shell must touch surviving masonry; shots
through cleared gaps pass normally. Brick hits do not pierce another tile.
The world stores damaged brick masks (`brickMasks`: TL=1, TR=2, BL=4, BR=8;
absent means intact) and damaged steel HP (`steelDamage`: absent means 3 HP).
Repair restores intact bricks except where a tank or its reservation blocks
placement. Restored walls get a visual highlight.

Forest hides tanks from AI beyond 2.5 cells until they fire (revealed for two
seconds). This is not invulnerability or network secrecy. Enemy roles remain
heuristic: basic tanks pressure the HQ or nearby humans, scouts seek flanks
and fall back to reachable targets, gunners look for cardinal firing lanes,
and heavies advance through brick cover. Routes account for occupied and
reserved cells and retry when blocked. A blocked spawn can try nearby free
cells away from humans; otherwise the server retries after a short delay.

### Tank upgrades and rewards

| Rank | Tank | Active shells | Brick impact | Steel |
| --- | --- | ---: | --- | --- |
| 0 | Light | 1 | 1–2 quadrants | No damage |
| 1 | Striker | 1 | Up to 2 adjacent quadrants | No damage |
| 2 | Twin | 2 | Up to 2 adjacent quadrants | No damage |
| 3 | Titan | 2 | Entire tile | Three hits per tile |

Twin alternates its muzzle positions; cannon rank is captured on firing.
All ranks share the physical collision footprint. Every tank has track
animation, recoil, transparent artwork, spawn effects and temporary cosmetic
wreckage. Frozen enemies, low allied HQ health, respawn countdowns, upgrades,
pickups and repair now have distinct visual or sound feedback. Reduced-motion
preferences disable or reduce decorative motion and haptics.

Power-ups: gold star (upgrade, or +200 points at maximum rank), green cross
(extra life, capped at nine), blue shield (8s), snowflake (freeze 6s), bomb
(destroy enemies), brick (repair allied HQ walls). Drops prefer reachable
terrain; in early solo stages, they favor nearby safe cells and remain for 25s.
The first opening-stage reward is an upgrade if a player is below maximum.

## Difficulty and progression

Solo starts with five lives, co-op with four per seat. Dying loses one upgrade
rank and respawns after 1.5s if the reserved spawn is clear. Stage clear restores
one life per seat up to its starting allowance and can revive eliminated
teammates. Solo HQ has three HP through Stage 3 and two thereafter; co-op has
two through Stage 5 and one thereafter.

| Stage | Solo quota | Active cap | Base interval | Basic / Scout / Gunner / Heavy |
| --- | ---: | ---: | ---: | --- |
| 1 | 12 | 2 | 4.5s | 100 / 0 / 0 / 0 |
| 2 | 14 | 2 | 4.2s | 85 / 15 / 0 / 0 |
| 3 | 16 | 3 | 4.0s | 70 / 20 / 10 / 0 |
| 4 | 18 | 3 | 3.8s | 60 / 20 / 15 / 5 |
| 5 | 20 | 3 | 3.6s | 50 / 20 / 20 / 10 |
| 6+ | Siege reward limit | Grows to 6 | Falls to 1.65s | Gradual composition changes |

Opening stages start with a three-second delay. After the first spawn, an
empty battlefield brings the next spawn forward to at most about 0.8s;
otherwise the existing interval and active cap apply. Each extra human adds
six enemies to the quota, one to the active cap, and modestly shortens intervals.
The roster remains fixed until a new match. The global cap is 10 before siege
pressure and 12 with pressure. Early solo power-ups drop every three kills;
other stages/rosters use the configured four- or five-kill interval.

Siege kills earn score and drop power-ups only up to the reward quota, so
camping cannot generate unlimited score or lives. Destroying an enemy HQ earns
1,000 points. There is no camping detection or reinforcement escalation in
elimination stages. In siege, pressure increases every 75s (solo) or 60s (co-op)
without enemy HQ damage, up to four tiers, and resets on a successful HQ hit.

| Tier | Solo interval | Co-op interval | Extra active slots (solo/co-op) |
| --- | ---: | ---: | ---: |
| 0 | 100% | 100% | 0 / 0 |
| 1 | 94% | 91.5% | 0 / 0 |
| 2 | 88% | 83% | 0 / 0 |
| 3 | 82% | 74.5% | 1 / 2 |
| 4 | 76% | 66% | 1 / 3 |

Pressure also shortens enemy firing cooldowns and shifts some basic tanks to
scouts/gunners. A player staying within 2.5 cells of an anchor for 35s solo or
25s co-op can become a preferred target; moving more than four cells clears
that flag. Co-op defenders within four cells of their HQ are exempt from
personal camping detection, not team pressure. No direct damage/score penalty.

The three-second stage result shows kills, HQs destroyed, lost/recovered lives,
time, completion bonus (up to 500) and total score. The bonus starts declining
at 75s for elimination or 60s for siege, reaching zero at 150s/120s respectively.
Solo pause stops simulation time. High scores use a world-versioned key so
scores under older maps and rules are preserved separately.

## Real-time networking

The authoritative server and local game share a 30 Hz simulation. The Worker
uses a bounded four-tick catch-up loop and targets 15 Hz snapshots. Network
version 1 negotiates compact ordered JSON deltas; periodic full snapshots
(every two seconds), stage changes and explicit resync recover the baseline.
Clients with the same world version but no delta support receive full snapshots.

Inputs are authenticated direction/fire commands, with 35 ms minimum change
interval, 65 ms heartbeat, 350 ms expiry and a 40 messages/s hard cap. The
client captures short keyboard/touch transitions in a bounded four-entry
queue (200 ms expiry), and the server consumes up to one queued transition per
simulation tick. A reset clears pending transitions, and stale/offline inputs
become neutral. The server acknowledges the first tick that consumed a sequence.
No client position, damage, pickup or score is trusted.

The client predicts only its own tank, using shared movement and up to 400 ms
of timestamped input history. Small reconciliation errors can blend for 80 ms
only within the same reserved segment and while the direction is held. Turns,
releases, larger errors, respawns and stage changes reconcile without blending.
Prediction stops after 500 ms without a snapshot. Firing provides immediate
local feedback when the cannon is ready, but shells and damage are authoritative.
Remote entities interpolate from received snapshots. NETWORK DEBUG shows measured
RTT, jitter, FPS, observed server/snapshot rates, inbound JSON KB/s and correction
count; these are not transport-overhead or Cloudflare billing measurements.

Room seats survive active-match disconnects. Offline lobby/game-over seats
are reclaimed after a 60s grace period when another admission or room-change
event occurs. The host may migrate to a connected member. Reconnect keys are
stored per tab; if everyone disconnects the simulation stops until rejoined.
Checkpoints are written about every two seconds, at room changes and game over.
A Worker restart may roll back to the last successful checkpoint. This is not
an exactly-once or rollback-combat protocol.

**World compatibility version 5** changes maps, buffering and combat. The Worker
returns older incompatible checkpoints to the lobby, retaining room codes and
reconnect identities; old clients must reload. Deploy frontend and Worker
together. No database or Durable Object binding migration is required.

## Code layout

- `core/world.mjs`: authoritative stage, spawn, rewards, lives and simulation
  orchestration. `movement.mjs`: reservations, traversal and prediction;
  `combat.mjs`: projectile advancement and damage; `enemies.mjs`: enemy routing;
  `maps.mjs`, `terrain.mjs`, `difficulty.mjs`, `tactics.mjs`: pure shared rules.
- `client/input.mjs`: input capture, gesture guards, input queue. `netplay.mjs`:
  prediction and diagnostics. `transport.mjs`: room wire helpers. `main.mjs`:
  game/UI lifecycle. `render.mjs`, `sprites.mjs`, `art.mjs`: cached canvas artwork.
- `server/session.mjs`: room admission and sequenced commands. `worker.mjs`:
  Cloudflare Durable Object and snapshot loop. `core/network.mjs`: JSON deltas.

## Local development and deployment

From the repository root:

```sh
npm ci
npm run test:tank
npm run dev
```

For online play, start the local Worker (Node 24 for multiplayer):

```sh
cd multiplayer
npm ci
npm run dev:tank -- --port 8787 --var ALLOWED_ORIGINS:http://localhost:4321
```

Start Astro in another terminal:

```sh
PUBLIC_TANK_BACKEND_URL=http://localhost:8787 npm run dev
```

Open `/games/tank/` on two devices or browser contexts, create a room and join
with its six-digit code. Run `npm run smoke:tank` in `multiplayer/` with the
local Worker running. For LAN testing, use `npm run dev:host` and configure
an accessible Worker address with the actual Astro origin in `ALLOWED_ORIGINS`.

The separate `TankLobby` / `TankRoom` bindings follow the shared room router
without changing other games' migrations. Keep the five-room cap while
measuring live CPU, active-duration, bandwidth and reconnect performance.

1. Set repository variable `TANK_BACKEND=cloudflare`.
2. Set `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets in the repository
   or `cloudflare-tank` environment.
3. Run the **TANK multiplayer backend** workflow, or `npm run deploy:tank` in
   `multiplayer/` with Wrangler authenticated.
4. Set `PUBLIC_TANK_BACKEND_URL` to the resulting HTTPS Worker origin.
5. Rebuild GitHub Pages. Solo and the public listing work without a backend URL;
   online room controls are disabled if it is missing.

## Checks

```sh
npm run test:tank
npm run check:games
npm run check:styles
npm run check:astro
npm run build
(cd multiplayer && npm run check:tank)
```

Tests cover map connectivity, stage progression, tank reservations, frozen
traversals, queued input, shell collisions, terrain and projectile damage,
scoring, lobby expiry, prediction, delta recovery and randomized multi-seat
invariants. Run the Worker smoke test with a local Worker, then play on physical
phones and desktops: touch + FIRE, short turns, replay, reconnect, host
migration and actual latency. Local tests do not establish live Cloudflare
performance or the behavior of system-level iOS gestures.
