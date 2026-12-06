import {RATE,MAX_SECONDS,probeFrame,decode} from './modem.mjs';
// Bounded half-duplex receiver: search overlapping windows, then wait for the
// advertised body length. CRC validates each completed packet, not its sender.
export class LiveReceiver {
  constructor(rate){this.rate=rate;this.buffer=new Float32Array(Math.ceil(rate*MAX_SECONDS));this.length=0;this.scanAt=Math.ceil(rate);this.pending=null;}
  push(samples){
    const a=samples.subarray(0,this.buffer.length-this.length);this.buffer.set(a,this.length);this.length+=a.length;
    if(this.pending&&this.length>=this.pending.end){
      const p=this.pending;this.pending=null;
      try{return {type:'packet',result:decode(this.buffer.subarray(p.offset,this.length),this.rate)};}
      catch(e){this.scanAt=this.length+Math.ceil(this.rate*.5);return {type:'retry',error:e.message};}
    }
    if(!this.pending&&this.length>=this.scanAt){
      this.scanAt=this.length+Math.ceil(this.rate*.2);
      const offset=Math.max(0,this.length-Math.ceil(this.rate*2.5));
      const h=probeFrame(this.buffer.subarray(offset,this.length),this.rate);
      if(h){
        const start=offset+Math.floor(h.startSample*this.rate/RATE),end=offset+Math.ceil(h.endSample*this.rate/RATE)+Math.ceil(this.rate*.08+Math.max(0,h.endSample-h.bodyStart)*this.rate/RATE*.004);
        this.pending={offset:Math.max(0,start-Math.ceil(this.rate*.08)),end};
        if(this.length>=end)return this.push(new Float32Array(0));
        return {type:'header',bytes:h.bytes,profile:h.profile,syncScore:h.syncScore};
      }
    }
    return null;
  }
  finish(){return decode(this.buffer.subarray(0,this.length),this.rate);}
}
