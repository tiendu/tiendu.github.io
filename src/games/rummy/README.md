# Rummy

The same table engine runs locally and in the Rummy Durable Object. The browser
renders only the viewer's hand and public table state. No difficulty setting:
empty seats receive AI players with randomized profiles. The interface fits one
viewport on normal desktop and portrait mobile sizes; crowded melds scroll
inside the table and dialogs scroll independently. Very short windows fall back
to ordinary document flow.

## Results and sessions

First out wins. Other seats rank by remaining card count, then by remaining
points (Ace = 1, face cards = 10). Exact ties share competition rank (1, 2, 2,
4). A draw ranks all seats but awards no win. When the stock is empty at the end of a non-terminal turn, the engine automatically shuffles all discards except the top card before the next draw. Older saved tables are normalized before the next state is published. If the stock is empty and only one discard remains, the shared table automatically draws it before publishing the next turn. The player still chooses how to meld and discard; the auto-drawn card cannot be immediately returned. Existing rooms normalize on their next saved event. Three consecutive table rounds of forced draws without any hand reduction end the round as a draw; a successful meld or layoff resets the counter. The 240-turn cap remains a final safeguard. The authoritative
projection emits final hands only after the round ends. Session standings
include completed rounds, not the active round. Rematches retain the aggregate;
new rooms and new local tables reset it. AI display identities remain stable
by bot slot for a session, although profiles are sampled anew each round.

Smart sorting groups disjoint complete melds and then potential pairs, using
only the visible hand. It does not play a move or alter the game engine.
Select several tiles to extend a public meld in either direction; the client
orders the existing single-card lay operations. Suggest advises on the draw
source or previews up to twelve ranked legal turns (including discard-only
options), prioritizing immediate wins, hand reduction and then potential/risk.
Stage applies the batch and selects its proposed legal discard; Undo reverses
one batch. Draw, Discard or Finish is always an explicit decision, except for
mandatory draws already handled by the shared table engine.
Passive hints use only the local hand and public table, independent of sort mode.
The card inspector counts complete melds, direct additions and plausible outs,
not exact odds of drawing a card. Settings persist suggestions, passive hints
and animations independently on each device. Reduced motion is respected.
A staged batch cannot strand an illegally returnable drawn card.

Legal enumeration lives in `core/solver.mjs`, shared by AI and smart sorting.
The evaluated draw policy compares the visible discard against six deterministic
samples of plausible stock cards, taking hand potential and discard risk into
account. It uses the new policy at four-seat tables only; the old policy remains
at other seat counts because held-out improvement was not established there.
Run `node src/games/rummy/benchmarks/draw.mjs 200 10000` for the paired-seed
comparison. The advisor can use the evaluated policy with only public projection
information; it does not reveal or inspect private cards.

## Room lifecycle

A disconnected player keeps their seat until the round ends. An explicit Exit
removes room membership; their remaining turns are completed by AI on a short
timeout, without changing the current round's identities or cards. Host control
passes to an online member. Between rounds, a full room can reclaim an offline
non-host reservation. Returning members who missed a rematch watch until the
next round; rematch seat counts expand if necessary to include all online guests.
The client bounds connection and join waits and handles rejected reconnect keys.
Rooms expire after 60 continuous minutes without an authenticated human.
A reconnect cancels the idle countdown; no turn timer runs while everyone is offline.

## Verification and deployment

Run `npm run test:rummy` (or `node --test src/games/rummy/tests/*.test.mjs`) and
`make verify`. From `multiplayer/`, run `npm ci` and `npm run check:rummy`.
Deploy the Rummy Worker before rebuilding Pages. No new Durable Object binding,
migration, secret or repository variable is required for results/session stats.
Older stored tables without previous statistics remain readable. Older frontend
builds can ignore the additional projection fields. Reload clients after both
services are updated; the new frontend can show a basic result if an older
Worker has not yet supplied final hands.

## Sound

Settings contains the shared arcade sound toggle, off by default and saved per
device. Web Audio synthesizes short tile, turn and result cues; no audio assets
or network requests are required. Local staging plays immediately; completed
turns use accepted table revisions. Reconnect snapshots and repeated presence
broadcasts are silent. Muting and leaving cancel scheduled audio.

## Table awareness

Seat colors identify public contributions, not the owner of the entire meld.
A card's colored bottom edge persists until the end of the round; dashed edges
are local pending actions. The last completed move stays highlighted while the
next player draws or plays. Its strip shows melds, additions and discard with a
Show button to cycle through affected groups. Tap an opponent or Your hand to
outline that seat's public cards; tap again to clear. Counts of one or two cards
warn that an opponent is close to going out. New melds scroll into view only
when the player is not editing a draft, interacting with the table or resyncing.
Older snapshots recover attribution only from retained public history; unknown
contributors remain neutral. No new private card information is projected.
