import test from 'node:test';
import assert from 'node:assert/strict';
import {lattice,PROFILES,shape,contact} from '../engine/strict/physics.mjs';
import {audit} from '../engine/strict/generator.mjs';
import {gate,metrics} from '../engine/balanced/balance.mjs';
import {canonical} from '../engine/balanced/canonical.mjs';
import {LAYOUTS} from '../engine/balanced/layouts.mjs';
import {catalogSize,fromCatalog,seedFor,parseSeed,generatePuzzle,legal,reachable,singleThreadSize,singleThreadSeed} from '../engine/balanced/puzzle.mjs';
import {createBuffer} from '../client/puzzle-buffer.mjs';
import {readSession,saveSession,recordClear} from '../client/session.mjs';
import {newPenalty} from '../client/penalty.mjs';
import {readFileSync} from 'node:fs';
const seed=i=>seedFor('evil','S',i);
const store=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)}};
test('S seed namespace is bounded and does not affect legacy C/R catalogue',()=>{
 assert.equal(singleThreadSize(),24);assert.equal(catalogSize('evil'),20);assert.equal(catalogSize('hard'),24);
 assert.deepEqual(parseSeed('https://example.test/?seed=t2b-x-s00000000'),{d:'evil',kind:'S',n:0,seed:seed(0)});
 assert.equal(parseSeed(seed(24)),null);assert.equal(parseSeed('T2B-H-S00000000'),null);assert.throws(()=>seedFor('easy','S',0));assert.equal(generatePuzzle(seed(0)),null);
 assert.deepEqual(fromCatalog(seed(0)),fromCatalog(seed(0)));assert.throws(()=>fromCatalog(seed(24)));
});
test('all S boards have independently certified physical geometry, witnessed contacts and exactly 42 forced moves',()=>{
 const seen=new Set();const normal=new Set(Array.from({length:catalogSize('evil')},(_,i)=>fromCatalog(seedFor('evil','C',i)).fingerprint));
 for(let i=0;i<singleThreadSize();i++){
  const b=fromCatalog(seed(i)),g=lattice(LAYOUTS.evil),a=audit(g,b.paths,PROFILES.strict);
  assert.equal(b.arrows.length,42);assert.ok(a.pass,b.seed);assert.ok(gate(metrics(g,b.paths)),b.seed);assert.equal(new Set(b.paths.flat()).size,b.paths.flat().length);assert.equal(b.fingerprint,'evil:'+canonical(g,b.paths));assert.ok(!seen.has(b.fingerprint));assert.ok(!normal.has(b.fingerprint));seen.add(b.fingerprint);
  const shapes=b.paths.map(p=>shape(g,p));for(const x of b.arrows){assert.deepEqual(x.deps,a.deps[x.id]);for(const j of x.deps){const c=contact(g,shapes[x.id],shapes[j]);assert.ok(c.possible!==null&&c.certain!==null&&c.possible<=c.certain+1e-8)}}
  const alive=new Set(b.arrows.map(x=>x.id));while(alive.size){assert.ok(reachable(b,[...alive]));const moves=b.arrows.filter(x=>alive.has(x.id)&&legal(x,alive));assert.equal(moves.length,1,b.seed);alive.delete(moves[0].id)}
 }
});
test('S selection visits each board before recycling; never repeats the previous board',()=>{
 const seen=new Set();let prev=null,family=null;for(let i=0;i<48;i++){const next=singleThreadSeed(seen,()=>0,family,prev);assert.notEqual(next,prev);if(i<24)assert.ok(!seen.has(next));seen.add(next);prev=next;family=fromCatalog(next).family}assert.equal(seen.size,24);
});
test('Single Thread buffer cancels old worker, uses no worker, restores S from URL, and exits to regular generation',async()=>{
 let workers=[];const b=createBuffer({storage:store(),hidden:()=>false,randomSeed:()=>630040,makeWorker:()=>{const w={terminate(){this.dead=true},postMessage(x){this.data=x}};workers.push(w);return w}});
 b.next('evil');b.setEnabled(true);assert.equal(workers.length,1);
 const s=b.next('single');assert.equal(workers[0].dead,true);assert.match(s.seed,/^T2B-X-S/);b.setEnabled(true);assert.equal(workers.length,1);assert.notEqual(b.next().seed,s.seed);
 assert.deepEqual(await b.open('https://example.test/?seed='+s.seed),s);assert.equal(workers.length,1);await assert.rejects(b.open(seed(24)),/Invalid/);assert.match(b.next().seed,/^T2B-X-S/);
 const regular=b.next('evil');assert.match(regular.seed,/^T2B-X-C/);assert.equal(workers.length,2);assert.match(workers[1].data.seed,/^T2B-X-R/);b.setEnabled(false);
});
test('S progress and scores persist separately without resetting old stats',()=>{
 const storage=store(),s=readSession(storage),b=fromCatalog(seed(0)),old=fromCatalog(seedFor('evil','C',0));
 recordClear(s,old,1000,0);recordClear(s,b,2000,1);s.sound=true;s.round={seed:b.seed,left:b.arrows.map(x=>x.id),errors:0,elapsed:500,penalty:newPenalty()};saveSession(s,storage);
 const r=readSession(storage);assert.equal(r.round.seed,b.seed);assert.equal(r.stats.evil.clears,1);assert.equal(r.stats.single.clears,1);assert.equal(r.best[b.seed],2000);assert.equal(r.best[old.seed],1000);assert.ok(r.sound);
 s.round.seed=seed(24);saveSession(s,storage);assert.equal(readSession(storage).round,null);
});
test('blind study is 24 unique physical boards, excludes S candidates, and has no external fetches',()=>{
 const html=readFileSync(new URL('../../../../public/games/tangle-lab.html',import.meta.url),'utf8');const data=JSON.parse(html.match(/const boards=(\[.*?\]);let paths,deps,g,shapes,models;/s)[1]);assert.equal(data.length,24);const selected=new Set(Array.from({length:24},(_,i)=>fromCatalog(seed(i)).fingerprint));const seen=new Set();let forced=0;
 for(const b of data){const g=lattice(LAYOUTS.evil),a=audit(g,b.paths,PROFILES.strict);assert.ok(a.pass);assert.ok(gate(metrics(g,b.paths)));assert.equal(b.paths.length,42);assert.equal(new Set(b.paths.flat()).size,b.paths.flat().length);assert.deepEqual(a.deps.map(x=>[...x].sort((a,b)=>a-b)),b.deps.map(x=>[...x].sort((a,b)=>a-b)));const k='evil:'+canonical(g,b.paths);assert.ok(!selected.has(k));assert.ok(!seen.has(k));seen.add(k);const alive=new Set(b.paths.map((_,i)=>i));let unique=true;while(alive.size){const q=[...alive].filter(i=>a.deps[i].every(j=>!alive.has(j)));assert.ok(q.length);if(q.length!==1)unique=false;alive.delete(q[0])}forced+=+unique}
 assert.equal(forced,18);assert.doesNotMatch(html,/<script[^>]+src=|\bfetch\s*\(|\bXMLHttpRequest\b|\bsendBeacon\s*\(/i);
});
