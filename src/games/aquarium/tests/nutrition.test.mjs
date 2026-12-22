import test from "node:test";
import assert from "node:assert/strict";
import { HOUR, SPECIES, LIMITS } from "../species.mjs";
import { createAquarium, addFish, feed, eatFood, advance, restoreAquarium, quality } from "../model.mjs";
import { createHabitat, advanceClock, canFeed, feedHabitat, simTime, restoreHabitat } from "../habitat.mjs";
import { saveAquarium, loadAquarium, STORAGE_KEY } from "../storage.mjs";
import { FOOD_TTL, FOOD_SPOIL, FEED_GAP, foodSinkTime, foodStage, pelletRelief, canEatPellet, depositOrganic, availableDetritus, DEPOSIT_LIMIT } from "../nutrition.mjs";
import { grazeNaturally } from "../ecology.mjs";
import { TankMotion } from "../client/motion.mjs";

const T=1760000000000;
function blank(){
  const s=createAquarium(T,52);
  s.fish=[];s.plants=[];s.decor=[];s.ecology.detritus=0;s.waste=0;
  return s;
}
function adult(s,kind,hunger=75){
  const f=addFish(s,kind,T);f.growthHours=SPECIES[kind].matureDays*24;f.genes.size=1;f.hunger=hunger;return f;
}

test("one portion fits resident size; repeated feeds unlock in four active seconds",()=>{
  const small=blank(),big=blank();
  for(let i=0;i<3;i++){adult(small,"neon");adult(big,"angelfish");}
  assert.ok(feed(big,.5,T)>feed(small,.5,T));
  const s=createHabitat(T,52);
  const first=feedHabitat(s);
  assert.ok(first>0);assert.equal(canFeed(s),false);
  advanceClock(s,T+3999,true);assert.equal(feedHabitat(s),0);
  advanceClock(s,T+4000,true);assert.ok(canFeed(s));
  assert.equal(FEED_GAP,.16*HOUR);
  assert.ok(feedHabitat(s)>0);
  assert.ok(s.food.length>first&&s.food.length<=LIMITS.food);
});

test("small fish and fry gain more satiety per pellet than larger adults",()=>{
  const s=blank(),neon=adult(s,"neon"),angel=adult(s,"angelfish"),fry=addFish(s,"angelfish",T);
  fry.genes.size=1;
  assert.ok(pelletRelief(neon)>pelletRelief(angel));
  assert.ok(pelletRelief(fry)>pelletRelief(angel));
  assert.ok(pelletRelief({...angel,genes:{...angel.genes,size:0}})>pelletRelief(angel));
  // A large adult requires multiple pellets without forcing a small fish to
  // devour leftovers after satiation.
  for(let i=0;i<3;i++)feed(s,.5,T);
  const h=angel.hunger;
  assert.ok(eatFood(s,angel.id,s.food[0].id,T));assert.ok(angel.hunger>h-35);
  assert.ok(eatFood(s,angel.id,s.food[0].id,T));assert.ok(angel.hunger>12);
  neon.hunger=18;const id=s.food[0].id;
  assert.equal(eatFood(s,neon.id,id,T),true);
  assert.equal(eatFood(s,neon.id,id,T),false);
  assert.equal(eatFood(s,neon.id,s.food[0].id,T),false);
  assert.ok(s.food.length>0);
});

test("the same button supplies quick-sinking pellets and ordinary food",()=>{
  const s=blank(),fish=adult(s,"neon"),cory=adult(s,"cory"),snail=adult(s,"snail");
  for(let i=0;i<3;i++)feed(s,.5,T);
  const heavy=s.food.find(p=>p.sinking),light=s.food.find(p=>!p.sinking);
  assert.ok(heavy&&light);
  assert.ok(foodSinkTime(heavy)<foodSinkTime(light)*.7);
  const settled=T+foodSinkTime(heavy)+1;
  assert.equal(foodStage(heavy,settled),"settled");
  assert.equal(foodStage(light,settled),"fresh");
  assert.equal(canEatPellet(fish,heavy,settled),false);
  assert.equal(canEatPellet(cory,heavy,settled),true);
  assert.equal(canEatPellet(snail,heavy,settled),true);
  assert.equal(canEatPellet(fish,heavy,T+2*HOUR),true,"unused sinking feed is available later");
});

test("paused and away tanks have real meal opportunities; animated expiry never feeds by teleport",()=>{
  const a=blank(),f=adult(a,"guppy");feed(a,.5,T);
  const b=structuredClone(a),c=structuredClone(a);
  advance(a,T+HOUR);advance(b,T+HOUR,null,null,true);
  assert.ok(f.hunger<40);assert.equal(b.fish[0].hunger>75,true);
  assert.ok(b.food.length>0);
  advance(b,T+FOOD_TTL,null,null,true);
  assert.equal(b.food.length,0);assert.ok(b.fish[0].hunger>=75);
  assert.ok(b.deposits.some(d=>d.kind==="food"));
  advance(c,T+FOOD_TTL);assert.equal(c.food.length,0);assert.ok(c.fish[0].hunger<75);
});

test("stale food loses nutritional value; only scavengers accept spoiled remnants",()=>{
  const s=blank(),fish=adult(s,"guppy"),shrimp=adult(s,"shrimp");
  feed(s,.5,T);
  const now=T+3.8*HOUR;
  advance(s,now,null,null,true);
  const p=s.food[0];
  assert.equal(foodStage(p,now),"decaying");
  assert.ok(p.remaining<.51&&p.remaining>.49);
  const before=shrimp.hunger,portion=p.remaining;
  assert.equal(eatFood(s,fish.id,p.id,now),false);
  assert.equal(canEatPellet(shrimp,p,now),true);
  assert.equal(eatFood(s,shrimp.id,p.id,now),true);
  assert.ok(Math.abs(shrimp.hunger-Math.max(0,before-pelletRelief(shrimp)*portion))<1e-8);
  assert.equal(eatFood(s,shrimp.id,p.id,now),false);
});

test("scavenging consumes only settled organic mass and reduces physical marks",()=>{
  const s=blank(),f=adult(s,"shrimp");s.ecology.algae=0;s.ecology.biofilm=0;s.ecology.nutrients=0;
  depositOrganic(s,{kind:"fish",mass:.2,x:f.x,y:.4,createdAt:T});
  const fresh=s.deposits[0];
  assert.equal(availableDetritus(s,T),0);assert.equal(grazeNaturally(s,f,null,T),0);
  const now=T+HOUR;assert.equal(availableDetritus(s,now),.2);
  assert.ok(grazeNaturally(s,f,null,now)>0);assert.ok(fresh.mass<.2);
  assert.equal(s.deposits.length,0);
  assert.ok(s.ecology.detritus<.03,"only the small recycled fraction remains");
});

test("schema 5 old snapshots normalize missing nutrition without losing population or layout",()=>{
  const s=createHabitat(T,52),first=feedHabitat(s);
  const old=structuredClone(s);
  delete old.deposits;
  for(const f of old.fish){delete f.gutWaste;delete f.digestAt;}
  for(const p of old.food){delete p.remaining;delete p.sinking;}
  const restored=restoreHabitat(old,T);
  assert.equal(restored.version,5);assert.equal(restored.fish.length,s.fish.length);
  assert.deepEqual(restored.plants,s.plants);assert.deepEqual(restored.decor,s.decor);
  assert.equal(restored.food.length,first);assert.ok(restored.food.every(p=>p.remaining===1&&!p.sinking));
  assert.ok(restored.fish.every(f=>f.gutWaste===0&&f.digestAt===null));assert.deepEqual(restored.deposits,[]);
  const mem=new Map([[STORAGE_KEY,JSON.stringify(old)]]);
  const storage={getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,v)};
  const loaded=loadAquarium(storage,T).state;
  assert.equal(saveAquarium(storage,loaded,{now:T}),true);
  assert.deepEqual(loadAquarium(storage,T).state,loaded);
});

test("invalid new save fields and duplicate deposit IDs are sanitized",()=>{
  const s=blank(),f=adult(s,"guppy");
  feed(s,.5,T);s.food[0].remaining=Infinity;s.food[1].remaining=-7;f.gutWaste="bad";f.digestAt=Infinity;
  s.ecology.detritus=3;
  s.deposits=Array.from({length:DEPOSIT_LIMIT*2},(_,i)=>({id:i<2?f.id:100000+i,kind:"fish",mass:20,x:100,y:-9,createdAt:T}));
  const r=restoreAquarium(s,T);
  assert.ok(r.food.every(p=>p.remaining>0&&p.remaining<=1));
  assert.equal(r.fish[0].gutWaste,0);assert.equal(r.fish[0].digestAt,null);
  assert.ok(r.deposits.length<=DEPOSIT_LIMIT&&r.deposits.every(d=>d.x<=.97&&d.y>=.06));
  assert.ok(r.deposits.reduce((sum,d)=>sum+d.mass,0)<=3+1e-8);
  const ids=[...r.fish,...r.food,...r.deposits].map(p=>p.id);
  assert.equal(new Set(ids).size,ids.length);
});

test("a hungry mixed community eats three short-interval portions in live movement",()=>{
  const list=["neon","neon","neon","neon","guppy","guppy","guppy","guppy","betta","betta","angelfish","gourami","cory","shrimp","snail"];
  const s=createHabitat(T,52);s.fish=[];s.habitat.nextFishAt=T+24*HOUR;s.habitat.nextPlantAt=T+24*HOUR;s.habitat.nextDecorAt=T+24*HOUR;
  for(const [i,kind] of list.entries()){const f=adult(s,kind);f.x=.1+(i%8)*.105;}
  const motion=new TankMotion();motion.setGrid(56,28,135,80);
  for(let i=0;i<=45*20;i++){
    const sec=i/20;
    if(i%20===0){
      for(const f of s.fish){const p=motion.fish.get(f.id);if(p){f.x=p.x;f.y=p.y;f.dir=p.dir;}}
      advanceClock(s,T+sec*1000,true,meal=>motion.noteMeal(meal),true);
      if([0,6,12].includes(sec))assert.ok(feedHabitat(s)>0);
    }
    motion.step(s,.05,simTime(s));
  }
  assert.ok(s.fish.every(f=>f.hunger<35),"including bottom dwellers");
  assert.ok(quality(s)>75);
  assert.ok(s.food.length>0,"excess remains on the bed rather than vanishing");
  assert.ok(s.deposits.length>0,"digestion leaves persistent solid waste");
});
