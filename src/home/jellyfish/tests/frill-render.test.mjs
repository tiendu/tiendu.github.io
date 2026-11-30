import test from "node:test";
import assert from "node:assert/strict";
import { VerletChain } from "../physics.mjs";
import { initRibbon } from "../ribbon-surface.mjs";
import { frillPanels, drawFrilledSurface } from "../frill-render.mjs";
import { JELLY_PALETTE } from "../config.mjs";

function specimen() {
  const chain = new VerletChain({anchorX:30,anchorY:20,segments:80,segmentLength:4});
  chain.enableDepth(0);
  const item={arm:true,width:5,phase:1.3,oralArmRatio:1.65,chain};
  initRibbon(item);
  return item;
}

test("every segment owns four depth-sorted panels with finite spatial vertices",()=>{
  const item=specimen(), panels=frillPanels(item,3,70);
  assert.equal(panels.length,(70-3)*4);
  assert.equal(new Set(panels.map(p=>`${p.i}/${p.j}`)).size,panels.length);
  assert.ok(panels.every((p,i)=>!i||p.depth>=panels[i-1].depth));
  assert.ok(panels.every(p=>p.p.every(v=>Number.isFinite(v.x+v.y+v.z))));
});

test("physical surface renders seeded marks and respects bell occlusion",()=>{
  const item=specimen(), marks=[], fills=[];
  const ctx={globalAlpha:1,beginPath(){},moveTo(){},lineTo(){},closePath(){},
    fill(){fills.push(this.fillStyle);},fillText(g,x,y){marks.push([g,x,y,this.fillStyle]);}};
  const frame={ctx,cellW:3.18,cellH:5.48};
  const jelly={palette:JELLY_PALETTE,baseSize:200};
  const visible={glyph:()=>false,stroke:()=>false};
  drawFrilledSurface(frame,visible,jelly,item,0,80,()=>0.7);
  assert.ok(marks.length>100&&fills.length>50);
  assert.ok(marks.every(([g,x,y])=>g.trim()&&Number.isFinite(x+y)));
  const first=marks.slice(); marks.length=0; fills.length=0;
  drawFrilledSurface(frame,visible,jelly,item,0,80,()=>0.7);
  assert.deepEqual(marks,first);
  marks.length=0; fills.length=0;
  drawFrilledSurface(frame,{glyph:()=>true,stroke:()=>true},jelly,item,0,80,()=>0.7);
  assert.equal(marks.length,0); assert.equal(fills.length,0);
});
