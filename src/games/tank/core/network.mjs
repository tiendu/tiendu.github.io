// Versioned, ordered JSON updates over the existing reliable WebSocket.
// Full frames are independently decodable; deltas never mutate their baseline.
export const NET_VERSION=1;
const entities=['players','enemies','bullets'];
const equal=(a,b)=>a===b||JSON.stringify(a)===JSON.stringify(b);
function diff(a,b,skip=[]){
 const set={},remove=[];
 for(const k of Object.keys(b))if(!skip.includes(k)&&!equal(a[k],b[k]))set[k]=b[k];
 for(const k of Object.keys(a))if(!skip.includes(k)&&!Object.hasOwn(b,k))remove.push(k);
 return [set,remove];
}
function apply(a,[set,remove]){const b={...a,...set};for(const k of remove)delete b[k];return b;}
function entityDelta(a,b){
 const old=new Map(a.map(e=>[e.id,e])),ids=b.map(e=>e.id),changes=[];
 for(const e of b){const p=old.get(e.id);if(!p){changes.push([e.id,e]);continue;}const d=diff(p,e,['id']);if(Object.keys(d[0]).length||d[1].length)changes.push([e.id,...d]);}
 const order=equal(a.map(e=>e.id),ids)?null:ids;
 return changes.length||order?[order,changes]:null;
}
function applyEntities(a,[order,changes]){
 const map=new Map(a.map(e=>[e.id,e]));for(const [id,set,remove] of changes)map.set(id,remove?apply(map.get(id),[set,remove]):set);
 return (order??a.map(e=>e.id)).map(id=>map.get(id));
}
export function encodeState(current,previous,seq,base,acks={},force=false){
 const full={...current,network:NET_VERSION,seq,acks};
 if(force||!previous||!current.world||!previous.world||current.round!==previous.round||current.world.stage!==previous.world.stage||current.world.tick<previous.world.tick)return full;
 const a=previous.world,b=current.world,tiles=[],changes={};
 for(let i=0;i<b.tiles.length;i++)if(a.tiles[i]!==b.tiles[i])tiles.push([i,b.tiles[i]]);
 for(const k of entities){const d=entityDelta(a[k],b[k]);if(d)changes[k]=d;}
 const delta={type:'delta',network:NET_VERSION,geometry:current.geometry,seq,base,acks,meta:diff(previous,current,['type','world']),world:diff(a,b,['tiles',...entities])};
 if(tiles.length)delta.tiles=tiles;if(Object.keys(changes).length)delta.entities=changes;
 return JSON.stringify(delta).length<JSON.stringify(full).length?delta:full;
}
export function decodeState(message,previous){
 if(message.type==='state')return message;
 if(message.type!=='delta'||message.network!==NET_VERSION||!previous?.world||previous.seq!==message.base||message.seq!==message.base+1)return null;
 const {network,seq,acks,geometry}=message;
 if(previous.geometry!==geometry)return null;
 const world=apply(previous.world,message.world);
 if(message.tiles){world.tiles=world.tiles.slice();for(const [i,t] of message.tiles)world.tiles[i]=t;}
 for(const [k,d] of Object.entries(message.entities??{}))world[k]=applyEntities(world[k],d);
 // Protocol fields are not part of the delta baseline.
 return {...apply(previous,message.meta),type:'state',network,seq,acks,geometry,world};
}
// Bounded fixed timestep: discard large stalls instead of a runaway catch-up.
export function loopBudget(acc,elapsed,interval,maxSteps=4){
 const total=Math.min(interval*maxSteps,Math.max(0,acc)+Math.max(0,elapsed));
 const steps=Math.min(maxSteps,Math.floor((total+1e-6)/interval));
 return {steps,acc:Math.max(0,total-steps*interval)};
}
