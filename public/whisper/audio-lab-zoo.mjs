import {SPECIES,FFT_SIZE,MIN_HZ} from './audio-lab-core.mjs?build=audio021';

// Display-only thresholds on the strongest digital bin in each reference band.
// They are NOT hearing thresholds, SPL, species sensitivity or a hearing test.
export const CURIOUS_DB=-85, EXCITED_DB=-55;
import {SPRITE_FRAMES} from './audio-lab-sprites.mjs?build=audio021';
export const MASCOT={id:'jelly',name:'Whisper',icon:SPRITE_FRAMES.jelly[0]};
// One scan returns both coordinates of the same FFT bin. No interpolation or peak hold.
export function bandPeakReading(bins,rate,lo,hi,fftSize=FFT_SIZE){
  const empty={hz:null,db:-Infinity};
  if(!bins||!Number.isFinite(rate)||rate<=0||!Number.isFinite(lo)||!Number.isFinite(hi)||hi<lo||!Number.isFinite(fftSize)||fftSize<=0)return empty;
  const step=rate/fftSize,first=Math.max(1,Math.ceil(Math.max(MIN_HZ,lo)/step)),last=Math.min(bins.length-1,Math.ceil(fftSize/2)-1,Math.floor(hi/step));
  let db=-Infinity,index=-1;
  for(let k=first;k<=last;k++)if(Number.isFinite(bins[k])&&bins[k]>db){db=bins[k];index=k;}
  return index<0?empty:{hz:index*step,db};
}
export function bandPeak(bins,rate,lo,hi,fftSize=FFT_SIZE){return bandPeakReading(bins,rate,lo,hi,fftSize).db;}
// Hysteresis makes the expressions less twitchy at the two display thresholds.
export function moodFor(db,previous='sleeping'){
  if(!Number.isFinite(db))return 'sleeping';
  if(db>=EXCITED_DB||(previous==='excited'&&db>=EXCITED_DB-4))return 'excited';
  if(db>=CURIOUS_DB||(previous!=='sleeping'&&db>=CURIOUS_DB-4))return 'curious';
  return 'sleeping';
}
export function zooReadings(bins,rate,previous={}){return SPECIES.map(a=>{const {hz,db}=bandPeakReading(bins,rate,a.lo,a.hi);return {id:a.id,hz,db,mood:moodFor(db,previous[a.id])};});}
const poses=[0,1,0,2];
const speedBySpecies={human:7,dog:4,cat:5,bat:2,elephant:5,beluga:4,jelly:4};
const paths=new Map(Object.entries(SPRITE_FRAMES).map(([id,frames])=>[id,frames.map(grid=>grid.map((row,y)=>[...row].map((v,x)=>v==='1'?`M${x} ${y}h1v1h-1z`:'').join('')).join(''))]));
export function spritePath(animal,mood='sleeping',frame=0,reduced=false){
  const speed=Math.max(1,(speedBySpecies[animal.id]??4)-(mood==='excited'?1:0));
  const pose=mood==='sleeping'||reduced?0:poses[Math.floor(Math.max(0,frame)/speed)%poses.length];
  return paths.get(animal.id)?.[pose]??'';
}
export function mascotMood(level){return moodFor(level);}
export function mascotMessage(mood,frame){if(mood==='sleeping')return 'Just drifting...';if(frame%100>=90)return mood==='excited'?'What a ripple!':'What was that?';return 'The room is alive.';}
