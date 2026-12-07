// Bounded ZIP STORE bundles only: no compression, encryption or paths.
import {readResearchWav} from './research-capture.mjs';
import {isReliabilityKind} from './reliability-research.mjs';
export const MAX_BUNDLE_BYTES=16*1024*1024;
const allowed=new Set(['rx.json','capture.json','recording.wav']);
const table=Uint32Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=i&1?0xedb88320^(i>>>1):i>>>1;return i>>>0;});
function crc32(a){let c=0xffffffff;for(const b of a)c=table[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
export function readDiagnosticBundle(buffer){
  if(!(buffer instanceof ArrayBuffer)||buffer.byteLength>MAX_BUNDLE_BYTES||buffer.byteLength<22)throw Error('Invalid diagnostic ZIP size');
  const d=new DataView(buffer),bytes=new Uint8Array(buffer),dec=new TextDecoder('utf-8',{fatal:true}),end=bytes.length-22;
  const u16=i=>d.getUint16(i,true),u32=i=>d.getUint32(i,true);
  if(u32(end)!==0x06054b50||u16(end+4)||u16(end+6)||u16(end+8)!==3||u16(end+10)!==3||u16(end+20))throw Error('Expected three-entry Whisper ZIP STORE bundle');
  const central=u32(end+16);if(central+u32(end+12)!==end||central>end)throw Error('Invalid ZIP directory');
  let at=0,cd=central;const entries=new Map();
  for(let i=0;i<3;i++){
    if(at+30>central||cd+46>end||u32(at)!==0x04034b50||u32(cd)!==0x02014b50)throw Error('Invalid ZIP entry');
    const flags=u16(at+6),size=u32(at+18),crc=u32(at+14),nl=u16(at+26),extra=u16(at+28),start=at+30+nl+extra;
    const cn=u16(cd+28),ce=u16(cd+30),comment=u16(cd+32),next=cd+46+cn+ce+comment;
    if((flags&~0x800)||u16(at+8)||size!==u32(at+22)||start+size>central||next>end||u16(cd+8)!==flags||u16(cd+10)||u32(cd+16)!==crc||u32(cd+20)!==size||u32(cd+24)!==size||u16(cd+34)||u32(cd+42)!==at)throw Error('Unsupported or invalid ZIP STORE entry');
    const name=dec.decode(bytes.subarray(at+30,at+30+nl));
    if(!allowed.has(name)||entries.has(name)||name!==dec.decode(bytes.subarray(cd+46,cd+46+cn)))throw Error('Unexpected ZIP entry');
    const data=bytes.subarray(start,start+size);if(crc32(data)!==crc)throw Error('ZIP CRC mismatch');entries.set(name,data);at=start+size;cd=next;
  }
  if(at!==central||cd!==end||entries.size!==3)throw Error('Invalid ZIP layout');
  const capture=JSON.parse(dec.decode(entries.get('capture.json'))),original=JSON.parse(dec.decode(entries.get('rx.json'))),wav=entries.get('recording.wav');
  const {samples,rate}=readResearchWav(wav.buffer.slice(wav.byteOffset,wav.byteOffset+wav.byteLength));
  const kind=capture?.kind;if(!isReliabilityKind(kind)&&!['probe','sweep','compare','ambient','timing','modulation','training','discovery','adaptive'].includes(kind))throw Error('Unsupported replay analysis kind');
  if(capture.rate!==rate)throw Error('ZIP WAV/capture rate mismatch');
  const positions=capture.chunkPositions;
  if(positions!=null&&(!Array.isArray(positions)||positions.length>100000||positions.some(p=>!p||!Number.isSafeInteger(p.length)||p.length<=0||(p.startFrame!=null&&(!Number.isSafeInteger(p.startFrame)||p.startFrame<0)))||positions.reduce((s,p)=>s+p.length,0)!==samples.length))throw Error('Invalid replay chunk positions');
  const options=capture.options??{};if(typeof options!=='object'||Array.isArray(options))throw Error('Invalid replay options');
  return {samples,rate,kind,options,chunkPositions:positions??null,note:typeof original?.note==='string'?original.note:'',capture:'Diagnostic ZIP replay',captureRate:original?.captureRate??null,trackSettings:original?.trackSettings??null,audioDiagnostics:original?.audioDiagnostics??null,captureContinuity:original?.captureContinuity??null,replay:{originalVersion:original?.version??null,originalType:original?.type??null,originalError:original?.error??null}};
}
