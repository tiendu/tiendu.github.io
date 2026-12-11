import {engine} from './puzzle.mjs';
const TAU=2*Math.PI, mod=(a,n)=>((a%n)+n)%n,fmt=n=>Number(n.toFixed(6)),pt=p=>p.map(fmt).join(' ');
export function geometryFor(board){return engine(board.lattice).g}
export function pathModel(g,nodes){const ray=g.ray(nodes),tip=g.nodes[ray.head].p,dir=ray.d;let length=0;const parts=nodes.slice(1).map((v,i)=>{const edge=g.edges[g.edge(nodes[i],v)],a=g.nodes[nodes[i]].p,b=g.nodes[v].p,forward=edge.a===nodes[i],len=edge.kind==='arc'?edge.r*edge.sweep:Math.hypot(b[0]-a[0],b[1]-a[1]);const start=length;length+=len;return {edge,a,b,forward,start,end:length,len}});function at(t){if(t>=length)return tip.map((x,i)=>x+(t-length)*dir[i]);const p=parts.find(p=>t<=p.end+1e-9)??parts.at(-1),u=Math.max(0,Math.min(1,(t-p.start)/p.len));if(p.edge.kind==='radial')return p.a.map((x,i)=>x+(p.b[i]-x)*u);const a=p.edge.start+p.edge.sweep*(p.forward?u:1-u);return [p.edge.r*Math.cos(a),p.edge.r*Math.sin(a)]}function tangent(t){if(t>=length-1e-8)return dir;const p=parts.find(p=>t<p.end-1e-9)??parts.at(-1);if(p.edge.kind==='radial')return p.b.map((v,i)=>(v-p.a[i])/p.len);const q=at(t),s=p.forward?1:-1;return [-s*q[1]/p.edge.r,s*q[0]/p.edge.r]}return {parts,length,at,tangent,tip,dir};}
export function pose(model,offset=0,compression=0){const start=Math.min(model.length+offset-.01,Math.max(0,offset+compression)),end=model.length+offset+.17;let d='M'+pt(model.at(start));for(const p of model.parts){const lo=Math.max(start,p.start),hi=Math.min(end,p.end);if(hi<=lo+1e-9)continue;d+=(p.edge.kind==='arc'?`A${p.edge.r} ${p.edge.r} 0 0 ${p.forward?1:0} `:'L')+pt(model.at(hi));}if(end>model.length)d+='L'+pt(model.at(end));const h=model.at(end),v=model.tangent(end),s=[-v[1],v[0]],wing=sign=>h.map((x,i)=>x-.38*v[i]+sign*.15*s[i]);return {d,head:`M${pt(wing(1))}L${pt(h)}L${pt(wing(-1))}`};}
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
