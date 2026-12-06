// AudioWorklet: capture mono PCM in bounded chunks; flush on request.
class WhisperCapture extends AudioWorkletProcessor {
  constructor(){super();this.chunk=new Float32Array(2048);this.used=0;this.active=true;this.port.onmessage=e=>{if(e.data==='stop'){this.active=false;this.flush();this.port.postMessage({done:true});}};}
  flush(){if(!this.used)return;const a=this.chunk.slice(0,this.used);this.port.postMessage({samples:a},[a.buffer]);this.used=0;}
  process(inputs){if(!this.active)return true;const a=inputs[0]?.[0];if(a)for(const x of a){this.chunk[this.used++]=x;if(this.used===this.chunk.length)this.flush();}return true;}
}
registerProcessor('whisper-capture',WhisperCapture);
