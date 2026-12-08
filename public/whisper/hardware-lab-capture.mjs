class HardwareCapture extends AudioWorkletProcessor {
 constructor(){super();this.buf=new Float32Array(2048);this.n=0;this.start=0;this.expected=null;}
 process(inputs){const x=inputs[0]?.[0];if(!x?.length){this.n=0;this.expected=null;return true;}if(this.expected!==null&&currentFrame!==this.expected)this.n=0;this.expected=currentFrame+x.length;let i=0;while(i<x.length){if(!this.n)this.start=currentFrame+i;const n=Math.min(x.length-i,this.buf.length-this.n);this.buf.set(x.subarray(i,i+n),this.n);i+=n;this.n+=n;if(this.n===this.buf.length){const samples=this.buf;this.port.postMessage({start:this.start,samples},[samples.buffer]);this.buf=new Float32Array(2048);this.n=0;}}return true;}
}
registerProcessor('hardware-capture',HardwareCapture);
