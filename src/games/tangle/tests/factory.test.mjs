import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {geometryFor} from '../engine/geometry.mjs';
import {separation} from '../engine/physics.mjs';
import {createGame,solve,replayState} from '../engine/engine.mjs';
import {canonicalKey,certifyCandidate,firstActionRecovery,policyTrials,buildFactory} from '../research/factory.mjs';
const g=geometryFor('easy');
const read=path=>JSON.parse(readFileSync(new URL(path,import.meta.url),'utf8'));
const catalogue=read('../data/catalog.json'),certs=read('../research/certificates.json');
function safe(game,state){for(let i=0;i<state.length;i++)if(state[i]>=0)for(let j=0;j<i;j++)if(state[j]>=0){assert.ok(separation(game.models[i].ink(state[i]),game.models[j].ink(state[j])).lo>0,`overlap: ${state} ${i} ${j}`);}}
function legalSteps(game,s){return s.flatMap((k,id)=>{if(k<0)return [];const m=game.tap(s,id);return m.state===s?[]:[m];});}
test('strict victory rejects incomplete or invalid checkpoint vectors',()=>{
 const game=createGame(g,[[0,1],[3,4]]);assert.ok(game.solved(game.initial));assert.ok(!game.solved([]));assert.ok(!game.solved([0]));assert.ok(!game.solved([0,999]));assert.ok(!game.solved(Array(2)));assert.throws(()=>createGame(g,[[0,999]]),/Invalid paths/);assert.throws(()=>solve(game,{start:[0]}),/Invalid solver start/);
});
test('canonical identity ignores path order, common rotation and reflection',()=>{
 const p=[[8,0,1],[5,6],[24,25]],rotate=n=>{const r=g.nodes[n].ring-1,l=g.levels[r],j=l.indexOf(n);return l[(j+l.length/8)%l.length];},reflect=n=>{const r=g.nodes[n].ring-1,l=g.levels[r],j=l.indexOf(n);return l[(l.length-j)%l.length];};
 assert.equal(canonicalKey(g,p),canonicalKey(g,p.map(a=>a.map(rotate)).reverse()));assert.equal(canonicalKey(g,p),canonicalKey(g,p.map(a=>a.map(reflect))));assert.notEqual(canonicalKey(g,p),canonicalKey(g,[p[0].slice().reverse(),...p.slice(1)]));
});
test('bounded solver can start from any actual first move; recovery partitions outcomes',()=>{
 const game=createGame(g,[[8,0,1],[5,6],[24,25]]),r=firstActionRecovery(game,{budget:100});assert.ok(r.total);assert.equal(r.total,r.solved+r.exhausted+r.budget);for(const m of legalSteps(game,game.initial)){const r=solve(game,{start:m.state,budget:100});if(r.status==='solved'){let s=m.state;for(const x of r.moves){const a=game.tap(s,x.id);assert.equal(a.kind,x.kind);s=a.state;}assert.ok(game.solved(s));}}
});
test('certifier rejects already ordered boards and verifies all returned witness metrics',()=>{
 assert.equal(certifyCandidate(g,[[0,1],[3,4]]),null);const p=catalogue.find(b=>b.d==='easy').paths,r=certifyCandidate(g,p,{trials:8,seed:17,recoveryBudget:100});assert.ok(r);assert.equal(r.clearOnly,'exhausted');assert.ok(r.straightened>=1);assert.equal(r.terminal.tangled,0);assert.equal(r.terminal.remaining,0);const game=createGame(g,p);assert.deepEqual(r.random,policyTrials(game,{trials:8,seed:17}));
});
test('seeded factory deterministic, does not mutate seeds, every admitted board has a witness',()=>{
 const p=catalogue.find(b=>b.d==='easy'),cert=certs.boards.find(b=>b.id===p.id),seeds=[{paths:p.paths,moves:cert.moves}],snapshot=JSON.stringify(seeds),opts={seed:42,attempts:8,budget:80,clearBudget:100,beam:2,trials:3};
 const a=buildFactory(g,seeds,opts),b=buildFactory(g,seeds,opts);assert.deepEqual(a,b);assert.equal(JSON.stringify(seeds),snapshot);assert.ok(a.candidates.length);for(const c of a.candidates){const game=createGame(g,c.paths);assert.ok(game.solved(replayState(game,c.moves)));assert.ok(!game.solved(game.initial));}
});
test('exhaustive reachable states of small two-strand boards: monotone moves, no overlap or premature victory',()=>{
 // Enumerate all unordered pairs of these 24 oriented local paths, then all
 // reachable checkpoints. Invalid starting geometries are deliberately rejected.
 const paths=Array.from({length:8},(_,i)=>[[i,(i+1)%8],[(i+1)%8,i],[i,8+2*i]]).flat();let boards=0,states=0;
 for(let i=0;i<paths.length;i++)for(let j=0;j<i;j++){
  let game;try{game=createGame(g,[paths[i],paths[j]]);}catch{continue;}boards++;const queue=[game.initial],seen=new Set();
  while(queue.length){const s=queue.pop(),key=game.key(s);if(seen.has(key))continue;seen.add(key);states++;safe(game,s);
   if(game.solved(s)){assert.equal(legalSteps(game,s).length,0);continue;}
   for(const m of legalSteps(game,s)){assert.ok(m.to===-1||m.to>s[m.id]);assert.ok(m.state.every((k,id)=>id===m.id||k===s[id]));queue.push(m.state);}
  }
 }
 assert.ok(boards>=100);assert.ok(states>=boards);console.log(`Exhaustive fixture: ${boards} boards, ${states} reachable states`);
});
test('all published preview boards replay on final engine, all live shafts stay collision-free',()=>{
 assert.equal(catalogue.length,certs.boards.length);assert.equal(new Set(catalogue.map(b=>b.id)).size,catalogue.length);
 for(const d of ['easy','medium','hard','evil'])assert.ok(catalogue.some(b=>b.d===d));
 for(const b of catalogue){const cert=certs.boards.find(c=>c.id===b.id),geom=geometryFor(b.d),game=createGame(geom,b.paths);assert.ok(cert);assert.ok(!game.solved(game.initial));assert.ok(cert.straightened>0);assert.ok(cert.occupancy>=certs.policy.minOccupancy);assert.equal(cert.occupancy,new Set(b.paths.flat()).size/geom.nodes.length);let s=game.initial;for(const x of cert.moves){assert.ok(!game.solved(s));const m=game.tap(s,x.id);assert.equal(m.kind,x.kind);assert.notStrictEqual(m.state,s);s=m.state;safe(game,s);}assert.ok(game.solved(s));assert.deepEqual(game.metrics(s),cert.terminal);assert.equal(cert.terminal.remaining,0);if(cert.clearOnly==='exhausted')assert.equal(solve(game,{policy:'clear-only',budget:certs.policy.clearBudget}).status,'exhausted');}
});
test('seed-free ring construction can create nonterminal replay-certified boards',()=>{
 const r=buildFactory(g,[],{seed:901,attempts:48,budget:150,clearBudget:200,trials:0,beam:2});assert.ok(r.candidates.length);for(const c of r.candidates){const game=createGame(g,c.paths);assert.ok(c.initial.tangled>=2);assert.ok(c.straightened>0);assert.ok(game.solved(replayState(game,c.moves)));}
});

test('final catalogue has no exact common lattice symmetry duplicates',()=>{
 for(const d of ['easy','medium','hard','evil']){const rows=catalogue.filter(b=>b.d===d),g=geometryFor(d);assert.equal(new Set(rows.map(b=>canonicalKey(g,b.paths))).size,rows.length);}
});

test('adversarial policies replay deterministically and retain distinct outcome metrics',async()=>{
 const {POLICIES}=await import('../research/factory.mjs'),game=createGame(g,[[8,0,1],[5,6]]);for(const policy of POLICIES){const opts={policy,trials:6,seed:23};const a=policyTrials(game,opts);assert.deepEqual(a,policyTrials(game,opts));assert.equal(a.trials,a.wins+a.deadEnds);if(a.wins){assert.equal(a.meanRetainedRatio,0);assert.ok(a.meanNewlyStraightenedRatio>=0&&a.meanNewlyStraightenedRatio<=1);assert.ok(a.meanRetainedRatio<=1);}else assert.equal(a.meanRetainedRatio,null);}assert.throws(()=>policyTrials(game,{policy:'unknown'}));
});

test('offline motion audit checks interpolated geometry and rejects corrupt certificates',async()=>{
 const {auditWitness}=await import('../research/audit.mjs'),b=catalogue.find(x=>x.d==='easy'),c=certs.boards.find(x=>x.id===b.id),r=auditWitness(b,c,{step:.12});
 assert.ok(r.samples>r.moves);assert.ok(r.comparisons>0);assert.throws(()=>auditWitness(b,{...c,id:'wrong'}),/identity/);assert.throws(()=>auditWitness(b,{...c,moves:[]}),/did not untangle/);
});

test('catalogue expansion refuses a quota that would discard published seeds',async()=>{
 const {spawnSync}=await import('node:child_process'),{mkdtempSync,existsSync,rmSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path'),{fileURLToPath}=await import('node:url');
 const dir=mkdtempSync(join(tmpdir(),'tangle-quota-')),out=join(dir,'catalog.json'),cert=join(dir,'certificates.json');
 try{const p=spawnSync(process.execPath,[fileURLToPath(new URL('../research/catalog-cli.mjs',import.meta.url)),'--include-current=true','--per-level=1',`--catalog=${out}`,`--certificates=${cert}`],{encoding:'utf8'});assert.notEqual(p.status,0);assert.match(p.stderr,/would drop existing easy seeds/);assert.ok(!existsSync(out));assert.ok(!existsSync(cert));}finally{rmSync(dir,{recursive:true,force:true});}
});
