import {findRoomHeaders,decodeRoomFrame,roomFrameSeconds,makeRoomFrame,compactFrameSeconds,findCompactHeaders,decodeCompactFrame} from './reliability-research.mjs';
import {waveformFingerprint} from './diagnostic-research.mjs';
export const ROOM_BUILD='0.8.0';
export const roomFingerprint=()=>({build:ROOM_BUILD,wire:'room-v1',fixture:waveformFingerprint(makeRoomFrame(Uint8Array.of(1,2,3,4,5,6,7,8,9),48000),48000)});
// Acquire on a short window, then wait for the declared body before doing FEC.
// Fixed-capacity storage avoids copying the growing body on every callback.
// PCM gaps invalidate the candidate; no repeated full-frame scans in flight.
export class RoomScanner{
  constructor(rate,{compact=false,captureFailure=false,diagnostics=false}={}){if(!Number.isInteger(rate)||rate<44100||rate>96000)throw Error('Unsupported sample rate');this.rate=rate;this.captureFailure=captureFailure;this.diagnostics=diagnostics;this.phy=compact?'compact':'room';this.seconds=compact?compactFrameSeconds:roomFrameSeconds;this.find=compact?findCompactHeaders:findRoomHeaders;this.decode=compact?decodeCompactFrame:decodeRoomFrame;this.minScan=compact?1.15:2.2;this.scanInterval=compact?.3:.6;this.storage=new Float32Array(rate*21);this.reset();}
  get buffer(){return this.storage.subarray(0,this.used);}
  reset(){this.used=0;this.end=null;this.lastScan=null;this.pending=null;}
  push(samples,start){
    if(!(samples instanceof Float32Array)||!Number.isSafeInteger(start)||start<0||samples.length>this.rate*2||!samples.every(Number.isFinite))throw Error('Invalid room PCM chunk');
    const gap=this.end!==null&&start!==this.end;if(gap)this.reset();const r=this.rate;
    if(this.pending&&this.used+samples.length>this.storage.length){this.reset();return {gap:true,scanned:false,packets:[],stage:'reset',crcMiss:false};}
    if(!this.pending){const keep=Math.min(this.used,Math.max(0,Math.round(3.6*r)-samples.length));if(keep<this.used){this.storage.copyWithin(0,this.used-keep,this.used);this.used=keep;}}
    this.storage.set(samples,this.used);this.used+=samples.length;this.end=start+samples.length;const b=this.buffer,offset=this.end-b.length,packets=[];let scanned=false,stage='idle',crcMiss=false,failure=null,acquisition=null;
    if(this.pending){stage='body';const c=this.pending,at=c.position-offset,needed=Math.ceil((this.seconds(c.length)+.06)*r);if(at<0){this.reset();return {gap:true,scanned:false,packets,stage:'reset',crcMiss:false};}if(b.length-at>=needed){scanned=true;const packet=this.decode(b,r,{...c,startSeconds:at/r});if(packet)packets.push({...packet,position:c.position,phy:this.phy});else {crcMiss=true;failure={phy:this.phy,length:c.length,bootstrapSync:c.bootstrapSync,clockPpm:c.ppm,position:c.position,rate:r,...(this.captureFailure?{samples:b.slice(Math.max(0,at-Math.round(.12*r)),Math.min(b.length,at+needed))}:{})};}const consumed=Math.max(0,Math.min(b.length,at+Math.floor(this.seconds(c.length)*r)));this.storage.copyWithin(0,consumed,this.used);this.used-=consumed;this.pending=null;this.lastScan=null;stage=packet?'decoded':'crc-miss';}}
    else if(b.length>=Math.ceil(this.minScan*r)&&(this.lastScan===null||this.end-this.lastScan>=Math.round(this.scanInterval*r))){scanned=true;this.lastScan=this.end;acquisition=this.diagnostics?{}:null;const c=this.find(b,r,acquisition)[0];if(c){this.pending={...c,position:offset+Math.round(c.startSeconds*r)};stage='header';}}
    return {gap,scanned,packets,stage,crcMiss,...(failure?{failure}:{}),...(acquisition?{acquisition}:{})};
  }
}
