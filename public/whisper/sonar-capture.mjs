// Never monitor microphone audio through the speakers. The output stays zero.
class SonarCapture extends AudioWorkletProcessor {
  constructor(options) {
    super(); this.n=options.processorOptions.period; this.buf=new Float32Array(this.n); this.used=0; this.expected=null;
  }
  process(inputs) {
    const x=inputs[0]?.[0];
    if(!x?.length) { if(this.expected!==null)this.port.postMessage({gap:true}); this.used=0; this.expected=null; return true; }
    if(this.expected!==null && currentFrame!==this.expected) {this.used=0;this.port.postMessage({gap:true});}
    this.expected=currentFrame+x.length;
    for(let i=0;i<x.length;) {
      if(!this.used)this.start=currentFrame+i;
      const size=Math.min(x.length-i,this.n-this.used); this.buf.set(x.subarray(i,i+size),this.used); this.used+=size;i+=size;
      if(this.used===this.n) {const samples=this.buf;this.port.postMessage({start:this.start,samples},[samples.buffer]);this.buf=new Float32Array(this.n);this.used=0;}
    }
    return true;
  }
}
registerProcessor('whisper-sonar-capture',SonarCapture);
