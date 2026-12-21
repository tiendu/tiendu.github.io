import test from "node:test";
import assert from "node:assert/strict";
import { createHabitat, restoreHabitat, advanceClock, feedHabitat, cleanHabitat, simTime, AWAY_MAX, ACTIVE_RATE } from "../habitat.mjs";
import { HOUR, DAY, LIMITS, SPECIES, LEGACY_TIMINGS } from "../species.mjs";
import { quality, pendingCount, createAquarium } from "../model.mjs";
import { loadAquarium, saveAquarium, V3_STORAGE_KEY, STORAGE_KEY } from "../storage.mjs";

const T = 1760000000000;
const step = (s, start, finish, action = () => {}) => {
  for (let sec = start + 5; sec <= finish; sec += 5) {
    advanceClock(s, T + sec * 1000, true);
    action(s, sec);
  }
};
function care(s, sec) {
  if (sec % 180 === 0) feedHabitat(s);
  if (sec % 30 === 0 && (quality(s) < 65 || s.ecology.glass > 40)) cleanHabitat(s);
}
const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test("a sparse starter advances one tank day in ten active minutes", () => {
  const s = createHabitat(T, 52);
  assert.equal(s.fish.length, 3);
  assert.equal(s.plants.length, 3);
  assert.equal(s.decor.length, 1);
  assert.equal(ACTIVE_RATE, 144);
  step(s, 0, 600, care);
  assert.equal(simTime(s), T + DAY);
  assert.equal(s.lastTick, T + DAY);
  assert.ok(s.fish.length > 3 && s.plants.length > 3);
});

test("offline time is 20× slower and a continuous absence is capped even across reloads", () => {
  const s = createHabitat(T, 52);
  advanceClock(s, T + 600_000, false);
  assert.equal(simTime(s), T + DAY / 20);
  advanceClock(s, T + 8 * HOUR, false);
  assert.equal(simTime(s), T + AWAY_MAX);
  const copy = restoreHabitat(JSON.parse(JSON.stringify(s)), T + 8 * HOUR);
  advanceClock(copy, T + 24 * HOUR, false);
  assert.equal(simTime(copy), T + AWAY_MAX);
  advanceClock(copy, T + 24 * HOUR + 5000, true);
  assert.equal(simTime(copy), T + AWAY_MAX + 5000 * ACTIVE_RATE);
  assert.equal(copy.habitat.awayUsed, 0);
});

test("habitat replay is deterministic across a serializable clock and full save round-trip", () => {
  const a = createHabitat(T, 52), b = createHabitat(T, 52);
  feedHabitat(a); feedHabitat(b);
  step(a, 0, 1800, care);
  step(b, 0, 600, care);
  const c = restoreHabitat(JSON.parse(JSON.stringify(b)), T + 600_000);
  assert.deepEqual(c, b);
  step(c, 600, 1800, care);
  assert.deepEqual(a, c);
});

test("v3 long-lived residents migrate without an offline aging shock", () => {
  const s = createAquarium(T, 7);
  s.version = 3;
  const original = s.fish[0], old = LEGACY_TIMINGS[original.species];
  original.name = "Blue";
  original.bornAt = T - old[1] * DAY / 2;
  original.growthHours = old[0] * 24 * 0.5;
  const storage = memory();
  storage.setItem(V3_STORAGE_KEY, JSON.stringify(s));
  const now = T + 7 * DAY, { state } = loadAquarium(storage, now);
  const f = state.fish[0], def = SPECIES[f.species];
  assert.equal(f.name, "Blue");
  assert.equal(f.id, original.id);
  assert.equal(f.bornAt, T - def.lifespanDays * DAY / 2);
  assert.equal(f.growthHours, def.matureDays * 24 * 0.5);
  assert.equal(state.fish.length, s.fish.length);
  assert.deepEqual(state.decor, s.decor);
  assert.equal(simTime(state), T);
  assert.equal(state.habitat.realAt, now);
  assert.ok(saveAquarium(storage, state, { now }));
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).version, 5);
  assert.equal(JSON.parse(storage.getItem(V3_STORAGE_KEY)).version, 3);
});

test("care develops a unique planted tank while neglect clouds it and causes losses", () => {
  const a = createHabitat(T, 52), b = createHabitat(T, 52), c = createHabitat(T, 25);
  feedHabitat(a); feedHabitat(c);
  step(a, 0, 900, care); step(b, 0, 900); step(c, 0, 900, care);
  assert.ok(a.fish.length >= 5 && a.plants.length >= 4 && a.decor.length >= 2);
  assert.notDeepEqual(a.fish.map(f => f.species), c.fish.map(f => f.species));
  step(a, 900, 3600, care); step(b, 900, 3600);
  assert.ok(a.fish.length >= 10 && a.stats.lost === 0 && quality(a) >= 60);
  assert.ok(b.stats.lost >= 3 && b.ecology.glass > 60 && quality(b) < 48);
  assert.ok(a.fish.length + pendingCount(a) <= LIMITS.fish);
});

test("cleaning a polluted empty tank restarts arrivals only after a recovery interval", () => {
  const s = createHabitat(T, 9);
  s.fish = []; s.broods = [];
  s.waste = 100; s.ecology.glass = 100; s.ecology.oxygen = 15;
  step(s, 0, 120);
  assert.equal(s.fish.length, 0);
  assert.equal(s.habitat.recoveryAt, null);
  assert.equal(cleanHabitat(s), true);
  assert.equal(cleanHabitat(s), false);
  step(s, 120, 480, (tank, sec) => { if (sec % 30 === 0 && quality(tank) < 65) cleanHabitat(tank); });
  assert.ok(s.fish.length > 0);
  assert.ok(quality(s) >= 58);
});

test("feed cooldown prevents rapid spam but repeated overeating fouls water; clean clears leftovers over time", () => {
  const s = createHabitat(T, 52);
  assert.ok(feedHabitat(s) > 0);
  assert.equal(feedHabitat(s), 0);
  step(s, 0, 240, (tank, sec) => { if (sec % 15 === 0) feedHabitat(tank); });
  assert.ok(s.waste > 7 && s.ecology.detritus > 5);
  const before = s.waste;
  assert.equal(cleanHabitat(s), true);
  assert.equal(s.food.length, 0);
  step(s, 240, 360);
  assert.ok(s.waste < before);
});
