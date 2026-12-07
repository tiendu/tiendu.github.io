import {RATE} from './modem.mjs';
import {bandModem,BAND_GAIN,validBand} from './bands.mjs';
import {CONTROL_PROFILE} from './control.mjs';
const abortError=()=>Error('Link stopped');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
// Continuous mic capture, but only forward PCM during receive slots. Never
// play microphone audio to the speaker. A fresh worker bounds each RX buffer.
export class AcousticIO {
  constructor(){this.closed=false;this.rx=null;this.tx=null;this.captureMode='';this.turnaround=500;this.lastPCM=0;this.rxStats={};}
  async open(){
    if(!navigator.mediaDevices?.getUserMedia)throw Error('Microphone needs HTTPS or localhost');
    const C=window.AudioContext||window.webkitAudioContext;if(!C)throw Error('Web Audio unavailable');
    // Both permission request and context resume are initiated in the tap handler.
    const request=navigator.mediaDevices.getUserMedia({audio:{channelCount:{ideal:1},autoGainControl:{ideal:false},echoCancellation:{ideal:false},noiseSuppression:{ideal:false}},video:false});
    let resume;try{this.ctx=new C();resume=this.ctx.resume().then(()=>null,e=>e);}catch(e){request.then(s=>s.getTracks().forEach(t=>t.stop()),()=>{});this.close();throw e;}
    try{
      const stream=await request;if(this.closed){stream.getTracks().forEach(t=>t.stop());throw abortError();}this.stream=stream;
      let timer;const error=await Promise.race([resume,new Promise(resolve=>{timer=setTimeout(()=>resolve(Error('AudioContext resume timed out')),5000);})]);clearTimeout(timer);if(error)throw error;if(this.closed)throw abortError();
      if(this.ctx.state!=='running')throw Error(`AudioContext ${this.ctx.state}; keep the page in foreground and retry`);
      this.rate=this.ctx.sampleRate;this.input=this.ctx.createMediaStreamSource(stream);
      const forward=samples=>{if(this.closed||!samples?.length)return;this.lastPCM=Date.now();if(!this.rx)return;const a=samples.slice();this.rx.worker.postMessage({type:'samples',samples:a},[a.buffer]);};
      try{if(!this.ctx.audioWorklet)throw Error('AudioWorklet unavailable');let workletTimer;try{await Promise.race([this.ctx.audioWorklet.addModule('./capture.mjs'),new Promise((_,reject)=>{workletTimer=setTimeout(()=>reject(Error('AudioWorklet load timed out')),5000);})]);}finally{clearTimeout(workletTimer);}if(this.closed)throw abortError();this.node=new AudioWorkletNode(this.ctx,'whisper-capture');this.node.port.onmessage=e=>forward(e.data.samples);this.captureMode='AudioWorklet';}
      catch(e){if(this.closed||!this.ctx.createScriptProcessor)throw e;this.node=this.ctx.createScriptProcessor(2048,1,1);this.node.onaudioprocess=e=>{e.outputBuffer.getChannelData(0).fill(0);forward(e.inputBuffer.getChannelData(0));};this.captureMode='ScriptProcessor';}
      this.silent=this.ctx.createGain();this.silent.gain.value=0;this.input.connect(this.node).connect(this.silent).connect(this.ctx.destination);
      stream.getTracks().forEach(t=>t.addEventListener('ended',()=>this.close()));
    }catch(e){this.close();throw e;}
  }
  receive(ms,bands=['compatible'],{expected=null,extend=false}={}){
    if(this.closed)return Promise.reject(abortError());if(this.rx||this.tx)return Promise.reject(Error('audio link busy'));
    return new Promise((resolve,reject)=>{
      const worker=new Worker('./decoder-worker.mjs',{type:'module'});this.rxStats={};const r={worker,resolve,reject,timer:null,pending:false};this.rx=r;
      const finish=(result,error)=>{if(this.rx!==r)return;this.rx=null;clearTimeout(r.timer);clearTimeout(r.watchdog);worker.terminate();error?reject(error):resolve(result);};
      r.finish=finish;worker.onmessage=({data})=>{const band=data.band??data.result?.band;if(band&&data.scanWindows!==undefined)this.rxStats[band]={scanWindows:data.scanWindows,bestSyncScore:data.bestSyncScore,detected:data.detected,failed:data.failed,lastStage:data.lastStage};if(data.type==='header'){r.pending=true;if(extend){clearTimeout(r.timer);r.timer=setTimeout(()=>finish(null),85000);}}else if(data.type==='retry'){r.pending=false;if(extend){clearTimeout(r.timer);r.timer=setTimeout(()=>finish(null),300);}}if(data.type==='packet'||data.type==='fast-ack')finish(data.result);else if(data.type==='error')finish(null,Error(data.error));};worker.onerror=e=>finish(null,Error(e.message||'Decoder worker failed'));
      worker.postMessage({type:'start',rate:this.rate,bands,expected});r.timer=setTimeout(()=>finish(null),ms);r.watchdog=setTimeout(()=>{if(Date.now()-this.lastPCM>4500)finish(null,Error('Microphone granted but no PCM received'));},5000);
    });
  }
  // Only the session scheduler may interrupt an idle receive. Never cut off a
  // frame whose header has already been validated.
  yieldReceive(){if(this.rx&&!this.rx.pending){this.rx.finish(null);return true;}return false;}
  async send(bytes,config,band='compatible'){
    const modem=bandModem(band);return this.sendSamples(config?modem.encodeAdaptive(bytes,config):modem.encode(bytes,CONTROL_PROFILE),band);
  }
  async sendFastAck(token,config,band){return this.sendSamples(bandModem(band).encodeFastAck(token,config),band);}
  async sendSamples(x,band){
    if(this.closed)throw abortError();if(this.rx||this.tx)throw Error('audio link busy');
    // Wait for peer's trailing audio and RX->TX turnaround before responding.
    await delay(this.turnaround);if(this.closed)throw abortError();
    if(!validBand(band)||(band==='quiet'&&this.rate<43000))throw Error('Unsupported acoustic band');
    const buffer=this.ctx.createBuffer(1,x.length,RATE);buffer.copyToChannel(x,0);
    await new Promise((resolve,reject)=>{
      const source=this.ctx.createBufferSource();source.buffer=buffer;const gain=this.ctx.createGain();gain.gain.value=BAND_GAIN[band];source.connect(gain).connect(this.ctx.destination);const t={source,reject,timer:null};this.tx=t;
      const done=error=>{if(this.tx!==t)return;this.tx=null;clearTimeout(t.timer);source.onended=null;try{source.disconnect();gain.disconnect();}catch{}error?reject(error):resolve();};
      t.done=done;source.onended=()=>done();t.timer=setTimeout(()=>{try{source.stop();}catch{}done(Error('Audio playback timed out'));},buffer.duration*1000+5000);
      try{source.start();}catch(e){done(e);}
    });
  }
  close(){if(this.closed)return;this.closed=true;this.rx?.finish(null,abortError());if(this.tx){const t=this.tx;try{t.source.stop();}catch{}t.done(abortError());}this.stream?.getTracks().forEach(t=>t.stop());for(const n of [this.input,this.node,this.silent])try{n?.disconnect();}catch{}this.node?.port?.close();if(this.node&&'onaudioprocess' in this.node)this.node.onaudioprocess=null;this.ctx?.close().catch(()=>{});}
}
