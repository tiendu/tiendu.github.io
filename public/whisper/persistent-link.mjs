import {TYPES,CONTROL_PATHS,controlPath,MAX_MESSAGE,configBytes,readConfig} from './control.mjs';
import {chooseConfig,fallbackConfigs,describeConfig} from './autotune.mjs';
import {LIMITS} from './transport.mjs';
import {BROADCAST,randomId,packLink,unpackLink} from './link-packet.mjs';
import {validBand,bandLabel} from './bands.mjs';
const sameBytes=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const quality=r=>Uint8Array.of(Math.round(255*Math.max(0,Math.min(1,r.meanConfidence??0))),Math.round(255*Math.max(0,Math.min(1,(r.weakSymbols??0)/Math.max(1,r.symbols??1)))));
// Legacy API defaults to Compatible; the browser passes an explicit policy.
function policy(bands){if(!Array.isArray(bands)||!bands.length||bands.some(b=>!validBand(b)))throw Error('No permitted acoustic band. Quiet requires 44.1/48 kHz audio; enable audible fallback only if acceptable.');return [...new Set(bands)];}
async function next(io,ms,accept,bands){const end=Date.now()+ms;for(let i=0;i<32;i++){const remaining=end-Date.now();if(remaining<=0)return null;const r=await io.receive(remaining,bands);if(!r)return null;const band=r.band??'compatible';if(!bands.includes(band))continue;let f;try{f=unpackLink(r.payload);}catch{continue;}if(f.type===TYPES.DATA?r.wireVersion!==2:controlPath(r)<0)continue;if(accept(f))return {...f,result:r,band};}return null;}
const send=(io,cache,type,id,target,path,body,config=CONTROL_PATHS[path],band='compatible')=>io.send(packLink({type,id,source:cache.deviceId,target,path,body}),config,band);
async function calibrateBand(io,cache,{id,peer,onStatus,limits,band,explicit}){
  for(let i=0;i<limits.probeAttempts;i++){const path=i%CONTROL_PATHS.length;onStatus(`Calibrating ${bandLabel(band)} channel (${i+1}/${limits.probeAttempts})…`);await send(io,cache,TYPES.PROBE,id,peer??BROADCAST,path,undefined,CONTROL_PATHS[path],band);const r=await next(io,limits.controlWait,f=>f.type===TYPES.CONFIG&&f.id===id&&f.target===cache.deviceId&&(!peer||f.source===peer),[band]);if(r){const config=readConfig(r.body),replyPath=controlPath(r.result);const tx=cache.setTx(r.source,config,replyPath,explicit?{band}:{});return {peer:r.source,...tx,probes:i+1};}}
  return null;
}
const noConfig=()=>Error('No CONFIG received on permitted bands. Check the receiver, audio direction, or explicitly allow audible fallback on both devices. Forget the saved peer to pair with another device.');
export async function reconfigureLink(io,cache,{id=randomId(),peer=cache.peer,onStatus=()=>{},limits=LIMITS,bands}={}){
  const explicit=bands!==undefined,allowed=policy(bands??['compatible']);cache.invalidate();let probes=0;
  for(const band of allowed){const r=await calibrateBand(io,cache,{id,peer,onStatus,limits,band,explicit});if(r)return {...r,probes:probes+r.probes};probes+=limits.probeAttempts;}
  throw noConfig();
}
export async function sendMessage(io,cache,message,{id=randomId(),onStatus=()=>{},limits=LIMITS,bands}={}){
  const explicit=bands!==undefined,allowed=policy(bands??['compatible']);
  message=Uint8Array.from(message);if(!message.length||message.length>MAX_MESSAGE)throw Error(`Auto message must be 1–${MAX_MESSAGE} bytes`);
  let peer=cache.peer,tx=cache.getTx(),probes=0,transmissions=0;if(tx&&!allowed.includes(tx.band??'compatible'))tx=null;const warmStart=!!tx;
  async function attempt(current,choices){const band=current.band??'compatible';for(let i=0;i<Math.min(limits.dataAttempts,choices.length);i++){const c=choices[i],path=(current.path+i)%CONTROL_PATHS.length;onStatus(`Sending ${warmStart&&!probes?'cached':'calibrated'} ${bandLabel(band)} DATA · ${describeConfig(c,band)}`);await send(io,cache,TYPES.DATA,id,peer,path,message,c,band);transmissions++;const r=await next(io,limits.controlWait,f=>f.id===id&&f.source===peer&&f.target===cache.deviceId&&[TYPES.ACK,TYPES.NACK].includes(f.type),[band]);if(r?.type===TYPES.ACK){const fallbackMask=(current.config.fallbackMask&c.mask)===current.config.fallbackMask?current.config.fallbackMask:c.mask;const config={...c,fallbackMask};cache.setTx(peer,config,controlPath(r.result),{calibratedAt:current.calibratedAt,...(explicit?{band}:{})});return {peer,config,probes,transmissions,warmStart,...(explicit?{band}:{}),confidence:r.body[0]/255,weakFraction:r.body[1]/255};}onStatus('No positive ACK. Trying fallback…');}return null;}
  if(tx){const choices=fallbackConfigs(tx.config);const result=await attempt(tx,[choices[0],choices[0],choices.at(-1)]);if(result)return result;cache.invalidate(peer);onStatus('Cached link failed. Reconfiguring…');}
  try{for(const band of allowed){const c=await calibrateBand(io,cache,{id,peer,onStatus,limits,band,explicit});if(!c){probes+=limits.probeAttempts;continue;}peer=c.peer;probes+=c.probes;const choices=fallbackConfigs(c.config);const result=await attempt(c,[...choices,...Array(Math.max(0,limits.dataAttempts-choices.length)).fill(choices.at(-1))]);if(result)return result;cache.invalidate(peer);}if(!transmissions)throw noConfig();}catch(e){if(transmissions)throw Error(`Delivery unconfirmed; receiver might have received the message. ${e.message}`);throw e;}
  cache.invalidate(peer);throw Error('Delivery unconfirmed after bounded retries. Receiver might have received the message.');
}
// Same-band responses only. One deduplication table spans all permitted bands.
// No message data is written to localStorage.
export async function listenLink(io,cache,{onStatus=()=>{},onCalibration=()=>{},onMessage=()=>{},limits=LIMITS,shouldStop=()=>false,bands=['compatible']}={}){
  const allowed=policy(bands),seen=new Map();let delivered=0,acks=0;const maxSeen=256;
  while(!shouldStop()){
    onStatus(`Listening · ${allowed.map(bandLabel).join(' / ')}…`);const f=await next(io,limits.initialWait,e=>e.source!==cache.deviceId&&(e.target===cache.deviceId||(e.type===TYPES.PROBE&&e.target===BROADCAST))&&[TYPES.PROBE,TYPES.DATA].includes(e.type),allowed);if(!f)continue;
    if(shouldStop())break;
    const band=f.band;
    if(f.type===TYPES.PROBE){let config;try{config=chooseConfig(f.result.training,band);}catch{continue;}cache.notePeer(f.source);onCalibration(config,f.result.training,f.source,band);onStatus(`Channel measured. Replying with ${bandLabel(band)} CONFIG…`);await send(io,cache,TYPES.CONFIG,f.id,f.source,controlPath(f.result),configBytes(config),CONTROL_PATHS[controlPath(f.result)],band);continue;}
    const key=`${f.source}:${f.id}`,old=seen.get(key);if(old&&!sameBytes(old,f.body)){await send(io,cache,TYPES.NACK,f.id,f.source,f.path,undefined,CONTROL_PATHS[f.path],band);continue;}
    cache.notePeer(f.source);if(!old){seen.set(key,f.body.slice());if(seen.size>maxSeen)seen.delete(seen.keys().next().value);delivered++;onMessage(f.body,f.result,{peer:f.source,id:f.id,delivered,band});}
    onStatus(old?'Duplicate DATA; repeating ACK…':`Message received. Sending ${bandLabel(band)} ACK…`);await send(io,cache,TYPES.ACK,f.id,f.source,f.path,quality(f.result),CONTROL_PATHS[f.path],band);acks++;
  }
  return {delivered,acks};
}
