// Whisper v2. Header is protected separately; body CRC also binds the header.
export const TYPES=Object.freeze({DATA:0,HAVE:1,WANT:2,REPAIR:3});
export const PROFILES=Object.freeze([28,21,14]);
export const BANKS=Object.freeze([[18000,18250,18500,18750],[18125,18375,18625,18875],[18000,18150,18300,18450]].map(Object.freeze));
export const HEADER=12, BLOCK=16, MAX_TEXT=64, MAX_NAME=8, MAX_K=5, MAX_BODY=16;
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
export const keyOf=(sender,seq)=>`${sender}:${seq}`;
export function utf8(s,max){const b=enc.encode(s);if(typeof s!=='string'||!b.length||b.length>max)throw Error(`Use 1–${max} UTF-8 bytes`);return b;}
export const u16=(b,i)=>(b[i]<<8)|b[i+1];
export const u32=(b,i)=>((b[i]<<24)|(b[i+1]<<16)|(b[i+2]<<8)|b[i+3])>>>0;
export const bytes16=v=>[v>>>8&255,v&255];
export const bytes32=v=>[v>>>24,v>>>16&255,v>>>8&255,v&255];
export function crc16(b){let c=0xffff;for(const v of b){c^=v<<8;for(let i=0;i<8;i++)c=((c<<1)^((c&0x8000)?0x1021:0))&65535;}return c;}
export function crc32(b){let c=0xffffffff;for(const v of b){c^=v;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
export function parseHeader(b){if(!(b instanceof Uint8Array)||b.length!==HEADER||(b[0]&0xf0)!==0xa0||crc16(b.subarray(0,10))!==u16(b,10))return null;
 const type=(b[0]>>2)&3,profile=b[0]&3,sender=u32(b,1),seq=u16(b,5),index=b[7],k=b[8]&15,bank=b[8]>>>4,length=b[9];
 if(profile>2||bank>=BANKS.length||(bank===2&&profile===2)||!sender||!seq||!length||length>MAX_BODY)return null;
 if(type===TYPES.DATA||type===TYPES.REPAIR){if(k<1||k>MAX_K||index>=2*k||(k>1&&length!==BLOCK)||(k===1&&length<8))return null;}
 else if(index||k||bank||profile>1||length!==(type===TYPES.HAVE?13:9))return null;
 return {type,profile,bank,sender,seq,index,k,length,key:keyOf(sender,seq),header:b};
}
export function packFrame({type,profile=0,bank=0,sender,seq,index=0,k=0,body}){if(!Number.isInteger(sender)||sender<1||sender>0xffffffff||!Number.isInteger(seq)||seq<1||seq>65535||!Number.isInteger(type)||type<0||type>3||!Number.isInteger(profile)||profile<0||profile>2||!Number.isInteger(index)||index<0||index>255||!Number.isInteger(bank)||bank<0||bank>=BANKS.length||!Number.isInteger(k)||k<0||k>15||!(body instanceof Uint8Array))throw Error('Invalid frame');
 const h=Uint8Array.of(0xa0|(type<<2)|profile,...bytes32(sender),...bytes16(seq),index,k|(bank<<4),body.length);const header=Uint8Array.of(...h,...bytes16(crc16(h)));if(!parseHeader(header))throw Error('Invalid header');return Uint8Array.of(...header,...body);
}
// DATA and REPAIR have identical body codewords for the same profile/shard.
// Relay flag and bank remain independently CRC16 protected in the physical header.
export function canonicalHeader(h){if(h.type!==TYPES.REPAIR&&!h.bank)return h.header;const b=h.header.slice();if(h.type===TYPES.REPAIR)b[0]&=0xf3;b[8]&=15;b.set(bytes16(crc16(b.subarray(0,10))),10);return b;}
export function bodyChecksum(h,body=h.body){return crc32(Uint8Array.of(...canonicalHeader(h),...body));}
export function parseFrame(b){if(!(b instanceof Uint8Array)||b.length<HEADER)return null;const h=parseHeader(b.slice(0,HEADER));return h&&b.length===HEADER+h.length?{...h,body:b.slice(HEADER)}:null;}
export function envelope(name,text){const n=utf8(name,MAX_NAME),m=utf8(text,MAX_TEXT),b=Uint8Array.of(n.length,m.length,...n,...m);return Uint8Array.of(...b,...bytes32(crc32(b)));}
export function openEnvelope(b){const n=b[0],m=b[1],end=2+n+m;if(!n||n>MAX_NAME||!m||m>MAX_TEXT||end+4>b.length||crc32(b.subarray(0,end))!==u32(b,end)||b.subarray(end+4).some(x=>x!==0))return null;try{return {name:dec.decode(b.subarray(2,2+n)),text:dec.decode(b.subarray(2+n,end))};}catch{return null;}}
// Systematic Cauchy erasure code over GF(256), polynomial 0x11d.
const exp=new Uint8Array(512),log=new Uint8Array(256);{let v=1;for(let i=0;i<255;i++){exp[i]=v;log[v]=i;v<<=1;if(v&256)v^=0x11d;}for(let i=255;i<512;i++)exp[i]=exp[i-255];}
const mul=(a,b)=>a&&b?exp[log[a]+log[b]]:0,inv=a=>{if(!a)throw Error('Singular matrix');return exp[255-log[a]];};
const row=(k,i)=>Uint8Array.from({length:k},(_,j)=>i<k?Number(i===j):inv((i-k)^(16+j)));
export function encodeShards(b){const k=Math.ceil(b.length/BLOCK);if(k<1||k>MAX_K)throw Error('Message too large');if(k===1)return [b.slice(),b.slice()];const d=Array.from({length:k},(_,i)=>{const p=new Uint8Array(BLOCK);p.set(b.subarray(i*BLOCK,(i+1)*BLOCK));return p;});return [...d,...Array.from({length:k},(_,i)=>{const a=row(k,k+i);return Uint8Array.from({length:BLOCK},(_,j)=>d.reduce((v,p,l)=>v^mul(a[l],p[j]),0));})];}
export function reconstruct(k,parts){if(!Number.isInteger(k)||k<1||k>MAX_K||parts.size<k)return null;const selected=[...parts].filter(([i,p])=>Number.isInteger(i)&&i>=0&&i<2*k&&p instanceof Uint8Array&&(k===1?p.length>=8&&p.length<=BLOCK:p.length===BLOCK)).slice(0,k);if(selected.length!==k)return null;if(k===1)return selected[0][1].slice();
 const a=selected.map(([i,p])=>Uint8Array.of(...row(k,i),...p));for(let j=0;j<k;j++){const at=a.findIndex((r,i)=>i>=j&&r[j]);if(at<0)return null;[a[j],a[at]]=[a[at],a[j]];const v=inv(a[j][j]);for(let l=j;l<k+BLOCK;l++)a[j][l]=mul(a[j][l],v);for(let i=0;i<k;i++)if(i!==j){const f=a[i][j];for(let l=j;l<k+BLOCK;l++)a[i][l]^=mul(f,a[j][l]);}}return Uint8Array.from(a.flatMap(r=>Array.from(r.subarray(k))));
}
export function haveBody(origin,base,mask,quality={}){return Uint8Array.of(...bytes32(origin),...bytes16(base),...bytes16(mask),quality.profile??0,quality.n??0,quality.good??0,quality.correction??255,quality.bank??quality.flags??0);}
export function readHave(b){if(b.length!==13)return null;const origin=u32(b,0),base=u16(b,4),mask=u16(b,6),[profile,n,good,correction,flags]=b.subarray(8);if(!origin||!base||!mask||profile>2||good>n||flags>=BANKS.length||(flags===2&&profile===2)||base+15>65550)return null;return {origin,base,mask,profile,n,good,correction,flags};}
export function wantBody(origin,seq,k,mask){return Uint8Array.of(...bytes32(origin),...bytes16(seq),k,...bytes16(mask));}
export function readWant(b){if(b.length!==9)return null;const origin=u32(b,0),seq=u16(b,4),k=b[6],mask=u16(b,7);return origin&&seq&&k<=MAX_K&&(k?mask<1<<(2*k):mask===0)?{origin,seq,k,mask}:null;}
