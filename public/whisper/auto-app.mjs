import {availableBands,bandLabel,BAND_GAIN} from './bands.mjs';
import {AcousticIO} from './acoustic-io.mjs';
import {sendMessage,listenLink,reconfigureLink} from './persistent-link.mjs';
import {LinkCache} from './link-cache.mjs';
import {describeConfig} from './autotune.mjs';
import {MAX_MESSAGE} from './control.mjs';
const $=id=>document.getElementById(id),encoder=new TextEncoder(),cache=new LinkCache();
let io=null,mode='send',diagnostics=null,received=false;
const status=(s,kind='ready')=>{$('status').textContent=s;$('status').parentElement.dataset.kind=kind;};
function controls(){
  const size=encoder.encode($('payload').value).length,tx=cache.getTx(),audible=$('allow-audible').checked,usable=tx&&(tx.band==='quiet'||audible);$('bytes').textContent=`${size} / ${MAX_MESSAGE} B`;
  $('send').disabled=!!io||size<1||size>MAX_MESSAGE;$('receive').disabled=!!io;$('send-tab').disabled=$('receive-tab').disabled=!!io;$('stop').disabled=!io;$('export').disabled=!diagnostics;$('copy').disabled=!received;
  $('allow-audible').disabled=!!io;$('reconfigure').disabled=!!io||mode!=='send';$('forget').disabled=!!io||!cache.peer;
  $('cache-status').textContent=usable?`Saved ${bandLabel(tx.band??'compatible')} TX · ${describeConfig(tx.config,tx.band??'compatible')}`:tx?'Saved Compatible TX · audible permission required':cache.peer?'Known peer · TX calibration needed':'No saved peer · first send calibrates';
  $('peer').textContent=cache.peer?`Peer ${cache.peer.slice(-8)} · ${cache.persistent?'saved locally':'memory only'}`:`Device ${cache.deviceId.slice(-8)} · ${cache.persistent?'local storage ready':'memory only'}`;
  $('send').textContent=usable?'Send using saved link':'Transmit automatically';
}
function tab(next){if(io)return;mode=next;for(const m of ['send','receive']){$(`${m}-panel`).hidden=m!==next;$(`${m}-tab`).setAttribute('aria-pressed',String(m===next));}controls();}
$('send-tab').onclick=()=>tab('send');$('receive-tab').onclick=()=>tab('receive');$('payload').oninput=controls;$('allow-audible').onchange=controls;
async function run(role){
  if(io)return;const message=encoder.encode($('payload').value),link=new AcousticIO();io=link;const report={version:'0.7.0',role,events:[],outcome:'running',deviceId:cache.deviceId,initialPeer:cache.peer,initialTx:cache.getTx()};diagnostics=report;const begin=performance.now();
  const onStatus=s=>{if(io!==link)return;report.events.push({seconds:(performance.now()-begin)/1000,status:s});if(report.events.length>256)report.events.shift();status(s,'busy');controls();};
  controls();if(role==='receive'){received=false;$('result').value='';$('received-count').textContent='0 messages';controls();}
  try{
    onStatus('Requesting microphone and preparing audio…');await link.open();report.sampleRate=link.rate;report.captureMode=link.captureMode;const track=link.stream.getAudioTracks()[0]?.getSettings?.()??{};const bands=availableBands(Math.min(link.rate,track.sampleRate??link.rate),$('allow-audible').checked);report.bands=bands;report.digitalGain=BAND_GAIN;if(!bands.length)throw Error('Quiet requires at least 43 kHz audio. Audible fallback must be explicitly enabled.');report.trackSettings=track;
    if(role==='send'){const r=await sendMessage(link,cache,message,{onStatus,bands});report.outcome='acknowledged';report.result=r;if(io===link)status(`Delivery confirmed · ${bandLabel(r.band)} · ${r.probes?'calibrated':'warm start'} · ${r.transmissions} data attempt(s).`);}
    else if(role==='configure'){const r=await reconfigureLink(link,cache,{onStatus,bands});report.outcome='configured';report.result=r;if(io===link)status(`${bandLabel(r.band)} configuration saved. Ready to send.`);}
    else{await listenLink(link,cache,{onStatus,bands,shouldStop:()=>link.closed,onCalibration:(config,training,peer,band)=>{report.calibration={config,training,peer,band};controls();},onMessage:(bytes,packet,meta)=>{if(io!==link)return;received=true;$('result').value=new TextDecoder().decode(bytes);$('received-count').textContent=`${meta.delivered} message(s)`;report.delivered=meta.delivered;report.packet={peer:meta.peer,id:meta.id,band:meta.band,config:packet.config,confidence:packet.meanConfidence,weakSymbols:packet.weakSymbols,training:packet.training,correctedCodewords:packet.correctedCodewords};report.outcome='received';controls();}});if(io===link)status('Listening stopped.');}
  }catch(e){report.outcome=link.userStopped?'stopped':'failed';report.error=e.message;if(io===link&&!link.userStopped)status(received&&role==='receive'?`Message received; acknowledgement may be incomplete. ${e.message}`:e.message,'error');}
  finally{report.elapsedSeconds=(performance.now()-begin)/1000;report.finalTx=cache.getTx();report.lastRxStats=link.rxStats;report.cachePersistent=cache.persistent;link.close();if(io===link){io=null;controls();}}
}
$('send').onclick=()=>run('send');$('receive').onclick=()=>run('receive');$('reconfigure').onclick=()=>run('configure');$('forget').onclick=()=>{if(io)return;cache.clear();controls();status('Saved configurations cleared. Next send discovers a peer.');};$('stop').onclick=()=>{const link=io;if(!link)return;link.userStopped=true;link.close();status('Link stopped.');};
async function copy(text){try{await navigator.clipboard.writeText(text);}catch{const a=document.createElement('textarea');a.value=text;document.body.append(a);a.select();const ok=document.execCommand('copy');a.remove();if(!ok)throw Error('Clipboard unavailable');}}
$('copy').onclick=()=>copy($('result').value).catch(e=>status(e.message,'error'));$('export').onclick=()=>copy(JSON.stringify({...diagnostics,...(io?{lastRxStats:io.rxStats}:{})},null,2)).then(()=>{if(!io)status('Diagnostics copied.');}).catch(e=>status(e.message,'error'));
window.addEventListener('pagehide',()=>io?.close());
async function offline(){try{await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready;$('offline').textContent='Offline cache ready';}catch{$('offline').textContent='Offline cache unavailable';}}
$('allow-audible').checked=false;controls();offline();
