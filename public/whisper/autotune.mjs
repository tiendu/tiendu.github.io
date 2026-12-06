import {TONE_POOL,TIMINGS,adaptiveProfile} from './modem.mjs';
import {bandModem} from './bands.mjs';
// Relative channel estimates, not calibrated SNR or a guarantee of delivery.
export function chooseConfig(training,band='compatible'){
  const rows=bandModem(band).TONE_POOL.map((frequencyHz,i)=>{
    const t=training?.find(t=>t.frequencyHz===frequencyHz);
    const db=Number(t?.toneDbfs),residual=Number(t?.residualDbfs),purity=Number(t?.purity);
    return {i,frequencyHz,db,purity,margin:db-residual,score:db+10*Math.log10(Math.max(.01,purity))+.35*Math.max(-10,Math.min(25,db-residual))};
  }).filter(t=>Number.isFinite(t.score)&&Number.isFinite(t.margin)&&t.purity>=0&&t.purity<=1);
  if(rows.length!==8)throw Error('incomplete channel training');
  const best=Math.max(...rows.map(t=>t.db));
  const ranked=rows.slice().sort((a,b)=>b.score-a.score||a.i-b.i);
  const good=ranked.filter(t=>t.purity>=.8&&t.margin>=6&&t.db>=best-15);
  // Do not rely on a single deep-faded tone. Keep an explicit conservative pair.
  const maskOf=a=>a.reduce((m,t)=>m|(1<<t.i),0);
  const count=good.length===8?8:good.length>=4?4:2;
  const chosen=(count===2?ranked:good).slice(0,count);
  const mask=maskOf(chosen);
  const minMargin=Math.min(...chosen.map(t=>t.margin));
  const timing=count===2?3:minMargin>=12?0:minMargin>=6?1:2;
  // Pair must be a subset of primary mask for an explicit, deterministic fallback.
  return {mask,timing,fallbackMask:count===2?mask:maskOf(chosen.slice(0,2))};
}
export function fallbackConfigs(c){
  adaptiveProfile(c);
  const fallback={mask:c.fallbackMask,timing:3};
  if(adaptiveProfile(fallback).tones.length!==2||(fallback.mask&c.mask)!==fallback.mask)throw Error('invalid fallback tone mask');
  const candidates=[{mask:c.mask,timing:c.timing},{mask:c.mask,timing:Math.min(TIMINGS.length-1,c.timing+1)},fallback];
  return candidates.filter((v,i,a)=>a.findIndex(x=>x.mask===v.mask&&x.timing===v.timing)===i);
}
export const configEquals=(a,b)=>!!a&&!!b&&a.mask===b.mask&&a.timing===b.timing;
export function describeConfig(c,band='compatible'){const modem=bandModem(band),p=modem.adaptiveProfile(c),[active,guard]=modem.TIMINGS[c.timing];return `${p.tones.length}-FSK · ${active}+${guard} ms · ${p.tones.join(', ')} Hz`;}
