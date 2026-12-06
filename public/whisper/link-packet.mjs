// Auto envelope v2. Physical wire v0/v1/v2 is unchanged. IDs are not authentication.
import {TYPES,MAX_MESSAGE,CONTROL_PATHS} from './control.mjs';
import {fallbackConfigs} from './autotune.mjs';
export const BROADCAST='0000000000000000';
export const validId=s=>typeof s==='string'&&/^[0-9a-f]{16}$/.test(s)&&s!==BROADCAST;
export function randomId(){let s;do{s=Array.from(globalThis.crypto.getRandomValues(new Uint8Array(8)),b=>b.toString(16).padStart(2,'0')).join('');}while(!validId(s));return s;}
const toBytes=s=>Uint8Array.from(s.match(/../g),b=>parseInt(b,16));
const toHex=b=>Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');
const HEADER=29;
function validate({type,id,source,target,path,body}){
  if(!validId(id)||!validId(source)||!(validId(target)||(type===TYPES.PROBE&&target===BROADCAST))||source===target||!Number.isInteger(path)||path<0||path>=CONTROL_PATHS.length)throw Error('invalid link address/path');
  if(type===TYPES.DATA){if(!body.length||body.length>MAX_MESSAGE)throw Error('invalid DATA length');}
  else if(({[TYPES.PROBE]:0,[TYPES.CONFIG]:3,[TYPES.ACK]:2,[TYPES.NACK]:0})[type]!==body.length)throw Error('invalid link type/length');
  if(type===TYPES.CONFIG)fallbackConfigs({mask:body[0],timing:body[1],fallbackMask:body[2]});
}
export function packLink(frame){const f={...frame,body:Uint8Array.from(frame.body??[])};validate(f);const out=new Uint8Array(HEADER+f.body.length);out.set([0x57,0x41,2,f.type],0);out.set(toBytes(f.id),4);out.set(toBytes(f.source),12);out.set(toBytes(f.target),20);out[28]=f.path;out.set(f.body,HEADER);return out;}
export function unpackLink(b){if(!(b instanceof Uint8Array)||b.length<HEADER||b[0]!==0x57||b[1]!==0x41||b[2]!==2)throw Error('not a persistent Auto packet');const f={type:b[3],id:toHex(b.subarray(4,12)),source:toHex(b.subarray(12,20)),target:toHex(b.subarray(20,28)),path:b[28],body:b.slice(HEADER)};validate(f);return f;}
