// Room-v2 envelope over the unchanged room-v1 physical modem. Plaintext.
import {pinBytes,readPin,randomPin,randomRoomSession} from './room-wire.mjs';
export {pinBytes,readPin,randomPin,randomRoomSession};
export const N=Object.freeze({BEACON:17,JOIN:18,ACCEPT:19,READY:20,POLL:21,UP:22,ACK:23,EMPTY:24,GROUP:25,CHECK:26,GACK:27,MISS:28,CLOSE:29,LEAVE:30,NOTICE:31,INVITE:32,WINDOW:33});
export const HOST=0,ALL=255,GUEST=254,CAPACITY=4,MAX_TEXT=512,MAX_BLOCK=55;
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true}),int=(x,m)=>Number.isInteger(x)&&x>=0&&x<=m,member=x=>int(x,253)&&x>0;
export const nameBytes=s=>{const b=enc.encode(String(s).trim());if(!b.length||b.length>16)throw Error('Name must be 1–16 UTF-8 bytes');return b;};
export const nameText=b=>{if(!b.length||b.length>16)throw Error('Invalid name');return dec.decode(b);};
export const nonce=()=>crypto.getRandomValues(new Uint8Array(4));
export const equal=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
export function pack(p){const {type,room,src,dst,seq=0,final=false,body=new Uint8Array()}=p;if(!Object.values(N).includes(type)||!int(room,0xffffff)||!room||!int(seq,65535)||!(body instanceof Uint8Array)||body.length>56)throw Error('Invalid nearby envelope');
 const h=src===HOST,m=member(src),to=member(dst),b=body.length;let ok=false;
 switch(type){case N.INVITE:ok=h&&dst===ALL&&b===2&&body[0]>=1&&body[0]<4&&body[1]===4;break;
 case N.WINDOW:ok=h&&dst===ALL&&b>=1&&b<=3&&body.every(member)&&new Set(body).size===b;break;
 case N.BEACON:ok=h&&dst===ALL&&b>=2&&b<=18&&body[0]>=1&&body[0]<=4&&body[1]===4; if(ok&&b>2)nameText(body.slice(2));break;
 case N.JOIN:ok=src===GUEST&&dst===HOST&&b>=8&&b<=23;if(ok){readPin(body.slice(0,3));nameText(body.slice(7));}break;
 case N.ACCEPT:ok=h&&dst===GUEST&&b===8&&member(body[4])&&body[7]>=2&&body[7]<=4;break;
 case N.READY:ok=m&&dst===HOST&&b===4;break;
 case N.POLL:ok=h&&to&&b===1&&body[0]>=1&&body[0]<=4;break;
 case N.CHECK:ok=h&&to&&b===0;break;
 case N.UP:ok=m&&dst===HOST&&b>=1&&b<=55;break;
 case N.GROUP:ok=h&&dst===ALL&&b>=2&&(body[0]===HOST||member(body[0]));break;
 case N.ACK:ok=h&&to&&b===0;break;
 case N.EMPTY:case N.GACK:case N.MISS:case N.LEAVE:ok=m&&dst===HOST&&b===0;break;
 case N.CLOSE:ok=h&&(to||dst===ALL)&&b===0;break;
 case N.NOTICE:ok=h&&dst===ALL&&b>=4&&b<=19&&[1,2].includes(body[0])&&member(body[1])&&body[2]>=1&&body[2]<=4;if(ok)nameText(body.slice(3));break;}
 if(!ok||final&&![N.UP,N.GROUP].includes(type))throw Error('Invalid nearby packet');return Uint8Array.of(type|(final?128:0),room>>>16,room>>>8,room,src,dst,seq>>>8,seq,...body);
}
export function unpack(b){if(!(b instanceof Uint8Array)||b.length<8||b.length>64)throw Error('Invalid length');const p={type:b[0]&127,final:!!(b[0]&128),room:(b[1]<<16)|(b[2]<<8)|b[3],src:b[4],dst:b[5],seq:(b[6]<<8)|b[7],body:b.slice(8)};pack(p);return p;}
export function parse(b){try{return unpack(b);}catch{return null;}}
export function fragments(bytes,block=MAX_BLOCK){if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>530||!int(block,MAX_BLOCK)||!block)throw Error('Invalid fragments');const a=[];for(let k=0;k<bytes.length;k+=block)a.push({body:bytes.slice(k,k+block),final:k+block>=bytes.length});return a;}
export function textBytes(text){const b=enc.encode(text);if(!b.length||b.length>MAX_TEXT)throw Error('Use 1–512 UTF-8 bytes');return b;}
export function groupBytes(name,text){const n=nameBytes(name),b=textBytes(text);return Uint8Array.of(n.length,...n,...b);}
export function groupText(b){const n=b[0];if(!Number.isInteger(n)||n<1||n>16||b.length<=1+n||b.length>1+n+MAX_TEXT)throw Error('Invalid group text');return {name:nameText(b.slice(1,1+n)),text:dec.decode(b.slice(1+n))};}
export class Assembly{constructor(next=0,limit=MAX_TEXT){this.next=next;this.limit=limit;this.bytes=[];this.last=null;}
 accept(p){if(p.seq===this.next-1&&this.last&&this.last.final===p.final&&equal(this.last.body,p.body))return {ok:true,duplicate:true};if(p.seq!==this.next||this.next>=65535||this.bytes.length+p.body.length>this.limit)return {ok:false};const b=Uint8Array.from([...this.bytes,...p.body]);this.last={body:p.body.slice(),final:p.final};this.next++;this.bytes=p.final?[]:Array.from(b);return {ok:true,...(p.final?{complete:b}:{})};}}
