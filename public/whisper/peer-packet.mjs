// Auto envelope v3. Link addresses and transaction IDs are NOT authentication.
import {BROADCAST,validId} from './link-packet.mjs';
import {CONTROL_PATHS,MAX_MESSAGE} from './control.mjs';
import {fallbackConfigs} from './autotune.mjs';
export const PEER=Object.freeze({PROBE:1,CONFIG:2,CONFIRM:3,HELLO:4,CHAT:5,CHAT_FULL:6,ACK:7});
const hex=b=>Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');
const bytes=s=>Uint8Array.from(s.match(/../g),v=>parseInt(v,16));
const header=29;
export function ackConfig(config){
  // Prefer the measured reverse pair when fewer than four tones are reliable.
  const count=config.mask.toString(2).replace(/0/g,'').length;
  if(count<4)return {mask:config.fallbackMask,timing:3};
  let mask=count===4?config.mask:config.fallbackMask;
  for(const bit of [4,1,64,16,2,128,8,32])if(mask.toString(2).replace(/0/g,'').length<4&&(config.mask&bit))mask|=bit;
  return {mask,timing:1};
}
export function validAckConfig(c){return c&&Number.isInteger(c.mask)&&c.mask>0&&c.mask<=255&&[2,4].includes(c.mask.toString(2).replace(/0/g,'').length)&&c.timing===(c.mask.toString(2).replace(/0/g,'').length===4?1:3);}
function validate(f){
  if(!validId(f.id)||!validId(f.source)||!(validId(f.target)||(f.type===PEER.PROBE&&f.target===BROADCAST))||f.source===f.target||!Number.isInteger(f.path)||f.path<0||f.path>=CONTROL_PATHS.length)throw Error('invalid peer address/path');
  const n=f.body.length;
  if(f.type===PEER.CHAT||f.type===PEER.CHAT_FULL){if(n<3||n>MAX_MESSAGE+2||!validAckConfig({mask:f.body[0],timing:f.body[1]}))throw Error('invalid chat payload');}
  else if(f.type===PEER.CONFIG||f.type===PEER.CONFIRM){if(n!==3)throw Error('invalid config length');fallbackConfigs({mask:f.body[0],timing:f.body[1],fallbackMask:f.body[2]});}
  else if(![PEER.PROBE,PEER.HELLO,PEER.ACK].includes(f.type)||n!==0)throw Error('invalid peer packet');
}
export function packPeer(f){f={...f,body:Uint8Array.from(f.body??[])};validate(f);const b=new Uint8Array(header+f.body.length);b.set([87,65,3,f.type]);b.set(bytes(f.id),4);b.set(bytes(f.source),12);b.set(bytes(f.target),20);b[28]=f.path;b.set(f.body,header);return b;}
export function unpackPeer(b){if(!(b instanceof Uint8Array)||b.length<header||b[0]!==87||b[1]!==65||b[2]!==3)throw Error('not a peer v3 packet');const f={type:b[3],id:hex(b.subarray(4,12)),source:hex(b.subarray(12,20)),target:hex(b.subarray(20,28)),path:b[28],body:b.slice(header)};validate(f);return f;}
// Exact expected token binds both addresses, transaction ID, ACK tone config,
// and all data bytes. SHA-256 truncation is error detection, not authentication.
export async function ackToken(f){const b=packPeer({...f,type:PEER.CHAT});return new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',b)).slice(0,8);}
