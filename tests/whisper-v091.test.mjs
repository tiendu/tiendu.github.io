import test from 'node:test';
import assert from 'node:assert/strict';
import {T,pack} from '../public/whisper/broker-wire.mjs';
import {makeFrame,playbackSeconds} from '../public/whisper/broker-phy.mjs';
import {RoomScanner} from '../public/whisper/room-stream.mjs';
import {fingerprint} from '../public/whisper/broker-build.mjs';
import {Host,Member,SCHEDULE} from '../public/whisper/broker-session.mjs';
import {Channel} from './whisper-broker-simulator.mjs';
const room=123456;
test('unchanged ultrasonic packet PHY reports acquisition at both hardware rates',()=>{
 for(const rate of [44100,48000]){
  const bytes=pack({type:T.INVITE,room,src:0,dst:255,id:1});
  const pcm=makeFrame(bytes,rate),scan=new RoomScanner(rate,{diagnostics:true});
  const packets=[];let headers=0;
  assert.ok(Math.abs(pcm.length/rate-playbackSeconds(bytes.length))<.001);
  for(let at=0;at<pcm.length;at+=Math.floor(rate/4)){const r=scan.push(pcm.slice(at,at+Math.floor(rate/4)),at);packets.push(...r.packets);headers+=r.acquisition?.headers??0;}
  assert.ok(headers>0);assert.ok(packets.some(p=>Buffer.from(p.payload).equals(Buffer.from(bytes))));
 }
});
test('first JOIN lost: retransmission after duplicate invitation is idempotent',async()=>{
 let dropped=false,approvals=0;const c=new Channel({drop:(f,d)=>{if(!dropped&&f.packet?.type===T.JOIN&&d==='host'){dropped=true;return true;}return false;}});
 const opts={now:()=>c.now,pause:c.pause,schedule:{...SCHEDULE},random:()=>.1};
 const h=new Host(c.endpoint('host'),{...opts,room,pin:'123456',name:'Host',approve:async()=>{approvals++;return true;}});
 const m=new Member(c.endpoint('member'),{...opts,pin:'123456',name:'Guest',nonce:Uint8Array.of(1,2,3,4)});
 c.start(h);c.start(m);assert.ok(await c.until(()=>m.connected,180000));assert.equal(approvals,1);assert.equal(h.members.size,1);assert.ok(dropped);h.stop();m.stop();
});
test('both first invitations lost: resumed presence triggers a fresh knock',async()=>{
 let lost=0;const c=new Channel({drop:(f,d)=>f.packet?.type===T.INVITE&&d==='member'&&lost++<2}),events=[];
 const opts={now:()=>c.now,pause:c.pause,schedule:{...SCHEDULE},random:()=>.1};
 const h=new Host(c.endpoint('host'),{...opts,room,pin:'123456',name:'Host',approve:async()=>true});
 const m=new Member(c.endpoint('member'),{...opts,pin:'123456',name:'Guest',nonce:Uint8Array.of(1,2,3,4),event:e=>events.push(e)});
 c.start(h);c.start(m);assert.ok(await c.until(()=>m.connected,180000));assert.ok(events.some(e=>e.type==='admission-retry'&&e.reason==='presence-resumed'));h.stop();m.stop();
});
test('both ACCEPT copies lost: recover same admission without duplicate approval',async()=>{
 let lost=0,approvals=0;const c=new Channel({drop:(f,d)=>f.packet?.type===T.ACCEPT&&d==='member'&&lost++<2});
 const opts={now:()=>c.now,pause:c.pause,schedule:{...SCHEDULE},random:()=>.1};
 const h=new Host(c.endpoint('host'),{...opts,room,pin:'123456',name:'Host',approve:async()=>{approvals++;return true;}});
 const m=new Member(c.endpoint('member'),{...opts,pin:'123456',name:'Guest',nonce:Uint8Array.of(1,2,3,4)});
 c.start(h);c.start(m);assert.ok(await c.until(()=>m.connected,180000));assert.equal(approvals,1);assert.equal(h.members.size,1);h.stop();m.stop();
});
