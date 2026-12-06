import {RATE,MAX_SECONDS,encode,decode,resample,frameSamples} from './modem.mjs';
// Sweep: a standard CRC-protected Robust marker, then quiet gaps and tones.
// All measurements are relative to the uncalibrated microphone, not SPL.
const marker=Uint8Array.of(87,83,87,1);
export const FREQUENCIES=Object.freeze(Array.from({length:19},(_,i)=>1000+i*250));
const GAP=.15, TONE=.24, SLOT=.40, PAD=.35, AMP=.65;
export function makeSweep(){
  const pre=encode(marker,'robust'),x=new Float32Array(pre.length+Math.round((PAD+FREQUENCIES.length*SLOT+GAP)*RATE));x.set(pre);
  for(const [i,f] of FREQUENCIES.entries()){
    const start=pre.length+Math.round((PAD+i*SLOT+GAP)*RATE),n=Math.round(TONE*RATE);
    for(let j=0;j<n;j++){const edge=Math.min(1,j/480,(n-1-j)/480);x[start+j]=AMP*Math.sin(2*Math.PI*f*j/RATE)*(.5-.5*Math.cos(Math.PI*edge));}
  }
  return x;
}
function rms(x,start,end){let power=0;const a=Math.max(0,Math.round(start)),b=Math.min(x.length,Math.round(end));for(let i=a;i<b;i++)power+=x[i]*x[i];return Math.sqrt(power/Math.max(1,b-a));}
function toneRms(x,start,end,f){let a=0,b=0,w=0;const n=Math.round(end-start),begin=Math.round(start);for(let i=0;i<n;i++){const win=.5-.5*Math.cos(2*Math.PI*i/Math.max(1,n-1)),v=(x[begin+i]||0)*win,t=2*Math.PI*f*i/RATE;a+=v*Math.cos(t);b+=v*Math.sin(t);w+=win;}return Math.SQRT2*Math.hypot(a,b)/Math.max(1,w);}
const db=v=>20*Math.log10(Math.max(1e-6,v));
export function analyzeSweep(samples,rate=RATE){
  const r=decode(samples,rate);if(r.profile!=='robust'||r.payload.length!==marker.length||!r.payload.every((v,i)=>v===marker[i]))throw Error('No valid sweep marker. Record the entire sweep, then stop.');
  const x=resample(samples,rate),scale=1+r.clockPpm/1e6;
  // decode.startSample is the chirp start; encoder leads with 0.1 seconds silence.
  const base=r.startSample+(frameSamples(marker.length,'robust')-RATE*.1+PAD*RATE)*scale;
  if(base+(FREQUENCIES.length*SLOT+.13)*RATE*scale>x.length)throw Error('Sweep recording incomplete. Wait until playback finishes.');
  const at=(i,seconds)=>base+(i*SLOT+seconds)*RATE*scale;
  const tones=FREQUENCIES.map((frequencyHz,i)=>{
    const f=frequencyHz/scale,signal=toneRms(x,at(i,GAP+.055),at(i,GAP+.185),f),quiet=toneRms(x,at(i,.07),at(i,.135),f);
    // Tail proxy: raw RMS immediately after the tone vs. late in the following gap.
    const early=rms(x,at(i,GAP+TONE+.005),at(i,GAP+TONE+.025));
    const late=rms(x,at(i,GAP+TONE+.075),at(i,GAP+TONE+.125));
    return {frequencyHz,toneDbfs:db(signal),quietBinDbfs:db(quiet),toneToQuietDb:db(signal)-db(quiet),earlyTailDbfs:db(early),lateTailDbfs:db(late)};
  });
  const peak=Math.max(...tones.map(t=>t.toneDbfs));for(const t of tones)t.relativeDb=t.toneDbfs-peak;
  return {type:'frequency-sweep',sampleRate:rate,markerSyncScore:r.syncScore,tones};
}
// Import only bounded RIFF/WAVE PCM16 (the app's own export format).
export function readWav(buffer){
  const d=new DataView(buffer),tag=i=>String.fromCharCode(...new Uint8Array(buffer,i,4));
  if(d.byteLength<44||tag(0)!=='RIFF'||tag(8)!=='WAVE')throw Error('Expected a RIFF/WAVE PCM16 file');
  let fmt,data;const end=Math.min(d.byteLength,d.getUint32(4,true)+8);
  for(let i=12;i+8<=end;){const id=tag(i),n=d.getUint32(i+4,true),o=i+8;if(o+n>end)throw Error('Truncated WAV chunk');if(id==='fmt '&&n>=16)fmt={format:d.getUint16(o,true),channels:d.getUint16(o+2,true),rate:d.getUint32(o+4,true),align:d.getUint16(o+12,true),bits:d.getUint16(o+14,true)};if(id==='data'&&!data)data={o,n};i=o+n+(n&1);}
  if(!fmt||!data||fmt.format!==1||fmt.bits!==16||![1,2].includes(fmt.channels)||fmt.rate<8000||fmt.rate>96000||fmt.align!==fmt.channels*2||data.n%fmt.align)throw Error('Only mono/stereo 16-bit PCM WAV, 8–96 kHz supported');
  const n=data.n/fmt.align;if(n>MAX_SECONDS*fmt.rate)throw Error('WAV exceeds 90 seconds');const samples=new Float32Array(n);
  for(let i=0;i<n;i++){let v=0;for(let c=0;c<fmt.channels;c++)v+=d.getInt16(data.o+i*fmt.align+c*2,true);samples[i]=v/(fmt.channels*32768);}
  return {samples,rate:fmt.rate};
}
