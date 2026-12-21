import test from "node:test";
import assert from "node:assert/strict";
import {createHabitat,restoreHabitat} from "../habitat.mjs";
import {createAquarium,addFish,addPlant,addDecor} from "../model.mjs";
import {SPECIES,HOUR} from "../species.mjs";
import {aquascapeLayout,layoutWeight,sceneryDepth} from "../layout.mjs";
import {waterPalette,waterRays,causticLevel,submergedColor} from "../client/water.mjs";
import {fishArt,perspectiveScale} from "../client/art.mjs";
import {TankMotion} from "../client/motion.mjs";
import {AsciiTank} from "../client/renderer.mjs";

const NOW=1760000000000;
const canvas=(width,height)=>({clientWidth:width,clientHeight:height,getContext:()=>({
  setTransform(){},measureText(){return {width:7}},createLinearGradient(){return {addColorStop(){}}},fillRect(){},
  fillText(char,x,y){assert.match(char,/^[!-~]$/);assert.ok(x>=0&&x<=width&&y>=0&&y<=height);}
})});

test("five stable aquascapes prefer clusters and survive save/load",()=>{
  const layouts=new Set();
  for(let i=0;i<100;i++){
    const s=createHabitat(NOW+i*1000,52);
    const layout=aquascapeLayout(s);
    layouts.add(layout.name);
    assert.ok(layout.peaks.every(x=>x>=0&&x<=1));
    assert.equal(s.decor[0].x,layout.peaks[0]);
    assert.ok(layoutWeight(layout,layout.peaks[0])>=layoutWeight(layout,.01));
    const copy=restoreHabitat(JSON.parse(JSON.stringify(s)),NOW+i*1000);
    assert.deepEqual(aquascapeLayout(copy),layout);
    assert.deepEqual(copy.plants,s.plants);
    assert.deepEqual(copy.decor,s.decor);
    s.seed=999;
    assert.deepEqual(aquascapeLayout(s),layout);
  }
  assert.equal(layouts.size,5);
  const legacy=createHabitat(NOW,42);
  legacy.decor[0].x=.92;
  legacy.plants[0].x=.08;
  const restored=restoreHabitat(legacy,NOW);
  assert.deepEqual(restored.decor,legacy.decor);
  assert.deepEqual(restored.plants,legacy.plants);
});

test("clear daylight, night and polluted water have different palettes, moving ASCII rays and bounded caustics",()=>{
  const day=waterPalette({level:1,phase:"Day"},0);
  const night=waterPalette({level:.12,phase:"Night"},0);
  const dirty=waterPalette({level:1,phase:"Day"},.85);
  assert.notEqual(day.top,night.top);
  assert.notEqual(day.mid,dirty.mid);
  const rays=waterRays(85,35,0,day);
  assert.ok(rays.length>10);
  assert.deepEqual(rays,waterRays(85,35,0,day));
  assert.notDeepEqual(rays,waterRays(85,35,7,day));
  assert.equal(waterRays(85,35,0,night).length,0);
  assert.equal(waterRays(85,35,0,dirty).length,0);
  assert.ok(rays.every(m=>m.x>=0&&m.x<85&&m.y>=0&&m.y<35&&/^[!-~]$/.test(m.char)));
  const levels=new Set();
  for(let i=0;i<100;i++){
    const l=causticLevel(i/100,.8,i/4,1,0);
    assert.ok(l>=0&&l<=3&&Number.isInteger(l));levels.add(l);
  }
  assert.ok(levels.size>=3);
  assert.notEqual(submergedColor("#d9b982",.1,0,day),submergedColor("#d9b982",.85,3,day));
});

test("depth and species change projected size while preserving growth, ASCII eyes and cached geometry",()=>{
  const s=createAquarium(NOW,42);
  s.fish=[];
  const a=addFish(s,"angelfish",NOW), shrimp=addFish(s,"shrimp",NOW);
  for(const f of [a,shrimp]){f.growthHours=SPECIES[f.species].matureDays*24;f.genes={size:1,fins:1,pattern:0};}
  const far=fishArt(a,{z:.15,tail:0},NOW),near=fishArt(a,{z:.9,tail:0},NOW);
  assert.ok(near.width>far.width&&near.height>far.height);
  assert.ok(fishArt(shrimp,{z:.9,tail:0},NOW).width<near.width);
  assert.equal(near.lines,fishArt(a,{z:.9,tail:0},NOW).lines);
  for(const shape of [far,near])assert.equal(shape.lines.join("").split("o").length,2);
  assert.ok(perspectiveScale(a,{z:.10})<perspectiveScale(a,{z:.90}));
  assert.ok(sceneryDepth({seed:.1})<sceneryDepth({seed:.9}));
});

test("resident-specific habitat behavior is animated without changing the ecology or save",()=>{
  const cases=[["shrimp","Climbing wood"],["amano","Climbing wood"],["snail","On glass"],["kuhli","Sheltering"],["betta","Hovering"],["cory","Rummaging"]];
  for(const [species,behavior] of cases){
    const s=createAquarium(NOW,42);s.fish=[];s.plants=[];s.decor=[];
    addDecor(s,"wood",.32,NOW);addDecor(s,"cave",.72,NOW);addPlant(s,"frogbit",.56,NOW,.8);
    const f=addFish(s,species,NOW);f.hunger=12;f.temperament=2;
    const m=new TankMotion();m.sync(s);const p=m.fish.get(f.id);p.phase=1.3;
    const snapshot=JSON.stringify(s);
    m.step(s,.05,NOW);
    assert.equal(p.behavior,behavior,species);
    assert.equal(JSON.stringify(s),snapshot);
  }
});

test("foreground layers, anchored plants, scene caches and gradual cleaning render read-only",()=>{
  globalThis.window={devicePixelRatio:2};
  try{
    const s=createAquarium(NOW,42);s.fish=[];s.plants=[];s.decor=[];
    const d=addDecor(s,"rock",.5,NOW);d.seed=.42;
    const p=addPlant(s,"anubias",.5,NOW,.9);p.seed=.9;
    const f=addFish(s,"angelfish",NOW);f.growthHours=SPECIES.angelfish.matureDays*24;
    const m=new TankMotion(),r=new AsciiTank(canvas(374,388));r.resize();m.sync(s);
    s.ecology.glass=85;s.ecology.detritus=80;s.waste=80;
    const before=JSON.stringify(s);
    r.draw(s,m,f.id,false,NOW);
    assert.equal(JSON.stringify(s),before);
    assert.ok(r.rootAnchor(p)>0);
    assert.ok(r.rootAnchor(p)<r.ground(.5*r.cols)*r.detailScaleY);
    const dirty=r.water.haze,cache=r.sceneCache.get("bed").marks;
    r.draw(s,m,f.id,false,NOW);
    assert.strictEqual(r.sceneCache.get("bed").marks,cache);
    r.beginCleanWave(m.elapsed);
    s.ecology.glass=0;s.ecology.detritus=0;s.waste=0;
    r.draw(s,m,f.id,false,NOW);
    assert.equal(r.water.haze,dirty);
    m.elapsed+=2;
    r.draw(s,m,f.id,false,NOW);
    assert.ok(r.water.haze<dirty);
    for(let i=0;i<40;i++)r.adaptRenderCost(100);
    assert.ok(r.sceneDensity<1);
    for(let i=0;i<80;i++)r.adaptRenderCost(4);
    assert.equal(r.sceneDensity,1);
    assert.equal(r.hits.length,1);
  }finally{delete globalThis.window;}
});
