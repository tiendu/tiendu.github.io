import {LiveAudioIO} from './live-link-io.mjs';
import {bandPower,CarrierSense} from './broadcast-carrier.mjs';
// Reuse v0.9.1 capture, playback and lifecycle recovery, without receive waiters.
// Narrow-band listen-before-talk is advisory; hidden nodes can still collide.
export class BroadcastAudioIO extends LiveAudioIO{
 constructor({onPacket=()=>{},...options}={}){super({...options,recoverAudio:true,signalMetadata:false,packetMetadata:true});this.onPacket=onPacket;this.carrier=new CarrierSense();this.carrierGeneration=0;}
 deliver(b){if(this.active&&!this.tx&&!this.interrupted)this.onPacket(b);}
 generation(){return this.transportGeneration;}
 syncCarrier(){if(this.carrierGeneration!==this.transportGeneration){this.carrierGeneration=this.transportGeneration;this.carrier.reset();}}
 available(){this.checkAudio();this.syncCarrier();return this.active&&this.ready&&!this.interrupted&&!this.tx&&this.carrier.ready(Date.now());}
 busy(){return this.carrier.busy(Date.now());}
 onChunk(data){super.onChunk(data);this.syncCarrier();if(!this.active||!this.ready||this.interrupted||this.tx||!(data.samples instanceof Float32Array)||!Number.isSafeInteger(data.startFrame))return;
  if(Number.isFinite(this.ctx.currentTime)&&this.ctx.currentTime-(data.startFrame+data.samples.length)/this.rate>1)return;
  this.carrier.push(bandPower(data.samples,this.rate),Date.now());
 }
 onWorker(data){const epoch=this.epoch;super.onWorker(data);if(this.active&&!this.interrupted&&!this.tx&&data.kind==='pcm'&&data.epoch===epoch&&this.epoch===epoch){for(const f of data.frames??[])this.event({type:'frame-diagnostic',...f});}this.syncCarrier();if(this.active&&!this.interrupted&&!this.tx&&data.kind==='pcm'&&data.epoch===this.epoch&&(data.pending>0||data.stage==='header'||data.stage==='body'))this.carrier.hold(Date.now(),650);}
}
