import test from "node:test";
import assert from "node:assert/strict";
import {GlyphMaskPainter,RetainedPaint} from "../client/paint.mjs";
import {waterParticles,surfaceRipple,cleaningFlecks} from "../client/effects.mjs";
import {waterPalette} from "../client/water.mjs";
import {NeighborGrid,TankMotion} from "../client/motion.mjs";
import {fishArt} from "../client/art.mjs";
import {createAquarium,addFish,addPlant,addDecor} from "../model.mjs";
import {SPECIES,HOUR} from "../species.mjs";
import {AsciiTank} from "../client/renderer.mjs";
const NOW=1760000000000;

test("color-independent glyph masks reuse one raster across inks and position in device pixels",()=>{
  let rasterized=0,painted=0,last;
  const canvas={ownerDocument:{createElement(){return {
    width:1,height:1,getContext(){const c=this;return {
      setTransform(){},fillText(){rasterized++;},
      getImageData(){const data=new Uint8ClampedArray(c.width*c.height*4);data[(Math.floor(c.width/2)*c.width+Math.floor(c.width/2))*4+3]=255;return{data};}
    };}
  };}}};
  const ctx={createImageData(width,height){return{width,height,data:new Uint8ClampedArray(width*height*4)};},setTransform(){},putImageData(image,x,y){assert.equal(x,0);assert.equal(y,0);last=image;painted++;}};
  const painter=new GlyphMaskPainter(canvas,ctx);
  const layer={cells:[{char:"o",color:"#ff0000"},{char:"o",color:"#00ff00"}],cols:2,cellW:10,cellH:10,font:5,weight:600,color:x=>x};
  const args=[[layer],20,10,2,0,0,"monospace","day",["#000000","#000000","#000000"]];
  assert.equal(painter.paint(...args),true);
  assert.equal(rasterized,1);assert.equal(painted,1);
  const pixel=(x,y)=>Array.from(last.data.slice((y*last.width+x)*4,(y*last.width+x)*4+4));
  assert.deepEqual(pixel(10,10),[255,0,0,255]);assert.deepEqual(pixel(30,10),[0,255,0,255]);
  assert.equal(last.width,40);assert.equal(last.height,20);
  painter.paint(...args);assert.equal(rasterized,1);assert.equal(painter.stats.frames,2);
  painter.reset();assert.equal(painter.masks.size,0);assert.equal(painter.image,null);
  assert.equal(painter.paint(...args),true);assert.equal(rasterized,2);
  assert.equal(painter.paint([layer],2000,2000,2,0,0,"monospace","big",["#000000","#000000","#000000"]),false);
});
test("unavailable or failing pixel buffers fall back rather than preventing the aquarium from drawing",()=>{
  const canvas={ownerDocument:{createElement(){throw Error("unavailable");}}};
  const ctx={putImageData(){},setTransform(){},createImageData(width,height){return{width,height,data:new Uint8ClampedArray(width*height*4)};}};
  const p=new GlyphMaskPainter(canvas,ctx);
  const layer={cells:[{char:"o",color:"#ff0000"}],cols:1,cellW:8,cellH:8,font:5,weight:600,color:x=>x};
  assert.equal(p.paint([layer],16,16,1,0,0,"monospace","a",["#000000","#000000","#000000"]),false);
  assert.equal(p.enabled,false);assert.equal(p.image,null);
  assert.equal(new GlyphMaskPainter({},{}).enabled,false);
});
test("dirty rectangles repaint both removal and addition and invalidate on palette, resize or monochrome",()=>{
  const retained=new RetainedPaint(),layer={cells:new Array(80*50),cols:80,cellW:5,cellH:5,font:5};
  const regions=(key,full=false)=>retained.regions([layer],400,250,0,0,key,full);
  layer.cells[82]={char:"o",color:"#ffffff"};
  assert.ok(regions("a")[0].full);assert.deepEqual(regions("a"),[]);
  layer.cells[82]=undefined;layer.cells[86]={char:"x",color:"#ffffff"};
  const r=regions("a");assert.ok(r.length>0&&r.every(a=>!a.full));assert.ok(retained.stats.tiles<retained.stats.total);
  assert.deepEqual(regions("a"),[]);assert.ok(regions("mono")[0].full);
  retained.reset();assert.ok(regions("mono")[0].full);
});
test("water effects are deterministic, bounded, and disappear after their presentation interval",()=>{
  const water=waterPalette({level:.85,season:"Spring",phase:"Day"},.18);
  const marks=waterParticles(120,70,5,water,1);
  assert.deepEqual(marks,waterParticles(120,70,5,water,1));
  assert.notDeepEqual(marks,waterParticles(120,70,10,water,1));
  assert.ok(marks.length<=180&&waterParticles(120,70,5,water,.48).length<marks.length);
  for(const x of [0,.5,1])for(const t of [0,.5,2.2]){
    for(const m of surfaceRipple(x,t,120,70))assert.ok(m.x>=0&&m.x<120&&m.y>=0&&m.y<70&&m.strength>=0);
  }
  assert.deepEqual(surfaceRipple(.4,3,120,70),[]);assert.deepEqual(cleaningFlecks(1,120,70,7),[]);
  assert.ok(cleaningFlecks(.4,120,70,7).length);
});
test("spatial broadphase returns every overlapping candidate in stable resident order",()=>{
  const fish=Array.from({length:30},(_,i)=>({id:i+1}));
  const positions=new Map(fish.map((f,i)=>[f.id,{x:(i%7+.5)/7,y:(Math.floor(i/7)+.5)/5,w:.08+i*.004,h:.13}]));
  const grid=new NeighborGrid(fish,positions);
  for(const f of fish){
    const p=positions.get(f.id);
    for(const rx of [.26,(p.w+grid.maxW)/2+.012]){
      const ry=.24;
      assert.deepEqual(grid.query(p.x,p.y,rx,ry),fish.filter(g=>{const q=positions.get(g.id);return Math.abs(q.x-p.x)<=rx&&Math.abs(q.y-p.y)<=ry;}));
    }
  }
});
test("fin animation articulates the same fish independently of tail pose; turning has intermediate width",()=>{
  const f={id:1,species:"betta",color:0,growthHours:SPECIES.betta.matureDays*24,bornAt:NOW-84*HOUR,genes:{size:1,fins:1,pattern:0}};
  const art=phase=>fishArt(f,{tail:0,finPhase:phase,z:.75,viewScale:1},NOW);
  assert.notDeepEqual(art(-1).lines,art(1).lines);
  const turn=t=>fishArt(f,{tail:0,turn:t,z:.75,viewScale:1},NOW);
  assert.ok(turn(0).width>=turn(.5).width&&turn(.5).width>=turn(1).width);
  assert.ok(turn(0).width>turn(1).width);
  for(const a of [art(-1),art(1),turn(.5),turn(1)])assert.equal(a.lines.join("").split("o").length-1,1);
});
test("unchanged frames are skipped, plant material cache survives swaying, and presentation stays read-only",()=>{
  globalThis.window={devicePixelRatio:1};
  try{
    let fills=0,glyphs=0;
    const ctx={measureText(){return{width:7}},setTransform(){},createLinearGradient(){return{addColorStop(){}}},fillRect(){fills++},fillText(){glyphs++},save(){},restore(){},beginPath(){},rect(){},clip(){}};
    const canvas={clientWidth:374,clientHeight:388,getContext:()=>ctx};
    const s=createAquarium(NOW,42);s.fish=[];s.plants=[];s.decor=[];
    const p=addPlant(s,"vallisneria",.1,NOW,.95);addDecor(s,"wood",.5,NOW);const f=addFish(s,"betta",NOW);f.growthHours=SPECIES.betta.matureDays*24;
    const m=new TankMotion(),r=new AsciiTank(canvas);r.resize();m.sync(s);
    const saved=JSON.stringify(s);r.draw(s,m,f.id,false,NOW);const full=glyphs,fullFills=fills;
    assert.ok(full>50);r.draw(s,m,f.id,false,NOW);
    assert.equal(glyphs,full);assert.equal(fills,fullFills);assert.equal(r.retained.stats.tiles,0);
    const cache=r.sceneCache.get("plant:"+p.id).marks;m.elapsed=.18;r.draw(s,m,f.id,false,NOW);
    assert.equal(r.sceneCache.get("plant:"+p.id).marks,cache);
    r.beginFeedRipple(.5,m.elapsed);r.draw(s,m,f.id,false,NOW);assert.ok(r.retained.stats.tiles>0);
    m.elapsed+=3;r.draw(s,m,f.id,false,NOW);assert.equal(r.feedRipple,null);
    assert.equal(JSON.stringify(s),saved);assert.equal(r.hits.length,1);
    s.monochrome=true;r.draw(s,m,f.id,false,NOW);assert.ok(r.retained.stats.tiles===r.retained.stats.total);
    r.ambientIdle=false;assert.ok(r.frameInterval()<=34);r.ambientIdle=true;assert.ok(r.frameInterval()>=80);
  }finally{delete globalThis.window;}
});
