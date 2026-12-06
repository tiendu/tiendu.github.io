import {TYPES,CONTROL_PATHS,controlPath,MAX_MESSAGE,configBytes,readConfig} from './control.mjs';
import {chooseConfig,fallbackConfigs,describeConfig} from './autotune.mjs';
import {LIMITS} from './transport.mjs';
import {BROADCAST,randomId,packLink,unpackLink} from './link-packet.mjs';
const sameBytes=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const quality=r=>Uint8Array.of(Math.round(255*Math.max(0,Math.min(1,r.meanConfidence??0))),Math.round(255*Math.max(0,Math.min(1,(r.weakSymbols??0)/Math.max(1,r.symbols??1)))));
async function next(io,ms,accept){const end=Date.now()+ms;for(let i=0;i<32;i++){const remaining=end-Date.now();if(remaining<=0)return null;const r=await io.receive(remaining);if(!r)return null;let f;try{f=unpackLink(r.payload);}catch{continue;}if(f.type===TYPES.DATA?r.wireVersion!==2:controlPath(r)<0)continue;if(accept(f))return {...f,result:r};}return null;}
const send=(io,cache,type,id,target,path,body,config=CONTROL_PATHS[path])=>io.send(packLink({type,id,source:cache.deviceId,target,path,body}),config);
async function calibrate(io,cache,{id=randomId(),peer=cache.peer,onStatus=()=>{},limits=LIMITS}={}){
  for(let i=0;i<limits.probeAttempts;i++){const path=i%CONTROL_PATHS.length;onStatus(`Calibrating channel (${i+1}/${limits.probeAttempts})…`);await send(io,cache,TYPES.PROBE,id,peer??BROADCAST,path);const r=await next(io,limits.controlWait,f=>f.type===TYPES.CONFIG&&f.id===id&&f.target===cache.deviceId&&(!peer||f.source===peer));if(r){const config=readConfig(r.body),replyPath=controlPath(r.result);const tx=cache.setTx(r.source,config,replyPath);return {peer:r.source,...tx,probes:i+1};}}
  throw Error('No CONFIG received. Check the receiver, or forget the saved peer to pair with another device.');
}
export async function reconfigureLink(io,cache,opts={}){cache.invalidate();return calibrate(io,cache,opts);}
export async function sendMessage(io,cache,message,{id=randomId(),onStatus=()=>{},limits=LIMITS}={}){
  message=Uint8Array.from(message);if(!message.length||message.length>MAX_MESSAGE)throw Error(`Auto message must be 1–${MAX_MESSAGE} bytes`);
  let peer=cache.peer,tx=cache.getTx(),probes=0,transmissions=0;const warmStart=!!tx;
  async function attempt(current,choices){for(let i=0;i<Math.min(limits.dataAttempts,choices.length);i++){const c=choices[i],path=(current.path+i)%CONTROL_PATHS.length;onStatus(`Sending ${warmStart&&!probes?'cached':'calibrated'} DATA · ${describeConfig(c)}`);await send(io,cache,TYPES.DATA,id,peer,path,message,c);transmissions++;const r=await next(io,limits.controlWait,f=>f.id===id&&f.source===peer&&f.target===cache.deviceId&&[TYPES.ACK,TYPES.NACK].includes(f.type));if(r?.type===TYPES.ACK){const fallbackMask=(current.config.fallbackMask&c.mask)===current.config.fallbackMask?current.config.fallbackMask:c.mask;const config={...c,fallbackMask};cache.setTx(peer,config,controlPath(r.result),{calibratedAt:current.calibratedAt});return {peer,config,probes,transmissions,warmStart,confidence:r.body[0]/255,weakFraction:r.body[1]/255};}onStatus('No positive ACK. Trying fallback…');}return null;}
  if(tx){const choices=fallbackConfigs(tx.config); // one repeat before slower fallbacks; bounded
    const result=await attempt(tx,[choices[0],choices[0],choices.at(-1)]);if(result)return result;cache.invalidate(peer);onStatus('Cached link failed. Reconfiguring…');}
  try{const c=await calibrate(io,cache,{id,peer,onStatus,limits});peer=c.peer;probes+=c.probes;tx=c;const choices=fallbackConfigs(tx.config);const result=await attempt(tx,[...choices,...Array(Math.max(0,limits.dataAttempts-choices.length)).fill(choices.at(-1))]);if(result)return result;}catch(e){if(transmissions)throw Error(`Delivery unconfirmed; receiver might have received the message. ${e.message}`);throw e;}
  cache.invalidate(peer);throw Error('Delivery unconfirmed after bounded retries. Receiver might have received the message.');
}
// One long-lived receive loop, independent of a sender's microphone lifetime.
// Deduplication is in RAM (no payload written to persistent storage).
export async function listenLink(io,cache,{onStatus=()=>{},onCalibration=()=>{},onMessage=()=>{},limits=LIMITS,shouldStop=()=>false}={}){
  const seen=new Map();let delivered=0,acks=0;const maxSeen=256;
  while(!shouldStop()){
    onStatus('Listening for DATA or channel probe…');const f=await next(io,limits.initialWait,e=>e.source!==cache.deviceId&&(e.target===cache.deviceId||(e.type===TYPES.PROBE&&e.target===BROADCAST))&&[TYPES.PROBE,TYPES.DATA].includes(e.type));if(!f)continue;
    if(shouldStop())break;
    if(f.type===TYPES.PROBE){let config;try{config=chooseConfig(f.result.training);}catch{continue;}cache.notePeer(f.source);onCalibration(config,f.result.training,f.source);onStatus('Channel measured. Replying with CONFIG…');await send(io,cache,TYPES.CONFIG,f.id,f.source,controlPath(f.result),configBytes(config));continue;}
    const key=`${f.source}:${f.id}`,old=seen.get(key);if(old&&!sameBytes(old,f.body)){await send(io,cache,TYPES.NACK,f.id,f.source,f.path);continue;}
    cache.notePeer(f.source);if(!old){seen.set(key,f.body.slice());if(seen.size>maxSeen)seen.delete(seen.keys().next().value);delivered++;onMessage(f.body,f.result,{peer:f.source,id:f.id,delivered});}
    onStatus(old?'Duplicate DATA; repeating ACK…':'Message received. Sending ACK…');await send(io,cache,TYPES.ACK,f.id,f.source,f.path,quality(f.result));acks++;
  }
  return {delivered,acks};
}
