import test from "node:test";
import assert from "node:assert/strict";
import {createAquarium,addFish,addPlant,addDecor} from "../model.mjs";
import {SPECIES,PLANTS,HOUR,LIMITS} from "../species.mjs";
import {VOLUME_MATERIALS,VOLUME_LEVELS} from "../client/fish-sprites.mjs";
import {fishArt,perspectiveScale} from "../client/art.mjs";
import {VIEW_MODES,VIEW_KEY,normalizeView,nextView,viewScaleFor,readView,writeView} from "../client/view.mjs";
import {AsciiTank} from "../client/renderer.mjs";
import {TankMotion,swimProfile} from "../client/motion.mjs";

const NOW=1760000000000;
const neutral=(species,fraction=1)=>({id:1,species,genes:{size:1,fins:1,pattern:0},color:0,bornAt:NOW-84*HOUR,growthHours:SPECIES[species].matureDays*24*fraction});
const canvas=(width,height)=>{
  const ctx={measureText(){return {width:7};},setTransform(){},createLinearGradient(){return {addColorStop(){}}},fillRect(){},
    fillText(char,x,y){assert.match(char,/^[!-~]$/);assert.ok(x>=0&&x<=width&&y>=0&&y<=height);}};
  return {clientWidth:width,clientHeight:height,getContext:()=>ctx,getBoundingClientRect:()=>({left:0,top:0,width,height})};
};
const visual=(fish,z,viewScale)=>fishArt(fish,{z,viewScale,tail:0,turn:0},NOW);

test("normal camera is responsive, modes are ordered and the optional preference is independent",()=>{
  assert.deepEqual([320,400,768,1000].map(w=>viewScaleFor(w)),[.72,.8,.9,1]);
  for(const w of [280,320,374,390,600,768,1100]){
    assert.ok(viewScaleFor(w,"wide")<viewScaleFor(w,"normal"));
    assert.ok(viewScaleFor(w,"close")>viewScaleFor(w,"normal"));
  }
  assert.equal(normalizeView("bad"),"normal");
  assert.equal(nextView("normal"),"wide");assert.equal(nextView("wide"),"close");assert.equal(nextView("close"),"normal");
  const values=new Map([["aquarium-v5","original"]]),storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)};
  assert.equal(readView(storage),"normal");writeView(storage,"wide");
  assert.equal(values.get(VIEW_KEY),"wide");assert.equal(values.get("aquarium-v5"),"original");
  assert.equal(readView({getItem(){throw Error("disabled")}}),"normal");
  assert.doesNotThrow(()=>writeView({setItem(){throw Error("disabled")}},"close"));
});

test("projected size differentiates the adults while preserving recognizable tiny ASCII creatures",()=>{
  const size=species=>visual(neutral(species),.5,viewScaleFor(374)).width;
  assert.ok(size("angelfish")>=size("betta"));
  assert.ok(size("betta")>=size("neon")*1.7);
  assert.ok(size("neon")<size("guppy"));
  assert.ok(size("shrimp")<size("cory"));
  for(const species of Object.keys(SPECIES))for(const w of [304,374,1100])for(const mode of VIEW_MODES){
    const scale=viewScaleFor(w,mode);
    const [young,teen,adult]=[0,.5,1].map(f=>visual(neutral(species,f),.5,scale));
    assert.ok(adult.width>young.width,species+" "+mode);
    assert.ok(teen.width>=young.width&&adult.width>=teen.width,species+" "+mode);
    for(const art of [young,teen,adult]){
      assert.ok(art.width>=5&&art.width<=63,species+" "+mode+" "+art.width);
      assert.ok(art.height>=1&&art.height<=36);
      assert.ok(art.lines.join("").replace(/ /g,"").length>=5);
      assert.ok(art.lines.every(line=>/^[ -~]+$/.test(line)));
      assert.equal([...art.lines.join("")].filter(c=>c==="o").length,species==="clam"?0:1,species);
    }
  }
  const tinyNeon=visual(neutral("neon"),.35,viewScaleFor(374,"wide"));
  const materials=new Set(tinyNeon.materials.flat().map(v=>VOLUME_MATERIALS[Math.floor(v/VOLUME_LEVELS)]));
  assert.ok(materials.has("accent")&&materials.has("stripe"),"tiny neons retain both signature color bands");
  const a=neutral("betta"),scale=viewScaleFor(374);
  assert.ok(visual(a,.9,scale).width>visual(a,.1,scale).width);
  assert.ok(perspectiveScale(a,{z:.5,viewScale:viewScaleFor(374,"wide")})<perspectiveScale(a,{z:.5,viewScale:viewScaleFor(374,"close")}));
});

test("camera cycles do not change glyph pitch, world state, feeding positions, or motion footprints",()=>{
  globalThis.window={devicePixelRatio:2};
  try{
    const s=createAquarium(NOW,42,true),m=new TankMotion(),r=new AsciiTank(canvas(374,388));
    s.fish=[];s.plants=[];s.decor=[];
    const a=addFish(s,"betta",NOW),b=addFish(s,"chili",NOW);
    for(const f of [a,b]){f.growthHours=SPECIES[f.species].matureDays*24;f.genes={size:1,fins:1,pattern:0};f.bornAt=NOW-84*HOUR;}
    a.x=.25;a.y=.33;b.x=.75;b.y=.50;
    addDecor(s,"wood",.4,NOW);addPlant(s,"moss",.4,NOW,1);
    r.resize();m.setGrid(r.cols,r.rows,r.detailCols,r.detailRows,r.normalViewScale);m.sync(s);
    for(const p of m.fish.values())p.z=.5;
    m.food.set(900,{x:.52,y:.16});
    const before=JSON.stringify(s),motionBefore=JSON.stringify([...m.fish]),font=r.detailFontSize,grid=[r.detailCols,r.detailRows];
    const widths={};
    for(const mode of VIEW_MODES){
      r.setViewMode(mode);r.draw(s,m,b.id,false,NOW);
      assert.equal(r.detailFontSize,font);assert.deepEqual([r.detailCols,r.detailRows],grid);
      assert.equal(JSON.stringify(s),before);assert.equal(JSON.stringify([...m.fish]),motionBefore);
      assert.deepEqual(m.food.get(900),{x:.52,y:.16});assert.equal(r.hits.length,2);
      assert.ok(r.detailCells.some(c=>c?.color==="#f6c07a"));
      assert.ok(!r.cells.some(c=>c?.color==="#f6c07a"));
      widths[mode]=r.hits.find(h=>h.id===a.id).core.w;
      const h=r.hits.at(-1);
      const click={clientX:r.left+(h.core.x+h.core.w/2)*r.cellW,clientY:r.top+(h.core.y+h.core.h/2)*r.cellH};
      assert.equal(r.hit(click),b.id);
      assert.ok(h.h*r.cellH>=24-1e-6);
    }
    assert.ok(widths.wide<widths.normal&&widths.normal<widths.close);
  }finally{delete globalThis.window;}
});

test("all camera distances retain a crowded tank within small-screen bounds, including selectable residents",()=>{
  globalThis.window={devicePixelRatio:2};
  try{
    const s=createAquarium(NOW,7,true);s.fish=[];s.plants=[];s.decor=[];
    for(let i=0;i<LIMITS.fish;i++){
      const f=addFish(s,Object.keys(SPECIES)[i%Object.keys(SPECIES).length],NOW);
      f.growthHours=SPECIES[f.species].matureDays*24;f.bornAt=NOW-84*HOUR;
    }
    for(let i=0;i<LIMITS.plants;i++)addPlant(s,Object.keys(PLANTS)[i%Object.keys(PLANTS).length],(i+.5)/20,NOW,.95);
    for(let i=0;i<6;i++)addDecor(s,["rock","wood","cave"][i%3],(i+.5)/6,NOW);
    const original=JSON.stringify(s);
    for(const width of [300,374,1100]){
      const r=new AsciiTank(canvas(width,380)),m=new TankMotion();
      r.resize();m.setGrid(r.cols,r.rows,r.detailCols,r.detailRows,r.normalViewScale);m.sync(s);
      for(const mode of VIEW_MODES){
        r.setViewMode(mode);r.draw(s,m,s.fish.at(-1).id,false,NOW);
        assert.equal(r.hits.length,LIMITS.fish);assert.equal(JSON.stringify(s),original);
        for(const h of r.hits){
          assert.ok(h.core.x>=0&&h.core.y>=0);
          assert.ok(h.core.x+h.core.w<=r.cols+1e-9);
          assert.ok(h.core.y+h.core.h<=r.rows+1e-9);
        }
        const h=r.hits.at(-1),event={clientX:r.left+(h.core.x+h.core.w/2)*r.cellW,clientY:r.top+(h.core.y+h.core.h/2)*r.cellH};
        assert.equal(r.hit(event),h.id);
      }
    }
  }finally{delete globalThis.window;}
});

test("locomotion profiles have distinct glides, darts and hops, and motion stays bounded",()=>{
  const sample=species=>Array.from({length:250},(_,i)=>swimProfile(species,i*.1,.4));
  const spread=items=>Math.max(...items.map(p=>p.cruise))-Math.min(...items.map(p=>p.cruise));
  assert.ok(spread(sample("guppy"))>spread(sample("betta"))*3);
  assert.ok(sample("shrimp").some(p=>p.hop>.01));assert.ok(sample("snail").every(p=>p.hop===0));
  assert.ok(sample("snail")[0].stroke<sample("neon")[0].stroke);
  const s=createAquarium(NOW,51,true);s.fish=[];s.plants=[];s.decor=[];
  for(const species of Object.keys(SPECIES)){
    const f=addFish(s,species,NOW);f.hunger=10;f.growthHours=SPECIES[species].matureDays*24;
  }
  addFish(s,"neon",NOW).hunger=10;const m=new TankMotion();m.setGrid(54,28,123,72,.77);m.sync(s);
  const original=JSON.stringify(s);
  for(let i=0;i<250;i++)m.step(s,.08,NOW);
  assert.equal(JSON.stringify(s),original);
  for(const p of m.fish.values()){
    assert.ok(Number.isFinite(p.vx)&&Number.isFinite(p.vy)&&Number.isFinite(p.z));
    assert.ok(p.x>=.055&&p.x<=.945&&p.y>=.11&&p.y<=.94&&p.z>=.1&&p.z<=.96);
  }
  const neons=s.fish.filter(f=>f.species==="neon").map(f=>m.fish.get(f.id));
  assert.ok(Math.abs(neons[0].z-neons[1].z)<.25);
});
