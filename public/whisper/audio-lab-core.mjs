import {SPRITE_FRAMES} from './audio-lab-sprites.mjs?build=audio021';
export const VERSION='audio-lab-0.2.1';
export const FFT_SIZE=8192, MIN_HZ=10, ATLAS_MAX_HZ=150000, FLOOR=-110;
export const HISTORY_LENGTH=120, HISTORY_COLUMNS=576, INTERVAL_MS=100;
export const SPECIES=[
  {id:'elephant',name:'Elephant',lo:16,hi:12000,icon:SPRITE_FRAMES.elephant[0]},
  {id:'human',name:'Human',lo:20,hi:20000,icon:SPRITE_FRAMES.human[0]},
  {id:'dog',name:'Dog',lo:67,hi:45000,icon:SPRITE_FRAMES.dog[0]},
  {id:'cat',name:'Cat',lo:45,hi:64000,icon:SPRITE_FRAMES.cat[0]},
  {id:'bat',name:'Bat (ref.)',lo:2000,hi:110000,icon:SPRITE_FRAMES.bat[0]},
  {id:'beluga',name:'Beluga',lo:1000,hi:123000,icon:SPRITE_FRAMES.beluga[0]},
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
// Maximum of actual FFT bins per logarithmic bucket. Only buckets containing
// no FFT bin centers may reuse the nearest bin, a display approximation.
export function logBuckets(bins,rate,columns=HISTORY_COLUMNS,fftSize=FFT_SIZE){
  const out=new Float32Array(columns).fill(-Infinity),end=nyquist(rate),step=rate/fftSize;
  if(!bins||!(end>MIN_HZ)||!(step>0))return out;
  const first=Math.max(1,Math.ceil(MIN_HZ/step)),last=Math.min(bins.length-1,Math.ceil(end/step)-1);
  if(last<first)return out;
  const occupied=new Uint8Array(columns);
  for(let k=first;k<=last;k++){
    const i=Math.min(columns-1,Math.floor(logPosition(k*step,end)*columns));occupied[i]=1;
    if(Number.isFinite(bins[k]))out[i]=Math.max(out[i],bins[k]);
  }
  for(let i=0;i<columns;i++)if(!occupied[i]){
    const k=clamp(Math.round(frequencyAt((i+.5)/columns,end)/step),first,last);
    if(Number.isFinite(bins[k]))out[i]=bins[k];
  }
  return out;
}
// The waterfall is the canonical grid. All supported LED densities divide it
// exactly, so a bar covers whole waterfall columns, even after resize.
export const LED_DENSITIES=[48,64,72,96];
export function ledColumnsForWidth(plotWidth){return plotWidth>=600?96:plotWidth>=420?72:plotWidth>=260?64:48;}
export function groupBuckets(buckets,columns){
  if(!Number.isInteger(columns)||columns<=0||buckets.length%columns!==0)throw Error('LED grid must divide the waterfall grid.');
  const span=buckets.length/columns,out=new Float32Array(columns).fill(-Infinity);
  for(let i=0;i<columns;i++)for(let j=i*span;j<(i+1)*span;j++)if(Number.isFinite(buckets[j]))out[i]=Math.max(out[i],buckets[j]);
  return out;
}
// Nearest real snapshot, within 75 ms of each 100 ms display row. Small
// scheduling jitter is visually held, never interpolated or added to exports.
// Longer gaps remain visibly unmeasured. History is chronological.
export function historyRows(history,length=HISTORY_LENGTH,interval=INTERVAL_MS){
  const rows=Array(length).fill(null),latest=history.at(-1)?.t;
  if(!Number.isFinite(latest))return rows;
  let i=history.length-1;
  for(let y=0;y<length;y++){
    const target=latest-y*interval;
    while(i>0&&Math.abs(history[i-1].t-target)<Math.abs(history[i].t-target))i--;
    if(Math.abs(history[i].t-target)<=interval*.75)rows[y]=history[i].db;
  }
  return rows;
}
// Deadline advances on the original cadence, not the late callback time.
// Missed deadlines are skipped, never replayed as duplicate analyser reads.
export function nextSampleDeadline(now,due,interval=INTERVAL_MS){
  return Number.isFinite(due)?due+(Math.floor(Math.max(0,now-due)/interval)+1)*interval:now+interval;
}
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
  const db=FLOOR+((row+.5)/rows)*(DISPLAY_CEILING-FLOOR);
  return colorCss(db);
}
export function ledBands(bins,hold,rate,columns=LED_COLUMNS,liveBuckets=null){
  if(!bins||!hold||!nyquist(rate))return [];
  const live=groupBuckets(liveBuckets??logBuckets(bins,rate),columns),peaks=groupBuckets(logBuckets(hold,rate),columns);
  return Array.from(live,(db,i)=>({db,level:ledCount(db),peak:ledCount(peaks[i])}));
}
// One fixed dBFS palette. Each stop is an actual level, not a time or row index.
export const INTENSITY_STOPS=[
  [-110,[8,13,10]], [-100,[22,79,61]], [-90,[33,155,104]],
  [-80,[56,223,149]], [-70,[200,236,85]], [-60,[255,187,67]],
  [-50,[255,112,78]], [-30,[255,66,110]],
];
export const GAP_COLOR=[49,52,54];
function interpolateColor(db){
  const i=INTENSITY_STOPS.findIndex(([at])=>at>=db);
  const [lo,a]=INTENSITY_STOPS[Math.max(0,i-1)], [hi,b]=INTENSITY_STOPS[i];
  const f=hi===lo?0:(db-lo)/(hi-lo);
  return a.map((v,k)=>Math.round(v+(b[k]-v)*f));
}
// Both charts and the legend use the same small 1 dB lookup table.
const INTENSITY_COLORS=Array.from({length:DISPLAY_CEILING-FLOOR+1},(_,i)=>interpolateColor(FLOOR+i));
export function colorForDb(db){
  return INTENSITY_COLORS[clamp(Math.round((Number.isFinite(db)?db:FLOOR)-FLOOR),0,DISPLAY_CEILING-FLOOR)];
}
export function colorCss(db){return `rgb(${colorForDb(db).join(',')})`;}
// Interior cells indicate their level; the top lit cell represents the measured
// band maximum, so its color matches the hottest pixel in the same waterfall band.
export function ledCellColor(row,band,rows=LED_ROWS){
  return row===band.level-1?colorCss(band.db):ledColor(row,rows);
}
export function waterfallColor(row,column){return row?colorForDb(row[column]):GAP_COLOR;}
