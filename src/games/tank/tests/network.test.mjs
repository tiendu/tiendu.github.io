import test from 'node:test';import assert from 'node:assert/strict';
import { createWorld, step, predictMovement, DT, NEUTRAL, R } from '../core/world.mjs';
import { TILE, WIDTH, cell } from '../core/maps.mjs';
import { NET_VERSION, encodeState, decodeState, loopBudget } from '../core/network.mjs';
import { LocalPrediction, NetStats } from '../client/netplay.mjs';
import { newRoom, joinRoom, startRoom, acceptInput, advanceRoom, snapshot } from '../server/session.mjs';
const wire=x=>JSON.parse(JSON.stringify(x));
const roomState=world=>({type:'state',geometry:world.geometry,round:1,host:'a',players:[{id:'a',name:'A',online:true}],world});
function arena(){const g=createWorld(['a'],10);g.tiles.fill(TILE.empty);g.enemies=[];g.spawnIn=100;Object.assign(g.players[0],{x:5.5,y:5.5,dir:1,shield:0});return g;}
test('full and compact delta frames round-trip without altering prior snapshots',()=>{
 const g=arena(),first=wire(roomState(g)),full=wire(encodeState(first,null,1,0));assert.equal(full.network,NET_VERSION);
 step(g,{a:{dir:1,fire:true}});g.tiles[cell(2,2)]=TILE.brick;g.brickMasks[cell(2,2)]=7;g.players[0].newField=1;
 const next=wire(roomState(g)),delta=wire(encodeState(next,first,2,1,{a:{seq:3,tick:g.tick}}));assert.equal(delta.type,'delta');assert.ok(JSON.stringify(delta).length<JSON.stringify(encodeState(next,null,2,1)).length);
 const recovered=decodeState(delta,full);assert.deepEqual(recovered.world,next.world);assert.deepEqual(recovered.players,next.players);assert.equal(full.world.tiles[cell(2,2)],TILE.empty);assert.equal(recovered.acks.a.seq,3);
 delete g.players[0].newField;g.bullets=[];g.effects=[];g.players[0].x+=.1;
 const third=wire(roomState(g)),d3=wire(encodeState(third,next,3,2));assert.deepEqual(decodeState(d3,recovered).world,third.world);assert.equal(decodeState(d3,full),null);
 assert.equal(encodeState(third,next,4,3,{},true).type,'state');
 g.stage++;assert.equal(encodeState(roomState(g),third,5,4).type,'state');
});
test('delta handles additions, removals, reorder and metadata changes',()=>{
 const g=arena();g.enemies=[{id:'1',x:1,y:2},{id:'2',x:3,y:4}];const a=wire(roomState(g));
 g.enemies=[{id:'2',x:3,y:5},{id:'3',x:7,y:8}];const b=wire(roomState(g));b.host='b';b.players.push({id:'b',name:'B',online:true});
 const result=decodeState(wire(encodeState(b,a,2,1)),wire(encodeState(a,null,1,0)));assert.deepEqual(result.world,b.world);assert.deepEqual(result.players,b.players);assert.equal(result.host,'b');
});
test('movement-only prediction matches authoritative movement and cannot mutate world',()=>{
 const g=arena(),before=wire(g),input={dir:1,fire:true},p=predictMovement(g,g.players[0],input);assert.deepEqual(g,before);assert.equal(g.bullets.length,0);step(g,{a:input});assert.equal(p.x,g.players[0].x);assert.equal(p.y,g.players[0].y);
});
test('local input responds before any acknowledgement, release stops immediately',()=>{
 const g=arena(),prediction=new LocalPrediction();prediction.receive(g,'a',null,1000,100);prediction.record({dir:1,fire:false},1000);prediction.sentInput(1,1000);
 assert.ok(prediction.view(1016).x>5.5);const moved=prediction.view(1066).x;prediction.record(NEUTRAL,1066);assert.equal(prediction.view(1120).x,moved);assert.equal(prediction.view(1600),null);
});
test('acknowledged commands are replayed from applied tick without double movement',()=>{
 const g=arena(),p=new LocalPrediction(),input={dir:1,fire:false};p.receive(wire(g),'a',null,1000,100);p.record(input,1000);p.sentInput(1,1000);
 for(let i=0;i<3;i++)step(g,{a:input});const prior=p.view(1100).x;p.receive(wire(g),'a',{seq:1,tick:1},1100,100);assert.ok(Math.abs(p.view(1100).x-prior)<1e-8);assert.equal(p.corrections,0);
 p.record({dir:3,fire:false},1110);const x=p.view(1110).x;assert.ok(p.view(1143).x<x);
});
test('prediction respects brick walls and resets on death and stage transition',()=>{
 const g=arena(),p=new LocalPrediction();g.tiles[cell(6,5)]=TILE.brick;p.receive(wire(g),'a',null,0,100);p.record({dir:1,fire:false},0);
 assert.ok(p.view(300).x<=6-R+1e-5);g.players[0].dead=true;p.receive(wire(g),'a',null,300,100);assert.equal(p.view(310),null);
 g.players[0].dead=false;g.stage++;g.players[0].x=2.5;p.receive(wire(g),'a',null,350,100);assert.equal(p.view(350).x,2.5);
});
test('server acknowledges first applied sequence, not merely received or heartbeat',()=>{
 let i=0;const room=newRoom({room:'123456',id:'r',token:'t',expires:10000}),uuid=()=>String(++i),a=joinRoom(room,{name:'A',token:'t'},uuid),b=joinRoom(room,{name:'B'},uuid),online=new Set([a.id,b.id]);startRoom(room,a.id,online,7);
 const commands=new Map(),acks={};const msg={round:room.round,seq:1,dir:0,fire:false};acceptInput(room,a.id,msg,0,commands);assert.deepEqual(acks,{});advanceRoom(room,online,commands,10,acks);assert.deepEqual(acks[a.id],{seq:1,tick:1});acceptInput(room,a.id,msg,40,commands);advanceRoom(room,online,commands,50,acks);assert.equal(acks[a.id].tick,1);
 assert.equal(acceptInput(room,a.id,{...msg,dir:2},60,commands),false);assert.throws(()=>acceptInput(room,a.id,{...msg,seq:-1},60,commands));acceptInput(room,a.id,{...msg,seq:2,dir:2},70,commands);advanceRoom(room,online,commands,80,acks);assert.deepEqual(acks[a.id],{seq:2,tick:3});
});
test('fixed timestep catches up from jitter, caps stalls and carries remainder',()=>{
 const interval=1000/30;let acc=0,n=0;for(const elapsed of [20,15,35,30]){const b=loopBudget(acc,elapsed,interval);acc=b.acc;n+=b.steps;}assert.equal(n,3);assert.ok(acc<1e-6);assert.equal(loopBudget(0,2000,interval).steps,4);assert.equal(loopBudget(0,-10,interval).steps,0);
});
test('network metrics use measured samples and adapt interpolation within bounds',()=>{
 const n=new NetStats();assert.equal(n.rtt,null);n.pong(80);n.pong(100);assert.ok(n.rtt>80&&n.rtt<100);assert.ok(n.jitter>0);for(let i=0;i<=15;i++){n.state(i*1000/15,i*2);n.bytes+=1000;n.frame(i*1000/15,2);}assert.ok(n.report);assert.equal(n.report.hz,30);assert.equal(n.report.snapshots,15);assert.ok(n.report.kb>=15);assert.ok(n.interpolation()>=55&&n.interpolation()<=150);assert.match(n.text(),/RTT \d+ms/);
});

test('prediction never blends perpendicular position corrections or old input offsets',()=>{
 const g=arena(),p=new LocalPrediction(),right={dir:1,fire:false},up={dir:0,fire:false};
 p.receive(wire(g),'a',null,1000,80);p.record(right,1000);p.sentInput(1,1000);
 for(let i=0;i<3;i++)step(g,{a:right});g.players[0].y+=.12;
 p.receive(wire(g),'a',{seq:1,tick:1},1100,80);const a=p.view(1100),b=p.view(1120);
 assert.equal(a.y,b.y);assert.ok(b.x>a.x);assert.equal(p.offset,null);
 p.record(up,1120);const c=p.view(1120),d=p.view(1140);assert.equal(c.x,d.x);assert.ok(d.y<c.y);
 p.record(NEUTRAL,1140);assert.deepEqual([p.view(1160).x,p.view(1160).y],[d.x,d.y]);
});
test('fractional predicted ice coast agrees with a complete server step',()=>{
 const g=arena();g.tiles.fill(TILE.ice);step(g,{a:{dir:1,fire:false}});
 const t=g.players[0],half=predictMovement(g,t,NEUTRAL,DT/2),whole=predictMovement(g,half,NEUTRAL,DT/2);
 step(g,{a:NEUTRAL});assert.ok(Math.abs(whole.x-g.players[0].x)<1e-8);assert.equal(whole.y,g.players[0].y);
});

test('small longitudinal reconciliation is cancelled on a turn or release',()=>{
 const g=arena(),p=new LocalPrediction(),right={dir:1,fire:false};
 p.receive(wire(g),'a',null,1000,80);p.record(right,1000);p.sentInput(1,1000);
 for(let i=0;i<3;i++)step(g,{a:right});g.players[0].x-=.06;
 p.receive(wire(g),'a',{seq:1,tick:1},1120,80);assert.equal(p.offset?.dir,1);assert.equal(p.offset.dy,0);
 p.record({dir:0,fire:false},1125);assert.equal(p.offset,null);assert.equal(p.view(1125).dir,0);
 p.record(NEUTRAL,1130);assert.equal(p.offset,null);
});
test('stale acknowledgements cannot replay movement from before a respawn',()=>{
 const g=arena(),p=new LocalPrediction();p.receive(wire(g),'a',null,1000,100);p.record({dir:1,fire:false},1000);p.sentInput(1,1000);
 g.tick=10;g.players[0].spawnUntil=20;g.players[0].x=2.5;p.receive(wire(g),'a',{seq:1,tick:1},1500,100);
 g.tick=12;p.receive(wire(g),'a',{seq:1,tick:1},1567,100);assert.ok(p.base.at>=1500);assert.ok(p.view(1567).x<2.8);
});
