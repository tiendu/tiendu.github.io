// Cosmetic effects only: never enter hit cache or change the collision model.
const NS='http://www.w3.org/2000/svg';
const node=(tag,attrs)=>{const e=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);return e};
export const ASSEMBLY_MS=440;
export const panFor=(x,r)=>Math.max(-.85,Math.min(.85,x/Math.max(1,r)*.85));
export const pitchFor=(radius,rings)=>[523.25,587.33,659.25,783.99,880][Math.min(4,Math.max(0,Math.floor(radius/Math.max(1,rings)*4.99)))];
export function createKinetic(root,svg,reduce){
 const transient=new Map(),animations=new Map();let lastWake=new Map(),assemblyTimer=null,mascotTimer=null;
 const passive=(className)=>node('g',{class:className,'aria-hidden':'true','pointer-events':'none'});
 function remove(el){clearTimeout(transient.get(el));transient.delete(el);el.remove()}
 function retain(el,ms,limit=24){while(transient.size>=limit)remove(transient.keys().next().value);transient.set(el,setTimeout(()=>remove(el),ms))}
 function animate(el,frames,options){if(reduce.matches||!el?.animate)return;animations.get(el)?.cancel();const a=el.animate(frames,options);animations.set(el,a);a.onfinish=()=>{if(animations.get(el)===a)animations.delete(el)};a.oncancel=a.onfinish;return a}
 function wake(id,p,now){if(reduce.matches||now-(lastWake.get(id)??-Infinity)<40)return;lastWake.set(id,now);const el=passive('ink-wake');el.append(node('path',{class:'wake-shaft',d:p.d}),node('path',{class:'wake-head',d:p.head}));svg.querySelector('.lattice-nodes')?.after(el);const old=[...transient.keys()].filter(x=>x.dataset.wake===String(id));if(old.length>=3)remove(old[0]);el.dataset.wake=id;retain(el,150)}
 function endWake(id){lastWake.delete(id)}
 function exposed(points){if(reduce.matches)return;const el=passive('released-nodes');for(const [cx,cy] of points)el.append(node('circle',{cx,cy,r:.052}));svg.querySelector('.lattice-nodes')?.after(el);retain(el,220)}
 function resonance(nodes,radius){if(reduce.matches)return;const el=passive('lattice-resonance');for(const {p:[cx,cy]} of nodes){const c=node('circle',{cx,cy,r:.055});c.style.animationDelay=`${Math.round(Math.hypot(cx,cy)/Math.max(1,radius)*240)}ms`;el.append(c)}svg.append(el);retain(el,510)}
 function recoil(dir){const layer=svg.querySelector('.lattice-nodes');if(!layer)return;const x=dir[0]*1.5,y=dir[1]*1.5;animate(layer,[{transform:'translate(0,0)'},{transform:`translate(${x}px,${y}px)`},{transform:'translate(0,0)'}],{duration:115,easing:'ease-out'})}
 function counter(el){animate(el,[{transform:'translateY(0)'},{transform:'translateY(-2px)'},{transform:'translateY(0)'}],{duration:180,easing:'ease-out'})}
 function mascot(kind){const el=root.querySelector('[data-live-mascot]');if(!el)return;clearTimeout(mascotTimer);el.dataset.mood=kind;mascotTimer=setTimeout(()=>{el.dataset.mood='idle'},kind==='victory'?700:420)}
 function assemble(elements,models,done){if(reduce.matches||!svg.animate){done();return}let i=0;for(const [id,el] of elements){const m=models.get(id),[x,y]=m.tip,n=Math.hypot(x,y)||1,scale=svg.getScreenCTM(),px=Math.min(16,Math.max(5,(Math.hypot(scale?.a??20,scale?.b??0))*.4));animate(el,[{opacity:.08,transform:`translate(${x/n*px}px,${y/n*px}px)`},{opacity:1,transform:'translate(0,0)'}],{duration:320,delay:(i++%7)*17,easing:'cubic-bezier(.18,.7,.25,1)',fill:'backwards'})}assemblyTimer=setTimeout(()=>{assemblyTimer=null;done()},ASSEMBLY_MS)}
 function clear(){clearTimeout(assemblyTimer);assemblyTimer=null;clearTimeout(mascotTimer);for(const el of [...transient.keys()])remove(el);for(const a of animations.values())a.cancel();animations.clear();lastWake.clear();const el=root.querySelector('[data-live-mascot]');if(el)el.dataset.mood='idle'}
 return {wake,endWake,exposed,resonance,recoil,counter,mascot,assemble,clear};
}
