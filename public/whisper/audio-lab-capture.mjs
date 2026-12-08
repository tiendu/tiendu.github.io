import {FFT_SIZE} from './audio-lab-core.mjs?build=audio018';
// A single-use capture instance. A stopped instance may never acquire a late stream.
export class PassiveCapture {
  constructor({Context=globalThis.AudioContext||globalThis.webkitAudioContext,media=globalThis.navigator?.mediaDevices,onEnded=()=>{}}={}){this.Context=Context;this.media=media;this.onEnded=onEnded;this.closed=false;this.ready=false;}
  async start(){
    if(this.closed||this.context)throw Error('Capture is not reusable.');
    if(!this.Context||!this.media?.getUserMedia)throw Error('Microphone capture requires HTTPS (or localhost) and Web Audio support.');
    try{
      this.context=new this.Context();
      const context=this.context;
      // Resume in the user gesture; requesting permission first can lose iOS activation.
      const resume=Promise.resolve(context.resume());
      const input=Promise.resolve().then(()=>{if(this.closed)throw Error('Capture cancelled.');return this.media.getUserMedia({audio:{channelCount:{ideal:1},echoCancellation:false,noiseSuppression:false,autoGainControl:false},video:false});}).then(stream=>{
        if(this.closed){stream.getTracks().forEach(t=>t.stop());throw Error('Capture cancelled.');}
        this.stream=stream;return stream;
      });
      const [,stream]=await Promise.all([resume,input]);
      if(this.closed)throw Error('Capture cancelled.');
      this.track=stream.getAudioTracks()[0];if(!this.track||this.track.readyState==='ended')throw Error('No active microphone track.');
      this.settings=this.track.getSettings?.()??{};
      this.source=context.createMediaStreamSource(stream);
      this.analyser=context.createAnalyser();this.analyser.fftSize=FFT_SIZE;this.analyser.smoothingTimeConstant=0;
      // An explicitly muted sink keeps the graph live across browsers. No oscillator or playback.
      this.sink=context.createGain();this.sink.gain.value=0;this.source.connect(this.analyser);this.analyser.connect(this.sink);this.sink.connect(context.destination);
      this.track.addEventListener('ended',()=>{if(!this.closed)this.onEnded('Microphone disconnected.');});
      // A temporary mute can occur when the browser backgrounds the page.
      // Preserve the user-started session; the analyser loop skips muted input.
      this.ready=true;
      context.addEventListener('statechange',()=>{if(this.ready&&!this.closed&&context.state==='closed')this.onEnded('Audio context closed.');});
      if(context.state!=='running')throw Error('Audio context is not running.');
      return this;
    }catch(error){this.close();throw error;}
  }
  close(){if(this.closed)return;this.closed=true;this.ready=false;for(const t of this.stream?.getTracks()??[])t.stop();for(const n of [this.source,this.analyser,this.sink])try{n?.disconnect();}catch{}if(this.context&&this.context.state!=='closed')try{Promise.resolve(this.context.close()).catch(()=>{});}catch{}}
}
