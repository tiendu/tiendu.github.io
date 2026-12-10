import {geometry} from './geometry.mjs';
import {diagnostics} from './connectivity.mjs';
import {variants,distance} from './distance.mjs';
export function select(seed,engine,catalogue,candidates,baseline){
 const geo=geometry(engine.profile),n=engine.profile.count,refs=catalogue.map(a=>variants(a,geo.N)),anchorId=(seed>>>0)%refs.length,anchor=refs[anchorId];
 const items=candidates.map(c=>{const v=variants(c.arrows,geo.N),ds=refs.map(ref=>distance(v,ref));return {...c,v,novelty:Math.min(...ds),lineage:ds.indexOf(Math.min(...ds)),affinity:1-distance(v,anchor)};});
 const groups=new Map();for(const c of items){if(!groups.has(c.lineage))groups.set(c.lineage,[]);groups.get(c.lineage).push(c);}
 const rank=c=>c.score+80*Math.min(.08,c.novelty)+8*c.affinity;
 for(const g of groups.values())g.sort((a,b)=>rank(b)-rank(a)||(a.fingerprint<b.fingerprint?-1:1));
 const shortlist=[];const add=c=>{if(c&&!shortlist.some(x=>distance(x.v,c.v)===0))shortlist.push(c);};add(items.find(x=>x.fingerprint===baseline.fingerprint));
 const ordered=[...groups.entries()].sort(([a],[b])=>((a-anchorId+refs.length)%refs.length)-((b-anchorId+refs.length)%refs.length));
 for(let j=0;j<12&&shortlist.length<13;j++)for(const [,g] of ordered){add(g[j]);if(shortlist.length>=13)break;}
 if(!shortlist.length)return {board:baseline,shortlist:0,connectivity:diagnostics(baseline.arrows,geo),source:'catalog-fallback'};
 const evaluated=shortlist.map(c=>{const d=diagnostics(c.arrows,geo),mid=d.stages[Math.floor(n/2)],late=d.stages[Math.floor(n*.75)];return {c,d,score:60*mid.min+35*late.min+15*late.expected+80*Math.min(c.novelty,.08)+12*c.affinity};});
 evaluated.sort((a,b)=>b.score-a.score||(a.c.fingerprint<b.c.fingerprint?-1:1));const {c,d,score}=evaluated[0];engine.validate(c.arrows);
 return {board:{arrows:c.arrows,metrics:c.metrics,fingerprint:c.fingerprint},connectivity:d,shortlist:shortlist.length,score,source:'generated',novelty:c.novelty,affinity:c.affinity};
}
