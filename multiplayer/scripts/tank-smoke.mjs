// Run against a locally running Wrangler worker, not a production deployment.
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { WORLD_VERSION, compatibleWorld } from '../../src/games/tank/core/maps.mjs';
import { NET_VERSION, decodeState } from '../../src/games/tank/core/network.mjs';
const base=process.env.TANK_TEST_URL??'http://localhost:8787';
const origin=process.env.TANK_TEST_ORIGIN??'http://localhost:4321';
const sockets=[];
function connect(room,name,{key='',token='',legacy=false}={}){
 const url=new URL(base);url.protocol=url.protocol==='https:'?'wss:':'ws:';url.pathname=url.pathname.replace(/\/$/,'')+'/tank/rooms/'+room;
 const ws=new WebSocket(url,{origin});sockets.push(ws);
 const messages=[];let decoded=null,deltas=0;ws.on('message',data=>{const m=JSON.parse(String(data));if(m.type==='state'||m.type==='delta'){if(m.type==='delta')deltas++;decoded=decodeState(m,decoded);if(!decoded)throw Error('Invalid delta chain');messages.push(decoded);}else messages.push(m);});
 ws.on('error',()=>{});
 const send=value=>ws.send(JSON.stringify(value));
 const wait=async predicate=>{const deadline=Date.now()+8000;while(Date.now()<deadline){const i=messages.findIndex(predicate);if(i>=0)return messages.splice(i,1)[0];if(ws.readyState===WebSocket.CLOSED)throw Error('Socket closed');await new Promise(r=>setTimeout(r,25));}throw Error('Timed out waiting for room message');};
 ws.on('open',()=>send({type:'join',geometry:WORLD_VERSION,...(legacy?{}:{network:NET_VERSION}),name,key,token}));return {ws,send,wait,get deltas(){return deltas;}};
}
try{
 const res=await fetch(base+'/tank/rooms',{method:'POST',headers:{Origin:origin}});assert.equal(res.status,200);const {room,token}=await res.json();assert.match(room,/^\d{6}$/);
 const a=connect(room,'Alpha',{token}),ai=await a.wait(m=>m.type==='identity');
 const b=connect(room,'Bravo',{legacy:true}),bi=await b.wait(m=>m.type==='identity');
 await a.wait(m=>m.type==='state'&&m.players.filter(p=>p.online).length===2);
 b.send({type:'start'});await b.wait(m=>m.type==='error'&&/host/i.test(m.error));
 a.send({type:'start',bots:2});await a.wait(m=>m.type==='error'&&/AI teammates/i.test(m.error));
 a.send({type:'start'});const first=await a.wait(m=>m.type==='state'&&m.world?.players.length===2);assert.ok(compatibleWorld(first.world));assert.equal(first.geometry,WORLD_VERSION);assert.equal(first.host,ai.you);assert.ok(!JSON.stringify(first).includes(ai.key));
 assert.equal(first.network,NET_VERSION);a.send({type:'ping',n:42});await a.wait(m=>m.type==='pong'&&m.n===42);
 const p=first.world.players.find(p=>p.id===ai.you),y=p.y,x=p.x;
 // A short press/release must commit a cell even when both arrive before a tick.
 a.send({type:'input',round:first.round,seq:1,dir:0,fire:false});
 a.send({type:'input',round:first.round,seq:2,dir:-1,fire:false});
 const tapped=await a.wait(m=>m.type==='state'&&m.acks?.[ai.you]?.seq===2&&m.world?.players.find(p=>p.id===ai.you)?.y===y-1);
 assert.equal(tapped.world.players.find(p=>p.id===ai.you).cellMove,null);
 const moving=setInterval(()=>a.send({type:'input',round:first.round,seq:3,dir:3,fire:false}),65);
 try{const moved=await a.wait(m=>m.type==='state'&&m.world?.players.find(p=>p.id===ai.you)?.x<x-.2);assert.equal(moved.acks[ai.you].seq,3);assert.ok(a.deltas>0);await b.wait(m=>m.type==='state'&&m.world?.players.find(p=>p.id===ai.you)?.x<x-.2);assert.equal(b.deltas,0);}finally{clearInterval(moving);}
 a.send({type:'resync'});await a.wait(m=>m.type==='state'&&m.network===NET_VERSION&&m.world);
 a.ws.close(1000,'Test reconnect');await b.wait(m=>m.type==='state'&&m.host===bi.you&&m.players.some(p=>p.id===ai.you&&!p.online));
 const c=connect(room,'Alpha',{key:ai.key});const ci=await c.wait(m=>m.type==='identity');assert.equal(ci.you,ai.you);const after=await c.wait(m=>m.type==='state'&&m.world?.players.length===2);assert.equal(after.round,first.round);assert.equal(after.host,bi.you);
 console.log('TANK Worker smoke passed: room creation, host-only start, 2 human tanks, rejected bot request, brief input tap, movement, delta sync, acknowledgements, ping, legacy client, host migration, reconnect.');
}finally{for(const ws of sockets)ws.terminate();}
