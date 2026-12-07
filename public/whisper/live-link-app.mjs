import {LiveAudioIO} from './live-link-io.mjs';
import {LiveController,LiveResponder} from './live-link-session.mjs';
import {MAX_TEXT_BYTES} from './live-link-wire.mjs';
import {LIVE_BUILD,liveFingerprint} from './live-link-stream.mjs';
import {readDirectionProfiles} from './direction-profile.mjs';
const $=id=>document.getElementById(id),encoder=new TextEncoder();
let job=null,serial=0,events=[],stats={},messages=new Map(),lastRole=null,startedAt=null,cacheChanged=false;
const status=text=>$('status').textContent=text;
function append(text,side,label,id){const row=document.createElement('div'),box=document.createElement('div'),body=document.createElement('span'),meta=document.createElement('small');row.className='chat-row'+(side==='outgoing'?' own':'');box.className='chat-bubble';body.textContent=text;meta.textContent=label;box.append(body,meta);row.append(box);$('chat').append(row);if(id!==undefined)messages.set(id,meta);row.scrollIntoView({block:'nearest'});}
function update(){const active=!!job,connected=!!job?.connected,busy=!!job?.busy,controller=job?.role==='controller',n=encoder.encode($('payload').value).length;
  $('bytes').textContent=`${n} / ${MAX_TEXT_BYTES} B`;$('role').disabled=active;$('connect').disabled=active||cacheChanged;$('disconnect').disabled=!active;
  $('send').disabled=!connected||busy||n<1||n>MAX_TEXT_BYTES||(!controller&&job.protocol.queue.length>=3);
  $('poll').disabled=!connected||!controller||busy||job.auto;$('auto-poll').disabled=$('poll').disabled;
  $('connection').textContent=connected?'Connected':active?(job.ready?'Ready':'Connecting'):'Disconnected';
  $('metrics').textContent=`TX ${stats.tx??0} · RX ${stats.rx??0} · Retries ${stats.retry??0} · Delivered ${stats.delivered??0} · Received ${stats.message??0}`;
  $('events').textContent=JSON.stringify(events.slice(-30),null,2);
}
function event(j,e){if(job!==j)return;const {text,id,...rest}=e;events.push({at:new Date().toISOString(),...rest,...(id===undefined?{}:{id})});if(events.length>500)events.shift();stats[e.type]=(stats[e.type]??0)+1;
  if(e.type==='connected'){j.connected=true;status('Connected.');}
  else if(e.type==='message'){append(text,'incoming','Received');status('Message received.');}
  else if(e.type==='delivered'){const m=messages.get(id);if(m)m.textContent='Acknowledged';status('Message acknowledged.');}
  else if(e.type==='queued'){const m=messages.get(id);if(m)m.textContent='Queued — waiting for Controller';}
  else if(e.type==='retry')status(`Retry ${e.attempt}/3…`);
  else if(e.type==='tx')status('Transmitting…');
  else if(e.type==='response'){$('rtt').textContent=`Last request/response: ${(e.rttMs/1000).toFixed(2)} s (includes playback)`;}
  else if(e.type==='empty')status('Peer has no queued message.');
  else if(e.type==='closed')stop('Peer closed; reconnect both devices.');
  update();
}
function stop(reason='Disconnected.'){const j=job;if(!j)return;job=null;clearTimeout(j.pollTimer);j.io.close();for(const m of messages.values())if(m.textContent!=='Acknowledged')m.textContent='Stopped / delivery uncertain';status(reason);update();}
async function task(j,fn){if(job!==j||j.busy)return;j.busy=true;update();try{await fn();}catch(e){if(job===j){events.push({at:new Date().toISOString(),type:'error',error:e.message});stop(e.message);}}finally{if(job===j){j.busy=false;update();}}}
async function responderLoop(j){try{while(job===j&&j.io.active){const p=await j.io.receive(1000);if(job!==j)break;if(!p)continue;const response=j.protocol.handle(p);if(response&&job===j)await j.io.send(response);}}catch(e){if(job===j)stop(e.message);}}
$('connect').onclick=async()=>{if(job||cacheChanged)return;const j={role:$('role').value,connected:false,busy:true,ready:false,auto:false};job=j;lastRole=j.role;startedAt=new Date().toISOString();events=[];stats={};messages=new Map();$('chat').replaceChildren();$('rtt').textContent='No response measured yet.';j.io=new LiveAudioIO({event:e=>event(j,e),fatal:reason=>{if(job===j)stop(reason);}});status('Checking build and warming microphone…');update();
  try{await j.io.open();if(job!==j)return;j.ready=true;j.protocol=j.role==='controller'?new LiveController(j.io,{event:e=>event(j,e)}):new LiveResponder({event:e=>event(j,e)});if(j.role==='controller'){status('Sending HELLO…');await j.protocol.connect();}else{status('Ready — waiting for Controller HELLO.');void responderLoop(j);}if(job===j){j.busy=false;update();}}
  catch(e){if(job===j)stop(e.message);}};
$('disconnect').onclick=()=>stop();$('payload').oninput=update;
$('send').onclick=()=>{const j=job;if(!j?.connected||j.busy)return;const text=$('payload').value,id=++serial;append(text,'outgoing',j.role==='controller'?'Sending…':'Queued',id);$('payload').value='';if(j.role==='controller')void task(j,()=>j.protocol.sendText(text,id));else{try{j.protocol.enqueue(text,id);}catch(e){messages.get(id).textContent=e.message;}update();}};
$('poll').onclick=()=>{const j=job;if(j?.connected&&j.role==='controller')void task(j,()=>j.protocol.poll());};
$('auto-poll').onclick=()=>{const j=job;if(!j?.connected||j.role!=='controller'||j.auto||j.busy)return;j.auto=true;let remaining=3;const check=async()=>{if(job!==j)return;if(j.busy){j.pollTimer=setTimeout(check,1000);return;}await task(j,()=>j.protocol.poll());if(job!==j)return;if(--remaining>0)j.pollTimer=setTimeout(check,30000);else{j.auto=false;update();}};update();void check();};
$('export').onclick=()=>{const value={version:LIVE_BUILD,type:'live-link-session',role:lastRole,startedAt,exportedAt:new Date().toISOString(),fingerprint:liveFingerprint(),stats,events,qualification:'No message text or raw PCM stored. CRC and ACK do not authenticate peers.'};const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='whisper-link-session.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&job)stop('Page hidden; microphone stopped. Reconnect both devices.');});window.addEventListener('pagehide',()=>stop());
try{const profiles=Object.values(readDirectionProfiles(localStorage)).filter(v=>v.kind==='link-primary');$('saved-profiles').textContent=profiles.length?'Saved benchmark snapshots (informational only): '+profiles.map(v=>`${v.direction}: ${v.matchedFrames}/${v.expectedFrames}`).join(' · '):'No verified directional benchmark snapshots saved. Fixed primary profile used.';}catch{$('saved-profiles').textContent='Local profile storage unavailable.';}
if('serviceWorker' in navigator){let controller=navigator.serviceWorker.controller;navigator.serviceWorker.addEventListener('controllerchange',()=>{if(controller){cacheChanged=true;stop('App updated; reload both devices.');status('App updated; reload both devices.');update();}controller=navigator.serviceWorker.controller;});navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{$('offline').textContent='Offline cache ready';}).catch(()=>{$('offline').textContent='Offline cache unavailable';});}else $('offline').textContent='Offline cache unavailable';
update();
