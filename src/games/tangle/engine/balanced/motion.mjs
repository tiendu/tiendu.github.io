import {geometryFor as strictGeometry} from './puzzle.mjs';
import {SPEC,shape,contact} from '../strict/physics.mjs';
const TAU=2*Math.PI, mod=(a,n)=>((a%n)+n)%n,fmt=n=>Number(n.toFixed(6)),pt=p=>p.map(fmt).join(' ');
export function geometryFor(board){return strictGeometry(board.d)}
export function pathModel(g,nodes){const ray=g.ray(nodes),tip=g.nodes[ray.head].p,dir=ray.d;let length=0;const parts=nodes.slice(1).map((v,i)=>{const edge=g.edges[g.edge(nodes[i],v)],a=g.nodes[nodes[i]].p,b=g.nodes[v].p,forward=edge.a===nodes[i],len=edge.kind==='arc'?edge.r*edge.sweep:Math.hypot(b[0]-a[0],b[1]-a[1]);const start=length;length+=len;return {edge,a,b,forward,start,end:length,len}});function at(t){if(t>=length)return tip.map((x,i)=>x+(t-length)*dir[i]);const p=parts.find(p=>t<=p.end+1e-9)??parts.at(-1),u=Math.max(0,Math.min(1,(t-p.start)/p.len));if(p.edge.kind==='radial')return p.a.map((x,i)=>x+(p.b[i]-x)*u);const a=p.edge.start+p.edge.sweep*(p.forward?u:1-u);return [p.edge.r*Math.cos(a),p.edge.r*Math.sin(a)]}function tangent(t){if(t>=length-1e-8)return dir;const p=parts.find(p=>t<p.end-1e-9)??parts.at(-1);if(p.edge.kind==='radial')return p.b.map((v,i)=>(v-p.a[i])/p.len);const q=at(t),s=p.forward?1:-1;return [-s*q[1]/p.edge.r,s*q[0]/p.edge.r]}return {parts,length,at,tangent,tip,dir};}
export function pose(model,offset=0,compression=0){const start=Math.min(model.length+offset-.01,Math.max(0,offset+compression)),end=model.length+offset+SPEC.neck;let d='M'+pt(model.at(start));for(const p of model.parts){const lo=Math.max(start,p.start),hi=Math.min(end,p.end);if(hi<=lo+1e-9)continue;d+=(p.edge.kind==='arc'?`A${p.edge.r} ${p.edge.r} 0 0 ${p.forward?1:0} `:'L')+pt(model.at(hi));}if(end>model.length){
  d+='L'+pt(model.at(end));
 }const h=model.at(end),v=model.tangent(end),s=[-v[1],v[0]],wing=sign=>h.map((x,i)=>x-SPEC.headLength*v[i]+sign*SPEC.wing*s[i]);return {d,head:`M${pt(wing(1))}L${pt(h)}L${pt(wing(-1))}`};}
// Conservative earliest contact relative to the visible head, not the lattice node.
// Closest points on two segments, including crossing and degenerate segments.
function closestSegments(a,b,c,d){
 const sub=(p,q)=>p.map((x,i)=>x-q[i]),dot=(p,q)=>p[0]*q[0]+p[1]*q[1],cross=(p,q)=>p[0]*q[1]-p[1]*q[0],add=(p,v,t)=>p.map((x,i)=>x+t*v[i]);
 const project=(p,u,v)=>{const w=sub(v,u);return add(u,w,Math.max(0,Math.min(1,dot(sub(p,u),w)/(dot(w,w)||1))))};
 const u=sub(b,a),v=sub(d,c),q=sub(c,a),z=cross(u,v);if(Math.abs(z)>1e-12){const t=cross(q,v)/z,k=cross(q,u)/z;if(t>=0&&t<=1&&k>=0&&k<=1){const p=add(a,u,t);return {a:p,b:p,d:0}}}
 return [[a,project(a,c,d)],[b,project(b,c,d)],[project(c,a,b),c],[project(d,a,b),d]].map(([a,b])=>({a,b,d:Math.hypot(...sub(a,b))})).reduce((x,y)=>x.d<=y.d?x:y);
}
// Use the same conservative first-contact solver as collisionOffset. Locate the
// closest ink surfaces at that instant; arc chords have the existing sagitta bound.
// This is a visual witness, not a second legality test or a new collision model.
export function collisionImpact(board,a,alive,g=geometryFor(board)){
 const m=shape(g,a.nodes);let first=Infinity,blocker=null,blockerId=null,bracket=null;
 for(const j of a.deps)if(alive.has(j)){const b=shape(g,board.arrows[j].nodes),c=contact(g,m,b);if(c.possible===null)throw Error('Missing certified contact');if(c.possible<first){first=c.possible;blocker=b;blockerId=j;bracket=c}}
 if(!blocker)return {offset:0,point:null,blocker:null};
 const shift=p=>p.map((x,i)=>x+first*m.o.dir[i]),tip=shift(m.o.tip),moving=[{ps:[m.o.tip,tip],r:SPEC.shaft/2},...m.o.heads.map(h=>({...h,ps:h.ps.map(shift)}))];let best=null;
 for(const x of moving)for(const y of blocker.ink){const q=closestSegments(...x.ps,...y.ps),gap=q.d-x.r-y.r;if(!best||gap<best.gap){const t=q.d>1e-12?(q.d+x.r-y.r)/(2*q.d):.5;best={gap,point:q.a.map((v,i)=>v+(q.b[i]-v)*t)}}}
 return {offset:Math.max(0,first-.00001),point:best.point,blocker:blockerId,bracket,gap:best.gap};
}
export function collisionOffset(board,a,alive,g=geometryFor(board)){return collisionImpact(board,a,alive,g).offset}
export function exitOffset(board,model){return model.length+board.radius*3+2}
// Conservative swept-ink envelopes. A .12-unit sample spacing bounds curved
// segment deviation by .12; .45 padding also covers tip, wings and stroke.
// Compare boxes, not just dependency IDs: independent exits can cross in air.
export function sweepBoxes(board,model){
 const end=model.length+board.radius*3+2+SPEC.neck,n=Math.ceil(end/.12),boxes=[];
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
 const fold=null;
 return {offset,squash,compression,fold,contact,done:t>=total,pose:pose(model,offset,compression,fold)};
}
// Longitudinal accordion is a subset of the certified sweep. Lateral folds are
// intentionally disabled until their separate swept envelope is certified.
export function foldCorridor(){return null}
// Head extension is .17 in pose(); trace from the same visible initial tip.
export function escapeBoundary(model,radius){const r=radius+.42,d=model.dir,p=model.tip,b=p[0]*d[0]+p[1]*d[1];return Math.max(SPEC.neck,-b+Math.sqrt(Math.max(0,b*b+r*r-p[0]**2-p[1]**2)))}
export function trajectory(model,travel,{body=false,limit=Infinity}={}){const start=model.length+SPEC.neck,end=model.length+Math.max(SPEC.neck,Math.min(travel+SPEC.neck,limit));return {body:body?pose(model).d:'',ray:`M${pt(model.at(start))}L${pt(model.at(end))}`,tip:model.at(end)}}
export function launchFrame(model,dist,p){p=clamp01(p);const q=Math.min(1,p/.80),offset=dist*q*q*(.55+.45*q);return {offset,ink:1,pose:pose(model,offset)}}
export function motionMarks(model,t,marks){const [x,y]=model.at(t),[dx,dy]=model.tangent(t),point=([u,v])=>pt([x+dx*u-dy*v,y+dy*u+dx*v]);return marks.map(([a,b])=>`M${point(a)}L${point(b)}`).join(' ')}
export function exitParticles(model,radius,p){p=clamp01(p);const t=model.length+escapeBoundary(model,radius),spread=.25+.48*p;return {d:motionMarks(model,t,Array.from({length:5},(_,i)=>{const v=(i%2?1:-1)*spread*(.35+.19*i),u=-.18-p*(.2+.08*i);return [[u,v],[u-.045,v+.025]]})),opacity:Math.sin(Math.PI*p)**.6}}
