import test from "node:test";
import assert from "node:assert/strict";
import { JellyWorld } from "../world.mjs";
import { anatomicalAnchorFor } from "../geometry.mjs";
import { tentacleLengthFor } from "../tentacles.mjs";
import { TissueFlow } from "../hydrodynamics.mjs";
import { PropulsionWake } from "../propulsion.mjs";
import { depthWaterVelocity } from "../depth.mjs";
import { VerletChain } from "../physics.mjs";
import { snapshotWorld, saveWorld, restoreWorld } from "../persistence.mjs";

test("spatial velocity shares the depth field without subtracting tissue velocity twice", () => {
  const chain = new VerletChain({anchorX:0,anchorY:0,segments:20,segmentLength:4});
  chain.enableDepth(0);
  const item = {chain,arm:true,width:4,branches:[]};
  const ocean = {sample:()=>({x:4,y:1})};
  const field = new TissueFlow([item],1/60,1,ocean,new PropulsionWake(),2);
  const i = 10, x=chain.x[i], y=chain.y[i];
  const velocity = field.velocity(chain,0.5,x,y,1);
  const force = field.sample(chain,0.5,x,y,1);
  const expected = depthWaterVelocity(x,y,chain.z[i],{x:4},2,1);
  assert.ok(Math.abs(velocity.z-expected)<1e-9);
  assert.ok(Math.abs(force.z-expected)<1e-9);
  assert.equal(velocity.x,4); assert.equal(velocity.y,1);
});

test("combined anatomy survives current reversal, touch, resize and same-size state restore", () => {
  const world = new JellyWorld(390,700,991,1200);
  const jelly=world.jelly;
  let flow=7;
  world.ocean.sample=(_x,_y,_t,sensitivity=1)=>({x:flow*sensitivity,y:0});
  for(let i=0;i<360;i++) {
    if(i===120) flow=-7;
    if(i===180) world.disturb(jelly.x,jelly.y+30,40,-20,0.3);
    if(i===240) world.resize(844,270);
    world.step();
    assert.equal(jelly.chains.length,28);
    assert.ok(Number.isFinite(jelly.x+jelly.y+jelly.vx+jelly.vy));
    for(const item of jelly.chains) {
      const c=item.chain, root=anatomicalAnchorFor(jelly,item);
      for(const key of ["x","y","z","px","py","pz"]) assert.ok(c[key].every(Number.isFinite));
      assert.ok(Math.hypot(c.x[0]-root.x,c.y[0]-root.y,c.z[0]-root.z)<0.002);
      assert.ok(c.maxConstraintError()<0.8,`segment error ${c.maxConstraintError()}`);
      if(item.arm) assert.ok(item.frill.u.every(Number.isFinite)&&item.frill.v.every(Number.isFinite));
      else {
        const nominal=tentacleLengthFor(jelly.baseSize,jelly.aspect,world.height,jelly.homeY,item.tentacleRatio);
        const ratio=c.segmentLength*(c.count-1)/nominal;
        assert.ok(ratio>=0.965&&ratio<=1.005,`tentacle rest ratio ${ratio}`);
      }
    }
  }
  const data=new Map(), storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
  assert.ok(saveWorld(world,storage));
  const restored=restoreWorld(world.width,world.height,storage);
  assert.ok(restored);
  assert.deepEqual(snapshotWorld(restored),snapshotWorld(world));
});
