# Rummy

2–6 seats. One 52-card deck, Ace low, no jokers. 7 cards at 2–4 seats;
6 at 5–6 seats. Draw from stock or the top discard, stage any number of
valid sets/runs and layoffs, then discard (or finish with an empty hand).
The just-taken discard cannot be discarded immediately. Recycle the discard
pile except its top card when stock runs out. First empty hand wins;
240 completed turns without a winner is a draw.

Local play needs no backend; bots fill all empty seats. In online rooms the
host chooses the total seat count and all connected humans are seated, then
bots fill vacant seats. Each bot gets a random Aggressor, Defender or Balanced
profile with ±10% weight jitter. The tested v0.2 direct-probability policy is
used, not the experimental rollout. Bots never receive opponent private hands.
The UI shows the last eight completed turns, including public card exchanges.

## Run locally

From the root: `npm run test:rummy`, then `npm run dev` for local play.
For online rooms, use Node 24 and two terminals:

```sh
cd multiplayer
npm ci
npm run dev:rummy -- --port 8787 --var ALLOWED_ORIGINS:http://localhost:4321
```

```sh
PUBLIC_RUMMY_BACKEND_URL=http://localhost:8787 npm run dev
```

Open `/games/rummy/` on separate browser sessions. Create a room, join with
its six-digit code, choose the seat count and start. Reload to test reconnect.
The server completes a turn via AI after 30 seconds; bot turns have a 1.25s
presentation delay. Rooms expire after 60 continuous minutes without a connected human. New human joins during an
active match are rejected; existing seat keys can reconnect. No spectators in v1.

## Deploy

Run `npm run check:rummy` in `multiplayer` for unit tests and Wrangler dry run.
Use the existing `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets (or
`cloudflare-rummy` environment secrets). Set the GitHub repository variable
`RUMMY_BACKEND=cloudflare`, run the RUMMY multiplayer backend workflow, copy its
HTTPS Worker origin into `PUBLIC_RUMMY_BACKEND_URL`, and rerun Pages deployment.
The frontend has no deployment credentials. Missing backend URL disables online
creation/join; local play remains available. Worker cap: 20 rooms, 60-minute idle
lease, 10 creates / 120 connections per IP per minute. Use the dashboard to
verify CPU, request and alarm usage; this patch does not change billing plans.

## Archive

The archived sources are snapshots, not separately runnable distributions.
`archived/games/` preserves original relative paths, artwork, route source,
worker config and deployment files. Move files back and restore active scripts
and imports from the pre-archive commit to revive a game. Removing workflows
does not delete already deployed Cloudflare Workers; retire Mines/Tank manually
only after active users are finished and any needed state is retained.
