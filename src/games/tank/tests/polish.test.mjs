import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, NEUTRAL, DT, R } from '../core/world.mjs';
import { makeMap, validateMap, WIDTH, HEIGHT, TILE, random, cell } from '../core/maps.mjs';
import { shellsCross } from '../core/combat.mjs';
import { terrainBlocks } from '../core/terrain.mjs';
import { InputBuffer } from '../client/input.mjs';
import { LocalPrediction } from '../client/netplay.mjs';
import { roomSocketURL, sendRoomMessage } from '../client/transport.mjs';
import { newRoom, joinRoom, startRoom, acceptInput, advanceRoom, refreshSeats, LOBBY_SEAT_TTL, snapshot } from '../server/session.mjs';
import { encodeState, decodeState } from '../core/network.mjs';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
const wire=x=>JSON.parse(JSON.stringify(x));
function field(){const g=createWorld(['p']);g.tiles.fill(TILE.empty);g.spawnIn=9999;Object.assign(g.players[0],{x:6.5,y:6.5,dir:1});return g;}
function roomFixture(){let id=0;const room=newRoom({room:'123456',id:'r',token:'t',expires:1e9}),uuid=()=>String(++id);const join=(name,token='',key='')=>joinRoom(room,{name,token,key},uuid);const a=join('A','t'),b=join('B'),online=new Set([a.id,b.id]);return {room,a,b,online,join};}
test('opposing shells cancel on crossing trajectories; parallel separated paths do not',()=>{
 assert.ok(shellsCross({x:0,y:0},{x:1,y:0},{x:1,y:0},{x:0,y:0}));
 assert.ok(shellsCross({x:0,y:0},{x:1,y:0},{x:.5,y:-.5},{x:.5,y:.5}));
 assert.equal(shellsCross({x:0,y:0},{x:1,y:0},{x:1,y:.3},{x:0,y:.3}),false);
 const g=field();g.bullets=[{id:200,owner:'p',team:'ally',x:3.2,y:3.5,dir:1,speed:11},{id:201,owner:'e',team:'enemy',x:3.8,y:3.5,dir:3,speed:10}];step(g);assert.equal(g.bullets.length,0);assert.ok(g.effects.some(e=>e.type==='spark'));
});
test('single tap while traversing a cell requests exactly one subsequent turn',()=>{
 const g=field(),p=g.players[0];step(g,{p:{dir:1,fire:false}});step(g,{p:{dir:0,fire:false}});for(let i=0;i<40;i++)step(g);near(p.x,7.5);near(p.y,5.5);assert.equal(p.cellMove,null);
});
test('newest direction wins over a previously queued turn',()=>{
 const g=field(),p=g.players[0];step(g,{p:{dir:1,fire:false}});step(g,{p:{dir:0,fire:false}});step(g,{p:{dir:2,fire:false}});for(let i=0;i<40;i++)step(g);near(p.x,7.5);near(p.y,7.5);
});
test('brief press and release are kept in order, with bounded expiry and reset',()=>{
 const q=new InputBuffer();q.sample({dir:0,fire:true},0);q.sample(NEUTRAL,1);assert.deepEqual(q.take(10),{dir:0,fire:true});assert.deepEqual(q.take(11),NEUTRAL);
 q.sample({dir:2,fire:false},20);q.sample(NEUTRAL,21);assert.deepEqual(q.take(300),NEUTRAL);for(let i=0;i<12;i++)q.sample({dir:i%4,fire:false},310+i);assert.equal(q.queue.length,4);q.reset();assert.deepEqual(q.take(330),NEUTRAL);
});
test('server consumes brief sequenced press before release and does not replay after reset',()=>{
 const {room,a,online}=roomFixture();startRoom(room,a.id,online,1);const inputs=new Map(),acks={};const p=room.world.players[0],y=p.y;room.world.tiles.fill(0);
 acceptInput(room,a.id,{round:room.round,seq:1,dir:0,fire:true},0,inputs);acceptInput(room,a.id,{round:room.round,seq:2,...NEUTRAL},1,inputs);
 advanceRoom(room,online,inputs,2,acks);assert.equal(acks[a.id].seq,1);assert.ok(p.y<y);assert.ok(room.world.bullets.length);
 advanceRoom(room,online,inputs,35,acks);assert.equal(acks[a.id].seq,2);
 acceptInput(room,a.id,{round:room.round,seq:3,dir:1,fire:false},36,inputs);acceptInput(room,a.id,{round:room.round,seq:4,...NEUTRAL,reset:true},37,inputs);
 for(let i=0;i<30;i++)advanceRoom(room,online,inputs,38+i*34,acks);near(p.y,y-1);near(p.x,5.5);
});
test('offline lobby seats expire on admission; active match seats do not',()=>{
 const {room,a,b,online,join}=roomFixture();refreshSeats(room,new Set([a.id]),100);assert.equal(room.players.length,2);refreshSeats(room,new Set([a.id]),100+LOBBY_SEAT_TTL);assert.deepEqual(room.players.map(p=>p.id),[a.id]);const c=join('C');startRoom(room,a.id,new Set([a.id,c.id]),1);refreshSeats(room,new Set([a.id]),1e8);assert.equal(room.players.length,2);assert.notEqual(c.id,b.id);
});
test('small same-reservation correction cannot leave the active segment',()=>{
 const g=field(),p=new LocalPrediction(),input={dir:1,fire:false};p.receive(wire(g),'p',null,0,0);p.record(input,0);p.sentInput(1,0);for(let i=0;i<2;i++)step(g,{p:input});
 const old=p.view(100);p.receive(wire(g),'p',{seq:1,tick:1},100,0);const local=p.view(100);assert.ok(local.cellMove);assert.ok(local.x>=6.5&&local.x<=7.5);near(local.y,6.5);assert.ok(Math.abs(local.x-old.x)<.001);p.record({dir:0,fire:false},101);assert.equal(p.correction,null);
});
test('maximum upgrade is rewarded once; defeat cause and recovered lives are recorded',()=>{
 const g=field(),p=g.players[0];p.level=3;g.pickups=[{id:555,x:p.x,y:p.y,kind:0,ttl:5}];step(g);assert.equal(g.score,200);assert.equal(p.score,200);step(g);assert.equal(g.score,200);g.bases[0].hp=0;step(g);assert.equal(g.defeat,'HQ DESTROYED');
 const h=field();h.players[0].lives=3;h.killed=h.rules.total;step(h);assert.equal(h.summary.livesRecovered,1);
});
test('opening maps retain more cover; every required spawn and approach stays reachable',()=>{
 for(let stage=1;stage<=10;stage++)assert.ok(makeMap(stage,1).tiles.filter(t=>t!==TILE.empty).length>=50);
 for(let stage=1;stage<=100;stage++)for(let seed=0;seed<100;seed++)assert.ok(validateMap(makeMap(stage,seed)),`${stage}/${seed}`);
});
test('transport rejects closed and congested sockets and handles synchronous send errors',()=>{
 assert.equal(roomSocketURL('https://example.com/api/','123456').href,'wss://example.com/api/tank/rooms/123456');assert.equal(sendRoomMessage(null,{}),false);assert.equal(sendRoomMessage({readyState:1,bufferedAmount:8192},{}),false);assert.equal(sendRoomMessage({readyState:1,bufferedAmount:0,send(){throw Error('closed');}},{}),false);
});
test('randomized multi-seat simulations preserve cell reservations and delta recovery',()=>{
 let ticks=0,frames=0;
 for(let seed=1;seed<=12;seed++)for(const stage of [1,7,21,41]){
  const g=createWorld(['p','q','r','s'],seed),rng=random(seed*17+stage);if(stage!==1){g.stage=stage-1;g.status='clear';g.nextIn=0;step(g);}
  let prior=null,decoded=null,seq=0;
  for(let i=0;i<500&&g.status!=='over';i++){
   const input=Object.fromEntries(g.players.map(t=>[t.id,{dir:Math.floor(rng()*5)-1,fire:rng()<.6}]));if(i===100)g.freeze=2;step(g,input);ticks++;
   const tanks=[...g.players,...g.enemies].filter(t=>!t.dead),claimed=new Set();
   for(const t of tanks){assert.ok(Number.isFinite(t.x)&&Number.isFinite(t.y));assert.ok(t.x>=.5-1e-9&&t.x<=WIDTH-.5+1e-9&&t.y>=.5-1e-9&&t.y<=HEIGHT-.5+1e-9);assert.equal(terrainBlocks(g,t.x,t.y,R),false);
    const m=t.cellMove,cells=m?[[m.fromX,m.fromY],[m.toX,m.toY]]:[[t.x,t.y]];if(!m){near(t.x,Math.floor(t.x)+.5);near(t.y,Math.floor(t.y)+.5);}else{assert.equal(Math.abs(m.toX-m.fromX)+Math.abs(m.toY-m.fromY),1);near(t.x,m.fromX+(m.toX-m.fromX)*m.progress);near(t.y,m.fromY+(m.toY-m.fromY)*m.progress);}
    for(const [x,y] of cells){const k=cell(Math.floor(x),Math.floor(y));assert.ok(!claimed.has(k),`reservation overlap seed ${seed}, stage ${stage}, tick ${g.tick}`);claimed.add(k);}
   }
   if(i%2===0){const state=wire({type:'state',geometry:g.geometry,world:g,round:1,host:'p',players:[]});const next=++seq;const frame=wire(encodeState(state,prior,next,next-1,{},next%30===0));
    if(next%30===0)decoded=null;decoded=decodeState(frame,decoded);assert.ok(decoded);assert.deepEqual(decoded.world,state.world);prior=state;frames++;}
  }
 }
 assert.ok(ticks>10000);assert.ok(frames>5000);
});
