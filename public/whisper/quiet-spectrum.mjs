import {RATE,quietModem} from './modem.mjs';
import {BAND_GAIN} from './bands.mjs';
export const QUIET_FREQUENCIES=quietModem.TONE_POOL;
// No audible sync or marker. Explicitly invoked, fixed low digital gain.
export function makeQuietSweep(){
  const slot=.4,tone=.24,pad=.35,x=new Float32Array(Math.round((2*pad+slot*QUIET_FREQUENCIES.length)*RATE));
  for(const [i,f] of QUIET_FREQUENCIES.entries()){
    const start=Math.round((pad+i*slot)*RATE),n=Math.round(tone*RATE);
    for(let j=0;j<n;j++){const edge=Math.min(1,j/480,(n-1-j)/480);x[start+j]=.65*BAND_GAIN.quiet*Math.sin(2*Math.PI*f*j/RATE)*(.5-.5*Math.cos(Math.PI*edge));}
  }
  return x;
}
const db=v=>20*Math.log10(Math.max(1e-6,v));
// Marker-free diagnostic. A peak is evidence of energy, not a decoded probe.
// Ambient energy at the same frequencies can also contribute. No SPL claim.
export function analyzeQuietSpectrum(samples,rate=RATE){
  if(!Number.isFinite(rate)||rate<43000||rate>96000)throw Error('Quiet spectrum requires 43–96 kHz sample rate');
  if(samples.length<rate*.5||samples.length>rate*30||!samples.every(Number.isFinite))throw Error('Record 0.5–30 seconds for quiet spectrum analysis');
  const n=Math.round(rate*.04),hop=Math.round(n/2),window=Float64Array.from({length:n},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/(n-1))),norm=window.reduce((s,v)=>s+v,0);
  const tones=QUIET_FREQUENCIES.map(frequencyHz=>{
    const cos=window.map((w,i)=>w*Math.cos(2*Math.PI*frequencyHz*i/rate)),sin=window.map((w,i)=>w*Math.sin(2*Math.PI*frequencyHz*i/rate)),bins=[];
    for(let start=0;start+n<=samples.length;start+=hop){let a=0,b=0;for(let j=0;j<n;j++){const v=samples[start+j];a+=v*cos[j];b+=v*sin[j];}bins.push(Math.SQRT2*Math.hypot(a,b)/norm);}
    bins.sort((a,b)=>a-b);const peak=bins.at(-1),median=bins[Math.floor(bins.length/2)];return {frequencyHz,toneDbfs:db(peak),quietBinDbfs:db(median),toneToQuietDb:db(peak)-db(median)};
  });
  const peak=Math.max(...tones.map(t=>t.toneDbfs));for(const t of tones)t.relativeDb=t.toneDbfs-peak;
  return {type:'quiet-spectrum-unverified',sampleRate:rate,durationSeconds:samples.length/rate,tones};
}
