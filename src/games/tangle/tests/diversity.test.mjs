import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {geometryFor} from '../engine/geometry.mjs';
import {rng} from '../research/factory.mjs';
import {edges,edgeDistance,edgeSymmetries,novelty,graft,independentPartition,slideCut,MIN_LAYOUT_DISTANCE} from '../research/diversity.mjs';
import {generateOne,verifyWitness,LIVE_DIVERSITY} from '../research/live-quality.mjs';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8')),catalog=read('../data/catalog.json'),certs=read('../research/certificates.json').boards;
const easy=catalog.filter(b=>b.d==='easy'),parents=easy.map(b=>({...b,moves:certs.find(c=>c.id===b.id).moves})),g=geometryFor('easy');
function partition(paths){const used=paths.flat();assert.equal(new Set(used).size,used.length);for(const p of paths){assert.ok(p.length>=2);for(let i=1;i<p.length;i++)assert.notEqual(g.edge(p[i-1],p[i]),undefined);}}
test('novelty rejects direction-only, rotation and reflection variants',()=>{
 const a=easy[0].paths,ref=edges(a);assert.equal(edgeDistance(ref,edges(a.map(p=>p.slice().reverse()).reverse())),0);
 for(const sign of [1,-1])for(let k=0;k<g.levels[0].length;k++){
  const map=new Map();for(const ring of g.levels)ring.forEach((n,j)=>map.set(n,ring[((sign*j+k*ring.length/g.levels[0].length)%ring.length+ring.length)%ring.length]));
  const b=a.map(p=>p.map(n=>map.get(n)));assert.equal(novelty(g,b,[ref]),false);
 }
});
test('regional graft and independent partition are reproducible disjoint lattice paths',()=>{
 const a=easy[0].paths,b=easy.at(-1).paths;let produced=0;for(let seed=0;seed<10;seed++){const x=graft(g,a,b,rng(seed));assert.deepEqual(x,graft(g,a,b,rng(seed)));if(x){partition(x);produced++;}}
 assert.ok(produced>0);const p=independentPartition(g,15,rng(401));assert.deepEqual(p,independentPartition(g,15,rng(401)));partition(p);assert.equal(p.flat().length,g.nodes.length);
});
test('new generated geometry has a witness and passes distance from every reference',()=>{
 const r=generateOne('easy',parents,{seed:5010,attempts:80,budget:90});assert.ok(r);assert.ok(verifyWitness(r.d,r.paths,r.moves));for(const p of parents){const ref=edges(p.paths);assert.ok(Math.min(...edgeSymmetries(g,r.paths).map(v=>edgeDistance(v,ref)))>=MIN_LAYOUT_DISTANCE-1e-9);}
 assert.equal(novelty(g,r.paths,[edges(r.paths)]),false);
});

test('cut slides preserve occupied nodes, direction of joined paths and strand count',()=>{
 const a=easy[0].paths,before=JSON.stringify(a),used=a.flat().sort((x,y)=>x-y);let n=0;
 for(let seed=0;seed<20;seed++){const p=slideCut(g,a,rng(seed));if(!p)continue;partition(p);assert.equal(p.length,a.length);assert.deepEqual(p.flat().sort((x,y)=>x-y),used);assert.equal(JSON.stringify(a),before);n++;}assert.ok(n>0);
});
test('generation honors a stopped budget and published live floors are nonzero',()=>{
 assert.equal(generateOne('easy',parents,{shouldStop:()=>true}),null);
 for(const {target,floor} of Object.values(LIVE_DIVERSITY))assert.ok(floor>0&&target>=floor&&target<=MIN_LAYOUT_DISTANCE);
});
