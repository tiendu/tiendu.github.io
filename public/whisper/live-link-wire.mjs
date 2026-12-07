// Fixed 8-byte payload; physical CRC/FEC is outside this envelope.
// 24-bit random session ID, independent 8-bit sequences per direction.
// No authentication, encryption, addressing or persistent delivery guarantee.
export const TYPES=Object.freeze({HELLO:1,HELLO_ACK:2,DATA:3,ACK:4,POLL:5,EMPTY:6,CLOSE:7});
export const MAX_TEXT_BYTES=24,MAX_SEQUENCE=255; // seq 255 is exhausted, never wrap
const validInt=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max;
export function packLive({type,session,seq=0,body=new Uint8Array(),final=false}){
  if(!Object.values(TYPES).includes(type)||!validInt(session,0xffffff)||!session||!validInt(seq,255)||!(body instanceof Uint8Array))throw Error('Invalid link packet');
  if(type===TYPES.DATA){if(seq>=MAX_SEQUENCE||body.length<1||body.length>3||!final&&body.length!==3)throw Error('Invalid DATA');}
  else if(body.length||final||([TYPES.HELLO,TYPES.HELLO_ACK,TYPES.CLOSE].includes(type)&&seq!==0))throw Error('Invalid control packet');
  const out=new Uint8Array(8);out[0]=(type<<4)|(final?4:0)|body.length;out[1]=session>>>16;out[2]=session>>>8;out[3]=session;out[4]=seq;out.set(body,5);return out;
}
export function unpackLive(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length!==8||bytes[0]&8)throw Error('Invalid link envelope');
  const type=bytes[0]>>>4,len=bytes[0]&3,final=!!(bytes[0]&4),session=(bytes[1]<<16)|(bytes[2]<<8)|bytes[3],seq=bytes[4],body=bytes.slice(5,5+len);
  if(bytes.slice(5+len).some(v=>v!==0))throw Error('Invalid packet padding');
  packLive({type,session,seq,body,final});return {type,session,seq,body,final};
}
export function fragmentText(text){
  const bytes=new TextEncoder().encode(text);if(!bytes.length||bytes.length>MAX_TEXT_BYTES)throw Error(`Use 1–${MAX_TEXT_BYTES} UTF-8 bytes`);
  const fragments=[];for(let k=0;k<bytes.length;k+=3)fragments.push({body:bytes.slice(k,k+3),final:k+3>=bytes.length});return fragments;
}
export function randomSession(){const b=new Uint8Array(3);let id=0;while(!id){globalThis.crypto.getRandomValues(b);id=(b[0]<<16)|(b[1]<<8)|b[2];}return id;}
// Strict in-order receive; retransmissions are ACKed, never appended twice.
export class Reassembly{
  constructor(){this.next=0;this.bytes=[];this.previous=null;}
  accept(frame){
    if(frame.type!==TYPES.DATA)return {accepted:false};
    if(frame.seq===this.next-1&&this.previous&&frame.final===this.previous.final&&frame.body.length===this.previous.body.length&&frame.body.every((v,i)=>v===this.previous.body[i]))return {accepted:true,duplicate:true};
    if(frame.seq!==this.next||this.next>=MAX_SEQUENCE||this.bytes.length+frame.body.length>MAX_TEXT_BYTES)return {accepted:false};
    const bytes=[...this.bytes,...frame.body];let text;
    if(frame.final){try{text=new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(bytes));}catch{return {accepted:false};}}
    this.previous={body:frame.body.slice(),final:frame.final};this.next++;this.bytes=frame.final?[]:bytes;
    return {accepted:true,duplicate:false,...(frame.final?{text}:{})};
  }
}
