import {FFT_SIZE,MIN_HZ,logPosition,frequencyAt,nyquist} from './audio-lab-core.mjs?build=audio020';

// Observations of persistent narrowband digital peaks, NOT a calibrated microphone response.
export const PROFILE_BANDS=48, MIN_PEAK_DB=-90, MIN_CONTRAST_DB=12, REQUIRED_FRAMES=3, MAX_GAP_MS=650;
const EMPTY=()=>Array(PROFILE_BANDS).fill(null);
const bandOf=(hz,max)=>Math.min(PROFILE_BANDS-1,Math.floor(logPosition(hz,max)*PROFILE_BANDS));
export function profileKey(settings,rate){
  if(!settings?.deviceId||['default','communications'].includes(settings.deviceId)||!(nyquist(rate)>MIN_HZ))return null;
  // Browser-scoped identifier stays in local storage; never included in diagnostics/export.
  return 'whisper:observed:v1:'+JSON.stringify([settings.deviceId,rate,settings.sampleRate??null,settings.channelCount??null,settings.echoCancellation??null,settings.noiseSuppression??null,settings.autoGainControl??null]);
}
function cleanBands(value,rate){
  const max=nyquist(rate),out=EMPTY();
  if(!(max>MIN_HZ)||!Array.isArray(value)||value.length!==PROFILE_BANDS)return out;
  for(let i=0;i<out.length;i++){
    const b=value[i];if(Array.isArray(b)&&b.length===2&&b.every(Number.isFinite)&&b[0]>=MIN_HZ&&b[1]>=b[0]&&b[1]<max&&bandOf(b[0],max)===i&&bandOf(b[1],max)===i)out[i]=b.slice();
  }return out;
}
function merge(a,b){return a.map((v,i)=>v&&b[i]?[Math.min(v[0],b[i][0]),Math.max(v[1],b[i][1])]:v??b[i]);}
function read(storage,key,rate){try{return cleanBands(JSON.parse(storage?.getItem(key)??'null'),rate);}catch{return EMPTY();}}
export function salientPeaks(bins,rate,fftSize=FFT_SIZE){
  const out=[],step=rate/fftSize,max=nyquist(rate);
  if(!bins||!(max>MIN_HZ)||!Number.isFinite(step)||step<=0)return out;
  // Exclude DC and FFT boundaries. Blackman main-lobe neighbors are not noise samples.
  for(let k=Math.max(3,Math.ceil(MIN_HZ/step));k<Math.min(bins.length-3,Math.floor(max/step));k++){
    const db=bins[k];if(!Number.isFinite(db)||db<MIN_PEAK_DB||db<=bins[k-1]||db<bins[k+1]||db<bins[k-2]||db<bins[k+2])continue;
    const neighbors=[];
    for(let j=Math.max(1,k-16);j<=Math.min(bins.length-1,k+16);j++)if(Math.abs(j-k)>=4){const v=bins[j];if(Number.isFinite(v)||v===-Infinity)neighbors.push(Math.max(-140,v));}
    if(neighbors.length<8)continue;
    neighbors.sort((a,b)=>a-b);const baseline=neighbors[Math.floor(neighbors.length/2)];
    if(db-baseline>=MIN_CONTRAST_DB)out.push(k);
  }return out;
}
export class PassiveProfile{
  constructor(rate,settings={},storage=null){this.rate=rate;this.max=nyquist(rate);this.key=profileKey(settings,rate);this.storage=this.key?storage:null;this.bands=this.storage?read(this.storage,this.key,rate):EMPTY();this.pending=new Map();this.last=null;this.dirty=false;this.savedAt=-Infinity;}
  interrupt(){this.pending.clear();this.last=null;}
  observe(bins,now){
    if(!(this.max>MIN_HZ)||!Number.isFinite(now))return;
    if(this.last!==null&&(now<=this.last||now-this.last>MAX_GAP_MS))this.interrupt();
    this.last=now;const next=new Map();
    for(const k of salientPeaks(bins,this.rate)){
      let count=1;for(let j=k-1;j<=k+1;j++)count=Math.max(count,1+(this.pending.get(j)??0));
      next.set(k,Math.min(count,REQUIRED_FRAMES));if(count<REQUIRED_FRAMES)continue;
      const hz=k*this.rate/FFT_SIZE,i=bandOf(hz,this.max),old=this.bands[i];
      if(!old||hz<old[0]||hz>old[1]){this.bands[i]=old?[Math.min(hz,old[0]),Math.max(hz,old[1])]:[hz,hz];this.dirty=true;}
    }
    this.pending=next;if(this.dirty&&now-this.savedAt>=2000)this.save(now);
  }
  save(now=0){
    if(!this.dirty||!this.storage)return;
    this.savedAt=now;
    try{const combined=merge(this.bands,read(this.storage,this.key,this.rate));this.storage.setItem(this.key,JSON.stringify(combined));this.dirty=false;}catch{this.storage=null;}
  }
  summary(){const bands=this.bands.map((b,i)=>({loHz:frequencyAt(i/PROFILE_BANDS,this.max),hiHz:frequencyAt((i+1)/PROFILE_BANDS,this.max),observed:!!b,observedMinHz:b?.[0]??null,observedMaxHz:b?.[1]??null})),observed=this.bands.filter(Boolean);return {kind:'persistent narrowband digital observations, not microphone bandwidth',sampleRate:this.rate,observedBands:observed.length,totalBands:PROFILE_BANDS,lowestObservedHz:observed.length?Math.min(...observed.map(b=>b[0])):null,highestObservedHz:observed.length?Math.max(...observed.map(b=>b[1])):null,storage:this.storage?'local device profile':'session only',bands};}
}
export function localProfileStorage(){try{return globalThis.localStorage??null;}catch{return null;}}
