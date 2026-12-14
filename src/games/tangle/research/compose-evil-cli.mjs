// Offline composition experiment: combine independently certified core and shell
// motifs, extend a tail across the seam, and certify maximal-tap transitions.
// Neither local certificates nor a path partition imply global solvability.
import {readFileSync,writeFileSync} from 'node:fs';
import {geometryFor} from '../engine/geometry.mjs';
import {createSearchCache} from '../engine/engine.mjs';
import {admission,verifyWitness} from './live-quality.mjs';
import {progressionProfile,sustainedGate} from './progression.mjs';
import {evilChallenge,interactionProof} from './interaction.mjs';
import {canonicalKey,rng} from './factory.mjs';
import {edges,minimumLayoutDistance} from './diversity.mjs';
import {composeEvilProposal,repairComposition} from './compose-evil.mjs';
const opts=Object.fromEntries(process.argv.slice(2).map(s=>s.replace(/^--/,'').split('=')));
if(!opts.output)throw Error('Provide --output=NEW_FILE');
const seed=Number(opts.seed??9012),attempts=Number(opts.attempts??300),budget=Number(opts.budget??100),limit=Number(opts.limit??10);
if(![seed,attempts,budget,limit].every(Number.isSafeInteger)||Math.min(attempts,budget,limit)<1)throw Error('Invalid options');
const g=geometryFor('evil'),random=rng(seed),pick=a=>a[Math.floor(random()*a.length)],cache=createSearchCache(g);
const read=f=>JSON.parse(readFileSync(new URL(f,import.meta.url),'utf8'));
const certs=new Map(read('./certificates.json').boards.map(b=>[b.id,b])),catalog=read('../data/catalog.json');
const subset=(b,key)=>!opts[key]||opts[key].split(',').includes(b.id);
const cores=catalog.filter(b=>b.d==='hard'&&certs.get(b.id).progression.straightenRatio>=.64&&subset(b,'cores')),shells=catalog.filter(b=>b.d==='evil'&&subset(b,'shells'));
if(!cores.length||!shells.length)throw Error('No matching parents');
const extra=opts.references?JSON.parse(readFileSync(opts.references,'utf8')).flatMap(r=>r.candidates):[];
const refs=[...catalog.filter(b=>b.d==='evil'),...extra].map(b=>edges(b.paths)),seen=new Set(),out=[];let proposed=0,admitted=0,solved=0,profiled=0,proved=0;
for(let i=0;i<attempts&&out.length<limit;i++){
 const core=pick(cores),shell=pick(shells);
 const c=composeEvilProposal(g,{...core,moves:certs.get(core.id).moves},{...shell,moves:certs.get(shell.id).moves},random);if(!c)continue;proposed++;const key=canonicalKey(g,c.paths);if(seen.has(key))continue;seen.add(key);
 const distance=minimumLayoutDistance(g,c.paths,refs);if(distance<.10-1e-9)continue;
 const a=admission('evil',c.paths,{cache});if(!a)continue;admitted++;
 const m=repairComposition(a.game,c.hintA,c.hintB,random,budget);if(!m)continue;solved++;
 const p=progressionProfile(a.game,m);if(!sustainedGate('evil',p))continue;profiled++;
 const proof=interactionProof(a.game);if(proof.mandatoryDistinctShifts<3)continue;proved++;
 if(!evilChallenge(a.game,{proof}))continue;
 const v=verifyWitness('evil',c.paths,m);if(!v)continue;
 out.push({paths:c.paths,moves:m,occupancy:a.occupancy,parents:c.parents,bridges:c.bridges,proof,progression:p,challenge:v.challenge});refs.push(edges(c.paths));console.log(JSON.stringify({accepted:out.length,parents:c.parents,distance,cycles:proof.mandatoryDistinctShifts}));
}
writeFileSync(opts.output,JSON.stringify([{d:'evil',seed,attempts,proposed,admitted,solved,profiled,proved,candidates:out}],null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({proposed,admitted,solved,profiled,proved,accepted:out.length}));
