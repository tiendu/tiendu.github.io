import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SPECIES,FFT_SIZE,ATLAS_MAX_HZ,MIN_HZ,nyquist,logPosition,frequencyAt,matchingSpecies,rmsDb,strongestBin,readBin,logBuckets,updatePeakHold,pushHistory,jsonBins,LED_COLUMNS,LED_ROWS,ledBands,ledCount,ledColor,DISPLAY_CEILING,displayFraction,phosphorColor,PHOSPHOR_STOPS} from '../public/whisper/audio-lab-core.mjs';
import {PassiveCapture} from '../public/whisper/audio-lab-capture.mjs';
const rate=48000;
test('Nyquist follows actual sample rate, not a hardcoded phone bandwidth',()=>{assert.equal(nyquist(44100),22050);assert.equal(nyquist(48000),24000);assert.equal(nyquist(96000),48000);assert.equal(nyquist(null),null);});
test('frequency axis is monotonic and invertible',()=>{for(const f of [10,16,20,100,1000,18500,24000,123000,150000])assert.ok(Math.abs(frequencyAt(logPosition(f))-f)<1e-8);assert.equal(frequencyAt(0),MIN_HZ);assert.equal(frequencyAt(1),ATLAS_MAX_HZ);});
test('atlas has original, nonempty, distinct 16x16 binary sprites',()=>{assert.equal(SPECIES.length,6);for(const a of SPECIES){assert.equal(a.icon.length,16);assert.ok(a.icon.every(row=>/^[01]{16}$/.test(row)));assert.ok(a.icon.join('').includes('1'));assert.ok(a.lo>=MIN_HZ&&a.hi<=ATLAS_MAX_HZ&&a.lo<a.hi);}assert.equal(new Set(SPECIES.map(a=>a.icon.join(''))).size,6);});
test('atlas range containment is independent of microphone ceiling',()=>{assert.deepEqual(matchingSpecies(18500),['human','dog','cat','bat','beluga']);assert.deepEqual(matchingSpecies(50000),['cat','bat','beluga']);assert.deepEqual(matchingSpecies(16),['elephant']);assert.deepEqual(matchingSpecies(150000),[]);});
test('RMS digital level is not a calibrated SPL',()=>{assert.equal(rmsDb([1,-1]),0);assert.ok(Math.abs(rmsDb([.1,-.1])+20)<1e-10);assert.equal(rmsDb([0,0]),-Infinity);});
test('strongest FFT bin identifies 18–19 kHz without inventing a peak in silence',()=>{const b=new Float32Array(FFT_SIZE/2).fill(-Infinity);assert.equal(strongestBin(b,rate),null);b[0]=0;b[30]=-120;assert.equal(strongestBin(b,rate),null);const k=Math.round(18500*FFT_SIZE/rate);b[k]=-48;const p=strongestBin(b,rate);assert.equal(p.index,k);assert.ok(Math.abs(p.hz-18500)<rate/FFT_SIZE);assert.equal(p.db,-48);});
test('frequency inspection rejects Nyquist and unavailable bins',()=>{const b=new Float32Array(FFT_SIZE/2).fill(-Infinity);assert.equal(readBin(b,24000,rate),null);assert.equal(readBin(b,50000,rate),null);assert.equal(readBin(b,23999,rate),null);assert.equal(readBin(b,18500,rate).db,null);});
test('log buckets retain narrow high-frequency peaks',()=>{const b=new Float32Array(FFT_SIZE/2).fill(-100);b[Math.round(18500*FFT_SIZE/rate)]=-31;for(const n of [64,256,500])assert.equal(Math.max(...logBuckets(b,rate,n)),-31);});
test('peak hold and history stay bounded and JSON uses null for nonfinite data',()=>{const h=new Float32Array(3).fill(-Infinity);updatePeakHold(h,[-50,-80,-Infinity]);updatePeakHold(h,[-60,-40,-Infinity]);assert.deepEqual(jsonBins(h),[-50,-40,null]);const a=[];for(let i=0;i<500;i++)pushHistory(a,i);assert.equal(a.length,120);assert.equal(a[0],380);});
function fixture({wait=false,deny=false,resumeFail=false}={}){let resolve;const track=new EventTarget();track.readyState='live';track.stops=0;track.stop=()=>{track.stops++;track.readyState='ended';};track.getSettings=()=>({sampleRate:44100,echoCancellation:false});const stream={getTracks:()=>[track],getAudioTracks:()=>[track]};const media={getUserMedia:()=>deny?Promise.reject(Object.assign(Error('denied'),{name:'NotAllowedError'})):wait?new Promise(r=>{resolve=r;}):Promise.resolve(stream)};const node=()=>({connect(target){this.target=target;},disconnect(){this.disconnected=true;}});class Context extends EventTarget{constructor(){super();this.state='suspended';this.sampleRate=48000;this.destination={};}resume(){if(resumeFail)return Promise.reject(Error('resume failed'));this.state='running';return Promise.resolve();}close(){this.state='closed';return Promise.resolve();}createMediaStreamSource(){return node();}createAnalyser(){return node();}createGain(){return {...node(),gain:{value:1}};}}return {track,media,Context,resolve:()=>resolve(stream)};}
test('passive capture connects only through a zero-gain sink and releases on STOP',async()=>{const f=fixture(),s=new PassiveCapture(f);await s.start();assert.equal(s.sink.gain.value,0);assert.equal(s.source.target,s.analyser);assert.equal(s.analyser.target,s.sink);assert.equal(s.context.sampleRate,48000);assert.equal(s.settings.sampleRate,44100);assert.equal(s.analyser.fftSize,FFT_SIZE);s.close();s.close();assert.equal(f.track.stops,1);assert.equal(s.context.state,'closed');assert.ok(s.analyser.disconnected);});
test('STOP during pending permission closes late microphone stream',async()=>{const f=fixture({wait:true}),s=new PassiveCapture(f),pending=s.start();await Promise.resolve();s.close();f.resolve();await assert.rejects(pending,/cancelled/);assert.equal(f.track.stops,1);assert.equal(s.context.state,'closed');});
test('permission denial closes audio context',async()=>{const f=fixture({deny:true}),s=new PassiveCapture(f);await assert.rejects(s.start(),/denied/);assert.equal(s.context.state,'closed');assert.equal(s.closed,true);});
test('resume failure cannot leak a later granted stream',async()=>{const f=fixture({wait:true,resumeFail:true}),s=new PassiveCapture(f);await assert.rejects(s.start(),/resume failed/);f.resolve();await new Promise(r=>setTimeout(r,0));assert.equal(f.track.stops,1);});
test('device interruption notifies application, no callbacks after close',async()=>{const f=fixture();let reason;const s=new PassiveCapture({...f,onEnded:r=>{reason=r;s.close();}});await s.start();f.track.dispatchEvent(new Event('ended'));assert.equal(reason,'Microphone disconnected.');assert.equal(s.closed,true);f.track.dispatchEvent(new Event('mute'));assert.equal(reason,'Microphone disconnected.');});
test('home, hidden legacy and cache wiring',()=>{const dir=new URL('../public/whisper/',import.meta.url),read=f=>readFileSync(new URL(f,dir),'utf8'),html=read('index.html'),app=read('audio-lab.mjs'),sw=read('sw.js'),ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);assert.equal(ids.length,new Set(ids).size);for(const [,id] of app.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes(id),id);assert.match(html,/audio-lab\.mjs\?build=audio015/);assert.doesNotMatch(html,/sonar-app\.mjs/);assert.match(read('sonar.html'),/sonar-app\.mjs/);assert.doesNotMatch(html,/sonar\.html|EXPERIMENT ARCHIVE|legacy\.html/);assert.match(html,/No raw audio recording, no uploads/);assert.match(sw,/audio-lab-015/);assert.match(sw,/'audio015'/);for(const f of ['audio-lab.css','audio-lab.mjs','audio-lab-core.mjs','audio-lab-capture.mjs','audio-lab-zoo.mjs']){assert.ok(sw.includes(`'./${f}'`),f);assert.ok(read(f).length);}assert.equal(JSON.parse(read('manifest.webmanifest')).name,'Whisper Audio Lab');});

test('LED levels are bounded, silence is dark and colors follow height',()=>{assert.equal(ledCount(-Infinity),0);assert.equal(ledCount(-110),0);assert.equal(ledCount(0),LED_ROWS);assert.equal(ledCount(10),LED_ROWS);assert.ok(ledCount(-40)>ledCount(-80));assert.notEqual(ledColor(0),ledColor(LED_ROWS-1));});
test('LED matrix retains narrow tones and separate session peak',()=>{const b=new Float32Array(FFT_SIZE/2).fill(-Infinity),h=b.slice();assert.equal(ledBands(b,h,rate).length,LED_COLUMNS);assert.ok(ledBands(b,h,rate).every(v=>v.level===0&&v.peak===0));const k=Math.round(18500*FFT_SIZE/rate);b[k]=-50;h[k]=-25;const cols=ledBands(b,h,rate);assert.equal(Math.max(...cols.map(v=>v.level)),ledCount(-50));assert.equal(Math.max(...cols.map(v=>v.peak)),ledCount(-25));assert.deepEqual(ledBands(null,null,null),[]);});
test('compact atlas has no frequency slider or manual spectrum probe',()=>{const dir=new URL('../public/whisper/',import.meta.url),html=readFileSync(new URL('index.html',dir),'utf8'),app=readFileSync(new URL('audio-lab.mjs',dir),'utf8');assert.doesNotMatch(html,/frequency-slider|atlas-axis|id="probe"/);assert.doesNotMatch(app,/setFrequency|pointermove/);assert.match(html,/id="species"/);assert.match(html,/theoretical digital ceiling/);});

test('application STOP freezes existing charts and never asks analyser for another frame',async()=>{
  const html=readFileSync(new URL('../public/whisper/index.html',import.meta.url),'utf8');
  let paints=0,frequencyReads=0,waveReads=0,stops=0,sequence=0,activeContext,clock=1000,resumeBlocked=false,resumeCalls=0;
  const timers=new Map(),docEvents={};
  const pending=new Map(),ids=new Map(),globals=new Map();
  const context=new Proxy({createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)})},{get:(o,k)=>k in o?o[k]:(...args)=>{if(['fillRect','stroke','fillText','drawImage','putImageData'].includes(k))paints++;}});
  function node(){return {children:[],dataset:{},style:{},events:{},width:300,height:150,textContent:'',append(...xs){this.children.push(...xs);},setAttribute(k,v){this[k]=v;},addEventListener(k,f){this.events[k]=f;},getBoundingClientRect(){return {width:320,height:220};},getContext(){return context;}};}
  for(const [,id] of html.matchAll(/\bid="([^"]+)"/g))ids.set(id,node());
  const track=new EventTarget();track.readyState='live';track.getSettings=()=>({sampleRate:rate});track.stop=()=>{stops++;track.readyState='ended';};
  class Context extends EventTarget{
    constructor(){super();this.state='suspended';this.sampleRate=rate;this.destination={};activeContext=this;}
    async resume(){resumeCalls++;if(resumeBlocked)throw Error('User gesture required');this.state='running';}async close(){this.state='closed';}
    createMediaStreamSource(){return {connect(){},disconnect(){}};}
    createGain(){return {gain:{value:1},connect(){},disconnect(){}};}
    createAnalyser(){return {frequencyBinCount:FFT_SIZE/2,connect(){},disconnect(){},getFloatFrequencyData(b){frequencyReads++;b.fill(-Infinity);b[3157]=-30;},getFloatTimeDomainData(t){waveReads++;t.fill(.01);}};}
  }
  function install(k,v){globals.set(k,Object.getOwnPropertyDescriptor(globalThis,k));Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:v});}
  try{
    install('document',{hidden:false,getElementById:id=>ids.get(id),createElement:node,createElementNS:node,addEventListener(n,fn){docEvents[n]=fn;}});
    install('performance',{now:()=>clock});
    install('setTimeout',fn=>{timers.set(++sequence,fn);return sequence;});install('clearTimeout',id=>timers.delete(id));
    install('window',{addEventListener(){}});install('navigator',{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[track],getAudioTracks:()=>[track]})}});
    install('AudioContext',Context);install('devicePixelRatio',1);install('requestAnimationFrame',fn=>{pending.set(++sequence,fn);return sequence;});install('cancelAnimationFrame',id=>pending.delete(id));
    await import('../public/whisper/audio-lab.mjs');
    const toggle=ids.get('scan-toggle');toggle.events.click();await new Promise(r=>setImmediate(r));
    assert.match(ids.get('status').textContent,/LIVE/);assert.equal(pending.size,1);
    const [id,fn]=pending.entries().next().value;pending.delete(id);fn(performance.now());
    assert.equal(frequencyReads,1);assert.equal(waveReads,1);assert.match(ids.get('peak').textContent,/kHz/);
    // Tab hide keeps the stream and replaces rAF with a background timer.
    const staleVisible=pending.values().next().value;document.hidden=true;docEvents.visibilitychange();
    assert.equal(stops,0);assert.equal(pending.size,0);assert.equal(timers.size,1);
    staleVisible(performance.now()+1000);assert.equal(frequencyReads,1);assert.equal(timers.size,1);
    const [firstTimer,firstBackground]=timers.entries().next().value;timers.delete(firstTimer);clock+=250;firstBackground();
    assert.equal(frequencyReads,2);assert.equal(waveReads,2);assert.equal(stops,0);assert.equal(timers.size,1);
    const [timerId,background]=timers.entries().next().value;timers.delete(timerId);clock+=250;
    track.muted=true;track.dispatchEvent(new Event('mute'));activeContext.state='interrupted';activeContext.dispatchEvent(new Event('statechange'));
    background();assert.equal(stops,0);assert.equal(frequencyReads,2);assert.match(ids.get('status').textContent,/PAUSED/);
    const staleHidden=timers.values().next().value;track.muted=false;resumeBlocked=true;document.hidden=false;docEvents.visibilitychange();
    assert.equal(activeContext.state,'interrupted');assert.equal(timers.size,0);assert.equal(pending.size,1);
    const resume=ids.get('resume-audio');const [pausedId,paused]=pending.entries().next().value;pending.delete(pausedId);paused(clock);
    assert.equal(resume.hidden,false);assert.equal(frequencyReads,2);assert.equal(resumeCalls,2);
    for(let i=0;i<4;i++){clock+=2100;const [retryId,retry]=pending.entries().next().value;pending.delete(retryId);retry(clock);}
    assert.equal(resumeCalls,4);assert.equal(frequencyReads,2);assert.equal(stops,0);
    resumeBlocked=false;resume.events.click();assert.equal(activeContext.state,'running');assert.equal(resumeCalls,5);
    staleHidden();assert.equal(frequencyReads,2);
    const [nextId,next]=pending.entries().next().value;pending.delete(nextId);next(performance.now()+1000);
    assert.equal(frequencyReads,3);assert.equal(waveReads,3);assert.equal(stops,0);assert.equal(resume.hidden,true);
    const before=paints,peak=ids.get('peak').textContent,stale=pending.values().next().value;
    const zooBefore=JSON.stringify(ids.get('species').children),mascotBefore=JSON.stringify(ids.get('mascot').children);
    assert.equal(ids.get('species').children.length,6);assert.equal(ids.get('species').children[0].dataset.mood,'sleeping');assert.equal(ids.get('species').children[2].dataset.mood,'excited');
    toggle.events.click();assert.equal(resume.hidden,true);assert.equal(pending.size,0);assert.equal(stops,1);assert.equal(paints,before);assert.equal(ids.get('peak').textContent,peak);
    stale(performance.now()+2000);document.hidden=true;docEvents.visibilitychange();assert.equal(timers.size,0);assert.equal(frequencyReads,3);assert.equal(waveReads,3);assert.equal(paints,before);assert.match(ids.get('status').textContent,/frozen/);
    assert.equal(JSON.parse(ids.get('diagnostics').textContent).frames,3);
    assert.equal(JSON.stringify(ids.get('species').children),zooBefore);assert.equal(JSON.stringify(ids.get('mascot').children),mascotBefore);
  }finally{for(const [k,d] of globals){if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}}
});

test('fixed LED display scale reaches warm colors for normal quiet signals without changing measurements',()=>{
  assert.equal(DISPLAY_CEILING,-30);assert.equal(displayFraction(-110),0);assert.equal(displayFraction(-30),1);assert.equal(displayFraction(-10),1);
  assert.equal(ledCount(-30),LED_ROWS);assert.equal(ledCount(-75),11);assert.equal(ledColor(ledCount(-75)-1),'#ffb347');
  assert.equal(ledColor(ledCount(-50)-1),'#ff6b57');assert.equal(ledColor(LED_ROWS-1),'#ff4fa3');
  const b=new Float32Array(FFT_SIZE/2).fill(-Infinity);b[100]=-12;const h=b.slice();assert.equal(Math.max(...ledBands(b,h,rate).map(x=>x.level)),LED_ROWS);assert.equal(strongestBin(b,rate).db,-12);assert.equal(jsonBins(b)[100],-12);
});
test('phosphor palette clamps and fades toward black by age only',()=>{
  const base=PHOSPHOR_STOPS[0][1],top=PHOSPHOR_STOPS.at(-1)[1];assert.deepEqual(phosphorColor(-Infinity),base);assert.deepEqual(phosphorColor(-120,1),base);assert.deepEqual(phosphorColor(-30),top);assert.deepEqual(phosphorColor(0),top);
  for(const db of [-100,-75,-50,-30]){const live=phosphorColor(db),old=phosphorColor(db,1);assert.ok(old.every((v,i)=>v<=live[i]&&v>=base[i]));assert.ok(old.some((v,i)=>v<live[i]));}
  const row={t:0,db:new Float32Array([-75,-30])};phosphorColor(row.db[0],1);assert.deepEqual(jsonBins(row.db),[-75,-30]);
});

import {bandPeak,moodFor,zooReadings,spritePath,MASCOT,mascotMessage} from '../public/whisper/audio-lab-zoo.mjs';
import {runInNewContext} from 'node:vm';
test('zoo reacts to each band independently and never claims beyond Nyquist',()=>{
  const b=new Float32Array(FFT_SIZE/2).fill(-Infinity);b[Math.round(18500*FFT_SIZE/rate)]=-40;b[Math.round(200*FFT_SIZE/rate)]=-75;
  const moods=Object.fromEntries(zooReadings(b,rate).map(r=>[r.id,r.mood]));assert.equal(moods.elephant,'curious');assert.equal(moods.dog,'excited');assert.equal(moods.bat,'excited');assert.equal(bandPeak(b,rate,25000,64000),-Infinity);assert.equal(bandPeak(b,rate,24000,64000),-Infinity);assert.ok(zooReadings(null,null).every(r=>r.mood==='sleeping'));
});
test('mood hysteresis and silence',()=>{assert.equal(moodFor(-84),'curious');assert.equal(moodFor(-87,'curious'),'curious');assert.equal(moodFor(-90,'curious'),'sleeping');assert.equal(moodFor(-58,'excited'),'excited');assert.equal(moodFor(-60,'excited'),'curious');assert.equal(moodFor(-Infinity,'excited'),'sleeping');});
test('all species and mascot have distinct pixel motion, static sleep and reduced motion',()=>{
  for(const a of [...SPECIES,MASCOT]){const base=spritePath(a,'excited',0);assert.notEqual(base,spritePath(a,'excited',4),a.id);assert.equal(spritePath(a,'sleeping',0),spritePath(a,'sleeping',80));assert.equal(base,spritePath(a,'excited',80,true));for(const [,x,y] of spritePath(a,'excited',4).matchAll(/M(\d+) (\d+)/g)){assert.ok(+x<20&&+y<20);}}assert.notEqual(mascotMessage('excited',50),mascotMessage('excited',95));
});
test('service worker installs only Audio Lab assets and bypasses legacy requests',async()=>{
  const source=readFileSync(new URL('../public/whisper/sw.js',import.meta.url),'utf8'),handlers={};let installed=[];const scope='https://example.test/whisper/';const self={registration:{scope},addEventListener:(n,fn)=>handlers[n]=fn,skipWaiting:async()=>{},clients:{claim:async()=>{}}};const cache={addAll:async items=>{installed=items.map(r=>new URL(r.url).pathname);}};
  runInNewContext(source,{self,URL,Request,Response,caches:{open:async()=>cache}});let promise;handlers.install({waitUntil:p=>promise=p});await promise;assert.equal(installed.length,9);assert.ok(installed.includes('/whisper/audio-lab-zoo.mjs'));assert.ok(installed.every(p=>/\/whisper\/(?:index\.html|audio-lab[^/]*|manifest\.webmanifest|icon\.svg)?$/.test(p)));let intercepted=false;handlers.fetch({request:{method:'GET',url:scope+'sonar.html'},respondWith:()=>intercepted=true});assert.equal(intercepted,false);handlers.fetch({request:{method:'GET',url:scope+'distributed-app.mjs?build=01101'},respondWith:()=>intercepted=true});assert.equal(intercepted,false);
});

test('temporary mute or interrupted context does not end a capture; permanent closure does',async()=>{const f=fixture();let ended=[];const s=new PassiveCapture({...f,onEnded:r=>ended.push(r)});await s.start();f.track.dispatchEvent(new Event('mute'));s.context.state='interrupted';s.context.dispatchEvent(new Event('statechange'));s.context.state='suspended';s.context.dispatchEvent(new Event('statechange'));assert.deepEqual(ended,[]);assert.equal(f.track.stops,0);s.context.state='closed';s.context.dispatchEvent(new Event('statechange'));assert.deepEqual(ended,['Audio context closed.']);s.close();assert.equal(f.track.stops,1);});
