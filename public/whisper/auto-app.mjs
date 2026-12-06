import {AcousticIO} from './acoustic-io.mjs';
import {sendSession,receiveSession} from './transport.mjs';
import {MAX_MESSAGE} from './control.mjs';
const $=id=>document.getElementById(id),encoder=new TextEncoder();
let io=null,mode='send',diagnostics=null,received=false;
const status=(s,kind='ready')=>{$('status').textContent=s;$('status').parentElement.dataset.kind=kind;};
function controls(){const size=encoder.encode($('payload').value).length;$('bytes').textContent=`${size} / ${MAX_MESSAGE} B`;$('send').disabled=!!io||size<1||size>MAX_MESSAGE;$('receive').disabled=!!io;$('send-tab').disabled=$('receive-tab').disabled=!!io;$('stop').disabled=!io;$('export').disabled=!diagnostics;$('copy').disabled=!received;}
function tab(next){if(io)return;mode=next;for(const m of ['send','receive']){$(`${m}-panel`).hidden=m!==next;$(`${m}-tab`).setAttribute('aria-pressed',String(m===next));}controls();}
$('send-tab').onclick=()=>tab('send');$('receive-tab').onclick=()=>tab('receive');$('payload').oninput=controls;
async function run(role){
  if(io)return;const message=encoder.encode($('payload').value);const link=new AcousticIO();io=link;const report={version:'0.6.0',role,events:[],outcome:'running'};diagnostics=report;const begin=performance.now();
  const onStatus=s=>{if(io!==link)return;report.events.push({seconds:(performance.now()-begin)/1000,status:s});status(s,'busy');};
  controls();if(role==='receive'){received=false;$('result').value='';controls();}
  try{
    onStatus('Requesting microphone and preparing audio…');await link.open();report.sampleRate=link.rate;report.captureMode=link.captureMode;report.trackSettings=link.stream.getAudioTracks()[0]?.getSettings?.()??{};
    if(role==='send'){const r=await sendSession(link,message,{onStatus});report.outcome='acknowledged';report.result=r;if(io===link)status(`Delivery confirmed · ${r.transmissions} data attempt(s).`);}
    else{onStatus('Listening for an acoustic probe…');const r=await receiveSession(link,{onStatus,onCalibration:(config,training)=>{report.calibration={config,training};},onMessage:(bytes,packet)=>{if(io!==link)return;received=true;$('result').value=new TextDecoder().decode(bytes);report.packet={config:packet.config,confidence:packet.meanConfidence,weakSymbols:packet.weakSymbols,training:packet.training,correctedCodewords:packet.correctedCodewords};controls();}});report.outcome='received';report.acks=r.acks;report.closed=r.closed;if(io===link)status('Message received. Link closed.');}
  }catch(e){report.outcome=link.userStopped?'stopped':'failed';report.error=e.message;if(io===link)status(received&&role==='receive'?`Message received; acknowledgement may be incomplete. ${e.message}`:e.message,'error');}
  finally{link.close();if(io===link){io=null;controls();}}
}
$('send').onclick=()=>run('send');$('receive').onclick=()=>run('receive');$('stop').onclick=()=>{const link=io;if(!link)return;link.userStopped=true;link.close();status('Link stopped.');};
async function copy(text){try{await navigator.clipboard.writeText(text);}catch{const a=document.createElement('textarea');a.value=text;document.body.append(a);a.select();const ok=document.execCommand('copy');a.remove();if(!ok)throw Error('Clipboard unavailable');}}
$('copy').onclick=()=>copy($('result').value).catch(e=>status(e.message,'error'));$('export').onclick=()=>copy(JSON.stringify(diagnostics,null,2)).then(()=>{if(!io)status('Diagnostics copied.');}).catch(e=>status(e.message,'error'));
window.addEventListener('pagehide',()=>io?.close());
async function offline(){try{await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready;$('offline').textContent='Offline cache ready';}catch{$('offline').textContent='Offline cache unavailable';}}
controls();offline();
