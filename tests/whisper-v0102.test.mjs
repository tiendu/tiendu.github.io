import test from 'node:test';
import assert from 'node:assert/strict';
import {CarrierSense,listenBeforeSend,bandPower} from '../public/whisper/broadcast-carrier.mjs';
import {repairCaptureChunk} from '../public/whisper/broadcast-capture.mjs';
import {BroadcastScannerCore} from '../public/whisper/broadcast-scanner-core.mjs';
import {Peer} from '../public/whisper/broadcast-peer.mjs';
const rate=48000;
const warm=(c,p=1e-13)=>{for(let i=0;i<8;i++)c.push(p,i*40);};
test('weak carrier above measured floor is detected and noise floor does not learn the packet',()=>{
 const c=new CarrierSense();warm(c);const floor=c.floor;
 for(let i=8;i<220;i++)c.push(3e-12,i*40);
 assert.ok(c.busy(8800));assert.equal(c.floor,floor);assert.equal(c.diagnostics(8800).energyHits,212);
});
test('weak high-frequency PCM remains above the carrier gate',()=>{
 const c=new CarrierSense();warm(c,1e-12);
 const samples=Float32Array.from({length:2048},(_,i)=>1e-5*Math.sin(2*Math.PI*18750*i/rate));
 c.push(bandPower(samples,rate),320);assert.ok(c.busy(320));
});
test('pending candidate reserves channel until estimated end, even without energy updates',()=>{
 const c=new CarrierSense();warm(c);c.reserve(320,6000);assert.ok(c.busy(6320));assert.ok(c.busy(7000));assert.equal(c.busy(7071),false);
 c.reserve(7100,5000);c.release(7200);assert.ok(c.busy(7549));assert.equal(c.busy(7551),false);
});
test('stale candidate deadlines are bounded',()=>{
 const c=new CarrierSense();warm(c);c.reserve(320,600000);assert.ok(c.busy(10319));assert.equal(c.busy(10321),false);
});
test('transport reset clears reservation, invalidates backoff and requires fresh capture',()=>{
 const c=new CarrierSense();warm(c);c.reserve(320,4000);const rev=c.revision,noise=c.floor;c.clearCapture();assert.equal(c.busy(321),false);assert.equal(c.ready(321),false);assert.equal(c.floor,noise);assert.ok(c.revision>rev);
 for(let i=0;i<8;i++)c.push(1e-13,400+i*40);assert.ok(c.ready(680));assert.equal(c.ready(981),false);
});
test('turnaround keeps listening and defers even a burst that ended during the wait',async()=>{
 let busy=false,revision=0,available=true,generation=0;const io={busy:()=>busy,available:()=>available,generation:()=>generation,channelRevision:()=>revision};
 await listenBeforeSend(io,350,async()=>{});
 await assert.rejects(listenBeforeSend(io,350,async()=>{revision++;}),{code:'CHANNEL_BUSY'});
 await assert.rejects(listenBeforeSend(io,350,async()=>{busy=true;}),{code:'CHANNEL_BUSY'});busy=false;
 await assert.rejects(listenBeforeSend(io,350,async()=>{available=false;}),{code:'CHANNEL_BUSY'});available=true;
 await assert.rejects(listenBeforeSend(io,350,async()=>{generation++;}),{code:'CHANNEL_BUSY'});
});
test('small positive capture gap inserts explicit zero samples and retains absolute end',()=>{
 const r=repairCaptureChunk({startFrame:1128,samples:Float32Array.of(.2,.3)},1000,rate);assert.equal(r.action,'zero-fill');assert.equal(r.gap,128);assert.equal(r.data.startFrame,1000);assert.equal(r.data.samples.length,130);assert.ok(r.data.samples.slice(0,128).every(x=>x===0));assert.equal(r.data.startFrame+r.data.samples.length,1130);
});
test('negative overlap trims only duplicated sample positions; complete overlap is dropped',()=>{
 const samples=Float32Array.from({length:2048},(_,i)=>i);const r=repairCaptureChunk({samples,startFrame:872},1000,rate);assert.equal(r.action,'trim-overlap');assert.equal(r.data.samples[0],128);assert.equal(r.data.startFrame+r.data.samples.length,872+2048);
 assert.equal(repairCaptureChunk({samples:new Float32Array(128),startFrame:872},1000,rate).data,null);
});
test('large and startup gaps are never fabricated',()=>{
 const data={startFrame:5000,samples:new Float32Array(2048)};assert.equal(repairCaptureChunk(data,1000,rate).data,data);assert.equal(repairCaptureChunk(data,null,rate).data,data);
});
test('paired -128/+128 render-frame anomalies maintain monotonic positions',()=>{
 let end=2048;for(const [start,len] of [[1920,2048],[4096,2048]]){const r=repairCaptureChunk({startFrame:start,samples:new Float32Array(len)},end,rate);assert.equal(r.data.startFrame,end);end=r.data.startFrame+r.data.samples.length;}assert.equal(end,6144);
});
test('scanner exposes decreasing reservation time and uses slower cadence while a candidate is pending',()=>{
 let cursor=0;const s=new BroadcastScannerCore(rate,{find:(x,r)=>{const offset=cursor-x.length;return offset<=0?[{startSeconds:-offset/r,length:20}]:[];},decode:()=>({payload:[1]}),seconds:()=>7});
 const pending=[],acquisition=[];let decoded=0;
 for(let i=0;i<34;i++){const start=cursor;cursor+=rate/4;const r=s.push(new Float32Array(rate/4),start);if(r.pending)pending.push(r.pendingMs);if(r.acquisitionRan)acquisition.push(cursor/rate);decoded+=r.packets.length;}
 assert.ok(pending.length>2);assert.ok(pending[0]>pending.at(-1));assert.equal(decoded,1);assert.ok(acquisition.filter(t=>t>3&&t<6).length<=5);
});
test('channel busy at send boundary preserves copy budget and queue order',async()=>{
 let now=0,attempts=0;const ev=[],sent=[];let p;const io={available:()=>true,busy:()=>false,generation:()=>0,channelRevision:()=>0,send:async b=>{if(++attempts===1)throw Object.assign(Error('busy'),{code:'CHANNEL_BUSY'});sent.push(b);}};
 p=new Peer(io,{sender:5,copies:2,random:()=>0,now:()=>now,pause:async ms=>{now+=ms;},event:e=>{ev.push(e);if(e.type==='completed')p.stop();}});const run=p.run();p.enqueue('A','hi');await run;
 assert.equal(attempts,3);assert.equal(sent.length,2);assert.deepEqual(sent[0],sent[1]);assert.equal(ev.filter(e=>e.type==='channel-deferred').length,1);
});
test('three peers use continuous-idle backoff on a virtual shared channel',async()=>{
 let now=0,revision=0,active=null,collisions=0,completed=0;const tasks=[],peers=[],received=[0,0,0];
 const pause=ms=>new Promise(resolve=>tasks.push({at:now+ms,resolve}));
 for(let i=0;i<3;i++){
  const io={available:()=>true,busy:()=>active!==null,generation:()=>0,channelRevision:()=>revision,send:async b=>{await listenBeforeSend(io,350,pause);if(active!==null)collisions++;active=i;revision++;await pause(800);active=null;for(const peer of peers)peer.receive(b);}};
  const p=new Peer(io,{sender:i+1,copies:1,random:()=>i*.35,now:()=>now,pause,event:e=>{if(e.type==='message')received[i]++;if(e.type==='completed'&&++completed===3)peers.forEach(p=>p.stop());}});peers.push(p);
 }
 const runs=peers.map(p=>p.run());peers.forEach((p,i)=>p.enqueue('P'+i,'hi'));
 for(let i=0;i<1000&&completed<3;i++){for(let j=0;j<20;j++)await Promise.resolve();if(completed===3)break;tasks.sort((a,b)=>a.at-b.at);assert.ok(tasks.length);const t=tasks.shift();now=t.at;t.resolve();}
 assert.equal(completed,3);for(const t of tasks)t.resolve();await Promise.all(runs);assert.equal(collisions,0);assert.deepEqual(received,[2,2,2]);
});
test('busy channel reports once per continuous wait instead of flooding diagnostics',async()=>{
 let now=0;const events=[];let p;const io={available:()=>true,busy:()=>now<1500,generation:()=>0,channelRevision:()=>0,send:async()=>{}};
 p=new Peer(io,{sender:7,copies:1,now:()=>now,random:()=>0,pause:async ms=>{now+=ms;},event:e=>{events.push(e);if(e.type==='completed')p.stop();}});const run=p.run();p.enqueue('A','hi');await run;
 assert.equal(events.filter(e=>e.type==='channel-deferred'&&e.reason==='busy').length,1);
});
