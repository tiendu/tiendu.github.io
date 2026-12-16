import {DurableObject} from 'cloudflare:workers';
import {roomRouter,roomLobbyClass} from '../../shared/server/cloudflare-rooms.mjs';
import {cleanName} from '../../shared/server/name.mjs';
import {onlineSockets,replacePlayerSocket,countMessage} from '../../shared/server/connections.mjs';
import {initRoom,joinRoom,transferHost,leaveRoom,command,roomView,tick} from './room.mjs';
import {prepareTurn,done,BOT_MS,TURN_MS} from '../core/table.mjs';
import {syncIdleExpiry,loadLiveRoom,scheduleRoom,nextDeadline} from '../../shared/server/idle.mjs';
export default roomRouter('/rummy');
export class RummyLobby extends roomLobbyClass(DurableObject,'rummy'){}
const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
export class RummyRoom extends DurableObject{
 online(exclude=null){return onlineSockets(this.ctx.getWebSockets()).filter(ws=>ws!==exclude);}
 ids(exclude=null){return new Set(this.online(exclude).map(ws=>ws.deserializeAttachment().id));}
 async save(r,wasIdle=r.expires!==null,exclude=null){
  const occupied=this.ids(exclude).size>0,now=Date.now();syncIdleExpiry(r,occupied,now);
  if(occupied&&r.table){
   if(wasIdle&&!done(r.table)){
    const actor=r.table.players[r.table.g.turn];
    r.table.deadline=now+(actor.bot||!r.players.some(p=>p.id===actor.id)?BOT_MS:TURN_MS);
   }
   prepareTurn(r.table,random);
  }
  await this.ctx.storage.put('room',r);
  await scheduleRoom(this.ctx.storage,nextDeadline(r.expires,occupied?(r.table?.deadline||null):null));
 }
 async load(now=Date.now(),exclude=null){return loadLiveRoom(this.ctx,this.ids(exclude).size>0,(r,wasIdle)=>this.save(r,wasIdle,exclude),now);}
 broadcast(r,exclude=null){const online=this.ids(exclude);for(const ws of this.online(exclude)){try{ws.send(JSON.stringify(roomView(r,ws.deserializeAttachment().id,online)));}catch{ /* socket closed */ }}}
 async fetch(req){return this.ctx.blockConcurrencyWhile(async()=>{
  const path=new URL(req.url).pathname;
  if(path==='/init'&&req.method==='POST'){
   if(await this.ctx.storage.get('room'))return new Response('Already initialized',{status:409});
   await this.save(initRoom(await req.json()));return new Response(null,{status:204});
  }
  const r=await this.load();if(!r)return new Response('Room expired',{status:410});
  if(path==='/status'&&req.method==='GET')return Response.json({expires:r.expires});
  if(path!=='/socket'||req.headers.get('Upgrade')?.toLowerCase()!=='websocket')return new Response('Not found',{status:404});
  if(this.ctx.getWebSockets().filter(s=>s.readyState===1).length>=12)return new Response('Room full',{status:429});
  const [client,server]=Object.values(new WebSocketPair());this.ctx.acceptWebSocket(server);server.serializeAttachment({at:Date.now(),count:0});return new Response(null,{status:101,webSocket:client});
 });}
 async webSocketMessage(ws,raw){return this.ctx.blockConcurrencyWhile(async()=>{try{if(ws.readyState!==1)return;const now=Date.now(),peer=countMessage(ws,raw,16,now);if(!peer)return ws.close(1008,'Input limit');const msg=JSON.parse(raw),r=await this.load(now);if(!r)return ws.close(1001,'Room expired');if(!peer.id){if(msg.type!=='join')throw Error('Join first.');const p=joinRoom(r,{...msg,name:cleanName(msg.name)},this.ids(),()=>crypto.randomUUID());replacePlayerSocket(this.online(),ws,p.id);peer.id=p.id;ws.serializeAttachment(peer);transferHost(r,this.ids());await this.save(r);ws.send(JSON.stringify({type:'identity',you:p.id,key:p.key}));}else if(msg.type==='leave'){leaveRoom(r,peer.id,this.ids(),()=>crypto.randomUUID(),now);peer.id=null;ws.serializeAttachment(peer);ws.close(1000,'Left room');await this.save(r);}else{command(r,peer.id,msg,this.ids(),random,now);await this.save(r);}this.broadcast(r);}catch(e){if(ws.readyState===1)ws.send(JSON.stringify({type:'error',error:e.message}));}});}
 async webSocketClose(ws){try{ws.close();}catch{}await this.ctx.blockConcurrencyWhile(async()=>{const r=await this.load(Date.now(),ws);if(!r)return;transferHost(r,this.ids(ws));await this.save(r,r.expires!==null,ws);this.broadcast(r,ws);});}
 async webSocketError(ws){try{ws.close(1011,'Socket error');}catch{}return this.webSocketClose(ws);}
 async alarm(){return this.ctx.blockConcurrencyWhile(async()=>{const now=Date.now(),r=await this.load(now);if(!r)return;if(!this.ids().size){await this.save(r);return;}try{tick(r,now,random);}catch(e){console.error('Rummy timeout:',e);if(r.table){r.table.g.stalled=true;r.table.g.stallReason='engine-error';r.table.deadline=0;r.table.rev++;}}await this.save(r);this.broadcast(r);});}
}
