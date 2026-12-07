// Public, connectionless datagrams. PHY supplies CRC32 and SECDED.
// Eight byte header: magic, sender(32), sequence(16), fragment descriptor.
export const MAGIC=0xb1, BLOCK=12, MAX_TEXT=32, MAX_NAME=8, MAX_PARTS=4;
const enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
export function utf8(s,max){if(typeof s!=='string')throw Error('Expected text');const b=enc.encode(s);if(!b.length||b.length>max)throw Error(`Use 1–${max} UTF-8 bytes`);return b;}
export function packMessage(sender,seq,name,message){
 if(!Number.isInteger(sender)||sender<1||sender>0xffffffff||!Number.isInteger(seq)||seq<1||seq>65535)throw Error('Invalid identity');
 const n=utf8(name,MAX_NAME),m=utf8(message,MAX_TEXT),b=Uint8Array.of(n.length,...n,...m),count=Math.ceil(b.length/BLOCK);
 return Array.from({length:count},(_,i)=>Uint8Array.of(MAGIC,sender>>>24,sender>>>16,sender>>>8,sender,seq>>>8,seq,((count-1)<<4)|i,...b.slice(i*BLOCK,(i+1)*BLOCK)));
}
export function parseFrame(b){
 if(!(b instanceof Uint8Array)||b.length<9||b.length>8+BLOCK||b[0]!==MAGIC)return null;
 const sender=((b[1]<<24)|(b[2]<<16)|(b[3]<<8)|b[4])>>>0,seq=(b[5]<<8)|b[6],index=b[7]&15,count=(b[7]>>>4)+1,part=b.slice(8);
 if(!sender||!seq||count>MAX_PARTS||index>=count||(index<count-1&&part.length!==BLOCK))return null;
 return {sender,seq,index,count,part,key:`${sender}:${seq}`};
}
export function unpackMessage(parts){
 const b=Uint8Array.from(parts.flatMap(p=>Array.from(p))),n=b[0];
 if(!n||n>MAX_NAME||b.length<=1+n||b.length-1-n>MAX_TEXT)return null;
 try{return {name:dec.decode(b.slice(1,1+n)),text:dec.decode(b.slice(1+n))};}catch{return null;}
}
