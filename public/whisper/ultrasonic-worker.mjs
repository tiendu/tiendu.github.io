import {DIAGNOSTIC_BUILD,buildFingerprint,diagnosticSpectrum,inspectBootstrap} from './diagnostic-research.mjs';
import {compareResearch,measureAmbient,scanResearchWindow,compareTimingTrial,trackResearch} from './weak-research.mjs';
import {analyzeResearchProbe,analyzeResearchSweep} from './ultrasonic.mjs';
import {compareModulationTrial} from './modulation-research.mjs';
import {compareTrainingTrial} from './training-research.mjs';
import {compareDiscoveryTrial} from './discovery-research.mjs';
import {compareAdaptiveTrial} from './adaptive-research.mjs';
import {compareReliabilityTrial,isReliabilityKind} from './reliability-research.mjs';
import {reconstructPCM} from './research-timeline.mjs';

// Keep the raw result as the primary baseline. The repaired result uses the
// same fixed decoder with timestamp-based erasures; tracking is separate.
export function analyzeTimeline(samples,rate,kind,options={},chunkPositions=null){
  const decode=isReliabilityKind(kind)?(x,r,o)=>compareReliabilityTrial(x,r,{...o,kind}):kind==='compare'?compareResearch:kind==='adaptive'?compareAdaptiveTrial:kind==='discovery'?compareDiscoveryTrial:kind==='training'?compareTrainingTrial:kind==='modulation'?compareModulationTrial:compareTimingTrial;
  const raw=decode(samples,rate,options),repair=reconstructPCM(samples,rate,chunkPositions);
  const repaired=repair.samples?decode(repair.samples,rate,{...options,erasures:repair.erasures}):null;
  const chosen=repaired??raw;
  const tracking=(isReliabilityKind(kind)||['modulation','training','discovery','adaptive'].includes(kind))?null:trackResearch(repair.samples??samples,rate,kind,{...options,erasures:repair.erasures},chosen);
  return {...raw,timelineComparison:{...repair.report,raw,repaired,tracking,qualification:'Raw baseline and gap-aware fixed decoder use the same captured PCM; inserted zeros are erasures, not recovered sound.'+((isReliabilityKind(kind)||['modulation','training','discovery','adaptive'].includes(kind))?' No separate tracking fallback for this trial.':' Tracking is a separate fallback.')}};
}
self.onmessage=({data})=>{try{const {samples,rate,kind,options,availableCenters,chunkPositions}=data;if(kind==='hello'){const requested=data.analysisKind;if(!isReliabilityKind(requested)&&!['probe','sweep','compare','ambient','timing','modulation','training','discovery','adaptive'].includes(requested))throw Error('Invalid analysis type');self.postMessage({hello:true,workerVersion:DIAGNOSTIC_BUILD,build:buildFingerprint(requested)});return;}if(kind==='stream'){self.postMessage({preview:scanResearchWindow(samples,rate,options),offset:data.offset});return;}if(!isReliabilityKind(kind)&&!['probe','sweep','compare','ambient','timing','modulation','training','discovery','adaptive'].includes(kind))throw Error('Invalid analysis type');const result=kind==='sweep'?analyzeResearchSweep(samples,rate):kind==='ambient'?measureAmbient(samples,rate):(isReliabilityKind(kind)||['compare','timing','modulation','training','discovery','adaptive'].includes(kind))?analyzeTimeline(samples,rate,kind,options,chunkPositions):analyzeResearchProbe(samples,rate,availableCenters);
  const build=buildFingerprint(kind);
  if(kind==='adaptive'||isReliabilityKind(kind)){
    const other=kind==='adaptive'?compareReliabilityTrial(samples,rate,{...options,kind:'reliability'}):compareAdaptiveTrial(samples,rate,options);
    result.signalDiagnostics={build,spectrum:diagnosticSpectrum(samples,rate),bootstrap:inspectBootstrap(samples,rate),samePCM:{selected:{kind,sync:result.sync,crcFrames:result.rows.filter(r=>r.crcValid).length},other:{kind:kind==='adaptive'?'reliability':'adaptive',sync:other.sync,crcFrames:other.rows.filter(r=>r.crcValid).length},qualification:'Same raw PCM, different wire formats; cross-format CRC failure is expected and not a decoder regression. Compare bootstrap evidence only.'}};
  }
  self.postMessage({result,build,workerVersion:DIAGNOSTIC_BUILD});}catch(e){self.postMessage({error:e.message});}};
