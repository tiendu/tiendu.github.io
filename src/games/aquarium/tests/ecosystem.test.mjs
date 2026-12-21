import test from "node:test";
import assert from "node:assert/strict";
import { DAY, HOUR, LIMITS, SPECIES } from "../species.mjs";
import { aquariumLight } from "../daylight.mjs";
import { inheritGenes, stableGenes, normalizeGenes } from "../genetics.mjs";
import { applyEcology, initialEcology, grazeNaturally } from "../ecology.mjs";
import { createAquarium, restoreAquarium, advance, addFish, addPlant, trimPlant, feed, decayFood, clean, quality } from "../model.mjs";
import { loadAquarium, saveAquarium, STORAGE_KEY, LEGACY_STORAGE_KEY } from "../storage.mjs";
import { TankMotion } from "../client/motion.mjs";
import { fishArt } from "../client/art.mjs";
import { decorScenery } from "../client/scenery.mjs";

const T = 1760000000000;
const emptyTank = () => {
  const s = createAquarium(T, 5);
  s.fish = []; s.plants = []; s.decor = []; s.food = []; s.waste = 2;
  s.ecology = initialEcology(2);
  return s;
};

test("aquarium clock uses elapsed hours independent of timezone", () => {
  const s = { createdAt: T };
  assert.deepEqual(aquariumLight(s, T), { hour: 10, clock: "10:00", phase: "Day", level: 1 });
  assert.equal(aquariumLight(s, T + 9 * HOUR).phase, "Dusk");
  assert.equal(aquariumLight(s, T + 12 * HOUR).phase, "Night");
  assert.equal(aquariumLight(s, T + 20 * HOUR).phase, "Dawn");
  assert.deepEqual(aquariumLight(s, T + DAY), aquariumLight(s, T));
  assert.equal(aquariumLight(s, T - HOUR).clock, "09:00");
});

test("v1 aquarium saves migrate without losing creatures, names, IDs or layout", () => {
  const v1 = createAquarium(T, 27);
  v1.version = 1;
  for (const key of ["broods", "carcasses", "revision", "savedAt", "monochrome"]) delete v1[key];
  delete v1.ecology;
  delete v1.stats.sprouted;
  for (const fish of v1.fish) { delete fish.genes; delete fish.temperament; }
  for (const plant of v1.plants) delete plant.lastSpreadAt;
  v1.fish[0].name = "Blue";
  const migrated = restoreAquarium(v1, T);
  assert.equal(migrated.version, 5);
  assert.equal(migrated.seed, v1.seed);
  assert.equal(migrated.nextId, v1.nextId);
  assert.deepEqual(migrated.fish.map(({ genes, temperament, ...f }) => f), v1.fish);
  assert.deepEqual(migrated.plants.map(({ lastSpreadAt, ...p }) => p), v1.plants);
  assert.deepEqual(migrated.decor, v1.decor);
  assert.equal(migrated.fish[0].name, "Blue");
  assert.deepEqual(migrated.fish[0].genes, stableGenes(v1.fish[0].id));
  assert.deepEqual(restoreAquarium(JSON.parse(JSON.stringify(migrated)), T), migrated);
  const m = new Map([[LEGACY_STORAGE_KEY, JSON.stringify(v1)]]);
  const storage = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  const loaded = loadAquarium(storage, T);
  assert.equal(loaded.state.fish[0].name, "Blue");
  assert.ok(saveAquarium(storage, loaded.state));
  assert.equal(m.get(LEGACY_STORAGE_KEY), JSON.stringify(v1), "v1 key remains a backup");
  assert.equal(JSON.parse(m.get(STORAGE_KEY)).version, 5);
});

test("bad new ecosystem fields are clamped; invalid v4 without a backup is protected even when v1 exists", () => {
  const s = createAquarium(T, 6);
  s.ecology = { nutrients: 999, algae: -10, detritus: "bad" };
  s.fish[0].genes = { size: 8, fins: -9, pattern: null };
  const restored = restoreAquarium(s, T);
  assert.deepEqual(restored.ecology, { ...initialEcology(s.waste), nutrients: 100, algae: 0 });
  assert.equal(restored.fish[0].genes.size, 2);
  assert.equal(restored.fish[0].genes.fins, 0);
  assert.equal(restored.fish[0].genes.pattern, stableGenes(s.fish[0].id).pattern);
  const storage = { getItem: key => key === STORAGE_KEY ? "bad" : key === LEGACY_STORAGE_KEY ? JSON.stringify({ ...s, version: 1 }) : null };
  assert.equal(loadAquarium(storage, T).protectedSave, true);
});

test("each genetic trait is inherited independently, with bounded mutation", () => {
  const parents = [{ id: 1, genes: { pattern: 0, fins: 1, size: 2 } }, { id: 2, genes: { pattern: 2, fins: 0, size: 0 } }];
  const stream = [0.5, 0.1, 0.5, 0.9, 0.5, 0.1];
  assert.deepEqual(inheritGenes(() => stream.shift(), parents), { pattern: 0, fins: 0, size: 2 });
  const mutate = [0.01, 0.8, 0.02, 0.9, 0.03, 0.4];
  assert.deepEqual(inheritGenes(() => mutate.shift(), parents), { pattern: 2, fins: 2, size: 1 });
  const s = emptyTank();
  const f = addFish(s, "guppy", T);
  const m = addFish(s, "guppy", T);
  f.sex = "F"; m.sex = "M";
  for (const p of [f, m]) {
    p.genes = { pattern: 1, fins: 2, size: 0 };
    p.growthHours = SPECIES.guppy.matureDays * 24;
    p.lastBredAt = T - 9 * DAY;
    p.hunger = 0;
  }
  const copy = structuredClone(s);
  advance(s, T + HOUR);
  advance(copy, T + HOUR);
  assert.deepEqual(s, copy);
  assert.equal(s.stats.born, 0);
  assert.equal(s.broods[0].kind, "live");
  advance(s, T + 49 * HOUR);
  advance(copy, T + 49 * HOUR);
  assert.deepEqual(s, copy);
  assert.equal(s.stats.born, 2);
  assert.ok(s.fish.slice(2).every(baby => Object.values(normalizeGenes(baby.genes, baby.id)).every(n => n >= 0 && n <= 2)));
});

test("unused food becomes detritus and decomposes into nutrients; cleaning leaves some biofilm", () => {
  const s = emptyTank();
  addFish(s, "betta", T);
  feed(s, 0.5, T);
  const oldDetritus = s.ecology.detritus;
  decayFood(s, s.food[0].id);
  assert.ok(s.ecology.detritus > oldDetritus);
  s.ecology = { ...initialEcology(0), nutrients: 1, algae: 20, detritus: 80 };
  const before = s.ecology.nutrients;
  applyEcology(s, 0.12);
  assert.ok(s.ecology.nutrients > before);
  assert.ok(s.ecology.detritus < 80);
  const old = { ...s.ecology };
  clean(s, T);
  for (const key of ["nutrients", "algae", "detritus"]) {
    assert.ok(s.ecology[key] < old[key]);
    assert.ok(s.ecology[key] > 0);
  }
});

test("light grows algae, plants compete, and grazer consumption is finite", () => {
  const s = emptyTank();
  s.ecology = { ...initialEcology(0), nutrients: 60, algae: 25, detritus: 0 };
  const dark = structuredClone(s);
  applyEcology(s, 1);
  applyEcology(dark, 0.12);
  assert.ok(s.ecology.algae > dark.ecology.algae);
  const planted = structuredClone(s), unplanted = structuredClone(s);
  for (let i = 0; i < 8; i++) addPlant(planted, "moss", i / 10 + 0.1, T, 1);
  applyEcology(planted, 1);
  applyEcology(unplanted, 1);
  assert.ok(planted.ecology.nutrients < unplanted.ecology.nutrients);
  const shaded = structuredClone(s);
  for (let i = 0; i < 8; i++) addPlant(shaded, "frogbit", i / 10 + 0.1, T, 1);
  applyEcology(shaded, 1);
  assert.ok(shaded.ecology.algae < unplanted.ecology.algae);
  const shrimp = addFish(planted, "shrimp", T);
  shrimp.hunger = 50;
  planted.ecology.algae = 0.01;
  planted.ecology.biofilm = 0;
  planted.ecology.detritus = 0.01;
  const eaten = grazeNaturally(planted, shrimp);
  assert.ok(eaten > 0 && eaten <= 0.02 + 1e-9);
  assert.ok(planted.ecology.algae >= 0 && planted.ecology.detritus >= 0);
  const second = grazeNaturally(planted, shrimp);
  assert.ok(second <= eaten * 0.09 + 1e-9, "only recycled detritus remains");
  let total = eaten + second;
  for (let i = 0; i < 50; i++) total += grazeNaturally(planted, shrimp);
  assert.ok(total <= 0.02 / 0.91 + 1e-9, "grazing cannot create unlimited food");
});

test("a lightly stocked grazer tank can survive several days without pellets", () => {
  const s = emptyTank();
  s.ecology = { ...initialEcology(0), algae: 25, nutrients: 20, detritus: 5 };
  addFish(s, "snail", T);
  addFish(s, "shrimp", T);
  addPlant(s, "moss", 0.3, T, 0.9);
  addPlant(s, "grass", 0.7, T, 0.7);
  advance(s, T + 3 * DAY);
  assert.equal(s.fish.length, 2);
  assert.ok(s.fish.every(f => f.health > 80 && f.hunger < 65));
  assert.ok(quality(s) > 45, "grazers remain viable, although glass needs cleaning");
  assert.ok(s.plants.length >= 2);
});

test("tiny amounts of algae cannot make a starving grazer immortal", () => {
  const s = emptyTank();
  const f = addFish(s, "shrimp", T);
  f.hunger = 100;
  f.health = 2;
  s.ecology = { ...initialEcology(0), algae: 0.001, nutrients: 0, detritus: 0 };
  advance(s, T + 3 * HOUR);
  assert.equal(s.fish.length, 0);
  assert.match(s.events[0].message, /starvation/);
});

test("mature vegetation propagates into free space, honors cap and trim cooldown", () => {
  const s = emptyTank();
  s.ecology.nutrients = 70;
  const grass = addPlant(s, "grass", 0.5, T, 1);
  grass.lastSpreadAt = T - 10 * DAY;
  advance(s, T + HOUR);
  assert.equal(s.plants.length, 2);
  assert.equal(s.stats.sprouted, 1);
  const child = s.plants[1];
  assert.ok(Math.abs(child.x - grass.x) >= 0.055);
  assert.notEqual(child.id, grass.id);
  assert.ok(child.growth < 0.4);
  assert.ok(trimPlant(s, grass.id, T + HOUR));
  assert.equal(grass.lastSpreadAt, T + HOUR);
  while (s.plants.length < LIMITS.plants) addPlant(s, "grass", 0.2, T + HOUR, 1);
  advance(s, T + DAY);
  assert.equal(s.plants.length, LIMITS.plants);
  advance(s, T + 40 * DAY);
  assert.ok(s.plants.length <= LIMITS.plants);
});

test("multi-year catchup suspends the excess instead of simulating arbitrary extra deaths", () => {
  const s = emptyTank();
  addPlant(s, "moss", 0.32, T, 1);
  addFish(s, "snail", T);
  const bounded = structuredClone(s);
  advance(bounded, T + 180 * DAY);
  advance(s, T + 800 * DAY);
  assert.equal(s.stats.lost, bounded.stats.lost);
  assert.equal(s.stats.born, bounded.stats.born);
  assert.deepEqual(s.ecology, bounded.ecology);
  assert.equal(s.lastTick, T + 800 * DAY);
  assert.deepEqual(s.plants, bounded.plants.map(p => ({ ...p, lastSpreadAt: p.lastSpreadAt + 620 * DAY })));
});

test("schooling converges on shared heading and formation while fish rest at night", () => {
  const s = emptyTank();
  for (let i = 0; i < 6; i++) {
    const f = addFish(s, "neon", T);
    f.x = 0.12 + i * 0.15; f.y = 0.22 + i % 2 * 0.45; f.dir = i % 2 ? -1 : 1;
  }
  const motion = new TankMotion();
  for (let i = 0; i < 400; i++) motion.step(s, 0.03, T);
  const points = [...motion.fish.values()];
  const spreadX = Math.max(...points.map(p => p.x)) - Math.min(...points.map(p => p.x));
  const spreadY = Math.max(...points.map(p => p.y)) - Math.min(...points.map(p => p.y));
  assert.ok(spreadX < 0.45 && spreadY < 0.30, "formation must cohere");
  const heading = motion.schools.get("neon").dir;
  assert.ok(points.filter(p => p.dir === heading).length >= 4);
  const daytime = new TankMotion();
  const night = new TankMotion();
  const solo = emptyTank();
  addFish(solo, "betta", T);
  for (let i = 0; i < 100; i++) {
    daytime.step(solo, 0.03, T);
    night.step(solo, 0.03, T + 12 * HOUR);
  }
  assert.ok(Math.abs([...night.fish.values()][0].vx) < Math.abs([...daytime.fish.values()][0].vx));
});

test("procedural hardscape and articulated fish are deterministic ASCII and react to genes", () => {
  const s = emptyTank();
  const fish = addFish(s, "betta", T);
  fish.growthHours = SPECIES.betta.matureDays * 24;
  fish.genes = { pattern: 0, fins: 0, size: 0 };
  const small = fishArt(fish, { tail: 0, turn: 0 });
  fish.genes = { pattern: 2, fins: 2, size: 2 };
  const large = fishArt(fish, { tail: 0, turn: 0 });
  assert.ok(large.lines.length > small.lines.length);
  assert.ok(Math.max(...large.lines.map(l => l.length)) > Math.max(...small.lines.map(l => l.length)));
  assert.notDeepEqual(fishArt(fish, { tail: Math.PI / 2, turn: 0 }).lines, large.lines);
  assert.notDeepEqual(fishArt(fish, { tail: 0, turn: 1 }).lines, large.lines);
  const grid={sx:2.3,sy:2.6,rows:72,cols:123,aspect:1.65};
  const rock=seed=>decorScenery({species:"rock",seed},grid),wood=seed=>decorScenery({species:"wood",seed},grid);
  assert.deepEqual(rock(0.2),rock(0.2));
  assert.notDeepEqual(rock(0.2),rock(0.8));
  assert.notDeepEqual(wood(0.2),wood(0.8));
  for(const mark of [...rock(0.2),...wood(0.2)])assert.match(mark.char,/^[ -~]$/);
  for(const line of large.lines)assert.match(line,/^[ -~]+$/);
});
