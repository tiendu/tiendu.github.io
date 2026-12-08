import {SPECIES,FFT_SIZE,MIN_HZ} from './audio-lab-core.mjs?build=audio013';

// Display-only thresholds on the strongest digital bin in each reference band.
// They are NOT hearing thresholds, SPL, species sensitivity or a hearing test.
export const CURIOUS_DB=-85, EXCITED_DB=-55;
export const MASCOT={id:'jelly',name:'Whisper',icon:[
  '0000000000000000','0000011111100000','0001111111111000','0011111111111100',
  '0111111111111110','0111011111101110','0111111111111110','0011111111111100',
  '0001001001001000','0001001001001000','0001001001001000','0000100100101000',
  '0000100100100100','0001001001000100','0001000001001000','0000000000000000']};
export function bandPeak(bins,rate,lo,hi,fftSize=FFT_SIZE){
  if(!bins||!Number.isFinite(rate)||rate<=0||!Number.isFinite(lo)||!Number.isFinite(hi)||hi<lo)return -Infinity;
  const step=rate/fftSize,first=Math.max(1,Math.ceil(Math.max(MIN_HZ,lo)/step)),last=Math.min(bins.length-1,Math.ceil(rate/2/step)-1,Math.floor(hi/step));
  let db=-Infinity;for(let k=first;k<=last;k++)if(Number.isFinite(bins[k]))db=Math.max(db,bins[k]);return db;
}
// Hysteresis makes the expressions less twitchy at the two display thresholds.
export function moodFor(db,previous='sleeping'){
  if(!Number.isFinite(db))return 'sleeping';
  if(db>=EXCITED_DB||(previous==='excited'&&db>=EXCITED_DB-4))return 'excited';
  if(db>=CURIOUS_DB||(previous!=='sleeping'&&db>=CURIOUS_DB-4))return 'curious';
  return 'sleeping';
}
export function zooReadings(bins,rate,previous={}){return SPECIES.map(a=>{const db=bandPeak(bins,rate,a.lo,a.hi);return {id:a.id,db,mood:moodFor(db,previous[a.id])};});}
export function spritePath(animal,mood='sleeping',frame=0,reduced=false){
  // Frame clock advances only alongside actual analyser reads. No CSS animation.
  const active=mood!=='sleeping',speed=mood==='excited'?2:4,beat=active&&!reduced?Math.floor(Math.max(0,frame)/speed)%4:0;
  let d='';const add=(x,y)=>{if(x>=0&&x<20&&y>=0&&y<20)d+=`M${x} ${y}h1v1h-1z`;};
  animal.icon.forEach((line,y)=>[...line].forEach((v,x)=>{
    if(v!=='1')return;let dx=0,dy=0;
    if(beat){switch(animal.id){
      case 'human': if(y<10)dx=beat===2?1:0; if(beat===2&&y===4&&(x===5||x===10))return;break;
      case 'dog': if(y<5&&(x<5||x>10))dy=beat===2?-2:-1;break;
      case 'cat': if(y<5&&x>10)dx=beat===2?1:0;if(y<5&&x<5)dy=beat===2?-1:0;break;
      case 'bat': if(x<5||x>10)dy=beat===2?2:-1;break;
      case 'elephant': if(y>10)dx=beat===2?2:1;break;
      case 'beluga':dy=beat===2?-2:-1;if(x>11&&y<8)dy+=beat===2?2:0;break;
      case 'jelly':dy=beat===2?-2:-1;if(y>=8)dx=(Math.floor(y/2)%2?1:-1)*(beat===2?1:0);break;
    }}add(x+2+dx,y+2+dy);
  }));return d;
}
export function mascotMood(level){return moodFor(level);}
export function mascotMessage(mood,frame){if(mood==='sleeping')return 'Just drifting...';if(frame%100>=90)return mood==='excited'?'What a ripple!':'What was that?';return 'The room is alive.';}
