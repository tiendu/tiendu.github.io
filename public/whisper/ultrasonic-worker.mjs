import {compareResearch,measureAmbient,scanResearchWindow,compareTimingTrial,trackResearch} from './weak-research.mjs';
import {analyzeResearchProbe,analyzeResearchSweep} from './ultrasonic.mjs';
import {compareModulationTrial} from './modulation-research.mjs';
import {reconstructPCM} from './research-timeline.mjs';

// Keep the raw result as the primary baseline. The repaired result uses the
// same fixed decoder with timestamp-based erasures; tracking is separate.
export function analyzeTimeline(samples,rate,kind,options={},chunkPositions=null){
  const decode=kind==='compare'?compareResearch:kind==='modulation'?compareModulationTrial:compareTimingTrial;
  const raw=decode(samples,rate,options),repair=reconstructPCM(samples,rate,chunkPositions);
  const repaired=repair.samples?decode(repair.samples,rate,{...options,erasures:repair.erasures}):null;
  const chosen=repaired??raw;
  const tracking=kind==='modulation'?null:trackResearch(repair.samples??samples,rate,kind,{...options,erasures:repair.erasures},chosen);
  return {...raw,timelineComparison:{...repair.report,raw,repaired,tracking,qualification:'Raw baseline and gap-aware fixed decoder use the same captured PCM; inserted zeros are erasures, not recovered sound.'+(kind==='modulation'?' No separate tracking fallback for modulation trial.':' Tracking is a separate fallback.')}};
}
self.onmessage=({data})=>{try{const {samples,rate,kind,options,availableCenters,chunkPositions}=data;if(kind==='stream'){self.postMessage({preview:scanResearchWindow(samples,rate,options),offset:data.offset});return;}if(!['probe','sweep','compare','ambient','timing','modulation'].includes(kind))throw Error('Invalid analysis type');self.postMessage({result:kind==='sweep'?analyzeResearchSweep(samples,rate):kind==='ambient'?measureAmbient(samples,rate):['compare','timing','modulation'].includes(kind)?analyzeTimeline(samples,rate,kind,options,chunkPositions):analyzeResearchProbe(samples,rate,availableCenters)});}catch(e){self.postMessage({error:e.message});}};
