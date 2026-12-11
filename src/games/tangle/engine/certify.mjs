import {createEngine,exactAudit} from './src/engine.mjs';
import {evaluate,transforms,signature,edges} from './src/elite.mjs';
import {fairness,gameplayAudit} from './src/gameplay.mjs';
import {difficultyOK} from './constraints.mjs';
import {openingGate,verifyTrap,stableBand,reachableStates} from './audit-helpers.mjs';
import {fromPaths} from './progressive.mjs';
import {checkpoints} from './lineage.mjs';
import {logical,logicalDistance,behavior,behaviorDistance} from './diversity.mjs';
import {structural} from './density.mjs';
import {fromBoard} from './density-challenger.mjs';
import {inspect} from './traps.mjs';
import {rng} from './src/geometry.mjs';
const seeds=Array.from({length:8},(_,i)=>509999+i*401);
export function discoverTrap(b,g,models,{limit=160,seed=509000}={}){
 const r=rng(seed),data=fromBoard(b,g),enumeration=reachableStates(b),branch=enumeration.states.filter(a=>a.length>=6&&a.length<=40).map(remaining=>({remaining,legal:remaining.filter(i=>data.ref(i,new Set(remaining))),depth:42-remaining.length})).filter(s=>s.legal.length>1).map(s=>({s,t:r()})).sort((a,b)=>a.t-b.t);
 let scanned=0;for(const {s} of branch.slice(0,limit)){scanned++;const z=inspect(data,s,models,509139+scanned*7919).best.delayed;if(z&&z.horizon>=4){const w={state:s.remaining,a:z.a,b:z.b};if(verifyTrap(b,g,models,w,seeds)?.pass===8)return w;}}
 return null;
}
export async function certify(paths,{witness=null,replayExisting=false,scan=0,ref,models}={}){
 const e=createEngine('evil',{sparse:true}),g=e.g,ts=transforms(g);
 g.validatePaths(paths,42);const b=e.assess(paths),construction=fromPaths(paths,g);if(!b||!construction)throw Error('Invalid constructive geometry');
 if(JSON.stringify(construction.deps)!==JSON.stringify(b.deps.map(ds=>ds.slice().sort((a,b)=>a-b))))throw Error('Physics mismatch');
 const op=openingGate(b,g),f=fairness(b,g),m=[509131,509431].map(s=>evaluate(b,g,48,s)),legacy=m.every(z=>difficultyOK(z,f))&&new Set(b.kinds).size===4,ex=exactAudit(b,g,100000),ga=gameplayAudit(b,g,100000),near={geometry:1,logic:1,behavior:1},shape=edges(paths,g,ts),logic=await logical(b.deps),bh=behavior(evaluate(b,g,24,509431),42);
 for(const x of ref.boards){if(replayExisting&&x.id==='v50-evil-390107'&&signature(paths,ts)===signature(x.paths,ts))continue;near.geometry=Math.min(near.geometry,structural(shape,edges(x.paths,g,ts)));near.logic=Math.min(near.logic,logicalDistance(logic,x.fp.logic));near.behavior=Math.min(near.behavior,behaviorDistance(bh,x.fp.behavior,ref.scale));}
 const novel=near.geometry>=.1&&near.logic>=ref.cut.logic&&near.behavior>=ref.cut.behavior;
 if(!witness&&scan>0&&legacy&&op.pass&&novel&&ex.complete&&ga.complete)witness=discoverTrap(b,g,models.historical,{limit:scan});
 const trap=witness?verifyTrap(b,g,models.historical,witness,seeds):null,newModelTrap=witness?verifyTrap(b,g,models.independent,witness,seeds):null;
 const profiles=checkpoints.map(n=>{const p=e.assess(paths.slice(0,n)),scores=[509131,509431].map(s=>evaluate(p,g,24,s).absolute),f=fairness(p,g);return {n,scores,band:stableBand(scores),fair:f.grazingHits+f.grazingMisses<=2,kinds:new Set(p.kinds).size,exact:exactAudit(p,g,100000).complete,game:gameplayAudit(p,g,100000).complete};});
 return {pass:legacy&&op.pass&&novel&&ex.complete&&ga.complete&&trap?.pass===8&&newModelTrap?.pass===8,independentTrapPass:newModelTrap?.pass===8,legacy,absolute:m.map(z=>z.absolute),floor:m.map(z=>z.floor),fairness:f,opening:op,exact:ex.complete,game:ga.complete,states:ex.states,near,novel,trap,newModelTrap,profiles};
}
