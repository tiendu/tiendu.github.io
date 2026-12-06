import test from 'node:test';
import assert from 'node:assert/strict';
import {RATE,encode,decode,encodeAdaptive,adaptiveFrameSamples,adaptiveProfile,probeFrame,TONE_POOL} from '../public/whisper/modem.mjs';
import {LiveReceiver} from '../public/whisper/live.mjs';
import {chooseConfig,fallbackConfigs} from '../public/whisper/autotune.mjs';
import {pack,unpack,TYPES,CONTROL_PROFILE} from '../public/whisper/control.mjs';
import {sendSession,receiveSession,LIMITS} from '../public/whisper/transport.mjs';
const bytes=n=>Uint8Array.from({length:n},(_,i)=>(i*73+19)&255);
const id=bytes(8);
const training=(weak=[])=>TONE_POOL.map((frequencyHz,i)=>({frequencyHz,toneDbfs:weak.includes(i)?-68:-40,residualDbfs:-65,purity:weak.includes(i)?.25:.98}));
for(const config of [{mask:0x05,timing:3},{mask:0xa5,timing:1},{mask:255,timing:0}]){
  test(`wire v2 mask ${config.mask} roundtrip and frame size`,()=>{
    for(const n of [0,1,23,128]){const a=bytes(n),x=encodeAdaptive(a,config),h=probeFrame(x),r=decode(x);assert.equal(x.length,adaptiveFrameSamples(n,config));assert.equal(h.wireVersion,2);assert.deepEqual(h.config,config);assert.deepEqual(r.config,config);assert.deepEqual(r.payload,a);}
  });
}
test('wire v2 rejects malformed configurations and damaged bodies',()=>{
  for(const c of [{mask:0,timing:0},{mask:7,timing:1},{mask:256,timing:0},{mask:3,timing:4}])assert.throws(()=>adaptiveProfile(c));
  const x=encodeAdaptive(bytes(23),{mask:85,timing:1}),h=probeFrame(x);x.fill(0,Math.floor(h.bodyStart),Math.ceil(h.endSample));assert.throws(()=>decode(x,RATE,h));
});
test('live wire v2 receiver at 44.1 and 48 kHz',()=>{const a=bytes(64),c={mask:0xa5,timing:0},x=encodeAdaptive(a,c);for(const rate of [44100,48000]){const y=Float32Array.from({length:Math.round(x.length*rate/RATE)},(_,i)=>{const t=i*RATE/rate,k=Math.floor(t);return (x[k]||0)*(1-t+k)+(x[k+1]||0)*(t-k);});const live=new LiveReceiver(rate);let result;for(let i=0;i<y.length;i+=2048){const e=live.push(y.subarray(i,i+2048));if(e?.type==='packet'){result=e.result;break;}}assert.deepEqual(result?.payload,a);assert.deepEqual(result.config,c);}});
test('tuner avoids deep fades and bounds fallback masks',()=>{assert.equal(chooseConfig(training()).mask,255);const c=chooseConfig(training([0,1,7]));assert.equal(adaptiveProfile(c).tones.length,4);assert.equal(c.mask&0x83,0);assert.ok(fallbackConfigs(c).every(x=>(x.mask&c.mask)===x.mask));assert.equal(adaptiveProfile(chooseConfig(training([0,1,2,3,4,5]))).tones.length,2);assert.throws(()=>chooseConfig([]));});
test('binary packets validate length, configuration and version',()=>{const c=chooseConfig(training());const b=pack(TYPES.CONFIG,id,[c.mask,c.timing,c.fallbackMask]);assert.deepEqual(unpack(b).id,id);assert.throws(()=>pack(TYPES.CONFIG,id,[7,0,3]));assert.throws(()=>pack(TYPES.DATA,id,bytes(129)));const bad=b.slice();bad[2]=99;assert.throws(()=>unpack(bad));});
// In-memory half-duplex endpoints. For the PCM test each transmitted frame is
// encoded by the real modem and decoded through a distinct synthetic channel.
function pair({pcm=false,drop=()=>false,mutate=()=>{}}={}){
  const q=[[],[]],wait=[null,null],trace=[];
  function endpoint(i){return {async send(payload,config){const f=unpack(payload);trace.push({from:i,type:f.type,config});if(drop(i,f,config))return;let result;
    if(pcm){const x=config?encodeAdaptive(payload,config):encode(payload,CONTROL_PROFILE);const gain=i?.025:.04;let seed=123+i;const y=Float32Array.from({length:x.length+4800},(_,j)=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return gain*((x[j]||0)+.45*(x[j-(i?130:330)]||0))+.0003*(2*seed/4294967296-1);});result=decode(y);}
    else result={payload:payload.slice(),wireVersion:config?2:1,profile:config?'adaptive':CONTROL_PROFILE,config,training:training([0,7]),meanConfidence:.95,weakSymbols:0,symbols:100};
    mutate(i,f,result);const j=1-i;if(wait[j]){const w=wait[j];wait[j]=null;clearTimeout(w.timer);w.resolve(result);}else q[j].push(result);
  },receive(ms){if(q[i].length)return Promise.resolve(q[i].shift());return new Promise(resolve=>{const w={resolve,timer:setTimeout(()=>{if(wait[i]===w)wait[i]=null;resolve(null);},ms)};wait[i]=w;});}};}
  return [endpoint(0),endpoint(1),trace];
}
const quick={...LIMITS,controlWait:80,dataWait:800,initialWait:800,linger:800};
async function exchange(opts,limits=quick){const [a,b,trace]=pair(opts);const delivered=[];const data=bytes(23);const [s,r]=await Promise.all([sendSession(a,data,{id,limits}),receiveSession(b,{limits,onMessage:m=>delivered.push(m)})]);assert.deepEqual(delivered,[data]);assert.deepEqual(r.delivered,data);assert.equal(r.closed,true);return {s,r,trace};}
test('full bidirectional protocol uses real PCM and independent channel distortion',async()=>{const {s,trace}=await exchange({pcm:true},{...LIMITS,controlWait:10000,dataWait:20000,initialWait:20000,linger:20000});assert.equal(s.transmissions,1);assert.deepEqual(trace.map(x=>x.type),[1,2,3,4,6]);});
test('lost ACK triggers fallback and receiver deduplicates DATA',async()=>{let lost=false;const {s,r,trace}=await exchange({drop:(_i,f)=>f.type===TYPES.ACK&&!lost&&(lost=true)});assert.equal(s.transmissions,2);assert.equal(r.acks,2);const cfg=trace.filter(x=>x.type===TYPES.DATA).map(x=>x.config);assert.notDeepEqual(cfg[0],cfg[1]);});
test('lost CONFIG and lost DATA recover via bounded retries',async()=>{let c=false,d=false;const {s}=await exchange({drop:(_i,f)=>f.type===TYPES.CONFIG&&!c?(c=true):f.type===TYPES.DATA&&!d?(d=true):false});assert.equal(s.probes,2);assert.equal(s.transmissions,2);});
test('sender cannot claim delivery on timeout or wrong session ACK',async()=>{let sent=0;const io={async send(){sent++;},async receive(){return null;}};await assert.rejects(sendSession(io,bytes(23),{id,limits:quick}),/No CONFIG/);assert.equal(sent,3);const c=chooseConfig(training());let calls=0;const wrong=Uint8Array.of(1,1,1,1,1,1,1,1);const io2={async send(){},async receive(){if(++calls===1)return {wireVersion:1,profile:CONTROL_PROFILE,payload:pack(TYPES.CONFIG,id,[c.mask,c.timing,c.fallbackMask])};if(calls===2)return {wireVersion:1,profile:CONTROL_PROFILE,payload:pack(TYPES.ACK,wrong,[255,0])};return null;}};await assert.rejects(sendSession(io2,bytes(23),{id,limits:quick}),/Delivery unconfirmed/);});
test('receiver refuses unnegotiated mask, rejects conflicting retry payload',async()=>{const c=chooseConfig(training([0,7]));const cfg=fallbackConfigs(c)[0];const events=[{type:TYPES.PROBE,body:[],config:null},{type:TYPES.DATA,body:bytes(23),config:{mask:3,timing:0}},{type:TYPES.DATA,body:bytes(23),config:cfg},{type:TYPES.DATA,body:bytes(24),config:cfg},{type:TYPES.CLOSE,body:[],config:null}];let delivered=0;const responses=[];const io={async send(p){responses.push(unpack(p).type);},async receive(){const e=events.shift();return e?{payload:pack(e.type,id,e.body),wireVersion:e.config?2:1,profile:e.config?'adaptive':CONTROL_PROFILE,config:e.config,training:training([0,7])}:null;}};const r=await receiveSession(io,{limits:quick,onMessage:()=>delivered++});assert.equal(delivered,1);assert.equal(r.acks,1);assert.deepEqual(responses,[2,5,4,5]);});

test('bootstrap falls back to known four-tone control if legacy control is lost',async()=>{const {s,trace}=await exchange({drop:(_i,f,c)=>f.type!==TYPES.DATA&&c===null});assert.equal(s.probes,2);assert.equal(s.transmissions,1);assert.ok(trace.find(x=>x.type===TYPES.CONFIG).config);});
test('adaptive data can decode when unused training tones are absent',()=>{const c={mask:0x5c,timing:3},a=bytes(23),x=encodeAdaptive(a,c);const start=4800+4800+960;for(let i=0;i<8;i++)if(!(c.mask&(1<<i)))x.fill(0,start+(i+4)*1440,start+(i+5)*1440);assert.deepEqual(decode(x).payload,a);});
test('alternate control path also works through real synthetic PCM',async()=>{const {s}=await exchange({pcm:true,drop:(_i,f,c)=>f.type!==TYPES.DATA&&c===null},{...LIMITS,controlWait:1200,dataWait:10000,initialWait:10000,linger:10000});assert.equal(s.probes,2);assert.equal(s.transmissions,1);});
