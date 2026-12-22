import test from "node:test";
import assert from "node:assert/strict";
import { HOUR } from "../species.mjs";
import { createAquarium, addFish, feed, eatFood, decayFood, advance, restoreAquarium, quality } from "../model.mjs";
import { createHabitat, cleanHabitat, restoreHabitat, advanceClock, ACTIVE_RATE } from "../habitat.mjs";
import { depositOrganic, FOOD_SPOIL, FOOD_TTL, WASTE_TTL, DEPOSIT_LIMIT } from "../nutrition.mjs";
import { TankMotion } from "../client/motion.mjs";

const T=1760000000000;
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
function blank(){
  const state=createAquarium(T,52);
  state.fish=[];state.plants=[];state.decor=[];state.nextId=1;state.ecology.detritus=0;state.waste=0;
  return state;
}
function replay(motion,state,seconds,now=state.habitat?.simAt??state.lastTick){
  for(let i=0;i<seconds*20;i++)motion.step(state,.05,now);
}

test("a real meal creates delayed persistent waste; animation cannot add another organic input",()=>{
  const state=blank(),fish=addFish(state,"guppy",T);
  fish.hunger=45;feed(state,.5,T);
  assert.equal(eatFood(state,fish.id,state.food[0].id,T),true);
  assert.equal(state.deposits.length,0);
  close(fish.gutWaste,.42);assert.equal(state.ecology.detritus,0);
  const due=fish.digestAt;
  const loaded=restoreAquarium(JSON.parse(JSON.stringify(state)),T);
  assert.deepEqual(loaded,state);
  advance(state,due-1,null,null,true);assert.equal(state.deposits.length,0);
  advance(state,due,null,null,true);
  assert.equal(fish.gutWaste,0);assert.equal(state.deposits.length,1);
  close(state.ecology.detritus,.42);
  const motion=new TankMotion();motion.sync(state,due);
  assert.equal(motion.waste[0].resting,0);
  const saved=structuredClone(state);
  // No active food chase in this replay.
  fish.hunger=0;const unchanged=structuredClone(state);
  replay(motion,state,20,due);
  assert.deepEqual(state,unchanged);
  assert.ok(motion.waste[0].resting>0);
  assert.equal(saved.deposits[0].id,state.deposits[0].id);
});

test("settled waste remains visible for minutes; ledger cap never discards actual detritus",()=>{
  const state=blank(),motion=new TankMotion();
  depositOrganic(state,{kind:"fish",mass:.4,x:.5,y:.3,createdAt:T});
  motion.sync(state,T);const p=motion.waste[0];
  replay(motion,state,15,T);
  assert.ok(p.resting>0);
  advance(state,T+4*HOUR,null,null,true);
  motion.sync(state,T+4*HOUR);assert.equal(motion.waste.length,1);
  const loaded=restoreAquarium(JSON.parse(JSON.stringify(state)),T+4*HOUR);
  const restoredMotion=new TankMotion();restoredMotion.sync(loaded,T+4*HOUR);
  assert.equal(restoredMotion.waste.length,1);assert.equal(restoredMotion.waste[0].id,p.id);
  advance(state,T+WASTE_TTL,null,null,true);motion.sync(state,T+WASTE_TTL);
  assert.equal(state.deposits.length,0);assert.equal(motion.waste.length,0);
  assert.ok(state.ecology.detritus>0,"aging a mark must not remove the bulk pool");
  state.ecology.detritus=0;
  for(let i=0;i<DEPOSIT_LIMIT*2;i++)depositOrganic(state,{kind:"fish",mass:.1,x:.5,y:.3,createdAt:T+WASTE_TTL});
  assert.equal(state.deposits.length,DEPOSIT_LIMIT);
  close(state.ecology.detritus,DEPOSIT_LIMIT*.2);
});

test("uneaten food becomes debris gradually; each fraction incurs pollution exactly once",()=>{
  const state=blank();addFish(state,"guppy",T).hunger=0;
  feed(state,.5,T);
  const count=state.food.length;
  advance(state,T+FOOD_SPOIL,null,null,true);
  assert.ok(state.food.every(p=>p.remaining===1));
  advance(state,T+3*HOUR,null,null,true);
  const before=state.waste;const detritus=state.ecology.detritus;
  advance(state,T+3.4*HOUR,null,null,true);
  assert.equal(state.food.length,count);
  assert.ok(state.food.every(p=>Math.abs(p.remaining-.7)<1e-8));
  close(state.waste-before,count*2.3*.2);close(state.ecology.detritus-detritus,count*2.4*.2);
  assert.equal(state.deposits.filter(p=>p.kind==="food").length,count);
  const after=structuredClone(state);
  advance(state,T+3.4*HOUR,null,null,true);assert.deepEqual(state,after);
  const id=state.food[0].id,waste=state.waste;
  assert.equal(decayFood(state,id,T+3.4*HOUR),true);
  close(state.waste-waste,2.3*.7);assert.equal(decayFood(state,id,T+3.4*HOUR),false);
  advance(state,T+FOOD_TTL,null,null,true);
  assert.equal(state.food.length,0);assert.ok(quality(state)<100);
});

test("clean immediately removes falling and settled debris even when animation is paused",()=>{
  const state=createHabitat(T,52),motion=new TankMotion();
  state.ecology.detritus=80;
  depositOrganic(state,{kind:"fish",mass:.4,x:.4,y:.4,createdAt:T});
  feed(state,.5,T);motion.sync(state);
  assert.ok(motion.waste.length>0);assert.ok(motion.food.size>0);
  const elapsed=motion.elapsed;
  assert.equal(cleanHabitat(state),true);motion.sync(state);
  assert.equal(motion.waste.length,0);assert.equal(motion.food.size,0);
  assert.equal(state.deposits.length,0);assert.equal(motion.elapsed,elapsed);
  assert.ok(state.ecology.detritus<30&&state.ecology.detritus>0);
  const restored=restoreHabitat(JSON.parse(JSON.stringify(state)),T);
  assert.equal(restored.ecology.detritus,state.ecology.detritus);
  assert.equal(restored.deposits.length,0);
});

test("partially decayed food and visible deposits retain their positions across a habitat reload",()=>{
  let state=createHabitat(T,52);
  for(const f of state.fish)f.hunger=0;
  feed(state,.4,T);
  for(let sec=1;sec<=85;sec++)advanceClock(state,T+sec*1000,true,null,true);
  assert.equal(state.habitat.simAt,T+85*1000*ACTIVE_RATE);
  assert.ok(state.food.length>0&&state.food.every(p=>p.remaining<1));
  const motion=new TankMotion();motion.sync(state);
  const saved=restoreHabitat(JSON.parse(JSON.stringify(state)),T+85_000);
  assert.deepEqual(saved,state);
  const loadedMotion=new TankMotion();loadedMotion.sync(saved);
  assert.deepEqual(loadedMotion.food,motion.food);
  assert.deepEqual(loadedMotion.waste,motion.waste);
  assert.ok(loadedMotion.waste.some(p=>p.kind==="food"));
});
