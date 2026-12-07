// Approximate carrier sensing in the existing 18–18.75 kHz band.
export function bandPower(samples,rate){
 const n=samples.length;if(!n)return 0;let best=0;
 for(const hz of [18000,18250,18500,18750])for(const offset of [-25,0,25]){const k=2*Math.cos(2*Math.PI*(hz+offset)/rate);let a=0,b=0;for(const x of samples){const c=x+k*a-b;b=a;a=c;}best=Math.max(best,2*Math.max(0,a*a+b*b-k*a*b)/(n*n));}return best;
}
export class CarrierSense{
 constructor(){this.reset();}
 reset(){this.powers=[];this.lastCapture=null;this.busyUntil=0;this.floor=1e-12;}
 push(power,now){
  if(this.powers.length>=8&&power>Math.max(1e-11,this.floor*6))this.hold(now,450);
  this.powers.push(power);if(this.powers.length>128)this.powers.shift();
  const sorted=[...this.powers].sort((a,b)=>a-b);this.floor=Math.max(1e-12,sorted[Math.floor((sorted.length-1)*.2)]);this.lastCapture=now;
 }
 hold(now,ms){this.busyUntil=Math.max(this.busyUntil,now+ms);}
 ready(now){return this.powers.length>=8&&this.lastCapture!==null&&now-this.lastCapture<1000;}
 busy(now){return now<this.busyUntil;}
}
