// Experimental plaintext room admission. PIN, CRC, session ID and ACKs are
// not authentication. Do not use for private messages. No secrets persisted.
export const ROOM_TYPES=Object.freeze({JOIN:1,ACCEPT:2,READY:3,DATA:4,ACK:5,POLL:6,EMPTY:7,CLOSE:8});
export const MAX_ROOM_TEXT=512,ROOM_BLOCK=58,ROOM_QUEUE=32,ROOM_SEQ_MAX=65535;
const T=ROOM_TYPES,integer=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max;
export function randomPin(){const a=new Uint32Array(1);do{globalThis.crypto.getRandomValues(a);}while(a[0]>=4294000000);return String(a[0]%1000000).padStart(6,'0');}
export function randomRoomSession(){const b=new Uint8Array(3);let n=0;while(!n){globalThis.crypto.getRandomValues(b);n=(b[0]<<16)|(b[1]<<8)|b[2];}return n;}
export function pinBytes(pin){if(typeof pin!=='string'||!/^\d{6}$/.test(pin))throw Error('Enter six digits');const n=Number(pin);return Uint8Array.of(n>>>16,n>>>8,n);}
export function readPin(bytes){if(bytes.length!==3)throw Error('Invalid PIN');const n=(bytes[0]<<16)|(bytes[1]<<8)|bytes[2];if(n>999999)throw Error('Invalid PIN');return String(n).padStart(6,'0');}
export function packRoom({type,session,seq=0,body=new Uint8Array(),final=false}){
  if(!Object.values(T).includes(type)||!integer(session,0xffffff)||!session||!integer(seq,ROOM_SEQ_MAX)||!(body instanceof Uint8Array))throw Error('Invalid room packet');
  if(type===T.DATA){if(seq===ROOM_SEQ_MAX||!body.length||body.length>ROOM_BLOCK)throw Error('Invalid DATA');}
  else if(final||type===T.JOIN&&(seq!==0||body.length!==3)||type!==T.JOIN&&body.length||[T.ACCEPT,T.READY,T.CLOSE].includes(type)&&seq!==0)throw Error('Invalid room control');
  if(type===T.JOIN)readPin(body);return Uint8Array.of(type|(final?128:0),session>>>16,session>>>8,session,seq>>>8,seq,...body);
}
export function unpackRoom(bytes){if(!(bytes instanceof Uint8Array)||bytes.length<6||bytes.length>64)throw Error('Invalid room envelope');const p={type:bytes[0]&127,final:!!(bytes[0]&128),session:(bytes[1]<<16)|(bytes[2]<<8)|bytes[3],seq:(bytes[4]<<8)|bytes[5],body:bytes.slice(6)};packRoom(p);return p;}
export function fragmentRoomText(text,block=ROOM_BLOCK){if(!integer(block,ROOM_BLOCK)||block<1)throw Error('Invalid block size');const bytes=new TextEncoder().encode(text);if(!bytes.length||bytes.length>MAX_ROOM_TEXT)throw Error('Use 1–512 UTF-8 bytes');const out=[];for(let k=0;k<bytes.length;k+=block)out.push({body:bytes.slice(k,k+block),final:k+block>=bytes.length});return out;}
export class RoomReassembly{
  constructor(){this.next=0;this.bytes=[];this.previous=null;}
  accept(p){if(p.type!==T.DATA)return {accepted:false};if(p.seq===this.next-1&&this.previous&&p.final===this.previous.final&&p.body.length===this.previous.body.length&&p.body.every((v,i)=>v===this.previous.body[i]))return {accepted:true,duplicate:true};if(p.seq!==this.next||this.next>=ROOM_SEQ_MAX||this.bytes.length+p.body.length>MAX_ROOM_TEXT)return {accepted:false};const bytes=[...this.bytes,...p.body];let text;if(p.final){try{text=new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(bytes));}catch{return {accepted:false};}}this.previous={body:p.body.slice(),final:p.final};this.next++;this.bytes=p.final?[]:bytes;return {accepted:true,duplicate:false,...(p.final?{text}:{})};}
}
