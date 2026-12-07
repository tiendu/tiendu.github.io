// Carrier sensing is advisory: unheard/hidden transmitters can still collide.
export function bandPower(samples,rate,tones=[18000,18250,18500,18750]){
 const n=samples.length;if(!n)return 0;let best=0;
 for(const hz of tones)for(const offset of [-25,0,25]){const k=2*Math.cos(2*Math.PI*(hz+offset)/rate);let a=0,b=0;for(const x of samples){const c=x+k*a-b;b=a;a=c;}best=Math.max(best,2*Math.max(0,a*a+b*b-k*a*b)/(n*n));}return best;
}
const ENERGY_HOLD=900, RELEASE_GUARD=350, RX_MAX=10000;
const MIN_FLOOR=1e-14, MIN_POWER=1e-13, RATIO=4;
export class CarrierSense{
 constructor({diversity=false}={}){this.diversity=diversity;this.revision=0;this.reset();}
 reset(){this.powers=[];this.floor=MIN_FLOOR;this.busyUntil=0;this.energyHits=0;this.reservations=0;this.lastPower=null;this.clearCapture();}
 // TX, scanner resets and audio interruptions invalidate RX state. Preserve the
 // measured floor across local transmissions but require fresh input afterward.
 clearCapture(){this.lastCapture=null;this.fresh=0;this.hitRun=0;this.rxUntil=0;this.reserved=false;this.revision++;}
 push(power,now){
  if(!Number.isFinite(power)||power<0)return;
  this.lastPower=power;this.lastCapture=now;this.fresh++;
  const strong=this.powers.length>=8&&power>Math.max(MIN_POWER,this.floor*(this.diversity?8:RATIO));
  if(strong){this.hitRun++;if(!this.diversity||this.hitRun>=2||power>Math.max(MIN_POWER*4,this.floor*24)){this.energyHits++;this.hold(now,this.diversity?650:ENERGY_HOLD);}return;}
  this.hitRun=0;
  // Do not train the noise floor on an active signal (or on a pending frame).
  if(this.powers.length<8||!this.busy(now)){
   this.powers.push(power);if(this.powers.length>128)this.powers.shift();
   const sorted=[...this.powers].sort((a,b)=>a-b);this.floor=Math.max(MIN_FLOOR,sorted[Math.floor((sorted.length-1)*(this.diversity?.5:.2))]);
  }
 }
 hold(now,ms){this.busyUntil=Math.max(this.busyUntil,now+ms);this.revision++;}
 // Worker supplies an estimate from the candidate's sample-domain end time.
 // A deadline bounds stale/false headers; an explicit release clears it early.
 reserve(now,remainingMs){
  if(!Number.isFinite(remainingMs))return;
  if(!this.reserved){this.reservations++;this.revision++;}
  this.reserved=true;this.rxUntil=now+Math.min(RX_MAX,Math.max(0,remainingMs)+750);
 }
 release(now){if(this.reserved){this.reserved=false;this.rxUntil=0;this.hold(now,RELEASE_GUARD);}}
 ready(now){return this.fresh>=8&&this.lastCapture!==null&&now-this.lastCapture<300;}
 busy(now){return now<Math.max(this.busyUntil,this.rxUntil);}
 diagnostics(now){return {floorDbfs:10*Math.log10(this.floor),lastPowerDbfs:this.lastPower===null?null:10*Math.log10(Math.max(1e-20,this.lastPower)),energyHits:this.energyHits,reservations:this.reservations,ready:this.ready(now),busy:this.busy(now)};}
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export const channelBusy=()=>Object.assign(Error('Channel busy; defer transmission'),{code:'CHANNEL_BUSY'});
// Keep capture and scanner active throughout the last turnaround interval.
export async function listenBeforeSend(io,ms,pause=sleep){
 if(!io.available()||io.busy())throw channelBusy();
 const generation=io.generation(),revision=io.channelRevision();
 await pause(ms);
 if(!io.available()||generation!==io.generation()||io.busy()||revision!==io.channelRevision())throw channelBusy();
}
