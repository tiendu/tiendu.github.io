import { WORLD_VERSION } from '../core/maps.mjs';
import { DurableObject } from 'cloudflare:workers';
import { roomRouter, roomLobbyClass } from '../../shared/server/cloudflare-rooms.mjs';
import { cleanName } from '../../shared/server/name.mjs';
import { newRoom, joinRoom, reconcileHost, startRoom, acceptInput, advanceRoom, snapshot, restoreRoom, HZ } from './session.mjs';
export default roomRouter('/tank');
export class TankLobby extends roomLobbyClass(DurableObject,'tank') {}
// Active matches use an in-memory 30 Hz loop; no per-tick storage writes.
// Hibernating socket attachments retain identity, and recovery restores a checkpoint.
export class TankRoom extends DurableObject {
 constructor(ctx,env){
  super(ctx,env);this.ctx=ctx;this.room=null;this.inputs=new Map();this.timer=null;this.lastSaved=0;this.saving=Promise.resolve();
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
 broadcast(){if(!this.room)return;const data=JSON.stringify(snapshot(this.room,this.online()));for(const ws of this.peers())try{ws.send(data);}catch{try{ws.close(1011,'Send failed');}catch{}}}
 save(){const data=structuredClone(this.room);this.lastSaved=Date.now();this.saving=this.saving.catch(()=>{}).then(()=>this.ctx.storage.put('room',data));return this.saving;}
 stop(){if(this.timer!==null)clearInterval(this.timer);this.timer=null;}
 ensureLoop(){
  if(this.timer!==null||!this.room?.world||this.room.world.status==='over'||!this.online().size)return;
  this.timer=setInterval(()=>{
   const now=Date.now();if(!this.room||this.room.expires<=now){this.stop();return;}
   if(!advanceRoom(this.room,this.online(),this.inputs,now)){this.stop();this.save().catch(()=>{});return;}
   if(this.room.world.tick%3===0||this.room.world.status==='over')this.broadcast();
   if(now-this.lastSaved>=2000||this.room.world.status==='over')this.save().catch(()=>{});
   if(this.room.world.status==='over')this.stop();
  },1000/HZ);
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
    const p=joinRoom(this.room,{...msg,name:cleanName(msg.name)},()=>crypto.randomUUID());
    for(const old of this.peers())if(old!==ws&&old.deserializeAttachment().id===p.id)old.close(1000,'Reconnected elsewhere');
    this.inputs.delete(p.id);peer.id=p.id;peer.geometry=WORLD_VERSION;ws.serializeAttachment(peer);

    // Preserve a reserved host seat until its creator arrives.
    if(this.room.host)reconcileHost(this.room,this.online());
    await this.save();this.send(ws,{type:'identity',you:p.id,key:p.key});this.broadcast();this.ensureLoop();return;
   }
   if(!this.room.players.some(p=>p.id===peer.id))return ws.close(1008,'Rejoin room');
   if(msg.type==='input'){acceptInput(this.room,peer.id,msg,now,this.inputs);this.ensureLoop();return;}
   if(msg.type==='start'){
    startRoom(this.room,peer.id,this.online(),msg.bots,crypto.getRandomValues(new Uint32Array(1))[0]);this.inputs.clear();await this.save();this.broadcast();this.ensureLoop();
   }else if(msg.type==='leave'){
    this.inputs.delete(peer.id);
    // Preserve the seat during a match; a disconnected tank receives neutral input.
    if(!this.room.world||this.room.world.status==='over')this.room.players=this.room.players.filter(p=>p.id!==peer.id);
    ws.serializeAttachment({at:now,count:0});ws.close(1000,'Left room');await this.changed();
   }else throw Error('Unknown action.');
  }catch(error){this.send(ws,{type:'error',error:error.message});}
 }
 async changed(){if(!this.room||this.room.expires<=Date.now())return;const online=this.online();reconcileHost(this.room,online);if(!online.size)this.stop();await this.save();this.broadcast();}
 async webSocketClose(ws){const id=ws.deserializeAttachment()?.id;try{ws.close();}catch{}if(id&&!this.online().has(id))this.inputs.delete(id);await this.changed();}
 webSocketError(ws){try{ws.close(1011,'Connection failed');}catch{}return this.webSocketClose(ws);}
 async alarm(){this.stop();this.room=null;for(const ws of this.ctx.getWebSockets())ws.close(1001,'Room expired');await this.saving.catch(()=>{});await this.ctx.storage.deleteAll();}
}
