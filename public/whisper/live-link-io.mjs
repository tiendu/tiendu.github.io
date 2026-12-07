import {makeLiveFrame} from './reliability-research.mjs';
import {liveFingerprint} from './live-link-stream.mjs';
const WORKER='./live-link-worker.mjs?build=0804',WORKLET='./capture.mjs?build=0804';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
// One AudioContext, continuous microphone capture, bounded worker backlog.
// Local playback is muted at the analysis boundary; render gaps reset scanner.
export class LiveAudioIO{
  constructor({event=()=>{},fatal=()=>{},workerURL=WORKER,fingerprint=liveFingerprint,makeFrame=makeLiveFrame,turnaroundMs=350,packetMetadata=false,signalMetadata=false,captureFailures=false,onFailure=()=>{}}={}){this.signalMetadata=signalMetadata;this.captureFailures=captureFailures;this.onFailure=onFailure;this.packetMetadata=packetMetadata;this.workerURL=workerURL;this.fingerprint=fingerprint;this.makeFrame=makeFrame;this.turnaroundMs=turnaroundMs;this.event=event;this.fatal=fatal;this.active=false;this.epoch=0;this.queue=[];this.waiter=null;this.chunks=[];this.chunkCount=0;this.inflight=false;this.tx=false;this.ready=false;this.lastEnd=null;this.warm=0;}
  async open(){
    this.active=true;
    try{
      const Context=globalThis.AudioContext||globalThis.webkitAudioContext;if(!Context||!navigator.mediaDevices?.getUserMedia)throw Error('Secure context and AudioWorklet required');
      this.ctx=new Context();await this.ctx.resume();if(!this.active)throw Error('Stopped');
      this.rate=this.ctx.sampleRate;if(this.rate<44100||this.rate>96000)throw Error('44.1–96 kHz required');
      this.worker=new Worker(this.workerURL,{type:'module'});
      await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Live worker handshake timed out; reload')),10000);this.worker.onerror=e=>{clearTimeout(timer);reject(Error(e.message||'Live worker failed'));};this.worker.onmessage=({data})=>{clearTimeout(timer);if(data.kind!=='hello'||JSON.stringify(data.fingerprint)!==JSON.stringify(this.fingerprint()))reject(Error('Live worker build mismatch; reload'));else resolve();};this.worker.postMessage({kind:'hello'});});
      if(!this.active)throw Error('Stopped');
      this.worker.onmessage=({data})=>this.onWorker(data);this.worker.onerror=e=>this.fail(e.message||'Live worker error');
      const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:{ideal:1},echoCancellation:{ideal:false},noiseSuppression:{ideal:false},autoGainControl:{ideal:false}}});
      if(!this.active){stream.getTracks().forEach(t=>t.stop());throw Error('Stopped');}this.stream=stream;
      const track=stream.getAudioTracks()[0],settings=track.getSettings?.()??{};this.event({type:'capture',rate:this.rate,settings:Object.fromEntries(['sampleRate','channelCount','echoCancellation','noiseSuppression','autoGainControl'].filter(k=>k in settings).map(k=>[k,settings[k]]))});
      track.addEventListener('ended',()=>this.fail('Microphone disconnected'));
      await this.ctx.audioWorklet.addModule(WORKLET);if(!this.active)throw Error('Stopped');
      this.input=this.ctx.createMediaStreamSource(stream);this.node=new AudioWorkletNode(this.ctx,'whisper-capture');this.silent=this.ctx.createGain();this.silent.gain.value=0;this.reset();
      this.node.port.onmessage=({data})=>this.onChunk(data);this.input.connect(this.node).connect(this.silent).connect(this.ctx.destination);
      await new Promise((resolve,reject)=>{this.warmResolve=resolve;this.warmTimer=setTimeout(()=>reject(Error('Microphone did not stabilize')),6000);});
      if(!this.active)throw Error('Stopped');this.ctx.addEventListener('statechange',()=>{if(this.active&&this.ctx.state!=='running')this.fail('Audio context interrupted; reconnect both devices');});this.event({type:'ready'});
    }catch(e){this.close();throw e;}
  }
  reset(){this.epoch++;this.chunks=[];this.chunkCount=0;this.inflight=false;this.lastEnd=null;this.queue=[];if(this.worker&&this.active)this.worker.postMessage({kind:'reset',rate:this.rate,epoch:this.epoch,...(this.captureFailures?{captureFailures:true}:{})});}
  onChunk({samples,startFrame}){
    if(!this.active||!(samples instanceof Float32Array)||!Number.isSafeInteger(startFrame))return;
    if(this.tx)return;
    if(this.lastEnd!==null&&this.lastEnd!==startFrame){this.event({type:'capture-gap',frames:startFrame-this.lastEnd});this.warm=0;this.reset();}
    this.lastEnd=startFrame+samples.length;
    if(!this.ready){this.warm+=samples.length;if(this.warm>=this.rate){this.ready=true;clearTimeout(this.warmTimer);this.reset();this.warmResolve?.();}return;}
    this.chunks.push({samples,startFrame});this.chunkCount+=samples.length;
    if(this.chunkCount>2*this.rate){this.event({type:'worker-backpressure-reset'});this.reset();return;}
    this.flush();
  }
  flush(){if(this.tx||!this.active||this.inflight||this.chunkCount<this.rate*.25)return;const start=this.chunks[0].startFrame,samples=new Float32Array(this.chunkCount);let at=0;for(const c of this.chunks){samples.set(c.samples,at);at+=c.samples.length;}this.chunks=[];this.chunkCount=0;this.inflight=true;try{this.worker.postMessage({kind:'pcm',epoch:this.epoch,start,samples},[samples.buffer]);}catch(e){this.fail(e.message);}}
  onWorker(data){if(!this.active||data.epoch!==this.epoch)return;if(data.kind==='error'){this.fail(data.error);return;}if(data.kind!=='pcm')return;this.inflight=false;if(data.scanned&&Number.isFinite(data.scanMs))this.event({type:'worker-scan',ms:Math.round(data.scanMs),stage:data.stage});if(data.presence&&!this.tx)this.event({type:'presence-rx',score:data.presence.score,offsetHz:data.presence.offsetHz,powerDbfs:data.presence.powerDbfs,contrastDb:data.presence.contrastDb});if(data.knock&&!this.tx)this.event({type:'knock-rx',score:data.knock.score,offsetHz:data.knock.offsetHz,powerDbfs:data.knock.powerDbfs,contrastDb:data.knock.contrastDb});if(this.signalMetadata&&!this.tx){for(const signal of ['presence','knock'])if(data[signal]){const b=new Uint8Array();b.signal=signal;b.receivedAt=Date.now();this.deliver(b);}}if(data.crcMiss){if(this.packetMetadata&&data.failures?.length){for(const f of data.failures){const {samples,...meta}=f;this.event({type:'crc-miss',...meta});if(this.captureFailures&&samples instanceof Float32Array)this.onFailure({ ...meta,samples });}}else this.event({type:'crc-miss'});}if(!this.tx){for(const p of data.packets){this.event({type:'rx',decoder:p.decoder,corrected:p.corrected,bootstrapSync:p.bootstrapSync,...(this.packetMetadata?{phy:p.phy??'room'}:{})});const bytes=Uint8Array.from(p.payload);if(this.packetMetadata){bytes.phy=p.phy??'room';bytes.receivedAt=Date.now();}this.deliver(bytes);}}this.flush();}
  deliver(bytes){if(this.waiter){const w=this.waiter;this.waiter=null;clearTimeout(w.timer);w.resolve(bytes);}else if(this.queue.length<8)this.queue.push(bytes);else this.event({type:'rx-queue-full'});}
  receive(timeout){if(!this.active)return Promise.resolve(null);if(this.queue.length)return Promise.resolve(this.queue.shift());if(this.waiter)throw Error('Concurrent receive');return new Promise(resolve=>{const w={resolve,timer:setTimeout(()=>{if(this.waiter===w)this.waiter=null;resolve(null);},timeout)};this.waiter=w;});}
  async send(bytes,options){if(!this.active||!this.ready||this.tx||this.waiter)throw Error('Audio link not ready');this.tx=true;this.reset();this.event({type:'tx'});
    try{await sleep(this.turnaroundMs);if(!this.active)throw Error('Stopped');const pcm=this.makeFrame(bytes,this.rate,options),playAt=performance.now(),buffer=this.ctx.createBuffer(1,pcm.length,this.rate);buffer.copyToChannel(pcm,0);const source=this.ctx.createBufferSource();this.source=source;source.buffer=buffer;source.connect(this.ctx.destination);await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Playback timed out')),pcm.length/this.rate*1000+3000);source.onended=()=>{clearTimeout(timer);resolve();};source.start();});if(!this.active)throw Error('Stopped');this.event({type:'tx-complete',playbackSeconds:pcm.length/this.rate,elapsedMs:Math.round(performance.now()-playAt),phy:options?.phy??'room'});}
    finally{this.source=null;this.tx=false;if(this.active)this.reset();}
  }
  fail(message){if(!this.active)return;this.close();this.fatal(message);}
  close(){this.active=false;this.ready=false;clearTimeout(this.warmTimer);this.warmResolve?.();if(this.waiter){clearTimeout(this.waiter.timer);this.waiter.resolve(null);this.waiter=null;}try{this.source?.stop();}catch{}try{this.node?.port.postMessage('stop');this.input?.disconnect();this.node?.disconnect();this.silent?.disconnect();}catch{}this.stream?.getTracks().forEach(t=>t.stop());this.worker?.terminate();this.ctx?.close().catch(()=>{});this.queue=[];this.chunks=[];}
}
