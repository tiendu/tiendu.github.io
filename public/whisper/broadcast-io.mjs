import {LiveAudioIO} from './live-link-io.mjs';
import {bandPower,CarrierSense,listenBeforeSend} from './broadcast-carrier.mjs';
import {repairCaptureChunk} from './broadcast-capture.mjs';
// Reuse capture, playback and lifecycle recovery, without receive waiters.
export class BroadcastAudioIO extends LiveAudioIO{
 constructor({onPacket=()=>{},...options}={}){super({...options,turnaroundMs:0,recoverAudio:true,signalMetadata:false,packetMetadata:true});this.listenTurnaroundMs=options.turnaroundMs??350;this.onPacket=onPacket;this.carrierTones=options.carrierTones;this.carrier=new CarrierSense({diversity:!!this.carrierTones});this.carrierGeneration=0;}
 reset(){super.reset();this.carrier?.clearCapture();}
 deliver(b){if(this.active&&!this.tx&&!this.interrupted)this.onPacket(b);}
 generation(){return this.transportGeneration;}
 syncCarrier(){if(this.carrierGeneration!==this.transportGeneration){this.carrierGeneration=this.transportGeneration;this.carrier.reset();}}
 available(){this.checkAudio();this.syncCarrier();return this.active&&this.ready&&!this.interrupted&&!this.tx&&this.carrier.ready(Date.now());}
 busy(){return this.carrier.busy(Date.now());}
 channelRevision(){return this.carrier.revision;}
 async send(bytes,options){await listenBeforeSend(this,this.listenTurnaroundMs);return super.send(bytes,options);}
 onChunk(data){
  this.checkAudio();this.syncCarrier();
  if(!this.active||this.interrupted||this.tx||!(data.samples instanceof Float32Array)||!Number.isSafeInteger(data.startFrame))return;
  if(this.lifecycleReady&&Number.isFinite(this.ctx.currentTime)&&this.ctx.currentTime-(data.startFrame+data.samples.length)/this.rate>1)return;
  const original=data.samples,repair=this.ready?repairCaptureChunk(data,this.lastEnd,this.rate):{data};
  if(repair.action)this.event({type:'capture-repaired',frames:repair.gap,action:repair.action});
  if(!repair.data)return;
  super.onChunk(repair.data);this.syncCarrier();
  if(this.active&&this.ready&&!this.interrupted&&!this.tx)this.carrier.push(bandPower(original,this.rate,this.carrierTones),Date.now());
 }
 onWorker(data){const epoch=this.epoch;super.onWorker(data);this.syncCarrier();
  if(!this.active||this.interrupted||this.tx||data.kind!=='pcm'||data.epoch!==epoch||this.epoch!==epoch)return;
  const now=Date.now();if(data.pending>0)this.carrier.reserve(now,data.pendingMs);else this.carrier.release(now);
  for(const f of data.frames??[])this.event({type:'frame-diagnostic',...f});
 }
}
