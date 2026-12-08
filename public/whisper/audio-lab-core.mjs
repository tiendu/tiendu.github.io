export const VERSION='audio-lab-0.1.3';
export const FFT_SIZE=8192, MIN_HZ=10, ATLAS_MAX_HZ=150000, FLOOR=-110;
export const HISTORY_LENGTH=120, HISTORY_COLUMNS=256, INTERVAL_MS=100;
export const SPECIES=[
  {id:'elephant',name:'Elephant',lo:16,hi:12000,icon:[
    '0000000000000000','0000111111100000','0011111111111000','0111111111111100','1111111111111110','1111111111111110','1110111111101110','1111111111111110','0111111111111100','0011111111111000','0000111111100000','0000011001100000','0000001001100000','0000001001100100','0000000111111100','0000000001110000']},
  {id:'human',name:'Human',lo:20,hi:20000,icon:[
    '0000011111000000','0001111111110000','0001111111110000','0011111111111000','0011011110111000','0011011110111000','0001111111110000','0001110011110000','0000111111100000','0000011111000000','0000001100000000','0000111111100000','0011111111111000','0111111111111100','0111111111111100','0111111111111100']},
  {id:'dog',name:'Dog',lo:67,hi:45000,icon:[
    '0000000000000000','0111000000001110','1111100000011111','1111111111111111','1111111111111111','1110111111101111','1110111111101111','1101111111110111','1101111111110111','0001110001110000','0001110001110000','0001111111110000','0000111011100000','0000011111000000','0000001110000000','0000000000000000']},
  {id:'cat',name:'Cat',lo:45,hi:64000,icon:[
    '0100000000000010','0110000000000110','0111000000001110','0111100000011110','0111111111111110','0111111111111110','0110111111101110','0110111111101110','1111111111111111','0011111001111100','1111111111111111','0001111011110000','0010111111101000','0000011111000000','0000000000000000','0000000000000000']},
  {id:'bat',name:'Bat (ref.)',lo:2000,hi:110000,icon:[
    '1000001001000001','1100001111000011','1110011111100111','1111111111111111','1111110110111111','1111111111111111','1111111111111111','1111111111111111','1100111111110011','1000011111100001','0000011111100000','0000001111000000','0000000110000000','0000000000000000','0000000000000000','0000000000000000']},
  {id:'beluga',name:'Beluga',lo:1000,hi:123000,icon:[
    '0000000000000000','0001110000000000','0011111100000000','0111111110000011','1111111111000111','1110111111101110','1111111111111100','0111111111111000','0011111111110000','0001111111100000','0000111011000000','0000000111000000','0000000010000000','0000000000000000','0000000000000000','0000000000000000']},
];
export const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
export function nyquist(rate){return Number.isFinite(rate)&&rate>0?rate/2:null;}
export function logPosition(hz,max=ATLAS_MAX_HZ,min=MIN_HZ){return clamp(Math.log(Math.max(min,hz)/min)/Math.log(max/min),0,1);}
export function frequencyAt(t,max=ATLAS_MAX_HZ,min=MIN_HZ){return min*Math.pow(max/min,clamp(t,0,1));}
export const matchingSpecies=hz=>SPECIES.filter(a=>hz>=a.lo&&hz<=a.hi).map(a=>a.id);
export function formatHz(hz){if(hz==null||!Number.isFinite(hz))return '—';return hz>=1000?`${(hz/1000).toFixed(hz%1000===0?0:2)} kHz`:`${Math.round(hz)} Hz`;}
export function rmsDb(samples){if(!samples.length)return -Infinity;let sum=0;for(const v of samples)sum+=v*v;return sum>0?10*Math.log10(sum/samples.length):-Infinity;}
export function strongestBin(bins,rate,fftSize=FFT_SIZE){let i=-1,value=-Infinity;for(let k=Math.max(1,Math.ceil(MIN_HZ*fftSize/rate));k<bins.length;k++)if(Number.isFinite(bins[k])&&bins[k]>value){i=k;value=bins[k];}return i<0||value<FLOOR?null:{index:i,hz:i*rate/fftSize,db:value};}
export function readBin(bins,hz,rate,fftSize=FFT_SIZE){if(!bins||!Number.isFinite(hz)||!rate||hz<MIN_HZ||hz>=rate/2)return null;const i=Math.round(hz*fftSize/rate);if(i<1||i>=bins.length)return null;return {hz:i*rate/fftSize,db:Number.isFinite(bins[i])?bins[i]:null};}
// Max bin per log-frequency bucket: preserves narrow tones when the display is small.
export function logBuckets(bins,rate,columns=HISTORY_COLUMNS,fftSize=FFT_SIZE){const out=new Float32Array(columns).fill(-Infinity),end=rate/2,step=rate/fftSize;for(let k=Math.max(1,Math.ceil(MIN_HZ/step));k<bins.length;k++){const i=Math.min(columns-1,Math.floor(logPosition(k*step,end)*columns));if(Number.isFinite(bins[k]))out[i]=Math.max(out[i],bins[k]);} // Low-frequency buckets can be narrower than one FFT bin. Use nearest bin, not invented interpolation.
  for(let i=0;i<columns;i++)if(out[i]===-Infinity){const k=Math.round(frequencyAt((i+.5)/columns,end)/step);if(k>0&&k<bins.length&&Number.isFinite(bins[k]))out[i]=bins[k];}return out;}
export function updatePeakHold(hold,bins){for(let i=0;i<hold.length;i++)if(Number.isFinite(bins[i]))hold[i]=Math.max(hold[i],bins[i]);return hold;}
export function pushHistory(history,frame,limit=HISTORY_LENGTH){history.push(frame);if(history.length>limit)history.splice(0,history.length-limit);return history;}
export const jsonBins=values=>Array.from(values??[],v=>Number.isFinite(v)?Math.round(v*100)/100:null);

// Fixed display scale, independent of the signal or device gain.
// Values above the ceiling saturate visually; raw FFT bins are unchanged.
export const LED_COLUMNS=48, LED_ROWS=24, DISPLAY_CEILING=-30;
export function displayFraction(db){
  return Number.isFinite(db)?clamp((db-FLOOR)/(DISPLAY_CEILING-FLOOR),0,1):0;
}
export function ledCount(db,rows=LED_ROWS){return Math.ceil(displayFraction(db)*rows);}
export function ledColor(row,rows=LED_ROWS){
  const t=(row+.5)/rows;
  return t<.25?'#27e5a0':t<.375?'#d7f75b':t<.625?'#ffb347':t<.85?'#ff6b57':'#ff4fa3';
}
export function ledBands(bins,hold,rate){
  if(!bins||!hold||!nyquist(rate))return [];
  const live=logBuckets(bins,rate,LED_COLUMNS),peaks=logBuckets(hold,rate,LED_COLUMNS);
  return Array.from(live,(db,i)=>({level:ledCount(db),peak:ledCount(peaks[i])}));
}
// Muted phosphor heatmap. Age affects only display brightness, not stored dBFS.
export const PHOSPHOR_STOPS=[
  [0,[6,10,9]], [.22,[18,42,29]], [.45,[48,112,72]],
  [.68,[135,179,102]], [.88,[222,191,115]], [1,[255,242,214]],
];
export function phosphorColor(db,age=0){
  const t=displayFraction(db),i=PHOSPHOR_STOPS.findIndex(([at])=>at>=t);
  const [lo,a]=PHOSPHOR_STOPS[Math.max(0,i-1)], [hi,b]=PHOSPHOR_STOPS[i];
  const f=hi===lo?0:(t-lo)/(hi-lo),base=PHOSPHOR_STOPS[0][1],fade=1-.18*clamp(age,0,1);
  return a.map((v,k)=>Math.round(base[k]+(v+(b[k]-v)*f-base[k])*fade));
}
