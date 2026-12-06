import { compatibleWorld, WORLD_VERSION } from '../core/maps.mjs';
import { publicRoster } from '../../shared/server/connections.mjs';
import { createWorld, step, HZ, validInput, NEUTRAL } from '../core/world.mjs';
export const INPUT_TTL=350, LOBBY_SEAT_TTL=60000;
// Only offline lobby seats expire; active match identities remain reconnectable.
export function refreshSeats(room,online,now){
 if(room.world&&room.world.status!=='over')return;
 for(const p of room.players){if(online.has(p.id))delete p.offlineSince;else p.offlineSince??=now;}
 room.players=room.players.filter(p=>online.has(p.id)||now-p.offlineSince<LOBBY_SEAT_TTL);
 reconcileHost(room,online);
}
export function newRoom({room,id,token,expires}) {return {room,id,token,expires,host:null,hostClaimed:false,players:[],world:null,round:0};}
// Old geometry or movement rules cannot be replayed by this build.
// Preserve room codes and reconnect keys, but return an incompatible match to its lobby.
export function restoreRoom(room){
 if(room?.world&&(!compatibleWorld(room.world)||room.world.players.some(p=>p.bot))){room.world=null;room.round++;}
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
export function startRoom(room,id,online,seed){
 if(room.host!==id)throw Error('Only the host can start.');
 if(room.world&&room.world.status!=='over')throw Error('Match already running.');
 const seats=room.players.filter(p=>online.has(p.id));
 if(seats.length<2)throw Error('Need two connected players.');
 room.players=seats;room.world=createWorld(seats.map(p=>p.id),seed);room.round++;
}
export function acceptInput(room,id,msg,now,inputs){
 if(msg.round!==room.round||!room.world||room.world.status==='over'||!room.world.players.some(p=>p.id===id))return false;
 if(!validInput(msg)||(msg.reset===true&&(msg.dir!==-1||msg.fire)))throw Error('Invalid controls.');
 const old=inputs.get(id),seq=msg.seq;
 if(seq!==undefined&&(!Number.isSafeInteger(seq)||seq<1))throw Error('Invalid input sequence.');
 if(seq!==undefined&&old?.seq!==undefined&&(seq<old.seq||(seq===old.seq&&(msg.dir!==old.dir||msg.fire!==old.fire))))return false;
 const next={dir:msg.dir,fire:msg.fire,at:now,seq};
 const pending=old&&now-old.at<INPUT_TTL?(old.pending??[]):[];
 if(msg.reset===true){pending.length=0;const p=room.world.players.find(p=>p.id===id);p.pendingDir=-1;}
 else if(!old||old.dir!==next.dir||old.fire!==next.fire)pending.push({...next});
 // Bound queued transitions; preserve newest release if a client floods.
 if(pending.length>4)pending.splice(0,pending.length-4);
 inputs.set(id,{...next,pending});return true;
}
export function advanceRoom(room,online,inputs,now,acks){
 if(!room.world||room.world.status==='over'||!room.world.players.some(p=>online.has(p.id)))return false;
 const commands=Object.fromEntries(room.players.map(p=>{const m=inputs.get(p.id),tank=room.world.players.find(t=>t.id===p.id);
  if(!online.has(p.id)||!m||now-m.at>=INPUT_TTL){if(m)m.pending=[];if(tank)tank.pendingDir=-1;return [p.id,NEUTRAL];}
  if(room.world.status!=='playing'){m.pending=[];return [p.id,NEUTRAL];}
  while(m.pending?.length&&now-m.pending[0].at>=INPUT_TTL)m.pending.shift();
  return [p.id,m.pending?.shift()??m];}));
 if(acks&&room.world.status==='playing')for(const [id,m] of Object.entries(commands))if(Number.isSafeInteger(m.seq)&&acks[id]?.seq!==m.seq)acks[id]={seq:m.seq,tick:room.world.tick+1};
 step(room.world,commands);return true;
}
export function snapshot(room,online){return {type:'state',geometry:WORLD_VERSION,round:room.round,host:room.host,players:publicRoster(room.players,online),world:room.world};}
export { HZ };
