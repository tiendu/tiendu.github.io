// Offline regression audit of the actual published witnesses, including the
// interpolated shaft geometry used by the client. Not a continuous proof.
import {bbox,separation} from '../engine/physics.mjs';
import {createGame} from '../engine/engine.mjs';
import {geometryFor} from '../engine/geometry.mjs';
const bounds=ink=>bbox(ink.flatMap(p=>p.ps));
const far=(a,b)=>a[0]>b[2]+.25||b[0]>a[2]+.25||a[1]>b[3]+.25||b[1]>a[3]+.25;
export function auditWitness(board,certificate,{step=.12}={}){
 if(!Number.isFinite(step)||step<=0||step>.25)throw Error('Invalid audit sample step');
 if(board.id!==certificate.id||board.d!==certificate.d)throw Error('Certificate identity mismatch');
 const game=createGame(geometryFor(board.d),board.paths);let state=game.initial,samples=0,comparisons=0,minGap=Infinity;
 if(game.solved(state))throw Error('Initially untangled: '+board.id);
 for(const [index,x] of certificate.moves.entries()){
  const m=game.tap(state,x.id),model=game.models[x.id];
  if(m.state===state||m.kind!==x.kind)throw Error(`Invalid witness ${board.id} move ${index}`);
  const start=model.stops[state[x.id]],delta=m.offset-start;
  if(delta<0||!Number.isFinite(delta))throw Error('Invalid movement distance');
  const obstacles=state.flatMap((k,id)=>id===x.id||k<0?[]:[{id,ink:game.models[id].ink(k),box:game.models[id].inkBox(k)}]);
  const n=Math.max(1,Math.ceil(delta/step));
  for(let j=0;j<=n;j++){
   const o=start+delta*j/n,ink=model.inkAt(o),box=bounds(ink);samples++;
   for(const b of obstacles){if(far(box,b.box))continue;comparisons++;const gap=separation(ink,b.ink).lo;minGap=Math.min(minGap,gap);if(gap<=0)throw Error(`External ink not certified clear: ${board.id} move ${index}, offset ${o}, blocker ${b.id}`);}
  }
  state=m.state;
 }
 if(!game.solved(state))throw Error('Witness did not untangle: '+board.id);
 const terminal=game.metrics(state);if(terminal.tangled!==0||terminal.remaining!==certificate.terminal.remaining||Math.abs(terminal.radial-certificate.terminal.radial)>1e-7)throw Error('Terminal metrics mismatch: '+board.id);
 return {id:board.id,d:board.d,moves:certificate.moves.length,samples,comparisons,minGap:Number.isFinite(minGap)?minGap:null};
}
