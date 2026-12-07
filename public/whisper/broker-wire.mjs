// Independent v0.9 datagrams. CRC/FEC supplied by the unchanged room PHY.
export const T=Object.freeze({INVITE:40,JOIN:41,ACCEPT:42,WINDOW:43,UP:44,EVENT:45,SYNC:46,LEAVE:47,CLOSE:48});
export const HOST=0,ALL=255,GUEST=254,MAX_TEXT=512,BLOCK=12,MAX_BLOCK=26,MAX_MEMBERS=3;
export const u16=n=>[n>>>8,n&255],read16=(b,i=0)=>(b[i]<<8)|b[i+1];
const int=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
const member=n=>int(n,1,253),enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
export function textBytes(s,max=MAX_TEXT){if(typeof s!=='string')throw Error('Invalid text');const b=enc.encode(s);if(!b.length||b.length>max)throw Error(`Use 1–${max} UTF-8 bytes`);return b;}
export const text=b=>dec.decode(b);
export function fragments(b,size=BLOCK){if(!(b instanceof Uint8Array)||!b.length||b.length>530||!int(size,1,MAX_BLOCK))throw Error('Invalid fragments');const n=Math.ceil(b.length/size);return Array.from({length:n},(_,i)=>Uint8Array.of(i,n,...b.slice(i*size,(i+1)*size)));}
const frag=(b,at)=>b.length>=at+3&&b.length<=at+2+MAX_BLOCK&&b[at+1]>0&&b[at+1]<=45&&b[at]<b[at+1];
export function parse(b){try{if(!(b instanceof Uint8Array)||b.length<8||b.length>64)return null;const [type,a,c,d,src,dst]=b,room=(a<<16)|(c<<8)|d,id=read16(b,6),body=b.slice(8);if(!room)return null;const h=src===HOST,m=member(src),l=body.length;let ok=false;
 switch(type){case T.INVITE:ok=h&&dst===ALL&&id>0&&l===0;break;case T.JOIN:ok=src===GUEST&&dst===HOST&&id>0&&l>=8&&l<=23&&((body[0]<<16)|(body[1]<<8)|body[2])<=999999; if(ok)text(body.slice(7));break;
 case T.ACCEPT:ok=h&&dst===GUEST&&id>0&&l===9&&member(body[4])&&read16(body,5)>0&&read16(body,5)<=read16(body,7)+1;break;
 case T.WINDOW:ok=h&&dst===ALL&&l>=5&&l<=7&&read16(body)>0&&read16(body)<=read16(body,2)+1&&body.slice(4).every(member)&&new Set(body.slice(4)).size===l-4;break;
 case T.UP:ok=m&&dst===HOST&&id>0&&frag(body,0);break;
 case T.EVENT:ok=h&&dst===ALL&&id>0&&l>=6&&(body[0]===HOST||member(body[0]))&&read16(body,1)>0&&frag(body,3);break;
 case T.SYNC:ok=m&&dst===HOST&&l===4&&id>0;break;
 case T.LEAVE:ok=m&&dst===HOST&&l===0;break;case T.CLOSE:ok=h&&dst===ALL&&l===0;break;}
 return ok?{type,room,src,dst,id,body}:null;}catch{return null;}}
export function pack({type,room,src,dst,id=0,body=new Uint8Array()}){if(!int(room,1,0xffffff)||!int(src,0,255)||!int(dst,0,255)||!int(id,0,65535)||!(body instanceof Uint8Array))throw Error('Invalid datagram');const b=Uint8Array.of(type,room>>>16,room>>>8,room,src,dst,...u16(id),...body);if(!parse(b))throw Error('Invalid datagram');return b;}
export const eq=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
// Indexed reassembly: no dependency on earlier messages or earlier fragments.
export class Assembly{constructor(limit=530){this.limit=limit;this.parts=new Map();this.total=null;this.bytes=0;}
 add(b){const [i,n]=b,part=b.slice(2);if(!frag(b,0)||this.total!==null&&this.total!==n)return null;this.total=n;if(this.parts.has(i)){if(!eq(this.parts.get(i),part))return null;}else{if(this.bytes+part.length>this.limit)return null;this.parts.set(i,part);this.bytes+=part.length;}if(this.parts.size!==n)return null;const out=new Uint8Array(this.bytes);let at=0;for(let k=0;k<n;k++){const p=this.parts.get(k);if(!p)return null;out.set(p,at);at+=p.length;}return out;}}
