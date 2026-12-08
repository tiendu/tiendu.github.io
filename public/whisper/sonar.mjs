// Whisper Echo Sketch: original implementation; no dependencies.
// Range is half the EXCESS acoustic path relative to a direct-path proxy.
export const VERSION = 'sonar-0.2.2';
export const C = 343;
export const MIN_RANGE = 0.20, MAX_RANGE = 2, RANGE_STEP = 0.02;
export const PULSE_SECONDS = 0.060;
export const GAIN_OPTIONS = [0.005];
const TAU = 2 * Math.PI;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const db = x => 20 * Math.log10(Math.max(1e-15, x));
export function median(a) {
  if (!a.length) return 0;
  const b = Array.from(a).sort((x,y)=>x-y), i = b.length >> 1;
  return b.length % 2 ? b[i] : (b[i-1]+b[i])/2;
}
export function periodFor(rate) {
  if (!Number.isFinite(rate) || rate < 44100 || rate > 96000) throw new Error('Need a 44.1–96 kHz audio context for near-ultrasonic scanning.');
  return 2 ** Math.ceil(Math.log2(rate * .64));
}
export function bandsFor(rate) {
  periodFor(rate);
  // Previously measured iPhone-to-Mac transmission suggests these candidates,
  // not a guarantee of same-device echo performance or inaudibility.
  return [[18000,19000]].filter(([a,b])=>b<=rate/2-600);
}
export function chirp(rate, band, n = periodFor(rate)) {
  const [lo,hi] = band;
  if (!(lo===18000 && hi===19000 && hi<=rate/2-600 && n>=rate*PULSE_SECONDS)) throw new Error('Unsupported ultrasonic band.');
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
function audiblePower(re,im,rate,maxHz=20000) {
  let sum=0; const n=re.length;
  for(let k=Math.ceil(200*n/rate);k<=Math.floor(maxHz*n/rate);k++) sum+=2*(re[k]**2+im[k]**2)/(n*n);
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
  for(let k=low;k<=high;k++) weights[k]=clamp(Math.sqrt((typical+1e-20)/(noise[k]+1e-20)),.2,1)*(.5-.5*Math.cos(TAU*(k-low)/Math.max(1,high-low)));
  return x=>{
    if(x.length!==n) throw new Error('Non-contiguous capture frame.');
    const [r,i]=spectrum(x), audible=audiblePower(r,i,rate), lower=audiblePower(r,i,rate,17500);
    const rms=Math.sqrt(x.reduce((a,v)=>a+v*v,0)/n);
    for(let k=0;k<n;k++) {
      if(k<low || k>high) { r[k]=0; i[k]=0; continue; }
      const a=r[k], b=i[k], w=weights[k];
      r[k]=(a*rr[k]+b*ri[k])*w; i[k]=(b*rr[k]-a*ri[k])*w;
    }
    // Positive frequencies only -> complex analytic correlation envelope.
    fft(r,i,true); const mag=new Float64Array(n);
    for(let k=0;k<n;k++) mag[k]=Math.hypot(r[k],i[k]);
    const peak=maxIndex(mag), floor=median(mag);
    return {re:r,im:i,mag,peak,amp:mag[peak],floor,contrast:db(mag[peak]/Math.max(1e-15,floor)),audible,lower,rms,clip:clipFraction(x)};
  };
}
// Fit a complex replica of the known matched-filter impulse response near
// the reference peak. Subtract it before magnitude detection. This removes
// ideal direct-path autocorrelation, including sidelobes, without treating
// arbitrary persistent room echoes as background. Unknown hardware coloration
// and nearby multipath may remain; the resolution guard is still necessary.
export function cancelReference(frame, kernel, rate) {
  const n=frame.re.length, radius=Math.max(2,Math.round(rate*.00018));
  let ar=0,ai=0,energy=0;
  for(let d=-radius;d<=radius;d++) {
    const k=(d+n)%n, j=(frame.peak+d+n)%n;
    const kr=kernel.re[k],ki=kernel.im[k],xr=frame.re[j],xi=frame.im[j];
    ar+=xr*kr+xi*ki;ai+=xi*kr-xr*ki;energy+=kr*kr+ki*ki;
  }
  if(energy<=1e-30)throw new Error('Degenerate reference template.');
  ar/=energy;ai/=energy;
  const mag=new Float64Array(n);
  let before=0,after=0;
  for(let d=0;d<n;d++) {
    const j=(frame.peak+d)%n,kr=kernel.re[d],ki=kernel.im[d];
    mag[d]=Math.hypot(frame.re[j]-(ar*kr-ai*ki),frame.im[j]-(ar*ki+ai*kr));
    if(d<=radius||d>=n-radius){before+=frame.mag[j]**2;after+=mag[d]**2;}
  }
  return {mag,fitResidual:Math.sqrt(after/Math.max(1e-30,before)),floor:median(mag)};
}

// A range cell is not an independent echo at every sample. Keep only separated
// local maxima that survive silence and repeat-support gates.
export function selectEchoes(profile,minimum,resolution) {
  const candidates=profile.filter((p,i)=>p.r>=minimum && p.a>=.025 && p.s>=.75 &&
    p.a>(profile[i-1]?.a??0) && p.a>=(profile[i+1]?.a??Infinity));
  candidates.sort((a,b)=>b.a-a.a);
  const selected=[];
  for(const p of candidates)if(selected.every(q=>Math.abs(q.r-p.r)>=resolution*1.5))selected.push(p);
  return selected.sort((a,b)=>a.r-b.r);
}
export function analyzeFrames(rate, band, silence, active) {
  const n=periodFor(rate);
  if(silence.length<2 || active.length<5) return {ok:false,reason:'Not enough contiguous audio frames.',stats:{band,rate,period:n,frames:active.length,baselineFrames:silence.length}};
  if([...silence,...active].some(x=>x.length!==n || !x.every(Number.isFinite)))return {ok:false,reason:'Invalid PCM frame.',stats:{band,rate,period:n,frames:active.length}};
  const correlate=matchedFilter(rate,band,silence);
  const quiet=silence.map(correlate), all=active.map(correlate);
  const silentPeak=median(quiet.map(a=>a.amp));
  const quietAudible=median(quiet.map(a=>a.audible)), activeAudible=median(all.map(a=>a.audible));
  const leakageDb=10*Math.log10(Math.max(1e-30,activeAudible)/Math.max(1e-30,quietAudible));
  const activeAudibleDb=10*Math.log10(Math.max(1e-30,activeAudible));
  const quietLower=median(quiet.map(a=>a.lower)), activeLower=median(all.map(a=>a.lower));
  const lowerDeltaDb=10*Math.log10(Math.max(1e-30,activeLower)/Math.max(1e-30,quietLower));
  const lowerDbfs=10*Math.log10(Math.max(1e-30,activeLower));
  const stats={band,rate,period:n,frames:all.length,baselineFrames:quiet.length,
    contrastDb:median(all.map(a=>a.contrast)),overSilenceDb:db(median(all.map(a=>a.amp))/Math.max(1e-15,silentPeak)),
    audibleDeltaDb:leakageDb,audibleDbfs:activeAudibleDb,
    lowerBandDeltaDb:lowerDeltaDb,lowerBandDbfs:lowerDbfs,
    quietRmsDbfs:db(median(quiet.map(a=>a.rms))),activeRmsDbfs:db(median(all.map(a=>a.rms))),
    stableFrames:0, strongFrames:0,
    frameStats:all.map(a=>({peak:a.peak,contrastDb:a.contrast,overSilenceDb:db(a.amp/Math.max(1e-15,silentPeak)),rmsDbfs:db(a.rms)})),
    clipping:Math.max(...all.map(a=>a.clip))};
  if(all.every(a=>a.rms<1e-10))return {ok:false,reason:'Microphone delivered silent PCM. Check input device and permission.',stats};
  if(stats.clipping>0) return {ok:false,unsafe:true,reason:'Microphone clipping. Stop and check the audio route.',stats};
  // A coarse audible-band change guard, NOT a certification of inaudibility or SPL.
  // The intended 18–20 kHz signal is itself potentially audible. Do not
  // confuse it with lower-band distortion. Full 200 Hz–20 kHz energy is
  // still reported, but this guard tests <17.5 kHz only; it cannot certify safety.
  if(lowerDeltaDb>10 && lowerDbfs>-65) return {ok:false,unsafe:true,reason:'Large lower-band change detected. Scan stopped (ambient sound or playback leakage).',stats};
  const strong=all.filter(a=>a.contrast>=20 && a.amp>=Math.max(1e-12,silentPeak*2));
  stats.strongFrames=strong.length;
  // Lock to a stable strongest correlation peak, not a browser latency estimate.
  const jitter=Math.max(3,Math.round(rate*.00012));
  let group=[];
  for(const a of strong) {
    const g=strong.filter(b=>Math.abs(circularDiff(b.peak,a.peak,n))<=jitter);
    if(g.length>group.length) group=g;
  }
  stats.stableFrames=group.length;
  if(group.length<Math.max(5,Math.ceil(all.length*.7))) return {ok:false,reason:strong.length<5?'Weak reference: chirp did not stand out from silence/noise.':'Reference peaks unstable across frames.',stats};
  const anchor=group[0].peak;
  stats.referenceLagSamples=(anchor+median(group.map(a=>circularDiff(a.peak,anchor,n)))+n)%n;
  stats.referenceJitterSamples=Math.max(...group.map(a=>Math.abs(circularDiff(a.peak,stats.referenceLagSamples,n))));
  const resolution=C/(2*(band[1]-band[0]));
  // Frequency taper suppresses sidelobes at the cost of a wider main lobe.
  const minimum=Math.max(MIN_RANGE,resolution*2.2);
  const kernel=correlate(chirp(rate,band,n));
  const residuals=group.map(a=>cancelReference(a,kernel,rate));
  stats.referenceFitResidual=median(residuals.map(a=>a.fitResidual));
  // Suppress uncertain reference fits instead of amplifying them into objects.
  // A good fit alone is not proof that the reference is the physical direct path.
  const usable=residuals.map((a,i)=>({a,frame:group[i]})).filter(({a})=>a.fitResidual<=.20);
  stats.cancellationFrames=usable.length;
  if(usable.length<Math.max(5,Math.ceil(group.length*.7)))return {ok:false,reason:'Direct-path model unstable after cancellation.',stats};
  const profile=[];
  for(let j=0;j<=Math.round(MAX_RANGE/RANGE_STEP);j++) {
    const range=j*RANGE_STEP, delay=range*2*rate/C,k=Math.floor(delay),frac=delay-k;
    const raw=[], residual=[], values=[];
    for(const {a,frame} of usable) {
      const scale=Math.max(frame.amp,1e-15);
      raw.push((frame.mag[(frame.peak+k)%n]*(1-frac)+frame.mag[(frame.peak+k+1)%n]*frac)/scale);
      const v=a.mag[k]*(1-frac)+a.mag[k+1]*frac;
      residual.push(v/scale);
      // Compare to both ambient matched-filter peaks and the residual floor.
      const noise=Math.max(3*a.floor,1.5*silentPeak);
      values.push(range<minimum?0:Math.max(0,(v-noise)/scale));
    }
    const amplitude=median(values), support=values.filter(v=>v>=.025).length/values.length;
    profile.push({r:range,a:amplitude,s:support,raw:median(raw),residual:median(residual),masked:range<minimum});
  }
  const echoes=selectEchoes(profile,minimum,resolution);
  return {ok:true,stats,profile,echoes,resolution,minimum};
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
