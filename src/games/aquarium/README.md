# Aquarium

A persistent, single-player living ASCII aquarium at `/games/aquarium/`.
No server, account, or new dependencies. A fictional simulation, **not** advice
on keeping real aquatic animals.

## Two things to do

- **Feed:** scatter pellets in the center or tap open water to feed at that
  position. Hungry residents gather to eat; excess food turns into waste.
- **Clean:** remove leftovers, debris, remains and some algae; a partial water
  change continues to improve the tank over the next simulated hours.
- Tap a creature (or use the Residents disclosure) to inspect health, hunger,
  age, traits and breeding state, or optionally name it. No buying, currencies,
  manual stocking or placement menus.

Life develops on its own. Start with three residents, three plants and one
rock. New species appear according to tank age, health, resident mix, and
available space; plants take root, mature and spread; rocks, caves and driftwood
appear in available substrate slots. Every seed produces a different ecosystem.
The simulation includes 13 creature types, ten plant types, day/night lighting,
schooling, genetic inheritance (including rare golden/albino variants), natural
grazing, floating plants, decomposition and animated currents. Mature plants
and grazing residents buffer pollution; sustained neglect grows a visible
green glass film, drops water quality and oxygen, and harms fish. Brown ASCII
particles drift down from residents and uneaten pellets; deposits accumulate
on the substrate in proportion to the existing detritus pool. Cleaning removes
falling particles and most sediment; grazers and decomposition also reduce
sediment. After a successful simulated meal, detritus eaters (shrimp, snails,
corydoras, kuhli loaches and Otocinclus) can seek nearby settled organic
particles or substrate deposits; algae grazers seek green patches. When
a resident reaches its target, the particle disappears and a small local
patch briefly clears. Pellet feeding takes priority for hungry fish. Clams
continue to filter dissolved nutrients without moving. The local patches are
visual cues to the hourly ecological accounting, not extra meals or a second
pollution calculation: they naturally fade, while the actual detritus and
algae pools remain persisted. Away and paused time use the same ecology
without animation. No save-format change or additional controls. Residents
can die from age, hunger or poor water. A viable empty tank schedules fresh
arrivals after a short recovery interval rather than requiring a restart.

## Time and persistence

While the tab is visible, one aquarium day takes ten real minutes. Typical
new residents arrive every 2–5 minutes when viable, new plants every 3–7 minutes,
and hardscape every 7–14 minutes. A hungry ordinary fish benefits from feeding
every few real minutes; maturity generally takes 15–30 minutes and lifespans
2–5 hours. These are game balance targets, not guarantees or real-world timings.
Away time advances at 1/20 foreground speed, capped at one simulated day per
continuous absence. Closing the tab overnight does not fast-forward months.
The separate simulated clock is used for all life events and lighting.

`habitat.mjs` owns the accelerated world clock, autonomous introductions,
recovery and care cooldowns. `model.mjs`, `ecology.mjs`, `species.mjs`,
`daylight.mjs` and `genetics.mjs` own deterministic, serializable life
transitions. The browser controller and canvas renderer keep animation separate
from biological time.

`storage.mjs` writes schema-4 under `aquarium-v4`. Schema 1–3 migrate without
discarding resident names, layout, IDs, genes or prior events. Old age,
growth and breeding progress are scaled to the shorter life cycle; old wall
time is not charged on the first migration. Legacy keys remain available.
Automatic backup and damaged-save protection are retained, along with JSON
import/export. Multi-tab synchronization is best-effort, not a transactional
merge. State is browser-local.

The collapsed settings include water measurements, monochrome, motion pause,
backup/import/reset. Motion pause freezes animation only. Ambient mode hides
care controls while life continues; Exit or Escape leaves it. Sound is muted
by default, using the existing local sound toggle and synthesized water
ambience. Feeding, cleaning, arrival and hatching cues follow successful
events. Sound stops while muted or hidden.

Run:

```sh
node --test src/games/aquarium/tests/*.test.mjs
npm run test:games
make verify
```
