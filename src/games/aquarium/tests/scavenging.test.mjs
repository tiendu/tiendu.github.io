import test from "node:test";
import assert from "node:assert/strict";
import { createAquarium, addFish, feed, quality } from "../model.mjs";
import { createHabitat, advanceClock, cleanHabitat } from "../habitat.mjs";
import { grazeNaturally } from "../ecology.mjs";
import { TankMotion, MAX_VISIBLE_WASTE } from "../client/motion.mjs";
import { SPECIES, HOUR } from "../species.mjs";
import { depositOrganic, FOOD_SINK } from "../nutrition.mjs";

const T = 1760000000000;
function tank(species, detritus = 80, algae = 0) {
  const s = createAquarium(T, 52);
  s.fish = []; s.plants = []; s.decor = [];
  s.ecology.detritus = detritus; s.ecology.algae = algae; s.ecology.biofilm=0;
  const f = addFish(s, species, T); f.hunger = 60; f.x = 0.5; f.y = 0.83;
  return { s, f };
}
function replay(motion, state, seconds, now=T) {
  for (let i = 0; i < seconds * 20; i++) motion.step(state, 0.05, now);
}

test("natural meals report real substrate intake without charging pollution twice", () => {
  for (const kind of ["cory", "kuhli", "shrimp", "amano", "oto", "snail"]) {
    const { s, f } = tank(kind), copy = structuredClone(s);
    let meal;
    const consumed = grazeNaturally(s, f, e => { meal = e; });
    assert.equal(meal.id, f.id);
    assert.equal(meal.detritus, SPECIES[kind].scavenge);
    assert.equal(meal.algae, 0);
    assert.equal(meal.filtered, 0);
    assert.equal(consumed, meal.detritus);
    assert.ok(s.ecology.detritus < 80);
    assert.ok(f.hunger < 60);
    grazeNaturally(copy, copy.fish[0]);
    assert.deepEqual(s, copy, "reporting visual meals must not change the model");
  }
  const { s, f } = tank("guppy");
  assert.equal(grazeNaturally(s, f, () => assert.fail("a guppy is not a detritivore")), 0);
  const filter = tank("clam");
  let meal;
  grazeNaturally(filter.s, filter.f, e => { meal = e; });
  assert.equal(meal.detritus, 0);
  assert.ok(meal.filtered > 0);
});

test("a settled waste particle is sought and visibly grazed but fresh waste is ignored", () => {
  const { s, f } = tank("cory"), motion = new TankMotion();
  motion.sync(s);
  const p = motion.fish.get(f.id);
  s.createdAt=T-HOUR;
  depositOrganic(s,{kind:"fish",mass:1,x:p.x+.06,y:p.y,createdAt:T-HOUR});
  depositOrganic(s,{kind:"fish",mass:1,x:p.x+.01,y:p.y-.08,createdAt:T});
  motion.sync(s,T);
  const [settled,fresh]=motion.waste;
  grazeNaturally(s, f, meal => motion.noteMeal(meal));
  const saved = structuredClone(s);
  const target = motion.forageTarget(s, p);
  assert.equal(target.particle, settled);
  const x = p.x;
  replay(motion, s, 0.5);
  assert.equal(p.behavior, "Scavenging waste");
  assert.ok(p.x > x);
  replay(motion, s, 1.5);
  assert.ok(motion.isGrazed("detritus",settled.x), "settled waste is locally masked when the scavenger reaches it");
  assert.ok(motion.waste.includes(fresh), "fresh falling waste is not eaten");
  assert.ok(motion.isGrazed("detritus", settled.x));
  assert.equal(p.forage, null, "one real meal permits one visible feeding action");
  assert.deepEqual(s, saved, "animation cannot create another meal");
});

test("scavengers can target deposited waste and temporarily clear only the local patch", () => {
  const { s, f } = tank("shrimp"), motion = new TankMotion();
  motion.setGrid(42, 28); motion.sync(s);
  grazeNaturally(s, f, meal => motion.noteMeal(meal));
  const p = motion.fish.get(f.id), target = motion.forageTarget(s, p);
  assert.equal(target.kind, "detritus");
  assert.equal(target.particle, undefined);
  replay(motion, s, 8);
  assert.ok(motion.isGrazed("detritus", target.x));
  assert.equal(motion.isGrazed("algae", target.x), false);
  assert.equal(motion.isGrazed("detritus", target.x < 0.5 ? 0.95 : 0.05), false);
  replay(motion, s, 20);
  assert.equal(motion.grazed.length, 0);
  assert.equal(p.forage, null);
});

test("nerite grazing targets algae, and clams stay stationary while filtering", () => {
  const { s, f } = tank("snail", 0, 70), motion = new TankMotion();
  motion.sync(s);
  grazeNaturally(s, f, meal => motion.noteMeal(meal));
  const p = motion.fish.get(f.id), target = motion.forageTarget(s, p);
  assert.equal(target.kind, "algae");
  // Slow snails still visibly eat when a nearby patch is reached.
  p.x = target.x; p.y = target.y;
  replay(motion, s, 0.1);
  assert.equal(p.behavior, "Grazing algae");
  assert.ok(motion.isGrazed("algae", target.x));
  const clam = tank("clam"), filterMotion = new TankMotion();
  filterMotion.sync(clam.s);
  const filter = filterMotion.fish.get(clam.f.id), x = filter.x;
  grazeNaturally(clam.s, clam.f, meal => filterMotion.noteMeal(meal));
  assert.equal(filter.forage, null);
  replay(filterMotion, clam.s, 5);
  assert.equal(filter.behavior, "Filtering");
  assert.equal(filter.x, x);
});

test("foreground hourly meals produce cues; background catch-up is identical without animation", () => {
  const s = createHabitat(T, 52);
  s.fish = [];
  addFish(s, "amano", T).hunger = 60;
  s.ecology.algae = 0; s.ecology.detritus = 80;
  const copy = structuredClone(s), motion = new TankMotion();
  motion.sync(s);
  let count = 0;
  assert.equal(advanceClock(s, T + 25_000, true, m => { count++; motion.noteMeal(m); }), 1);
  advanceClock(copy, T + 25_000, true);
  assert.ok(count > 0);
  assert.deepEqual(s, copy);
  assert.ok(motion.fish.get(s.fish[0].id).forage);
  assert.ok(advanceClock(s, T + 20 * 60_000, false, () => assert.fail("no away-time visual jobs")) > 0);
  advanceClock(copy, T + 20 * 60_000, false);
  assert.deepEqual(s, copy);
});

test("fresh pellets remain a priority, cleaning clears jobs and local markings even without a frame", () => {
  const s = createHabitat(T, 52);
  s.fish = []; s.ecology.detritus = 80; s.ecology.algae = 0;
  const f = addFish(s, "kuhli", T); f.hunger = 60;
  const motion = new TankMotion(); motion.sync(s);
  grazeNaturally(s, f, meal => motion.noteMeal(meal));
  const p = motion.fish.get(f.id);
  assert.ok(p.forage);
  feed(s,p.x,T);
  const now=T+FOOD_SINK*1.2;
  s.habitat.simAt=now;motion.sync(s,now);
  replay(motion,s,.1,now);
  assert.equal(p.behavior, "Feeding");
  assert.ok(p.forage);
  // Simulate previously cleared local marks, then clean while paused.
  motion.grazed.push({ kind: "detritus", x: 0.5, radius: 0.02, until: motion.elapsed + 18 });
  assert.equal(cleanHabitat(s), true);
  motion.sync(s);
  assert.equal(p.forage, null);
  assert.equal(motion.grazed.length, 0);
  assert.equal(motion.food.size, 0);
});

test("simultaneous scavengers cannot consume the same visual particle twice", () => {
  const { s, f } = tank("cory"), other = addFish(s,"cory",T), motion = new TankMotion();
  other.x=f.x; other.y=f.y; other.hunger=60; motion.sync(s);
  s.createdAt=T-HOUR;
  depositOrganic(s,{kind:"fish",mass:1,x:f.x,y:f.y,createdAt:T-HOUR});
  motion.sync(s,T);
  const particle=motion.waste[0];
  for(const p of motion.fish.values()){p.x=particle.x;p.y=particle.y;}
  for(const fish of s.fish) grazeNaturally(s,fish,m => motion.noteMeal(m));
  for(const p of motion.fish.values()) assert.equal(motion.forageTarget(s,p).particle,particle);
  replay(motion,s,0.05);
  assert.ok(motion.isGrazed("detritus",particle.x));
  // The other animal must re-target an extant substrate mark, or lose its job.
  const claimed = motion.fish.get(other.id).forage?.target;
  assert.notEqual(claimed?.particle,particle);
  for(let i=0;i<MAX_VISIBLE_WASTE*2;i++) motion.finishForage(motion.fish.get(f.id),{kind:"detritus",x:0.5});
  assert.ok(motion.grazed.length<=MAX_VISIBLE_WASTE);
});
