// AudioWorklet: capture mono PCM in bounded chunks; attach render-frame positions.
class WhisperCapture extends AudioWorkletProcessor {
  constructor(){super();this.chunk=new Float32Array(2048);this.used=0;this.active=true;this.sequence=0;this.startFrame=null;this.lastEnd=null;this.noInputFrames=0;this.port.onmessage=e=>{if(e.data==='stop'&&this.active){this.active=false;this.flush();this.port.postMessage({done:true,nextSequence:this.sequence,lastEndFrame:this.lastEnd,noInputFrames:this.noInputFrames});}};}
  flush(){if(!this.used)return;const a=this.chunk.slice(0,this.used);this.port.postMessage({samples:a,startFrame:this.startFrame,sequence:this.sequence++,noInputFrames:this.noInputFrames},[a.buffer]);this.used=0;this.startFrame=null;}
  process(inputs,outputs){if(!this.active)return true;const a=inputs[0]?.[0];if(!a?.length){this.flush();if(this.lastEnd!==null)this.noInputFrames+=outputs?.[0]?.[0]?.length??128;return true;}
    if(this.lastEnd!==null&&currentFrame!==this.lastEnd)this.flush();
    for(let i=0;i<a.length;i++){if(!this.used)this.startFrame=currentFrame+i;this.chunk[this.used++]=a[i];if(this.used===this.chunk.length)this.flush();}this.lastEnd=currentFrame+a.length;return true;}
}
registerProcessor('whisper-capture',WhisperCapture);
