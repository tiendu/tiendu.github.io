# TANK

An original top-down arcade tank game inspired by Battle City. No external art,
ROM assets, game engine, or additional npm dependencies. The game is listed as
`draft: true` under `/games/` until playtested. Its direct route is `/games/tank/`.

## Rules

- Solo: one human and 0–3 optional AI teammates; no shared-device multiplayer.
  Online rooms require 2–4 humans, with optional bots in remaining seats.
- Stage 1–5: clear the finite enemy quota. Stage 6–10: destroy the enemy HQ.
- Stage 11 onward: seeded procedural maps; stage 21 adds a second enemy HQ,
  stage 41 adds a third. Enemy HQs continuously spawn enemies up to the global
  active cap. Destroying a HQ stops its own spawns; destroying all clears the stage.
- Protect the allied HQ and at least one tank with lives remaining. Friendly shots
  pass through teammates but can destroy the allied HQ. Lives and upgrades carry
  across stages; dying resets the cannon upgrade.
- Siege kills earn points and drop power-ups only up to the stage's initial
  elimination quota; each destroyed enemy HQ earns 1,000 points. Reinforcements
  continue afterward, so camping cannot generate unlimited score or lives.
- Maps are checked for connectivity; brick fortifications can be destroyed by
  any cannon. Steel requires the highest cannon upgrade.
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
5. Rebuild GitHub Pages. Remove `draft: true` from TANK only when ready to list it.

Without the public backend URL, solo mode remains functional and online controls
are disabled. Draft hides the index link, not the direct route.

## Real-time networking

The authoritative engine is shared between local and server play. A room runs
at 30 Hz, publishes complete snapshots at 10 Hz, and accepts direction/fire
inputs from authenticated seats at approximately 15 Hz (40 messages/s hard cap).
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
reconnect behavior on the real Worker before publishing. No Node server adapter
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
spawning, collision, projectiles, scoring, lives and room admission/input rules.
Manual smoke test: solo with 0–3 bots, touch and gamepad; then an
online 2–4 player match, host-only start, rejoin, host migration, stale inputs,
base destruction and game-over replay.
