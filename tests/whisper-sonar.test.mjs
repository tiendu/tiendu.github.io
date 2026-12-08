import test from 'node:test';
import assert from 'node:assert/strict';
import {fft,chirp,bandsFor,periodFor,analyzeFrames,backproject,stations,RANGE_STEP,MAX_RANGE,C,PULSE_SECONDS} from '../public/whisper/sonar.mjs';
const rate=48000,band=bandsFor(rate)[0],n=periodFor(rate);
function noise(seed,amplitude=.00002){let x=seed;return Float32Array.from({length:n},()=>{x=(Math.imul(1664525,x)+1013904223)>>>0;return (x/4294967296-.5)*2*amplitude;});}
const base=chirp(rate,band,n);
function scene(delay,echoes=[],seed=1){const x=noise(seed);for(let i=0;i<n;i++){x[i]+=.004*base[(i-delay+n)%n];for(const [r,a] of echoes)x[i]+=a*base[(i-delay-Math.round(2*r*rate/C)+2*n)%n];}return x;}
const quiet=()=>[noise(71),noise(72),noise(73)];
const active=(delay,echoes)=>Array.from({length:8},(_,i)=>scene(delay,echoes,i+1));
const peakNear=(p,r)=>p.filter(x=>Math.abs(x.r-r)<.09).sort((a,b)=>b.a-a.a)[0];
test('FFT round-trip',()=>{const r=Float64Array.from([1,2,3,4,5,6,7,8]),i=new Float64Array(8);fft(r,i);fft(r,i,true);r.forEach((v,k)=>assert.ok(Math.abs(v-k-1)<1e-9));});
test('only 18–19 kHz is permitted, below Nyquist',()=>{for(const rate of [44100,48000,96000])for(const [lo,hi] of bandsFor(rate)){assert.deepEqual([lo,hi],[18000,19000]);assert.ok(hi<=rate/2-600);assert.ok(PULSE_SECONDS*rate/periodFor(rate)<=.10);}});
test('unsupported sample rates reject',()=>{assert.throws(()=>bandsFor(32000));assert.throws(()=>bandsFor(22050));});
test('smooth pulse, trailing silence and bounded peak',()=>{assert.equal(base[0],0);assert.ok(Math.abs(base[Math.round(rate*PULSE_SECONDS)-1])<1e-8);assert.ok(base.slice(Math.round(rate*PULSE_SECONDS)).every(x=>x===0));assert.ok(base.every(x=>Math.abs(x)<=1));});
test('echo at known excess range despite arbitrary latency and circular wrap',()=>{for(const delay of [750,n-40]){const m=analyzeFrames(rate,band,quiet(),active(delay,[[.8,.0005],[1.45,.00035]]));assert.equal(m.ok,true,JSON.stringify(m.stats));assert.ok(Math.abs(m.stats.referenceLagSamples-delay)<2);for(const r of [.8,1.45]){const p=peakNear(m.profile,r);assert.ok(p.a>.045&&p.s>.8,JSON.stringify(p));assert.ok(Math.abs(p.r-r)<=.04,JSON.stringify(p));}}});
test('silence and unrelated noise cannot calibrate',()=>{for(const f of [()=>new Float32Array(n),i=>noise(i+10)]){const m=analyzeFrames(rate,band,quiet(),Array.from({length:8},(_,i)=>f(i)));assert.equal(m.ok,false);}});
test('unstable reference rejects',()=>{const m=analyzeFrames(rate,band,quiet(),Array.from({length:8},(_,i)=>scene(300+i*70,[],i+1)));assert.equal(m.ok,false);});
test('large audible-band change rejects without retry',()=>{const x=active(750,[]);for(const f of x)for(let i=0;i<n;i++)f[i]+=.01*Math.sin(2*Math.PI*1000*i/rate);const m=analyzeFrames(rate,band,quiet(),x);assert.equal(m.ok,false);assert.equal(m.unsafe,true);});
test('clipping rejects',()=>{const x=active(750,[]);x[0][12]=1;assert.equal(analyzeFrames(rate,band,quiet(),x).ok,false);});
test('insufficient frames reject',()=>assert.equal(analyzeFrames(rate,band,quiet(),active(750,[]).slice(0,2)).ok,false));
test('direct path only: distant ghost energy below strong echo',()=>{const m=analyzeFrames(rate,band,quiet(),active(750,[]));assert.equal(m.ok,true);assert.deepEqual(m.echoes,[]);assert.ok(Math.max(...m.profile.filter(p=>p.r>.35).map(p=>p.a))<.025);});
function syntheticMeasurement(p,target){const r=Math.hypot(p.x-target.x,p.y-target.y);return {resolution:.066,profile:Array.from({length:Math.round(MAX_RANGE/RANGE_STEP)+1},(_,i)=>({r:i*RANGE_STEP,a:.3*Math.exp(-((i*RANGE_STEP-r)**2)/(.04**2)),s:1}))};}
test('mapping refuses fewer than four stations and collinear geometry',()=>{const target={x:.43,y:.85};const s=stations();assert.equal(backproject(s.slice(0,3).map(p=>({pose:p,measurement:syntheticMeasurement(p,target)}))),null);assert.equal(backproject(Array.from({length:5},(_,i)=>{const p={x:i*.2,y:0};return {pose:p,measurement:syntheticMeasurement(p,target)};})),null);});
test('noncollinear backprojection locates synthetic scatterer approximately',()=>{const target={x:.43,y:.85},s=stations();const m=backproject(s.map(p=>({pose:p,measurement:syntheticMeasurement(p,target)})));let best=0;m.intensity.forEach((v,i)=>{if(v>m.intensity[best])best=i;});const x=m.bounds.xmin+(best%m.w+.5)*m.cell,y=m.bounds.ymin+(Math.floor(best/m.w)+.5)*m.cell;assert.ok(m.intensity[best]>.5);assert.ok(Math.hypot(x-target.x,y-target.y)<.13,JSON.stringify({x,y}));});
test('empty profiles produce no painted targets',()=>{const m=backproject(stations().map(p=>({pose:p,measurement:{resolution:.066,profile:Array.from({length:101},(_,i)=>({r:i*RANGE_STEP,a:0,s:0}))}})));assert.ok(m.intensity.every(x=>x===0));});

test('worker consumes only scheduled contiguous capture blocks, preserves sample timeline and returns a profile',async()=>{
  const messages=[];globalThis.self={postMessage:m=>messages.push(m)};
  try {
    await import('../public/whisper/sonar-worker.mjs');
    const send=m=>self.onmessage({data:m});
    const start=5*n,end=start+10*n,id=11;
    send({type:'begin',id,quietStart:2*n,txStart:start,txEnd:end,period:n,rate,band,frames:8});
    send({type:'frame',id:999,start:3*n,samples:noise(1)});
    for(let k=0;k<14;k++)send({type:'frame',id,start:k*n,samples:k<5?noise(k+19):scene(700,[[.9,.0006]],k+11)});
    const result=messages.find(m=>m.result)?.result;
    assert.ok(result?.ok);assert.equal(result.stats.frames,8);assert.equal(result.stats.baselineFrames,3);assert.ok(peakNear(result.profile,.9).a>.05);
    send({type:'begin',id:12,quietStart:0,txStart:start,txEnd:end,period:n,rate,band,frames:8});send({type:'gap',id:12});assert.match(messages.at(-1).error,/interrupted/);
    send({type:'begin',id:13,quietStart:0,txStart:start,txEnd:end,period:n,rate,band,frames:8});send({type:'frame',id:13,start:0,samples:noise(1)});send({type:'frame',id:13,start:2*n,samples:noise(2)});assert.match(messages.at(-1).error,/Non-contiguous/);
  }finally{delete globalThis.self;}
});
test('capture worklet reports absolute samples and resets on a gap',async()=>{
  const messages=[];let Constructor;
  globalThis.AudioWorkletProcessor=class{constructor(){this.port={postMessage:m=>messages.push(m)};}};
  globalThis.registerProcessor=(_name,ctor)=>{Constructor=ctor;};
  try{
    await import('../public/whisper/sonar-capture.mjs');const c=new Constructor({processorOptions:{period:256}});
    globalThis.currentFrame=1000;c.process([[new Float32Array(128).fill(.1)]]);
    globalThis.currentFrame=1128;c.process([[new Float32Array(128).fill(.2)]]);
    assert.equal(messages[0].start,1000);assert.equal(messages[0].samples.length,256);assert.ok(Math.abs(messages[0].samples[255]-.2)<1e-6);
    globalThis.currentFrame=1500;c.process([[new Float32Array(128)]]);assert.equal(messages[1].gap,true);
    globalThis.currentFrame=1628;c.process([[new Float32Array(128)]]);assert.equal(messages[2].start,1500);
  }finally{delete globalThis.AudioWorkletProcessor;delete globalThis.registerProcessor;delete globalThis.currentFrame;}
});
test('archived sonar wiring, unique IDs, cached modules and no old chat entry point',async()=>{
  const {readFileSync}=await import('node:fs'),dir=new URL('../public/whisper/',import.meta.url),read=f=>readFileSync(new URL(f,dir),'utf8');
  const html=read('sonar.html'),ui=read('sonar-app.mjs'),sw=read('sw.js'),ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);
  assert.equal(ids.length,new Set(ids).size);for(const [,id] of ui.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes(id),id);
  assert.match(html,/sonar-app\.mjs/);assert.doesNotMatch(html,/distributed-app\.mjs/);assert.match(html,/lab\.html/);
  for(const f of ['sonar.mjs','sonar-audio.mjs','sonar-worker.mjs','sonar-capture.mjs','sonar-app.mjs']){assert.ok(sw.includes(`'./${f}'`),f);assert.ok(read(f).length);}
  assert.doesNotMatch(html,/unregister\(/);assert.match(ui,/RANGE ONLY/);assert.doesNotMatch(ui,/deviceorientation/);
});
test('fixed band and gain: no fallback on weak reference or leakage',async()=>{
  const {SonarSession}=await import('../public/whisper/sonar-audio.mjs');const session=new SonarSession();session.rate=rate;session.settings={};const calls=[];
  session.probe=async(b,g)=>{calls.push([b,g]);return {ok:false,reason:'weak'};};
  const r=await session.scan(.005);assert.equal(r.ok,false);assert.deepEqual(calls,[[[18000,19000],.005]]);
  calls.length=0;session.probe=async(b,g)=>{calls.push([b,g]);return {ok:false,unsafe:true,reason:'leakage'};};
  assert.equal((await session.scan(.005)).ok,false);assert.equal(calls.length,1);
  calls.length=0;session.probe=async(b,g)=>{calls.push([b,g]);return {ok:true,stats:{band:b},profile:[]};};
  assert.equal((await session.scan(.005)).ok,true);assert.deepEqual(calls,[[[18000,19000],.005]]);
});
test('closing a session cancels its pending job and releases resources once',async()=>{
  const {SonarSession}=await import('../public/whisper/sonar-audio.mjs');const s=new SonarSession();let stopped=0,terminated=0,closed=0,rejected='';
  s.worker={terminate:()=>terminated++};s.stream={getTracks:()=>[{stop:()=>stopped++}]};s.ctx={close:async()=>{closed++;}};
  s.job={source:{stop:()=>stopped++,disconnect(){}},level:{disconnect(){}},reject:e=>{rejected=e.message;}};
  s.close('cancelled');s.close();assert.equal(stopped,2);assert.equal(terminated,1);assert.equal(closed,1);assert.equal(rejected,'cancelled');assert.equal(s.job,null);assert.throws(()=>s.check(),/cancelled/);
});

test('band order, 60 ms tapered pulse and fixed duty limit',()=>{assert.deepEqual(bandsFor(rate),[[18000,19000]]);assert.equal(PULSE_SECONDS,.060);assert.throws(()=>chirp(rate,[17000,18000]));assert.throws(()=>chirp(rate,[20000,21000]));assert.throws(()=>chirp(rate,[19000,20000]));assert.throws(()=>chirp(rate,[18000,20000]));});
test('silent PCM, weak reference and unstable reference are distinct',()=>{const silence=Array.from({length:8},()=>new Float32Array(n));const a=analyzeFrames(rate,band,quiet(),silence);assert.match(a.reason,/silent PCM/);assert.equal(a.stats.stableFrames,0);assert.equal(a.stats.frameStats.length,8);const b=analyzeFrames(rate,band,quiet(),Array.from({length:8},(_,i)=>noise(i+10)));assert.match(b.reason,/Weak reference/);const c=analyzeFrames(rate,band,quiet(),Array.from({length:8},(_,i)=>scene(300+i*70,[],i+1)));assert.match(c.reason,/unstable/);assert.ok(c.stats.strongFrames>=5);});
test('weak amplitude and phase-shifted chirp recover a reference without lowering threshold',()=>{const x=Array.from({length:8},(_,k)=>{const a=noise(200+k);for(let j=0;j<n;j++)a[j]+=.00008*base[(j-600-k%2+n)%n];return a;});const m=analyzeFrames(rate,band,quiet(),x);assert.ok(m.ok,JSON.stringify(m.stats));assert.ok(m.stats.stableFrames>=6);});
test('open keeps silent worklet connected, STOP closes mic and context',async()=>{
  const {SonarSession}=await import('../public/whisper/sonar-audio.mjs');
  const saved=Object.fromEntries(['navigator','isSecureContext','AudioContext','AudioWorkletNode','Worker'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  let stopped=0,closed=0,terminated=0,connected=0,disconnected=0;
  const track={getSettings:()=>({sampleRate:48000,channelCount:1,echoCancellation:false,autoGainControl:false,noiseSuppression:false,deviceId:'private'}),stop(){stopped++;}};
  const stream={getTracks:()=>[track],getAudioTracks:()=>[track]};
  const fake={navigator:{mediaDevices:{getUserMedia:async()=>stream}},isSecureContext:true,AudioContext:class{constructor(){this.sampleRate=48000;this.destination={};this.state='running';this.audioWorklet={addModule:async()=>{}};}async resume(){}async close(){closed++;}createMediaStreamSource(){return {connect(){connected++;},disconnect(){disconnected++;}};}},AudioWorkletNode:class{constructor(){this.port={};}connect(){connected++;}disconnect(){disconnected++;}},Worker:class{terminate(){terminated++;}}};
  try{for(const [k,v] of Object.entries(fake))Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:v});const s=new SonarSession();await s.open();assert.equal(connected,2);assert.equal(disconnected,0);assert.equal(s.settings.deviceId,undefined);s.close();assert.equal(stopped,1);assert.equal(closed,1);assert.equal(terminated,1);assert.equal(disconnected,2);}
  finally{for(const [k,d] of Object.entries(saved))if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}
});

// The old phone log contains only peak summaries, not PCM. These are synthetic
// regressions for that failure mode, not a replay of the recorded session.
test('reference-only cancellation lowers near-field energy before masking',()=>{
  const m=analyzeFrames(rate,band,quiet(),active(750,[]));assert.ok(m.ok);assert.deepEqual(m.echoes,[]);
  const p=m.profile.find(p=>p.r===.1);assert.ok(p.raw>.4);assert.ok(p.residual<p.raw*.08,JSON.stringify(p));assert.equal(p.masked,true);assert.equal(p.a,0);
  assert.ok(m.stats.referenceFitResidual<.05);assert.ok(m.stats.cancellationFrames>=6);
});
test('close fixed multipath alone does not create a distant detected object',()=>{
  const m=analyzeFrames(rate,band,quiet(),active(750,[[.093,.00045],[.121,-.00035],[.186,.0002]]));
  assert.ok(m.ok,JSON.stringify(m.stats));assert.deepEqual(m.echoes,[]);
});
test('known distant static target survives reference cancellation and range guard',()=>{
  for(const r of [.55,1]){
    const m=analyzeFrames(rate,band,quiet(),active(750,[[.093,.0002],[r,.00055]]));assert.ok(m.ok,JSON.stringify(m.stats));
    assert.ok(m.echoes.some(p=>Math.abs(p.r-r)<.08),JSON.stringify(m.echoes));
    assert.ok(m.echoes.every(p=>p.r>=m.minimum));assert.ok(m.profile.every(p=>Number.isFinite(p.raw)&&Number.isFinite(p.residual)));
  }
});
test('inverted direct waveform is not mistaken for distant echo',()=>{
  const frames=active(n-30,[]).map(f=>Float32Array.from(f,v=>-v));const m=analyzeFrames(rate,band,quiet(),frames);assert.ok(m.ok);assert.deepEqual(m.echoes,[]);
});
