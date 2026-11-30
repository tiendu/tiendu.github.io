import test from "node:test";
import assert from "node:assert/strict";
import { VerletChain } from "../physics.mjs";
import { initRibbon, stepRibbon, frillPointAt } from "../ribbon-surface.mjs";
import { frillHalfWidth, stepFrill } from "../frilled-surface.mjs";

function fixture(segments = 80, width = 4.8) {
  const chain = new VerletChain({ anchorX: 0, anchorY: 0, segments,
    segmentLength: 3.2, gravity: 0, damping: 0.987 });
  chain.enableDepth(5);
  const item = { arm: true, width, phase: 1.3, oralArmRatio: 1.65, chain };
  initRibbon(item);
  return item;
}

test("frilled sheet has five physical vertices per row and excess marginal material", () => {
  const item = fixture(), s = item.frill;
  assert.equal(s.u.length, item.chain.count * 5);
  let length = 0;
  const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
  for (let i=1; i<item.chain.count; i++) {
    const t = i / (item.chain.count-1), p = (i-1)/(item.chain.count-1);
    length += distance(frillPointAt(item,t,0),frillPointAt(item,p,0));
    const center=frillPointAt(item,t,0.5);
    assert.ok(distance(center,{x:item.chain.x[i],y:item.chain.y[i],z:item.chain.z[i]})<1e-8);
  }
  assert.ok(length > item.chain.segmentLength*(item.chain.count-1)*1.06, `margin ${length}`);
  const mid=40*5;
  assert.ok(Math.abs(s.v[mid])+Math.abs(s.v[mid+4])>0.1);
});

test("still material holds its rest folds; current moves flexible margins but not spine or root", () => {
  const item=fixture(), s=item.frill;
  for(let i=0;i<120;i++) stepFrill(item,1/60,()=>({u:0,v:0}));
  assert.ok(s.u.every((x,i)=>Math.abs(x-s.ru[i])<1e-9));
  assert.ok(s.v.every((x,i)=>Math.abs(x-s.rv[i])<1e-9));
  for(let i=0;i<240;i++) stepFrill(item,1/60,()=>({u:9,v:25}));
  assert.ok(s.v.some((x,i)=>Math.abs(x-s.rv[i])>0.035));
  for(let k=0;k<s.u.length;k++) if(!s.inverse[k]) {
    assert.equal(s.u[k],s.ru[k]); assert.equal(s.v[k],s.rv[k]);
  }
});

test("alternating cross-flow and extreme input stay finite and bounded", () => {
  const item=fixture(), s=item.frill;
  for(let i=0;i<900;i++) {
    stepFrill(item,1/60,k=>({u:Math.sin(i/30+k/10)*300,v:Math.cos(i/40-k/13)*300}));
    for(const [key,rest] of [["u","ru"],["v","rv"]]) assert.ok(s[key].every((v,k)=>Number.isFinite(v)&&Math.abs(v-s[rest][k])<=0.480001));
  }
});

test("projected physical surface scales with specimen and retains normalized state", () => {
  const item=fixture(), before=frillPointAt(item,0.6,0.1), width=frillHalfWidth(item);
  const s=item.frill.u.slice();
  item.chain.scaleAround(0,0,0.4); item.width*=0.4;
  const after=frillPointAt(item,0.6,0.1);
  assert.ok(Math.abs(frillHalfWidth(item)/width-0.4)<1e-9);
  for(const key of ["x","y","z"]) assert.ok(Math.abs(after[key]-before[key]*0.4)<1e-4);
  assert.deepEqual(item.frill.u,s);
});

test("elastic strip and frilled shell step together under reversing flow", () => {
  const item=fixture(98), chain=item.chain;
  for(let i=0;i<540;i++) {
    const f=i<180?0:i<360?9:-9;
    const force=(_x,_y,t)=>({x:f*t,y:0,z:2*Math.sin(t*3)});
    const x=Math.sin(i/80)*2;
    chain.step(1/60,x,0,force,6,5);
    chain.clipTrailEnvelope(x,0,{maxRise:20,maxSide:180,maxDrop:340});
    stepRibbon(item,1/60,force);
    assert.ok(chain.maxConstraintError()<0.8);
    assert.ok(item.surface.roll.every(Number.isFinite));
    assert.ok(item.frill.v.every(Number.isFinite));
  }
});
