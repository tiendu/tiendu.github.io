// Repeatable timing experiments using the measured channel. Each scheduled
// frame has a distinct calibration sequence and CRC domain. No global schedule
// is required for acquisition, and no holdout or payload is used to align.
import {researchInternals as I,PROBE_GAIN} from './ultrasonic.mjs';
import {softDecodeTagged} from './weak-research.mjs';
import {encodeRoomFec,decodeRoomFec,roomBody,verifyRoomBody,validRoomLength} from './room-fec.mjs';
import {erasurePrefix} from './research-timeline.mjs';
export const RELIABILITY_KINDS=Object.freeze(['reliability','reliability-fast','reliability-robust']);
export const LINK_KINDS=Object.freeze(['link-primary','link-fast','link-fallback']);
export const isLinkKind=k=>LINK_KINDS.includes(k);
export const isReliabilityKind=k=>RELIABILITY_KINDS.includes(k)||isLinkKind(k);
const profiles={reliability:28,'reliability-fast':14,'reliability-robust':56,'link-primary':28,'link-fast':14,'link-fallback':28};
function modem(kind){
const compact=kind==='compact-control',live=kind==='live-link'||compact;
if(!live&&!isReliabilityKind(kind))throw Error('Unknown reliability timing');
const symbolMs=compact?14:live?28:profiles[kind],factor=symbolMs/28;
const center=18500,slot=.028*factor,active=.0225*factor,pad=compact?.08:.16,gap=.35,bootAt=pad,bootSlot=compact?.04:.08,bootActive=compact?.028:.056,bootLead=compact?.006:.012;
const boot=Object.freeze(compact?[1,1,0,1,0,1,0,0,1,0,1,1]:[1,0,1,1,0,0,1,0,1,1,0,1]);
const guardSeconds=isLinkKind(kind)?1.5:0;
const modes=live?['quad-1']:isLinkKind(kind)?(kind==='link-fallback'?['alternate-1','alternate-2','alternate-3']:['quad-1','quad-2','quad-3','quad-4']):symbolMs===56?['alternate-1','quad-1']:['alternate-1','quad-1','quad-2','alternate-2'];
const modeOf=m=>m.split('-')[0],tones=Object.fromEntries(modes.map(m=>[m,modeOf(m)==='quad'?[-500,-250,0,250]:[0,250]])),gray=[0,1,3,2];
const bps=m=>modeOf(m)==='quad'?2:1,tag=m=>live?168:120+[...RELIABILITY_KINDS,...LINK_KINDS].indexOf(kind)*8+modes.indexOf(m);
const calCount=16,holdCount=24,calAt=bootAt+boot.length*bootSlot+(compact?.028:.056),holdAt=calAt+calCount*slot,payloadAt=holdAt+holdCount*slot;
const seconds=m=>payloadAt+I.count/bps(m)*slot+pad;
const trial={kind,center,symbolMs,guardSeconds,seconds:guardSeconds+modes.reduce((a,m)=>a+seconds(m),0)+gap*(modes.length-1),bootstrapHz:18000,bootAt,bootSlot,bootActive,bootLead,bootstrapPattern:boot,calAt,holdAt,payloadAt,slot,active,calCount,holdCount,configurations:modes.map(m=>({id:m,mode:modeOf(m),tonesHz:tones[m].map(f=>center+f),bitsPerSymbol:bps(m),seconds:seconds(m)}))};
// Separate deterministic balanced permutations; no random payload used here.
function sequence(n,q,seed){const out=Array.from({length:n},(_,i)=>i%q);let state=seed;for(let i=n-1;i>0;i--){state=(Math.imul(state,1664525)+1013904223)>>>0;const j=Math.floor(state/4294967296*(i+1));[out[i],out[j]]=[out[j],out[i]];}return out;}
const symbols=(m,part)=>sequence(part==='calibration'?calCount:holdCount,tones[m].length,((part==='calibration'?0x7d29aa31:0xc251ef13)+Math.imul(compact?213:live?144:tag(m),0x9e3779b9))>>>0);
const tau=2*Math.PI;
function envelope(t,d){return .5-.5*Math.cos(Math.PI*Math.max(0,Math.min(1,Math.min(t,d-t)/.0015)));}
function tone(t,hz,d){const a=envelope(t,d),p=tau*hz*t;return [a*Math.cos(p),a*Math.sin(p)];}
function write(x,rate,at,d,shape){const start=Math.round(at*rate);for(let i=0;i<Math.round(d*rate);i++){const t=i/rate,[u,v]=shape(t),p=tau*center*t;x[start+i]=PROBE_GAIN*(u*Math.cos(p)-v*Math.sin(p));}}
function make(payload,rate){I.validate(center,rate);if(!(payload instanceof Uint8Array)||payload.length!==8)throw Error('Expected 8-byte reliability payload');const frames=modes.map(m=>{const x=new Float32Array(Math.ceil(seconds(m)*rate));boot.forEach((v,i)=>{if(v)write(x,rate,bootAt+i*bootSlot+bootLead,bootActive,t=>tone(t,-500,bootActive));});const emit=(seq,at)=>seq.forEach((v,i)=>write(x,rate,at+i*slot,active,t=>tone(t,tones[m][v],active)));emit(symbols(m,'calibration'),calAt);emit(symbols(m,'holdout'),holdAt);const bits=I.encodeBits(payload,center,'chirp',tag(m)),sy=modeOf(m)==='quad'?Array.from({length:bits.length/2},(_,i)=>gray.indexOf(bits[2*i]*2+bits[2*i+1])):bits;emit(sy,payloadAt);return x;});const g=Math.round(gap*rate),guard=Math.round(guardSeconds*rate),x=new Float32Array(guard+frames.reduce((n,f)=>n+f.length,0)+g*(frames.length-1));let at=guard;for(const f of frames){x.set(f,at);at+=f.length+g;}return x;}
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:0,median=a=>{const v=[...a].sort((x,y)=>x-y);return v.length?v[Math.floor(v.length/2)]:0;};
const db=p=>10*Math.log10(Math.max(1e-20,p));
const hex=p=>p.payload.map(v=>v.toString(16).padStart(2,'0')).join('');
function bank(r,fs,ppm=0){const scale=1+ppm/1e6,offset=center/scale-center,n=Math.round(active*r*scale);return fs.map(f=>{const a=new Float64Array(n),b=new Float64Array(n);let power=0;for(let i=0;i<n;i++){const t=i/r,[u,v]=tone(t/scale,f,active),p=tau*offset*t,c=Math.cos(p),s=Math.sin(p);a[i]=u*c-v*s;b[i]=u*s+v*c;power+=a[i]**2+b[i]**2;}return {a,b,power,n};});}
// 18 kHz on/off acquisition. Integrate only the middle of each burst;
// no payload or holdout symbols are used to select alignment. Reject stationary
// tones and require calibration to distinguish the fixed scheduled slots.
function bootstrapScanner(z){const r=z.r,n=Math.round((compact?.02:.04)*r),lead=Math.round((compact?.01:.02)*r),fs=[-500,...new Set(Object.values(tones).flat())],unique=[...new Set(fs)],prefixes=new Map(unique.map(f=>{const a=new Float64Array(z.re.length+1),b=new Float64Array(a.length);for(let i=0;i<z.re.length;i++){const p=tau*f*i/r,c=Math.cos(p),s=Math.sin(p);a[i+1]=a[i]+z.re[i]*c+z.im[i]*s;b[i+1]=b[i]+z.im[i]*c-z.re[i]*s;}return [f,{a,b}];}));
  function power(f,a,b){const v=prefixes.get(f);return ((v.a[b]-v.a[a])**2+(v.b[b]-v.b[a])**2)/(b-a)**2;}
  function score(k){if(k+Math.round((boot.length-1)*bootSlot*r)+lead+n>z.re.length)return 0;let on=[],off=[],coherence=[];for(let i=0;i<boot.length;i++){const a=k+Math.round(i*bootSlot*r)+lead,b=a+n;if(a<0||b>z.re.length||z.erased&&z.erased[b]>z.erased[a])continue;const p=power(-500,a,b);if(boot[i]){on.push(p);coherence.push(p/Math.max((z.p[b]-z.p[a])/n,1e-20));}else off.push(p);}if(on.length<6||off.length<4)return 0;const p=median(on),q=median(off);if(p<1e-16||p<q*4)return 0;return Math.min(1,median(coherence))*Math.max(0,(p-q)/(p+q+1e-20));}
  const known=modes.map(m=>symbols(m,'calibration')),cn=Math.round(.014*r*factor),cl=Math.round(.004*r*factor);
  function calibrationScore(k,i){const seq=known[i],f=tones[modes[i]];if(k<0||k+Math.round((seq.length-1)*slot*r)+cl+cn>z.re.length)return 0;let total=0;for(let j=0;j<seq.length;j++){const a=k+Math.round(j*slot*r)+cl,b=a+cn,e=(z.p[b]-z.p[a])/cn;if(e<1e-16||z.erased&&z.erased[b]>z.erased[a])continue;const p=f.map(v=>power(v,a,b)/e);total+=p[seq[j]]-Math.max(...p.filter((_,v)=>v!==seq[j]));}return Math.max(0,total/seq.length);}
  const peaks=[];let best=0;for(let k=-Math.round(.24*r);k<z.re.length-boot.length*bootSlot*r;k+=Math.max(1,Math.round(.004*r))){const s=score(k);best=Math.max(best,s);if(s<.22)continue;const old=peaks.at(-1);if(old&&k-old.k<.15*r){if(s>old.s)Object.assign(old,{k,s});}else peaks.push({k,s});}return {score,calibrationScore,best,peaks:peaks.sort((a,b)=>b.s-a.s).slice(0,64)};}
// The common burst preamble gives candidates, while the distinct known
// calibration identifies each frame. Assign non-overlapping physical intervals
// at most once; CRC tags independently bind the decoded payload to frame ID.
function chooseFrames(z){
  const r=z.r,scanner=bootstrapScanner(z),candidates=[];
  for(const seed of scanner.peaks)for(const [i,m] of modes.entries()){
    let found=null;const predicted=Math.round(seed.k-bootAt*r);
    for(let delta=-Math.round(.06*r);delta<=Math.round(.06*r);delta+=Math.max(1,Math.round(.002*r))){
      const k=predicted+delta;if(k+Math.round(payloadAt*r)>z.re.length)continue;
      const f=scanner.score(k+Math.round(bootAt*r)),cal=scanner.calibrationScore(k+Math.round(calAt*r),i),s=f+2*cal;
      // Cropped prefixes have fewer independent sync observations.
      if(f>=.22&&cal>=(k<0?.55:.20)&&(!found||s>found.s))found={k,fsk:f,cal,s,id:m};
    }
    if(found)candidates.push(found);
  }
  candidates.sort((a,b)=>b.s-a.s);const slots=new Map(),used=[];
  for(const c of candidates){
    if(slots.has(c.id))continue;
    const end=c.k+seconds(c.id)*r;
    if(used.some(v=>c.k<v.end-.12*r&&end>v.k+.12*r))continue;
    slots.set(c.id,c);used.push({k:c.k,end});
  }
  return {slots,bootstrapBest:scanner.best,bootstrapCandidates:scanner.peaks.length,identifiedFrames:slots.size};
}
function observe(z,k,t){const c=t.map(v=>I.correlation(z,k,v));const power=c.map(v=>v.power/t[0].n),q=Math.max(...c.map(v=>v.score));return {power,q,scores:c.map(v=>v.score),erased:k<0||k+t[0].n>z.re.length||c.some(v=>v.erased)||q<.15||Math.max(...power)<1e-14};}
function samplesAt(z,k,at,count,ppm,t){const scale=1+ppm/1e6;return Array.from({length:count},(_,i)=>observe(z,Math.round(k+(at+i*slot)*z.r*scale),t));}
const winner=p=>p.indexOf(Math.max(...p));
function calibrate(z,c,m){const known=symbols(m,'calibration');let best=null;for(const ppm of [0,500,-500,1000,-1000,2000,-2000]){const t=bank(z.r,tones[m],ppm);for(let shift=-12;shift<=12;shift+=2){const k=c.k+shift,obs=samplesAt(z,k,calAt,calCount,ppm,t);const score=mean(obs.map((o,i)=>o.erased?0:o.scores[known[i]]));if(!best||score>best.score)best={k,ppm,t,obs,score,shift};}}
  const perTone=tones[m].map((offsetHz,i)=>{const rows=best.obs.filter((o,j)=>known[j]===i&&!o.erased),p=median(rows.map(o=>o.power[i])),q=mean(rows.map(o=>o.scores[i]));return {offsetHz,frequencyHz:center+offsetHz,usable:rows.length,power:p,receivedDbfsProxy:db(p),meanExpectedCorrelation:q,rawCorrect:rows.filter(o=>winner(o.power)===i).length};});const max=Math.max(...perTone.map(t=>t.power)),usable=perTone.every(t=>t.usable>=3&&t.power>1e-14&&t.meanExpectedCorrelation>=.15);const gains=perTone.map(t=>usable?Math.min(16,max/Math.max(t.power,1e-20)):1);return {...best,gains,usable,perTone:perTone.map((t,i)=>({...t,relativePowerDb:db(t.power/Math.max(max,1e-20)),normalization:gains[i]}))};}
const label=(m,s)=>modeOf(m)==='quad'?gray[s]:s;
function validation(obs,known,m,gains){const q=tones[m].length,b=bps(m),matrix=Array.from({length:q},()=>Array(q).fill(0)),erasedByTone=Array(q).fill(0);let errors=0,bitErrors=0,decided=0;for(let i=0;i<known.length;i++){const o=obs[i],a=known[i];if(o.erased){erasedByTone[a]++;continue;}const w=winner(o.power.map((p,j)=>p*gains[j]));matrix[a][w]++;decided++;errors+=Number(a!==w);const diff=label(m,a)^label(m,w);bitErrors+=(diff&1)+((diff>>1)&1);}return {symbols:known.length,decidedSymbols:decided,erasedSymbols:known.length-decided,coverage:decided/known.length,symbolErrors:errors,bitErrors,decidedBits:decided*b,bitErrorRate:decided?bitErrors/(decided*b):null,symbolErrorRate:decided?errors/decided:null,confusionMatrix:matrix,erasedByTone};}
function decodePayload(z,c,m,gains,expected){let attempts=0,unexpectedTokens=[];for(const ppm of [...new Set([c.ppm,0,500,-500,1000,-1000,2000,-2000])]){const t=bank(z.r,tones[m],ppm);for(const shift of [0,-1,1,-2,2,-3,3]){const obs=samplesAt(z,c.k+shift,payloadAt,I.count/bps(m),ppm,t);if(Math.round(c.k+shift+(payloadAt+(obs.length-1)*slot)*z.r*(1+ppm/1e6))+t[0].n>z.re.length)continue;attempts++;const metrics=obs.flatMap(o=>{if(o.erased)return Array(bps(m)).fill(0);const p=o.power.map((v,i)=>v*gains[i]),max=Math.max(...p,1e-20);return (modeOf(m)==='quad'?[1,0]:[0]).map(bit=>(Math.max(...p.filter((_,i)=>!(label(m,i)>>bit&1)))-Math.max(...p.filter((_,i)=>label(m,i)>>bit&1)))/max*o.q);});const p=softDecodeTagged(metrics,center,'chirp',tag(m));if(!p)continue;if(expected&&hex(p)!==expected){if(!unexpectedTokens.includes(hex(p)))unexpectedTokens.push(hex(p));continue;}return {crcValid:true,verified:expected?true:null,packet:{...p,clockPpm:ppm,timingShiftSamples:shift,erasedSymbols:obs.filter(o=>o.erased).length},attempts,unexpectedTokens};}}return {crcValid:false,verified:expected?false:null,packet:null,attempts,unexpectedTokens};}
function compare(x,rate,{expectedToken='',erasures=null}={}){I.checkSamples(x,rate);I.validate(center,rate);expectedToken=String(expectedToken).trim().toLowerCase();if(expectedToken&&!/^[0-9a-f]{16}$/.test(expectedToken))throw Error('Invalid expected TX token');const z=I.baseband(x,rate,center);if(erasures?.length)z.erased=erasurePrefix(x.length,rate,erasures);const {slots,...sync}=chooseFrames(z);const rows=modes.map(mode=>{const config={id:mode,mode:modeOf(mode),symbolMs,tonesHz:tones[mode].map(f=>center+f),bitsPerSymbol:bps(mode),seconds:seconds(mode)};const c=slots.get(mode);if(!c)return {...config,alignment:'no-sync',crcValid:false,raw:null,calibrated:null,training:null};const cal=calibrate(z,c,mode),ones=tones[mode].map(()=>1),obs=samplesAt(z,cal.k,holdAt,holdCount,cal.ppm,cal.t),known=symbols(mode,'holdout');const trusted=cal.score>=.28&&c.cal>=.20&&cal.obs.filter(o=>!o.erased).length>=calCount*.75;const holdoutComplete=Math.round(cal.k+(holdAt+(holdCount-1)*slot)*z.r*(1+cal.ppm/1e6))+cal.t[0].n<=z.re.length;const rawValidation=trusted&&holdoutComplete?validation(obs,known,mode,ones):null,calibratedValidation=trusted&&holdoutComplete&&cal.usable?validation(obs,known,mode,cal.gains):null;const raw=trusted?decodePayload(z,cal,mode,ones,expectedToken):null,calibrated=trusted&&cal.usable?decodePayload(z,cal,mode,cal.gains,expectedToken):null;return {...config,alignment:trusted?'training-aligned':'tentative',startSeconds:cal.k/z.r,bootstrapSync:c.fsk,acquisitionCalibrationScore:c.cal,clockPpm:cal.ppm,training:{calibrationSymbols:calCount,holdoutSymbols:holdCount,calibrationExpectedCorrelation:cal.score,holdoutComplete,calibrationUsable:cal.usable,tones:cal.perTone,rawValidation,calibratedValidation},raw,calibrated,crcValid:!!(raw?.crcValid||calibrated?.crcValid)};});const tokens=new Set(rows.flatMap(r=>[r.raw,r.calibrated].filter(v=>v?.packet).map(v=>hex(v.packet))));const conflictingTokens=tokens.size>1||rows.some(r=>Boolean(r.raw?.unexpectedTokens.length||r.calibrated?.unexpectedTokens.length));
  const complete=rows.filter(r=>r.crcValid).length;
  function aggregateValidation(frames,key){
    const validations=frames.map(r=>r.training?.[key]).filter(Boolean),bits=validations.reduce((a,v)=>a+v.decidedBits,0),errors=validations.reduce((a,v)=>a+v.bitErrors,0);
    const decided=validations.reduce((a,v)=>a+v.decidedSymbols,0),erased=validations.reduce((a,v)=>a+v.erasedSymbols,0),expected=frames.length*holdCount;
    return {validatedFrames:validations.length,expectedSymbols:expected,decidedSymbols:decided,erasedSymbols:erased,unmeasuredSymbols:expected-decided-erased,coverage:decided/expected,decidedBits:bits,bitErrors:errors,bitErrorRate:bits?errors/bits:null};
  }
  const summary=[...new Set(modes.map(modeOf))].sort().map(mode=>{const frames=rows.filter(r=>r.mode===mode),valid=frames.filter(r=>r.crcValid).length,airtime=frames.reduce((a,r)=>a+r.seconds,0);return {mode,symbolMs,expectedFrames:frames.length,alignedFrames:frames.filter(r=>r.alignment==='training-aligned').length,rawCrcFrames:frames.filter(r=>r.raw?.crcValid).length,calibratedCrcFrames:frames.filter(r=>r.calibrated?.crcValid).length,crcValidFrames:valid,deliveryRate:valid/frames.length,rawValidation:aggregateValidation(frames,'rawValidation'),calibratedValidation:aggregateValidation(frames,'calibratedValidation'),grossBitrate:1000/symbolMs*(mode==='quad'?2:1),nominalPayloadBytesPerSecond:8*frames.length/airtime,observedPayloadBytesPerSecond:8*valid/airtime};});
  return {type:'ultrasonic-reliability-trial',kind,symbolMs,sampleRate:rate,durationSeconds:x.length/rate,centerHz:center,expectedToken:expectedToken||null,plannedPlaybackSeconds:trial.seconds,guardSeconds,recordingShorterThanPlayback:x.length/rate<trial.seconds,...I.energy(z),sync,rows,summary,expectedFrames:rows.length,crcValidFrames:complete,deliveryRate:complete/rows.length,observedPayloadBytesPerSecond:8*complete/trial.seconds,conflictingTokens,runStatus:conflictingTokens?'conflicting-tokens':complete?'crc-observed':'no-valid-crc',qualification:'Independent frame acquisition using bootstrap and frame-specific calibration, CRC domain binds frame ID and timing. Compact training differs from v0.7.11. Delivery rate is observed CRC-valid scheduled frames, not a reliability estimate; without expected token, TX is unverified. Conflicting tokens invalidate run-level interpretation. Holdout BER excludes erasures. Per-mode throughput excludes interframe gaps; total includes gaps and initial silence. Repeated payload bytes are not unique application goodput. No chat integration.'};}
// Streaming window: complete independent frames only. Reuse measured primary
// training, timing and tone bank, but use a dedicated CRC domain for link traffic.
function scanLive(x,rate){
  if(!live)throw Error('Live PHY only');
  I.checkSamples(x,rate);I.validate(center,rate);
  const z=I.baseband(x,rate,center),r=z.r,m=modes[0],scanner=bootstrapScanner(z),candidates=[];
  for(const seed of scanner.peaks){
    const predicted=seed.k-Math.round(bootAt*r);let found=null;
    for(let delta=-Math.round(.06*r);delta<=Math.round(.06*r);delta+=Math.max(1,Math.round(.002*r))){
      const k=predicted+delta;
      if(k<0||k+Math.round((seconds(m)-.06)*r)>z.re.length)continue;
      const f=scanner.score(k+Math.round(bootAt*r)),cal=scanner.calibrationScore(k+Math.round(calAt*r),0),s=f+2*cal;
      if(f>=.22&&cal>=.20&&(!found||s>found.s))found={k,fsk:f,cal,s};
    }
    if(found)candidates.push(found);
  }
  const packets=[],used=[];
  for(const c of candidates.sort((a,b)=>b.s-a.s)){
    if(used.some(k=>Math.abs(k-c.k)<(seconds(m)-.15)*r))continue;
    const cal=calibrate(z,c,m);
    if(cal.score<.28||cal.obs.filter(o=>!o.erased).length<calCount*.75)continue;
    const raw=decodePayload(z,cal,m,tones[m].map(()=>1),'');
    const calibrated=!raw.crcValid&&cal.usable?decodePayload(z,cal,m,cal.gains,''):null;
    const result=raw.crcValid?raw:calibrated;
    if(!result?.crcValid)continue;
    used.push(c.k);packets.push({startSeconds:cal.k/r,payload:result.packet.payload,decoder:raw.crcValid?'raw':'calibrated',corrected:result.packet.corrected,attempts:raw.attempts+(calibrated?.attempts??0),bootstrapSync:c.fsk});
  }
  return packets.sort((a,b)=>a.startSeconds-b.startSeconds);
}
// Room v1: the measured live prefix and 16 training symbols, then a protected
// two-byte length header and variable SECDED/CRC body. No holdout on chat frames.
const roomHeaderAt=holdAt,roomBodyAt=roomHeaderAt+16*slot;
const roomSeconds=length=>roomBodyAt+(length+4)*8*slot+pad;
function makeRoom(payload,rate,guard=.5){
  I.validate(center,rate);const data=roomBody(payload,compact?202:201);if(compact&&payload.length>32)throw Error('Compact control length');if(![.5,1.5].includes(guard))throw Error('Invalid room guard');
  const x=new Float32Array(Math.ceil((guard+roomSeconds(payload.length))*rate));
  boot.forEach((v,i)=>{if(v)write(x,rate,guard+bootAt+i*bootSlot+bootLead,bootActive,t=>tone(t,-500,bootActive));});
  const emit=(seq,at)=>seq.forEach((v,i)=>write(x,rate,guard+at+i*slot,active,t=>tone(t,tones['quad-1'][v],active)));
  const bitsToSymbols=bits=>Array.from({length:bits.length/2},(_,i)=>gray.indexOf(bits[2*i]*2+bits[2*i+1]));
  emit(symbols('quad-1','calibration'),calAt);
  emit(bitsToSymbols(encodeRoomFec(Uint8Array.of(payload.length,payload.length^255))),roomHeaderAt);
  emit(bitsToSymbols(encodeRoomFec(data)),roomBodyAt);return x;
}
function roomMetrics(z,k,at,bytes,ppm,gains,t){return samplesAt(z,k,at,bytes*8,ppm,t).flatMap(o=>{if(o.erased)return [0,0];const p=o.power.map((v,i)=>v*gains[i]),max=Math.max(...p,1e-20);return [1,0].map(bit=>(Math.max(...p.filter((_,i)=>!(gray[i]>>bit&1)))-Math.max(...p.filter((_,i)=>gray[i]>>bit&1)))/max*o.q);});}
function findRoom(x,rate,diagnostics){
  I.checkSamples(x,rate);I.validate(center,rate);const z=I.baseband(x,rate,center),r=z.r,scanner=bootstrapScanner(z),candidates=[];
  if(diagnostics)Object.assign(diagnostics,{peaks:scanner.peaks.length,candidates:0,calibrationRejected:0,headerRejected:0,headers:0});
  for(const seed of scanner.peaks){let found=null;const predicted=Math.round(seed.k-bootAt*r);
    for(let delta=-Math.round(.06*r);delta<=Math.round(.06*r);delta+=Math.max(1,Math.round(.002*r))){const k=predicted+delta;if(k<0||k+Math.round((roomBodyAt+.015)*r)>z.re.length)continue;const f=scanner.score(k+Math.round(bootAt*r)),cal=scanner.calibrationScore(k+Math.round(calAt*r),0),s=f+2*cal;if(f>=.22&&cal>=.20&&(!found||s>found.s))found={k,fsk:f,cal,s};}
    if(found)candidates.push(found);
  }
  if(diagnostics)diagnostics.candidates=candidates.length;
  const out=[];for(const c of candidates.sort((a,b)=>b.s-a.s).slice(0,8)){
    if(out.some(p=>Math.abs(p.startSeconds-c.k/r)<.25))continue;
    const cal=calibrate(z,c,'quad-1');if(cal.score<.28||cal.obs.filter(o=>!o.erased).length<12){if(diagnostics)diagnostics.calibrationRejected++;continue;}
    const gainsList=[[1,1,1,1],...(cal.usable?[cal.gains]:[])];let header=null;
    for(const gains of gainsList){const h=decodeRoomFec(roomMetrics(z,cal.k,roomHeaderAt,2,cal.ppm,gains,cal.t),2);if(h&&validRoomLength(h.bytes[0])&&(!compact||h.bytes[0]<=32)&&(h.bytes[0]^h.bytes[1])===255){header=h;break;}}
    if(header){out.push({startSeconds:cal.k/r,length:header.bytes[0],ppm:cal.ppm,gains:cal.usable?cal.gains:null,bootstrapSync:c.fsk,score:c.s});if(diagnostics)diagnostics.headers++;}else if(diagnostics)diagnostics.headerRejected++;
  }return out.sort((a,b)=>a.startSeconds-b.startSeconds);
}
function decodeRoom(x,rate,c){I.checkSamples(x,rate);I.validate(center,rate);if(!validRoomLength(c.length)||!Number.isFinite(c.startSeconds))return null;const z=I.baseband(x,rate,center),r=z.r,k=Math.round(c.startSeconds*r);let attempts=0;
  for(const gains of [[1,1,1,1],...(c.gains?[c.gains]:[])])for(const ppm of [...new Set([c.ppm,0,500,-500,1000,-1000,2000,-2000])]){const t=bank(r,tones['quad-1'],ppm);for(const shift of [0,-1,1,-2,2]){if(k+shift<0||Math.round(k+shift+(roomBodyAt+(c.length+4)*8*slot)*r*(1+ppm/1e6))>z.re.length)continue;attempts++;const result=verifyRoomBody(decodeRoomFec(roomMetrics(z,k+shift,roomBodyAt,c.length+4,ppm,gains,t),c.length+4),c.length,compact?202:201);if(result)return {...result,startSeconds:c.startSeconds,bootstrapSync:c.bootstrapSync,decoder:gains.every(g=>g===1)?'raw':'calibrated',attempts};}}
  return null;
}
return {trial,make,compare,symbols,scanLive,makeRoom,findRoom,decodeRoom,roomSeconds};
}
export const reliabilityTrial=kind=>modem(kind).trial;
export const makeReliabilityTrial=(payload,rate,kind='reliability')=>modem(kind).make(payload,rate);
export const compareReliabilityTrial=(x,rate,{kind='reliability',...options}={})=>modem(kind).compare(x,rate,options);
export const reliabilitySymbols=(kind,id,part)=>modem(kind).symbols(id,part);

export const LIVE_FRAME_SECONDS=5.144;
export const LIVE_GUARD_SECONDS=1.5;
export function makeLiveFrame(payload,rate,{guard=true}={}){
  const frame=modem('live-link').make(payload,rate);if(!guard)return frame;
  const lead=Math.round(LIVE_GUARD_SECONDS*rate),out=new Float32Array(lead+frame.length);out.set(frame,lead);return out;
}
export const scanLiveFrames=(x,rate)=>modem('live-link').scanLive(x,rate);

const roomModem=modem('live-link');
export const roomFrameSeconds=n=>roomModem.roomSeconds(n);
export const makeRoomFrame=(bytes,rate,guard=.5)=>roomModem.makeRoom(bytes,rate,guard);
export const findRoomHeaders=(x,rate,diagnostics)=>roomModem.findRoom(x,rate,diagnostics);
export const decodeRoomFrame=(x,rate,c)=>roomModem.decodeRoom(x,rate,c);

// Experimental compact control PHY: distinct preamble, calibration and CRC domain.
const compactModem=modem('compact-control');
export const compactFrameSeconds=n=>compactModem.roomSeconds(n);
export const makeCompactFrame=(bytes,rate,guard=.5)=>compactModem.makeRoom(bytes,rate,guard);
export const findCompactHeaders=(x,rate)=>compactModem.findRoom(x,rate);
export const decodeCompactFrame=(x,rate,c)=>compactModem.decodeRoom(x,rate,c);
