import {periodFor, bandsFor, chirp, GAIN_OPTIONS} from './sonar.mjs';
// A session owns all resources. Closing invalidates pending permission, jobs, and playback.
export class SonarSession {
  constructor(onProgress=()=>{}) { this.onProgress=onProgress; this.closed=false; this.nextId=0; }
  check() { if(this.closed)throw new Error(this.reason||'Scan stopped.'); }
  async open() {
    if(!globalThis.isSecureContext || !navigator.mediaDevices?.getUserMedia)throw new Error('Microphone needs HTTPS or localhost.');
    const AC=globalThis.AudioContext||globalThis.webkitAudioContext;
    if(!AC)throw new Error('Web Audio is unavailable.');
    try{this.ctx=new AC({sampleRate:48000});}catch{this.ctx=new AC();}
    try {
      // Resume during the user gesture, before waiting for microphone permission.
      await this.ctx.resume();this.check();
      const rate=this.ctx.sampleRate;this.rate=rate;this.period=periodFor(rate);
      const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:{ideal:1},echoCancellation:false,noiseSuppression:false,autoGainControl:false},video:false});
      if(this.closed){stream.getTracks().forEach(t=>t.stop());this.check();}
      this.stream=stream;
      const track=stream.getAudioTracks()[0];
      const settings=track.getSettings();
      // Avoid exporting persistent device/group identifiers.
      this.settings=Object.fromEntries(['sampleRate','channelCount','echoCancellation','noiseSuppression','autoGainControl','voiceIsolation','latency'].filter(k=>k in settings).map(k=>[k,settings[k]]));
      if(['echoCancellation','noiseSuppression','autoGainControl','voiceIsolation'].some(k=>settings[k]===true))throw new Error('Audio processing remains enabled on this route. Try another browser or built-in microphone.');
      track.onended=()=>this.close('Microphone disconnected.');
      track.onmute=()=>this.close('Microphone muted.');
      await this.ctx.audioWorklet.addModule('./sonar-capture.mjs');this.check();
      this.worker=new Worker(new URL('./sonar-worker.mjs',import.meta.url),{type:'module'});
      this.worker.onmessage=({data:m})=>{
        const job=this.job;if(!job||m.id!==job.id)return;
        if('progress' in m){this.onProgress(m.progress);return;}
        if(m.error)this.finish(new Error(m.error));else {job.result=m.result;if(job.ended)this.finish(null,job.result);}
      };
      this.worker.onerror=()=>this.close('Signal processing worker failed.');
      this.mic=this.ctx.createMediaStreamSource(stream);
      this.capture=new AudioWorkletNode(this.ctx,'whisper-sonar-capture',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],channelCount:1,channelCountMode:'explicit',processorOptions:{period:this.period}});
      this.capture.onprocessorerror=()=>this.close('AudioWorklet processor failed.');
      this.capture.port.onmessage=({data:m})=>{
        if(!this.job||this.closed)return;
        if(m.gap){this.worker.postMessage({type:'gap',id:this.job.id});return;}
        this.worker.postMessage({type:'frame',id:this.job.id,start:m.start,samples:m.samples},[m.samples.buffer]);
      };
      this.mic.connect(this.capture);this.capture.connect(this.ctx.destination);
      this.ctx.onstatechange=()=>{if(!this.closed&&this.ctx.state!=='running')this.close('Audio context interrupted.');};
      return this;
    }catch(e){this.close();throw e;}
  }
  probe(band,gain,frames=8) {
    this.check();if(this.job)throw new Error('A scan is already running.');
    if(!GAIN_OPTIONS.includes(gain))throw new Error('Invalid gain.');
    const {ctx,rate,period}=this;
    const wave=chirp(rate,band,period);
    const audio=ctx.createBuffer(1,period,rate);audio.copyToChannel(wave,0);
    const source=ctx.createBufferSource();source.buffer=audio;source.loop=true;
    const level=ctx.createGain();level.gain.value=gain;source.connect(level);level.connect(ctx.destination);
    const quietStart=Math.ceil((ctx.currentTime+.05)*rate);
    const txStart=quietStart+period*3;
    const txEnd=txStart+(frames+2)*period;
    return new Promise((resolve,reject)=>{
      const id=++this.nextId;
      const timeout=setTimeout(()=>this.finish(new Error('Capture timed out. Keep Whisper visible and audio active.')),((txEnd-quietStart)/rate+3)*1000);
      this.job={id,resolve,reject,source,level,timeout,ended:false,result:null};
      source.onended=()=>{const job=this.job;if(!job||job.id!==id)return;job.ended=true;if(job.result)this.finish(null,job.result);};
      this.worker.postMessage({type:'begin',id,band,rate,period,quietStart,txStart,txEnd,frames});
      try{source.start(txStart/rate);source.stop(txEnd/rate);}catch(e){this.finish(e);}
    });
  }
  finish(error,result) {
    const job=this.job;if(!job)return;this.job=null;clearTimeout(job.timeout);
    // Disconnect on completion/cancel even if AudioContext time is frozen.
    job.source.onended=null;try{job.source.stop();}catch{}try{job.source.disconnect();job.level.disconnect();}catch{}
    if(error)job.reject(error);else job.resolve(result);
  }
  async scan(gain,band=null,onBand=()=>{}) {
    const candidates=band?[band]:bandsFor(this.rate);const attempts=[];
    for(const candidate of candidates) {
      this.check();onBand(candidate);this.onProgress(0);
      const result=await this.probe(candidate,gain);
      attempts.push({ok:result.ok,reason:result.reason,stats:result.stats});
      if(result.ok)return {...result,attempts,gain,trackSettings:this.settings};
      if(result.unsafe)break;
    }
    return {ok:false,reason:attempts.at(-1)?.reason||'No compatible ultrasonic band.',attempts,gain,trackSettings:this.settings};
  }
  close(reason='Scan stopped.') {
    if(this.closed)return;this.closed=true;this.reason=reason;this.finish(new Error(reason));
    this.worker?.terminate();this.stream?.getTracks().forEach(t=>{t.onended=null;t.onmute=null;t.stop();});
    try{this.capture?.disconnect();this.mic?.disconnect();}catch{}
    if(this.ctx){this.ctx.onstatechange=null;this.ctx.close().catch(()=>{});}
  }
}
