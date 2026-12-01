# TANK

An original top-down arcade tank game inspired by Battle City. No external art,
ROM assets, game engine, or additional npm dependencies. TANK is listed publicly
under `/games/`. Its direct route is `/games/tank/`. This is the public beta
(v0.9.3); online availability depends on the Worker configuration.

## Rules

- Solo: exactly one human, no AI teammates or shared-device multiplayer.
  Online rooms require 2–4 connected humans; unused seats stay empty.
- Stage 1–5: clear the finite enemy quota. Stage 6–10: destroy the enemy HQ.
- Stage 11 onward: seeded procedural maps; stage 21 adds a second enemy HQ,
  stage 41 adds a third. Enemy HQs continuously spawn enemies up to the global
  active cap. Destroying a HQ stops its own spawns; destroying all clears the stage.
- Protect the allied HQ and at least one human tank with lives remaining.
  Friendly shots pass through teammates but can damage the allied HQ.
  Lives and upgrades carry across stages;
  dying loses one upgrade rank, rather than resetting the cannon. Clearing a
  stage restores one life per seat up to its starting allowance (and can revive
  an eliminated teammate).
- Siege kills earn points and drop power-ups only up to the stage's initial
  elimination quota; each destroyed enemy HQ earns 1,000 points. Reinforcements
  continue afterward, so camping cannot generate unlimited score or lives.
- Maps are checked for connectivity; brick fortifications can be destroyed by
  any cannon. Steel requires the highest cannon upgrade. See Terrain below.
- WASD or arrows + Space. One gamepad per device: D-pad or left stick +
  A / right trigger. Touch: drag the compact fixed joystick in four directions and hold FIRE independently.
  The joystick uses a radial 15% dead zone, direction hysteresis, and pointer
  capture. Release or return to center to stop. Optional touch vibration is
  best-effort; reduced-motion preference disables vibration and transitions.
- Portrait uses controls below the arena; landscape places them beside it.
  Fullscreen is optional where supported. Sound, vibration and left-handed mode
  are remembered locally; open PAUSE (solo) or MENU (online) to change them.
  Solo pauses on focus loss; online menus never pause the server. Inputs reset
  on blur, backgrounding, rotation, disconnect or opening the menu. A colored
  ring and YOU identify your tank. The next objective appears during the
  three-second stage transition. The connection indicator reports snapshot
  freshness (LIVE / SYNC DELAY / RECONNECTING / OFFLINE), not measured RTT.

## Terrain

| Terrain | Tanks | Shells |
| --- | --- | --- |
| Brick | Blocked by remaining masonry | Light removes 1–2 quadrants; Striker/Twin clear the struck face; Titan clears the tile |
| Steel | Blocked until destroyed | Only Titan damages steel; three hits destroy one tile |
| Forest | Normal movement; concealment from distant AI | Pass through |
| Water | Blocked | Pass through |
| Ice | Coasts briefly after release; turns respond immediately | Pass through |
| Mud | 65% movement speed | Pass through |
| Bridge | Normal movement across water | Pass through |

Brick tiles are split into four 16×16 sprite quadrants. A Light shell
removes the struck quadrant, or two along the middle seam, so a centered
tank can open a full tile in two hits. Striker and Twin shells remove the
struck face (up to two adjacent quadrants) even on off-center hits. A Titan
shell removes the entire brick tile on impact. A shell must touch surviving
masonry; shots through cleared gaps pass through normally. None pierce into
a second tile. Steel is intact, dented, critical, then destroyed after three
Titan hits; it remains fully solid until the last hit.
Missing chunks reveal the ordinary ground. A tank's collision box checks
all surviving quadrants; one half-tile gap alone is too narrow for a tank,
but shells can pass through it. HQ repair restores all four quadrants.

Opening stages introduce brick (1), steel (2), forest (3), water (4), ice
(5), bridge (7) and mud (8). From Stage 11, the seeded generator chooses
urban, forest, river, frozen, fortress or open terrain motifs. River maps
have two actual bridge crossings; all spawn points and base approaches
remain connected without destroying steel. The 15 × 15 maps use fewer obstacle
clusters and new spawn positions. Forest concealment and ice momentum are described below.

The shared world stores only damaged brick masks in `brickMasks`, keyed by
tile index (TL=1, TR=2, BL=4, BR=8; absent means intact), and remaining HP
for damaged steel in `steelDamage` (absent means three HP). Older checkpoints
without these fields remain readable. Completely destroyed tiles are empty,
and repair and stage changes clear stale masks/HP. The WebSocket message
protocol is unchanged, but deploy both the frontend and TANK Worker together
so that clients recognize the new tiles and damage state. Existing active
matches retain their map until the next stage; old high scores may not be
comparable because cover and maps have changed.

## Tank upgrades

| Rank | Tank | Weapon | Active shells | Brick impact | Steel |
| --- | --- | --- | ---: | --- | --- |
| 0 | Light | Short single cannon | 1 | 1–2 quadrants | No damage |
| 1 | Striker | Long single cannon with muzzle brake | 1 | Up to 2 adjacent quadrants | No damage |
| 2 | Twin | Alternating dual barrels | 2 | Up to 2 adjacent quadrants | No damage |
| 3 | Titan | Large single cannon, armoured casemate | 2 | Entire tile | Three hits per tile |

Each rank has its own transparent 32px sprite silhouette and the same
physical collision footprint. The Twin alternates actual muzzle positions
without changing the firing cooldown or projectile cap. Cannon rank is
captured when the projectile is fired, not at impact. Tank and HQ hit
points per projectile are unchanged. Recoil, projectile appearance, muzzle
flash, impact debris and synthesized weapon sounds provide upgrade feedback.
Enemy classes also have distinct silhouettes. Snapshot interpolation avoids
crossing solid terrain. No opaque tank background rectangle is drawn.

## Difficulty progression

Solo starts with five lives, online players with four.
Every stage resets the allied HQ to its stage-specific health: solo has three
HP through Stage 3 and two thereafter; co-op has two through Stage 5 and one
thereafter. Spawn protection is longer in the opening stages. The first enemy
appears after three seconds in Stages 1–5.

| Stage | Solo quota | Active enemies | Spawn interval | Basic / Scout / Gunner / Heavy |
| --- | ---: | ---: | ---: | --- |
| 1 | 12 | 2 | 4.5s | 100 / 0 / 0 / 0 |
| 2 | 14 | 2 | 4.2s | 85 / 15 / 0 / 0 |
| 3 | 16 | 3 | 4.0s | 70 / 20 / 10 / 0 |
| 4 | 18 | 3 | 3.8s | 60 / 20 / 15 / 5 |
| 5 | 20 | 3 | 3.6s | 50 / 20 / 20 / 10 |
| 6+ | Siege (quota is a reward limit) | Grows to 6 | Falls to 1.65s | Gradual composition changes |

The roster stays fixed throughout a run. Each extra human adds six enemies to
the quota and one to the concurrent cap. Spawn intervals shorten modestly with
larger teams. Enemy movement and firing become faster as stages increase, but
are bounded; siege pressure can shorten the interval by at most another 20%.
No time-based reinforcement acceleration occurs during elimination stages.

Early solo stages drop a power-up every three kills, and the first drop is a
guaranteed upgrade if a human is below maximum upgrade. Opening drops prefer
a reachable tile near a living human and stay available for 25 seconds. The
shared engine applies the same rules locally and on the Worker. Compatible
checkpoints retain their serialized quota and cap until the next stage.
The new rules change scoring opportunities and survival, so high scores from
earlier builds are not directly comparable.

## Local development

From repository root:

```sh
npm ci
npm run test:tank
npm run dev
```

For online play, start the Worker in one terminal (Node 24 for multiplayer):

```sh
cd multiplayer
npm ci
npm run dev:tank -- --port 8787 --var ALLOWED_ORIGINS:http://localhost:4321
```

Then start Astro in another terminal:

```sh
PUBLIC_TANK_BACKEND_URL=http://localhost:8787 npm run dev
```

Open `/games/tank/` in separate browser contexts or devices. Create a room,
share its six-digit code, join using another name, then start as the host.
While the local Worker is running, run `npm run smoke:tank` from `multiplayer/`
for a WebSocket integration check (it creates a real local room).
For LAN testing use `npm run dev:host` and configure the Worker to bind to an
accessible address, with the actual Astro origin in `ALLOWED_ORIGINS`.

## Deployment

The Worker follows the shared SIX/MINES/NUMBER room router and Durable Object
admission pattern. The separate `TankLobby` / `TankRoom` bindings do not modify
other games' deployed migration histories. Five simultaneous rooms are allowed
by default; the shared admission module controls room lifetime.

1. Set repository variable `TANK_BACKEND=cloudflare`.
2. Set `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets (repository
   or `cloudflare-tank` environment).
3. Run **TANK multiplayer backend** workflow, or `npm run deploy:tank` in
   `multiplayer/` with Wrangler authenticated.
4. Set `PUBLIC_TANK_BACKEND_URL` to the resulting HTTPS Worker origin.
5. Rebuild GitHub Pages. TANK is listed publicly; no draft flag is required.

Without the public backend URL, solo mode remains functional and online controls
are disabled. The public listing and solo gameplay do not require the Worker.

## Real-time networking

The authoritative engine is shared between local and server play. A room runs
at 30 Hz, publishes complete snapshots at 10 Hz, and accepts direction/fire
inputs from authenticated seats on direction/fire changes (35 ms minimum interval)
and every 65 ms as a heartbeat (40 messages/s hard cap).
No client-submitted positions, damage or scores are trusted. Inputs expire after
350 ms, preventing stuck movement after disconnection. Online clients interpolate
positions between snapshots but do not predict or rewind gameplay. Lobby joins
are limited to four people; mid-match new joins are rejected. The reconnect key
is stored per tab in session storage. A disconnected player remains in the match
with neutral input. If everyone leaves, the game stops advancing until rejoined.

Active matches keep a Durable Object alive; unlike turn-based games this can
consume active-duration and WebSocket quotas. The five-room cap is intentional.
Checkpoints are written about every two seconds, on room changes and at game over;
a Worker restart may roll back to the last successful checkpoint. This is not
an exactly-once multiplayer protocol. Measure latency, CPU, room costs and
reconnect behavior on the real Worker during the public beta. No Node server adapter
is included for TANK; local multiplayer uses Wrangler as the existing games do.

## Checks

```sh
npm run test:tank
npm run check:games
npm run check:styles
npm run check:astro
npm run build
cd multiplayer && npm run check:tank
```

The game tests cover deterministic layout generation, stage transitions, continuous
spawning, quadrant collision and projectile damage, bridge connectivity, mud,
scoring, lives and room admission/input rules.
Manual smoke test: solo with keyboard, touch and gamepad; then an
online 2–4 player match, host-only start, rejoin, host migration, stale inputs,
base destruction and game-over replay.

## Arcade polish and tactics

- Every tank has movement-driven track animation, brief materialization on spawn,
  and temporary, non-blocking wreckage on destruction. Heavy enemy damage is
  visible on its armour. HQs have distinct ally/enemy artwork, health and damage
  states, debris and smoke; spawn, pickup and weapon effects remain cosmetic.
  Impact shake and decorative motion are reduced when the browser requests it.
- Power-ups have six dedicated icons, distinct collection sounds and a remaining
  lifetime bar. The HUD displays the local shield and shared freeze timers.
- Forest hides tanks from AI targeting beyond 2.5 tiles until a shot reveals them
  for two seconds. This is concealment, not invulnerability or network secrecy:
  bullets still hit, and authoritative snapshots still include all positions.
  Ice coasts for up to 0.32 seconds after release; turning responds immediately.
  Mud leaves fading cosmetic tracks; water and bridges have clearer edges.
- Grunts pressure the HQ (opening-stage role variation is retained), scouts seek
  flank positions, gunners use clear cardinal firing lanes at range, and heavies
  advance through brick cover. These enemy roles are heuristic, not a guarantee
  of optimal routes or coordinated tactics. Allied tanks are all human-controlled.

### Anti-camping and stage results

Elimination (Stages 1–5) has no camping detector or reinforcement escalation.
In siege stages, every 75 seconds without enemy HQ damage in solo, or 60 seconds
in co-op, raises team reinforcement pressure one tier (maximum four). Every
successful hit on an enemy HQ resets the pressure timer and tier. No direct
health/life/score penalty, time limit, new spawn locations or unavoidable attacks.

| Tier | Solo spawn interval | Co-op spawn interval | Additional active slots (solo/co-op) |
| --- | ---: | ---: | ---: |
| 0 | 100% | 100% | 0 / 0 |
| 1 | 94% | 91.5% | 0 / 0 |
| 2 | 88% | 83% | 0 / 0 |
| 3 | 82% | 74.5% | 1 / 2 |
| 4 | 76% | 66% | 1 / 3 |

Enemy firing cooldowns also shorten gradually (at most 18% solo / 26% co-op);
scouts and gunners replace a bounded share of basic tanks starting at Tier 2.
The global active cap is 12 (10 before siege pressure). A team can lower pressure by making offensive
progress even if another member is defending the allied HQ.

A human lingering within 2.5 tiles of an anchor for 35 seconds solo or 25 seconds
co-op becomes a preferred target for eligible nearby/visible enemies. Moving more
than four tiles from that anchor clears the flag; short back-and-forth movement
is not enough. Co-op humans within four tiles of the allied HQ are exempt from
personal camping detection; team pressure still applies. The HUD shows the
pressure tier and REPOSITION when the local player is flagged. No special enemy
spawns are introduced, and siege reward quotas still prevent unlimited farming.

A three-second stage summary reports kills, HQs destroyed, lives lost, elapsed
simulation time, team score and a once-only completion bonus of up to 500 points.
The bonus decreases after 75 seconds (elimination) or 60 seconds (siege), reaching
zero at 150 or 120 seconds respectively. It never deducts points. Solo pausing
stops the simulation clock. Existing high scores are not directly comparable.

The new state fields are additive and serialized by the existing room snapshots;
legacy checkpoints initialize missing progress/animation fields on their next
simulation tick or stage. Redeploy the frontend and Worker together. Test real
four-device gameplay, Worker CPU/duration, snapshot throughput and latency before
expanding room capacity; the local simulation tests do not establish Cloudflare performance.

## Compact arena (v0.9.1)

- A single 15 × 15 arena (225 tiles) serves solo and all online clients.
  The first ten maps are redesigned, later maps retain the six seeded themes,
  and siege stages still support up to three enemy HQs. River maps retain two
  bridge crossings. The first human spawns closer to the allied HQ.
- Human movement is strictly cardinal. There is no lane centering, buffered
  turn, corner assistance, or continuation of the previous heading when a
  requested turn is blocked. The tank stops at the obstacle and faces the
  requested direction; manually align with a narrow opening to enter it.
  Enemy AI retains grid-navigation centering; mud and intentional ice coast remain.
- Solo and online rendering interpolate tank positions and surviving projectiles;
  tank interpolation checks terrain and uses cardinal legs. Solo physics and
  Worker physics stay at 30 Hz. Online sends changed controls promptly with a
  rate limit and refreshes held commands every 65 ms. See Real-time networking.
- Normal player speed is 3 tiles/s. Enemy speeds are 88% of the previous tuning,
  cooldowns 112%, late solo cap six, all-roster cap ten, pressure cap twelve.
  Opening quotas, enemy composition and life recovery are unchanged.
- Mobile uses a compact unified HUD (including HQ health and pause), square
  edge-to-edge arena where space permits, and larger independent touch targets.
  Settings and leave controls are visible when the local menu is opened.
- The world compatibility version (currently 3) is required in WebSocket
  joins and state snapshots. The Worker returns incompatible checkpoints to the
  lobby, preserving codes, host and reconnect identities while incrementing
  the round. Clients with an old build must reload; deploy both frontend and
  Worker together. No database or Durable Object binding migration is required.
  Old high scores remain in storage under their existing versioned keys.

Run root checks/build and the multiplayer Worker checks before deployment.
Keep the five-room cap while testing real devices and observing Cloudflare usage.

## Real-time networking (v0.9.2)

- Network version 1 is negotiated separately from world compatibility. Clients
  with the current world version but without delta support receive full
  snapshots. Deploy the Worker and site together. No room storage migration is
  required.
- The server still owns every hit, projectile, pickup, score and collision.
  The local client predicts only its own tank movement, using shared collision
  logic and at most 400ms of timestamped input history. Changed commands carry a
  sequence; the server acknowledges the first simulation tick that uses it.
  Only small same-axis errors blend over 90ms while moving in the same
  direction and if the correction path is clear. A direction change or release
  cancels blending; perpendicular or larger errors, respawns and stage changes
  snap to the reconciled state.
  Prediction stops after 500ms without a snapshot. A ready cannon gives local
  audiovisual feedback on the initial fire press; actual shells and damage
  always come from the server. Remote tanks remain interpolated.
- The Worker retains 30Hz simulation and targets 15Hz snapshots, with a four-tick
  bounded catch-up loop. JSON deltas omit unchanged room metadata, tiles and
  entity fields; periodic full snapshots (2s), stage changes and explicit
  resync recover the baseline. WebSocket remains reliable and ordered.
- Online HUD displays smoothed, measured application RTT. Enable NETWORK DEBUG
  in the local menu for jitter, FPS, observed server ticks and snapshots/sec,
  inbound JSON payload KB/s and prediction correction count. These exclude
  transport overhead and are not Cloudflare billing measurements.
- HUD roster DOM updates only when its displayed values change; static Canvas
  terrain/foliage is cached while water remains animated.
- Run `npm run test:tank`, `npm run check`, `npm run build`, then the Worker
  checks and `npm run smoke:tank` from `multiplayer/` with a local Worker.
  Keep the five-room cap until actual latency, usage and multi-device play
  have been measured. This release does not introduce binary transport or
  rollback combat; high latency can still delay damage and other players.

## Direct controls and human-only co-op (v0.9.3)

- Removed allied AI from the engine, UI, room start and difficulty rules. Enemy
  AI, all maps, tank upgrades, solo quotas and human-only co-op scaling remain.
  A legacy start request with a nonzero bot count is rejected.
- No automatic corner assistance for human tanks. Normal terrain stops on
  release; a blocked turn stops rather than continuing in the previous direction.
  Ice retains a short coast, integrated consistently across fractional prediction
  steps. Mud retains its existing speed multiplier.
- Touch hysteresis is narrower; physical D-pad directions take precedence over
  analog input, and active keyboard/touch directions take precedence over a
  gamepad. Local facing updates promptly between simulation ticks; prediction
  does not smoothly blend across axes or continue a correction after a direction
  change. Large authoritative corrections can still be visible.
- World compatibility version 3 requires a matching site and Worker. Existing
  version 2 matches (even human-only matches) return to the lobby on recovery,
  preserving room identities. Reload older clients. New solo scores use a fresh
  versioned key; old scores are not deleted.
- `npm run test:tank` includes blocked-turn, prediction, ice and human-only room
  regression tests. Live multiplayer and physical controls still need testing.

## In-game navigation

- The HUD keeps a Games link visible on desktop, mobile and fullscreen.
  Leaving an active solo game or an online room asks for confirmation; normal
  navigation from the main menu and completed solo games needs no confirmation.
  Modified link clicks still open another tab normally.
- PAUSE (solo) / MENU (online) contains Resume, solo-only Restart, sound,
  fullscreen where supported, handedness, haptics, network debug for online,
  and Tank Menu / Leave Room. Online menus do not pause the match. Confirmed
  departures use the existing room-leave message and socket cleanup; if the
  connection is lost, the server handles the disconnect normally.
- No game rules, network protocol, arena, or Worker deployment changes are
  required for this UI revision.
