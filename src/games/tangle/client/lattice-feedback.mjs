// Presentation only: use the authoritative route's existing checkpoints.
// Never calculate a legal move, invent a checkpoint, or alter game state.
const NS='http://www.w3.org/2000/svg';
const inside=(p,r)=>Math.hypot(...p)<=r+.35;

export function checkpointLeg(model,k,radius){
 if(!Number.isInteger(k)||k<0||k>=model.stops.length)return null;
 const start=model.stops[k],end=model.stops[k+1],at=o=>model.at(model.length+o),from=at(start);
 if(!inside(from,radius))return null;
 if(end===undefined)return {from,points:[from],target:null};
 const next=at(end),n=Math.max(1,Math.ceil((end-start)/.12)),points=[from];
 for(let i=1;i<=n;i++){
  const p=at(start+(end-start)*i/n);
  if(!inside(p,radius))break;
  points.push(p);
 }
 return {from,points,target:inside(next,radius)&&points.length===n+1?next:null};
}

export function createLatticeFeedback(svg){
 const node=(tag,attrs)=>{const e=svg.ownerDocument.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);return e;};
 let preview=null,previous=null,feedback=null,blocker=null,timer=null;
 function clearPreview(){preview?.remove();preview=null;previous=null;}
 function clearBonk(){clearTimeout(timer);timer=null;feedback?.remove();feedback=null;blocker?.classList.remove('lattice-blocker');blocker=null;}
 function clear(){clearPreview();clearBonk();}
 function draw(model,k,radius,bonk=false){
  const leg=checkpointLeg(model,k,radius);if(!leg)return null;
  const g=node('g',{class:bonk?'lattice-guide lattice-bonk-guide':'lattice-guide','aria-hidden':'true','pointer-events':'none'});
  if(leg.points.length>1)g.append(node('polyline',{class:'lattice-leg',points:leg.points.map(p=>p.join(',')).join(' ')}));
  if(leg.target)g.append(node('circle',{class:'lattice-target',cx:leg.target[0],cy:leg.target[1],r:.115}));
  if(bonk)g.append(node('circle',{class:'lattice-stop',cx:leg.from[0],cy:leg.from[1],r:.18}));
  svg.querySelector('.lattice-nodes')?.after(g);
  return g;
 }
 function showPreview(model,k,radius){
  if(feedback)return;
  if(previous?.model===model&&previous.k===k&&previous.radius===radius)return;
  clearPreview();preview=draw(model,k,radius);previous={model,k,radius};
 }
 function bonk(model,k,radius,el){
  clear();feedback=draw(model,k,radius,true);blocker=el??null;blocker?.classList.add('lattice-blocker');
  timer=setTimeout(clearBonk,650);
 }
 return {showPreview,clearPreview,bonk,clear};
}
