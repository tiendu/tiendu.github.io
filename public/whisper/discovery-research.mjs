// Scheduled acoustic sounding: no packet, preamble, payload or CRC. Only a
// repeatable time/frequency pattern can qualify an observed tone as a candidate.
import {PROBE_GAIN,researchInternals as I} from './ultrasonic.mjs';
const frequencies=Object.freeze(Array.from({length:17},(_,i)=>18000+250*i));
const order=Object.freeze([0,9,3,14,6,11,1,16,8,4,13,2,10,5,15,7,12]);
const slot=.4,active=.24,pad=.4,passGap=.4,lead=.08,hop=.02,windowSeconds=.04;
const events=Object.freeze([frequencies.map((_,i)=>i),order].flatMap((pass,j)=>pass.map((i,k)=>Object.freeze({frequencyHz:frequencies[i],pass:j,at:pad+j*(frequencies.length*slot+passGap)+k*slot}))));
export const DISCOVERY_TRIAL=Object.freeze({frequencies,events,slot,active,lead,seconds:2*pad+2*frequencies.length*slot+passGap,offsetSearchHz:90});
const supported=(f,rate)=>rate>=44100&&rate<=96000&&f<=rate/2-500;
export const discoveryFrequencies=rate=>frequencies.filter(f=>supported(f,rate));
export function makeDiscoveryTrial(rate){
  if(!Number.isInteger(rate)||!discoveryFrequencies(rate).length)throw Error('Discovery requires 44.1–96 kHz');
  const x=new Float32Array(Math.round(DISCOVERY_TRIAL.seconds*rate));
  for(const e of events){if(!supported(e.frequencyHz,rate))continue;const at=Math.round((e.at+lead)*rate);for(let i=0;i<Math.round(active*rate);i++){const t=i/rate,w=.5-.5*Math.cos(Math.PI*Math.max(0,Math.min(1,Math.min(t,active-t)/.012)));x[at+i]=PROBE_GAIN*w*Math.sin(2*Math.PI*e.frequencyHz*t);}}
  return x;
}
const median=a=>{const b=[...a].sort((x,y)=>x-y);return b.length?(b[Math.floor((b.length-1)/2)]+b[Math.ceil((b.length-1)/2)])/2:null;};
const db=p=>10*Math.log10(Math.max(1e-20,p));
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
// Hann periodograms: resolution is set by the 40 ms window, zero padding
// only interpolates. Precompute FFT indexing/twiddles once per recording.
function spectra(x,rate,fs,erasures){
  const n=Math.round(windowSeconds*rate),step=Math.round(hop*rate),N=2**Math.ceil(Math.log2(n*2)),bins=N/2+1,binHz=rate/N;
  const rev=new Uint32Array(N),cos=new Float64Array(N/2),sin=new Float64Array(N/2),w=Float64Array.from({length:n},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/(n-1))),norm=w.reduce((s,v)=>s+v,0);
  for(let i=1;i<N;i++)rev[i]=(rev[i>>1]>>1)|((i&1)*(N>>1));
  for(let i=0;i<N/2;i++){cos[i]=Math.cos(2*Math.PI*i/N);sin[i]=-Math.sin(2*Math.PI*i/N);}
  const re=new Float64Array(N),im=new Float64Array(N),p=new Float64Array(bins),rows=[];
  const bands=fs.map(f=>({f,lo:Math.ceil((f-90)/binHz),hi:Math.floor((f+90)/binHz),left:Math.max(1,Math.ceil((f-210)/binHz)),right:Math.min(bins-2,Math.floor((f+210)/binHz))}));
  for(const [a,b] of erasures??[])if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<0||b<=a||b>x.length)throw Error('Invalid PCM erasure range');
  for(let at=0;at+n<=x.length;at+=step){
    if(erasures?.some(([a,b])=>at<b&&at+n>a)){rows.push(null);continue;}
    re.fill(0);im.fill(0);for(let i=0;i<n;i++)re[rev[i]]=x[at+i]*w[i];
    for(let size=2;size<=N;size*=2){const half=size/2,d=N/size;for(let k=0;k<N;k+=size)for(let j=0;j<half;j++){const a=k+j,b=a+half,u=j*d,tr=re[b]*cos[u]-im[b]*sin[u],ti=re[b]*sin[u]+im[b]*cos[u];re[b]=re[a]-tr;im[b]=im[a]-ti;re[a]+=tr;im[a]+=ti;}}
    for(let k=0;k<bins;k++)p[k]=2*(re[k]**2+im[k]**2)/(norm*norm);
    rows.push(bands.map(({f,lo,hi,left,right})=>{let k=lo;for(let j=lo+1;j<=hi;j++)if(p[j]>p[k])k=j;const a=db(p[k-1]),b=db(p[k]),c=db(p[k+1]),den=a-2*b+c,delta=den< -1e-9?clamp(.5*(a-c)/den,-.5,.5):0,peak=p[k];const side=[];for(let j=left;j<=right;j++)if(Math.abs(j*binHz-f)>=125)side.push(p[j]);return {power:peak,hz:(k+delta)*binHz,side:median(side)??0};}));
  }
  return {rows,binHz,stepSeconds:step/rate,windowSeconds:n/rate};
}
// Acquire only from scheduled tone-on/off contrast; stationary signals alone
// cannot match. Known schedule alignment is not modem synchronization.
function observation(spec,start,e,index){
  if(index<0)return null;
  const pick=t=>spec.rows[Math.round((start+e.at+t-spec.windowSeconds/2)/spec.stepSeconds)]?.[index]??null;
  const on=[.14,.20,.26].map(pick).filter(Boolean),off=[.04,.36].map(pick).filter(Boolean);
  if(on.length<2||off.length!==2)return null;
  const power=median(on.map(v=>v.power)),noise=Math.max(...off.map(v=>v.power),1e-20),side=median(on.map(v=>v.side)),offset=median(on.map(v=>v.hz-e.frequencyHz));
  const contrastDb=db(power)-db(noise),spectralContrastDb=db(power)-db(side),spread=Math.max(...on.map(v=>v.hz))-Math.min(...on.map(v=>v.hz));
  const detected=power>1e-18&&contrastDb>=6&&spectralContrastDb>=8&&spread<=45&&Math.abs(offset)<=90;
  return {pass:e.pass,signalDbfs:db(power),offSlotDbfs:db(noise),contrastDb,spectralContrastDb,frequencyOffsetHz:offset,withinBurstSpreadHz:spread,detected,windows:on.length};
}
function evaluate(spec,start,fs){
  const byTone=fs.map(()=>[]);for(const e of events){const i=fs.indexOf(e.frequencyHz);if(i>=0){const o=observation(spec,start,e,i);if(o)byTone[i].push(o);}}
  let score=0,repeatable=0,detectedEvents=0;for(const list of byTone){const hit=list.filter(o=>o.detected);detectedEvents+=hit.length;if(hit.length===2&&Math.abs(hit[0].frequencyOffsetHz-hit[1].frequencyOffsetHz)<=35){repeatable++;score+=2+clamp(Math.min(...hit.map(o=>o.contrastDb)),0,30)/30;}else if(hit.length)score+=.25;}
  return {start,byTone,score,repeatable,detectedEvents};
}
function selections(rows){
  const usable=rows.filter(r=>r.repeatable),pairs=[];
  for(let i=0;i<usable.length;i++)for(let j=i+1;j<usable.length;j++){
    const a=usable[i],b=usable[j],spacing=b.frequencyHz-a.frequencyHz;if(spacing<250||spacing>1500)continue;
    const weakestContrastDb=Math.min(a.worstContrastDb,b.worstContrastDb),imbalanceDb=Math.abs(a.receivedDbfs-b.receivedDbfs),weakestReceivedDbfs=Math.min(a.receivedDbfs,b.receivedDbfs);
    pairs.push({tonesHz:[a.frequencyHz,b.frequencyHz],centerHz:(a.frequencyHz+b.frequencyHz)/2,spacingHz:spacing,weakestContrastDb,weakestReceivedDbfs,imbalanceDb,score:Math.min(weakestContrastDb,40)-.5*imbalanceDb});
  }
  pairs.sort((a,b)=>b.score-a.score||b.weakestReceivedDbfs-a.weakestReceivedDbfs||a.spacingHz-b.spacingHz);
  return {bestPair:pairs[0]??null,narrowPair:pairs.find(p=>p.spacingHz<=500)??null,widePair:pairs.find(p=>p.spacingHz>=750)??null,topPairs:pairs.slice(0,5)};
}
export function compareDiscoveryTrial(x,rate,{erasures=null,effectiveSampleRate=rate}={}){
  I.checkSamples(x,rate);if(!Number.isFinite(effectiveSampleRate)||effectiveSampleRate<=0)throw Error('Invalid effective capture rate');
  const fs=discoveryFrequencies(Math.min(rate,effectiveSampleRate));if(!fs.length)throw Error('Capture bandwidth insufficient for discovery');
  const spec=spectra(x,rate,fs,erasures),candidates=[];
  // A partial recording may still have repeatable events; missing events are
  // not silently considered weak tones. Search bounded 20 ms start hypotheses.
  const last=Math.max(-1,x.length/rate-2);
  for(let k=Math.ceil(-1/spec.stepSeconds);k*spec.stepSeconds<=last;k++)candidates.push(evaluate(spec,k*spec.stepSeconds,fs));
  candidates.sort((a,b)=>b.score-a.score||b.repeatable-a.repeatable);const best=candidates[0];
  const alternative=candidates.find(c=>Math.abs(c.start-best.start)>=.24),aligned=best.repeatable>=2&&best.detectedEvents>=4&&(!alternative||alternative.score<best.score*.85);
  const rows=fs.map((frequencyHz,i)=>{const observed=spec.rows.flatMap(r=>r?[r[i]]:[]),peak=observed.reduce((m,v)=>Math.max(m,v.power),0),baseline=median(observed.map(v=>v.power));const runs=aligned?best.byTone[i]:[],hits=runs.filter(o=>o.detected),repeatable=hits.length===2&&Math.abs(hits[0].frequencyOffsetHz-hits[1].frequencyOffsetHz)<=35;
    return {frequencyHz,unscheduledPeakDbfs:db(peak),unscheduledMedianDbfs:baseline===null?null:db(baseline),observedPasses:runs.length,detectedPasses:hits.length,repeatable,receivedDbfs:repeatable?median(hits.map(o=>o.signalDbfs)):null,worstContrastDb:repeatable?Math.min(...hits.map(o=>o.contrastDb)):null,frequencyOffsetHz:repeatable?median(hits.map(o=>o.frequencyOffsetHz)):null,repeatPowerDifferenceDb:repeatable?Math.abs(hits[0].signalDbfs-hits[1].signalDbfs):null,passes:runs};});
  const offsets=rows.filter(r=>r.repeatable).map(r=>r.frequencyOffsetHz);
  return {type:'ultrasonic-discovery-trial',sampleRate:rate,effectiveSampleRate, durationSeconds:x.length/rate,plannedPlaybackSeconds:DISCOVERY_TRIAL.seconds,alignment:{status:aligned?'schedule-detected':'unverified',startSeconds:aligned?best.start:null,bestScore:best.score,alternativeScore:alternative?.score??null,repeatableTones:aligned?best.repeatable:0,detectedEvents:aligned?best.detectedEvents:0,windows:spec.rows.length,erasedWindows:spec.rows.filter(r=>!r).length},spectralWindowMs:1000*spec.windowSeconds,fftBinHz:spec.binHz,offsetSearchHz:90,frequencyOffsetHz:median(offsets),frequencyOffsetSpreadHz:offsets.length?Math.max(...offsets)-Math.min(...offsets):null,unavailableFrequenciesHz:frequencies.filter(f=>!fs.includes(f)),rows,...selections(rows),qualification:'Repeated scheduled tone-on/off contrast, not calibrated SPL or true SNR. Unscheduled peaks alone do not establish transmission. Frequency offset is observed peak minus nominal, not a physical clock measurement. Candidate pairs are unverified for data transmission; no CRC or payload in this trial.'};
}
