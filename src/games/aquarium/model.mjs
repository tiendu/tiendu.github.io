import { DAY, HOUR, LIMITS, SPECIES, PLANTS, DECOR, stageOf, personalityOf } from "./species.mjs";

import { aquariumLight } from "./daylight.mjs";
import { normalizeGenes, inheritGenes, normalizeLifestyle, inheritLifestyle, inheritedTemperament, metabolismFactor } from "./genetics.mjs";
import { initialEcology, normalizeEcology, organicInput, cleanEcology, applyEcology, grazeNaturally } from "./ecology.mjs";

import { emptyJournal, normalizeJournal, observeResident, observePlant, observeDeath, observeVariant, noteJournal, updateJournal } from "./journal.mjs";

import { foodSinkTime, FOOD_SPOIL, FOOD_TTL, DEPOSIT_LIMIT, WASTE_TTL, foodRemaining, remainingAt, pelletRelief, feedPortion, wantsFood, canEatPellet, depositOrganic, reconcileDeposits, landingX } from "./nutrition.mjs";

export const SAVE_VERSION = 5;
export const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const finite = (v, fallback = 0) => Number.isFinite(v) ? v : fallback;
const coord = (v) => clamp(finite(v, 0.5), 0.06, 0.94);
export { FOOD_TTL, wantsFood };
const MAX_CATCHUP_HOURS = 24 * 180;

export function random(state) {
  // Serializable PRNG: offline replay and inherited colors stay deterministic.
  state.seed = (Math.imul(state.seed, 1664525) + 1013904223) >>> 0;
  return state.seed / 4294967296;
}

function nextId(state) {
  return state.nextId++;
}

export function record(state, message, time) {
  state.events.unshift({ message, time });
  state.events.length = Math.min(state.events.length, 14);
}

export const pendingCount = state => state.broods.reduce((sum, brood) => sum + brood.count, 0);
export const quality = (state) => Math.round(clamp(100 - state.waste - Math.max(0, state.ecology.glass - 15) * 0.95, 0, 100));
export function dayNumber(state, now = Date.now()) {
  return Math.floor(Math.max(0, now - state.createdAt) / DAY) + 1;
}

function makeFish(state, species, now, parents = null) {
  const def = SPECIES[species];
  const id = nextId(state);
  const inherited = parents ? parents[Math.floor(random(state) * 2)].color : null;
  const color = inherited !== null && random(state) > 0.13
    ? inherited : Math.floor(random(state) * def.colors.length);
  return {
    id, species, name: def.label + " " + id, temperament: inheritedTemperament(id,parents,personalityOf({id})),
    lifestyle: inheritLifestyle(id,parents),
    ...(parents?{lineage:parents.map(p=>p.id)}:{}),
    sex: random(state) < 0.5 ? "F" : "M",
    color, genes: inheritGenes(() => random(state), parents), bornAt: now, growthHours: 0, hunger: 28,
    health: 100, lastBredAt: now, gutWaste: 0, digestAt: null,
    x: coord(random(state)), y: random(state), dir: random(state) < 0.5 ? -1 : 1,
    generation: parents ? Math.max(...parents.map(p => p.generation)) + 1 : 1,
  };
}

export function addFish(state, species, now = Date.now(), parents = null) {
  if (!own(SPECIES, species)) return null;
  advance(state, now);
  if (state.fish.length + pendingCount(state) >= LIMITS.fish) return null;
  const fish = makeFish(state, species, now, parents);
  state.fish.push(fish);
  state.stats.added++;
  observeResident(state,fish,now);
  record(state, "Added " + SPECIES[species].label.toLowerCase() + ".", now);
  return fish;
}

function makePlant(state, species, x, now, growth) {
  return { id: nextId(state), species, x: coord(x), growth: clamp(growth, 0.12, 1),
    seed: random(state), lastSpreadAt: now, vitality: 100 };
}

export function addPlant(state, species, x, now = Date.now(), growth = 0.35) {
  if (!own(PLANTS, species)) return null;
  advance(state, now);
  if (state.plants.length >= LIMITS.plants) return null;
  const plant = makePlant(state, species, x, now, growth);
  state.plants.push(plant);
  observePlant(state,plant,now);
  record(state, "Planted " + PLANTS[species].label.toLowerCase() + ".", now);
  return plant;
}

export function addDecor(state, species, x, now = Date.now()) {
  if (!own(DECOR, species) || state.decor.length >= LIMITS.decor) return null;
  advance(state, now);
  const item = { id: nextId(state), species, x: coord(x), seed: random(state) };
  state.decor.push(item);
  return item;
}

export function createAquarium(now = Date.now(), seed = Math.floor(Math.random() * 0x100000000), sparse = false) {
  const state = {
    version: SAVE_VERSION, revision: 0, savedAt: now, monochrome: false, createdAt: now, lastTick: now, seed: seed >>> 0,
    nextId: 1, waste: 7, ecology: initialEcology(7), fish: [], plants: [], decor: [], food: [], deposits: [], broods: [], carcasses: [], events: [], journal: emptyJournal(),
    stats: { added: 0, born: 0, lost: 0, released: 0, sprouted: 0 },
  };
  for (const [species, x, growth] of (sparse ? [["grass", 0.16, 0.76], ["vallisneria", 0.78, 0.82], ["moss", 0.40, 0.6]] : [
    ["grass", 0.10, 0.9], ["vallisneria", 0.17, 0.85], ["anubias", 0.35, 0.8],
    ["moss", 0.44, 0.85], ["grass", 0.67, 0.75], ["vallisneria", 0.86, 0.95],
    ["frogbit", 0.24, 0.75], ["duckweed", 0.72, 0.65],
  ])) addPlant(state, species, x, now, growth);
  addDecor(state, "rock", 0.32, now);
  if (!sparse) addDecor(state, "wood", 0.64, now);
  for (const [species, x, y] of (sparse ? [["neon", 0.40, 0.32], ["neon", 0.48, 0.38], ["guppy", 0.68, 0.5]] : [
    ["neon", 0.40, 0.32], ["neon", 0.48, 0.38], ["neon", 0.54, 0.43],
    ["guppy", 0.23, 0.55], ["guppy", 0.78, 0.32],
    ["betta", 0.63, 0.15], ["cory", 0.48, 0.77], ["shrimp", 0.79, 0.87], ["snail", 0.19, 0.95],
  ])) {
    const fish = addFish(state, species, now);
    fish.x = x;
    fish.y = y;
    fish.dir = species === "guppy" && x > 0.5 ? -1 : 1;
    // Start with a lush, inhabited tank; new additions start as juveniles.
    const initialGrowth = species === "betta" || (species === "guppy" && x > 0.5) ? 1 : 0.48 + random(state) * 0.5;
    fish.growthHours = Math.round(SPECIES[species].matureDays * 24 * initialGrowth);
    fish.bornAt = now - fish.growthHours * HOUR;
    fish.hunger = 18 + Math.round(random(state) * 19);
  }
  state.events = [];
  record(state, "Your aquarium is ready.", now);
  updateJournal(state,now);
  return state;
}

export function moveObject(state, kind, id, x) {
  const collection = kind === "plant" ? state.plants : kind === "decor" ? state.decor : [];
  const item = collection.find(candidate => candidate.id === id);
  if (!item) return false;
  item.x = coord(x);
  return true;
}

export function removeObject(state, kind, id, now = Date.now()) {
  const key = kind === "plant" ? "plants" : kind === "decor" ? "decor" : "";
  if (!key) return false;
  const index = state[key].findIndex(entry => entry.id === id);
  if (index < 0) return false;
  const [item] = state[key].splice(index, 1);
  record(state, "Removed " + (kind === "plant" ? PLANTS : DECOR)[item.species].label.toLowerCase() + ".", now);
  return true;
}

export function trimPlant(state, id, now = Date.now()) {
  advance(state, now);
  const plant = state.plants.find(item => item.id === id);
  if (!plant) return false;
  plant.growth = Math.max(0.15, plant.growth * 0.40);
  plant.lastSpreadAt = now;
  record(state, "Trimmed " + PLANTS[plant.species].label.toLowerCase() + ".", now);
  return true;
}

export function releaseFish(state, id, now = Date.now()) {
  advance(state, now);
  const index = state.fish.findIndex(fish => fish.id === id);
  if (index < 0) return false;
  const [fish] = state.fish.splice(index, 1);
  state.stats.released++;
  state.broods = state.broods.filter(b => b.kind === "eggs" || b.motherId !== fish.id);
  record(state, fish.name + " was rehomed.", now);
  return true;
}

export function renameFish(state, id, name) {
  const fish = state.fish.find(item => item.id === id);
  if (!fish || typeof name !== "string" || !name.trim()) return false;
  fish.name = name.trim().slice(0, 32);
  return true;
}

export function clean(state, now = Date.now()) {
  advance(state, now);
  const before = quality(state);
  // A partial water change: immediate removal of debris plus gradual recovery.
  state.waste = Math.max(0, state.waste - 12);
  state.ecology.wash = Math.max(state.ecology.wash, 32);
  state.food.length = 0;
  state.carcasses.length = 0;
  cleanEcology(state);
  record(state, "Changed water, removed uneaten food and cleaned the substrate.", now);
  return quality(state) - before;
}

export function feed(state, x = 0.5, now = Date.now()) {
  advance(state, now);
  const portion = state.fish.reduce((sum,f)=>sum+feedPortion(f),0);
  if (!portion) return 0;
  const amount = Math.min(LIMITS.food - state.food.length, Math.min(24, Math.max(2, Math.ceil(portion))));
  const bottom=state.fish.reduce((sum,f)=>sum+(SPECIES[f.species].layer==="bottom"?feedPortion(f):0),0);
  const sinkingCount=bottom===0?0:bottom===portion?amount:Math.min(Math.max(0,amount-1),Math.max(1,Math.round(amount*bottom/portion)));
  for (let i = 0; i < amount; i++) {
    const sinking=i<sinkingCount;
    state.food.push({ id:nextId(state),x:coord(x+(random(state)-.5)*(sinking ? .52 : .40)),createdAt:now,remaining:1,sinking });
  }
  if (amount) record(state, "Scattered " + amount + " food pellets.", now);
  return amount;
}

// Delayed digestion belongs to the resident, not an animation timer. A
// cluster of pellets creates one bounded excretion event instead of one each.
function excrete(state,fish,now) {
  if(!(fish.gutWaste>0)||fish.digestAt===null||fish.digestAt>now)return;
  depositOrganic(state,{kind:"fish",mass:fish.gutWaste,x:fish.x-fish.dir*.025,y:fish.y+.035,createdAt:fish.digestAt});
  fish.gutWaste=0;fish.digestAt=null;
}

export function eatFood(state, fishId, pelletId, now=state.habitat?.simAt??state.lastTick) {
  const fish = state.fish.find(item => item.id === fishId);
  const pelletIndex = state.food.findIndex(item => item.id === pelletId);
  if (!fish || pelletIndex < 0 || !canEatPellet(fish,state.food[pelletIndex],now)) return false;
  const pellet=state.food[pelletIndex];
  now=Math.max(now,pellet.createdAt);
  spoilFood(state,pellet,Math.min(foodRemaining(pellet),remainingAt(pellet,now)),now);
  const portion=foodRemaining(pellet);
  state.food.splice(pelletIndex, 1);
  fish.hunger = Math.max(0, fish.hunger - pelletRelief(fish)*portion);
  state.waste = clamp(state.waste + 0.16*portion, 0, 100);
  excrete(state,fish,now);
  fish.gutWaste=(fish.gutWaste??0)+.42*portion;
  if(fish.digestAt==null)fish.digestAt=now+(.65+(fish.id%11)*.065)*HOUR;
  return true;
}

// Convert only the newly spoiled fraction, so repeated ticks, animation
// pauses, reloads and offline catch-up cannot bill the same pellet twice.
function spoilFood(state,pellet,target,now) {
  const lost=Math.max(0,foodRemaining(pellet)-target);
  if(lost<=0)return false;
  pellet.remaining=target;
  state.waste=clamp(state.waste+2.3*lost,0,100);
  depositOrganic(state,{kind:"food",mass:2.4*lost,x:landingX(pellet),y:.93,
    createdAt:Math.min(now,pellet.createdAt+FOOD_SPOIL),source:pellet.id});
  return true;
}

export function decayFood(state, pelletId, now=state.habitat?.simAt??state.lastTick) {
  const index = state.food.findIndex(pellet => pellet.id === pelletId);
  if (index < 0) return false;
  spoilFood(state,state.food[index],0,now);
  state.food.splice(index, 1);
  return true;
}

function advanceNutrition(state, now, abstractMeals=false) {
  for(const fish of state.fish)excrete(state,fish,now);
  for(const pellet of state.food)spoilFood(state,pellet,Math.min(foodRemaining(pellet),remainingAt(pellet,now)),now);
  state.food=state.food.filter(p=>foodRemaining(p)>1e-9);
  if(abstractMeals){
    // Paused or away tanks still get meals at chronological hour boundaries.
    // Never teleport an already-expired pellet into a fish at lifetime end.
    for(const pellet of [...state.food]){
      if(now-pellet.createdAt<foodSinkTime(pellet))continue;
      const hungry=state.fish.filter(f=>canEatPellet(f,pellet,now))
        .sort((a,b)=>b.hunger-a.hunger||a.id-b.id)[0];
      if(hungry)eatFood(state,hungry.id,pellet.id,now);
    }
  }
  reconcileDeposits(state,now);
}

function parentSnapshot(f) {
  return { id: f.id, color: f.color, genes: { ...f.genes }, temperament:personalityOf(f),lifestyle:normalizeLifestyle(f.lifestyle,f.id),generation: f.generation, ...(f.rare ? { rare: f.rare } : {}) };
}

function hatchBroods(state, now) {
  const pending = [];
  let totalHatched=0;
  for (const brood of state.broods) {
    const mother = state.fish.find(f => f.id === brood.motherId);
    if (brood.kind !== "eggs" && !mother) {
      record(state, SPECIES[brood.species].label + " brood was lost.", now);
      continue;
    }
    if (brood.hatchAt > now) { pending.push(brood); continue; }
    const count = Math.min(brood.count, LIMITS.fish - state.fish.length);
    for (let i = 0; i < count; i++) {
      const baby = makeFish(state, brood.species, now, brood.parents);
      baby.x = coord((brood.kind === "eggs" ? brood.x : mother.x) + (random(state) - 0.5) * 0.08);
      baby.y = brood.kind === "eggs" ? brood.y : mother.y;
      const rareParent = brood.parents.find(p => p.rare);
      if (rareParent && random(state) < 0.20) baby.rare = rareParent.rare;
      else if (random(state) < 0.015) baby.rare = random(state) < 0.5 ? "golden" : "albino";
      if (baby.rare) baby.name = (baby.rare === "golden" ? "Golden " : "Albino ") + baby.name;
      state.fish.push(baby);
      observeResident(state,baby,now,true);
    }
    state.stats.born += count;totalHatched+=count;
    if(count)noteJournal(state,"birth",count+" "+SPECIES[brood.species].label.toLowerCase()+" born · generation "+(Math.max(...brood.parents.map(p=>p.generation))+1)+".",now);
    if (count) record(state, count + " " + SPECIES[brood.species].label.toLowerCase() + " offspring arrived.", now);
  }
  state.broods = pending;
  if(totalHatched>=4)noteJournal(state,"birth","A mass hatching: "+totalHatched+" young residents.",now);
}

export function carryingCapacity(state) {
  const biomass = state.plants.reduce((sum, p) => sum + p.growth * (p.vitality ?? 100) / 100, 0);
  const resourcePenalty=Math.max(0,(55-state.ecology.oxygen)/18)+Math.max(0,(45-quality(state))/22);
  return Math.min(LIMITS.fish, Math.max(5, Math.floor(5 + biomass * 0.83 + state.decor.length * 0.35-resourcePenalty)));
}

function tryBreeding(state, now) {
  const capacity = state.habitat ? carryingCapacity(state) : LIMITS.fish;
  if (state.fish.length + pendingCount(state) >= capacity || quality(state) < 70 || state.ecology.oxygen < 42) return;
  for (const species of Object.keys(SPECIES)) {
    const def = SPECIES[species];
    if (!def.breedDays || state.broods.length >= LIMITS.broods) continue;
    const candidates = state.fish.filter(f => f.species === species && stageOf(f) === 2
      && f.health >= 85 && f.hunger <= 55 && now - f.lastBredAt >= def.breedDays * DAY
      && !state.broods.some(b => b.motherId === f.id));
    const speciesTotal=state.fish.filter(f=>f.species===species).length+state.broods.filter(b=>b.species===species).reduce((n,b)=>n+b.count,0);
    const cap=species==="ramshorn"?8:species==="crayfish"?4:species==="shrimp"?9:LIMITS.fish;
    if(speciesTotal>=cap)continue;
    if((species==="ramshorn"||species==="shrimp"||species==="crayfish")&&state.ecology.algae+state.ecology.biofilm+state.ecology.detritus<13)continue;
    const female = def.hermaphrodite?candidates[0]:candidates.find(f => f.sex === "F");
    const male = def.hermaphrodite?candidates.find(f=>f.id!==female?.id):candidates.find(f => f.sex === "M");
    if (!female || !male) continue;
    const count = Math.min(def.brood, cap-speciesTotal, capacity - state.fish.length - pendingCount(state));
    if (!count) break;
    female.lastBredAt = male.lastBredAt = now;
    const cover = [...state.plants, ...state.decor].sort((a, b) => Math.abs(a.x - female.x) - Math.abs(b.x - female.x))[0];
    state.broods.push({ id: nextId(state), species, kind: def.reproduction, count,
      laidAt: now, hatchAt: now + def.hatchHours * HOUR, x: cover?.x ?? female.x,
      y: def.layer === "upper" ? 0.14 : 0.78, motherId: female.id, parents: [female, male].map(parentSnapshot) });
    record(state, def.label + (def.reproduction === "eggs" ? " laid eggs." : def.reproduction === "carried" ? " is carrying eggs." : " is expecting offspring."), now);
  }
}

function decayCarcasses(state) {
  for (const body of state.carcasses) {
    const amount = Math.min(body.mass, Math.max(0.06, body.mass * 0.065));
    organicInput(state, amount);
    body.mass -= amount;
  }
  state.carcasses = state.carcasses.filter(body => body.mass > 0.001);
}

function propagatePlants(state, now) {
  if (state.plants.length >= LIMITS.plants || quality(state) < 52 || state.ecology.nutrients < 3) return;
  for (const parent of state.plants) {
    const def = PLANTS[parent.species];
    if (!def.spreadDays || parent.growth < 0.92 || now - parent.lastSpreadAt < def.spreadDays * DAY) continue;
    const direction = random(state) < 0.5 ? -1 : 1;
    const x = [direction, -direction].flatMap(dir => [0.075, 0.13].map(d => coord(parent.x + dir * d)))
      .find(pos => Math.abs(pos - parent.x) >= 0.055 && !state.plants.some(p => PLANTS[p.species].layer === def.layer && Math.abs(p.x - pos) < 0.045));
    // Avoid retrying a fully crowded patch every hour.
    parent.lastSpreadAt = now;
    if (x === undefined) continue;
    const sprout=makePlant(state,parent.species,x,now,.20);
    state.plants.push(sprout);observePlant(state,sprout,now);
    state.ecology.nutrients = Math.max(0, state.ecology.nutrients - 1.5);
    state.stats.sprouted++;
    record(state, def.label + " propagated into a new patch.", now);
    noteJournal(state,"growth",def.label+" propagated.",now);
    break;
  }
}

function hourlyTick(state, now, onMeal, animateFeeding) {
  advanceNutrition(state, now, !animateFeeding);
  decayCarcasses(state);
  const eco = applyEcology(state, aquariumLight(state, now).level);
  const water = quality(state);
  for (const plant of state.plants) {
    const growthRate = (0.17 + 0.98 * eco.nutrientAvailability) * (0.64 + 0.62 * eco.light);
    const stress = water < 32 || eco.oxygen < 20 || (state.ecology.nutrients<.15&&eco.light>.5);
    plant.vitality = clamp((plant.vitality ?? 100) + (stress ? -1.9 : 0.9), 0, 100);
    plant.growth = clamp(plant.growth + (stress ? -0.009 : growthRate / (PLANTS[plant.species].days * 24)), 0.12, 1);
    if(plant.species==="lily"&&plant.growth>.68&&plant.vitality>=75&&eco.light>.25&&!plant.bloomed){
      plant.bloomed=true;noteJournal(state,"bloom","A water lily flower opened.",now);
      record(state,"A water lily flower opened.",now);
    }
  }
  for (const plant of state.plants.filter(p => p.vitality <= 0)) {
    organicInput(state, 2 + plant.growth * 3);
    record(state, PLANTS[plant.species].label + " withered.", now);
  }
  state.plants = state.plants.filter(p => p.vitality > 0);
  // The existing dense-cover relief models tiny untracked organisms.
  // Explicit algae, detritus and biofilm meals consume their real pools.
  const naturalFood = state.plants.reduce((sum, p) => sum + p.growth, 0);

  const survivors = [];
  for (const fish of state.fish) {
    const def = SPECIES[fish.species];
    // In the accelerated game, ordinary fish get hungry in a few minutes.
    const naturalRelief = Math.min(1.9, naturalFood * 0.13 + state.ecology.algae * 0.009);
    fish.hunger = clamp(fish.hunger + Math.max(0.65, (5.2 - naturalRelief) * (def.cleaner ? 0.31 : 1) * metabolismFactor(fish)), 0, 100);
    grazeNaturally(state, fish, onMeal, now);
    if (fish.hunger > 92) fish.health -= (fish.hunger - 92) / 8 * 2.8;
    if (water < 55) fish.health -= (55 - water) * 0.055;
    if (eco.oxygen < 35) fish.health -= (35 - eco.oxygen) * 0.045;
    if (fish.hunger < 65 && water >= 60 && eco.oxygen >= 40) fish.health += 1.5;
    fish.health = clamp(fish.health, 0, 100);
    if (fish.hunger < 80 && fish.health > 40 && water >= 40) {
      fish.growthHours = Math.min(def.matureDays * 24, fish.growthHours + (fish.hunger > 55 ? 0.55 : 1));
    }
    // Newly added fish may have been added after the current hourly boundary.
    const old = now - fish.bornAt >= def.lifespanDays * DAY;
    if (old || fish.health <= 0) {
      if(fish.gutWaste>0){
        fish.digestAt=now;excrete(state,fish,now);
      }
      state.stats.lost++;
      observeDeath(state,fish,now);
      if (state.carcasses.length >= LIMITS.carcasses) organicInput(state, state.carcasses.shift().mass);
      const mass = 3 + def.load * 2;
      state.carcasses.push({ id: nextId(state), species: fish.species, x: coord(fish.x), y: clamp(fish.y), dir: fish.dir, deathAt: now, mass });
      record(state, fish.name + " died of " + (old ? "old age" : fish.hunger > 92 ? "starvation" : "poor water quality") + ".", now);
    } else survivors.push(fish);
  }
  state.fish = survivors;
  hatchBroods(state, now);
  tryBreeding(state, now);
  propagatePlants(state, now);
  updateJournal(state,now);
}

export function advance(state, now = Date.now(), afterTick = null, onMeal = null, animateFeeding = false) {
  if (!Number.isFinite(now) || now < state.lastTick) return 0;
  const hours = Math.floor((now - state.lastTick) / HOUR);
  const ticks = Math.min(hours, MAX_CATCHUP_HOURS);
  for (let i = 0; i < ticks; i++) {
    state.lastTick += HOUR;
    hourlyTick(state, state.lastTick, onMeal, animateFeeding);
    afterTick?.(state, state.lastTick);
  }
  // A self-sustaining tank can have descendants younger than the absence.
  // Bound computation to 180 simulated days; suspend the remaining duration
  // instead of arbitrarily killing otherwise healthy survivors.
  if (hours > MAX_CATCHUP_HOURS) {
    const skipped = (hours - MAX_CATCHUP_HOURS) * HOUR;
    state.lastTick += skipped;
    for (const fish of state.fish) {
      fish.bornAt += skipped;
      fish.lastBredAt += skipped;
      if(fish.digestAt!==null)fish.digestAt+=skipped;
    }
    for (const plant of state.plants) plant.lastSpreadAt += skipped;
    for (const brood of state.broods) { brood.laidAt += skipped; brood.hatchAt += skipped; }
    for (const body of state.carcasses) body.deathAt += skipped;
    for(const p of state.food)p.createdAt+=skipped;
    for(const d of state.deposits)d.createdAt+=skipped;
    record(state, "Long absence: simulated 180 days, then suspended the tank until your return.", state.lastTick);
  }
  advanceNutrition(state,now);
  return hours;
}

function validId(id) {
  return Number.isSafeInteger(id) && id > 0 && id < Number.MAX_SAFE_INTEGER - 1000;
}

// Treat browser storage as untrusted. Retain only known fields and valid IDs.
export function restoreAquarium(raw, now = Date.now()) {
  if (!raw || (![1, 2, 3, 4, SAVE_VERSION].includes(raw.version)) || !Number.isFinite(raw.createdAt)
    || !Number.isFinite(raw.lastTick) || !Array.isArray(raw.fish) || !Array.isArray(raw.plants)
    || !Array.isArray(raw.decor) || !Array.isArray(raw.food)) return null;
  const createdAt = clamp(raw.createdAt, 0, now);
  const state = {
    version: SAVE_VERSION, revision: clamp(Math.floor(finite(raw.revision)), 0, Number.MAX_SAFE_INTEGER - 1000), savedAt: clamp(finite(raw.savedAt, raw.lastTick), createdAt, now), monochrome: raw.monochrome === true, createdAt, lastTick: clamp(raw.lastTick, createdAt, now),
    seed: finite(raw.seed, 1) >>> 0, nextId: 1, waste: clamp(finite(raw.waste, 7), 0, 100),
    ecology: normalizeEcology(raw.ecology, clamp(finite(raw.waste, 7), 0, 100)),
    fish: [], plants: [], decor: [], food: [], deposits: [], broods: [], carcasses: [], events: [], journal: emptyJournal(),
    stats: { added: 0, born: 0, lost: 0, released: 0, sprouted: 0 },
  };
  const ids = new Set();
  const accept = (item) => {
    if (!item || !validId(item.id) || ids.has(item.id)) return false;
    ids.add(item.id);
    state.nextId = Math.max(state.nextId, item.id + 1);
    return true;
  };
  for (const f of raw.fish.slice(0, LIMITS.fish)) {
    if (!f || !own(SPECIES, f.species) || !accept(f)) continue;
    const def = SPECIES[f.species];
    state.fish.push({
      id: f.id, species: f.species, temperament: personalityOf(f), lifestyle:normalizeLifestyle(f.lifestyle,f.id),
      ...(Array.isArray(f.lineage)&&f.lineage.length===2&&f.lineage.every(validId)?{lineage:[...f.lineage]}:{}), name: typeof f.name === "string" && f.name.trim() ? f.name.trim().slice(0, 32) : def.label + " " + f.id,
      color: clamp(Math.floor(finite(f.color)), 0, def.colors.length - 1), genes: normalizeGenes(raw.version === 1 ? undefined : f.genes, f.id), sex: f.sex === "F" ? "F" : "M",
      bornAt: clamp(finite(f.bornAt, createdAt), Math.max(0, createdAt - def.lifespanDays * DAY), now),
      growthHours: clamp(finite(f.growthHours), 0, def.matureDays * 24),
      hunger: clamp(finite(f.hunger, 28), 0, 100), health: clamp(finite(f.health, 100), 0, 100),
      gutWaste: clamp(finite(f.gutWaste),0,8),
      digestAt: Number.isFinite(f.gutWaste)&&f.gutWaste>0?clamp(finite(f.digestAt,now),createdAt,now+2*HOUR):null,
      lastBredAt: clamp(finite(f.lastBredAt, createdAt), createdAt, now),
      generation: clamp(Math.floor(finite(f.generation, 1)), 1, 1_000_000),
      x: coord(f.x), y: clamp(finite(f.y, 0.5)), dir: f.dir === -1 ? -1 : 1,
      ...(f.rare === "golden" || f.rare === "albino" ? { rare: f.rare } : {}),
    });
  }
  for (const p of raw.plants.slice(0, LIMITS.plants)) {
    if (!p || !own(PLANTS, p.species) || !accept(p)) continue;
    state.plants.push({ id: p.id, species: p.species, x: coord(p.x), growth: clamp(finite(p.growth, 0.35), 0.12, 1), seed: clamp(finite(p.seed, 0.5)),
      lastSpreadAt: clamp(finite(p.lastSpreadAt, state.lastTick), createdAt, now), vitality: clamp(finite(p.vitality, 100), 0, 100), ...(p.bloomed===true?{bloomed:true}:{}) });
  }
  for (const d of raw.decor.slice(0, LIMITS.decor)) {
    if (!d || !own(DECOR, d.species) || !accept(d)) continue;
    state.decor.push({ id: d.id, species: d.species, x: coord(d.x), seed: clamp(finite(d.seed, 0.5)) });
  }
  for (const p of raw.food.slice(0, LIMITS.food)) {
    if (!accept(p)) continue;
    const remaining=clamp(finite(p.remaining,1));
    if(remaining>0)state.food.push({ id: p.id, x: coord(p.x), createdAt: clamp(finite(p.createdAt, now), createdAt, now),remaining,sinking:p.sinking===true });
  }
  for(const d of (Array.isArray(raw.deposits)?raw.deposits:[]).slice(0,DEPOSIT_LIMIT)){
    if(!d||!["food","fish"].includes(d.kind)||!Number.isFinite(d.mass)||d.mass<=0||!Number.isFinite(d.createdAt)||now-d.createdAt>=WASTE_TTL||!accept(d))continue;
    state.deposits.push({id:d.id,kind:d.kind,mass:clamp(d.mass,0,100),x:clamp(finite(d.x,.5),.03,.97),y:clamp(finite(d.y,.93),.06,.96),createdAt:clamp(d.createdAt,createdAt,now),...(validId(d.source)?{source:d.source}:{})});
  }
  reconcileDeposits(state,now);
  for (const b of (Array.isArray(raw.broods) ? raw.broods : []).slice(0, LIMITS.broods)) {
    if (!b || !own(SPECIES, b.species) || !SPECIES[b.species].reproduction || !Array.isArray(b.parents) || b.parents.length !== 2 || !b.parents.every(p => p && validId(p.id))) continue;
    const def = SPECIES[b.species];
    const count = Math.min(LIMITS.fish - state.fish.length - pendingCount(state), def.brood, Math.floor(finite(b.count)));
    if (count <= 0 || !validId(b.motherId) || !accept(b)) continue;
    const laidAt = clamp(finite(b.laidAt, state.lastTick), createdAt, now);
    state.broods.push({ id: b.id, species: b.species, kind: def.reproduction, count, laidAt,
      hatchAt: laidAt + def.hatchHours * HOUR, x: coord(b.x), y: clamp(finite(b.y, 0.78)), motherId: b.motherId,
      parents: b.parents.map(p => ({ id: p.id, color: clamp(Math.floor(finite(p.color)), 0, def.colors.length - 1), genes: normalizeGenes(p.genes, p.id), temperament:personalityOf(p), lifestyle:normalizeLifestyle(p.lifestyle,p.id), generation: clamp(Math.floor(finite(p.generation, 1)), 1, 1_000_000), ...(p.rare === "golden" || p.rare === "albino" ? { rare: p.rare } : {}) })) });
  }
  for (const b of (Array.isArray(raw.carcasses) ? raw.carcasses : []).slice(0, LIMITS.carcasses)) {
    if (!b || !own(SPECIES, b.species) || !Number.isFinite(b.mass) || b.mass <= 0 || !accept(b)) continue;
    state.carcasses.push({ id: b.id, species: b.species, x: coord(b.x), y: clamp(finite(b.y, 0.6)), dir: b.dir === -1 ? -1 : 1,
      deathAt: clamp(finite(b.deathAt, state.lastTick), createdAt, now), mass: clamp(b.mass, 0, 3 + SPECIES[b.species].load * 2) });
  }
  if (validId(raw.nextId)) state.nextId = Math.max(state.nextId, raw.nextId);
  for (const key of Object.keys(state.stats)) state.stats[key] = clamp(Math.floor(finite(raw.stats?.[key])), 0, 1_000_000_000);
  if (Array.isArray(raw.events)) state.events = raw.events.slice(0, 14)
    .filter(e => e && typeof e.message === "string" && Number.isFinite(e.time))
    .map(e => ({ message: e.message.slice(0, 180), time: clamp(e.time, createdAt, now) }));
  state.journal=normalizeJournal(raw.journal,state,now);
  return state;
}
