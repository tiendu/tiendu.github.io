// Experimental comparison only. No change to the chat PHY or output gain.
import {researchInternals as I,PROBE_GAIN,MAX_RECORD_SECONDS,RESEARCH_MODES,researchBands} from './ultrasonic.mjs';
import {erasurePrefix} from './research-timeline.mjs';
export const PROFILES=Object.freeze({fast:.5,standard:1,medium:1.5,robust:2,ultra:4});
const gap=.35, tau=2*Math.PI;
function profileFactor(profile){const f=PROFILES[profile];if(![.5,1,1.5,2,4].includes(f))throw Error('Unknown research profile');return f;}
// Preserve legacy CRC profile tags. Fractional factors need distinct integer tags.
const profileTag=f=>f===1?0:f===.5?5:f===1.5?6:f;
export function profileSeconds(profile){return 2*I.PAD+2*I.SYNC_SLOT+I.count*I.SLOT*profileFactor(profile);}
export function makeRepeatedProbe(payload,center,mode,rate,profile='standard',repeat=1){
  I.validate(center,rate);const f=profileFactor(profile),seconds=profileSeconds(profile);
  if(!(payload instanceof Uint8Array)||payload.length!==8||!RESEARCH_MODES.includes(mode)||!Number.isInteger(repeat)||repeat<1||repeat>4||repeat*seconds+(repeat-1)*gap>MAX_RECORD_SECONDS-1)throw Error('Invalid probe or repeats exceed recording budget');
  const frame=new Float32Array(Math.ceil(seconds*rate));
  function symbol(at,d,m,bit){const k=Math.round(at*rate);for(let i=0;i<Math.round(d*rate);i++){const t=i/rate,[a,b]=I.shape(t,m,bit,d),p=tau*center*t;frame[k+i]=PROBE_GAIN*(a*Math.cos(p)-b*Math.sin(p));}}
  symbol(I.PAD,I.SYNC_ACTIVE,'chirp',0);symbol(I.PAD+I.SYNC_SLOT,I.SYNC_ACTIVE,'chirp',1);
  I.encodeBits(payload,center,mode,profileTag(f)).forEach((bit,i)=>symbol(I.PAD+2*I.SYNC_SLOT+i*I.SLOT*f,I.ACTIVE*f,mode,bit));
  const step=frame.length+Math.round(gap*rate),out=new Float32Array(step*(repeat-1)+frame.length);for(let i=0;i<repeat;i++)out.set(frame,i*step);return out;
}
const words=Array.from({length:16},(_,i)=>I.word(i));
function researchBaseband(x,rate,center,erasures){const z=I.baseband(x,rate,center);if(erasures?.length)z.erased=erasurePrefix(x.length,rate,erasures);return z;}
function symbolEvidence(z,k,t){const a=I.correlation(z,k,t[0]),b=I.correlation(z,k,t[1]);const erased=!!(a.erased||b.erased);return {v:erased?0:(a.power-b.power)/Math.max(a.power,b.power,1e-20),quality:Math.max(a.score,b.score),erased};}
// Small, bounded timing tracking. Use correlation evidence, not decoded bits
// or CRC, to choose a local timing adjustment. Do not cross symbol boundaries.
function trackedEvidence(z,k,t,previous){let best=null;for(const shift of [previous,previous-1,previous+1]){if(Math.abs(shift)>4)continue;const e=symbolEvidence(z,k+shift,t);const score=e.erased?-1:e.quality*Math.abs(e.v)-.025*Math.abs(shift-previous);if(!best||score>best.score)best={...e,shift,score};}return best;}

// Maximum weighted agreement among all 16 valid SECDED codewords. CRC remains mandatory.
export function softDecode(metrics,center,mode,profile='standard'){return softDecodeTagged(metrics,center,mode,profileTag(profileFactor(profile)));}
export function softDecodeTagged(metrics,center,mode,tag){
  if(metrics.length!==I.count||!metrics.every(Number.isFinite))return null;
  const bytes=new Uint8Array(12);let corrected=0,wi=0,margin=0;
  for(let k=0;k<metrics.length;k+=64)for(let j=0;j<8;j++){
    const m=Array.from({length:8},(_,i)=>metrics[k+i*8+j]);let best=-Infinity,second=-Infinity,n=0;
    for(let v=0;v<16;v++){const s=words[v].reduce((a,b,i)=>a+(b?-1:1)*m[i],0);if(s>best){second=best;best=s;n=v;}else if(s>second)second=s;}
    if(best-second<1e-9)return null; margin+=best-second; corrected+=Number(words[n].some((b,i)=>b!==Number(m[i]<0)));bytes[wi>>1]|=n<<(wi%2?0:4);wi++;
  }
  const payload=bytes.slice(0,8);return new DataView(bytes.buffer).getUint32(8)===I.crc(payload,center,mode,tag)?{payload:Array.from(payload),corrected,meanCodewordMargin:margin/24}:null;
}
// A short complex FIR, estimated from one known preamble chirp. Ridge fit by
// normalized gradient descent; it is a hypothesis, never a replacement for CRC.
// Include negative lags to tolerate a sync peak at a reflected arrival.
function fitChannel(z,k,t){
  const lags=Array.from({length:13},(_,i)=>i-4),n=t.n,hr=new Float64Array(lags.length),hi=new Float64Array(lags.length);
  if(k<0||k+n>z.re.length||z.erased&&z.erased[k+n]>z.erased[k])return null;
  const amp=Math.sqrt((z.p[k+n]-z.p[k])/Math.max(t.power,1e-20));if(!Number.isFinite(amp)||amp<1e-8)return null;
  const norm=lags.length*t.power,step=.8/Math.max(norm,1e-12),ridge=.015*t.power;
  for(let iter=0;iter<65;iter++){
    const gr=new Float64Array(lags.length),gi=new Float64Array(lags.length);
    for(let j=0;j<n;j++){
      let u=-z.re[k+j]/amp,v=-z.im[k+j]/amp;
      for(let l=0;l<lags.length;l++){const i=j-lags[l],a=t.a[i]??0,b=t.b[i]??0;u+=hr[l]*a-hi[l]*b;v+=hr[l]*b+hi[l]*a;}
      for(let l=0;l<lags.length;l++){const i=j-lags[l],a=t.a[i]??0,b=t.b[i]??0;gr[l]+=u*a+v*b;gi[l]+=v*a-u*b;}
    }
    for(let l=0;l<lags.length;l++){hr[l]-=step*(gr[l]+ridge*hr[l]);hi[l]-=step*(gi[l]+ridge*hi[l]);}
  }
  return {lags,hr,hi};
}
function matched(t,h){const a=new Float64Array(t.n),b=new Float64Array(t.n);let power=0;for(let j=0;j<t.n;j++){for(let l=0;l<h.lags.length;l++){const i=j-h.lags[l],u=t.a[i]??0,v=t.b[i]??0;a[j]+=h.hr[l]*u-h.hi[l]*v;b[j]+=h.hr[l]*v+h.hi[l]*u;}power+=a[j]**2+b[j]**2;}return {...t,a,b,power:Math.max(power,1e-20)};}
function attempt(z,c,center,mode,profile,decoder,track=false){
  const f=profileFactor(profile),r=z.r,soft=decoder!=='hard';let attempts=0,bestConfidence=0;
  const h=decoder==='matched'?fitChannel(z,c.k,I.template(r,'chirp',0,I.SYNC_ACTIVE)):null;
  if(decoder==='matched'&&!h)return {attempts,bestConfidence,packet:null};
  for(const ppm of track?[0,500,-500]:[0,500,-500,1000,-1000,2000,-2000]){
    const scale=1+ppm/1e6,offset=center/scale-center;let t=[0,1].map(bit=>I.template(r,mode,bit,I.ACTIVE*f,offset,scale));if(h)t=t.map(v=>matched(v,h));
    for(const shift of track?[0,-1,1]:[0,-1,1,-2,2]){
      const first=c.k+2*I.SYNC_SLOT*r*scale+shift;if(first+(I.count-1)*I.SLOT*f*r*scale+t[0].n>z.re.length)continue;
      attempts++;const m=[];let sum=0,weak=0,erasedSymbols=0,localShift=0,timingAdjustments=0;
      for(let i=0;i<I.count;i++){const k=Math.round(first+i*I.SLOT*f*r*scale);const e=track?trackedEvidence(z,k,t,localShift):symbolEvidence(z,k,t);if(track&&e.shift!==localShift){localShift=e.shift;timingAdjustments++;}const v=e.v;m.push(v);sum+=Math.abs(v);if(Math.abs(v)<.25)weak++;if(e.erased)erasedSymbols++;}
      if(erasedSymbols&&!soft)continue;
      const meanConfidence=sum/I.count;bestConfidence=Math.max(bestConfidence,meanConfidence);
      const p=soft?softDecode(m,center,mode,profile):I.decodeBits(m.map(v=>Number(v<0)),center,mode,profileTag(f));
      if(p)return {attempts,bestConfidence,packet:{...p,centerHz:center,mode,profile,decoder,startSeconds:c.k/r,syncScore:c.s,clockPpm:ppm,timingShiftSamples:shift,meanConfidence,weakSymbols:weak,attempts,...(z.erased?{erasedSymbols}:{}),...(track?{timingTracking:true,timingAdjustments,finalLocalShift:localShift}:{})}};
    }
  }return {attempts,bestConfidence,packet:null};
}
// Scan each bounded recording segment independently so multiple identical payloads
// can be counted by arrival time, not by distinct payload. No guessed successes.
function candidates(z,seconds){const len=Math.round(seconds*z.r),out=[];let best=0;
  for(let start=0;start<z.re.length;start+=len){const end=Math.min(z.re.length,start+len+Math.round(.09*z.r)),re=z.re.subarray(start,end),im=z.im.subarray(start,end),p=new Float64Array(re.length+1);for(let i=0;i<re.length;i++)p[i+1]=p[i]+re[i]**2+im[i]**2;const r=I.sync({re,im,p,r:z.r,erased:z.erased?.subarray(start,end+1)});best=Math.max(best,r.best);for(const c of r.candidates)out.push({k:c.k+start,s:c.s});}
  return {best,list:out.sort((a,b)=>b.s-a.s)};
}
// Bounded timing search around the known repeat spacing. Require an actual
// two-chirp correlation in every participating slot; never synthesize samples.
function repeatCandidate(z,predicted){
  const a=I.template(z.r,'chirp',0,I.SYNC_ACTIVE),b=I.template(z.r,'chirp',1,I.SYNC_ACTIVE),g=Math.round(I.SYNC_SLOT*z.r),radius=Math.round(.06*z.r);let best=null;
  for(let k=Math.max(0,Math.round(predicted)-radius);k<=Math.min(z.re.length-g-b.n,Math.round(predicted)+radius);k++){
    const s=Math.sqrt(I.correlation(z,k,a).score*I.correlation(z,k+g,b).score);if(!best||s>best.s)best={k,s};
  }return best?.s>=.32?best:null;
}
// Retain signed reliability from the most internally consistent timing
// hypothesis. A small local search is bounded to the existing clock grid.
function repeatEvidence(z,c,center,mode,profile){
  const f=profileFactor(profile),r=z.r;let best=null;
  for(const ppm of [0,500,-500,1000,-1000,2000,-2000]){
    const scale=1+ppm/1e6,offset=center/scale-center,t=[0,1].map(bit=>I.template(r,mode,bit,I.ACTIVE*f,offset,scale));
    for(const shift of [0,-1,1,-2,2,-3,3]){
      const first=c.k+2*I.SYNC_SLOT*r*scale+shift;if(first<0||first+(I.count-1)*I.SLOT*f*r*scale+t[0].n>z.re.length)continue;
      const metrics=[],missing=[];let score=0;
      for(let i=0;i<I.count;i++){const k=Math.round(first+i*I.SLOT*f*r*scale),e=symbolEvidence(z,k,t);metrics.push(e.v*e.quality);missing.push(e.erased);score+=Math.abs(e.v)*e.quality;}
      score/=I.count;if(!best||score>best.score)best={metrics,missing,score,ppm,shift};
    }
  }return best;
}
// Only for an explicit identical-payload benchmark. A result counts as one
// recovered group, never as several independent deliveries. Conflicting CRC
// tokens disqualify a group. Without a known token, CRC is not TX verification.
function combineRepeats(z,list,results,{center,mode,profile,repeat,expectedToken}){
  const empty={crcValid:false,verified:null,packet:null,slots:[],reason:'no-repeat-group'};
  if(repeat<2)return {...empty,reason:'single-probe'};
  const hex=p=>p.payload.map(b=>b.toString(16).padStart(2,'0')).join('');
  const observed=Object.values(results).flatMap(d=>d.packets),tokens=new Set([...observed.map(hex),...Object.values(results).flatMap(d=>d.unexpectedTokens.map(p=>p.token))]);
  if(tokens.size>1||expectedToken&&[...tokens].some(t=>t!==expectedToken))return {...empty,reason:'conflicting-token'};
  const anchor=observed.sort((a,b)=>b.syncScore-a.syncScore)[0],step=(profileSeconds(profile)+gap)*z.r;
  // Prefer a CRC-valid anchor. With no anchor, only try a bounded set of
  // preamble candidates and choose the strongest repeat lattice.
  const anchors=anchor?[{k:Math.round(anchor.startSeconds*z.r),s:anchor.syncScore}]:list.slice(0,6);let group=null;
  for(const a of anchors)for(let offset=0;offset<repeat;offset++){
    const slots=[];for(let i=0;i<repeat;i++){const predicted=a.k+(i-offset)*step;if(predicted<0||predicted+(profileSeconds(profile)-2*I.PAD-.06)*z.r>z.re.length)continue;const c=repeatCandidate(z,predicted);if(c)slots.push({...c,index:i});}
    const score=slots.reduce((sum,c)=>sum+c.s,0);if(slots.length>=2&&(!group||slots.length>group.slots.length||slots.length===group.slots.length&&score>group.score))group={slots,score};
  }
  if(!group)return empty;
  const metrics=new Float64Array(I.count),weights=new Float64Array(I.count),slots=[];
  for(const c of group.slots){const e=repeatEvidence(z,c,center,mode,profile);if(!e||e.score<.08)continue;const w=c.s;for(let i=0;i<metrics.length;i++){if(e.missing[i])continue;metrics[i]+=w*e.metrics[i];weights[i]+=w;}slots.push({index:c.index,startSeconds:c.k/z.r,syncScore:c.s,quality:e.score,clockPpm:e.ppm,timingShiftSamples:e.shift,...(z.erased?{erasedSymbols:e.missing.filter(Boolean).length}:{})});}
  if(slots.length<2)return {...empty,slots,reason:'insufficient-evidence'};
  const p=softDecode(Array.from(metrics,(m,i)=>weights[i]?m/weights[i]:0),center,mode,profile);
  if(!p)return {...empty,slots,reason:'combined-crc-failed'};
  if((expectedToken&&hex(p)!==expectedToken)||(tokens.size&& !tokens.has(hex(p))))return {...empty,slots,reason:'combined-token-mismatch'};
  return {crcValid:true,verified:expectedToken?true:null,packet:p,slots,reason:'combined-crc-valid',recoveredWithoutIndividual:observed.length===0};
}
export function compareResearch(x,rate,{center=19500,mode='chirp',profile='standard',repeat=3,expectedToken='',erasures=null}={}){
  I.checkSamples(x,rate);I.validate(center,rate);if(!RESEARCH_MODES.includes(mode)||!Number.isInteger(repeat)||repeat<1||repeat>4||repeat*profileSeconds(profile)+(repeat-1)*gap>MAX_RECORD_SECONDS-1)throw Error('Invalid benchmark selection');
  expectedToken=String(expectedToken).trim().toLowerCase();if(expectedToken&&!/^[0-9a-f]{16}$/.test(expectedToken))throw Error('Expected token must contain 16 hex digits');const tokenHex=p=>p.payload.map(b=>b.toString(16).padStart(2,'0')).join('');
  const z=researchBaseband(x,rate,center,erasures),secs=profileSeconds(profile),{best,list}=candidates(z,secs),results={};
  for(const decoder of ['hard','soft','matched']){const packets=[],observed=[],unexpectedTokens=[];let attempts=0,bestConfidence=0;for(const c of list){if(observed.some(p=>Math.abs(p.startSeconds-c.k/z.r)<secs*.85))continue;if(c.k/z.r+secs-2*I.PAD-.1>x.length/rate)continue;const a=attempt(z,c,center,mode,profile,decoder);attempts+=a.attempts;bestConfidence=Math.max(bestConfidence,a.bestConfidence);if(a.packet){observed.push(a.packet);if(!expectedToken||tokenHex(a.packet)===expectedToken)packets.push(a.packet);else unexpectedTokens.push({startSeconds:a.packet.startSeconds,token:tokenHex(a.packet)});}if(packets.length>=repeat)break;}
    packets.sort((a,b)=>a.startSeconds-b.startSeconds);results[decoder]={attempts,bestConfidence,packets,crcValid:observed.length,verifiedCount:expectedToken?packets.length:null,unexpectedTokens};}
  // Compare only distinct arrivals. CRC-valid tokens must be checked against TX.
  return {type:'ultrasonic-comparison',sampleRate:rate,durationSeconds:x.length/rate,centerHz:center,mode,profile,expectedRepeats:repeat,expectedToken:expectedToken||null,plannedPlaybackSeconds:repeat*secs+(repeat-1)*gap,recordingShorterThanPlayback:x.length/rate<repeat*secs+(repeat-1)*gap,...I.energy(z),bestSyncScore:Math.max(best,...list.map(c=>c.s)),syncCandidates:list.length,decoders:results,combining:combineRepeats(z,list,results,{center,mode,profile,repeat,expectedToken})};
}

// Record with the transmitter silent: in-band digital energy, not calibrated SPL/SNR.
export function measureAmbient(x,rate){I.checkSamples(x,rate);return {type:'ultrasonic-ambient',sampleRate:rate,durationSeconds:x.length/rate,rows:researchBands(rate).map(centerHz=>({centerHz,...I.energy(I.baseband(x,rate,centerHz))}))};}

// Live research preview: one CRC-checked frame in a bounded start interval.
// Soft is tried for all candidates before the more costly matched fallback.
// Offline comparison remains independent and runs all baseline decoders.
function cascade(z,list,{center,mode,profile,expectedToken='',track=false}){
  const hex=p=>p.payload.map(b=>b.toString(16).padStart(2,'0')).join('');
  let attempts=0,bestConfidence=0;const unexpectedTokens=[];
  for(const decoder of track?['soft']:['soft','matched'])for(const c of list){
    const a=attempt(z,c,center,mode,profile,decoder,track);attempts+=a.attempts;bestConfidence=Math.max(bestConfidence,a.bestConfidence);
    if(a.packet){if(!expectedToken||hex(a.packet)===expectedToken)return {packet:a.packet,attempts,bestConfidence,unexpectedTokens};unexpectedTokens.push(hex(a.packet));}
  }
  return {packet:null,attempts,bestConfidence,unexpectedTokens};
}
export function scanResearchWindow(x,rate,{center=19500,mode='chirp',profile='standard',expectedToken='',scanSeconds=1.1}={}){
  I.checkSamples(x,rate);I.validate(center,rate);profileFactor(profile);
  if(!RESEARCH_MODES.includes(mode)||!Number.isFinite(scanSeconds)||scanSeconds<=0||scanSeconds>2||expectedToken&&!/^[0-9a-f]{16}$/.test(expectedToken))throw Error('Invalid live scan options');
  const z=I.baseband(x,rate,center),limit=Math.round(scanSeconds*z.r),end=Math.min(z.re.length,limit+Math.round(.09*z.r));
  const s=I.sync({re:z.re.subarray(0,end),im:z.im.subarray(0,end),p:z.p.subarray(0,end+1),r:z.r});
  const list=s.candidates.filter(c=>c.k>=0&&c.k<limit&&c.k/z.r+profileSeconds(profile)-2*I.PAD+.05<=x.length/rate);
  return {...cascade(z,list,{center,mode,profile,expectedToken}),syncCandidates:list.length,bestSyncScore:s.best};
}

// One tap sends a fixed, short timing trial. Medium remains a manual option;
// all four timings together would leave too little margin in a 30 s recording.
export const TIMING_TRIAL=Object.freeze({center:19500,mode:'chirp',profiles:Object.freeze(['fast','standard','robust'])});
export function makeTimingTrial(payload,rate){
  const {center,mode,profiles}=TIMING_TRIAL,frames=profiles.map(p=>makeRepeatedProbe(payload,center,mode,rate,p,1)),g=Math.round(gap*rate),out=new Float32Array(frames.reduce((n,f)=>n+f.length,0)+g*(frames.length-1));
  let at=0;for(const f of frames){out.set(f,at);at+=f.length+g;}return out;
}
export function compareTimingTrial(x,rate,{expectedToken='',erasures=null}={}){
  I.checkSamples(x,rate);const {center,mode,profiles}=TIMING_TRIAL;I.validate(center,rate);
  expectedToken=String(expectedToken).trim().toLowerCase();if(expectedToken&&!/^[0-9a-f]{16}$/.test(expectedToken))throw Error('Invalid expected TX token');
  const z=researchBaseband(x,rate,center,erasures),{list,best}=candidates(z,profileSeconds('fast')),rows=[];
  for(const profile of profiles){const seconds=profileSeconds(profile),valid=list.filter(c=>c.k/z.r+seconds-2*I.PAD-.05<=x.length/rate).slice(0,24);const r=cascade(z,valid,{center,mode,profile,expectedToken});rows.push({profile,symbolMs:28*profileFactor(profile),seconds,payloadBytesPerSecond:8/seconds,eligibleSyncCandidates:valid.length,crcValid:!!r.packet,verified:expectedToken?!!r.packet:null,...r});}
  const hex=p=>p.payload.map(b=>b.toString(16).padStart(2,'0')).join(''),tokens=new Set(rows.flatMap(r=>r.packet?[hex(r.packet)]:[])),conflicting=tokens.size>1||rows.some(r=>r.unexpectedTokens.length);
  return {type:'ultrasonic-timing-trial',sampleRate:rate,durationSeconds:x.length/rate,centerHz:center,mode,expectedToken:expectedToken||null,plannedPlaybackSeconds:profiles.reduce((n,p)=>n+profileSeconds(p),0)+gap*(profiles.length-1),...I.energy(z),bestSyncScore:best,syncCandidates:list.length,rows,conflictingTokens:conflicting,fastestObservedProfile:conflicting?null:rows.find(r=>r.crcValid)?.profile??null,qualification:'One probe per timing; not a reliability estimate or an automatic chat configuration.'};
}

// Independent, bounded local timing fallback; not counted as baseline delivery.
// Only evaluate profiles without an accepted individual packet in fixed decoding.
export function trackResearch(x,rate,kind,options,fixed){
  const center=kind==='timing'?TIMING_TRIAL.center:fixed.centerHz,mode=kind==='timing'?TIMING_TRIAL.mode:fixed.mode;
  const profiles=kind==='timing'?fixed.rows.filter(v=>!v.crcValid).map(v=>v.profile):Object.values(fixed.decoders).some(v=>v.packets.length)?[]:[fixed.profile];
  if(!profiles.length)return {rows:[],reason:'individual-crc-already-valid'};
  const z=researchBaseband(x,rate,center,options?.erasures),{list}=candidates(z,profileSeconds(kind==='timing'?'fast':fixed.profile)),rows=[];
  for(const profile of profiles){const valid=list.filter(c=>c.k/z.r+profileSeconds(profile)-2*I.PAD-.05<=x.length/rate).slice(0,4);const r=cascade(z,valid,{center,mode,profile,expectedToken:fixed.expectedToken??'',track:true});rows.push({profile,crcValid:!!r.packet,eligibleSyncCandidates:valid.length,...r});}
  return {rows,qualification:'Bounded +/-4 baseband sample local tracking; separate CRC-checked fallback, not additional independent deliveries.'};
}
