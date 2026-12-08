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
test('bands stay above 20 kHz and below actual Nyquist',()=>{for(const rate of [44100,48000,96000])for(const [lo,hi] of bandsFor(rate)){assert.ok(lo>=20200&&hi<=rate/2-600&&hi-lo>=650);assert.ok(PULSE_SECONDS*rate/periodFor(rate)<=.10);}});
test('unsupported sample rates reject',()=>{assert.throws(()=>bandsFor(32000));assert.throws(()=>bandsFor(22050));});
test('smooth pulse, trailing silence and bounded peak',()=>{assert.equal(base[0],0);assert.ok(Math.abs(base[Math.round(rate*PULSE_SECONDS)-1])<1e-8);assert.ok(base.slice(Math.round(rate*PULSE_SECONDS)).every(x=>x===0));assert.ok(base.every(x=>Math.abs(x)<=1));});
test('echo at known excess range despite arbitrary latency and circular wrap',()=>{for(const delay of [750,n-40]){const m=analyzeFrames(rate,band,quiet(),active(delay,[[.8,.0005],[1.45,.00035]]));assert.equal(m.ok,true,JSON.stringify(m.stats));assert.ok(Math.abs(m.stats.referenceLagSamples-delay)<2);for(const r of [.8,1.45]){const p=peakNear(m.profile,r);assert.ok(p.a>.045&&p.s>.8,JSON.stringify(p));assert.ok(Math.abs(p.r-r)<=.04,JSON.stringify(p));}}});
test('silence and unrelated noise cannot calibrate',()=>{for(const f of [()=>new Float32Array(n),i=>noise(i+10)]){const m=analyzeFrames(rate,band,quiet(),Array.from({length:8},(_,i)=>f(i)));assert.equal(m.ok,false);}});
test('unstable reference rejects',()=>{const m=analyzeFrames(rate,band,quiet(),Array.from({length:8},(_,i)=>scene(300+i*70,[],i+1)));assert.equal(m.ok,false);});
test('large audible-band change rejects without retry',()=>{const x=active(750,[]);for(const f of x)for(let i=0;i<n;i++)f[i]+=.01*Math.sin(2*Math.PI*1000*i/rate);const m=analyzeFrames(rate,band,quiet(),x);assert.equal(m.ok,false);assert.equal(m.unsafe,true);});
test('clipping rejects',()=>{const x=active(750,[]);x[0][12]=1;assert.equal(analyzeFrames(rate,band,quiet(),x).ok,false);});
test('insufficient frames reject',()=>assert.equal(analyzeFrames(rate,band,quiet(),active(750,[]).slice(0,2)).ok,false));
test('direct path only: distant ghost energy below strong echo',()=>{const m=analyzeFrames(rate,band,quiet(),active(750,[]));assert.equal(m.ok,true);assert.ok(Math.max(...m.profile.filter(p=>p.r>.35).map(p=>p.a))<.04);});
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
test('home wiring, unique IDs, cached modules and no old chat entry point',async()=>{
  const {readFileSync}=await import('node:fs'),dir=new URL('../public/whisper/',import.meta.url),read=f=>readFileSync(new URL(f,dir),'utf8');
  const html=read('index.html'),ui=read('sonar-ui.mjs'),sw=read('sw.js'),ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);
  assert.equal(ids.length,new Set(ids).size);for(const [,id] of ui.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes(id),id);
  assert.match(html,/sonar-ui\.mjs/);assert.doesNotMatch(html,/distributed-app\.mjs/);assert.match(html,/lab\.html/);
  for(const f of ['sonar.mjs','sonar-audio.mjs','sonar-worker.mjs','sonar-capture.mjs','sonar-ui.mjs','sonar.css']){assert.ok(sw.includes(`'./${f}'`),f);assert.ok(read(f).length);}
  assert.equal(JSON.parse(read('manifest.webmanifest')).name,'Whisper Echo Sketch');
});
test('auto-tune keeps gain fixed, retries only ultrasonic bands, stops on leakage',async()=>{
  const {SonarSession}=await import('../public/whisper/sonar-audio.mjs');const session=new SonarSession();session.rate=rate;session.settings={};const calls=[];
  session.probe=async(b,g)=>{calls.push([b,g]);return calls.length===1?{ok:false,reason:'weak'}:{ok:true,stats:{band:b},profile:[]};};
  const r=await session.scan(.005);assert.ok(r.ok);assert.equal(calls.length,2);assert.ok(calls.every(([b,g])=>b[0]>=20200&&g===.005));
  calls.length=0;session.probe=async(b,g)=>{calls.push([b,g]);return {ok:false,unsafe:true,reason:'leakage'};};
  assert.equal((await session.scan(.005)).ok,false);assert.equal(calls.length,1);
});
test('closing a session cancels its pending job and releases resources once',async()=>{
  const {SonarSession}=await import('../public/whisper/sonar-audio.mjs');const s=new SonarSession();let stopped=0,terminated=0,closed=0,rejected='';
  s.worker={terminate:()=>terminated++};s.stream={getTracks:()=>[{stop:()=>stopped++}]};s.ctx={close:async()=>{closed++;}};
  s.job={source:{stop:()=>stopped++,disconnect(){}},level:{disconnect(){}},reject:e=>{rejected=e.message;}};
  s.close('cancelled');s.close();assert.equal(stopped,2);assert.equal(terminated,1);assert.equal(closed,1);assert.equal(rejected,'cancelled');assert.equal(s.job,null);assert.throws(()=>s.check(),/stopped/);
});
