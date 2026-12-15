import {DurableObject} from 'cloudflare:workers';
import {roomRouter,roomLobbyClass} from '../../shared/server/cloudflare-rooms.mjs';
import {cleanName} from '../../shared/server/name.mjs';
import {onlineSockets,replacePlayerSocket,countMessage} from '../../shared/server/connections.mjs';
import {initRoom,joinRoom,transferHost,command,roomView,tick} from './room.mjs';
import {prepareTurn} from '../core/table.mjs';
export default roomRouter('/rummy');
export class RummyLobby extends roomLobbyClass(DurableObject,'rummy'){}
const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
export class RummyRoom extends DurableObject{
 online(){return onlineSockets(this.ctx.getWebSockets());}
 ids(){return new Set(this.online().map(ws=>ws.deserializeAttachment().id));}
 async save(r){if(r.table)prepareTurn(r.table,random);await this.ctx.storage.put('room',r);await this.ctx.storage.setAlarm(Math.min(r.expires,r.table?.deadline||r.expires));}
 broadcast(r){const online=this.ids();for(const ws of this.online()){try{ws.send(JSON.stringify(roomView(r,ws.deserializeAttachment().id,online)));}catch{ /* socket closed */ }}}
 async fetch(req){const path=new URL(req.url).pathname;if(path==='/init'&&req.method==='POST')return this.ctx.blockConcurrencyWhile(async()=>{if(await this.ctx.storage.get('room'))return new Response('Already initialized',{status:409});await this.save(initRoom(await req.json()));return new Response(null,{status:204});});const r=await this.ctx.storage.get('room');if(!r||r.expires<=Date.now())return new Response('Room expired',{status:410});if(path!=='/socket'||req.headers.get('Upgrade')?.toLowerCase()!=='websocket')return new Response('Not found',{status:404});if(this.ctx.getWebSockets().filter(s=>s.readyState===1).length>=12)return new Response('Room full',{status:429});const [client,server]=Object.values(new WebSocketPair());this.ctx.acceptWebSocket(server);server.serializeAttachment({at:Date.now(),count:0});return new Response(null,{status:101,webSocket:client});}
 async webSocketMessage(ws,raw){return this.ctx.blockConcurrencyWhile(async()=>{try{const now=Date.now(),peer=countMessage(ws,raw,16,now);if(!peer)return ws.close(1008,'Input limit');const msg=JSON.parse(raw),r=await this.ctx.storage.get('room');if(!r||r.expires<=now)return ws.close(1001,'Room expired');if(!peer.id){if(msg.type!=='join')throw Error('Join first.');const p=joinRoom(r,{...msg,name:cleanName(msg.name)},this.ids(),()=>crypto.randomUUID());replacePlayerSocket(this.online(),ws,p.id);peer.id=p.id;ws.serializeAttachment(peer);transferHost(r,this.ids());await this.save(r);ws.send(JSON.stringify({type:'identity',you:p.id,key:p.key}));}else if(msg.type==='leave'){if(r.table&&!r.table.g.stalled&&r.table.g.winner===null)throw Error('Match running; disconnect to leave, AI handles timeouts.');r.players=r.players.filter(p=>p.id!==peer.id);if(r.host===peer.id){r.host=r.players[0]?.id??null;if(!r.host)r.token=crypto.randomUUID();}ws.close(1000,'Left room');await this.save(r);}else{command(r,peer.id,msg,this.ids(),random,now);await this.save(r);}this.broadcast(r);}catch(e){if(ws.readyState===1)ws.send(JSON.stringify({type:'error',error:e.message}));}});}
 async webSocketClose(ws){try{ws.close();}catch{}await this.ctx.blockConcurrencyWhile(async()=>{const r=await this.ctx.storage.get('room');if(!r)return;transferHost(r,this.ids());await this.save(r);this.broadcast(r);});}
 async webSocketError(ws){try{ws.close(1011,'Socket error');}catch{}}
 async alarm(){return this.ctx.blockConcurrencyWhile(async()=>{const r=await this.ctx.storage.get('room');if(!r)return;const now=Date.now();if(now>=r.expires){for(const ws of this.ctx.getWebSockets())try{ws.close(1001,'Room expired');}catch{}await this.ctx.storage.deleteAll();return;}try{tick(r,now,random);}catch(e){console.error('Rummy timeout:',e);if(r.table){r.table.g.stalled=true;r.table.deadline=0;}}await this.save(r);this.broadcast(r);});}
}
