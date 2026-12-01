import { NET_VERSION, encodeState, loopBudget } from '../core/network.mjs';
import { WORLD_VERSION } from '../core/maps.mjs';
import { DurableObject } from 'cloudflare:workers';
import { roomRouter, roomLobbyClass } from '../../shared/server/cloudflare-rooms.mjs';
import { cleanName } from '../../shared/server/name.mjs';
import { newRoom, joinRoom, reconcileHost, startRoom, acceptInput, advanceRoom, snapshot, restoreRoom, refreshSeats, HZ } from './session.mjs';
export default roomRouter('/tank');
export class TankLobby extends roomLobbyClass(DurableObject,'tank') {}
// Active matches use an in-memory 30 Hz loop; no per-tick storage writes.
// Hibernating socket attachments retain identity, and recovery restores a checkpoint.
export class TankRoom extends DurableObject {
 constructor(ctx,env){
  super(ctx,env);this.ctx=ctx;this.room=null;this.inputs=new Map();this.timer=null;this.lastSaved=0;this.saving=Promise.resolve();this.acks=Object.create(null);this.baseline=null;this.seq=0;this.lastFull=0;
  ctx.blockConcurrencyWhile(async()=>{
   const stored=await ctx.storage.get('room')??null,oldRound=stored?.round;
   this.room=restoreRoom(stored);
   if(this.room&&oldRound!==this.room.round)await ctx.storage.put('room',this.room);
   for(const ws of ctx.getWebSockets())if(ws.deserializeAttachment()?.geometry!==WORLD_VERSION)ws.close(1008,'Game updated. Reload to rejoin.');
  });
 }
 online(){return new Set(this.peers().map(ws=>ws.deserializeAttachment().id));}
 peers(){return this.ctx.getWebSockets().filter(ws=>ws.readyState===1&&ws.deserializeAttachment()?.id);}
 send(ws,msg){try{if(ws.readyState===1)ws.send(JSON.stringify(msg));}catch{try{ws.close(1011,'Send failed');}catch{}}}
 broadcast(force=true){
  if(!this.room)return;
  const peers=this.peers(),state=snapshot(this.room,new Set(peers.map(ws=>ws.deserializeAttachment().id))),now=Date.now();
  const next=this.seq+1;
  const frame=encodeState(state,this.baseline,next,this.seq,this.acks,force||now-this.lastFull>=2000);
  if(frame.type==='state')this.lastFull=now;
  const data=JSON.stringify(frame),legacy=peers.some(ws=>ws.deserializeAttachment().network!==NET_VERSION)?JSON.stringify(state):null;
  this.baseline=structuredClone(state);this.baselineAcks=structuredClone(this.acks);this.seq=next;
  for(const ws of peers)try{ws.send(ws.deserializeAttachment().network===NET_VERSION?data:legacy);}catch{try{ws.close(1011,'Send failed');}catch{}}
 }
 save(){const data=structuredClone(this.room);this.lastSaved=Date.now();this.saving=this.saving.catch(()=>{}).then(()=>this.ctx.storage.put('room',data));return this.saving;}
 stop(){if(this.timer!==null)clearInterval(this.timer);this.timer=null;}
 ensureLoop(){
  if(this.timer!==null||!this.room?.world||this.room.world.status==='over'||!this.online().size)return;
  const interval=1000/HZ;let last=Date.now(),acc=0;
  this.timer=setInterval(()=>{
   const now=Date.now();if(!this.room||this.room.expires<=now){this.stop();return;}
   const budget=loopBudget(acc,now-last,interval);last=now;acc=budget.acc;
   const online=this.online(),before=this.room.world.tick;
   for(let i=0;i<budget.steps;i++){
    if(!advanceRoom(this.room,online,this.inputs,now,this.acks)){this.stop();this.save().catch(()=>{});return;}
    if(this.room.world.status==='over')break;
   }
   if(this.room.world.status==='over')refreshSeats(this.room,online,now);
   if(Math.floor(before/2)!==Math.floor(this.room.world.tick/2)||this.room.world.status==='over')this.broadcast(false);
   if(now-this.lastSaved>=2000||this.room.world.status==='over')this.save().catch(()=>{});
   if(this.room.world.status==='over')this.stop();
  },interval);
 }
 async fetch(request){
  const path=new URL(request.url).pathname;
  if(path==='/init'&&request.method==='POST'){
   if(this.room)return new Response(null,{status:409});
   this.room=newRoom(await request.json());await this.save();await this.ctx.storage.setAlarm(this.room.expires);return new Response(null,{status:204});
  }
  if(!this.room||this.room.expires<=Date.now())return new Response('Room expired',{status:410});
  if(path!=='/socket'||request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return new Response('Not found',{status:404});
  for(const ws of this.ctx.getWebSockets()){const p=ws.deserializeAttachment();if(!p?.id&&Date.now()-(p?.at??0)>10000)ws.close(1008,'Join timeout');}
  if(this.ctx.getWebSockets().filter(ws=>ws.readyState===1).length>=8)return new Response('Room busy',{status:429});
  const [client,server]=Object.values(new WebSocketPair());this.ctx.acceptWebSocket(server);server.serializeAttachment({at:Date.now(),count:0});
  return new Response(null,{status:101,webSocket:client});
 }
 async webSocketMessage(ws,raw){
  const now=Date.now(),peer=ws.deserializeAttachment();
  if(!this.room||this.room.expires<=now)return ws.close(1001,'Room expired');
  if(now-peer.at>=1000){peer.at=now;peer.count=0;}peer.count++;ws.serializeAttachment(peer);
  if(typeof raw!=='string'||raw.length>512||peer.count>40)return ws.close(1008,'Input limit');
  try{
   const msg=JSON.parse(raw);if(!msg||typeof msg!=='object')throw Error('Invalid message.');
   if(!peer.id){
    if(msg.type!=='join')throw Error('Join first.');
    if(msg.geometry!==WORLD_VERSION){this.send(ws,{type:'error',error:'Game updated. Reload to rejoin.'});return ws.close(1008,'Game updated. Reload to rejoin.');}
    refreshSeats(this.room,this.online(),now);
    const p=joinRoom(this.room,{...msg,name:cleanName(msg.name)},()=>crypto.randomUUID());
    for(const old of this.peers())if(old!==ws&&old.deserializeAttachment().id===p.id)old.close(1000,'Reconnected elsewhere');
    this.inputs.delete(p.id);delete this.acks[p.id];peer.id=p.id;peer.geometry=WORLD_VERSION;peer.network=msg.network===NET_VERSION?NET_VERSION:0;ws.serializeAttachment(peer);

    // Preserve a reserved host seat until its creator arrives.
    if(this.room.host)reconcileHost(this.room,this.online());
    refreshSeats(this.room,this.online(),now);
    await this.save();this.send(ws,{type:'identity',you:p.id,key:p.key});this.broadcast();this.ensureLoop();return;
   }
   if(!this.room.players.some(p=>p.id===peer.id))return ws.close(1008,'Rejoin room');
   if(msg.type==='ping'&&Number.isSafeInteger(msg.n)){this.send(ws,{type:'pong',n:msg.n});return;}
   if(msg.type==='resync'&&peer.network===NET_VERSION){
    // Send an independent copy of the latest published baseline; do not
    // disturb other clients' delta sequences or force a room-wide broadcast.
    if(this.baseline)this.send(ws,{...this.baseline,network:NET_VERSION,seq:this.seq,acks:this.baselineAcks});else this.broadcast();return;
   }
   if(msg.type==='input'){acceptInput(this.room,peer.id,msg,now,this.inputs);this.ensureLoop();return;}
   if(msg.type==='start'){
    if(msg.bots!==undefined&&msg.bots!==0)throw Error('AI teammates are no longer supported.');
    startRoom(this.room,peer.id,this.online(),crypto.getRandomValues(new Uint32Array(1))[0]);this.inputs.clear();this.acks=Object.create(null);await this.save();this.broadcast();this.ensureLoop();
   }else if(msg.type==='leave'){
    this.inputs.delete(peer.id);delete this.acks[peer.id];
    // Preserve the seat during a match; a disconnected tank receives neutral input.
    if(!this.room.world||this.room.world.status==='over')this.room.players=this.room.players.filter(p=>p.id!==peer.id);
    ws.serializeAttachment({at:now,count:0});ws.close(1000,'Left room');await this.changed();
   }else throw Error('Unknown action.');
  }catch(error){this.send(ws,{type:'error',error:error.message});}
 }
 async changed(){if(!this.room||this.room.expires<=Date.now())return;const online=this.online();refreshSeats(this.room,online,Date.now());reconcileHost(this.room,online);if(!online.size)this.stop();await this.save();this.broadcast();}
 async webSocketClose(ws){const id=ws.deserializeAttachment()?.id;try{ws.close();}catch{}if(id&&!this.online().has(id))this.inputs.delete(id);await this.changed();}
 webSocketError(ws){try{ws.close(1011,'Connection failed');}catch{}return this.webSocketClose(ws);}
 async alarm(){this.stop();this.room=null;for(const ws of this.ctx.getWebSockets())ws.close(1001,'Room expired');await this.saving.catch(()=>{});await this.ctx.storage.deleteAll();}
}
