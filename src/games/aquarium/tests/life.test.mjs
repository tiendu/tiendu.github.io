import test from "node:test";
import assert from "node:assert/strict";
import { createAquarium, addFish, addPlant, addDecor, advance, feed, clean, releaseFish, pendingCount, restoreAquarium, eatFood } from "../model.mjs";
import { SPECIES, PLANTS, LIMITS, HOUR, DAY, isFry } from "../species.mjs";
import { STORAGE_KEY, PREVIOUS_STORAGE_KEY, BACKUP_STORAGE_KEY, BROKEN_STORAGE_KEY, loadAquarium, saveAquarium } from "../storage.mjs";
import { TankMotion } from "../client/motion.mjs";
import { currentAt } from "../client/flow.mjs";
import { fishArt, monochromeColor } from "../client/art.mjs";

import { decorScenery } from "../client/scenery.mjs";

const T = 1760000000000;
function blank(seed = 4) {
  const s = createAquarium(T, seed);
  s.fish = []; s.plants = []; s.decor = []; s.food = []; s.waste = 0;
  return s;
}
function pair(s, species) {
  const f = addFish(s, species, T), m = addFish(s, species, T);
  f.sex = "F"; m.sex = "M";
  for (const p of [f, m]) {
    p.growthHours = SPECIES[species].matureDays * 24;
    p.lastBredAt = T - 20 * DAY;
    p.hunger = 0;
  }
  return [f, m];
}
function memory() {
  const data = new Map();
  return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
}

test("egg incubation survives round-trip, parent loss and hatches into tiny newborns", () => {
  const s = blank();
  const [mother] = pair(s, "neon");
  advance(s, T + HOUR);
  assert.equal(s.broods[0].kind, "eggs");
  assert.equal(pendingCount(s), 2);
  const b = s.broods[0];
  assert.equal(b.hatchAt, T + (1 + SPECIES.neon.hatchHours) * HOUR);
  releaseFish(s, mother.id, T + HOUR);
  assert.equal(s.broods.length, 1);
  const copy = restoreAquarium(JSON.parse(JSON.stringify(s)), T + HOUR);
  assert.deepEqual(copy, s);
  advance(s, b.hatchAt - HOUR);
  assert.equal(s.stats.born, 0);
  advance(s, b.hatchAt);
  assert.equal(s.broods.length, 0);
  assert.equal(s.stats.born, 2);
  assert.ok(s.fish.filter(f => f.generation > 1).every(f => isFry(f, b.hatchAt)));
  advance(copy, b.hatchAt);
  assert.deepEqual(s, copy);
});

test("livebearing and carried broods cancel upon maternal removal", () => {
  for (const species of ["guppy", "shrimp"]) {
    const s = blank();
    const [mother] = pair(s, species);
    advance(s, T + HOUR);
    assert.equal(pendingCount(s), 2);
    releaseFish(s, mother.id, T + HOUR);
    assert.equal(pendingCount(s), 0);
    advance(s, T + 55 * HOUR);
    assert.equal(s.stats.born, 0);
  }
});

test("pending broods reserve space and malformed broods cannot overfill", () => {
  const s = blank();
  pair(s, "neon");
  advance(s, T + HOUR);
  while (addFish(s, "clam", T + HOUR));
  assert.equal(s.fish.length, LIMITS.fish - 2);
  const original = s.broods[0];
  s.broods.push({ ...original, id: s.nextId++, count: 50 });
  const restored = restoreAquarium(s, T + HOUR);
  assert.equal(pendingCount(restored), 2);
  assert.equal(addFish(restored, "neon", T + HOUR), null);
  advance(restored, original.hatchAt);
  assert.ok(restored.fish.length + pendingCount(restored) <= LIMITS.fish);
});

test("remains decompose gradually and can be cleaned", () => {
  const s = blank();
  const f = addFish(s, "clam", T);
  f.bornAt = T - SPECIES.clam.lifespanDays * DAY;
  advance(s, T + HOUR);
  assert.equal(s.carcasses.length, 1);
  const mass = s.carcasses[0].mass;
  advance(s, T + 2 * HOUR);
  assert.ok(s.carcasses[0].mass > 0 && s.carcasses[0].mass < mass);
  const copy = restoreAquarium(s, T + 2 * HOUR);
  assert.deepEqual(copy, s);
  clean(s, T + 2 * HOUR);
  assert.equal(s.carcasses.length, 0);
  advance(copy, T + 10 * DAY);
  assert.equal(copy.carcasses.length, 0);
});

test("v2 migration preserves names, genetics, layout, legacy key and stable personality", () => {
  const storage = memory(), v2 = createAquarium(T, 9);
  v2.version = 2;
  for (const key of ["broods", "carcasses", "revision", "savedAt", "monochrome"]) delete v2[key];
  for (const f of v2.fish) delete f.temperament;
  v2.fish[0].name = "Old friend";
  storage.setItem(PREVIOUS_STORAGE_KEY, JSON.stringify(v2));
  const { state } = loadAquarium(storage, T);
  assert.equal(state.version, 5);
  assert.equal(state.fish[0].name, "Old friend");
  assert.deepEqual(state.fish.map(({ temperament, bornAt, growthHours, lastBredAt, ...f }) => f), v2.fish.map(({ bornAt, growthHours, lastBredAt, ...f }) => f));
  assert.deepEqual(state.plants, v2.plants);
  assert.ok(saveAquarium(storage, state, { now: T }));
  assert.equal(storage.getItem(PREVIOUS_STORAGE_KEY), JSON.stringify(v2));
  assert.deepEqual(loadAquarium(storage, T).state, state);
});

test("backup rotation, damaged-save recovery, stale tabs and future version protection", () => {
  const storage = memory(), s = createAquarium(T, 11);
  assert.ok(saveAquarium(storage, s, { now: T }));
  const stale = structuredClone(s);
  s.fish[0].name = "New name";
  assert.ok(saveAquarium(storage, s, { now: T + 16 * 60_000 }));
  assert.equal(saveAquarium(storage, stale, { now: T + HOUR }), false);
  assert.equal(loadAquarium(storage, T + HOUR).state.fish[0].name, "New name");
  assert.ok(saveAquarium(storage, s, { now: T + HOUR }));
  const backup = JSON.parse(storage.getItem(BACKUP_STORAGE_KEY));
  assert.equal(backup.fish[0].name, "New name");
  storage.setItem(STORAGE_KEY, "{oops");
  const recovered = loadAquarium(storage, T + HOUR);
  assert.ok(recovered.recovered);
  assert.ok(saveAquarium(storage, recovered.state, { now: T + HOUR }));
  assert.equal(storage.getItem(BROKEN_STORAGE_KEY), "{oops");
  storage.setItem(STORAGE_KEY, JSON.stringify({ version: 99 }));
  assert.ok(loadAquarium(storage, T + HOUR).protectedSave);
  assert.equal(saveAquarium(storage, s, { now: T + HOUR }), false);
  assert.ok(saveAquarium(storage, createAquarium(T + HOUR), { replace: true, now: T + HOUR }));
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).version, 5);
});

test("current, new ASCII silhouettes, behavior and stationary clam remain bounded", () => {
  const s = blank();
  for (const species of Object.keys(SPECIES)) {
    const f = addFish(s, species, T);
    f.growthHours = SPECIES[species].matureDays * 24;
    f.temperament = 1;
  }
  for (const species of Object.keys(PLANTS)) addPlant(s, species, 0.5, T, 1);
  addDecor(s, "cave", 0.2, T);
  const motion = new TankMotion();
  motion.sync(s);
  const clam = s.fish.find(f => f.species === "clam");
  const x = motion.fish.get(clam.id).x;
  for (let i = 0; i < 600; i++) motion.step(s, 0.05, T);
  assert.equal(motion.fish.get(clam.id).x, x);
  assert.equal(motion.fish.get(clam.id).behavior, "Filtering");
  for (const f of s.fish) {
    const p = motion.fish.get(f.id);
    assert.ok(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 && p.z >= 0 && p.z <= 1);
    assert.ok(fishArt(f, p).lines.every(line => /^[ -~]+$/.test(line)));
  }
  assert.ok(Math.abs(currentAt(0.4, 0.8, 4).x) < 0.02);
  assert.ok(decorScenery({species:"cave",seed:.8},{sx:2.3,sy:2.6,aspect:1.65}).every(mark => /^[ -~]$/.test(mark.char)));
  assert.match(monochromeColor("#12abef"), /^#([0-9a-f]{2})\1\1$/);
});

test("180-day mixed community care replay keeps ecology, life counts and IDs bounded", () => {
  const s = createAquarium(T, 73);
  for (const kind of ["kuhli", "oto", "endler", "gourami", "amano", "clam"]) addFish(s, kind, T);
  for (const kind of ["fern", "ludwigia", "rotala", "lily"]) addPlant(s, kind, 0.5, T, 0.8);
  let maxPopulation = 0;
  for (let hour = 6; hour <= 180 * 24; hour += 6) {
    const now = T + hour * HOUR;
    advance(s, now);
    // A daily caretaker scatters a few meals, and cleans weekly.
    for (let meal = 0; meal < 3; meal++) {
      feed(s, 0.5, now);
      for (const pellet of [...s.food]) {
        const hungriest = s.fish.filter(f => f.hunger >= 7).sort((a,b) => b.hunger - a.hunger)[0];
        if (hungriest) eatFood(s, hungriest.id, pellet.id);
      }
    }
    if (hour % 24 === 0) clean(s, now);
    if (hour % (5 * 24) === 0 && s.fish.length < 8) addFish(s, "neon", now);
    maxPopulation = Math.max(maxPopulation, s.fish.length + pendingCount(s));
    const ids = [s.fish, s.plants, s.food, s.decor, s.broods, s.carcasses, s.deposits].flat().map(x => x.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(s.fish.length + pendingCount(s) <= LIMITS.fish);
    assert.ok(s.plants.length <= LIMITS.plants && s.carcasses.length <= LIMITS.carcasses);
    assert.ok([s.waste, ...Object.values(s.ecology)].every(n => Number.isFinite(n) && n >= 0 && n <= 100));
  }
  assert.ok(maxPopulation >= 10);
  assert.ok(s.stats.lost > 0);
  assert.ok(s.fish.length > 0);
});
