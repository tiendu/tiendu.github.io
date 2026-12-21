import test from "node:test";
import assert from "node:assert/strict";
import {createHabitat,restoreHabitat,advanceClock,simTime,feedHabitat,cleanHabitat} from "../habitat.mjs";
import {createAquarium,addFish,addPlant,advance,quality,carryingCapacity,pendingCount} from "../model.mjs";
import {SPECIES,PLANTS,LIMITS,HOUR,DAY} from "../species.mjs";
import {applyEcology,grazeNaturally,cleanEcology} from "../ecology.mjs";
import {noteJournal,seasonFor,observeVariant,updateJournal} from "../journal.mjs";
import {inheritLifestyle,normalizeLifestyle,paceFactor,metabolismFactor} from "../genetics.mjs";
import {loadAquarium,saveAquarium,STORAGE_KEY,V4_STORAGE_KEY,V4_BACKUP_KEY} from "../storage.mjs";
import {distantScenery} from "../client/backdrop.mjs";
import {waterPalette} from "../client/water.mjs";
import {TankMotion} from "../client/motion.mjs";
import {biofilmDeposit} from "../client/art.mjs";

const T=1760000000000;
const memory=()=>{const map=new Map();return {map,getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};};
const v4Tank=()=>{
  const s=createHabitat(T,52);s.version=4;delete s.journal;
  delete s.ecology.microbes;delete s.ecology.biofilm;
  for(const f of s.fish){delete f.lifestyle;delete f.lineage;}
  s.fish[0].name="Blue";
  return s;
};
test("v4 migration preserves the actual world clock, residents, resources and old primary and backup",()=>{
  const s=v4Tank(),store=memory(),encoded=JSON.stringify(s);
  store.setItem(V4_STORAGE_KEY,encoded);store.setItem(V4_BACKUP_KEY,encoded);
  const loaded=loadAquarium(store,T);
  const next=loaded.state;
  assert.equal(next.version,5);
  assert.deepEqual(next.habitat,s.habitat);
  assert.deepEqual(next.fish.map(({lifestyle,...f})=>f),s.fish);
  assert.deepEqual(next.plants,s.plants);
  assert.deepEqual(next.decor,s.decor);
  assert.deepEqual(next.stats,s.stats);
  const {microbes,biofilm,...old}=next.ecology;
  assert.deepEqual(old,s.ecology);assert.ok(microbes>0&&biofilm>0);
  assert.equal(next.journal.species.neon.seen,2);
  assert.equal(next.journal.species.neon.born,0);
  assert.ok(saveAquarium(store,next,{now:T}));
  assert.equal(store.getItem(V4_STORAGE_KEY),encoded);
  assert.equal(store.getItem(V4_BACKUP_KEY),encoded);
  assert.deepEqual(restoreHabitat(JSON.parse(store.getItem(STORAGE_KEY)),T),next);
  store.setItem(STORAGE_KEY,JSON.stringify({version:6}));
  assert.equal(loadAquarium(store,T).protectedSave,true);
});
test("damaged v4 primary recovers its v4 backup without modifying old data",()=>{
  const store=memory();store.setItem(V4_STORAGE_KEY,"broken");store.setItem(V4_BACKUP_KEY,JSON.stringify(v4Tank()));
  const next=loadAquarium(store,T);
  assert.equal(next.recovered,true);
  assert.equal(next.state.fish[0].name,"Blue");
  assert.ok(saveAquarium(store,next.state,{now:T}));
  assert.equal(store.getItem(V4_STORAGE_KEY),"broken");
});
test("biofilm is finite real food, observer is read-only and cleaning preserves living surfaces",()=>{
  const s=createAquarium(T,5,true);s.fish=[];s.plants=[];
  const fish=addFish(s,"hillstream",T);fish.hunger=60;
  Object.assign(s.ecology,{algae:0,detritus:0,biofilm:.05,nutrients:0,microbes:45});
  const copy=structuredClone(s);let report;
  const consumed=grazeNaturally(s,fish,m=>report=m);
  assert.ok(consumed>0&&consumed<=.05);
  assert.equal(grazeNaturally(copy,copy.fish[0]),consumed);
  assert.deepEqual(copy,s);
  assert.equal(report.biofilm,consumed);
  assert.equal(s.ecology.biofilm,.05-consumed);
  assert.ok(fish.hunger<60);
  assert.ok(grazeNaturally(s,fish)<.05);
  Object.assign(s.ecology,{algae:0,detritus:30,biofilm:40,nutrients:35,microbes:50,oxygen:80});
  cleanEcology(s);
  assert.equal(s.ecology.biofilm,32.8);assert.equal(s.ecology.microbes,48);
  assert.ok(s.ecology.detritus<10);
  for(let i=0;i<120;i++)applyEcology(s,i%24<12?1:.1);
  for(const n of Object.values(s.ecology))assert.ok(Number.isFinite(n)&&n>=0&&n<=100);
});
test("biofilm changes decomposition and uses nutrient resources; no spontaneous film in nutrient-free isolation",()=>{
  const a=createAquarium(T,5,true);a.fish=[];a.plants=[];a.decor=[];
  Object.assign(a.ecology,{biofilm:0,detritus:35,nutrients:5,oxygen:85,microbes:10});
  const b=structuredClone(a);b.ecology.microbes=80;
  applyEcology(a,.8);applyEcology(b,.8);
  assert.ok(b.ecology.detritus<a.ecology.detritus);
  const c=createAquarium(T,5,true);c.fish=[];c.plants=[];c.decor=[];
  Object.assign(c.ecology,{detritus:0,algae:0,nutrients:0,biofilm:0});
  applyEcology(c,0);
  assert.ok(c.ecology.biofilm<.08); // only tiny explicit background nutrient input
  const capacity=carryingCapacity(a);a.ecology.oxygen=5;a.waste=98;
  assert.ok(carryingCapacity(a)<=capacity);
});
test("hermaphrodite ramshorn parents produce inherited, bounded offspring and lineage",()=>{
  const s=createAquarium(T,18);s.fish=[];
  const a=addFish(s,"ramshorn",T),b=addFish(s,"ramshorn",T);
  for(const f of [a,b])Object.assign(f,{sex:"F",growthHours:SPECIES.ramshorn.matureDays*24,bornAt:T-2*DAY,lastBredAt:T-3*DAY,hunger:20,lifestyle:{pace:0,metabolism:2},temperament:1});
  Object.assign(s.ecology,{algae:40,biofilm:50,detritus:25,oxygen:94});s.waste=0;
  advance(s,T+HOUR);
  assert.equal(s.broods.length,1);assert.equal(s.broods[0].species,"ramshorn");
  advance(s,T+8*HOUR);
  const babies=s.fish.filter(f=>f.generation===2);
  assert.equal(babies.length,3);
  for(const f of babies){
    assert.deepEqual(f.lineage,[a.id,b.id]);assert.deepEqual(f.lifestyle,inheritLifestyle(f.id,[a,b]));
    assert.ok([.87,1,1.13].includes(paceFactor(f)));assert.ok([.94,1,1.06].includes(metabolismFactor(f)));
  }
  assert.equal(s.journal.species.ramshorn.born,3);
  assert.equal(s.journal.species.ramshorn.generation,2);
  assert.ok(s.journal.history.some(e=>e.kind==="snails"));
  for(let i=9;i<200;i++){
    Object.assign(s.ecology,{algae:45,biofilm:40,detritus:20,oxygen:95,glass:0});s.waste=0;
    for(const f of s.fish)f.hunger=15;
    advance(s,T+i*HOUR);
    assert.ok(s.fish.filter(f=>f.species==="ramshorn").length+s.broods.filter(b=>b.species==="ramshorn").reduce((n,b)=>n+b.count,0)<=8);
  }
});
test("journal retains discoveries after death, deduplicates events and validates a bounded imported history",()=>{
  const s=createHabitat(T,18),f=addFish(s,"chili",T);
  f.rare="golden";observeVariant(s,f,T);observeVariant(s,f,T);
  assert.equal(s.journal.history.filter(e=>e.kind==="variant"&&e.message.includes("Chili")).length,1);
  f.health=0;f.hunger=100;f.bornAt=T-SPECIES.chili.lifespanDays*DAY;
  advance(s,T+HOUR);
  assert.ok(!s.fish.includes(f));assert.equal(s.journal.species.chili.lost,1);
  assert.deepEqual(s.journal.species.chili.variants,["golden"]);
  for(let i=0;i<100;i++)noteJournal(s,"growth","Observation "+i,T+HOUR);
  assert.equal(s.journal.history.length,64);
  s.journal.species["fake"]={seen:999};
  s.journal.species.chili.variants.push("bad");
  s.habitat.simAt=T+HOUR;
  const next=restoreHabitat(s,T+HOUR);
  assert.ok(!Object.hasOwn(next.journal.species,"fake"));
  assert.deepEqual(next.journal.species.chili.variants,["golden"]);
  assert.equal(next.journal.history.length,64);
});
test("events and seasonal light are deterministic, sparse, and do not alter gameplay state",()=>{
  const s=createHabitat(T,52);
  assert.equal(seasonFor(s,T),"Spring");assert.equal(seasonFor(s,T+4*DAY),"Summer");
  assert.equal(seasonFor(s,T+12*DAY),"Winter");assert.equal(seasonFor(s,T+16*DAY),"Spring");
  s.ecology.algae=75;s.ecology.oxygen=25;s.ecology.biofilm=50;
  updateJournal(s,T+4*DAY);updateJournal(s,T+4*DAY);
  for(const k of ["algae","oxygen","biofilm","season"])assert.equal(s.journal.history.filter(e=>e.kind===k).length,1);
  const summer=waterPalette({phase:"Day",level:.9,season:"Summer"},0),winter=waterPalette({phase:"Day",level:.9,season:"Winter"},0);
  assert.notEqual(summer.top,winter.top);
  const copy=structuredClone(s),marks=distantScenery(s,53,32,summer);
  assert.deepEqual(marks,distantScenery(s,53,32,summer));
  assert.ok(marks.length>5&&marks.length<53*32*.35);
  assert.ok(marks.every(m=>m.y>=32*.34&&m.y<32&&/^[ -~]$/.test(m.char)));
  assert.deepEqual(copy,s);
});
test("biofilm meal motion seeks a marked substrate without changing nutrient pools",()=>{
  const s=createHabitat(T,52);const f=addFish(s,"hillstream",T);s.ecology.biofilm=70;
  const m=new TankMotion();m.setGrid(54,32,162,96);m.sync(s);
  m.noteMeal({id:f.id,biofilm:.2});const p=m.fish.get(f.id);
  assert.deepEqual(p.forage.kinds,["biofilm"]);
  const target=m.findForageTarget(s,p);
  assert.ok(target);const seed=(Math.floor(s.createdAt/1000)%101)/11;
  assert.ok(biofilmDeposit(Math.round(target.x*53),70,seed));
  const before=structuredClone(s.ecology);m.finishForage(p,target);
  assert.equal(m.isGrazed("biofilm",target.x),true);assert.deepEqual(s.ecology,before);
});
test("long cared and neglected habitats remain finite; diversity and lineage arise without purchases",()=>{
  const a=createHabitat(T,52),b=createHabitat(T,52);
  for(let sec=5;sec<=14400;sec+=5){
    for(const s of [a,b])advanceClock(s,T+sec*1000,true);
    if(sec%180===0)feedHabitat(a);
    if(sec%30===0&&(quality(a)<67||a.ecology.glass>40))cleanHabitat(a);
    for(const s of [a,b]){
      assert.ok(s.fish.length+pendingCount(s)<=LIMITS.fish);
      assert.ok(s.plants.length<=LIMITS.plants);
      for(const x of Object.values(s.ecology))assert.ok(Number.isFinite(x)&&x>=0&&x<=100);
    }
  }
  assert.ok(a.fish.length>=5&&Object.keys(a.journal.species).length>=7);
  assert.ok(a.stats.born>0);assert.ok(b.stats.lost>0);
  assert.ok(a.journal.history.some(e=>e.kind==="season"));
  assert.ok(Object.keys(a.journal.species).some(k=>["chili","hillstream","ramshorn","crayfish"].includes(k)));
  assert.deepEqual(restoreHabitat(JSON.parse(JSON.stringify(a)),a.habitat.realAt),a);
});
