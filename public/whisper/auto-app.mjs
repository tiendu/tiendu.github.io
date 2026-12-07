import {availableBands,bandLabel,BAND_GAIN} from './bands.mjs';
import {AcousticIO} from './acoustic-io.mjs';
import {PeerSession} from './session.mjs';
import {LinkCache} from './link-cache.mjs';
import {describeConfig} from './autotune.mjs';
import {MAX_MESSAGE} from './control.mjs';
import {randomId} from './link-packet.mjs';
const $=id=>document.getElementById(id),encoder=new TextEncoder(),decoder=new TextDecoder(),cache=new LinkCache();
let io=null,session=null,diagnostics=null,jobCount=0,history=[],seen=new Map();
const status=(s,kind='ready')=>{$('status').textContent=s;$('status').parentElement.dataset.kind=kind;};
function controls(){
  const n=encoder.encode($('payload').value).length,tx=cache.getTx(),rx=cache.getRx(),connected=!!session?.connected;
  $('bytes').textContent=`${n} / ${MAX_MESSAGE} B`;$('connect').disabled=!!io;$('disconnect').disabled=!io;$('allow-audible').disabled=!!io;
  $('send').disabled=!session||session.closed||n<1||n>MAX_MESSAGE||jobCount>=16;$('pair').disabled=$('reconfigure').disabled=!session||session.closed||jobCount>0;
  $('forget').disabled=!!io||!cache.peer;$('export').disabled=!diagnostics;
  $('connection').textContent=connected?`Connected · ${bandLabel(session.band)}`:io?'Listening / unconfirmed':'Disconnected';
  $('peer').textContent=cache.peer?`Peer ${cache.peer.slice(-8)} · ${cache.persistent?'saved locally':'memory only'}`:`Device ${cache.deviceId.slice(-8)}`;
  $('cache-status').textContent=tx&&rx?`Saved ${bandLabel(tx.band)} · TX ${describeConfig(tx.config,tx.band)} · RX ${describeConfig(rx.config,rx.band)}`:tx?'Saved one-way configuration · pair to calibrate both directions':'No saved bidirectional configuration';
}
function draw(){
  const log=$('chat');log.replaceChildren();for(const m of history){const row=document.createElement('div');row.className=`chat-row ${m.own?'own':''}`;const bubble=document.createElement('div');bubble.className='chat-bubble';const body=document.createElement('div');body.textContent=m.text;bubble.append(body);const meta=document.createElement('small');meta.textContent=m.state;bubble.append(meta);
    if(m.own&&m.state==='Unconfirmed'){const b=document.createElement('button');b.textContent='Retry';b.disabled=!session||session.closed||jobCount>=16;b.onclick=()=>submit(m);bubble.append(b);}
    row.append(bubble);log.append(row);}log.scrollTop=log.scrollHeight;
}
function add(m){history.push(m);if(history.length>256){const i=history.findIndex(x=>!x.inflight&&x.state!=='Queued');if(i>=0)history.splice(i,1);}draw();}
async function submit(m){const s=session;if(!s||s.closed||m.state==='Pending'&&m.inflight)return;m.state='Pending';m.inflight=true;jobCount++;controls();draw();try{const r=await s.send(encoder.encode(m.text),{id:m.id});m.state=`Delivered · ${r.ack==='fast'?'Fast ACK':'full ACK'}`;if(diagnostics){diagnostics.transfers.push(r);if(diagnostics.transfers.length>256)diagnostics.transfers.shift();}}catch(e){m.state='Unconfirmed';if(session===s)status(e.message,'error');}finally{m.inflight=false;jobCount--;controls();draw();}}
async function pair(force){const s=session;if(!s)return;jobCount++;controls();try{await s.pair(force);}catch(e){if(session===s)status(e.message,'error');}finally{jobCount--;controls();draw();}}
async function connect(){
  if(io)return;const link=new AcousticIO();io=link;const report={version:'0.7.1',role:'peer',events:[],transfers:[],deviceId:cache.deviceId,initialPeer:cache.peer};diagnostics=report;const begin=performance.now();controls();status('Requesting microphone…','busy');
  try{await link.open();if(io!==link||link.closed)return;const track=link.stream.getAudioTracks()[0]?.getSettings?.()??{},bands=availableBands(Math.min(link.rate,track.sampleRate??link.rate),$('allow-audible').checked);Object.assign(report,{sampleRate:link.rate,captureMode:link.captureMode,bands,digitalGain:BAND_GAIN});if(!bands.length)throw Error('Quiet requires at least 43 kHz. Audible fallback must be explicitly enabled.');
    const s=new PeerSession(link,cache,{bands,seen,onStatus:e=>{if(io!==link)return;report.events.push({seconds:(performance.now()-begin)/1000,...e});if(report.events.length>256)report.events.shift();status(e.text,e.connected?'ready':'busy');controls();draw();},onMessage:(bytes,meta)=>{if(io!==link)return;add({own:false,id:meta.id,text:decoder.decode(bytes),state:`Received · ${bandLabel(meta.band)}`});},onError:e=>{report.error=e.message;}});session=s;controls();draw();await s.start();
  }catch(e){report.error=e.message;}finally{link.close();report.lastRxStats=link.rxStats;report.finalTx=cache.getTx();report.finalRx=cache.getRx();if(io===link){io=null;session=null;controls();draw();status(report.error??'Disconnected. Cached configuration retained.',report.error?'error':'ready');}}
}
$('connect').onclick=connect;$('disconnect').onclick=()=>{if(session)session.stop();else io?.close();};$('pair').onclick=()=>pair(false);$('reconfigure').onclick=()=>pair(true);$('payload').oninput=controls;$('allow-audible').onchange=controls;
$('send').onclick=()=>{if($('send').disabled)return;const m={own:true,id:randomId(),text:$('payload').value,state:'Queued'};add(m);$('payload').value='';submit(m);};
$('clear-chat').onclick=()=>{history=history.filter(m=>m.inflight);draw();};$('forget').onclick=()=>{if(io)return;cache.clear();seen.clear();controls();status('Saved links cleared.');};
async function copy(text){try{await navigator.clipboard.writeText(text);}catch{const a=document.createElement('textarea');a.value=text;document.body.append(a);a.select();const ok=document.execCommand('copy');a.remove();if(!ok)throw Error('Clipboard unavailable');}}
$('export').onclick=()=>copy(JSON.stringify({...diagnostics,...(io?{lastRxStats:io.rxStats,finalTx:cache.getTx(),finalRx:cache.getRx()}:{}),pending:history.filter(m=>m.own&&['Pending','Unconfirmed'].includes(m.state)).length},null,2)).catch(e=>status(e.message,'error'));
window.addEventListener('pagehide',()=>{session?.stop();io?.close();});
async function offline(){try{await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready;$('offline').textContent='Offline cache ready';}catch{$('offline').textContent='Offline cache unavailable';}}
$('allow-audible').checked=false;controls();draw();offline();
