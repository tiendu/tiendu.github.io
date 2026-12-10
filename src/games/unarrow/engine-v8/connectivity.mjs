// Exact connectivity diagnostics and static search objective; no new acceptance gates.
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:0;
const pop=m=>{let n=0;while(m){m&=m-1n;n++;}return n;};
export function model(arrows,geo){
 const N=geo.N,n=arrows.length,{deps}=geo.graph(arrows,N),bits=arrows.map((_,i)=>1n<<BigInt(i)),full=(1n<<BigInt(n))-1n;
 const dm=deps.map(ds=>ds.reduce((m,i)=>m|bits[i],0n)),cl=[];
 function visit(i){return cl[i]??(cl[i]=deps[i].reduce((m,j)=>m|bits[j]|visit(j),0n));} for(let i=0;i<n;i++)visit(i);
 const edges=[],adj=Array.from({length:n},()=>[]);for(let i=0;i<n;i++)for(const j of deps[i])if(!deps[i].some(k=>k!==j&&(cl[k]&bits[j]))){edges.push([j,i]);adj[i].push(j);adj[j].push(i);}
 const cent=arrows.map(a=>[mean(a.cells.map(p=>p[0])),mean(a.cells.map(p=>p[1]))]);
 const distance=(i,j)=>(Math.abs(cent[i][0]-cent[j][0])+Math.abs(cent[i][1]-cent[j][1]))/N;
 const ds=edges.map(([i,j])=>distance(i,j)),spans=arrows.map(a=>Math.max(...[0,1].map(k=>Math.max(...a.cells.map(p=>p[k]))-Math.min(...a.cells.map(p=>p[k]))))/N);
 // Multiple partition origins, plus continuous centroid distance (not boundary-dependent).
 const cuts=[[-.15,-.15],[-.15,0],[-.15,.15],[0,-.15],[0,0],[0,.15],[.15,-.15],[.15,0],[.15,.15]];
 let cross=[],geometric=[],diversity=[],isolated=[];
 for(const [sx,sy] of cuts){const region=([x,y])=>+(x+.5>=N*(.5+sx))+2*+(y+.5>=N*(.5+sy));const reg=cent.map(region);
 cross.push(mean(edges.map(([i,j])=>+(reg[i]!==reg[j]))));
 geometric.push(mean(arrows.map(a=>{const counts=[0,0,0,0];a.cells.forEach(p=>counts[region(p)]++);return +(counts.filter(v=>v>=Math.max(2,Math.ceil(a.cells.length*.2))).length>=2);})));
 diversity.push(mean(cl.map(m=>new Set(bits.flatMap((b,i)=>m&b?[reg[i]]:[])).size)));
 isolated.push([0,1,2,3].filter(k=>{const ids=reg.flatMap((v,i)=>v===k?[i]:[]);if(!ids.length)return false;const rm=ids.reduce((m,i)=>m|bits[i],0n);return ids.every(i=>(cl[i]&~rm)===0n);}).length);
 }
 const out=Array(n).fill(0);edges.forEach(([i])=>out[i]++);
 const bridge=spans.map((s,i)=>s>=1/3&&out[i]>=2&&pop(cl[i])>=(n-1)*.30);
 const staticMetrics={crossRegionEdges:mean(cross),crossRegionArrows:mean(geometric),prerequisiteRegions:mean(diversity),isolatedRegions:mean(isolated),meanEdgeDistance:mean(ds),longEdgeRatio:mean(ds.map(x=>+(x>=1/3))),bridgeRatio:mean(bridge.map(Number)),bridgeCount:bridge.filter(Boolean).length};
 const valid=m=>bits.flatMap((b,i)=>(m&b)&&!(m&dm[i])?[i]:[]);
 function components(m){const remaining=pop(m);if(!remaining)return {largest:0,components:0};let left=m,best=0,count=0;while(left){let first=bits.findIndex(b=>Boolean(left&b)),stack=[first],size=0;left^=bits[first];count++;while(stack.length){const i=stack.pop();size++;for(const j of adj[i])if(left&bits[j]){left^=bits[j];stack.push(j);}}best=Math.max(best,size);}return {largest:best/remaining,components:count};}
 return {n,bits,full,staticMetrics,valid,components,bridge};
}
export function score(arrows,geo,mode){if(mode==='baseline')return 0;const m=model(arrows,geo),s=m.staticMetrics;
 // Absolute static distance, broad prerequisite distribution, meaningful bridges.
 let bonus=12*s.meanEdgeDistance+5*s.longEdgeRatio+3*s.prerequisiteRegions+8*s.bridgeRatio;
 return bonus;
}
export function diagnostics(arrows,geo,cap=200000){const m=model(arrows,geo),{n,bits,full,valid,components,bridge}=m;const checkpoints=new Set([0,Math.floor(n/4),Math.floor(n/2),Math.floor(n*.75)]),stages={};let states=new Map([[full,1]]),total=0,firstSplit=null,firstHalfSplit=null;for(let k=0;k<=Math.floor(n*.75);k++){total+=states.size;if(total>cap)throw Error('Connectivity state cap');let next=new Map(),min=1,expected=0,parts=0,maxParts=0,bridges=0,split=0;for(const [mask,p] of states){const c=components(mask);min=Math.min(min,c.largest);expected+=p*c.largest;parts+=p*c.components;maxParts=Math.max(maxParts,c.components);split+=p*+(c.components>1);if(c.components>1&&firstSplit===null)firstSplit=k;if(c.largest<=.5&&firstHalfSplit===null)firstHalfSplit=k;bridges+=p*bridge.reduce((s,b,i)=>s+ +(b&&Boolean(mask&bits[i])),0);if(k<Math.floor(n*.75)){const f=valid(mask);for(const i of f){const nm=mask^bits[i];next.set(nm,(next.get(nm)||0)+p/f.length);}}}if(checkpoints.has(k))stages[k]={min,expected,parts,maxParts,split,bridges,states:states.size};states=next;}return {...m.staticMetrics,stages,firstSplit,firstHalfSplit,states:total};}
