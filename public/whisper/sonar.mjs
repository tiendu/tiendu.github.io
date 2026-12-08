// Whisper Echo Sketch: original implementation; no dependencies.
// Range is half the EXCESS acoustic path relative to a direct-path proxy.
export const VERSION = 'sonar-0.1.0';
export const C = 343;
export const MIN_RANGE = 0.20, MAX_RANGE = 2, RANGE_STEP = 0.02;
export const PULSE_SECONDS = 0.030;
export const GAIN_OPTIONS = [0.005, 0.01, 0.02];
const TAU = 2 * Math.PI;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const db = x => 20 * Math.log10(Math.max(1e-15, x));
export function median(a) {
  if (!a.length) return 0;
  const b = Array.from(a).sort((x,y)=>x-y), i = b.length >> 1;
  return b.length % 2 ? b[i] : (b[i-1]+b[i])/2;
}
export function periodFor(rate) {
  if (!Number.isFinite(rate) || rate < 44100 || rate > 96000) throw new Error('Need a 44.1–96 kHz audio context for ultrasonic scanning.');
  return 2 ** Math.ceil(Math.log2(rate * .32));
}
export function bandsFor(rate) {
  periodFor(rate);
  const lo = 20200, hi = Math.min(22800, rate/2-600);
  const mid = Math.round((lo+hi)/2/50)*50;
  return [[lo,hi],[lo,mid+100],[mid-100,hi]].filter(([a,b])=>b-a>=650);
}
export function chirp(rate, band, n = periodFor(rate)) {
  const [lo,hi] = band;
  if (!(lo>=20200 && hi>lo && hi<=rate/2-600 && n>=rate*PULSE_SECONDS)) throw new Error('Unsupported ultrasonic band.');
  const a=new Float32Array(n), count=Math.round(rate*PULSE_SECONDS), ramp=Math.round(rate*.003);
  for(let i=0;i<count;i++) {
    const t=i/rate, env=.5-.5*Math.cos(Math.PI*Math.min(1,i/ramp,(count-1-i)/ramp));
    a[i]=env*Math.sin(TAU*(lo*t+(hi-lo)*t*t/(2*PULSE_SECONDS)));
  }
  return a;
}
// Iterative radix-2 FFT; inverse includes 1/N normalization.
export function fft(re, im, inverse=false) {
  const n=re.length;
  if(n!==im.length || n<2 || (n&(n-1))) throw new Error('FFT length must be a power of two.');
  for(let i=1,j=0;i<n;i++) {
    let bit=n>>1; for(;j&bit;bit>>=1) j^=bit; j^=bit;
    if(i<j) { [re[i],re[j]]=[re[j],re[i]]; [im[i],im[j]]=[im[j],im[i]]; }
  }
  for(let size=2;size<=n;size*=2) {
    const angle=(inverse?TAU:-TAU)/size, sr=Math.cos(angle), si=Math.sin(angle);
    for(let k=0;k<n;k+=size) {
      let wr=1,wi=0;
      for(let j=k;j<k+size/2;j++) {
        const p=j+size/2, tr=wr*re[p]-wi*im[p], ti=wr*im[p]+wi*re[p];
        re[p]=re[j]-tr; im[p]=im[j]-ti; re[j]+=tr; im[j]+=ti;
        const next=wr*sr-wi*si; wi=wr*si+wi*sr; wr=next;
      }
    }
  }
  if(inverse) for(let i=0;i<n;i++) { re[i]/=n; im[i]/=n; }
}
function spectrum(x) {
  const re=Float64Array.from(x), im=new Float64Array(x.length); fft(re,im); return [re,im];
}
function audiblePower(re,im,rate) {
  let sum=0; const n=re.length;
  for(let k=Math.ceil(200*n/rate);k<=Math.floor(20000*n/rate);k++) sum+=2*(re[k]**2+im[k]**2)/(n*n);
  return sum;
}
function clipFraction(x) { let count=0; for(const v of x) if(Math.abs(v)>=.98) count++; return count/x.length; }
function maxIndex(x) { let k=0; for(let i=1;i<x.length;i++) if(x[i]>x[k]) k=i; return k; }
function circularDiff(a,b,n) { return ((a-b+n/2+n)%n)-n/2; }
export function matchedFilter(rate, band, noiseFrames=[]) {
  const n=periodFor(rate), [rr,ri]=spectrum(chirp(rate,band,n));
  const low=Math.ceil(band[0]*n/rate), high=Math.floor(band[1]*n/rate);
  // Attenuate noisy frequencies, never boost a weak channel. No inverse equalization.
  const noise=new Float64Array(n/2);
  for(const x of noiseFrames) {
    const [r,i]=spectrum(x);
    for(let k=low;k<=high;k++) noise[k]+=(r[k]**2+i[k]**2)/Math.max(1,noiseFrames.length);
  }
  const typical=median(noise.slice(low,high+1));
  const weights=new Float64Array(n/2);
  for(let k=low;k<=high;k++) weights[k]=clamp(Math.sqrt((typical+1e-20)/(noise[k]+1e-20)),.2,1);
  return x=>{
    if(x.length!==n) throw new Error('Non-contiguous capture frame.');
    const [r,i]=spectrum(x), audible=audiblePower(r,i,rate);
    for(let k=0;k<n;k++) {
      if(k<low || k>high) { r[k]=0; i[k]=0; continue; }
      const a=r[k], b=i[k], w=weights[k];
      r[k]=(a*rr[k]+b*ri[k])*w; i[k]=(b*rr[k]-a*ri[k])*w;
    }
    // Positive frequencies only -> complex analytic correlation envelope.
    fft(r,i,true); const mag=new Float64Array(n);
    for(let k=0;k<n;k++) mag[k]=Math.hypot(r[k],i[k]);
    const peak=maxIndex(mag), floor=median(mag);
    return {mag,peak,amp:mag[peak],floor,contrast:db(mag[peak]/Math.max(1e-15,floor)),audible,clip:clipFraction(x)};
  };
}
export function analyzeFrames(rate, band, silence, active) {
  const n=periodFor(rate), correlate=matchedFilter(rate,band,silence);
  if(silence.length<2 || active.length<5) return {ok:false,reason:'Not enough contiguous audio frames.'};
  const quiet=silence.map(correlate), all=active.map(correlate);
  const silentPeak=median(quiet.map(a=>a.amp));
  const quietAudible=median(quiet.map(a=>a.audible)), activeAudible=median(all.map(a=>a.audible));
  const leakageDb=10*Math.log10(Math.max(1e-30,activeAudible)/Math.max(1e-30,quietAudible));
  const activeAudibleDb=10*Math.log10(Math.max(1e-30,activeAudible));
  const stats={band,rate,period:n,frames:all.length,baselineFrames:quiet.length,
    contrastDb:median(all.map(a=>a.contrast)),overSilenceDb:db(median(all.map(a=>a.amp))/Math.max(1e-15,silentPeak)),
    audibleDeltaDb:leakageDb,audibleDbfs:activeAudibleDb,
    clipping:Math.max(...all.map(a=>a.clip))};
  if(stats.clipping>0) return {ok:false,unsafe:true,reason:'Microphone clipping. Stop and check the audio route.',stats};
  // A coarse audible-band change guard, NOT a certification of inaudibility or SPL.
  if(leakageDb>10 && activeAudibleDb>-65) return {ok:false,unsafe:true,reason:'Large audible-band change detected. Scan stopped (ambient sound or playback leakage).',stats};
  const strong=all.filter(a=>a.contrast>=20 && a.amp>=Math.max(1e-12,silentPeak*2));
  // Lock to a stable strongest correlation peak, not a browser latency estimate.
  const jitter=Math.max(3,Math.round(rate*.00012));
  let group=[];
  for(const a of strong) {
    const g=strong.filter(b=>Math.abs(circularDiff(b.peak,a.peak,n))<=jitter);
    if(g.length>group.length) group=g;
  }
  stats.stableFrames=group.length;
  if(group.length<Math.max(5,Math.ceil(all.length*.7))) return {ok:false,reason:'No stable ultrasonic reference. This audio route may not support sonar.',stats};
  const anchor=group[0].peak;
  stats.referenceLagSamples=(anchor+median(group.map(a=>circularDiff(a.peak,anchor,n)))+n)%n;
  stats.referenceJitterSamples=Math.max(...group.map(a=>Math.abs(circularDiff(a.peak,stats.referenceLagSamples,n))));
  const resolution=C/(2*(band[1]-band[0]));
  const minimum=Math.max(MIN_RANGE,resolution*1.6);
  const profile=[];
  for(let j=0;j<=Math.round(MAX_RANGE/RANGE_STEP);j++) {
    const range=j*RANGE_STEP, delay=range*2*rate/C;
    const values=group.map(a=>{
      const k=Math.floor(delay), frac=delay-k;
      const v=a.mag[(a.peak+k)%n]*(1-frac)+a.mag[(a.peak+k+1)%n]*frac;
      // Subtract a conservative per-frame noise floor. Keep static echoes too.
      return range<minimum?0:Math.max(0,(v-3*a.floor)/Math.max(a.amp,1e-15));
    });
    const amplitude=median(values), support=values.filter(v=>v>=.012).length/values.length;
    profile.push({r:range,a:amplitude,s:support});
  }
  return {ok:true,stats,profile,resolution,minimum};
}
export function stations(step=.25) {
  if(!Number.isFinite(step)||step<.15||step>.5) throw new Error('Spacing must be 15–50 cm.');
  return [[0,0],[step,0],[2*step,0],[2*step,step],[step,step]].map(([x,y],i)=>({x,y,name:'ABCDE'[i]}));
}
function evidence(profile,r,tolerance) {
  if(r<MIN_RANGE || r>MAX_RANGE) return 0;
  const center=Math.round(r/RANGE_STEP), radius=Math.ceil(tolerance/RANGE_STEP);
  let best=0;
  for(let k=Math.max(0,center-radius);k<=Math.min(profile.length-1,center+radius);k++) {
    const p=profile[k], d=Math.abs(p.r-r);
    if(d>tolerance || p.a<.012 || p.s<.6) continue;
    const weight=1-d/(tolerance+RANGE_STEP);
    best=Math.max(best,clamp((db(p.a)+38)/30,0,1)*p.s*weight);
  }
  return best;
}
export function backproject(scans,step=.25,cell=.035) {
  // Range-only circles are a monostatic approximation of the real bistatic ellipses.
  // Require a non-collinear aperture and repeat support; no synthetic target insertion.
  if(scans.length<4) return null;
  const p0=scans[0].pose,p1=scans[1].pose;
  if(!scans.some(({pose:p})=>Math.abs((p1.x-p0.x)*(p.y-p0.y)-(p1.y-p0.y)*(p.x-p0.x))>.01)) return null;
  const bounds={xmin:-1.15,xmax:2*step+1.15,ymin:-1.15,ymax:step+1.15};
  const w=Math.ceil((bounds.xmax-bounds.xmin)/cell),h=Math.ceil((bounds.ymax-bounds.ymin)/cell);
  const intensity=new Float32Array(w*h),confidence=new Uint8Array(w*h);
  for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
    const x=bounds.xmin+(i+.5)*cell,y=bounds.ymin+(j+.5)*cell;
    const scores=scans.map(({pose,measurement:m})=>evidence(m.profile,Math.hypot(x-pose.x,y-pose.y),Math.max(.09,m.resolution*1.25)));
    const count=scores.filter(v=>v>.10).length, needed=Math.max(3,Math.ceil(scans.length*.7));
    if(count>=needed) {const idx=j*w+i; intensity[idx]=scores.reduce((a,b)=>a+b,0)/scans.length; confidence[idx]=count;}
  }
  return {bounds,w,h,cell,intensity,confidence};
}
