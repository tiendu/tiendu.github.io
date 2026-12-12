// Generous tile oracle, not a human gaze model. Every shared tile reveals the
// full pair relationship, with perfect memory. Geometry does not use deps.
import {shape,SPEC} from '../engine/physics.mjs';
export const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:0;
const pop=x=>{let n=0;while(x){x&=x-1n;n++}return n};
export function model(g,paths,{size=2,offsetX=0,offsetY=0,angle=0}={}){
 const n=paths.length,bits=paths.map((_,i)=>1n<<BigInt(i)),all=(1n<<BigInt(n))-1n,sh=paths.map(p=>shape(g,p));
 const c=Math.cos(angle),s=Math.sin(angle),rot=p=>[p[0]*c-p[1]*s,p[0]*s+p[1]*c],tiles=new Map(),coords=[];
 function tile(x,y){const k=x+','+y;if(!tiles.has(k)){tiles.set(k,tiles.size);coords.push([x,y])}return tiles.get(k)}
 function cover(set,a,b,pad){a=rot(a);b=rot(b);for(let x=Math.floor((Math.min(a[0],b[0])-pad-offsetX)/size);x<=Math.floor((Math.max(a[0],b[0])+pad-offsetX)/size);x++)for(let y=Math.floor((Math.min(a[1],b[1])-pad-offsetY)/size);y<=Math.floor((Math.max(a[1],b[1])+pad-offsetY)/size);y++)set.add(tile(x,y));}
 const body=sh.map(a=>{const out=new Set();for(const k of a.ink)cover(out,k.ps[0],k.ps[1],k.r+k.e);return out});
 const corridors=sh.map(a=>{const out=new Set(),o=a.o,t=2*g.rings.length+2,pad=SPEC.wing+SPEC.headStroke/2+SPEC.headLength;for(let k=-SPEC.headLength;k<t;k+=.5){const p=[o.tip[0]+o.dir[0]*k,o.tip[1]+o.dir[1]*k],q=[o.tip[0]+o.dir[0]*Math.min(t,k+.5),o.tip[1]+o.dir[1]*Math.min(t,k+.5)];cover(out,p,q,pad)}return out});
 const occupants=coords.map(()=>0n);body.forEach((ts,i)=>ts.forEach(t=>occupants[t]|=bits[i]));
 const candidate=paths.map(()=>0n),byTile=coords.map(()=>[]),arrowTiles=paths.map(()=>[]),within=corridors.map(ts=>[...ts].filter(t=>{const [x,y]=coords[t],a=x*size+offsetX,b=y*size+offsetY;return Math.hypot(Math.max(0,a,-a-size),Math.max(0,b,-b-size))<=g.rings.length+.5}));
 for(let i=0;i<n;i++)for(const t of corridors[i]){const mask=occupants[t]&~bits[i];if(!mask)continue;candidate[i]|=mask;byTile[t].push([i,mask]);arrowTiles[i].push(t)}
 let overlap=0,pairs=0;for(let i=0;i<n;i++){const a=new Set(within[i]);for(let j=i+1;j<n;j++){let z=0;for(const t of within[j])z+=+a.has(t);overlap+=z/(a.size+within[j].length-z||1);pairs++}}
 return {n,bits,all,candidate,byTile,arrowTiles,within,coords,overlap:overlap/pairs,options:{size,offsetX,offsetY,angle}};
}
export function graphStats(ds){let n=ds.length,overlap=0,pairs=0;const sets=ds.map(x=>new Set(x));for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){let z=ds[j].filter(x=>sets[i].has(x)).length;overlap+=z/(sets[i].size+sets[j].size-z||1);pairs++}return {meanBlockers:avg(ds.map(d=>d.length)),multiBlocker:avg(ds.map(d=>+(d.length>=2))),sharedBlockers:overlap/pairs}}
export function play(m,ds,policy='target'){
 const {n,bits,all,candidate,byTile,arrowTiles}=m,truth=ds.map(d=>d.reduce((s,j)=>s|bits[j],0n));for(let i=0;i<n;i++)if(truth[i]&~candidate[i])throw Error('candidate model missed true blocker '+i);
 let alive=all,known=Array(n).fill(0n),blocked=Array(n).fill(0n),queries=0,revealed=0,steps=[],noUnlock=0,multiUnlock=0,legalCounts=[];const used=new Set();
 while(alive){const ids=bits.flatMap((b,i)=>alive&b?[i]:[]);let target=-1,min=Infinity;function choose(){target=-1;min=Infinity;for(const i of ids){if(blocked[i]&alive)continue;let q=pop(candidate[i]&alive&~known[i]);if(q<min){min=q;target=i}}if(target<0)throw Error('no possible legal arrow')}choose();
 let stepQueries=0;while(min>0){let tile=-1,best=-1;const choices=policy==='global'?byTile.keys():arrowTiles[target];for(const t of choices){if(used.has(t))continue;let gain=0,local=0;for(const [i,b] of byTile[t]){if(!(alive&bits[i])||(blocked[i]&alive))continue;let k=pop(b&alive&~known[i]);gain+=k;if(i===target)local=k;}const v=policy==='global'?gain:policy==='local'?local:local*3+gain;if(v>best){best=v;tile=t}}if(tile<0||best<=0)throw Error('no query progress');used.add(tile);queries++;stepQueries++;
 for(const [i,b] of byTile[tile]){if(alive&bits[i])revealed+=pop(b&alive&~known[i]);known[i]|=b;blocked[i]|=b&truth[i]}choose();}
 if(truth[target]&alive)throw Error('false clear');legalCounts.push(ids.filter(i=>!(truth[i]&alive)).length);alive&=~bits[target];const unlocked=ids.filter(i=>i!==target&&(truth[i]&bits[target])&&!(truth[i]&alive)).length;noUnlock+=+(unlocked===0);multiUnlock+=+(unlocked>1);steps.push({arrow:target,remaining:ids.length,queries:stepQueries,unlocked});
 }
 return {queries,revealed,pairsPerQuery:revealed/Math.max(1,queries),midQueries:steps.filter(s=>s.remaining>=15&&s.remaining<=30).reduce((a,s)=>a+s.queries,0),noUnlock,multiUnlock,meanLegal:avg(legalCounts.slice(0,-7)),forced:legalCounts.filter(x=>x===1).length,steps};
}
export function evaluate(g,paths,deps,opt={},policy='target'){const order=paths.map((_,i)=>i).sort((a,b)=>paths[a].join(',').localeCompare(paths[b].join(','))),inv=Array(paths.length);order.forEach((v,i)=>inv[v]=i);const m=model(g,order.map(i=>paths[i]),opt),p=play(m,order.map(i=>deps[i].map(j=>inv[j])),policy);p.steps.forEach(s=>s.arrow=order[s.arrow]);return {overlap:m.overlap,...graphStats(deps),candidatePairs:m.candidate.reduce((s,b)=>s+pop(b),0),...p};}
