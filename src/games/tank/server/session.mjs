import { compatibleWorld, WORLD_VERSION } from '../core/maps.mjs';
import { createWorld, step, HZ, validInput, NEUTRAL } from '../core/world.mjs';
export const INPUT_TTL=350;
export function newRoom({room,id,token,expires}) {return {room,id,token,expires,host:null,hostClaimed:false,players:[],world:null,round:0};}
// Old arena indices cannot be interpreted under the compact geometry.
// Preserve room codes and reconnect keys, but return an incompatible match to its lobby.
export function restoreRoom(room){
 if(room?.world&&!compatibleWorld(room.world)){room.world=null;room.round++;}
 return room;
}
export function joinRoom(room,{name,key,token},uuid){
 let p=room.players.find(p=>key&&p.key===key);
 if(!p){
  if(room.world&&room.world.status!=='over')throw Error('Match in progress. Rejoin with your original tab.');
  if(room.players.length>=4||(!room.host&&token!==room.token&&room.players.length>=3))throw Error('Room full.');
  if(!name)throw Error('Enter a name (1–16 characters).');
  p={id:uuid(),key:uuid(),name};room.players.push(p);
 }
 if(!room.host&&(token===room.token||room.hostClaimed)){room.host=p.id;room.hostClaimed=true;}
 return p;
}
export function reconcileHost(room,online){if(room.hostClaimed&&!online.has(room.host))room.host=room.players.find(p=>online.has(p.id))?.id??null;}
export function startRoom(room,id,online,bots,seed){
 if(room.host!==id)throw Error('Only the host can start.');
 if(room.world&&room.world.status!=='over')throw Error('Match already running.');
 const seats=room.players.filter(p=>online.has(p.id));
 if(seats.length<2)throw Error('Need two connected players.');
 if(!Number.isInteger(bots)||bots<0||bots+seats.length>4)throw Error('Maximum four tanks.');
 room.players=seats;room.world=createWorld(seats.map(p=>p.id),bots,seed);room.round++;
}
export function acceptInput(room,id,msg,now,inputs){
 if(msg.round!==room.round||!room.world||room.world.status==='over'||!room.world.players.some(p=>p.id===id))return false;
 if(!validInput(msg))throw Error('Invalid controls.');
 const old=inputs.get(id),seq=msg.seq;
 if(seq!==undefined&&(!Number.isSafeInteger(seq)||seq<1))throw Error('Invalid input sequence.');
 if(seq!==undefined&&old?.seq!==undefined&&(seq<old.seq||(seq===old.seq&&(msg.dir!==old.dir||msg.fire!==old.fire))))return false;
 inputs.set(id,{dir:msg.dir,fire:msg.fire,at:now,seq});return true;
}
export function advanceRoom(room,online,inputs,now,acks){
 if(!room.world||room.world.status==='over'||!room.world.players.some(p=>online.has(p.id)))return false;
 const commands=Object.fromEntries(room.players.map(p=>{const m=inputs.get(p.id);return [p.id,online.has(p.id)&&m&&now-m.at<INPUT_TTL?m:NEUTRAL];}));
 if(acks&&room.world.status==='playing')for(const [id,m] of Object.entries(commands))if(Number.isSafeInteger(m.seq)&&acks[id]?.seq!==m.seq)acks[id]={seq:m.seq,tick:room.world.tick+1};
 step(room.world,commands);return true;
}
export function snapshot(room,online){return {type:'state',geometry:WORLD_VERSION,round:room.round,host:room.host,players:room.players.map(({id,name})=>({id,name,online:online.has(id)})),world:room.world};}
export { HZ };
