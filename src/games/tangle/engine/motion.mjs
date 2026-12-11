import {engine} from './puzzle.mjs';
const TAU=2*Math.PI, mod=(a,n)=>((a%n)+n)%n,fmt=n=>Number(n.toFixed(6)),pt=p=>p.map(fmt).join(' ');
export function geometryFor(board){return engine(board.lattice).g}
export function pathModel(g,nodes){const ray=g.ray(nodes),tip=g.nodes[ray.head].p,dir=ray.d;let length=0;const parts=nodes.slice(1).map((v,i)=>{const edge=g.edges[g.edge(nodes[i],v)],a=g.nodes[nodes[i]].p,b=g.nodes[v].p,forward=edge.a===nodes[i],len=edge.kind==='arc'?edge.r*edge.sweep:Math.hypot(b[0]-a[0],b[1]-a[1]);const start=length;length+=len;return {edge,a,b,forward,start,end:length,len}});function at(t){if(t>=length)return tip.map((x,i)=>x+(t-length)*dir[i]);const p=parts.find(p=>t<=p.end+1e-9)??parts.at(-1),u=Math.max(0,Math.min(1,(t-p.start)/p.len));if(p.edge.kind==='radial')return p.a.map((x,i)=>x+(p.b[i]-x)*u);const a=p.edge.start+p.edge.sweep*(p.forward?u:1-u);return [p.edge.r*Math.cos(a),p.edge.r*Math.sin(a)]}function tangent(t){if(t>=length-1e-8)return dir;const p=parts.find(p=>t<p.end-1e-9)??parts.at(-1);if(p.edge.kind==='radial')return p.b.map((v,i)=>(v-p.a[i])/p.len);const q=at(t),s=p.forward?1:-1;return [-s*q[1]/p.edge.r,s*q[0]/p.edge.r]}return {parts,length,at,tangent,tip,dir};}
export function pose(model,offset=0,compression=0,fold=null){const start=Math.min(model.length+offset-.01,Math.max(0,offset+compression)),end=model.length+offset+.17;let d='M'+pt(model.at(start));for(const p of model.parts){const lo=Math.max(start,p.start),hi=Math.min(end,p.end);if(hi<=lo+1e-9)continue;d+=(p.edge.kind==='arc'?`A${p.edge.r} ${p.edge.r} 0 0 ${p.forward?1:0} `:'L')+pt(model.at(hi));}if(end>model.length){
  // Fold only the already-traversed straight extension; never deform the ray or tip.
  const lo=Math.max(start,model.length+(fold?.begin??0)),hi=Math.min(end-.38,model.length+(fold?.end??0));
  if(fold?.amplitude>0&&hi-lo>.4){const n=Math.max(3,Math.min(7,Math.round((hi-lo)*4))),normal=[-model.dir[1],model.dir[0]];d+='L'+pt(model.at(lo));for(let i=1;i<=n;i++){const q=model.at(lo+(hi-lo)*i/(n+1));d+='L'+pt(q.map((v,j)=>v+normal[j]*fold.amplitude*(i%2?1:-1)))}d+='L'+pt(model.at(hi))}
  d+='L'+pt(model.at(end));
 }const h=model.at(end),v=model.tangent(end),s=[-v[1],v[0]],wing=sign=>h.map((x,i)=>x-.38*v[i]+sign*.15*s[i]);return {d,head:`M${pt(wing(1))}L${pt(h)}L${pt(wing(-1))}`};}
function pointEdge(p,e,g){if(e.kind==='arc'){const a=Math.atan2(p[1],p[0]);if(mod(a-e.start,TAU)<=e.sweep+1e-9)return Math.abs(Math.hypot(...p)-e.r);return Math.min(...[e.a,e.b].map(i=>Math.hypot(p[0]-g.nodes[i].p[0],p[1]-g.nodes[i].p[1])))}const a=g.nodes[e.a].p,b=g.nodes[e.b].p,v=b.map((x,i)=>x-a[i]),q=p.map((x,i)=>x-a[i]),t=Math.max(0,Math.min(1,(q[0]*v[0]+q[1]*v[1])/(v[0]**2+v[1]**2)));return Math.hypot(q[0]-t*v[0],q[1]-t*v[1])}
// Dependency legality is exact; collision travel is a conservative visual approximation.
// Distance-to-ink is 1-Lipschitz along the ray, so sphere tracing cannot jump a blocker.
export function collisionOffset(board,a,alive,g=geometryFor(board)){const m=pathModel(g,a.nodes),edges=a.deps.filter(i=>alive.has(i)).flatMap(i=>g.pathEdges(board.arrows[i].nodes).map(k=>g.edges[k]));if(!edges.length)return 0;let t=0;for(let i=0;i<512;i++){const p=m.at(m.length+t),gap=Math.min(...edges.map(e=>pointEdge(p,e,g)))-g.clearance;if(gap<=.005)return Math.max(0,t-.02);t+=Math.min(.25,gap*.8);if(t>board.radius*3)break}return 0}
export function exitOffset(board,model){return model.length+board.radius*3+2}
// Conservative swept-ink envelopes. A .12-unit sample spacing bounds curved
// segment deviation by .12; .45 padding also covers tip, wings and stroke.
// Compare boxes, not just dependency IDs: independent exits can cross in air.
export function sweepBoxes(board,model){
 const end=model.length+board.radius*3+2+.17,n=Math.ceil(end/.12),boxes=[];
 let a=model.at(0);for(let i=1;i<=n;i++){const b=model.at(end*i/n),pad=.45;boxes.push([Math.min(a[0],b[0])-pad,Math.min(a[1],b[1])-pad,Math.max(a[0],b[0])+pad,Math.max(a[1],b[1])+pad]);a=b}
 return boxes;
}
export function sweepsOverlap(a,b){return a.some(x=>b.some(y=>x[0]<=y[2]&&x[2]>=y[0]&&x[1]<=y[3]&&x[3]>=y[1]))}

// Presentation only. All distances are measured along the existing model.
const clamp01=x=>Math.max(0,Math.min(1,x)),smooth=x=>{x=clamp01(x);return x*x*(3-2*x)};
export function collisionTiming(travel){const far=travel>2;const approach=far?Math.min(240,120+travel*16):Math.round(60+travel*27),compress=far?125:75,hold=far?45:0,back=far?230:155;return {far,approach,compress,hold,back,total:approach+compress+hold+back}}
export function collisionFrame(model,travel,ms,timing=collisionTiming(travel),corridor=null){
 const {far,approach,compress,hold,back,total}=timing,t=Math.max(0,ms),contact=t-approach;let offset=0,squash=0;
 if(t<approach)offset=travel*(t/approach)**1.7;
 else if(contact<compress){offset=travel;squash=smooth(contact/compress)}
 else if(contact<compress+hold){offset=travel;squash=1}
 else if(t<total){const q=clamp01((contact-compress-hold)/back);offset=travel*(1-smooth(q));squash=(1-q)**2}
 const compression=model.length*(far?Math.min(.72,.40+travel*.035):.14)*squash;
 const fold=far&&corridor&&squash>0?{...corridor,amplitude:corridor.amplitude*squash}:null;
 return {offset,squash,compression,fold,contact,done:t>=total,pose:pose(model,offset,compression,fold)};
}
// Bound lateral deformation against every occupied edge (including the original
// arrow). Distance-to-edge is 1-Lipschitz; .04 sample spacing costs at most .02.
// Keep .18 for combined ink width + margin. A narrow corridor falls back to
// longitudinal compression; no changes to collision legality or reservations.
export function foldCorridor(board,arrow,alive,model,travel,g=geometryFor(board)){
 if(travel<=2)return null;
 const edges=board.arrows.filter(a=>alive.has(a.id)).flatMap(a=>g.pathEdges(a.nodes).map(k=>g.edges[k]));
 const begin=Math.max(.40,travel-2.8),end=travel-.35;if(end-begin<.5)return null;
 const n=Math.ceil((end-begin)/.04);let gap=Infinity;
 for(let i=0;i<=n;i++){const p=model.at(model.length+begin+(end-begin)*i/n);for(const e of edges)gap=Math.min(gap,pointEdge(p,e,g))}
 const amplitude=Math.min(.20,Math.max(0,gap-.20));return amplitude>=.055?{begin,end,amplitude}:null;
}
// Head extension is .17 in pose(); trace from the same visible initial tip.
export function escapeBoundary(model,radius){const r=radius+.42,d=model.dir,p=model.tip,b=p[0]*d[0]+p[1]*d[1];return Math.max(.17,-b+Math.sqrt(Math.max(0,b*b+r*r-p[0]**2-p[1]**2)))}
export function trajectory(model,travel,{body=false,limit=Infinity}={}){const start=model.length+.17,end=model.length+Math.max(.17,Math.min(travel+.17,limit));return {body:body?pose(model).d:'',ray:`M${pt(model.at(start))}L${pt(model.at(end))}`,tip:model.at(end)}}
export function launchFrame(model,dist,p){p=clamp01(p);const q=Math.min(1,p/.80),offset=dist*q*q*(.55+.45*q);return {offset,ink:1+.27*Math.sin(Math.PI*clamp01(p/.40)),pose:pose(model,offset)}}
export function motionMarks(model,t,marks){const [x,y]=model.at(t),[dx,dy]=model.tangent(t),point=([u,v])=>pt([x+dx*u-dy*v,y+dy*u+dx*v]);return marks.map(([a,b])=>`M${point(a)}L${point(b)}`).join(' ')}
export function exitParticles(model,radius,p){p=clamp01(p);const t=model.length+escapeBoundary(model,radius),spread=.25+.48*p;return {d:motionMarks(model,t,Array.from({length:5},(_,i)=>{const v=(i%2?1:-1)*spread*(.35+.19*i),u=-.18-p*(.2+.08*i);return [[u,v],[u-.045,v+.025]]})),opacity:Math.sin(Math.PI*p)**.6}}
