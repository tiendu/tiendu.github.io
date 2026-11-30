import test from "node:test";
import assert from "node:assert/strict";
import { bellOptics, frillOptics, panelInkCount, transmission } from "../optics.mjs";
import { displacedFraction, swimmingImpulse, bellDrag, tentacleRestFactor,
  relaxTentacleLength, tentacleTaper } from "../swimming.mjs";
import { VerletChain } from "../physics.mjs";
import { spatialBend } from "../spatial-bend.mjs";
import { initRibbon, stepRibbon, frillPointAt, frillRowAt } from "../ribbon-surface.mjs";
import { drawFrilledSurface, surfaceRuns } from "../frill-render.mjs";
import { closestTriangle, contactRows, closestFrill } from "../surface-contact.mjs";
import { buildContactForces } from "../interaction.mjs";
import { JELLY_PALETTE } from "../config.mjs";

const near = (a,b,e=1e-8) => assert.ok(Math.abs(a-b)<e, `${a} vs ${b}`);
function straight(x=0,z=0) {
  const c = new VerletChain({anchorX:x,anchorY:0,segments:32,segmentLength:4,gravity:0});
  c.enableDepth(z);
  for(let i=0;i<c.count;i++) { c.x[i]=c.px[i]=x; c.y[i]=c.py[i]=i*4; }
  return c;
}
function arm() {
  const item={arm:true,width:5,phase:0.5,oralArmRatio:1.65,chain:straight(),branches:[]};
  initRibbon(item); item.surface.roll.fill(0); return item;
}

test("tissue optics transmit more light through thin lower tissue and preserve stable ink budgets",()=>{
  assert.ok(transmission(0.1)>transmission(0.5));
  assert.ok(bellOptics(0,-0.1,0.8,0).transmission>bellOptics(0,-0.8,0.8,0).transmission);
  assert.ok(frillOptics(1,true,0.5).transmission>frillOptics(1,false,0.5).transmission);
  assert.equal(frillOptics(0,false,0.5).visibility,0);
  for (const s of [0.1,1,4,20]) assert.ok(panelInkCount(s,10,0.5,3,5)>=1&&panelInkCount(s,10,0.5,3,5)<=8);
});

test("glyph identity stays fixed when a surface rotates, and each panel enters one shared depth bin",()=>{
  const item=arm(), strand={chain:straight(20,2),arm:false,branches:[]};
  const marks=[];
  const ctx={beginPath(){},moveTo(){},lineTo(){},closePath(){},fill(){},fillText(g,x,y){marks.push([g,x,y]);}};
  const frame={ctx,cellW:3.18,cellH:5.48};
  const jelly={baseSize:200,palette:JELLY_PALETTE,chains:[item,strand]};
  const occlusion={glyph:()=>false,stroke:()=>false};
  const render=()=>{marks.length=0;drawFrilledSurface(frame,occlusion,jelly,item,4,25,()=>0.7);return marks.map(m=>m[0]).sort();};
  const first=render(); item.surface.roll.fill(0.4); const second=render();
  assert.deepEqual(second,first);
  const runs=surfaceRuns(jelly);
  assert.ok(runs.every((r,i)=>!i||r.bin>=runs[i-1].bin));
  const panels=runs.filter(r=>r.item===item).flatMap(r=>r.panels);
  assert.equal(panels.length,32*4); assert.equal(new Set(panels.map(p=>`${p.i}/${p.j}`)).size,panels.length);
  assert.equal(runs.filter(r=>r.item===strand).reduce((sum,r)=>sum+r.end-r.start,0),32);
});

test("volume impulse is monotonic, normalized and recovers only near a positive wake",()=>{
  let total=0;for(let i=0;i<100;i++){const d=displacedFraction(i/100,(i+1)/100);assert.ok(d>=0);total+=d;}
  near(total,1);near(displacedFraction(1,0),-1);
  const bell={x:0,y:0,tilt:0.1,thrust:10,bellWidth:()=>200};
  const empty={packets:[]}, nearWake={packets:[{x:0,y:25,age:0.25,strength:5}]};
  const kick=swimmingImpulse(bell,0,0.2,empty);assert.ok(kick.y<0&&kick.x>0);
  near(swimmingImpulse(bell,1,0.7,empty).y,0);
  assert.ok(swimmingImpulse(bell,1,0.7,nearWake).y<0);
  near(swimmingImpulse(bell,0.5,0.5,nearWake).y,0);
  const drag=bellDrag(8,-8,{x:0,y:0},1);assert.ok(Math.hypot(drag.x,drag.y)<Math.hypot(8,8));
});

test("seeded tentacle shortening is bounded and never accumulates permanent shrinkage",()=>{
  const item={phase:0}, chain={segmentLength:4};
  let min=4,max=0;
  for(let i=0;i<12000;i++){const t=i/60;relaxTentacleLength(chain,4,item,t,1/60);min=Math.min(min,chain.segmentLength);max=Math.max(max,chain.segmentLength);}
  assert.ok(min>=4*0.968-1e-9&&min<3.95&&max>3.99&&max<=4+1e-9);
  assert.ok(tentacleRestFactor(item,0)<=1);assert.ok(tentacleTaper(0)>tentacleTaper(1));
});

test("spatial bend guard detects a fold that looks straight in projection",()=>{
  const chain={x:[0,0,0],y:[0,1,2],z:[0,4,0]};
  assert.equal(spatialBend(chain,1,0.8),true);
  spatialBend(chain,1,0.8,1);
  assert.equal(spatialBend(chain,1,0.800001),false);
  assert.ok(chain.z.every(Number.isFinite));
});

test("closest triangle handles interior, edge and degenerate contact geometry",()=>{
  const a={x:0,y:0,z:0},b={x:4,y:0,z:0},c={x:0,y:4,z:0};
  const hit=closestTriangle({x:1,y:1,z:2},a,b,c);
  near(hit.d2,4);near(hit.t,0.25);
  const edge=closestTriangle({x:4,y:4,z:0},a,b,c);near(edge.point.x,2);near(edge.point.y,2);
  assert.ok(Number.isFinite(closestTriangle({x:1,y:1,z:2},a,a,a).d2));
});

test("a tentacle near the frilled margin contacts tissue outside the old spine radius",()=>{
  const item=arm(), mid=16, p=frillPointAt(item,mid/32,1);
  const strand={arm:false,width:1,layer:0,chain:straight(p.x,p.z+0.22),branches:[]};
  const hit=closestFrill({x:p.x,y:p.y,z:p.z+0.22},contactRows(item),mid);
  assert.ok(hit.d2<0.22**2+1e-7);
  assert.ok(Math.abs(p.x)>6);
  const force=buildContactForces([item,strand]);
  const f=force.get(strand.chain), reaction=force.get(item.chain);
  assert.ok(Math.hypot(f.x[mid],f.y[mid],f.z[mid])>0.05);
  assert.ok(Math.max(...reaction.z.map(Math.abs))>0.001);
  strand.chain.z.fill(100);strand.chain.pz.fill(100);
  const far=buildContactForces([item,strand]).get(strand.chain);
  assert.equal(Math.max(...far.x.map(Math.abs),...far.y.map(Math.abs),...far.z.map(Math.abs)),0);
});

test("the torsion and shell solvers share one relative flow query per node",()=>{
  const item=arm(); let calls=0;
  stepRibbon(item,1/60,()=>{calls++;return {x:3,y:0,z:1};});
  assert.equal(calls,item.chain.count-1);
  assert.ok(item.frill.u.every(Number.isFinite));
});

test("fast row projection agrees with interpolated material geometry",()=>{
  const item=arm(); item.surface.roll.fill(0.7);
  for(let i=0;i<item.chain.count;i++) {
    item.chain.z[i]=Math.sin(i*0.2)*3;
  }
  for(let i=0;i<item.chain.count;i++) for(let j=0;j<5;j++) {
    const a=frillRowAt(item,i)[j],b=frillPointAt(item,i/32,j/4);
    near(a.x,b.x);near(a.y,b.y);near(a.z,b.z);
  }
});
