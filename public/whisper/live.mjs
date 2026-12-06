import {RATE,MAX_SECONDS} from './modem.mjs';
import {bandModem} from './bands.mjs';
// Scan overlapping windows, but never rediscover an already rejected preamble.
// Keep the validated header and its exact input origin for the fast decode path.
export class LiveReceiver {
  constructor(rate,band='compatible'){this.rate=rate;this.band=band;this.modem=bandModem(band);this.buffer=new Float32Array(Math.ceil(rate*MAX_SECONDS));this.length=0;this.scanAt=Math.ceil(rate);this.scanFrom=0;this.pending=null;this.detected=0;this.failed=0;this.scanWindows=0;this.windowsWithSync=0;this.bestSyncScore=0;this.lastStage="waiting for audio";}
  stats(){return {detected:this.detected,failed:this.failed,scanWindows:this.scanWindows,windowsWithSync:this.windowsWithSync,bestSyncScore:this.bestSyncScore,lastStage:this.lastStage};}
  push(samples){
    const a=samples.subarray(0,this.buffer.length-this.length);this.buffer.set(a,this.length);this.length+=a.length;
    if(this.pending&&this.length>=this.pending.end){
      const p=this.pending;this.pending=null;
      try{const result=this.modem.decode(this.buffer.subarray(p.offset,this.length),this.rate,p.header);this.lastStage='crc valid';return {type:'packet',result,...this.stats()};}
      catch(e){this.lastStage="body rejected";this.failed++;this.scanFrom=Math.max(this.scanFrom,p.start+Math.ceil(this.rate*.12));this.scanAt=this.length;return {type:'retry',error:e.message,...this.stats()};}
    }
    if(!this.pending&&this.length>=this.scanAt){
      this.scanAt=this.length+Math.ceil(this.rate*.2);
      const offset=Math.max(this.scanFrom,this.length-Math.ceil(this.rate*(this.band==='quiet'?3.5:2.5)),0);
      const scan={};const h=this.modem.probeFrame(this.buffer.subarray(offset,this.length),this.rate,scan);this.scanWindows++;if(scan.syncCandidates)this.windowsWithSync++;this.bestSyncScore=Math.max(this.bestSyncScore,scan.bestSyncScore);this.lastStage=scan.stage;
      if(h){
        const start=offset+Math.floor(h.startSample*this.rate/RATE),end=offset+Math.ceil(h.endSample*this.rate/RATE)+Math.ceil(this.rate*.08+Math.max(0,h.endSample-h.bodyStart)*this.rate/RATE*.004);
        this.pending={offset,start,end,header:h};this.detected++;
        if(this.length>=end)return this.push(new Float32Array(0));
        return {type:'header',bytes:h.bytes,profile:h.profile,wireVersion:h.wireVersion,training:h.training?.tones??null,syncScore:h.syncScore,...this.stats()};
      }
      return {type:'scan',...this.stats()};
    }
    return null;
  }
  finish(){
    // Prefer pending frame, then recover a valid frame in the complete recording.
    if(this.pending)try{const result=this.modem.decode(this.buffer.subarray(this.pending.offset,this.length),this.rate,this.pending.header);this.lastStage="crc valid (manual finish)";return result;}catch{}
    const result=this.modem.decode(this.buffer.subarray(0,this.length),this.rate);this.lastStage="crc valid (manual finish)";return result;
  }
}
