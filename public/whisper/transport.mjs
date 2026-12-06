import {TYPES,CONTROL_PATHS,controlPath,MAX_MESSAGE,newSessionId,sameSession,pack,unpack,configBytes,readConfig} from './control.mjs';
import {chooseConfig,fallbackConfigs,configEquals,describeConfig} from './autotune.mjs';
export const LIMITS=Object.freeze({controlWait:14000,dataWait:65000,initialWait:90000,linger:75000,probeAttempts:3,dataAttempts:3});
const sameBytes=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const clock=()=>Date.now();
// io.send(bytes, config|null), io.receive(timeoutMs) -> CRC-checked modem result or null.
// Each receive consumes a single frame. Null is timeout, exceptions are fatal I/O.
async function next(io,ms,accept){
  const deadline=clock()+ms;
  for(let ignored=0;ignored<24;ignored++){
    const remaining=deadline-clock();if(remaining<=0)return null;
    const result=await io.receive(remaining);if(!result)return null;
    let frame;try{frame=unpack(result.payload);}catch{continue;}
    const data=frame.type===TYPES.DATA;
    if(data?result.wireVersion!==2:controlPath(result)<0)continue;
    const event={...frame,result};if(accept(event))return event;
  }
  return null;
}
export async function sendSession(io,message,{id=newSessionId(),onStatus=()=>{},limits=LIMITS}={}){
  message=Uint8Array.from(message);if(!message.length||message.length>MAX_MESSAGE)throw Error(`Auto message must be 1–${MAX_MESSAGE} bytes`);
  let config=null,probes=0;
  for(;probes<limits.probeAttempts;probes++){
    onStatus(`Calibrating channel (${probes+1}/${limits.probeAttempts})…`);
    await io.send(pack(TYPES.PROBE,id),CONTROL_PATHS[probes%CONTROL_PATHS.length]);
    const reply=await next(io,limits.controlWait,f=>sameSession(id,f.id)&&f.type===TYPES.CONFIG);
    if(reply){config=readConfig(reply.body);break;}
  }
  if(!config)throw Error('No CONFIG received. Check both devices, audio direction and volume.');
  const choices=fallbackConfigs(config);let transmissions=0;
  for(let i=0;i<limits.dataAttempts;i++){
    const selected=choices[Math.min(i,choices.length-1)];
    onStatus(`Sending (${i+1}/${limits.dataAttempts}) · ${describeConfig(selected)}`);
    await io.send(pack(TYPES.DATA,id,message),selected);transmissions++;
    const response=await next(io,limits.controlWait,f=>sameSession(id,f.id)&&[TYPES.ACK,TYPES.NACK].includes(f.type));
    if(response?.type===TYPES.ACK){
      onStatus('Delivery acknowledged. Closing link…');
      // CLOSE is best effort. ACK already confirmed reception; never erase that result.
      try{await io.send(pack(TYPES.CLOSE,id),CONTROL_PATHS[controlPath(response.result)]);}catch{}
      return {config:selected,probes:probes+1,transmissions,confidence:response.body[0]/255,weakFraction:response.body[1]/255};
    }
    onStatus('No positive ACK. Trying a more conservative configuration…');
  }
  throw Error('Delivery unconfirmed after bounded retries. Receiver might have received the data.');
}
export async function receiveSession(io,{onStatus=()=>{},onMessage=()=>{},onCalibration=()=>{},limits=LIMITS}={}){
  let session=null,config=null,allowed=null,delivered=null,acks=0,path=0;
  let deadline=clock()+limits.initialWait;
  for(let events=0;events<32;events++){
    const remaining=deadline-clock();if(remaining<=0)break;
    const f=await next(io,remaining,e=>session?sameSession(session,e.id):e.type===TYPES.PROBE);
    if(!f)break;
    if(f.type===TYPES.PROBE){
      if(!session){try{config=chooseConfig(f.result.training);allowed=fallbackConfigs(config);}catch{continue;}session=f.id;onCalibration(config,f.result.training);}
      onStatus(`Channel measured · ${describeConfig(config)}. Replying…`);
      path=controlPath(f.result);await io.send(pack(TYPES.CONFIG,session,configBytes(config)),CONTROL_PATHS[path]);
      deadline=clock()+(delivered?limits.linger:limits.dataWait);continue;
    }
    if(f.type===TYPES.DATA){
      if(!allowed.some(c=>configEquals(c,f.result.config))||(delivered&&!sameBytes(delivered,f.body))){await io.send(pack(TYPES.NACK,session),CONTROL_PATHS[path]);continue;}
      if(!delivered){delivered=f.body.slice();onMessage(delivered,f.result);}
      const quality=Uint8Array.of(Math.round(255*Math.max(0,Math.min(1,f.result.meanConfidence??0))),Math.round(255*Math.max(0,Math.min(1,(f.result.weakSymbols??0)/Math.max(1,f.result.symbols??1)))));
      onStatus('CRC valid. Sending ACK; listening for duplicate retries…');
      await io.send(pack(TYPES.ACK,session,quality),CONTROL_PATHS[(path+acks)%CONTROL_PATHS.length]);acks++;
      deadline=clock()+limits.linger;continue;
    }
    if(f.type===TYPES.CLOSE&&delivered)return {delivered,acks,closed:true};
  }
  if(delivered)return {delivered,acks,closed:false};
  throw Error(session?'No DATA received before timeout.':'No PROBE received before timeout.');
}
