import {scanLiveFrames,LIVE_FRAME_SECONDS,makeLiveFrame} from './reliability-research.mjs';
import {waveformFingerprint} from './diagnostic-research.mjs';
export const LIVE_BUILD='0.7.16';
export const liveFingerprint=()=>({build:LIVE_BUILD,fixture:waveformFingerprint(makeLiveFrame(Uint8Array.of(1,2,3,4,5,6,7,8),48000),48000)});
// Bounded rolling PCM; full-frame scan every 0.75 seconds. Position is render
// clock samples. A gap resets the buffer instead of fabricating missing audio.
export class LiveScanner{
  constructor(rate,{scan=scanLiveFrames}={}){if(!Number.isInteger(rate)||rate<44100||rate>96000)throw Error('Unsupported sample rate');this.rate=rate;this.scan=scan;this.reset();}
  reset(){this.buffer=new Float32Array(0);this.end=null;this.lastScan=null;this.seen=[];}
  push(samples,start){
    if(!(samples instanceof Float32Array)||!Number.isSafeInteger(start)||start<0||samples.length>this.rate*2||!samples.every(Number.isFinite))throw Error('Invalid live PCM chunk');
    const gap=this.end!==null&&start!==this.end;if(gap)this.reset();
    const keep=Math.min(this.buffer.length,Math.round(this.rate*8)-samples.length),buf=new Float32Array(keep+samples.length);buf.set(this.buffer.subarray(this.buffer.length-keep));buf.set(samples,keep);this.buffer=buf;this.end=start+samples.length;
    if(buf.length<Math.ceil(this.rate*(LIVE_FRAME_SECONDS+.08))||this.lastScan!==null&&this.end-this.lastScan<Math.round(.75*this.rate))return {gap,scanned:false,packets:[]};
    this.lastScan=this.end;const offset=this.end-buf.length;this.seen=this.seen.filter(v=>v>=offset-this.rate);
    const packets=[];for(const p of this.scan(buf,this.rate)){const position=offset+Math.round(p.startSeconds*this.rate);if(this.seen.some(v=>Math.abs(v-position)<.25*this.rate))continue;this.seen.push(position);packets.push({...p,position});}
    return {gap,scanned:true,packets};
  }
}
