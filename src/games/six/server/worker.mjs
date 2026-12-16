import { DurableObject } from 'cloudflare:workers';
import { roomRouter, roomLobbyClass } from '../../shared/server/cloudflare-rooms.mjs';
import { cleanName } from '../../shared/server/name.mjs';
import { onlineSockets, replacePlayerSocket, countMessage, publicRoster } from '../../shared/server/connections.mjs';
import { createGame, guess, rollDie, MAX_PLAYERS, DEFAULT_ROUNDS, DEFAULT_SIDES } from '../core/rules.mjs';
import { roomRounds, roomDieSides, setRoomSettings } from './settings.mjs';
import { recordWin } from '../core/series.mjs';
import { syncIdleExpiry, loadLiveRoom, scheduleRoom } from '../../shared/server/idle.mjs';

export default roomRouter('/six');
export class SixLobby extends roomLobbyClass(DurableObject, 'six') {}
export class SixRoom extends DurableObject {
  async save(room,exclude=null) {
    syncIdleExpiry(room,this.online(exclude).length>0);
    await this.ctx.storage.put('room',room);
    await scheduleRoom(this.ctx.storage,room.expires);
  }
  async load(now=Date.now(),exclude=null) {
    return loadLiveRoom(this.ctx,this.online(exclude).length>0,room=>this.save(room,exclude),now);
  }
  async fetch(request) {return this.ctx.blockConcurrencyWhile(async()=>{
    const path = new URL(request.url).pathname;
    if (path === '/init' && request.method === 'POST') {
      if(await this.ctx.storage.get('room'))return new Response('Already initialized',{status:409});
      const {room,id,token,expires} = await request.json();
      await this.save({room,id,token,expires,idleTTL:true,players:[],host:null,game:null,round:0,rounds:DEFAULT_ROUNDS,dieSides:DEFAULT_SIDES,wins:{}});
      return new Response(null,{status:204});
    }
    const room = await this.load();
    if (!room) return new Response('Room expired',{status:410});
    if(path==='/status'&&request.method==='GET')return Response.json({expires:room.expires});
    if (path !== '/socket' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Not found',{status:404});
    if (this.ctx.getWebSockets().filter(s=>s.readyState===1).length >= MAX_PLAYERS + 5) return new Response('Room full',{status:429});
    const [client,server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({at:Date.now(),count:0});
    return new Response(null,{status:101,webSocket:client});
  });}
  online(exclude=null) {return onlineSockets(this.ctx.getWebSockets()).filter(ws=>ws!==exclude);}
  async broadcast(room,exclude=null) {
    const online = new Set(this.online(exclude).map(ws=>ws.deserializeAttachment().id));
    const message = JSON.stringify({type:'state',players:publicRoster(room.players,online),host:room.host,round:room.round,rounds:roomRounds(room),dieSides:roomDieSides(room),game:room.game,wins:room.wins ?? {}});
    for(const ws of this.online(exclude))try{ws.send(message);}catch{ /* closed socket */ }
  }
  async webSocketMessage(ws,raw) {
    return this.ctx.blockConcurrencyWhile(async()=>{
      try {
        if(ws.readyState!==1)return;
        const now=Date.now(),peer=countMessage(ws,raw,16,now);
        if(!peer) return ws.close(1008,'Input limit');
        const msg=JSON.parse(raw),room=await this.load(now);
        if(!room)return ws.close(1001,'Room expired');
        if(!peer.id){
          if(msg.type!=='join')throw Error('Join first.');
          let player=room.players.find(p=>p.key===msg.key);
          if(!player){
            if(room.players.length>=MAX_PLAYERS)throw Error('Room full.');
            const name=cleanName(msg.name);if(!name)throw Error('Enter a name (1–16 characters).');
            player={id:crypto.randomUUID(),key:crypto.randomUUID(),name};room.players.push(player);
            if(msg.token===room.token && !room.host)room.host=player.id;
          }
          replacePlayerSocket(this.online(),ws,player.id);
          if(!room.host)room.host=player.id;
          peer.id=player.id;ws.serializeAttachment(peer);
          ws.send(JSON.stringify({type:'identity',you:player.id,key:player.key}));
        } else if(msg.type==='settings') {
          setRoomSettings(room, peer.id, Object.fromEntries(
            Object.entries(msg).filter(([key]) => key === 'rounds' || key === 'dieSides')
          ));
        } else if(msg.type==='start') {
          if(peer.id!==room.host)throw Error('Only the host can start.');
          if(room.game&&!room.game.over)throw Error('Game already running.');
          const online=new Set(this.online().map(s=>s.deserializeAttachment().id));
          const seats=room.players.filter(p=>online.has(p.id)).map(p=>p.id);
          if(seats.length<2)throw Error('Need at least two connected players.');
          const sides=roomDieSides(room);
          const offset=(room.round ?? 0)%seats.length;
          const order=[...seats.slice(offset),...seats.slice(0,offset)];
          room.game=createGame(order,rollDie(sides),roomRounds(room),sides);room.round++;
        } else if(msg.type==='guess') {
          if(!room.game)throw Error('Start the game first.');
          if(msg.move!==room.game.moves)throw Error('Outdated turn.');
          // Only the authoritative final move awards a series win.
          // Duplicate/outdated guesses are rejected by the move number.
          guess(room.game,peer.id,msg.choice,rollDie(room.game.dieSides ?? 6));
          if(room.game.over)room.wins=recordWin(room.wins ?? {},room.game.winner);
        } else if(msg.type==='leave') {
          if(room.game&&!room.game.over&&room.game.alive.includes(peer.id))throw Error('Finish the game before leaving.');
          room.players=room.players.filter(p=>p.id!==peer.id);
          if(room.wins)delete room.wins[peer.id];
          if(room.host===peer.id)room.host=room.players[0]?.id??null;
          peer.id=null;ws.serializeAttachment(peer);ws.close(1000,'Left room');
        } else throw Error('Unknown action.');
        await this.save(room);
        await this.broadcast(room);
      }catch(error){if(ws.readyState===1)ws.send(JSON.stringify({type:'error',error:error.message}));}
    });
  }
  async webSocketClose(ws) {
    try{ws.close();}catch{}
    await this.ctx.blockConcurrencyWhile(async()=>{
      const room=await this.load(Date.now(),ws);if(!room)return;
      const online=this.online(ws);
      if(room.host&&!online.some(s=>s.deserializeAttachment().id===room.host))room.host=online[0]?.deserializeAttachment().id??null;
      await this.save(room,ws);await this.broadcast(room,ws);
    });
  }
  async webSocketError(ws){try{ws.close(1011,'Socket error');}catch{}return this.webSocketClose(ws);}
  async alarm(){return this.ctx.blockConcurrencyWhile(async()=>{const room=await this.load();if(room)await this.save(room);});}
}
