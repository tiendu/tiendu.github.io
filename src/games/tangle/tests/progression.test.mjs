import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {geometryFor} from '../engine/geometry.mjs';import {createGame} from '../engine/engine.mjs';
import {progressionProfile,sustainedGate,clearClosure} from '../research/progression.mjs';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8')),catalog=read('../data/catalog.json'),certs=read('../research/certificates.json').boards;
test('Evil uses the native nine-ring lattice and connects inner and outer regions',()=>{
 const g=geometryFor('hard'),evil=geometryFor('evil');assert.equal(g.nodes.length,200);assert.equal(evil.nodes.length,328);assert.equal(evil.rings.length,9);
 for(const b of catalog.filter(b=>b.d==='evil')){assert.ok(b.paths.some(p=>p.some(n=>n<200)&&p.some(n=>n>=200)),b.id);assert.ok(b.paths.filter(p=>Math.max(...p.map(n=>evil.nodes[n].ring))-Math.min(...p.map(n=>evil.nodes[n].ring))>=2).length>=4,b.id);}
});
test('every published progression profile is reproducible, including late shift proof for Evil',()=>{
 for(const b of catalog){const c=certs.find(c=>c.id===b.id),game=createGame(geometryFor(b.d),b.paths),p=progressionProfile(game,c.moves);assert.deepEqual(p,c.progression,b.id);assert.ok(sustainedGate(b.d,p),b.id);assert.ok(p.samples[0].requiresShift);assert.equal(p.phaseShifts.reduce((a,b)=>a+b,0),c.shifts);assert.equal(p.straightenRatio,c.straightened/b.paths.length);if(b.d==='evil'){assert.ok(p.samples.every(s=>s.requiresShift));assert.ok(p.straightenRatio>=.75);assert.ok(p.unlockEvents>=2);for(const policy of ['greedy','escape-first','straighten-first','peeling'])assert.ok(c[policy].wins<=3,b.id);}assert.throws(()=>progressionProfile(game,c.moves.slice(0,-1)));}
});
test('clear closure cannot move a non-clearing blocker',()=>{
 const b=catalog.find(b=>b.d==='hard'),g=createGame(geometryFor(b.d),b.paths),before=g.initial.slice(),r=clearClosure(g,g.initial);assert.deepEqual(g.initial,before);assert.ok(r.remaining>0);assert.equal(r.removed+r.remaining,b.paths.length);
});

test('Evil requires more certified disjoint blocking cycles than the current Hard catalogue and passes all five policies on two seeds',async()=>{
 const {interactionProof,evilChallenge,EVIL_CHALLENGE}=await import('../research/interaction.mjs');
 const hard=catalog.filter(b=>b.d==='hard'),evil=catalog.filter(b=>b.d==='evil');
 const hardBounds=hard.map(b=>{const p=interactionProof(createGame(geometryFor(b.d),b.paths));assert.deepEqual(p,certs.find(c=>c.id===b.id).interaction);return p.mandatoryDistinctShifts;});
 for(const b of evil){const game=createGame(geometryFor(b.d),b.paths),c=evilChallenge(game);assert.ok(c,b.id);assert.deepEqual(c,certs.find(c=>c.id===b.id).challenge,b.id);assert.ok(c.proof.mandatoryDistinctShifts>Math.max(...hardBounds),b.id);const used=new Set();for(const cycle of c.proof.cycles){assert.ok(cycle.length>=2);for(let k=0;k<cycle.length;k++){const i=cycle[k],j=cycle[(k+1)%cycle.length];assert.ok(!used.has(i));used.add(i);const alone=game.initial.map(()=>-1);alone[i]=game.initial[i];assert.equal(game.tap(alone,i).to,-1);alone[j]=game.initial[j];assert.notEqual(game.tap(alone,i).to,-1);}}for(const panel of c.panels)for(const wins of Object.values(panel.wins))assert.ok(wins<=EVIL_CHALLENGE.maxWins);}
});

test('interrupted difficulty checks fail closed instead of admitting incomplete panels',async()=>{
 const {evilChallenge,interactionProof}=await import('../research/interaction.mjs');const {policyTrials}=await import('../research/factory.mjs');const b=catalog.find(b=>b.d==='evil'),game=createGame(geometryFor('evil'),b.paths);
 assert.equal(interactionProof(game,{shouldStop:()=>true}),null);assert.equal(evilChallenge(game,{shouldStop:()=>true}),null);
 assert.deepEqual(policyTrials(game,{trials:24,shouldStop:()=>true}),{trials:0,wins:0,incomplete:true});
});
