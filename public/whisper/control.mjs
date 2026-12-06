import {fallbackConfigs} from './autotune.mjs';
export const CONTROL_PROFILE='trained8';
// Fixed, mutually known bootstrap alternatives; no negotiated data mask required.
export const CONTROL_PATHS=Object.freeze([null,Object.freeze({mask:0x5c,timing:3}),Object.freeze({mask:0x66,timing:3})]);
export function controlPath(result){
  if(result.wireVersion===1&&result.profile===CONTROL_PROFILE)return 0;
  if(result.wireVersion===2)return CONTROL_PATHS.findIndex(c=>c&&c.mask===result.config?.mask&&c.timing===result.config?.timing);
  return -1;
}
export const TYPES=Object.freeze({PROBE:1,CONFIG:2,DATA:3,ACK:4,NACK:5,CLOSE:6});
const HEADER=12; // magic (2), protocol version/type (2), random session ID (8)
export const MAX_MESSAGE=128;
const sizes={1:0,2:3,4:2,5:0,6:0};
export function newSessionId(){return globalThis.crypto.getRandomValues(new Uint8Array(8));}
export const sameSession=(a,b)=>a?.length===8&&b?.length===8&&a.every((v,i)=>v===b[i]);
function check(type,body){
  if(type===TYPES.DATA){if(!body.length||body.length>MAX_MESSAGE)throw Error('invalid DATA length');}
  else if(sizes[type]===undefined||body.length!==sizes[type])throw Error('invalid control length/type');
  if(type===TYPES.CONFIG)fallbackConfigs({mask:body[0],timing:body[1],fallbackMask:body[2]});
}
// One DATA sequence (implicit sequence 0) per random session. No authentication.
export function pack(type,id,body=new Uint8Array(0)){
  if(!(id instanceof Uint8Array)||id.length!==8)throw Error('invalid session ID');
  body=Uint8Array.from(body);check(type,body);const out=new Uint8Array(HEADER+body.length);out.set([0x57,0x41,1,type]);out.set(id,4);out.set(body,HEADER);return out;
}
export function unpack(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length<HEADER||bytes[0]!==0x57||bytes[1]!==0x41||bytes[2]!==1)throw Error('not an Auto packet');
  const type=bytes[3],id=bytes.slice(4,12),body=bytes.slice(HEADER);check(type,body);return {type,id,body};
}
export const configBytes=c=>Uint8Array.of(c.mask,c.timing,c.fallbackMask);
export const readConfig=b=>({mask:b[0],timing:b[1],fallbackMask:b[2]});
