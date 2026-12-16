import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ROOM_TTL} from '../server/constants.mjs';
import {syncIdleExpiry,roomExpired,nextDeadline} from '../server/idle.mjs';

// Exercise the actual Worker classes with deterministic storage and socket ports.
// Real workerd transport and the standalone SQLite adapter have separate CI checks.
async function worker(game) {
  const file=new URL(`../../${game}/server/worker.mjs`,import.meta.url);
  const source=(await readFile(file,'utf8'))
    .replace(/import\s*\{\s*DurableObject\s*\}\s*from\s*['"]cloudflare:workers['"];?/, 'class DurableObject { constructor(ctx,env) {this.ctx=ctx;this.env=env;} }')
    .replace(/from\s*(['"])(\.\.?\/[^'"]+)\1/g,(_,q,path)=>'from '+JSON.stringify(new URL(path,file).href));
  return import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
}
class Socket {
  readyState=1;sent=[];attachment=null;
  deserializeAttachment(){return structuredClone(this.attachment);}
  serializeAttachment(v){this.attachment=structuredClone(v);}
  send(text){this.sent.push(JSON.parse(text));}
  close(code){this.readyState=3;this.code=code;}
}
function context(){
  const data=new Map(),sockets=[];let queue=Promise.resolve(),alarm=null;
  return {data,sockets,get deadline(){return alarm;},storage:{
    get:async k=>structuredClone(data.get(k)),put:async(k,v)=>data.set(k,structuredClone(v)),
    setAlarm:async d=>{assert(Number.isFinite(d));alarm=d;},deleteAlarm:async()=>{alarm=null;},deleteAll:async()=>data.clear()
  },getWebSockets:()=>sockets,acceptWebSocket:ws=>sockets.push(ws),setWebSocketAutoResponse:()=>{},
  blockConcurrencyWhile(fn){const task=queue.then(fn);queue=task.catch(()=>{});return task;}};
}
const startTime=1_700_000_000_000;
const request=path=>new Request(`https://room/${path}`);
const create=lobby=>lobby.fetch(new Request('https://lobby/create',{method:'POST'}));
const lookup=(lobby,code)=>lobby.fetch(new Request(`https://lobby/rooms/${code}`));
const status=async room=>{const result=await room.fetch(request('status'));assert.equal(result.status,200);return (await result.json()).expires;};
async function setup(game){
  const w=await worker(game);
  const [Lobby,Room]=game==='number'?[w.RoomLobby,w.NumberRoom]:game==='six'?[w.SixLobby,w.SixRoom]:[w.RummyLobby,w.RummyRoom];
  const rooms=new Map(),lobbyCtx=context();
  const env={MAX_ROOMS:'1',ROOMS:{getByName(id){
    if(!rooms.has(id)){const ctx=context();rooms.set(id,{ctx,room:new Room(ctx,{})});}
    return {fetch:req=>rooms.get(id).room.fetch(req)};
  }}};
  const lobby=new Lobby(lobbyCtx,env),response=await create(lobby);
  assert.equal(response.status,200);
  const {room:code,token}=await response.json(),id=lobby.leases[code].id;
  return {lobby,lobbyCtx,Lobby,Room,env,code,token,...rooms.get(id),restart(){const slot=rooms.get(id);slot.room=new Room(slot.ctx,{});return slot.room;}};
}
function pending(game,ctx){
  const ws=new Socket();
  ws.serializeAttachment(game==='number'?{player:null,last:0,joinBy:Date.now()+10_000}:{at:Date.now(),count:0});
  ctx.acceptWebSocket(ws);return ws;
}
async function join(game,room,ctx,msg){
  const ws=pending(game,ctx);
  await room.webSocketMessage(ws,JSON.stringify({type:'join',name:'Player',...msg}));
  const identity=ws.sent.find(m=>m.type===(game==='number'?'joined':'identity'));
  assert(identity,JSON.stringify(ws.sent));
  return {ws,credential:game==='number'?{token:identity.token}:{key:identity.key}};
}

// The room service uses Cloudflare's auto-response constructor on Number.
globalThis.WebSocketRequestResponsePair=class {};

test('shared idle policy: active forever, continuous empty window, legacy migration',()=>{
  const r={expires:100};
  assert(syncIdleExpiry(r,true,200));assert.equal(r.expires,null);
  assert(!roomExpired(r,100*ROOM_TTL));assert.equal(nextDeadline(r.expires),null);
  syncIdleExpiry(r,false,300);assert.equal(r.expires,300+ROOM_TTL);
  syncIdleExpiry(r,false,400);assert.equal(r.expires,300+ROOM_TTL);
  assert(!roomExpired(r,300+ROOM_TTL-1));assert(roomExpired(r,300+ROOM_TTL));
  const legacy={expires:1};syncIdleExpiry(legacy,false,200);assert.equal(legacy.expires,200+ROOM_TTL);
  assert.equal(nextDeadline(null,30,20,undefined),20);
});

for(const game of ['number','six','rummy']){
  test(`${game}: active room survives old expiry; only 60 continuous empty minutes reclaim its code`,async t=>{
    let now=startTime;t.mock.method(Date,'now',()=>now);
    const s=await setup(game),{ctx,lobby,code,token}=s;let {room}=s;
    assert.equal(await status(room),now+ROOM_TTL);
    const host=await join(game,room,ctx,{token}),guest=await join(game,room,ctx,{});
    assert.equal(await status(room),null);
    now+=3*ROOM_TTL;await lobby.alarm();await room.alarm();
    assert.equal(await status(room),null);assert.equal((await lookup(lobby,code)).status,200);
    assert.equal((await create(lobby)).status,503);
    // Recreate both coordinator and room objects, retaining hibernated sockets.
    const resumedLobby=new s.Lobby(s.lobbyCtx,s.env);room=s.restart();
    assert.equal(await status(room),null);assert.equal((await lookup(resumedLobby,code)).status,200);
    await room.webSocketClose(host.ws,1000,'Disconnected');assert.equal(await status(room),null);
    await room.webSocketClose(guest.ws,1000,'Disconnected');const deadline=now+ROOM_TTL;
    assert.equal(await status(room),deadline);
    now+=ROOM_TTL/2;const unauth=pending(game,ctx);await room.alarm();assert.equal(await status(room),deadline);
    // Rejoin just before expiry. A stale close/alarm must not kill the room.
    now=deadline-1;const again=await join(game,room,ctx,host.credential);
    assert.equal(await status(room),null);
    const replacement=await join(game,room,ctx,host.credential);
    await room.webSocketClose(again.ws,1000,'Replaced');
    now=deadline+100;await room.alarm();await resumedLobby.alarm();assert.equal(await status(room),null);
    assert.equal(replacement.ws.readyState,1);assert.equal((await lookup(resumedLobby,code)).status,200);
    // Duplicate close and unauthenticated sockets do not restart the countdown.
    await room.webSocketClose(replacement.ws,1000,'Disconnected');const lastDeadline=now+ROOM_TTL;
    now+=500;await room.webSocketClose(replacement.ws,1000,'Duplicate close');assert.equal(await status(room),lastDeadline);
    now=lastDeadline-1;await room.alarm();assert.equal(await status(room),lastDeadline);
    const late=pending(game,ctx);now=lastDeadline;
    await room.webSocketMessage(late,JSON.stringify({type:'join',name:'Too late',...host.credential}));
    assert.equal((await room.fetch(request('status'))).status,410);assert.equal(late.readyState,3);
    assert.equal(ctx.data.size,0);assert.equal(ctx.deadline,null);assert.notEqual(unauth.readyState,1);
    assert.equal((await lookup(resumedLobby,code)).status,410);
    assert.equal((await create(resumedLobby)).status,200);
  });
  test(`${game}: persisted legacy active room is not revoked by its old lease`,async t=>{
    let now=startTime;t.mock.method(Date,'now',()=>now);
    const s=await setup(game),{ctx,lobby,code,token}=s;
    const host=await join(game,s.room,ctx,{token});
    const key=game==='number'?'game':'room',saved=ctx.data.get(key);delete saved.idleTTL;saved.expires=now+ROOM_TTL;ctx.data.set(key,saved);
    now+=2*ROOM_TTL;const room=s.restart();
    assert.equal(await status(room),null);
    await lobby.alarm();assert.equal((await lookup(lobby,code)).status,200);assert.equal(host.ws.readyState,1);
  });
}

test('lobby retains capacity on a failed status probe and retries rather than revoking a live code',async t=>{
  let now=startTime;t.mock.method(Date,'now',()=>now);
  const {roomLobbyClass}=await import('../server/cloudflare-rooms.mjs');
  const Lobby=roomLobbyClass(class {},'rummy'),ctx=context();let unavailable=false;
  const env={MAX_ROOMS:'1',ROOMS:{getByName:()=>({fetch:async req=>{
    if(new URL(req.url).pathname==='/init')return new Response(null,{status:204});
    if(unavailable)throw Error('Network failure');return Response.json({expires:null});
  }})}};
  const lobby=new Lobby(ctx,env);const {room:code}=await (await create(lobby)).json();
  unavailable=true;now+=ROOM_TTL;assert.equal((await create(lobby)).status,503);
  assert.equal((await lookup(lobby,code)).status,200);
  unavailable=false;now+=60_000;await lobby.alarm();assert.equal((await lookup(lobby,code)).status,200);
  assert.equal((await create(lobby)).status,503);
});

test('Rummy suspends AI turns while nobody is connected and restores the deadline on reconnect',async t=>{
  let now=startTime;t.mock.method(Date,'now',()=>now);
  const {room,ctx,token}=await setup('rummy');const host=await join('rummy',room,ctx,{token});
  await room.webSocketMessage(host.ws,JSON.stringify({type:'start',seats:2}));
  const initial=ctx.data.get('room').table;assert(initial);
  await room.webSocketClose(host.ws,1000,'Disconnected');const idle=ctx.data.get('room');
  assert.equal(ctx.deadline,now+ROOM_TTL);assert.equal(idle.table.g.moves,initial.g.moves);
  now+=600_000;await room.alarm();assert.deepEqual(ctx.data.get('room').table.g,idle.table.g);
  await join('rummy',room,ctx,host.credential);const resumed=ctx.data.get('room');
  assert.equal(resumed.expires,null);assert.deepEqual(resumed.table.g,idle.table.g);
  assert(resumed.table.deadline>now);assert.equal(ctx.deadline,resumed.table.deadline);
});
