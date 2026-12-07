import test from 'node:test';
import assert from 'node:assert/strict';
import {LiveAudioIO} from '../public/whisper/live-link-io.mjs';
import {Host,Member,SCHEDULE} from '../public/whisper/broker-session.mjs';
import {T,pack,parse} from '../public/whisper/broker-wire.mjs';
const room=123456;
function audio(){const events=[],io=new LiveAudioIO({recoverAudio:true,event:e=>events.push(e)});Object.assign(io,{active:true,ready:true,lifecycleReady:true,lastActivity:Date.now(),rate:48000,ctx:{state:'running',currentTime:0,resume:async()=>{io.ctx.state='running';}},track:{muted:false}});return {io,events};}
test('suspension resolves pending RX and preserves active transport; resume invalidates old epoch',async()=>{
 const {io,events}=audio();const rx=io.receive(10000),epoch=io.epoch;io.ctx.state='suspended';io.checkAudio();assert.equal(await rx,null);assert.equal(io.active,true);assert.equal(io.interrupted,true);assert.equal(io.transportGeneration,1);assert.ok(io.epoch>epoch);assert.equal(await io.resumeAudio(),true);assert.equal(io.interrupted,false);assert.equal(io.transportGeneration,1);assert.deepEqual(events.map(e=>e.type),['audio-interrupted','audio-resumed']);
});
test('temporary microphone mute interrupts transmission; unmute resumes same transport',()=>{
 const {io}=audio();let cancelled=0,stopped=0;io.abortPlayback=e=>{assert.equal(e.code,'AUDIO_INTERRUPTED');cancelled++;};io.source={stop:()=>stopped++};io.track.muted=true;io.checkAudio();assert.equal(cancelled,1);assert.equal(stopped,1);assert.equal(io.interrupted,true);io.track.muted=false;io.checkAudio();assert.equal(io.interrupted,false);assert.equal(io.active,true);
});
test('execution gap invalidates old generation even with running AudioContext',()=>{
 const {io}=audio();io.lastActivity=Date.now()-10000;io.checkAudio();assert.equal(io.transportGeneration,1);assert.equal(io.interrupted,false);assert.throws(()=>io.requireAudio(0),e=>e.code==='AUDIO_INTERRUPTED');assert.throws(()=>io.requireAudio(1,Date.now()-1),e=>e.code==='AUDIO_INTERRUPTED');
});
test('real send path cancels interrupted playback and permits a subsequent fresh send',async()=>{
 const {io}=audio();let started,source,stops=0;io.turnaroundMs=0;io.makeFrame=()=>new Float32Array(480);io.ctx.destination={};io.ctx.createBuffer=()=>({copyToChannel(){}});io.ctx.createBufferSource=()=>source={connect(){},start(){started?.();},stop(){stops++;this.onended?.();}};
 const begins=new Promise(r=>started=r);const first=io.send(new Uint8Array([1]),{phy:'room'});const rejected=assert.rejects(first,e=>e.code==='AUDIO_INTERRUPTED');await begins;io.ctx.state='suspended';io.checkAudio();await rejected;assert.equal(io.tx,false);assert.ok(stops>0);assert.equal(await io.resumeAudio(),true);
 const begins2=new Promise(r=>started=r);const second=io.send(new Uint8Array([2]),{phy:'room'});await begins2;source.onended();await second;assert.equal(io.tx,false);assert.equal(io.active,true);
});
test('member skips stale slot after transport interruption and keeps uplink retry budget',async()=>{
 let now=10000;const sent=[];const io={transportGeneration:0,send:async(b)=>sent.push(parse(b))};const m=new Member(io,{room,pin:'123456',name:'M',nonce:Uint8Array.of(1,2,3,4),now:()=>now,pause:async ms=>{now+=ms;io.transportGeneration++;}});m.connected=true;m.id=1;m.enqueue('hello',5);
 const window=id=>parse(pack({type:T.WINDOW,room,src:0,dst:255,id,body:Uint8Array.of(0,1,0,0,1)}));await assert.rejects(m.onWindow(window(1),now),e=>e.code==='AUDIO_INTERRUPTED');assert.equal(sent.length,0);assert.equal(m.queue[0].at,0);await m.recoverTransport();m.pause=async ms=>{now+=ms;};await m.onWindow(window(2),now);assert.equal(sent.length,1);assert.equal(sent[0].type,T.UP);assert.equal(m.queue[0].at,1);
});
test('interrupted uplink send does not consume fragment attempt',async()=>{
 let now=10000;const io={transportGeneration:0,send:async()=>{const e=new Error('interrupted');e.code='AUDIO_INTERRUPTED';throw e;}};const m=new Member(io,{room,pin:'123456',name:'M',nonce:Uint8Array.of(1,2,3,4),now:()=>now,pause:async ms=>{now+=ms;}});m.connected=true;m.id=1;m.enqueue('hello',7);const p=parse(pack({type:T.WINDOW,room,src:0,dst:255,id:1,body:Uint8Array.of(0,1,0,0,1)}));await assert.rejects(m.onWindow(p,now),e=>e.code==='AUDIO_INTERRUPTED');assert.equal(m.queue[0].at,0);assert.equal(m.connected,true);
});
test('host preserves reservation and restarts event distribution after interruption',async()=>{
 let now=10000,sends=0;const io={transportGeneration:0,send:async()=>{if(++sends===1){io.transportGeneration++;const e=new Error('interrupted');e.code='AUDIO_INTERRUPTED';throw e;}h.stop();}};const h=new Host(io,{room,pin:'123456',name:'H',now:()=>now,pause:async ms=>{now+=ms;}});h.discoverable=false;h.reservedUntil=20000;h.enqueue('hello',1);await h.run();assert.ok(now>=20000+SCHEDULE.guard);assert.equal(sends,2);assert.equal(h.broker.store.high,1);
});
