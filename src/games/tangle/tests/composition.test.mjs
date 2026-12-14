import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {geometryFor} from '../engine/geometry.mjs';
import {createGame,replay} from '../engine/engine.mjs';
import {composeEvilProposal,generateEvilComposition} from '../research/compose-evil.mjs';
import {verifyWitness} from '../research/live-quality.mjs';
import {rng} from '../research/factory.mjs';
import {edges,minimumLayoutDistance} from '../research/diversity.mjs';
import {decodePuzzle,encodePuzzle} from '../client/portable.mjs';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const certs=new Map(read('../research/certificates.json').boards.map(b=>[b.id,b])),parents=read('../data/catalog.json').map(b=>({...b,moves:certs.get(b.id).moves})),priors=read('../research/composition-priors.json');
const g=geometryFor('evil');
test('composition priors point only to existing certified Hard cores and Evil shells',()=>{
 for(const id of priors.coreIds)assert.equal(parents.find(b=>b.id===id)?.d,'hard');
 for(const id of priors.shellIds)assert.equal(parents.find(b=>b.id===id)?.d,'evil');
});
test('composition preserves parent paths, legal adjacent edges and an actual radial bridge',()=>{
 const core=parents.find(b=>b.id===priors.coreIds[0]),shell=parents.find(b=>b.id===priors.shellIds[0]),before=JSON.stringify([core,shell]),random=rng(12591);let candidate=null;
 for(let i=0;i<128&&!candidate;i++)candidate=composeEvilProposal(g,core,shell,random);
 assert.ok(candidate);assert.equal(JSON.stringify([core,shell]),before);assert.equal(new Set(candidate.paths.flat()).size,candidate.paths.flat().length);
 for(const p of candidate.paths)for(let j=1;j<p.length;j++)assert.notEqual(g.edge(p[j-1],p[j]),undefined);
 const bridges=candidate.paths.filter(p=>p.some(n=>g.nodes[n].ring<=7)&&p.some(n=>g.nodes[n].ring>=8));assert.equal(candidate.bridges,bridges.length);assert.ok(bridges.length);
 assert.ok(candidate.hintA.every(i=>i>=0&&i<core.paths.length));assert.ok(candidate.hintB.every(i=>i>=core.paths.length&&i<candidate.paths.length));
});
test('composition does not publish if the deadline has passed',()=>{
 assert.equal(generateEvilComposition(parents,{...priors,shouldStop:()=>true}),null);
});
test('seeded composition on full catalogue obeys exact replay, novelty and Apex panels',()=>{
 const r=generateEvilComposition(parents,{...priors,seed:942283,attempts:320,budget:90});assert.ok(r);
 assert.equal(r.d,'evil');assert.ok(replay(createGame(g,r.paths),r.moves));
 assert.ok(minimumLayoutDistance(g,r.paths,parents.filter(b=>b.d==='evil').map(b=>edges(b.paths)))>=.10-1e-9);
 const decoded=decodePuzzle(encodePuzzle(r)),v=verifyWitness(decoded.d,decoded.paths,decoded.moves);assert.ok(v);assert.deepEqual(v.challenge,r.metrics.challenge);
});
