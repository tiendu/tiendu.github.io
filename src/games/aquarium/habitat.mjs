// The world clock is deliberately separate from the browser's save clock.
// Core biological timestamps remain simulated milliseconds, never wall time.
import { DAY, HOUR, SPECIES, PLANTS, DECOR, LEGACY_TIMINGS, LIMITS } from "./species.mjs";
import { createAquarium, restoreAquarium, advance, clean, feed, random, record, addFish, addPlant, addDecor, carryingCapacity, pendingCount, quality, clamp } from "./model.mjs";

import { FEED_GAP } from "./nutrition.mjs";
import { observeVariant, noteJournal } from "./journal.mjs";
import { aquascapeLayout, layoutWeight } from "./layout.mjs";

export const ACTIVE_RATE = DAY / (10 * 60_000);
export const AWAY_RATE = ACTIVE_RATE / 20;
export const AWAY_MAX = DAY; // At most 10 active minutes per continuous absence.
const actionGap = 1.2 * HOUR; // 30 real seconds.
const PREREQUISITES = {
  guppy: 0, neon: 0, shrimp: 0.3, snail: 0.3, endler: 0.5,
  cory: 0.7, oto: 0.7, amano: 0.9, betta: 1, kuhli: 1.4,
  gourami: 2, clam: 2, angelfish: 2.5, chili: .5, ramshorn: .8, hillstream: 1.5, crayfish: 2.2,
};
const PLANT_AGE = { grass: 0, moss: 0, vallisneria: 0, duckweed: 0.25, frogbit: 0.4, anubias: 0.5, fern: 0.6, rotala: 1, ludwigia: 1.2, lily: 1.8, marimo: 1 };
const hoursAfter = (s, now, min, max) => now + Math.round(min + random(s) * (max - min)) * HOUR;

function initialHabitat(s, realAt, simAt) {
  return { realAt, simAt, awayUsed: 0, since: simAt, nextFishAt: hoursAfter(s, simAt, 5, 12),
    nextPlantAt: hoursAfter(s, simAt, 7, 16), nextDecorAt: hoursAfter(s, simAt, 17, 34),
    recoveryAt: null, lastCleanAt: simAt - 3 * HOUR, lastFeedAt: simAt - 3 * HOUR };
}

export function createHabitat(realNow = Date.now(), seed = Math.floor(Math.random() * 0x100000000)) {
  const s = createAquarium(realNow, seed, true);
  const layout = aquascapeLayout(s);
  const peaks = layout.peaks;
  s.decor[0].x = peaks[0];
  for (const [i,p] of s.plants.entries()) {
    const center = peaks[i % peaks.length];
    p.x = clamp(center + (i === 0 ? -.12 : i === 1 ? .09 : -.025) * (layout.flip ? -1 : 1), .08, .92);
  }
  s.habitat = initialHabitat(s, realNow, realNow);
  return s;
}

function choice(s, options) {
  const total = options.reduce((sum, option) => sum + option.weight, 0);
  let draw = random(s) * total;
  for (const option of options) {
    draw -= option.weight;
    if (draw < 0) return option.key;
  }
  return options.at(-1)?.key;
}

function arrival(s, now, recovering = false) {
  const age = (now - s.habitat.since) / DAY;
  const counts = Object.fromEntries(Object.keys(SPECIES).map(k => [k, s.fish.filter(f => f.species === k).length]));
  const available = Object.keys(SPECIES).filter(k => (recovering ? ["neon", "guppy", "shrimp"].includes(k) : age >= PREREQUISITES[k]) && counts[k] < (k==="crayfish"?3:5)
    && (k!=="hillstream"||s.ecology.oxygen>=61&&s.decor.some(d=>d.species==="rock"||d.species==="cave"))
    && (k!=="ramshorn"||s.ecology.biofilm+s.ecology.algae+s.ecology.detritus>=13)
    && (k!=="crayfish"||quality(s)>=74&&s.decor.length>=2));
  if (!available.length) return false;
  const grazers = s.fish.filter(f => SPECIES[f.species].cleaner).length;
  const options = available.map(key => {
    const def = SPECIES[key];
    let weight = counts[key] ? 1.0 / (1 + counts[key] * 0.5) : 2;
    if (def.cleaner && s.ecology.algae > 12 && grazers < Math.max(1, s.fish.length / 3)) weight *= 3;
    if (def.school && counts[key] === 1) weight *= 2.5;
    if (def.load >= 1.4 && s.fish.length < 5) weight *= 0.5;
    if (!counts[key] && PREREQUISITES[key] >= 1.4) weight *= 0.65;
    if (!s.journal?.species[key])weight*=1.25;
    return { key, weight };
  });
  const species = choice(s, options);
  const fish = addFish(s, species, now);
  if (!fish) return false;
  // Arrivals are tiny residents with a little natural food in reserve.
  fish.hunger = 12 + Math.round(random(s) * 12);
  if (age >= 1 && random(s) < 0.055) {
    fish.rare = random(s) < 0.5 ? "golden" : "albino";
    fish.name = (fish.rare === "golden" ? "Golden " : "Albino ") + fish.name;
  }
  observeVariant(s,fish,now);
  s.events[0].message = (fish.rare ? fish.name : SPECIES[species].label) + " arrived in the tank.";
  return true;
}

function habitatPlant(s, now) {
  if (s.plants.length >= LIMITS.plants || quality(s) < 42) return;
  const age = (now - s.habitat.since) / DAY;
  const surface = s.plants.filter(p => PLANTS[p.species].layer === "surface").length;
  const options = Object.keys(PLANTS).filter(k => age >= PLANT_AGE[k] && (PLANTS[k].layer !== "surface" || surface < 5))
    .map(key => ({ key, weight: s.plants.some(p => p.species === key) ? 1 : s.journal?.plants[key] ? 2.5 : 4.5 }));
  const species = choice(s, options);
  if (!species) return;
  const def = PLANTS[species], same = s.plants.filter(p => PLANTS[p.species].layer === def.layer);
  // Moss and fern prefer nearby hardscape, stems avoid crowded foreground.
  const spots = Array.from({ length: 15 }, (_, i) => 0.08 + i * 0.06)
    .filter(x => !same.some(p => Math.abs(p.x - x) < (def.layer === "surface" ? 0.13 : 0.072)));
  if (!spots.length) return;
  const anchor = ["moss", "fern", "anubias", "marimo"].includes(species) && s.decor.length
    ? s.decor[Math.floor(random(s) * s.decor.length)].x : null;
  const layout = aquascapeLayout(s);
  const x = choice(s, spots.map(key => {
    const suitability = layoutWeight(layout,key,def.layer === "surface" ? "surface" : "plant");
    const near = anchor == null ? 1 : .25 + 3 * Math.exp(-(((key-anchor)/.16)**2) / 2);
    const cluster = same.some(p => Math.abs(p.x-key)<.17) ? 1.35 : 1;
    return { key, weight: suitability * near * cluster };
  }));
  if (addPlant(s, species, x, now, 0.35 + random(s) * 0.18)) s.events[0].message = def.label + " took root.";
}

function landscape(s, now) {
  if (s.decor.length >= 6) return; // Preserve open swimming space.
  const spots = [0.12, 0.27, 0.43, 0.58, 0.73, 0.88].filter(x => !s.decor.some(d => Math.abs(d.x - x) < 0.13));
  if (!spots.length) return;
  const layout = aquascapeLayout(s);
  const kind = choice(s, Object.keys(DECOR).map(key => ({ key, weight: (s.decor.some(d => d.species === key) ? 1 : 2) * (layout.name==="Rock garden"&&key==="rock"?2.5:layout.name==="Driftwood"&&key==="wood"?2.5:1) })));
  const x = choice(s, spots.map(key => ({key,weight:layoutWeight(layout,key,"decor")})));
  if (addDecor(s, kind, x, now)) record(s, DECOR[kind].label + " appeared in the landscape.", now);
}

export function habitatHour(s, now) {
  const h = s.habitat;
  const viable = quality(s) >= 58 && s.ecology.oxygen >= 40;
  if (!s.fish.length && !s.broods.length) {
    if (!viable) h.recoveryAt = null;
    else {
      if (h.recoveryAt === null) h.recoveryAt = hoursAfter(s, now, 3, 6);
      if (now >= h.recoveryAt && arrival(s, now, true)) {
        noteJournal(s,"recovery","Life returned after the tank recovered.",now);
        h.recoveryAt = null;
        h.nextFishAt = hoursAfter(s, now, 5, 12);
      }
    }
  } else {
    h.recoveryAt = null;
    if (now >= h.nextFishAt) {
      h.nextFishAt = hoursAfter(s, now, 5, 12);
      const crowded = s.fish.length + pendingCount(s) >= carryingCapacity(s);
      const hunger = s.fish.reduce((sum, f) => sum + f.hunger, 0) / Math.max(1, s.fish.length);
      if (viable && !crowded && hunger < 78) arrival(s, now);
    }
  }
  if (now >= h.nextPlantAt) { h.nextPlantAt = hoursAfter(s, now, 7, 16); habitatPlant(s, now); }
  if (now >= h.nextDecorAt) { h.nextDecorAt = hoursAfter(s, now, 17, 34); landscape(s, now); }
}

// Call with explicit foreground/away state; split large absence into no more
// than one simulated day even when browser timer callbacks keep firing.
export function advanceClock(s, realNow = Date.now(), active = true, onMeal = null, animateFeeding = false) {
  const h = s.habitat;
  if (!h || !Number.isFinite(realNow) || realNow <= h.realAt) return 0;
  const elapsed = realNow - h.realAt;
  // A suspended browser can resume without a visibilitychange. Treat a gap
  // over 30 seconds as absence instead of fast-forwarding a ruined tank.
  const foreground = active && elapsed <= 30_000;
  if (foreground) h.awayUsed = 0;
  const delta = foreground ? elapsed * ACTIVE_RATE : Math.min(elapsed * AWAY_RATE, Math.max(0, AWAY_MAX - h.awayUsed));
  if (!foreground) h.awayUsed += delta;
  h.realAt = realNow;
  h.simAt += delta;
  return advance(s, h.simAt, habitatHour, foreground ? onMeal : null, foreground && animateFeeding);
}

export const simTime = s => s.habitat.simAt;
export const canClean = s => simTime(s) - s.habitat.lastCleanAt >= actionGap;
export const canFeed = s => s.fish.some(f => !SPECIES[f.species].filter) && s.food.length < LIMITS.food
  && simTime(s) - s.habitat.lastFeedAt >= FEED_GAP;
export function feedHabitat(s, x = 0.5) {
  if (!canFeed(s)) return 0;
  const count = feed(s, x, simTime(s));
  if (count) s.habitat.lastFeedAt = simTime(s);
  return count;
}
export function cleanHabitat(s) {
  if (!canClean(s)) return false;
  clean(s, simTime(s));
  s.habitat.lastCleanAt = simTime(s);
  return true;
}

// v1–v3 saves used wall time and much longer biological lifespans. Preserve
// proportions of age/growth/cooldown and hatch progress, not elapsed wall age.
function migrateLegacy(raw, now) {
  const migrated = structuredClone(raw);
  const anchor = Number.isFinite(raw.lastTick) ? Math.min(now, raw.lastTick) : now;
  migrated.createdAt = Math.min(anchor, Number.isFinite(raw.createdAt) ? raw.createdAt : anchor);
  migrated.lastTick = anchor;
  for (const f of Array.isArray(migrated.fish) ? migrated.fish : []) {
    const def = SPECIES[f?.species], old = LEGACY_TIMINGS[f?.species];
    if (!def || !old) continue;
    const age = Math.max(0, anchor - (Number.isFinite(f.bornAt) ? f.bornAt : anchor));
    f.bornAt = anchor - Math.min(def.lifespanDays * DAY * 0.95, age * def.lifespanDays / old[1]);
    if (Number.isFinite(f.growthHours)) f.growthHours = f.growthHours * def.matureDays / old[0];
    f.lastBredAt = anchor - Math.min(def.breedDays * DAY, Math.max(0, anchor - (f.lastBredAt ?? anchor)) * (old[2] ? def.breedDays / old[2] : 0));
  }
  for (const b of Array.isArray(migrated.broods) ? migrated.broods : []) {
    const def = SPECIES[b?.species], old = LEGACY_TIMINGS[b?.species];
    if (!def?.hatchHours || !old?.[3]) continue;
    const elapsed = clamp((anchor - (b.laidAt ?? anchor)) / (old[3] * HOUR));
    b.laidAt = anchor - elapsed * def.hatchHours * HOUR;
  }
  // Old saves keep remaining food, but no old wall-time debt.
  for (const p of Array.isArray(migrated.food) ? migrated.food : []) if (p) p.createdAt = anchor;
  return { migrated, anchor };
}

export function restoreHabitat(raw, realNow = Date.now()) {
  if (!raw || ![1, 2, 3, 4, 5].includes(raw.version)) return null;
  let s, h;
  if (raw.version < 4) {
    const { migrated, anchor } = migrateLegacy(raw, realNow);
    s = restoreAquarium(migrated, anchor);
    if (!s) return null;
    s.savedAt = clamp(Number.isFinite(raw.savedAt) ? raw.savedAt : anchor, 0, realNow);
    s.habitat = initialHabitat(s, realNow, anchor);
    record(s, "Your aquarium has entered a faster, living world.", anchor);
    return s;
  }
  // Also accept a model-only v4 snapshot, but real game saves have a clock.
  h = raw.habitat;
  const maxSim = 8.64e15 - 365 * DAY;
  const sim = h && Number.isFinite(h.simAt) ? clamp(h.simAt, 0, maxSim) : clamp(raw.lastTick, 0, maxSim);
  s = restoreAquarium(raw, sim);
  if (!s) return null;
  s.savedAt = clamp(Number.isFinite(raw.savedAt) ? raw.savedAt : realNow, 0, realNow);
  if (!h) { s.habitat = initialHabitat(s, realNow, sim); return s; }
  const time = (value, fallback, low, high) => clamp(Number.isFinite(value) ? value : fallback, low, high);
  s.habitat = {
    simAt: sim, realAt: time(h.realAt, realNow, 0, realNow), awayUsed: time(h.awayUsed, 0, 0, AWAY_MAX),
    since: time(h.since, sim, s.createdAt, sim),
    nextFishAt: time(h.nextFishAt, sim + 5 * HOUR, sim - DAY, sim + 12 * HOUR),
    nextPlantAt: time(h.nextPlantAt, sim + 7 * HOUR, sim - DAY, sim + 16 * HOUR),
    nextDecorAt: time(h.nextDecorAt, sim + 17 * HOUR, sim - DAY, sim + 34 * HOUR),
    recoveryAt: h.recoveryAt === null || !Number.isFinite(h.recoveryAt) ? null : time(h.recoveryAt, sim + 3 * HOUR, sim - DAY, sim + 6 * HOUR),
    lastCleanAt: time(h.lastCleanAt, sim - 3 * HOUR, 0, sim),
    lastFeedAt: time(h.lastFeedAt, sim - 3 * HOUR, 0, sim),
  };
  return s;
}
