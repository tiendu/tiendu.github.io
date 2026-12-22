import test from "node:test";
import assert from "node:assert/strict";
import { DAY, HOUR, LIMITS, SPECIES, stageOf } from "../species.mjs";
import {
  createAquarium, restoreAquarium, FOOD_TTL, advance, addFish, addPlant, addDecor,
  feed, eatFood, decayFood, clean, quality, releaseFish, renameFish, trimPlant,
  moveObject, removeObject,
} from "../model.mjs";
import { loadAquarium, saveAquarium, STORAGE_KEY } from "../storage.mjs";
import { createHabitat } from "../habitat.mjs";
import { TankMotion } from "../client/motion.mjs";

const T = 1760000000000;
const blank = (seed = 12345) => {
  const s = createAquarium(T, seed);
  s.fish = []; s.plants = []; s.decor = []; s.food = []; s.waste = 0;
  s.stats = { added: 0, born: 0, lost: 0, released: 0, sprouted: 0 };
  return s;
};

test("starter tank is lush, deterministic, and safe to round-trip", () => {
  const tank = createAquarium(T, 5);
  assert.equal(tank.fish.length, 9);
  assert.equal(tank.plants.length, 8);
  assert.equal(tank.decor.length, 2);
  assert.deepEqual(createAquarium(T, 5), tank);
  assert.deepEqual(restoreAquarium(JSON.parse(JSON.stringify(tank)), T), tank);
  for (const f of tank.fish) assert.ok(f.bornAt < tank.createdAt);
});

test("species selection, unique IDs, and population and object caps", () => {
  const s = blank();
  assert.equal(addFish(s, "__proto__", T), null);
  for (let i = 0; i < LIMITS.fish; i++) assert.ok(addFish(s, "neon", T));
  assert.equal(addFish(s, "neon", T), null);
  assert.equal(new Set(s.fish.map(f => f.id)).size, LIMITS.fish);
  for (let i = 0; i < LIMITS.plants; i++) assert.ok(addPlant(s, "grass", i / 20, T));
  assert.equal(addPlant(s, "frogbit", 0.5, T), null);
  for (let i = 0; i < LIMITS.decor; i++) assert.ok(addDecor(s, "rock", 0.2, T));
  assert.equal(addDecor(s, "wood", 0.5, T), null);
});

test("feeding is bounded and individual pellets may only be consumed once", () => {
  const s = blank();
  const f = addFish(s, "guppy", T);
  const count = feed(s, 0.5, T);
  assert.equal(count, 2);
  assert.ok(s.food.every(p => p.x >= 0.06 && p.x <= 0.94));
  const first = s.food[0].id;
  const before = f.hunger;
  assert.equal(eatFood(s, f.id, first), true);
  assert.ok(f.hunger < before);
  assert.equal(eatFood(s, f.id, first), false);
  assert.equal(eatFood(s, f.id, s.food[0].id), false, "satiated creature cannot keep eating");
  for (let i = 0; i < 35; i++) feed(s, 0.5, T);
  assert.equal(s.food.length, LIMITS.food);
  assert.equal(feed(s, 0.5, T), 0);
});

test("uneaten pellets and waste lower water quality; cleaning restores it", () => {
  const s = blank();
  const f = addFish(s, "guppy", T);
  f.hunger = 0;
  feed(s, 0.6, T);
  const old = s.waste;
  assert.equal(decayFood(s, s.food[0].id), true);
  assert.ok(s.waste > old);
  advance(s, T + FOOD_TTL);
  assert.equal(s.food.length, 0);
  assert.ok(quality(s) < 100);
  clean(s, T + FOOD_TTL);
  assert.ok(quality(s) >= 95);
});

test("offline fish eat edible food before expiry, not twice", () => {
  const s = blank();
  const f = addFish(s, "guppy", T);
  f.hunger = 60;
  feed(s, 0.4, T);
  advance(s,T+HOUR);
  assert.ok(f.hunger < 20);
  assert.equal(s.food.length, 0);
  const settled = f.hunger;
  advance(s,T+HOUR);
  assert.equal(f.hunger,settled);
  advance(s,T+FOOD_TTL);
  assert.ok(f.hunger>settled&&f.hunger<40,"hunger resumes normally after the meal");
});

test("offline catch-up and incremental stepping agree", () => {
  const initial = createAquarium(T, 59);
  feed(initial, 0.5, T);
  const a = structuredClone(initial), b = structuredClone(initial);
  advance(a, T + 3 * DAY);
  for (let i = 1; i <= 72; i++) advance(b, T + i * HOUR);
  assert.deepEqual(a, b);
  assert.equal(advance(a, T + 3 * DAY), 0);
  assert.equal(advance(a, T - DAY), 0);
});

test("hourly life progression survives reload, matures fed fish, grows plants", () => {
  let s = blank();
  const id = addFish(s, "guppy", T).id;
  const plantId = addPlant(s, "grass", 0.3, T, 0.15).id;
  for (let h = 0; h <= 96; h += 6) {
    const now = T + h * HOUR;
    advance(s, now);
    feed(s, 0.5, now);
    advance(s, now + FOOD_TTL);
    if (h % 12 === 0) clean(s, now + FOOD_TTL);
    s = restoreAquarium(JSON.parse(JSON.stringify(s)), now + FOOD_TTL);
  }
  const f = s.fish.find(f => f.id === id);
  assert.equal(stageOf(f), 2);
  assert.ok(f.health >= 90);
  assert.ok(s.plants.find(p => p.id === plantId).growth > 0.90);
});

test("starvation is gradual, real age can kill, and lost creatures are counted", () => {
  const s = blank();
  const f = addFish(s, "guppy", T);
  f.hunger = 0;
  advance(s, T + DAY);
  assert.equal(s.fish.length, 1);
  assert.ok(s.fish[0].health > 60 && s.fish[0].health < 100);
  advance(s, T + 3 * DAY);
  assert.equal(s.fish.length, 0);
  assert.equal(s.stats.lost, 1);
  assert.match(s.events[0].message, /starvation/);
  const old = addFish(s, "snail", T + 3 * DAY);
  old.bornAt = T + 3 * DAY - SPECIES.snail.lifespanDays * DAY;
  advance(s, T + 3 * DAY + HOUR);
  assert.equal(s.fish.length, 0);
  assert.match(s.events[0].message, /old age/);
});

test("healthy mature pairs breed with inherited colors and no repeated immediate birth", () => {
  const s = blank();
  const a = addFish(s, "guppy", T), b = addFish(s, "guppy", T);
  a.sex = "F"; b.sex = "M";
  a.color = 0; b.color = 1;
  for (const f of [a, b]) {
    f.growthHours = SPECIES.guppy.matureDays * 24;
    f.lastBredAt = T - 10 * DAY;
    f.hunger = 0;
  }
  advance(s, T + HOUR);
  assert.equal(s.fish.length, 2);
  assert.equal(s.broods[0].count, 2);
  advance(s, T + 49 * HOUR);
  assert.equal(s.fish.length, 4);
  assert.equal(s.stats.born, 2);
  for (const f of s.fish.slice(2)) {
    assert.equal(f.generation, 2);
    assert.equal(stageOf(f), 0);
    assert.ok(f.color >= 0 && f.color < SPECIES.guppy.colors.length);
  }
  advance(s, T + HOUR * 50);
  assert.equal(s.stats.born, 2);
});

test("dirty water prevents breeding and hurts health; plants absorb waste", () => {
  const s = blank();
  const f = addFish(s, "guppy", T);
  s.waste = 95;
  advance(s, T + 12 * HOUR);
  assert.ok(f.health < 80);
  const dirty = s.waste;
  for (let i = 0; i < 15; i++) addPlant(s, "frogbit", 0.5, T + 12 * HOUR, 1);
  advance(s, T + 36 * HOUR);
  assert.ok(s.waste < dirty);
});

test("aquascaping, naming and rehoming are permanent state changes", () => {
  const s = blank();
  const fish = addFish(s, "betta", T);
  const plant = addPlant(s, "moss", 0.2, T, 0.9);
  const rock = addDecor(s, "rock", 0.6, T);
  assert.equal(renameFish(s, fish.id, "  Nemo  "), true);
  assert.equal(fish.name, "Nemo");
  assert.equal(renameFish(s, fish.id, " "), false);
  assert.equal(moveObject(s, "plant", plant.id, 0.82), true);
  assert.equal(plant.x, 0.82);
  assert.equal(trimPlant(s, plant.id, T), true);
  assert.ok(plant.growth < 0.5);
  assert.equal(moveObject(s, "decor", rock.id, 1), true);
  assert.equal(rock.x, 0.94);
  assert.equal(removeObject(s, "decor", rock.id, T), true);
  assert.equal(removeObject(s, "plant", plant.id, T), true);
  assert.equal(releaseFish(s, fish.id, T), true);
  assert.equal(s.stats.released, 1);
  assert.equal(s.fish.length, 0);
  assert.equal(s.stats.lost, 0);
});

test("motion makes fish chase food without non-finite positions", () => {
  const s = blank();
  const f = addFish(s, "guppy", T);
  f.hunger = 45;
  f.x = 0.5; f.y = 0.5;
  feed(s, 0.5, T);
  const motion = new TankMotion();
  for (let i = 0; i < 1000; i++) motion.step(s, 0.025);
  assert.ok(f.hunger < 45);
  for (const p of motion.fish.values()) {
    assert.ok(Number.isFinite(p.x) && p.x >= 0 && p.x <= 1);
    assert.ok(Number.isFinite(p.y) && p.y >= 0 && p.y <= 1);
  }
  assert.ok(f.hunger<12);
  assert.ok(s.food.length>0,"a satiated resident leaves excess food present");
});

test("corrupt fields are clamped or discarded, unknown versions rejected", () => {
  const s = createAquarium(T, 6);
  s.fish[0].hunger = 900;
  s.fish[0].color = 987;
  s.fish[0].name = "a".repeat(100);
  s.fish.push({ id: 9999, species: "toString" }, { ...s.fish[1] });
  s.plants.push({ id: 100000, species: "__proto__" });
  s.lastTick = T + DAY;
  const r = restoreAquarium(s, T);
  assert.equal(r.fish.length, 9);
  assert.equal(r.fish[0].hunger, 100);
  assert.equal(r.fish[0].color, SPECIES.neon.colors.length - 1);
  assert.equal(r.fish[0].name.length, 32);
  assert.equal(r.lastTick, T);
  assert.equal(restoreAquarium({ ...s, version: 100 }, T), null);
  assert.equal(restoreAquarium(null, T), null);
});

test("storage errors, invalid saves and offline recovery are handled", () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const s = createHabitat(T, 5);
  assert.equal(saveAquarium(storage, s, { now: T }), true);
  const loaded = loadAquarium(storage, T + DAY);
  assert.equal(loaded.state.lastTick, T + DAY);
  assert.ok(loaded.state.fish[0].hunger > 28);
  storage.setItem(STORAGE_KEY, "{corrupt");
  const bad = loadAquarium(storage, T);
  assert.equal(bad.recovered, true);
  assert.equal(bad.state.fish[0].species, "neon");
  assert.equal(storage.getItem(STORAGE_KEY), "{corrupt");
  const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.ok(loadAquarium(blocked, T).warning);
  assert.equal(saveAquarium(blocked, s), false);
});

test("multi-year catch-up is bounded and does not resurrect the fish", () => {
  const s = createAquarium(T, 5);
  advance(s, T + 3650 * DAY);
  assert.equal(s.lastTick, T + 3650 * DAY);
  assert.equal(s.fish.length, 0);
  assert.equal(s.stats.lost, 9);
  assert.ok(s.plants.every(p => p.growth > 0.9));
  assert.match(s.events[0].message, /simulated 180 days/);
});
