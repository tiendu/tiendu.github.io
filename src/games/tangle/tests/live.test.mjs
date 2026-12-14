import {lattice} from '../engine/physics.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {GATES,verifyWitness,generateOne,initialTangle,shapePreference,openingProfile,admission,outerExit} from '../research/live-quality.mjs';import {encodePuzzle,decodePuzzle,isPortable} from '../client/portable.mjs';import {createSupply} from '../client/supply.mjs';import {canonicalKey} from '../research/factory.mjs';import {geometryFor} from '../engine/geometry.mjs';import {createGame} from '../engine/engine.mjs';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8')),catalog=read('../data/catalog.json'),certs=read('../research/certificates.json').boards,parents=catalog.map(b=>({...b,moves:certs.find(c=>c.id===b.id).moves}));
const sample=parents.find(b=>b.d==='easy'),id=encodePuzzle(sample);
test('every bootstrap board passes the stronger initial tangling, density and count gate',()=>{for(const b of parents){const m=verifyWitness(b.d,b.paths,b.moves);assert.ok(m,b.id);assert.equal(m.initial.tangled,b.paths.length);assert.equal(GATES[b.d].ratio,1);assert.ok(initialTangle(createGame(geometryFor(b.d),b.paths)));assert.ok(m.occupancy>=GATES[b.d].occupancy);assert.ok(m.occupancy<=GATES[b.d].maxOccupancy+1e-9);assert.ok(m.opening.clearRatio<=GATES[b.d].freeClear+1e-9);assert.ok(m.opening.clearRunRatio<=GATES[b.d].clearRun+1e-9);assert.ok(m.opening.outerExits/b.paths.length<=GATES[b.d].freeClear+1e-9);}});
test('portable seed contains exact paths and witness and rejects malformed or trailing data',()=>{const row=decodePuzzle(id);assert.ok(isPortable(id));assert.deepEqual(row.paths,sample.paths);assert.deepEqual(row.moves,sample.moves);assert.equal(row.d,sample.d);assert.ok(verifyWitness(row.d,row.paths,row.moves));assert.throws(()=>decodePuzzle(id+'A'));assert.throws(()=>decodePuzzle(id.slice(0,-5)));assert.equal(verifyWitness(row.d,row.paths,row.moves.slice(0,-1)),null);});
test('browser supply never silently repeats exhausted catalogue, supports explicit replay',()=>{const supply=createSupply(catalog,{read:()=>[],write:()=>{},spawn:()=>{throw Error('no worker');}}),stats=Object.fromEntries(catalog.map(b=>[b.id,true]));assert.equal(supply.pick('evil',stats),null);assert.ok(supply.pick('evil',stats,null,true));});
test('worker results are cached; timeout and cancellation do not block the next request',async()=>{const data=new Map(),workers=[];let mode='answer';const spawn=()=>{const worker={terminate(){this.dead=true;},postMessage(req){if(mode==='answer')queueMicrotask(()=>this.onmessage({data:{row:decodePuzzle(id)}}));}};workers.push(worker);return worker;};const supply=createSupply(catalog,{read:k=>data.get(k),write:(k,v)=>data.set(k,v),spawn,timeout:20});const result=await supply.fresh('easy');assert.equal(result.id,id);assert.deepEqual(data.get('generated-straighten-v3'),[id]);assert.equal(await supply.fresh('easy',{[id]:true}),null);mode='hang';const p=supply.fresh('easy');supply.cancel();assert.equal(await p,null);assert.ok(workers.at(-1).dead);assert.equal(await supply.fresh('easy'),null);mode='answer';const restored=createSupply(catalog,{read:k=>data.get(k),write:(k,v)=>data.set(k,v),spawn,timeout:20});assert.equal((await restored.validate(restored.find(id))).id,id);});
test('seeded generator produces replay-verified geometry distinct from bootstrap',()=>{const r=generateOne('easy',parents,{seed:5010,attempts:80,budget:90});assert.ok(r);assert.ok(verifyWitness(r.d,r.paths,r.moves));assert.ok(!parents.filter(b=>b.d==='easy').some(b=>canonicalKey(geometryFor('easy'),b.paths)===r.key));assert.deepEqual(decodePuzzle(encodePuzzle(r)).paths,r.paths);});

test('same-level Next joins a pending prefetch without restarting its deadline',async()=>{
 const workers=[],writes=new Map(),spawn=()=>{const w={terminate(){this.terminations=(this.terminations??0)+1;},postMessage(req){this.req=req;}};workers.push(w);return w;};
 const supply=createSupply(catalog,{read:k=>writes.get(k),write:(k,v)=>writes.set(k,v),spawn,timeout:1000});
 const prefetch=supply.fresh('easy');supply.cancelUnless('easy');const next=supply.fresh('easy');assert.equal(workers.length,1);assert.equal(workers[0].terminations,undefined);
 workers[0].onmessage({data:{row:decodePuzzle(id)}});assert.deepEqual(await next,await prefetch);assert.equal(workers[0].terminations,1);assert.equal(supply.busy,false);assert.deepEqual(writes.get('generated-straighten-v3'),[id]);assert.ok(supply.pool('easy').some(b=>b.id===id));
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

test('strict admission rejects pre-straightened strands; straighten counts as a clear',()=>{const g=geometryFor('easy'),ring=createGame(g,[[0,1],[8,9,10]]),normal=createGame(g,[[8,0,1]]);assert.equal(initialTangle(ring),false);assert.equal(initialTangle(normal),true);assert.equal(normal.tap(normal.initial,0).kind,'straighten');assert.equal(openingProfile(normal).clearRatio,1);assert.ok(shapePreference(g,[[8,0,1]])>shapePreference(g,[[0,1,2]]));});

test('obsolete generated-cache namespace is not eligible for new puzzle selection',()=>{const supply=createSupply(catalog,{read:k=>['generated','generated-untangle-v2','generated-untangle-v3','generated-straighten-v2'].includes(k)?[id]:[],write:()=>{},spawn:()=>{throw Error('no worker');}});assert.ok(!supply.pool('easy').some(b=>b.id===id));});

test('expanded offline catalogue meets the 10% structural diversity gate pairwise',async()=>{
 const {edges,minimumLayoutDistance,MIN_LAYOUT_DISTANCE}=await import('../research/diversity.mjs');
 for(const d of Object.keys(GATES)){const g=geometryFor(d),refs=[];for(const b of catalog.filter(b=>b.d===d)){assert.ok(minimumLayoutDistance(g,b.paths,refs)>=MIN_LAYOUT_DISTANCE-1e-9,b.id);refs.push(edges(b.paths));}}
});

test('clear-only opening counts newly unlocked radial escapes, not just initial taps',()=>{
 const g=geometryFor('easy'),game=createGame(g,[[0,8],[24,40]]);
 const p=openingProfile(game);assert.equal(p.escapes,1);assert.equal(p.clearRun,2);assert.equal(p.clearRatio,.5);assert.equal(p.clearRunRatio,1);assert.ok(outerExit(g,[24,40]));
});

test('the reported Evil free-escape layout is rejected by the new admission gate',()=>{
 const paths=[[51,83,84],[45,46,27,11],[9,8,0,1,2,3,4,5],[25,24,39,70],[81,49,50,82],[7,6,20,21,22,38],[96,64],[41,42,43,44,26,10],[69,68,67,66,65,97,98,99,100],[30,31,32,16,15,14],[78,79,47,48,80],[17,18,19,35,36,37],[101,102,103,71,40,72,73,74,75,76,77],[95,94,93,61,62,63],[12,28,29,13],[92,60,59,91],[57,58,90,89,88,56,55,87,86,54,53,85],[199,198,197,196,195,194,133,134,135,104,136],[143,142,141,140,139,138,105,106,107,108,144],[151,150,149,148,147,146,109,110,111,112,152],[159,158,157,156,155,154,113,114,115,116,160],[163,162,117,118,164],[169,168,167,166,119,120,121,170],[175,174,173,172,122,123,124,176],[183,182,181,180,179,178,125,126,127,128,184],[191,190,189,188,187,186,129,130,131,132,192],[322,323,324,325,326,262,261,260,259,258,257,321],[316,317,318,319,320,256,255,254,253,252,251,315],[310,311,312,313,314,250,249,248,247,246,245,309],[304,305,306,307,308,244,243,242,241,240,239,303],[298,299,300,301,302,238,237,236,235,234,233,297],[292,293,294,295,296,232,231,230,229,228,227,291],[286,287,288,289,290,226,225,224,223,222,221,285],[280,281,282,283,284,220,219,218,217,216,215,279],[274,275,276,277,278,214,213,212,211,210,209,273],[268,269,270,271,272,208,207,206,205,204,203,267],[264,265,266,202,201,200,263,327]];
 const game=createGame(lattice([8,16,16,32,32,32,64,64,64]),paths),p=openingProfile(game);assert.equal(p.escapes,11);assert.equal(paths.length,37);assert.equal(admission('evil',paths),null);
});

test('nine-ring Evil portable tokens cannot be mistaken for compact U3-X saves',()=>{
 const b=parents.find(b=>b.d==='evil'),token=encodePuzzle(b);assert.ok(token.startsWith('U4-X-'));assert.equal(isPortable(token.replace('U4-X-','U3-X-')),false);assert.deepEqual(decodePuzzle(token).paths,b.paths);assert.ok(verifyWitness(b.d,b.paths,b.moves));
});
