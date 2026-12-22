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
particles drift down after feeding and during basal excretion; unconsumed
pellets and organic deposits persist on the substrate. Scavengers and
decomposition reduce the detritus pool, and cleaning clears solid deposits
and most sediment. Grazing cues reflect existing meals, not extra nutrient
or pollution charges. Clams continue to filter without moving. Away and
paused time use the same biological clock without running motion frames.
Residents
can die from age, hunger or poor water. A viable empty tank schedules fresh
arrivals after a short recovery interval rather than requiring a restart.

## Character artwork

All 13 species have original anatomical cross-sections, fin membranes,
and markings. Three growth stages change body size and tail proportions,
plus a tiny newborn form. A cached, deterministic 2.5D ASCII sculptor
samples elliptical body surfaces, directional light, translucent fin rays,
shell ribs/spirals, and species-specific color patterns. A printable ASCII
density ramp (`.,:;-+=*#%@`) and quantized material colors create apparent
volume, without images, Unicode blocks, or pixel rectangles. Fine glyphs
are approximately 2.3–2.7× denser horizontally and slightly tighter vertically
than the original coarse grid. A 4.8 CSS pixel minimum, a larger floor at low device
pixel ratios, heavier strokes, and night lighting preserve the character art.
Size, fin, and pattern genes alter the surface; tails, antennae, loach
undulation, and clam valves animate, and turning foreshortens swimmers.
Both layers share a single canvas and coordinate system. Creature selection,
school spacing, separation, foreground foliage and glass algae use the
displayed geometry. The geometry cache is bounded. No new dependencies,
controls, biological rules, timing, or save-schema changes.

## Aquascape artwork

Plants, hardscape and gravel now share the fine ASCII glyph grid. Ten plants
have distinct growth-dependent geometry: blade fans, curved ribbons, shaded
leaves and veins, compound fronds, clustered moss, surface pads, hanging
roots and lily flowers. Deterministic terrain sculpting creates fractured
stones, open cave entrances, tapered wood branches and irregular pebbles.
Bounded geometry caches keep the layout stable; the current gently bends
foliage, and plant vitality, algae and day/night light tint the materials.
Foreground plants preserve nearby fish glyphs. Food, waste and algae cues
retain their original ecological meaning and simulation coordinates.

## Living world rendering (v4.0)

The tank creation timestamp deterministically chooses one of five aquascape
profiles (island, valley, forest, driftwood or rock garden). New habitats
start around those centers, and autonomous plant and hardscape arrivals prefer
their clusters. Existing saved anchors, species and growth stay intact.
Epiphytes visually root onto the upper surface of nearby wood and rock.
Three interleaved depth bands, responsive creature sizes, differentiated
species proportions, translucent fin rays and smooth depth movement give the
tank perspective without replacing ASCII with images or a 3D engine.

The same continuous water light field produces sparse glyph light shafts,
surface reflections, quantized caustic shimmer, blue nighttime and warmer
twilight. Haze follows the existing water quality and glass film. Algae
patches, yellowing and thinning stressed leaves, organic litter, pearling
bubbles, shell remains and egg clusters visualize existing state. Cleaning
eases the visible haze toward its new level; it does not delay the real care
action. Creature movement suggests climbing, glass grazing, sheltering,
rummaging and floating-pad hovering, while feeding and existing real grazing
jobs always take priority. No new nutrient, oxygen or waste accounting is
performed by these visual effects.

Bounded caches retain shaded scenery marks, root anchors and fish palettes.
Water light and foliage deformation update on slower, independent cadences.
The controller separates motion and paint timing; high-cost frames
automatically thin minor background/bed marks and reduce paint frequency.
Fish silhouettes, touch targets, care and simulation clocks remain intact.
The user-facing v4.0 is a visual/gameplay presentation release, not a new
storage schema: v4.0 retained save schema 4 and its storage key.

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

`storage.mjs` now writes schema 5 under `aquarium-v5`. Schemas 1–4 migrate without
discarding resident names, layout, IDs, genes or prior events. Old age,
growth and breeding progress from schemas 1–3 are scaled to the shorter life cycle; old wall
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

## Natural selection (v5.0 / save schema 5)

The primary care loop remains Feed and Clean. There are 17 creature species
and 11 plant types; chili rasboras, hillstream loaches, dwarf crayfish,
ramshorn snails and marimo can arrive independently as the habitat matures.
They have their own original shaded printable-ASCII anatomy. Hillstream
loaches prefer oxygenated tanks with hardscape; ramshorn snails need natural
food, crayfish shelter and better water. No purchase or placement menu.

Microbial biomass grows with oxygen, detritus and available surfaces.
It modifies mineralization, with a modest oxygen cost. Biofilm grows from
the dissolved nutrient pool and returns organic material through decay.
Grazers consume a finite amount of biofilm as well as the existing algae,
detritus or suspended nutrient pools. Cleaning removes some film but leaves
most living microbes. Visible grazing marks and substrate patches are
presentation only. Plants compete for nutrients and light; the habitat's
carrying capacity falls slightly in poor conditions. Ramshorn reproduction
does not depend on a male/female pairing; it requires two compatible mature
healthy snails, room and food. Species-specific caps guard against crowding.

Inherited pace, metabolism and temperament supplement the existing cosmetic
genes. Mutations remain possible. Descendants remember their parent IDs;
the collapsed journal retains species/plant observations, first-seen dates,
births, deaths, highest generation, rare morphs, the oldest recorded resident,
and the 64 latest notable observations. Legacy saves cannot reconstruct past
unrecorded events: the journal starts with the residents present at migration.
Seasonal colors change every four tank days. Lily blossoms, oxygen stress,
algae blooms, mature biofilm, large hatchings, snail colonies and recovering
habitats reflect actual simulated conditions rather than random rewards.

Subtle seeded distant silhouettes sit behind the existing three-depth
aquascape. Sound is still optional; a single procedural looping water source
changes timbre and level with water quality, oxygen, time and feeding activity,
with stereo panning where supported. Ambient mode requests native fullscreen
where available and always offers the CSS fallback; sound and exit controls
fade after inactivity and return on movement, tap or keyboard focus.

The simulated clock has not changed (10 active minutes per day, 20× slower
away, at most one day of catch-up). Schema 5 reads schemas 1–4, preserves
the v4 localStorage keys and backups, and writes only the new v5 keys.
All new presentation effects are independent of the ecological clock.

## Perspective and scale (v5.1 / save schema 5)

The default view projects a wider habitat on smaller screens. Tap the
view label next to the resident count to cycle Normal, Wide and Close.
This changes creature and scenery geometry, not the canvas font size,
world coordinates, feeding points or ecological clock. All three views
show the whole tank. The optional viewing preference is stored separately
under `aquarium-view`; existing aquarium saves need no migration.

Species have artistic relative adult sizes, layered with growth, genetics
and a shallow depth projection. Tiny species retain a minimum sampled
silhouette (and therefore do not shrink indefinitely). Depth affects
size, color and overlap. Larger fish glide, schooling fish share a pace
and depth, fast swimmers dart, and some small residents make short hops.
Camera distance does not change motion footprints. Contact shadows darken
only existing substrate marks; fine food particles remain at their actual
simulation positions. Plants and hardscape retain their anchors.

## Living Waters (v5.2 / save schema 5)

Rendering and care remain independent. The renderer retains a snapshot of
both glyph grids, repaints dirty regions against a cached water gradient,
and falls back to a full repaint when most of the screen changes or clipping
is unavailable. Plant geometry, material colors and their slower swaying
poses have separate cache lifetimes. The original printable-ASCII geometry
is preserved; no image art or external assets are introduced.

A bounded, color-independent ASCII mask atlas rasterizes each character
once per font and device pixel ratio, then blends those masks into a reusable
opaque pixel buffer with the existing lighting colors. This avoids repeated
native text shaping and canvas uploads. When pixel buffers are unavailable
or the canvas exceeds the memory budget, grouped Canvas2D text drawing
remains available. Cache entries are invalidated on resize. Performance is
adaptive: target cadence is up to 30 frames/s on narrow screens and 60 on
desktop, with a slower idle ambient cadence and decorative density reduced
on sustained high paint costs. These are targets, not device guarantees.
Rendering stops when hidden. On return, the existing ecological clock
handles away time; movement does not replay hidden frames.

Normal camera footprints use a neutral pose and a spatial neighbor index.
Fins have a separate phase, turns have intermediate stages, slow swimmers
occasionally hover, and pellets sink at slightly different rates. Feeding
and cleaning get deterministic visual ripples and transient lifting flecks.
Floating vegetation drifts within a tiny bounded range; rooted plants remain
anchored and bend independently. These presentation effects never add food,
water quality, oxygen or nutrients to a save. Feed/Clean and save schema 5
are unchanged.


## Feeding & nutrient cycle (v5.3 / additive save schema 5)

The two care actions remain unchanged. Feed now has a four-active-second
cooldown; each press provides a moderate portion sized to the residents
(excluding filter feeders), capped at 24 pellets per press and 60 in the tank.
Small residents, juveniles and larger adults derive different satiety from
a pellet. A content animal stops pursuing food. Multiple portions can feed a
crowded hungry community; feeding a content tank still risks overfeeding.
A proportion of each portion sinks faster for substrate feeders; ordinary
swimmers can eat those pellets later if the bottom residents leave them.

At one simulated hour per 25 active seconds:
- Food sinks in roughly 8–22 seconds (heavy or ordinary); settled pellets
  remain edible. At 70 seconds, remnants start to decay; by 120 seconds
  they have completely dissolved. The decomposing fraction is charged to
  pollution and detritus only once. Scavengers may eat partially spoiled
  food, receiving only its remaining nutritional value.
- Digestion releases a visible organic deposit about 16–33 seconds after a
  meal. Basal excretion continues even without a manual feeding. Brown
  waste sinks, settles and fades into diffuse sediment over about 200
  seconds. Microbial decomposition and settled-deposit grazing reduce the
  same accounted organic pool; expired visual marks never remove bulk mass.
- Food origin, age, remaining fraction, sinking type, delayed digestion and
  up to 96 physical deposit marks persist in the existing localStorage
  key. Reloading never restarts the food or waste timer. Old saves default
  missing fields safely; no schema/key bump is necessary. Clearing the
  tank removes leftover pellets and solid marks immediately; residual
  detritus, dissolved nutrients and gut contents are not reset to zero.
- The active simulation uses contact-based pellet intake. Reduced-motion,
  paused and away tanks receive abstract meals at chronological simulated
  hour boundaries while the pellets are still edible. Expiry never
  teleports a pellet into a fish. The away-clock slowdown and cap remain
  unchanged. Motion projects age and location from persisted data, and
  does not independently decay food or generate nutrient mass.

All timings and nutrition values are fictional game-balancing parameters.
