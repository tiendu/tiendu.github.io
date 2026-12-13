import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {geometryFor} from '../engine/geometry.mjs';
import {createGame,replayState} from '../engine/engine.mjs';
import {rng,canonicalKey} from '../research/factory.mjs';
import {rewire,strategicProfile,buildStrategic} from '../research/quality.mjs';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const catalog=read('../data/catalog.json'),certs=read('../research/certificates.json').boards;
const sample=catalog.find(b=>b.id==='T4-E-b54c6672117e'),witness=certs.find(c=>c.id===sample.id).moves,g=geometryFor(sample.d);
test('rewiring preserves occupied nodes, arrow count and adjacency without mutating the input',()=>{
 const original=JSON.stringify(sample.paths),random=rng(77),nodes=sample.paths.flat().sort((a,b)=>a-b);let changed=0;
 for(let i=0;i<100;i++){const p=rewire(g,sample.paths,random);if(!p)continue;assert.deepEqual(p.flat().sort((a,b)=>a-b),nodes);assert.equal(p.length,sample.paths.length);assert.ok(p.every(a=>a.length>=2&&a.slice(1).every((n,j)=>g.edge(n,a[j])!==undefined)));if(canonicalKey(g,p)!==canonicalKey(g,sample.paths))changed++;}
 assert.ok(changed>0);assert.equal(JSON.stringify(sample.paths),original);
});
test('strategic flexibility records two replayable victories for an initially tangled angular strand',()=>{
 const game=createGame(g,sample.paths),r=strategicProfile(game,witness,{budget:90}),baseline=replayState(game,witness);assert.ok(r.flexible.length>0);
 for(const f of r.flexible){const end=replayState(game,f.moves);assert.ok(game.solved(end));assert.ok(game.models[f.id].angular&&!game.models[f.id].isCircular(0));assert.notEqual(baseline[f.id]<0,end[f.id]<0);const kept=baseline[f.id]>=0?baseline:end;assert.ok(game.models[f.id].isCircular(kept[f.id]));}
 assert.deepEqual(r,strategicProfile(game,witness,{budget:90}));
});
test('budget exhaustion is not a proof of an inflexible strand; invalid witnesses rejected',()=>{
 const game=createGame(g,sample.paths),r=strategicProfile(game,witness,{budget:1});assert.equal(r.status,'budget');assert.equal(r.flexible.length,0);assert.equal(r.visited,1);assert.throws(()=>strategicProfile(game,[],{budget:1}),/Invalid winning witness/);assert.throws(()=>strategicProfile(game,witness,{budget:0}),/Invalid strategic budget/);
});
test('strategic generation deterministic and admits only replayable nonterminal boards',()=>{
 const seeds=[{paths:sample.paths,moves:witness}],options={seed:42,attempts:12,budget:60,clearBudget:80,beam:4,familyCap:2},a=buildStrategic(g,seeds,options);assert.deepEqual(a,buildStrategic(g,seeds,options));assert.ok(a.candidates.length<=2);assert.ok(a.accepted>=1);
 for(const c of a.candidates){const game=createGame(g,c.paths);assert.ok(!game.solved(game.initial));assert.ok(game.solved(replayState(game,c.moves)));}
});
test('certificate reuse refuses changed benchmark options before writing any output',async()=>{
 const {spawnSync}=await import('node:child_process'),{mkdtempSync,existsSync,rmSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path'),{fileURLToPath}=await import('node:url');
 const dir=mkdtempSync(join(tmpdir(),'tangle-reuse-')),out=join(dir,'catalog.json'),cert=join(dir,'certs.json');
 try{const p=spawnSync(process.execPath,[fileURLToPath(new URL('../research/catalog-cli.mjs',import.meta.url)),'--include-current=true','--reuse-current-certificates=true','--per-level=40','--trials=99',`--catalog=${out}`,`--certificates=${cert}`],{encoding:'utf8'});assert.notEqual(p.status,0);assert.match(p.stderr,/matching benchmark options/);assert.ok(!existsSync(out));assert.ok(!existsSync(cert));}finally{rmSync(dir,{recursive:true,force:true});}
});
