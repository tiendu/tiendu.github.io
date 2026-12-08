import {VERSION,stations,backproject,MAX_RANGE,MIN_RANGE} from './sonar.mjs';
import {SonarSession} from './sonar-audio.mjs';
const $=id=>document.getElementById(id);
const canvas=$('painting'), ctx=canvas.getContext('2d');
const W=canvas.width,H=canvas.height;
let mode='stationary',session=null,measurements=[],attempts=[],map=null,last=null,previous=null,lockedGain=null,lockedBand=null,lockedRate=null;
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const fmtBand=b=>`${(b[0]/1000).toFixed(2)}–${(b[1]/1000).toFixed(2)} kHz`;
const spacing=()=>Number($('spacing').value);
const status=s=>{$('status').textContent=s;};
// Deterministic stippling: no random phantom detections or fake scan data.
function rand(i) {let x=Math.imul(i+1,0x9e3779b1);x^=x>>>16;x=Math.imul(x,0x21f0aaad);x^=x>>>15;return (x>>>0)/4294967296;}
function text(c,s,x,y,color='#96aaa1',size=13,align='left') {c.font=`${size}px ui-monospace,monospace`;c.fillStyle=color;c.textAlign=align;c.fillText(s,x,y);}
function background() {ctx.fillStyle='#101b18';ctx.fillRect(0,0,W,H);}
function dot(x,y,r,alpha,color='158,224,186') {ctx.beginPath();ctx.fillStyle=`rgba(${color},${clamp(alpha,0,1)})`;ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();}
function drawRadial() {
  const x=W/2,y=H/2,scale=(H/2-36)/MAX_RANGE;
  ctx.strokeStyle='#2a4239';ctx.lineWidth=1;
  for(const r of [.5,1,1.5,2]) {ctx.beginPath();ctx.arc(x,y,r*scale,0,Math.PI*2);ctx.stroke();text(ctx,`${r} m`,x+7,y-r*scale+14);}
  ctx.setLineDash([3,6]);ctx.beginPath();ctx.moveTo(x,y-2*scale);ctx.lineTo(x,y+2*scale);ctx.moveTo(x-2*scale,y);ctx.lineTo(x+2*scale,y);ctx.stroke();ctx.setLineDash([]);
  if(last?.ok) {
    for(let k=0;k<last.profile.length;k++) {
      const p=last.profile[k]; if(p.a<.012 || p.s<.6)continue;
      const power=clamp((20*Math.log10(p.a)+38)/32,0,1)*p.s;
      const count=Math.ceil(30+power*180*p.r/MAX_RANGE);
      for(let j=0;j<count;j++) {
        const seed=k*1009+j,angle=rand(seed*3)*2*Math.PI,r=(p.r+(rand(seed*3+1)-.5)*.018)*scale;
        dot(x+r*Math.cos(angle),y+r*Math.sin(angle),.6+power*1.2,.12+power*.65);
      }
    }
    if(previous?.ok&&fmtBand(previous.stats.band)===fmtBand(last.stats.band)&&previous.gain===last.gain&&previous.stats.rate===last.stats.rate) {
      for(let k=0;k<last.profile.length;k++) {
        const p=last.profile[k],q=previous.profile[k];if(p.a<.018||p.s<.6||p.a<q.a*2.5)continue;
        for(let j=0;j<55;j++){const angle=rand(k*1000+j)*2*Math.PI,r=p.r*scale;dot(x+r*Math.cos(angle),y+r*Math.sin(angle),1.2,.55,'240,188,100');}
      }
      text(ctx,'AMBER · stronger since prior scan',16,H-14,'#e5bb77',12);
    }
  }
  ctx.fillStyle='#a0dfb9';ctx.fillRect(x-5,y-5,10,10);text(ctx,'DEVICE',x,y+21,'#a0dfb9',11,'center');
  if(!last)text(ctx,'Scan to reveal echoes',x,28,'#96aaa1',14,'center');
  else if(!last.profile.some(p=>p.a>=.012&&p.s>=.6))text(ctx,'No repeatable echo above threshold',x,28,'#96aaa1',14,'center');
}
function drawMap() {
  const st=stations(spacing()),bounds=map?.bounds||{xmin:-1.15,xmax:2*spacing()+1.15,ymin:-1.15,ymax:spacing()+1.15};
  const scale=Math.min((W-64)/(bounds.xmax-bounds.xmin),(H-64)/(bounds.ymax-bounds.ymin));
  const left=(W-scale*(bounds.xmax-bounds.xmin))/2,top=(H-scale*(bounds.ymax-bounds.ymin))/2;
  const point=(x,y)=>[left+(x-bounds.xmin)*scale,top+(bounds.ymax-y)*scale];
  ctx.strokeStyle='#233a31';ctx.lineWidth=1;
  for(let x=Math.ceil(bounds.xmin/.25)*.25;x<bounds.xmax;x+=.25){const a=point(x,bounds.ymin),b=point(x,bounds.ymax);ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.stroke();}
  for(let y=Math.ceil(bounds.ymin/.25)*.25;y<bounds.ymax;y+=.25){const a=point(bounds.xmin,y),b=point(bounds.xmax,y);ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.stroke();}
  if(map)for(let j=0;j<map.h;j++)for(let i=0;i<map.w;i++){
    const k=j*map.w+i,v=map.intensity[k];if(v<=0)continue;
    const certainty=map.confidence[k]/measurements.length;
    const count=1+Math.floor(v*5);
    for(let z=0;z<count;z++){const seed=k*17+z;const [x,y]=point(bounds.xmin+(i+.2+.6*rand(seed*2))*map.cell,bounds.ymin+(j+.2+.6*rand(seed*2+1))*map.cell);dot(x,y,.7+1.7*v,.1+v*.85*certainty);}
  }
  ctx.strokeStyle='#8ba99c';ctx.setLineDash([4,4]);ctx.beginPath();st.forEach((p,i)=>{const a=point(p.x,p.y);if(i===0)ctx.moveTo(...a);else ctx.lineTo(...a);});ctx.stroke();ctx.setLineDash([]);
  st.forEach((p,i)=>{const [x,y]=point(p.x,p.y);dot(x,y,5,i<measurements.length?1:.25);text(ctx,p.name,x+8,y-8,i===measurements.length?'#e5bb77':'#96aaa1',13);});
  const [x,y]=point(bounds.xmin,bounds.ymin);ctx.strokeStyle='#a0dfb9';ctx.beginPath();ctx.moveTo(x,y+12);ctx.lineTo(x+scale*.5,y+12);ctx.stroke();text(ctx,'0.5 m',x,y+27,'#a0dfb9',12);
  if(!map)text(ctx,'Collect at least 4 non-collinear stations',W/2,23,'#96aaa1',14,'center');
  else if(!map.intensity.some(v=>v>0))text(ctx,'No consistent multi-station echo',W/2,23,'#96aaa1',14,'center');
  else text(ctx,'Shared echo evidence · not object boundaries',W/2,23,'#96aaa1',12,'center');
}
function drawRoute(){
  const c=$('route').getContext('2d');c.fillStyle='#101b18';c.fillRect(0,0,400,145);
  const st=stations(spacing());const coordinates=st.map(p=>[90+p.x/spacing()*105,108-p.y/spacing()*70]);
  c.strokeStyle='#4b695a';c.setLineDash([4,5]);c.beginPath();coordinates.forEach((a,i)=>i?c.lineTo(...a):c.moveTo(...a));c.stroke();c.setLineDash([]);
  coordinates.forEach(([x,y],i)=>{c.fillStyle=i<measurements.length?'#a0dfb9':i===measurements.length?'#e5bb77':'#395248';c.beginPath();c.arc(x,y,8,0,2*Math.PI);c.fill();text(c,st[i].name,x,y-16,'#dce9e3',15,'center');});text(c,'away from you ↑',200,18,'#96aaa1',12,'center');
}
function render(){
  background();if(mode==='stationary')drawRadial();else{drawMap();drawRoute();}
  const busy=!!session,complete=measurements.length===5;
  $('scan').disabled=busy||(mode==='mapping'&&complete);$('stop').disabled=!busy;$('clear').disabled=busy;
  $('stationary').disabled=busy;$('mapping').disabled=busy;$('spacing').disabled=busy||measurements.length>0;$('gain').disabled=busy||(mode==='mapping'&&measurements.length>0);
  $('stationary').setAttribute('aria-pressed',String(mode==='stationary'));$('mapping').setAttribute('aria-pressed',String(mode==='mapping'));
  $('map-guide').hidden=mode!=='mapping';$('progress').hidden=!busy;
  $('stage-label').textContent=mode==='stationary'?'RANGE PORTRAIT':'2D REFLECTIVITY SKETCH';
  $('stage-count').textContent=mode==='stationary'?(last?.ok?`${last.stats.stableFrames} usable frames`:'No scan yet'):`${measurements.length}/5 stations`;
  $('caption').textContent=mode==='stationary'?'Rings show half the excess echo path length, not direction. Brighter dots mean stronger repeatable reflections.':'Dotted backprojection of consistent echoes at manually measured stations. Ghosts and missed objects are possible.';
  $('scan').textContent=mode==='stationary'?'Scan':complete?'Sketch complete':`Scan station ${'ABCDE'[measurements.length]}`;
  $('instruction').textContent=complete?'Sketch complete. Save it or clear to scan again.':`Place the device at ${'ABCDE'[measurements.length]}. Keep it still during the scan.`;
  $('png').disabled=busy||!(mode==='stationary'?last?.ok:map);$('export').disabled=busy||!attempts.length;
  $('band').textContent=last?.ok?fmtBand(last.stats.band):lockedBand?fmtBand(lockedBand):'—';
  $('quality').textContent=last?.ok?`${last.stats.contrastDb.toFixed(1)} dB`:'—';
  $('resolution').textContent=last?.ok?`~${(last.resolution*100).toFixed(1)} cm`:'—';
  canvas.setAttribute('aria-label',`${mode==='stationary'?'Radial echo intensity, direction unknown':'2D estimated reflectivity'}; ${$('stage-count').textContent}`);
}
function reset(){measurements=[];attempts=[];map=null;last=null;previous=null;lockedGain=null;lockedBand=null;lockedRate=null;$('diagnostics').textContent='No diagnostics yet.';status('Ready. Use built-in speakers and microphone.');render();}
function setMode(next){if(session||next===mode)return;mode=next;reset();}
$('stationary').onclick=()=>setMode('stationary');$('mapping').onclick=()=>setMode('mapping');$('spacing').onchange=()=>{if(!measurements.length)render();};$('clear').onclick=reset;
$('scan').onclick=async()=>{
  if(session||measurements.length===5)return;
  if(document.hidden){status('Keep this tab visible.');return;}
  const active=new SonarSession(p=>{if(session===active)$('progress').value=p;});session=active;const gain=lockedGain??Number($('gain').value);
  status('Opening microphone. Keep still and use normal system volume.');$('progress').value=0;render();
  try{
    await active.open();if(session!==active)return;
    if(lockedRate!==null&&lockedRate!==active.rate)throw new Error('Sample rate changed. Clear and restart the sketch.');
    const result=await active.scan(gain,lockedBand,b=>status(`Scanning ${fmtBand(b)}. Keep still. Stop if you hear anything.`));
    if(session!==active)return;
    const entry={at:new Date().toISOString(),mode,station:mode==='mapping'?'ABCDE'[measurements.length]:null,result};attempts.push(entry);
    $('diagnostics').textContent=result.attempts.map(a=>`${a.stats?fmtBand(a.stats.band):'Probe'}: ${a.ok?'reference locked':a.reason}${a.stats?` · contrast ${a.stats.contrastDb.toFixed(1)} dB · ${a.stats.stableFrames??0}/${a.stats.frames} stable · audible-band delta ${a.stats.audibleDeltaDb.toFixed(1)} dB`:''}`).join(' | ');
    if(!result.ok){status(result.reason+' No automatic gain increase.');return;}
    if(mode==='stationary'){previous=last;last=result;status(result.profile.some(p=>p.a>=.012&&p.s>=.6)?'Scan finished. Rings show repeatable echo ranges.':'Reference locked, but no repeatable echo above threshold.');}
    else{
      lockedGain=gain;lockedBand=result.stats.band;lockedRate=active.rate;last=result;
      measurements.push({pose:stations(spacing())[measurements.length],measurement:result});map=backproject(measurements,spacing());
      status(measurements.length===5?'Five stations captured. Sketch ready.':`Station ${'ABCDE'[measurements.length-1]} captured. Move to ${'ABCDE'[measurements.length]} and scan again.`);
    }
  }catch(e){if(session===active){attempts.push({at:new Date().toISOString(),mode,error:String(e.message||e)});status(String(e.message||e));}}
  finally{active.close();if(session===active){session=null;render();}}
};
function stop(reason='Scan stopped. Microphone released.') {const active=session;if(!active)return;session=null;active.close(reason);status(reason);render();}
$('stop').onclick=()=>stop();document.addEventListener('visibilitychange',()=>{if(document.hidden)stop('Scan stopped because the tab was hidden.');});window.addEventListener('pagehide',()=>stop());
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);}
$('export').onclick=()=>download(new Blob([JSON.stringify({version:VERSION,mode,exportedAt:new Date().toISOString(),spacing:mode==='mapping'?spacing():null,attempts,stations:measurements.map(s=>s.pose),map:map?{...map,intensity:Array.from(map.intensity),confidence:Array.from(map.confidence)}:null,qualification:'Relative echo path and manually posed reflectivity; no calibrated SPL, absolute range or direction guarantee. No PCM.'},null,2)],{type:'application/json'}),'whisper-sonar.json');
$('png').onclick=()=>canvas.toBlob(blob=>{if(blob)download(blob,'whisper-echo-sketch.png');},'image/png');
render();
if('serviceWorker' in navigator){
  const cacheStatus=async()=>{
    const reg=await navigator.serviceWorker.ready, name='whisper-acoustic-'+reg.scope+'-sonar-010';
    const exists=await caches.has(name);
    const cached=exists&&await (await caches.open(name)).match(new URL('sonar-ui.mjs',reg.scope));
    $('offline').textContent=cached?'Offline cache: ready':'Offline cache: updating; reload after deployment';
  };
  navigator.serviceWorker.addEventListener('controllerchange',()=>cacheStatus().catch(()=>{}));
  navigator.serviceWorker.register('./sw.js').then(cacheStatus).catch(()=>{$('offline').textContent='Offline cache: unavailable';});
}else $('offline').textContent='Offline cache: unavailable';
