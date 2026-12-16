import {sessionStats} from '../core/results.mjs';
import {cleanName} from '../../shared/server/name.mjs';
import {startTable,view,act,auto,done,BOT_MS} from '../core/table.mjs';
export function initRoom({room,id,token,expires}){return {room,id,token,expires,idleTTL:true,players:[],host:null,table:null,seats:4};}
export function joinRoom(r,msg,online,uuid){
 if(msg.key){const p=r.players.find(p=>p.key===msg.key);if(!p)throw Error('Invalid reconnect key.');return p;}
 if(r.table&&!done(r.table))throw Error('Match already running.');
 if(!r.host&&msg.token!==r.token)throw Error('Host must join first.');
 const name=cleanName(msg.name);if(!name)throw Error('Enter your name (1–16 characters).');
 if(r.players.length>=6){
  // A disconnected reservation must not permanently fill a completed room.
  // Keep the host reservation if everyone is offline; never evict live seats.
  const i=r.players.findIndex(p=>!online.has(p.id)&&p.id!==r.host);
  if(i<0)throw Error('Room full.');
  r.players.splice(i,1);
 }
 const p={id:uuid(),key:uuid(),name};r.players.push(p);if(!r.host)r.host=p.id;return p;
}
export function transferHost(r,online){
 if(!r.host||!online.has(r.host)){const next=r.players.find(p=>online.has(p.id));if(next)r.host=next.id;}
}
// Explicit departure removes room membership, not cards from the current round.
// The shared timeout policy finishes the departed seat's turns.
export function leaveRoom(r,id,online,uuid,now=Date.now()){
 r.players=r.players.filter(p=>p.id!==id);
 if(r.host===id){r.host=r.players.find(p=>online.has(p.id))?.id??r.players[0]?.id??null;if(!r.host)r.token=uuid();}
 accelerateDeparted(r,now);
}
// Intentional departures do not get a fresh 30-second timeout each round.
// Unexpected disconnects retain their original deadline for reconnects.
function accelerateDeparted(r,now){
 const t=r.table;if(t&&!done(t)&&!t.players[t.g.turn].bot&&!r.players.some(p=>p.id===t.players[t.g.turn].id))t.deadline=Math.min(t.deadline,now+BOT_MS);
}
export function command(r,id,msg,online,random,now){
 if(!r.players.some(p=>p.id===id)||!online.has(id))throw Error('Join first.');
 if(msg.type==='start'){
  if(id!==r.host)throw Error('Only host can start.');
  if(r.table&&!done(r.table))throw Error('Match running.');
  const humans=r.players.filter(p=>online.has(p.id)),seats=msg.seats;
  if(!Number.isInteger(seats)||seats<2||seats>6||seats<humans.length)throw Error('Choose enough seats (2–6).');
  const rev=r.table?.rev??-1;
  const table=startTable(humans,seats,random,now,r.table?sessionStats(r.table):[]);
  table.rev=rev+1;r.seats=seats;r.table=table;return;
 }
 if(!r.table)throw Error('Start first.');
 if(now>=r.table.deadline&&!done(r.table))throw Error('Turn expired.');
 act(r.table,id,msg,random,now);accelerateDeparted(r,now);
}
export function roomView(r,id,online){return {type:'state',room:r.room,host:r.host,seats:r.seats,expires:r.expires,players:r.players.map(p=>({id:p.id,name:p.name,online:online.has(p.id)})),table:r.table?view(r.table,id):null};}
export function tick(r,now,random){if(r.table&&!done(r.table)&&now>=r.table.deadline){auto(r.table,random,now);accelerateDeparted(r,now);return true;}return false;}
