import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SPECIES,FFT_SIZE,ATLAS_MAX_HZ,MIN_HZ,nyquist,logPosition,frequencyAt,matchingSpecies,rmsDb,strongestBin,readBin,logBuckets,updatePeakHold,pushHistory,jsonBins,LED_COLUMNS,LED_ROWS,LED_DENSITIES,HISTORY_COLUMNS,ledColumnsForWidth,groupBuckets,historyRows,nextSampleDeadline,ledBands,ledCount,ledColor,DISPLAY_CEILING,displayFraction,colorForDb,colorCss,INTENSITY_STOPS,GAP_COLOR,ledCellColor,waterfallColor} from '../public/whisper/audio-lab-core.mjs';
import {PassiveCapture} from '../public/whisper/audio-lab-capture.mjs';
const rate=48000;
test('Nyquist follows actual sample rate, not a hardcoded phone bandwidth',()=>{assert.equal(nyquist(44100),22050);assert.equal(nyquist(48000),24000);assert.equal(nyquist(96000),48000);assert.equal(nyquist(null),null);});
test('frequency axis is monotonic and invertible',()=>{for(const f of [10,16,20,100,1000,18500,24000,123000,150000])assert.ok(Math.abs(frequencyAt(logPosition(f))-f)<1e-8);assert.equal(frequencyAt(0),MIN_HZ);assert.equal(frequencyAt(1),ATLAS_MAX_HZ);});
test('atlas has original, nonempty, distinct 24x24 binary sprites',()=>{assert.equal(SPECIES.length,6);for(const a of SPECIES){assert.equal(a.icon.length,24);assert.ok(a.icon.every(row=>/^[01]{24}$/.test(row)));assert.ok(a.icon.join('').includes('1'));assert.ok(a.lo>=MIN_HZ&&a.hi<=ATLAS_MAX_HZ&&a.lo<a.hi);}assert.equal(new Set(SPECIES.map(a=>a.icon.join(''))).size,6);});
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
test('home, hidden legacy and cache wiring',()=>{const dir=new URL('../public/whisper/',import.meta.url),read=f=>readFileSync(new URL(f,dir),'utf8'),html=read('index.html'),app=read('audio-lab.mjs'),sw=read('sw.js'),ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);assert.equal(ids.length,new Set(ids).size);for(const [,id] of app.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes(id),id);assert.match(html,/audio-lab\.mjs\?build=audio021/);assert.doesNotMatch(html,/sonar-app\.mjs/);assert.match(read('sonar.html'),/sonar-app\.mjs/);assert.doesNotMatch(html,/sonar\.html|EXPERIMENT ARCHIVE|legacy\.html/);assert.match(html,/No raw audio recording, no uploads/);assert.match(sw,/audio-lab-021/);assert.match(sw,/'audio021'/);for(const f of ['audio-lab.css','audio-lab.mjs','audio-lab-core.mjs','audio-lab-capture.mjs','audio-lab-zoo.mjs','audio-lab-sprites.mjs','audio-lab-profile.mjs']){assert.ok(sw.includes(`'./${f}'`),f);assert.ok(read(f).length);}assert.equal(JSON.parse(read('manifest.webmanifest')).name,'Whisper Audio Lab');});

test('LED levels are bounded, silence is dark and colors follow height',()=>{assert.equal(ledCount(-Infinity),0);assert.equal(ledCount(-110),0);assert.equal(ledCount(0),LED_ROWS);assert.equal(ledCount(10),LED_ROWS);assert.ok(ledCount(-40)>ledCount(-80));assert.notEqual(ledColor(0),ledColor(LED_ROWS-1));const rgb=ledColor(Math.floor(LED_ROWS*.75));assert.match(rgb,/^rgb\(\d+,\d+,\d+\)$/);});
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
  for(const id of ['atlas-panel','profile-panel','diagnostics-panel'])ids.get(id).open=true;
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
    const cells=ids.get('intensity-scale').children;assert.equal(cells.length,81);for(let i=0;i<cells.length;i++)assert.equal(cells[i].fill,colorCss(-110+i));
    const toggle=ids.get('scan-toggle');toggle.events.click();await new Promise(r=>setImmediate(r));
    assert.match(ids.get('status').textContent,/LIVE/);assert.equal(pending.size,1);
    const [id,fn]=pending.entries().next().value;pending.delete(id);fn(performance.now());
    assert.equal(frequencyReads,1);assert.equal(waveReads,1);assert.match(ids.get('peak').textContent,/kHz/);assert.equal(ids.get('spectrum-density').textContent,'64');
    // Tab hide keeps the stream and replaces rAF with a background timer.
    const staleVisible=pending.values().next().value;document.hidden=true;docEvents.visibilitychange();
    assert.equal(stops,0);assert.equal(pending.size,0);assert.equal(timers.size,1);
    staleVisible(performance.now()+1000);assert.equal(frequencyReads,1);assert.equal(timers.size,1);
    const hiddenPaints=paints;const [firstTimer,firstBackground]=timers.entries().next().value;timers.delete(firstTimer);clock+=250;firstBackground();assert.equal(paints,hiddenPaints);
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
    // Focus fallback preserves mic and history; collapsed panels skip painting/updating.
    const focus=ids.get('focus-toggle');const originalContext=activeContext;
    await focus.events.click();assert.equal(ids.get('instrument-shell').dataset.focus,'true');assert.equal(frequencyReads,3);assert.equal(stops,0);assert.equal(activeContext,originalContext);
    await focus.events.click();assert.equal(ids.get('instrument-shell').dataset.focus,'false');assert.equal(frequencyReads,3);assert.equal(stops,0);
    // Native fullscreen enter and browser-driven exit (Escape) are also view-only.
    const shell=ids.get('instrument-shell');document.fullscreenEnabled=true;
    shell.requestFullscreen=async()=>{document.fullscreenElement=shell;docEvents.fullscreenchange();};
    document.exitFullscreen=async()=>{document.fullscreenElement=null;docEvents.fullscreenchange();};
    await focus.events.click();assert.equal(document.fullscreenElement,shell);assert.equal(shell.dataset.focus,'true');
    await document.exitFullscreen();assert.equal(shell.dataset.focus,'false');assert.equal(frequencyReads,3);assert.equal(stops,0);
    shell.requestFullscreen=async()=>{throw Error('Fullscreen denied');};
    await focus.events.click();assert.equal(shell.dataset.focus,'true');assert.equal(document.fullscreenElement,null);
    docEvents.keydown({key:'Escape'});assert.equal(shell.dataset.focus,'false');assert.equal(activeContext,originalContext);assert.equal(stops,0);
    const before=paints,peak=ids.get('peak').textContent,stale=pending.values().next().value;
    const zooBefore=JSON.stringify(ids.get('species').children),mascotBefore=JSON.stringify(ids.get('mascot').children);
    const profileBefore=JSON.stringify(ids.get('profile-bands').children),rangeBefore=ids.get('profile-range').textContent;assert.equal(ids.get('profile-bands').children.length,48);assert.match(rangeBefore,/No repeated peaks/);
    assert.equal(ids.get('species').children.length,6);assert.equal(ids.get('species').children[0].dataset.mood,'sleeping');assert.equal(ids.get('species').children[2].dataset.mood,'excited');
    const bySpecies=Object.fromEntries(ids.get('species').children.map(row=>[row.dataset.species,row.children[2].children.map(n=>n.textContent)]));
    assert.deepEqual(bySpecies.elephant,['—','—']);assert.deepEqual(bySpecies.bat,['18.50 kHz','-30.0 dBFS']);assert.deepEqual(bySpecies.beluga,bySpecies.bat);
    toggle.events.click();assert.equal(resume.hidden,true);assert.equal(pending.size,0);assert.equal(stops,1);assert.equal(paints,before);assert.equal(ids.get('peak').textContent,peak);
    stale(performance.now()+2000);document.hidden=true;docEvents.visibilitychange();assert.equal(timers.size,0);assert.equal(frequencyReads,3);assert.equal(waveReads,3);assert.equal(paints,before);assert.match(ids.get('status').textContent,/frozen/);
    assert.equal(JSON.parse(ids.get('diagnostics').textContent).frames,3);
    assert.equal(JSON.stringify(ids.get('species').children),zooBefore);assert.equal(JSON.stringify(ids.get('mascot').children),mascotBefore);assert.equal(JSON.stringify(ids.get('profile-bands').children),profileBefore);assert.equal(ids.get('profile-range').textContent,rangeBefore);assert.equal(JSON.parse(ids.get('diagnostics').textContent).microphoneProfile.observedBands,0);
  }finally{for(const [k,d] of globals){if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}}
});

test('fixed LED display scale reaches warm colors for normal quiet signals without changing measurements',()=>{
  assert.equal(DISPLAY_CEILING,-30);assert.equal(displayFraction(-110),0);assert.equal(displayFraction(-30),1);assert.equal(displayFraction(-10),1);
  assert.equal(ledCount(-30),LED_ROWS);assert.equal(ledCount(-75),11);assert.equal(ledColor(ledCount(-75)-1),colorCss(-75));
  assert.equal(ledColor(ledCount(-50)-1),colorCss(-52));assert.equal(ledCellColor(LED_ROWS-1,{level:LED_ROWS,db:-30}),colorCss(-30));
  const b=new Float32Array(FFT_SIZE/2).fill(-Infinity);b[100]=-12;const h=b.slice();assert.equal(Math.max(...ledBands(b,h,rate).map(x=>x.level)),LED_ROWS);assert.equal(strongestBin(b,rate).db,-12);assert.equal(jsonBins(b)[100],-12);
});
test('unified intensity palette uses fixed anchors, clamps and has no age fade',()=>{
  const base=INTENSITY_STOPS[0][1],top=INTENSITY_STOPS.at(-1)[1];
  assert.deepEqual(colorForDb(-Infinity),base);assert.deepEqual(colorForDb(-120),base);assert.deepEqual(colorForDb(-30),top);assert.deepEqual(colorForDb(0),top);
  for(const [db,rgb] of INTENSITY_STOPS)assert.deepEqual(colorForDb(db),rgb);
  for(const db of [-109,-100,-75.3,-50,-30,-12]){
    const row=new Float32Array([db]),band={level:ledCount(row[0]),db:row[0]};
    const rgb=waterfallColor(row,0);
    assert.equal(ledCellColor(band.level-1,band),`rgb(${rgb.join(',')})`);
    assert.deepEqual(rgb,colorForDb(row[0]));
    assert.deepEqual(waterfallColor(row,0),rgb);
  }
  assert.deepEqual(waterfallColor(null,0),GAP_COLOR);
  assert.notDeepEqual(GAP_COLOR,base);
  const row=new Float32Array([-75,-30]);waterfallColor(row,0);assert.deepEqual(jsonBins(row),[-75,-30]);
});

import {bandPeak,bandPeakReading,moodFor,zooReadings,spritePath,MASCOT,mascotMessage} from '../public/whisper/audio-lab-zoo.mjs';
import {runInNewContext} from 'node:vm';
test('zoo reacts to each band independently and never claims beyond Nyquist',()=>{
  const b=new Float32Array(FFT_SIZE/2).fill(-Infinity);b[Math.round(18500*FFT_SIZE/rate)]=-40;b[Math.round(200*FFT_SIZE/rate)]=-75;
  const moods=Object.fromEntries(zooReadings(b,rate).map(r=>[r.id,r.mood]));assert.equal(moods.elephant,'curious');assert.equal(moods.dog,'excited');assert.equal(moods.bat,'excited');assert.equal(bandPeak(b,rate,25000,64000),-Infinity);assert.equal(bandPeak(b,rate,24000,64000),-Infinity);assert.ok(zooReadings(null,null).every(r=>r.mood==='sleeping'));
});
test('mood hysteresis and silence',()=>{assert.equal(moodFor(-84),'curious');assert.equal(moodFor(-87,'curious'),'curious');assert.equal(moodFor(-90,'curious'),'sleeping');assert.equal(moodFor(-58,'excited'),'excited');assert.equal(moodFor(-60,'excited'),'curious');assert.equal(moodFor(-Infinity,'excited'),'sleeping');});
test('all species and mascot have distinct pixel motion, static sleep and reduced motion',()=>{
  for(const a of [...SPECIES,MASCOT]){const base=spritePath(a,'excited',0);assert.ok(Array.from({length:30},(_,i)=>spritePath(a,'excited',i)).some(p=>p!==base),a.id);assert.equal(spritePath(a,'sleeping',0),spritePath(a,'sleeping',80));assert.equal(base,spritePath(a,'excited',80,true));for(const [,x,y] of spritePath(a,'excited',4).matchAll(/M(\d+) (\d+)/g)){assert.ok(+x<24&&+y<24);}}assert.notEqual(mascotMessage('excited',50),mascotMessage('excited',95));
});
test('service worker installs only Audio Lab assets and bypasses legacy requests',async()=>{
  const source=readFileSync(new URL('../public/whisper/sw.js',import.meta.url),'utf8'),handlers={};let installed=[];const scope='https://example.test/whisper/';const self={registration:{scope},addEventListener:(n,fn)=>handlers[n]=fn,skipWaiting:async()=>{},clients:{claim:async()=>{}}};const cache={addAll:async items=>{installed=items.map(r=>new URL(r.url).pathname);}};
  runInNewContext(source,{self,URL,Request,Response,caches:{open:async()=>cache}});let promise;handlers.install({waitUntil:p=>promise=p});await promise;assert.equal(installed.length,11);assert.ok(installed.includes('/whisper/audio-lab-zoo.mjs'));assert.ok(installed.every(p=>/\/whisper\/(?:index\.html|audio-lab[^/]*|manifest\.webmanifest|icon\.svg)?$/.test(p)));let intercepted=false;handlers.fetch({request:{method:'GET',url:scope+'sonar.html'},respondWith:()=>intercepted=true});assert.equal(intercepted,false);handlers.fetch({request:{method:'GET',url:scope+'distributed-app.mjs?build=01101'},respondWith:()=>intercepted=true});assert.equal(intercepted,false);
});

test('temporary mute or interrupted context does not end a capture; permanent closure does',async()=>{const f=fixture();let ended=[];const s=new PassiveCapture({...f,onEnded:r=>ended.push(r)});await s.start();f.track.dispatchEvent(new Event('mute'));s.context.state='interrupted';s.context.dispatchEvent(new Event('statechange'));s.context.state='suspended';s.context.dispatchEvent(new Event('statechange'));assert.deepEqual(ended,[]);assert.equal(f.track.stops,0);s.context.state='closed';s.context.dispatchEvent(new Event('statechange'));assert.deepEqual(ended,['Audio context closed.']);s.close();assert.equal(f.track.stops,1);});

import {SPRITE_FRAMES,SPRITE_SIZE} from '../public/whisper/audio-lab-sprites.mjs';
import {PassiveProfile,PROFILE_BANDS,profileKey,salientPeaks} from '../public/whisper/audio-lab-profile.mjs';
test('every animal pose is a complete connected 24×24 pixel silhouette',()=>{
  assert.equal(SPRITE_SIZE,24);
  for(const [id,poses] of Object.entries(SPRITE_FRAMES)){
    assert.equal(poses.length,3,id);
    for(const grid of poses){
      assert.equal(grid.length,24,id);assert.ok(grid.every(row=>/^[01]{24}$/.test(row)),id);
      const pixels=new Set();grid.forEach((row,y)=>[...row].forEach((v,x)=>{if(v==='1')pixels.add(y*24+x);}));
      assert.ok(pixels.size>20,id);
      const first=pixels.values().next().value,seen=new Set([first]),q=[first];
      while(q.length){const k=q.pop(),x=k%24,y=Math.floor(k/24);for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const nx=x+dx,ny=y+dy,n=ny*24+nx;if(nx>=0&&nx<24&&ny>=0&&ny<24&&pixels.has(n)&&!seen.has(n)){seen.add(n);q.push(n);}}}
      assert.equal(seen.size,pixels.size,`${id}: detached pixels`);
    }
  }
});
const toneBins=(hz,db=-48,base=-115,r=rate)=>{const b=new Float32Array(FFT_SIZE/2).fill(base);for(const f of hz){const k=Math.round(f*FFT_SIZE/r);b[k]=db;b[k-1]=db-6;b[k+1]=db-6;b[k-2]=db-20;b[k+2]=db-20;}return b;};
test('passive profile ignores silence, flat broadband noise, weak or transient peaks',()=>{
  const p=new PassiveProfile(rate),silence=new Float32Array(FFT_SIZE/2).fill(-Infinity),flat=new Float32Array(FFT_SIZE/2).fill(-50);
  for(let i=0;i<10;i++){p.observe(silence,i*100);p.observe(flat,1000+i*100);}
  assert.equal(p.summary().observedBands,0);assert.equal(p.summary().highestObservedHz,null);
  assert.deepEqual(salientPeaks(toneBins([18000],-95),rate),[]);
  assert.deepEqual(salientPeaks(toneBins([18000],-50,-55),rate),[]);
  p.observe(toneBins([18000]),2100);p.observe(flat,2200);p.observe(toneBins([18000]),2300);p.observe(flat,2400);
  assert.equal(p.summary().observedBands,0);
});
test('three repeat observations yield sparse measured endpoints, not continuous bandwidth',()=>{
  const p=new PassiveProfile(rate),b=toneBins([200,18500]);
  p.observe(b,0);p.observe(b,100);assert.equal(p.summary().observedBands,0);p.observe(b,200);
  const s=p.summary();assert.equal(s.observedBands,2);assert.equal(s.totalBands,PROFILE_BANDS);assert.ok(Math.abs(s.lowestObservedHz-200)<rate/FFT_SIZE);assert.ok(Math.abs(s.highestObservedHz-18500)<rate/FFT_SIZE);assert.ok(s.bands.filter(x=>!x.observed).every(x=>x.observedMinHz===null));assert.match(s.kind,/not microphone bandwidth/);
});
test('gaps and interruptions clear pending evidence without removing confirmed observations',()=>{
  const p=new PassiveProfile(rate),b=toneBins([18000]);p.observe(b,0);p.observe(b,100);p.observe(b,1000);p.observe(b,1100);assert.equal(p.summary().observedBands,0);p.interrupt();p.observe(b,1200);p.observe(b,1300);assert.equal(p.summary().observedBands,0);p.observe(b,1400);assert.equal(p.summary().observedBands,1);p.interrupt();assert.equal(p.summary().observedBands,1);
});
test('sample rate controls profile axis and Nyquist boundary; invalid rates do not create evidence',()=>{
  const r=44100,p=new PassiveProfile(r),b=toneBins([19000],-50,-115,r);for(let i=0;i<3;i++)p.observe(b,i*100);assert.equal(p.summary().observedBands,1);assert.ok(Math.abs(p.summary().bands.at(-1).hiHz-r/2)<1e-8);assert.ok(p.summary().highestObservedHz<r/2);assert.deepEqual(salientPeaks(b,0),[]);const q=new PassiveProfile(0);q.observe(b,100);assert.equal(q.summary().observedBands,0);
});
test('profile persists only for identified inputs, separated by rate and capture settings, no exported ID',()=>{
  const data=new Map(),store={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)},settings={deviceId:'test-device-secret',sampleRate:48000,autoGainControl:false};
  const p=new PassiveProfile(rate,settings,store),b=toneBins([18500]);for(let i=0;i<3;i++)p.observe(b,i*100);p.save(300);assert.equal(data.size,1);
  const loaded=new PassiveProfile(rate,settings,store);assert.equal(loaded.summary().observedBands,1);assert.equal(loaded.summary().storage,'local device profile');assert.doesNotMatch(JSON.stringify(loaded.summary()),/test-device-secret/);
  for(const [r,s] of [[44100,settings],[rate,{...settings,deviceId:'other'}],[rate,{...settings,autoGainControl:true}]])assert.equal(new PassiveProfile(r,s,store).summary().observedBands,0);
  for(const s of [{},{deviceId:'default'},{deviceId:'communications'}]){assert.equal(profileKey(s,rate),null);const q=new PassiveProfile(rate,s,store);for(let i=0;i<3;i++)q.observe(b,i*100);q.save(300);assert.equal(q.summary().storage,'session only');}assert.equal(data.size,1);
});
test('bad or unavailable storage never invents a profile or breaks analysis',()=>{
  const settings={deviceId:'x'},broken={getItem(){throw Error('blocked');},setItem(){throw Error('blocked');}},b=toneBins([1000]);const p=new PassiveProfile(rate,settings,broken);assert.equal(p.summary().observedBands,0);for(let i=0;i<3;i++)p.observe(b,i*100);assert.equal(p.summary().observedBands,1);assert.equal(p.summary().storage,'session only');
  for(const v of ['{bad',JSON.stringify(Array(PROFILE_BANDS).fill([30000,40000])),JSON.stringify(Array(PROFILE_BANDS).fill([100,100]))]){const q=new PassiveProfile(rate,settings,{getItem:()=>v});assert.ok(q.summary().observedBands<=1);}
});


test('in-band frequency and level come from the exact same bin, including audible bat and beluga triggers',()=>{
  const b=new Float32Array(FFT_SIZE/2).fill(-Infinity),step=rate/FFT_SIZE;
  const low=Math.round(320/step),mid=Math.round(4200/step),high=Math.round(18500/step);
  b[low]=-40;b[mid]=-65;b[high]=-75;
  const r=Object.fromEntries(zooReadings(b,rate).map(x=>[x.id,x]));
  assert.equal(r.human.hz,low*step);assert.equal(r.human.db,-40);
  for(const id of ['bat','beluga']){assert.equal(r[id].hz,mid*step);assert.equal(r[id].db,-65);assert.equal(r[id].mood,'curious');}
  b[high]=-35;const next=zooReadings(b,rate).find(x=>x.id==='bat');assert.equal(next.hz,high*step);assert.equal(next.db,-35);assert.equal(next.mood,'excited');
});
test('peak readout respects sample rate, finite bins and hearing boundaries; equal maxima choose lowest bin',()=>{
  const b=new Float32Array(4097).fill(-Infinity);b[0]=0;b[1]=NaN;b[500]=Infinity;b[1000]=-60;b[1001]=-60;b[4096]=0;
  const peak=bandPeakReading(b,48000,1000,123000);assert.deepEqual(peak,{hz:1000*48000/8192,db:-60});
  assert.equal(bandPeak(b,48000,1000,123000),peak.db);
  assert.deepEqual(bandPeakReading(b,48000,24000,123000),{hz:null,db:-Infinity});
  assert.deepEqual(bandPeakReading(null,null,20,20000),{hz:null,db:-Infinity});
  assert.equal(bandPeakReading(b,44100,1000,123000).hz,1000*44100/8192);
});
test('readout level stays paired with current peak even during mood hysteresis',()=>{
  const b=new Float32Array(FFT_SIZE/2).fill(-Infinity);b[700]=-58;
  const a=zooReadings(b,rate,{bat:'excited'}).find(x=>x.id==='bat');assert.equal(a.mood,'excited');assert.equal(a.db,-58);assert.equal(a.hz,700*rate/FFT_SIZE);
  b[700]=-Infinity;const silent=zooReadings(b,rate,{bat:'excited'}).find(x=>x.id==='bat');assert.equal(silent.hz,null);assert.equal(silent.mood,'sleeping');
});


test('adaptive LED grid is bounded and divides canonical waterfall at every width',()=>{
  assert.deepEqual([180,260,419,420,599,600,1000].map(ledColumnsForWidth),[48,64,64,72,72,96,96]);
  for(const n of LED_DENSITIES)assert.equal(HISTORY_COLUMNS%n,0);
  assert.throws(()=>groupBuckets(new Float32Array(5),3),/divide/);
});
test('higher density separates tones formerly merged and is aligned to waterfall max bins',()=>{
  const b=new Float32Array(FFT_SIZE/2).fill(-Infinity),h=b.slice();
  // These two FFT bins fall in one 48-band bucket but separate 96-band buckets.
  const k1=Math.round(18000*FFT_SIZE/rate),k2=Math.round(19000*FFT_SIZE/rate);
  // Search for a representative pair within the same old band, across a new boundary.
  let pair;
  for(let k=k1;k<k2&&!pair;k++)for(let j=k+1;j<=k2;j++){
    const a=logPosition(k*rate/FFT_SIZE,rate/2),z=logPosition(j*rate/FFT_SIZE,rate/2);
    if(Math.floor(a*48)===Math.floor(z*48)&&Math.floor(a*96)!==Math.floor(z*96)){pair=[k,j];break;}
  }
  assert.ok(pair);b[pair[0]]=-50;b[pair[1]]=-65;h.set(b);h[pair[1]]=-35;
  const canonical=logBuckets(b,rate),coarse=ledBands(b,h,rate,48,canonical),fine=ledBands(b,h,rate,96,canonical);
  assert.equal(coarse.filter(x=>x.level>0).length,1);assert.equal(fine.filter(x=>x.level>0).length,2);
  for(const n of LED_DENSITIES){const led=ledBands(b,h,rate,n,canonical);assert.deepEqual(led.map(x=>x.level),Array.from(groupBuckets(canonical,n),v=>ledCount(v)));assert.equal(Math.max(...led.map(x=>x.peak)),ledCount(-35));}
});
test('no-data buckets containing real FFT bin centers do not borrow neighboring signal',()=>{
  const b=new Float32Array(FFT_SIZE/2).fill(-Infinity);b[3000]=-40;
  const coarse=logBuckets(b,rate,48);assert.equal(coarse.filter(Number.isFinite).length,1);
  const high=logBuckets(b,rate);assert.equal(high.filter(Number.isFinite).length,1);
});
test('waterfall retains actual time gaps and chooses nearest snapshot',()=>{
  const a=[1],b=[2],c=[3],d=[4];const rows=historyRows([{t:10,db:a},{t:1000,db:b},{t:1040,db:c},{t:1290,db:d}],12,100);
  assert.equal(rows[0],d);assert.equal(rows[3],b);assert.equal(rows[1],null);assert.equal(rows[2],c);assert.equal(rows.filter(Boolean).length,3);
  assert.ok(historyRows([]).every(x=>x===null));
});


test('small foreground timing jitter does not create missing rows; genuine gaps remain',()=>{
  const frames=Array.from({length:110},(_,i)=>({t:i*116.7,db:[i]}));
  assert.ok(historyRows(frames).every(Boolean));
  const rows=historyRows([{t:0,db:[1]},{t:100,db:[2]},{t:600,db:[3]}],7);
  assert.deepEqual(rows,[[3],null,null,null,null,[2],[1]]);
  assert.equal(nextSampleDeadline(1000,-Infinity),1100);
  assert.equal(nextSampleDeadline(1117,1100),1200);
  assert.equal(nextSampleDeadline(1750,1200),1800);
});
test('instrument fullscreen contains both charts and controls; auxiliary panels default collapsed',()=>{
  const html=readFileSync(new URL('../public/whisper/index.html',import.meta.url),'utf8');
  const shell=html.slice(html.indexOf('id="instrument-shell"'),html.indexOf('id="atlas-panel"'));
  for(const id of ['scan-toggle','focus-toggle','spectrum','waterfall'])assert.ok(shell.includes(`id="${id}"`));
  for(const id of ['atlas-panel','profile-panel','diagnostics-panel'])assert.match(html,new RegExp(`<details id="${id}" class="[^"]+">`));
});


test('all Audio Lab assets use the current service worker build',()=>{
  const dir=new URL('../public/whisper/',import.meta.url),read=f=>readFileSync(new URL(f,dir),'utf8');
  for(const file of ['index.html','audio-lab.mjs','audio-lab-core.mjs','audio-lab-capture.mjs','audio-lab-zoo.mjs','audio-lab-profile.mjs','audio-lab-sprites.mjs']){
    for(const [,build] of read(file).matchAll(/\?build=(audio\d+)/g))assert.equal(build,'audio021',file);
  }
  assert.doesNotMatch(read('audio-lab.css'),/\.heat-legend i\{|\.legend i:not\(\.hold\)/);
});
