import { DurableObject } from "cloudflare:workers";
import { scheduleRoom } from "../../shared/server/idle.mjs";
import { RoomSession } from "./room-service.mjs";
import { roomRouter, roomLobbyClass } from "../../shared/server/cloudflare-rooms.mjs";

export default roomRouter("");
export class RoomLobby extends roomLobbyClass(DurableObject, "number") {}
// Historical class identity retained for Cloudflare migration v3.
// This no longer hosts or advertises Chicken gameplay.
export class ChickenRoom extends DurableObject {}

// Cloudflare adapter: storage, alarms and hibernating socket attachments only.
export class NumberRoom extends DurableObject {
  constructor(ctx,env) {
    super(ctx,env);this.ctx=ctx;
    const wrap=ws=>({
      native:ws,get readyState(){return ws.readyState;},
      send:text=>ws.send(text),close:(code,reason)=>ws.close(code,reason),
      getAttachment:()=>ws.deserializeAttachment(),setAttachment:value=>ws.serializeAttachment(value)
    });
    // Preserve socket wrapper identity for replacement/disconnect checks.
    const wrappers=new WeakMap();
    this.socket=ws=>{if(!wrappers.has(ws))wrappers.set(ws,wrap(ws));return wrappers.get(ws);};
    this.room=new RoomSession({
      runExclusive:fn=>ctx.blockConcurrencyWhile(fn),
      load:()=>ctx.storage.get('game'),save:value=>ctx.storage.put('game',value),
      remove:async()=>{await ctx.storage.deleteAll();await ctx.storage.deleteAlarm();},schedule:deadline=>scheduleRoom(ctx.storage,deadline),
      sockets:()=>ctx.getWebSockets().map(this.socket),addSocket:socket=>ctx.acceptWebSocket(socket.native)
    });
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong'));
  }
  async fetch(request) {
    const path=new URL(request.url).pathname;
    if(path==='/status'&&request.method==='GET') {
      const status=await this.room.status();return status?Response.json(status):new Response(null,{status:410});
    }
    if(path==='/init'&&request.method==='POST') {
      const {token,created}=await request.json();await this.room.initialize(token,created);
      return new Response('Created');
    }
    if(path!=='/socket'||request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return new Response(null,{status:404});
    const [client,server]=Object.values(new WebSocketPair());
    // Admission runs within the room's serialized queue. Accept only on success.
    const socket=this.socket(server);
    const status=await this.room.accept(socket);
    return status===101?new Response(null,{status:101,webSocket:client}):new Response('Room unavailable',{status});
  }
  webSocketMessage(ws,raw){return this.room.webSocketMessage(this.socket(ws),raw);}
  webSocketClose(ws,code,reason){return this.room.disconnect(this.socket(ws),code,reason);}
  webSocketError(ws){return this.room.disconnect(this.socket(ws),1011,'Connection failed');}
  alarm(){return this.room.alarm();}
}
