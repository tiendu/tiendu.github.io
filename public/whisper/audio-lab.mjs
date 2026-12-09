import {PassiveProfile,PROFILE_BANDS,localProfileStorage} from './audio-lab-profile.mjs?build=audio021';
import {VERSION,FFT_SIZE,MIN_HZ,FLOOR,HISTORY_COLUMNS,HISTORY_LENGTH,INTERVAL_MS,SPECIES,clamp,nyquist,logPosition,formatHz,rmsDb,strongestBin,logBuckets,updatePeakHold,pushHistory,jsonBins,LED_ROWS,ledColumnsForWidth,historyRows,nextSampleDeadline,ledBands,ledCellColor,DISPLAY_CEILING,colorCss,waterfallColor} from './audio-lab-core.mjs?build=audio021';
import {PassiveCapture} from './audio-lab-capture.mjs?build=audio021';
import {zooReadings,spritePath,MASCOT,mascotMood,mascotMessage} from './audio-lab-zoo.mjs?build=audio021';
const $=id=>document.getElementById(id);
const charts=[$('spectrum'),$('waterfall'),$('waveform')],toggle=$('scan-toggle'),resumeButton=$('resume-audio');
const colors={bg:'#0c110e',grid:'#29382e',muted:'#a0b1a3',live:'#b7e49b',hold:'#658cff'};
let capture=null,phase='idle',rate=null,settings={},bins=null,hold=null,wave=null,history=[],peak=null,level=-Infinity,raf=0,timer=0,scheduleGeneration=0,visibilityRefresh=null,manualResume=null,nextSample=-Infinity,started=null,ended=null,stopReason=null,frames=0,updatePending=false;
const svgNS='http://www.w3.org/2000/svg';
const atlasRows=[];let mascotRow=null,zooMoods={},profile=null;
const profileCells=[];
function element(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}
function sprite(animal){const svg=document.createElementNS(svgNS,'svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('shape-rendering','crispEdges');const path=document.createElementNS(svgNS,'path');path.setAttribute('fill','currentColor');path.setAttribute('d',spritePath(animal));svg.append(path);return {svg,path};}
function initAtlas(){for(const a of SPECIES){const row=element('div','animal'),identity=element('div','animal-id'),labels=element('div','animal-name',a.name),art=sprite(a),bubble=element('span','animal-bubble','Zz'),frequency=element('span','animal-peak-frequency','—'),peakDb=element('span','animal-peak-db','—'),readout=element('div','animal-peak');readout.append(frequency,peakDb);bubble.setAttribute('aria-hidden','true');labels.append(element('span','animal-range',`${formatHz(a.lo)}–${formatHz(a.hi)}`));identity.append(art.svg,labels);row.dataset.species=a.id;row.append(bubble,identity,readout);$('species').append(row);atlasRows.push({a,row,path:art.path,bubble,frequency,peakDb});}const art=sprite(MASCOT),copy=element('div','mascot-copy'),message=element('span','mascot-message','Just drifting...');copy.append(element('strong','','WHISPER / THE SILENT OBSERVER'),message);const row=$('mascot');row.append(art.svg,copy);mascotRow={row,path:art.path,message};}
function dbText(value){return Number.isFinite(value)?`${value.toFixed(1)} dBFS`:'—';}
function updateAtlas(){
  const readings=zooReadings(bins,rate,zooMoods),reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches??false;
  for(let i=0;i<atlasRows.length;i++){const {a,row,path,bubble,frequency,peakDb}=atlasRows[i],{mood,hz,db}=readings[i];const active=mood!=='sleeping'&&hz!==null;const frequencyText=active?formatHz(hz):'—',levelText=active?dbText(db):'—';if(frequency.textContent!==frequencyText)frequency.textContent=frequencyText;if(peakDb.textContent!==levelText)peakDb.textContent=levelText;zooMoods[a.id]=mood;row.dataset.mood=mood;row.dataset.match=String(mood!=='sleeping');bubble.textContent=mood==='sleeping'?'Zz':mood==='curious'?'?':'!';path.setAttribute('d',spritePath(a,mood,frames,reduced));row.setAttribute('aria-label',`${a.name}, ${formatHz(a.lo)} to ${formatHz(a.hi)}, ${mood} (illustrative digital level), ${active?`strongest captured bin ${frequencyText}, ${levelText}`:'no active peak'}`);}
  const mood=mascotMood(level);mascotRow.row.dataset.mood=mood;mascotRow.path.setAttribute('d',spritePath(MASCOT,mood,frames,reduced));mascotRow.message.textContent=mascotMessage(mood,frames);
}
function updateLimit(){const limit=nyquist(rate);$('limit-copy').textContent=rate?`Browser analysis: ${formatHz(rate)} sample rate → ${formatHz(limit)} theoretical digital ceiling (Nyquist).`:'At 48 kHz, the theoretical digital ceiling is 24 kHz. Start a scan to see your device’s analysis limit.';
}
function initProfile(){for(let i=0;i<PROFILE_BANDS;i++){const cell=element('span','profile-cell');cell.dataset.observed='false';$('profile-bands').append(cell);profileCells.push(cell);}}
function renderProfile(){
  updateLimit();
  const data=profile?.summary(),n=data?.observedBands??0;
  $('profile-range').textContent=n?`${formatHz(data.lowestObservedHz)} – ${formatHz(data.highestObservedHz)}`:'No repeated peaks yet';
  $('profile-count').textContent=data?`${n}/${PROFILE_BANDS} bands · ${data.storage}`:'Start SCAN to build a profile.';
  $('profile-axis-max').textContent=formatHz(nyquist(rate));
  for(let i=0;i<profileCells.length;i++){const b=data?.bands[i],cell=profileCells[i];const observed=String(!!b?.observed),title=b?`${formatHz(b.loHz)} – ${formatHz(b.hiHz)}: ${b.observed?'peak observed':'unverified'}`:'Unverified';if(cell.dataset.observed!==observed)cell.dataset.observed=observed;if(cell.dataset.description!==title){cell.dataset.description=title;cell.setAttribute('title',title);}}
}
function prepare(canvas){const rect=canvas.getBoundingClientRect(),w=Math.max(1,Math.round(rect.width>2?rect.width-2:640)),h=Math.max(1,Math.round(rect.height>2?rect.height-2:95)),dpr=Math.min(devicePixelRatio||1,2),pw=Math.round(w*dpr),ph=Math.round(h*dpr);if(canvas.width!==pw||canvas.height!==ph){canvas.width=pw;canvas.height=ph;}const c=canvas.getContext('2d');c.setTransform(pw/w,0,0,ph/h,0,0);c.fillStyle=colors.bg;c.fillRect(0,0,w,h);c.font='10px ui-monospace, monospace';c.textBaseline='middle';return {c,w,h};}
function geometry(w,h){return {left:42,top:12,width:Math.max(1,w-53),height:Math.max(1,h-34)};}
const ticks=[10,20,50,100,200,500,1000,2000,5000,10000,20000,40000,80000,160000];
function axis(c,g,max,grid=true){let last=-Infinity;for(const f of ticks){if(f>max)break;const x=g.left+g.width*logPosition(f,max);if(grid){c.strokeStyle=colors.grid;c.beginPath();c.moveTo(x,g.top);c.lineTo(x,g.top+g.height);c.stroke();}if(x-last>34&&x<g.left+g.width-29){c.fillStyle=colors.muted;c.textAlign='left';c.fillText(f>=1000?`${f/1000}k`:String(f),x,g.top+g.height+12);last=x;}}c.fillStyle=colors.muted;c.textAlign='right';c.fillText(formatHz(max),g.left+g.width,g.top+g.height+12);}
function placeholder(c,g,text){c.fillStyle=colors.muted;c.textAlign='center';c.fillText(text,g.left+g.width/2,g.top+g.height/2);}
function drawSpectrum(){
  const {c,w,h}=prepare(charts[0]),g=geometry(w,h),max=nyquist(rate)??24000;
  c.fillStyle='#060a09';c.fillRect(g.left,g.top,g.width,g.height);
  const columns=ledColumnsForWidth(g.width),liveBuckets=history.at(-1)?.db;
  const bands=ledBands(bins,hold,rate,columns,liveBuckets),dx=g.width/columns,dy=g.height/LED_ROWS;
  $('spectrum-density').textContent=String(columns);
  const gapX=Math.min(1.6,dx*.22),gapY=Math.min(2,dy*.23);
  for(let i=0;i<columns;i++)for(let j=0;j<LED_ROWS;j++){
    const x=g.left+i*dx+gapX/2,y=g.top+g.height-(j+1)*dy+gapY/2;
    const lit=j<(bands[i]?.level??0);
    c.fillStyle=lit?ledCellColor(j,bands[i]):'#16201e';
    // No per-cell glow: dense grids stay crisp and cheaper to paint.
    c.shadowBlur=0;
    c.fillRect(x,y,dx-gapX,dy-gapY);
  }
  c.shadowBlur=0;
  for(let i=0;i<bands.length;i++)if(bands[i].peak>0){
    const x=g.left+i*dx+gapX/2,y=g.top+g.height-bands[i].peak*dy+gapY/2;
    c.fillStyle=colors.hold;c.shadowColor=colors.hold;c.shadowBlur=5;c.fillRect(x,y,dx-gapX,Math.min(3,dy-gapY));
  }
  c.shadowBlur=0;c.fillStyle=colors.muted;c.textAlign='right';
  for(const d of [DISPLAY_CEILING,-50,-70,-90,FLOOR])c.fillText(String(d),g.left-5,g.top+g.height*((DISPLAY_CEILING-d)/(DISPLAY_CEILING-FLOOR)));
  // Frequency labels without grid lines crossing the LED matrix.
  axis(c,g,max,false);
  if(!bands.length)placeholder(c,g,'MIC OFF / NO DATA');
}
const heatCanvas=document.createElement('canvas');heatCanvas.width=HISTORY_COLUMNS;heatCanvas.height=HISTORY_LENGTH;const heatCtx=heatCanvas.getContext('2d');
// Build the shared legend from the same lookup as both charts, once.
function initIntensityScale(){
  const scale=$('intensity-scale'),count=DISPLAY_CEILING-FLOOR+1;
  scale.setAttribute('viewBox',`0 0 ${count} 8`);
  for(let i=0;i<count;i++){
    const cell=document.createElementNS(svgNS,'rect');
    cell.setAttribute('x',String(i));cell.setAttribute('y','0');
    cell.setAttribute('width','1');cell.setAttribute('height','8');
    cell.setAttribute('fill',colorCss(FLOOR+i));scale.append(cell);
  }
}
function drawWaterfall(){
  const {c,w,h}=prepare(charts[1]),g=geometry(w,h),max=nyquist(rate)??24000;
  axis(c,g,max,false);
  if(!history.length){placeholder(c,g,'NO SPECTRAL HISTORY');return;}
  const image=heatCtx.createImageData(HISTORY_COLUMNS,HISTORY_LENGTH),rows=historyRows(history);
  for(let y=0;y<HISTORY_LENGTH;y++){
    const row=rows[y];
    for(let x=0;x<HISTORY_COLUMNS;x++){
      const rgb=waterfallColor(row,x),at=4*(y*HISTORY_COLUMNS+x);
      image.data[at]=rgb[0];image.data[at+1]=rgb[1];image.data[at+2]=rgb[2];image.data[at+3]=255;
    }
  }
  heatCtx.putImageData(image,0,0);c.imageSmoothingEnabled=false;c.drawImage(heatCanvas,g.left,g.top,g.width,g.height);
  c.fillStyle=colors.muted;c.textAlign='right';
  for(const sec of [0,3,6,9,12])c.fillText(sec?`-${sec}s`:'NOW',g.left-5,g.top+Math.min(g.height-5,Math.max(5,g.height*sec/12)));
}
function drawWaveform(){const {c,w,h}=prepare(charts[2]),g=geometry(w,h);c.strokeStyle=colors.grid;for(const v of [1,0,-1]){const y=g.top+(1-v)*g.height/2;c.beginPath();c.moveTo(g.left,y);c.lineTo(g.left+g.width,y);c.stroke();c.fillStyle=colors.muted;c.textAlign='right';c.fillText(String(v),g.left-5,y);}c.fillStyle=colors.muted;c.textAlign='left';c.fillText('-20 ms',g.left,g.top+g.height+12);c.textAlign='right';c.fillText('0',g.left+g.width,g.top+g.height+12);if(!wave){placeholder(c,g,'NO WAVEFORM');return;}c.strokeStyle=colors.live;c.beginPath();for(let i=0;i<wave.length;i++){const x=g.left+g.width*i/(wave.length-1),y=g.top+(1-clamp(wave[i],-1,1))*g.height/2;if(i)c.lineTo(x,y);else c.moveTo(x,y);}c.stroke();}
const shell=$('instrument-shell'),focusToggle=$('focus-toggle'),atlasPanel=$('atlas-panel'),profilePanel=$('profile-panel'),diagnosticsPanel=$('diagnostics-panel');
let focusMode=false,nativeFocus=false,focusRequest=0;
function auxiliaryVisible(panel){return !focusMode&&panel.open;}
function renderCharts(){if(document.hidden)return;drawSpectrum();drawWaterfall();if(auxiliaryVisible(diagnosticsPanel))drawWaveform();}
function render(){if(document.hidden)return;renderCharts();if(auxiliaryVisible(atlasPanel))updateAtlas();if(auxiliaryVisible(profilePanel))renderProfile();$('peak').textContent=peak?formatHz(peak.hz):'—';$('level').textContent=dbText(level);$('rate').textContent=formatHz(rate);$('ceiling').textContent=formatHz(nyquist(rate));$('save-png').disabled=!frames;$('export-json').disabled=!rate;}
function diagnostics(){return {version:VERSION,phase,started,ended,stopReason,frames,sampleRate:rate,nyquistHz:nyquist(rate),fftSize:FFT_SIZE,binSpacingHz:rate?rate/FFT_SIZE:null,settings:{sampleRate:settings.sampleRate??null,channelCount:settings.channelCount??null,echoCancellation:settings.echoCancellation??null,noiseSuppression:settings.noiseSuppression??null,autoGainControl:settings.autoGainControl??null},display:{minHz:MIN_HZ,floorDbFS:FLOOR,ceilingDbFS:DISPLAY_CEILING,historyDisplayFadeMax:0,colorScale:'shared fixed 1 dB palette',ledColumns:Number($('spectrum-density').textContent),historyColumns:HISTORY_COLUMNS,historyRows:HISTORY_LENGTH,historyTimeAxis:'100 ms elapsed rows; nearest actual snapshot within 75 ms; longer gaps unmeasured',nominalIntervalMs:INTERVAL_MS},peak,levelDbFS:Number.isFinite(level)?level:null,historyFrames:history.length,microphoneProfile:profile?.summary()??null,privacy:'No raw audio recorded or exported. No acoustic playback.'};}
function updateDiagnostics(force=false){if(force||(!document.hidden&&auxiliaryVisible(diagnosticsPanel)))$('diagnostics').textContent=JSON.stringify(diagnostics(),null,2);}
function status(text){const node=$('status');if(node.textContent!==text)node.textContent=text;}
function setPhase(p){phase=p;const busy=p==='live'||p==='starting';toggle.setAttribute('aria-pressed',String(busy));toggle.textContent=busy?'STOP ■':'SCAN ▶';toggle.disabled=updatePending;resumeButton.hidden=true;}
function cancelTick(){scheduleGeneration++;if(raf)cancelAnimationFrame(raf);if(timer)clearTimeout(timer);raf=0;timer=0;}
function stop(reason='Stopped by user.'){if(!capture&&phase!=='starting'&&phase!=='live')return;const old=capture;capture=null;old?.close();profile?.save(performance.now());cancelTick();visibilityRefresh=null;manualResume=null;ended=new Date().toISOString();stopReason=reason;setPhase('stopped');status(`STOPPED — ${reason}${frames?' Last charts frozen.':''}`);updateDiagnostics(true);}
function reset(){zooMoods={};profile=null;rate=null;settings={};bins=null;hold=null;wave=null;history=[];peak=null;level=-Infinity;frames=0;nextSample=-Infinity;started=null;ended=null;stopReason=null;render();updateDiagnostics();}
async function start(){if(updatePending||capture)return;reset();setPhase('starting');status('STARTING — Waiting for microphone permission.');const session=new PassiveCapture({onEnded:reason=>{if(capture===session)stop(reason);}});capture=session;try{await session.start();if(capture!==session){session.close();return;}rate=session.context.sampleRate;settings=session.settings;profile=new PassiveProfile(rate,settings,localProfileStorage());const analyser=session.analyser;const time=new Float32Array(analyser.fftSize);bins=new Float32Array(analyser.frequencyBinCount).fill(-Infinity);hold=new Float32Array(bins.length).fill(-Infinity);started=new Date().toISOString();const t0=performance.now();setPhase('live');status('LIVE — Listening. STOP releases the mic.');render();updateDiagnostics();
    const schedule=()=>{const generation=++scheduleGeneration;const run=now=>{if(generation!==scheduleGeneration||capture!==session||phase!=='live')return;raf=0;timer=0;tick(now);};if(document.hidden)timer=setTimeout(()=>run(performance.now()),250);else raf=requestAnimationFrame(run);};
    // Retry only while visible. A user gesture can retry even if an earlier resume promise hangs.
    let attempts=0,lastAttempt=-Infinity;
    const recover=(now,manual=false)=>{
      if(capture!==session||phase!=='live'||document.hidden||session.context.state==='closed'||session.track.readyState==='ended')return;
      if(session.context.state==='running')return;
      if(!manual&&(attempts>=3||now-lastAttempt<2000))return;
      attempts++;lastAttempt=now;
      try{Promise.resolve(session.context.resume()).catch(()=>{});}catch{}
    };
    const tick=now=>{
      if(capture!==session||phase!=='live')return;
      try{
        if(session.track.readyState==='ended'||session.context.state==='closed'){stop('Microphone disconnected.');return;}
        if(session.track.muted||session.context.state!=='running'){
          profile?.interrupt();
          const interrupted=session.context.state!=='running';
          status(interrupted?'PAUSED — Audio interrupted. Resume or STOP.':'PAUSED — Mic muted by browser. If it stays muted, STOP and SCAN.');
          resumeButton.hidden=!!document.hidden||!interrupted;recover(now);schedule();return;
        }
        attempts=0;lastAttempt=-Infinity;resumeButton.hidden=true;
        status('LIVE — Listening. STOP releases the mic.');
        if(now>=nextSample){nextSample=nextSampleDeadline(now,nextSample);analyser.getFloatFrequencyData(bins);profile?.observe(bins,now);analyser.getFloatTimeDomainData(time);updatePeakHold(hold,bins);level=rmsDb(time);peak=strongestBin(bins,rate);wave=time.slice(-Math.max(2,Math.round(rate*.02)));pushHistory(history,{t:Math.round(now-t0),db:logBuckets(bins,rate)});frames++;render();if(frames%10===1)updateDiagnostics();}
        schedule();
      }catch(e){stop(`Analysis failed: ${e.message}`);}
    };
    manualResume=()=>{if(capture!==session||phase!=='live')return;recover(performance.now(),true);};
    visibilityRefresh=()=>{cancelTick();if(!document.hidden){attempts=0;lastAttempt=-Infinity;recover(performance.now());render();updateDiagnostics();}schedule();};
    schedule();}catch(e){session.close();if(capture!==session)return;stop(e.name==='NotAllowedError'?'Microphone permission was denied.':e.message||'Microphone unavailable.');}}
function download(blob,name){const url=URL.createObjectURL(blob),a=element('a');a.href=url;a.download=`whisper-${name}`;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
function exportJSON(){if(!rate)return;const data={...diagnostics(),lastSpectrumDbFS:jsonBins(bins),peakHoldDbFS:jsonBins(hold),history:{axis:'log-frequency max bins (nearest FFT bin only for buckets with no FFT bin centers)',minHz:MIN_HZ,maxHz:rate/2,columns:HISTORY_COLUMNS,frames:history.map(row=>({elapsedMs:row.t,dbFS:jsonBins(row.db)}))}};download(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),`audio-lab-${Date.now()}.json`);}
function exportPNG(){if(!frames)return;drawWaveform();const out=document.createElement('canvas');out.width=1000;const width=960,heights=charts.map(c=>Math.round(width*c.height/c.width));out.height=130+heights.reduce((a,b)=>a+b,0)+charts.length*36;const c=out.getContext('2d');c.fillStyle=colors.bg;c.fillRect(0,0,out.width,out.height);c.fillStyle=colors.live;c.font='bold 26px monospace';c.fillText('WHISPER / AUDIO LAB',20,37);c.font='15px monospace';c.fillStyle=colors.muted;c.fillText(`${formatHz(rate)} sample rate / ${formatHz(rate/2)} digital ceiling / uncalibrated`,20,65);c.fillText(`${phase.toUpperCase()} / ${started??''} / ${frames} frames`,20,88);c.fillText('LED bands + session peak / recent history / normalized waveform',20,111);let y=130;charts.forEach((canvas,i)=>{c.fillStyle=colors.muted;c.font='15px monospace';c.fillText(['SPECTRUM (dBFS)','SPECTROGRAM (dBFS)','WAVEFORM (normalized)'][i],20,y+15);c.drawImage(canvas,20,y+22,width,heights[i]);y+=heights[i]+36;});out.toBlob(blob=>{if(blob)download(blob,`audio-lab-${Date.now()}.png`);},'image/png');}
toggle.addEventListener('click',()=>{if(capture)stop();else start();});resumeButton.addEventListener('click',()=>manualResume?.());$('export-json').addEventListener('click',exportJSON);$('save-png').addEventListener('click',exportPNG);
// Visibility changes only switch scheduling; they never stop or reacquire the mic.
document.addEventListener('visibilitychange',()=>visibilityRefresh?.());window.addEventListener('pagehide',()=>stop('Page closed.'));navigator.mediaDevices?.addEventListener?.('devicechange',()=>{if(capture)stop('Audio device changed.');});
// Fullscreen is a view change only. CSS immersion works without the native API.
function setFocusMode(value){
  focusMode=value;shell.dataset.focus=String(value);
  for(const sibling of shell.parentElement?.children??[])if(sibling!==shell)sibling.inert=value;focusToggle.setAttribute('aria-pressed',String(value));
  const label=value?'Exit instrument fullscreen':'Enter instrument fullscreen';
  focusToggle.setAttribute('aria-label',label);focusToggle.setAttribute('title',label);focusToggle.textContent=value?'×':'⛶';
  render();updateDiagnostics();
}
async function toggleFocus(){
  const token=++focusRequest;
  if(focusMode){
    setFocusMode(false);
    if(document.fullscreenElement===shell)try{await document.exitFullscreen?.();}catch{setFocusMode(true);}
    return;
  }
  setFocusMode(true);
  if(typeof shell.requestFullscreen==='function'&&document.fullscreenEnabled!==false){
    try{await shell.requestFullscreen();if(token!==focusRequest||!focusMode){if(document.fullscreenElement===shell)await document.exitFullscreen?.();}else nativeFocus=document.fullscreenElement===shell;}catch{/* CSS immersive fallback remains active. */}
  }
}
focusToggle.addEventListener('click',toggleFocus);
document.addEventListener('fullscreenchange',()=>{
  if(document.fullscreenElement===shell){nativeFocus=true;if(!focusMode)Promise.resolve(document.exitFullscreen?.()).catch(()=>{});}
  else if(nativeFocus){nativeFocus=false;focusRequest++;setFocusMode(false);}
});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&focusMode&&!document.fullscreenElement){focusRequest++;setFocusMode(false);}});
atlasPanel.addEventListener('toggle',()=>{if(auxiliaryVisible(atlasPanel))updateAtlas();});
profilePanel.addEventListener('toggle',()=>{if(auxiliaryVisible(profilePanel))renderProfile();});
diagnosticsPanel.addEventListener('toggle',()=>{if(auxiliaryVisible(diagnosticsPanel)){drawWaveform();updateDiagnostics();}});
initAtlas();initProfile();initIntensityScale();render();updateDiagnostics(true);
if('ResizeObserver' in window){const resize=new ResizeObserver(renderCharts);charts.forEach(c=>resize.observe(c));}else window.addEventListener('resize',renderCharts);
if('serviceWorker' in navigator){let controlled=!!navigator.serviceWorker.controller;navigator.serviceWorker.addEventListener('controllerchange',()=>{if(controlled){updatePending=true;stop('App update ready.');toggle.disabled=true;status('UPDATE READY — Reload to use the new version.');}controlled=true;});navigator.serviceWorker.register('./sw.js').then(r=>{r.update().catch(()=>{});return navigator.serviceWorker.ready;}).then(()=>{$('offline').textContent='Offline cache ready · no audio uploaded.';}).catch(()=>{$('offline').textContent='Offline cache unavailable · no audio uploaded.';});}
