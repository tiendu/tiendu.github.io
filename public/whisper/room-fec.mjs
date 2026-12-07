// Variable-size SECDED interleave, same (8,4) words as the research PHY.
// The final group is interleaved at its actual width (no padding).
import {researchInternals as I} from './ultrasonic.mjs';
const words=Array.from({length:16},(_,i)=>I.word(i));
export function encodeRoomFec(bytes){const w=Array.from(bytes).flatMap(b=>[words[b>>4],words[b&15]]),out=[];for(let k=0;k<w.length;k+=8){const group=w.slice(k,k+8);for(let j=0;j<8;j++)for(const v of group)out.push(v[j]);}return out;}
export function decodeRoomFec(metrics,length){if(metrics.length!==length*16||!metrics.every(Number.isFinite))return null;const bytes=new Uint8Array(length);let wi=0,corrected=0;for(let k=0;k<metrics.length;){const width=Math.min(8,length*2-wi);for(let j=0;j<width;j++){const m=Array.from({length:8},(_,i)=>metrics[k+i*width+j]);let best=-Infinity,second=-Infinity,n=0;for(let v=0;v<16;v++){const s=words[v].reduce((a,b,i)=>a+(b?-1:1)*m[i],0);if(s>best){second=best;best=s;n=v;}else if(s>second)second=s;}if(best-second<1e-9)return null;corrected+=Number(words[n].some((b,i)=>b!==Number(m[i]<0)));bytes[wi>>1]|=n<<(wi%2?0:4);wi++;}k+=width*8;}return {bytes,corrected};}
export const ROOM_MIN=6,ROOM_MAX=64;
export function validRoomLength(n){return Number.isInteger(n)&&n>=ROOM_MIN&&n<=ROOM_MAX;}
export function roomBody(bytes,domain=201){if(!(bytes instanceof Uint8Array)||!validRoomLength(bytes.length))throw Error('Invalid room frame length');const c=I.crc(Uint8Array.of(bytes.length,...bytes),18500,'chirp',domain);return Uint8Array.of(...bytes,c>>>24,c>>>16&255,c>>>8&255,c&255);}
export function verifyRoomBody(decoded,length,domain=201){if(!decoded||decoded.bytes.length!==length+4)return null;const payload=decoded.bytes.slice(0,length),expected=roomBody(payload,domain);return expected.every((v,i)=>v===decoded.bytes[i])?{payload:Array.from(payload),corrected:decoded.corrected}:null;}
