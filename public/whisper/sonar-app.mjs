import {SonarSession} from './sonar-audio.mjs';
import {VERSION,MAX_RANGE} from './sonar.mjs';

const $=id=>document.getElementById(id), canvas=$('sketch'), ctx=canvas.getContext('2d');
const button=$('scan-toggle'), gain=.005, limitMs=45000;
let run=null, history=[], profile=null, last=null, status='Idle', settings=null;
function setStatus(title,subtitle){status=title;$('status-title').textContent=title;$('status-sub').textContent=subtitle;}
function updateButton(){button.textContent=run?'STOP':'SCAN';button.dataset.scanning=String(!!run);button.setAttribute('aria-pressed',String(!!run));}
function logData(){return {version:VERSION,mode:'range-only',exportedAt:new Date().toISOString(),gain,status,settings,attempts:history,profile,echoes:last?.echoes||[],minimumRange:last?.minimum??null,resolution:last?.resolution??null,qualification:'Single-channel excess-path range only; no measured bearing, absolute range, SPL or inaudibility guarantee. No raw PCM.'};}
function showDiagnostics(){ $('diag').textContent=JSON.stringify(logData(),null,2); }
function draw(){
  const w=canvas.width,h=canvas.height,cx=w/2,cy=h/2,scale=Math.min(w,h)*.44/MAX_RANGE;
  ctx.fillStyle='#041018';ctx.fillRect(0,0,w,h);ctx.lineWidth=1.5;
  ctx.font='20px system-ui';ctx.textAlign='center';
  for(let r=.5;r<=MAX_RANGE;r+=.5){ctx.strokeStyle='#244553';ctx.beginPath();ctx.arc(cx,cy,r*scale,0,Math.PI*2);ctx.stroke();ctx.fillStyle='#86a9b7';ctx.fillText(`${r.toFixed(1)} m`,cx,cy-r*scale+24);}
  // Full rings: no angular observation is available. Never attach bearing to heading.
  if(profile&&last){
    // Near-field ambiguity is visible, not counted as a detected object.
    ctx.strokeStyle='#53626a';ctx.setLineDash([5,7]);ctx.beginPath();ctx.arc(cx,cy,last.minimum*scale,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);
    for(const p of last.echoes||[]){
      const r=p.r;
      const strength=Math.min(1,Math.max(0,(20*Math.log10(p.a)+32)/30))*p.s;
      const n=Math.max(20,Math.round(2*Math.PI*r*scale/12));
      for(let i=0;i<n;i++){
        const angle=i/n*Math.PI*2,rr=r*scale;
        ctx.fillStyle=`rgba(122,255,200,${.12+.75*strength})`;ctx.beginPath();ctx.arc(cx+rr*Math.cos(angle),cy+rr*Math.sin(angle),2+3*strength,0,Math.PI*2);ctx.fill();
      }
    }
  }
  ctx.fillStyle='#39d0ff';ctx.beginPath();ctx.arc(cx,cy,6,0,Math.PI*2);ctx.fill();ctx.fillStyle='#86a9b7';ctx.fillText('RANGE ONLY · NO BEARING',cx,h-22);
}
function metrics(band=null){
  $('metric-band').textContent=band?`${band[0]/1000}–${band[1]/1000} kHz`:'—';
  $('metric-frames').textContent=String(history.reduce((n,a)=>n+(a.stats?.stableFrames||0),0));
  const echoes=last?.echoes||[];const strongest=echoes.reduce((a,b)=>!a||b.a>a.a?b:a,null);
  $('metric-echo').textContent=strongest?`~${strongest.r.toFixed(2)} m`:'—';
}
function stop(reason='Sketch frozen. Microphone released.'){const current=run;run=null;if(current){clearTimeout(current.timer);current.session.close(reason);}updateButton();setStatus('Stopped',reason);showDiagnostics();}
function appendAttempts(result){for(const a of result.attempts||[])history.push({at:new Date().toISOString(),...a});history=history.slice(-24);}
async function start(){
  if(run)return;
  if(document.hidden)return;
  history=[];profile=null;last=null;settings=null;draw();metrics();
  const session=new SonarSession(progress=>{if(run?.session===session)$('status-sub').textContent=`Collecting contiguous audio: ${Math.round(progress*100)}% of current probe.`;});
  const current={session,timer:null};run=current;updateButton();setStatus('Calibrating','Opening microphone. Stop at any audible sound or discomfort.');
  current.timer=setTimeout(()=>{if(run===current)stop('45-second scan limit reached. Sketch frozen.');},limitMs);
  try{
    await session.open();if(run!==current)return;settings=session.settings;
    let band=null;
    while(run===current){
      const result=await session.scan(gain,band,candidate=>{if(run===current){metrics(candidate);setStatus(band?'Scanning':'Calibrating',`Testing ${candidate[0]/1000}–${candidate[1]/1000} kHz at fixed 0.5% gain.`);}});
      if(run!==current)return;
      appendAttempts(result);if(result.ok&&history.length){Object.assign(history.at(-1),{profile:result.profile,echoes:result.echoes,minimum:result.minimum,resolution:result.resolution});}showDiagnostics();
      if(!result.ok){stop(result.reason+' Export diagnostics for per-band results.');return;}
      band=result.stats.band;last=result;profile=result.profile; // latest stable measurement, not a fictitious world map
      draw();metrics(band);setStatus('Scanning',`Reference locked · ${result.stats.stableFrames}/${result.stats.frames} stable frames. ${result.echoes.length} separated echo candidate(s). Range only.`);showDiagnostics();
    }
  }catch(e){if(run===current){settings=session.settings||settings;history.push({at:new Date().toISOString(),ok:false,reason:e.message});stop(e.message||'Scan failed.');}}
}
function download(url,name){const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();}
$('save-png').addEventListener('click',()=>download(canvas.toDataURL('image/png'),'whisper-echo-sketch.png'));
$('export-json').addEventListener('click',()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(logData(),null,2)],{type:'application/json'}));download(url,'whisper-sonar.json');setTimeout(()=>URL.revokeObjectURL(url),1000);});
button.addEventListener('click',()=>run?stop():void start());
document.addEventListener('visibilitychange',()=>{if(document.hidden&&run)stop('Page hidden. Scan stopped.');});
window.addEventListener('pagehide',()=>{if(run)stop('Page closed. Scan stopped.');});
// Scope cache management to Whisper; never unregister other apps on this origin.
if('serviceWorker' in navigator){navigator.serviceWorker.register('./sw.js',{scope:'./'}).then(r=>r.update()).catch(()=>{});}
draw();metrics();updateButton();showDiagnostics();
