import test from 'node:test';
import assert from 'node:assert/strict';
import {segment,collisionTravel,shotEffect,collisionTiming,collisionPose,impactEffect,exitTravel,exitInk,roundedPath} from '../motion.mjs';

test('near/far boundary uses blocker distance rather than clearance',()=>{
  for(let distance=1;distance<=10;distance++){
    const a={cells:[[0,1],[1,1]],direction:[1,0]},occ=new Int16Array(144).fill(-1);occ[12+1+distance]=1;
    const travel=collisionTravel(a,occ,12);
    assert.ok(Math.abs(travel-(distance-.85))<1e-8);
    assert.equal(collisionTiming(travel).far,distance>3);
  }
  assert.equal(collisionTiming(0).far,false);
});
test('compression pins the head, folds only in the exit lane and restores every direction',()=>{
  for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
    const point=(u,v=0)=>[6+dx*u-dy*v,6+dy*u+dx*v];
    const a={cells:[point(-4,2),point(-3,2),point(-2,2),point(-2,1),point(-2),point(-1),point(0)],direction:[dx,dy]};
    for(const travel of [0,.15,1.15,2.15,3.15,5.15]){
      const timing=collisionTiming(travel),peak=collisionPose(a,travel,timing.approach+timing.compress);
      assert.deepEqual(collisionPose(a,travel,0).cells,a.cells);
      assert.deepEqual(collisionPose(a,travel,timing.total).cells,a.cells);
      assert.ok(peak.squash>0);assert.ok(Math.abs(peak.offset-travel)<1e-8);
      assert.ok(peak.cells.at(-1).every((v,i)=>Math.abs(v-point(travel)[i])<1e-8));
      for(let ms=0;ms<=timing.total;ms+=2){
        const pose=collisionPose(a,travel,ms);assert.ok(pose.offset>=0&&pose.offset<=travel);
        assert.doesNotMatch(roundedPath(pose.cells),/NaN|Infinity/);
        for(const [x,y] of pose.cells){const u=(x-6)*dx+(y-6)*dy,v=(x-6)*-dy+(y-6)*dx;if(u>1e-8){assert.ok(u<=travel+1e-8);assert.ok(Math.abs(v)<=.20+1e-8);}}
      }
      if(timing.far)assert.ok(peak.cells.some(([x,y])=>((x-6)*dx+(y-6)*dy)>0&&Math.abs((x-6)*-dy+(y-6)*dx)>.1));
    }
  }
});
test('decorative launch, speed and impact marks are finite, transient and independent of clearance',()=>{
  for(const direction of [[1,0],[-1,0],[0,1],[0,-1]]){
    const a={cells:[[5-direction[0],5-direction[1]],[5,5]],direction};
    for(const p of [0,.1,.26,.5,.75,.9,1]){
      for(const fx of [shotEffect(a,segment(a,p*10),p),impactEffect(a,.15,p),impactEffect(a,0,p)]){
        assert.ok(fx.opacity>=0&&fx.opacity<=1);
        assert.doesNotMatch(fx.d,/NaN|Infinity/);
        if(p===0||p===1)assert.equal(fx.d,'');
      }
    }
    assert.ok(shotEffect(a,segment(a,0),.1).d);
    assert.ok(shotEffect(a,segment(a,4),.5).d);
    assert.ok(impactEffect(a,0,.26).d);
  }
});

test('exit ink is bounded and the entire tail clears every board edge',()=>{
  for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
    const a={cells:[[6-dx,6-dy],[6,6]],direction:[dx,dy]},cells=segment(a,exitTravel(a,14));
    assert.ok(cells.every(([x,y])=>dx===1?x>13.5:dx===-1?x<-.5:dy===1?y>13.5:y<-.5));
    assert.equal(exitInk(a,14,0).d,'');assert.equal(exitInk(a,14,1).d,'');
    assert.equal((exitInk(a,14,.5).d.match(/M/g)||[]).length,5);assert.equal((exitInk(a,14,.5,true).d.match(/M/g)||[]).length,7);
  }
});
