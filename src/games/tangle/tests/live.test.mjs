import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {GATES,verifyWitness,generateOne,initialTangle,shapePreference} from '../research/live-quality.mjs';import {encodePuzzle,decodePuzzle,isPortable} from '../client/portable.mjs';import {createSupply} from '../client/supply.mjs';import {canonicalKey} from '../research/factory.mjs';import {geometryFor} from '../engine/geometry.mjs';import {createGame} from '../engine/engine.mjs';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8')),catalog=read('../data/catalog.json'),certs=read('../research/certificates.json').boards,parents=catalog.map(b=>({...b,moves:certs.find(c=>c.id===b.id).moves}));
const sample=parents.find(b=>b.d==='easy'),id=encodePuzzle(sample);
test('every bootstrap board passes the stronger initial tangling, density and count gate',()=>{for(const b of parents){const m=verifyWitness(b.d,b.paths,b.moves);assert.ok(m,b.id);assert.equal(m.initial.tangled,b.paths.length);assert.equal(GATES[b.d].ratio,1);assert.ok(initialTangle(createGame(geometryFor(b.d),b.paths)));assert.ok(m.occupancy>=GATES[b.d].occupancy);}});
test('portable seed contains exact paths and witness and rejects malformed or trailing data',()=>{const row=decodePuzzle(id);assert.ok(isPortable(id));assert.deepEqual(row.paths,sample.paths);assert.deepEqual(row.moves,sample.moves);assert.equal(row.d,sample.d);assert.ok(verifyWitness(row.d,row.paths,row.moves));assert.throws(()=>decodePuzzle(id+'A'));assert.throws(()=>decodePuzzle(id.slice(0,-5)));assert.equal(verifyWitness(row.d,row.paths,row.moves.slice(0,-1)),null);});
test('browser supply never silently repeats exhausted catalogue, supports explicit replay',()=>{const supply=createSupply(catalog,{read:()=>[],write:()=>{},spawn:()=>{throw Error('no worker');}}),stats=Object.fromEntries(catalog.map(b=>[b.id,true]));assert.equal(supply.pick('evil',stats),null);assert.ok(supply.pick('evil',stats,null,true));});
test('worker results are cached; timeout and cancellation do not block the next request',async()=>{const data=new Map(),workers=[];let mode='answer';const spawn=()=>{const worker={terminate(){this.dead=true;},postMessage(req){if(mode==='answer')queueMicrotask(()=>this.onmessage({data:{row:decodePuzzle(id)}}));}};workers.push(worker);return worker;};const supply=createSupply(catalog,{read:k=>data.get(k),write:(k,v)=>data.set(k,v),spawn,timeout:20});const result=await supply.fresh('easy');assert.equal(result.id,id);assert.deepEqual(data.get('generated-untangle-v2'),[id]);assert.equal(await supply.fresh('easy',{[id]:true}),null);mode='hang';const p=supply.fresh('easy');supply.cancel();assert.equal(await p,null);assert.ok(workers.at(-1).dead);assert.equal(await supply.fresh('easy'),null);mode='answer';const restored=createSupply(catalog,{read:k=>data.get(k),write:(k,v)=>data.set(k,v),spawn,timeout:20});assert.equal((await restored.validate(restored.find(id))).id,id);});
test('seeded generator produces replay-verified geometry distinct from bootstrap',()=>{const r=generateOne('easy',parents,{seed:5010,attempts:80,budget:90});assert.ok(r);assert.ok(verifyWitness(r.d,r.paths,r.moves));assert.ok(!parents.filter(b=>b.d==='easy').some(b=>canonicalKey(geometryFor('easy'),b.paths)===r.key));assert.deepEqual(decodePuzzle(encodePuzzle(r)).paths,r.paths);});

test('same-level Next joins a pending prefetch without restarting its deadline',async()=>{
 const workers=[],writes=new Map(),spawn=()=>{const w={terminate(){this.terminations=(this.terminations??0)+1;},postMessage(req){this.req=req;}};workers.push(w);return w;};
 const supply=createSupply(catalog,{read:k=>writes.get(k),write:(k,v)=>writes.set(k,v),spawn,timeout:1000});
 const prefetch=supply.fresh('easy');supply.cancelUnless('easy');const next=supply.fresh('easy');assert.equal(workers.length,1);assert.equal(workers[0].terminations,undefined);
 workers[0].onmessage({data:{row:decodePuzzle(id)}});assert.deepEqual(await next,await prefetch);assert.equal(workers[0].terminations,1);assert.equal(supply.busy,false);assert.deepEqual(writes.get('generated-untangle-v2'),[id]);assert.ok(supply.pool('easy').some(b=>b.id===id));
});
test('switching difficulty cancels old prefetch and ignores late results',async()=>{
 const workers=[],spawn=()=>{const w={terminate(){this.dead=true;},postMessage(){}};workers.push(w);return w;};
 const supply=createSupply(catalog,{read:()=>[],write:()=>{},spawn,timeout:1000});
 const a=supply.fresh('easy');supply.cancelUnless('hard');const b=supply.fresh('hard');assert.equal(await a,null);assert.ok(workers[0].dead);workers[0].onmessage({data:{row:decodePuzzle(id)}});assert.ok(!supply.pool('easy').some(b=>b.id===id));supply.cancel();assert.equal(await b,null);assert.equal(supply.busy,false);
});
test('late coalesced callers keep the initial timeout and finished work remains cached',async()=>{
 const workers=[],spawn=()=>{const w={terminate(){this.dead=true;},postMessage(){}};workers.push(w);return w;};
 const supply=createSupply(catalog,{read:()=>[],write:()=>{},spawn,timeout:25});const first=supply.fresh('easy');await new Promise(r=>setTimeout(r,5));const second=supply.fresh('easy');assert.equal(await first,null);assert.equal(await second,null);assert.equal(workers.length,1);assert.ok(workers[0].dead);
 const third=supply.fresh('easy');workers[1].onmessage({data:{row:decodePuzzle(id)}});assert.equal((await third).id,id);assert.equal(workers.length,2);
});

test('strict admission rejects pre-straightened and immediately dissolving strands, without altering physics',()=>{const g=geometryFor('easy'),ring=createGame(g,[[0,1],[8,9,10]]),self=createGame(g,[[24,8,0,1,2,3,4,5,6]]),normal=createGame(g,[[8,0]]),orbit=createGame(g,[[8,0,1]]);assert.equal(initialTangle(ring),false);assert.equal(orbit.tap(orbit.initial,0).kind,'orbit');assert.equal(initialTangle(orbit),false);assert.equal(self.physicsTap(self.initial,0).kind,'self');assert.equal(initialTangle(self),false);assert.equal(initialTangle(normal),true);assert.ok(shapePreference(g,[[8,0,1]])>shapePreference(g,[[0,1,2]]));});

test('obsolete generated-cache namespace is not eligible for new puzzle selection',()=>{const supply=createSupply(catalog,{read:k=>k==='generated'?[id]:[],write:()=>{},spawn:()=>{throw Error('no worker');}});assert.ok(!supply.pool('easy').some(b=>b.id===id));});

test('expanded offline catalogue meets the 10% structural diversity gate pairwise',async()=>{
 const {edges,minimumLayoutDistance,MIN_LAYOUT_DISTANCE}=await import('../research/diversity.mjs');
 for(const d of Object.keys(GATES)){const g=geometryFor(d),refs=[];for(const b of catalog.filter(b=>b.d===d)){assert.ok(minimumLayoutDistance(g,b.paths,refs)>=MIN_LAYOUT_DISTANCE-1e-9,b.id);refs.push(edges(b.paths));}}
});
