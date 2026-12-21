# Aquarium

A persistent single-player planted aquarium at `/games/aquarium/`.
No new dependencies, service, Worker or account. This is a fictional game
ecosystem, **not** guidance on keeping real animals together.

## Care

- Feed pellets from the control bar. Hungry creatures seek food; unconsumed
  pellets become waste. More feeding is not always better.
- Add a juvenile of any of 13 creature species, inspect any resident,
  name it, or rehome it. The tank holds up to 30 creatures.
- Plant up to 20 plants from 10 types, trim and remove them, and position
  them along the substrate or water surface. Add up to 12 stones, caves and pieces
  of driftwood. Use the sliders or the Place/Move in Tank actions.
- Clean reduces accumulated waste, uneaten food, excess algae, sludge and
  dissolved nutrients without stripping all biofilm. Plants and algae compete
  for nutrients. Organic matter decomposes into nutrients, and mature plants
  shed some biomass back into the substrate. Shrimp and snails graze on
  available algae and detritus; ordinary fish still need pellet feeding.
  Overpopulation adds waste. Algal blooms and poor water harm health.
- Mature grass, Vallisneria, moss and floating plants can spread into nearby
  unoccupied space if water and nutrients allow. Trimming resets the plant's
  spread cooldown. Dense floating plants shade the water.
- Healthy, well-fed creatures gradually mature. Eligible species breed when
  mature opposite-sex pairs are healthy, have adequate water quality and room,
  and their breeding cooldown has elapsed. Eggs, carried eggs and livebearing
  gestation reserve capacity; eggs hatch and newborns become visibly larger.
  Offspring inherit a palette color,
  body size, pattern and fin shape independently with a small mutation chance.
  Body sizes also slightly change biomass and swimming speed.
- Health can recover or decline; creatures die from old age, sustained
  starvation or bad water. Remains slowly release organic matter and can be
  removed by cleaning. The journal records brood events, births and deaths.
- The aquarium starts at 10:00 and follows its own deterministic 24-hour
  clock. Dawn, daylight, dusk and night change lighting and biological growth;
  fish slow down after dark. Neon tetras and Endlers form shared schools and
  break away for food. Creatures have stable personalities and may hide,
  explore, court or chase (without combat damage). Clams remain stationary.
  A recirculating current moves plants, food and swimmers. Depth shading,
  foreground plants and light rays give the ASCII tank a layered appearance.
  Monochrome is a persisted display preference. Real visual motion runs
  separately from the hourly simulation.
- Ambient mode hides the controls, keeps the ecosystem running, and exits via
  the visible exit button or Escape. Pause Motion freezes animations only;
  reduced-motion preferences are honored.

## Storage and implementation

`species.mjs` defines numerical parameters and ASCII sprites; `model.mjs`
contains deterministic, serializable state transitions; `ecology.mjs`
handles the simplified nutrient cycle, `daylight.mjs` supplies the tank clock,
and `genetics.mjs` supplies inheritable traits. A small background nutrient
input models untracked minerals/microbes; the model is not a physically
closed aquarium simulation.

`storage.mjs` writes schema-3 saves under `aquarium-v3`. Existing
schema-1 and schema-2 saves are migrated with stable default traits, and the
old keys stay intact. JSON import accepts all three versions. A periodic
automatic snapshot (`aquarium-v3-backup`) is used to recover damaged
current saves; the damaged contents are preserved under
`aquarium-v3-damaged` when recovery is persisted. Future-version saves
are protected. Catch-up is bounded to 180 simulated days per absence:
if the absence is longer, excess time is suspended rather than arbitrarily
killing healthy descendants; the journal records this.
Expired food is settled during offline progression. A failing or invalid
save is reported, and corrupted or unknown-version data is not automatically
overwritten. The saved-tank panel gives explicit reset and JSON export/import.

`client/motion.mjs` handles shared school formations, individual steering,
resting, drifting food and swimming; `client/art.mjs` generates articulated
ASCII creatures, seeded rocks/driftwood and terrain contours;
`client/renderer.mjs` renders a colored ASCII glyph grid using Canvas 2D,
including algae deposits and daylight.
`client/app.mjs` owns DOM controls, animation scheduling, persistence,
accessibility, placement and import/export. Storage events synchronize tabs
on a best-effort basis; revision checks prevent stale tabs from overwriting known newer saves.
Simultaneous edits are not a transactional merge; the newer snapshot wins.
Animation and steering are capped at about 20 FPS on narrow screens and
30 FPS on desktop, skipped in hidden tabs, with bounded delta time and a
device-pixel-ratio cap. No new dependencies. The game is still controllable via standard HTML controls
if canvas is unavailable.

Run:

```sh
node --test src/games/aquarium/tests/*.test.mjs
npm run test:games
make verify
```

### Sound

Sound is off by default and uses the existing arcade audio toggle
(`tiendu-aquarium-sound`). Enable it to hear a locally synthesized, seamless
water loop and quiet feeding, cleaning, planting, adding and hatching cues.
The same toggle is available in full-screen Ambient mode. No recordings,
network requests or audio dependencies are required. Audio stops when muted
or hidden, and resumes when permitted by the browser. Existing saves are
unchanged; sound is a client preference.
