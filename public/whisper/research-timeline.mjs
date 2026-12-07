// These timestamps describe the Web Audio render clock, not the physical ADC.
// A suspended audio context may stop advancing currentFrame entirely.
export class CaptureTimeline {
  constructor(){this.firstFrame=null;this.endFrame=null;this.nextSequence=0;this.timestampedChunks=0;this.untimestampedChunks=0;this.gapFrames=0;this.overlapFrames=0;this.sequenceGaps=0;this.reorderedChunks=0;this.done=null;}
  add(meta,n){
    if(!Number.isSafeInteger(meta?.startFrame)||meta.startFrame<0||!Number.isSafeInteger(meta?.sequence)||meta.sequence<0){this.untimestampedChunks++;return;}
    const {startFrame,sequence}=meta;this.timestampedChunks++;
    if(sequence>this.nextSequence)this.sequenceGaps+=sequence-this.nextSequence;
    if(sequence<this.nextSequence)this.reorderedChunks++;
    this.nextSequence=Math.max(this.nextSequence,sequence+1);
    if(this.firstFrame===null)this.firstFrame=startFrame;
    if(this.endFrame!==null){const d=startFrame-this.endFrame;if(d>0)this.gapFrames+=d;else if(d<0)this.overlapFrames-=d;}
    this.endFrame=Math.max(this.endFrame??0,startFrame+n);
  }
  finish(meta){if(Number.isSafeInteger(meta?.nextSequence)&&meta.nextSequence>=0)this.done={nextSequence:meta.nextSequence,lastEndFrame:meta.lastEndFrame??null,noInputFrames:meta.noInputFrames??null};}
  report(){const trailing=this.done&&this.endFrame!==null&&Number.isSafeInteger(this.done.lastEndFrame)?Math.max(0,this.done.lastEndFrame-this.endFrame):null;
    return {firstFrame:this.firstFrame,endFrame:this.endFrame,renderSpanFrames:this.firstFrame===null?null:this.endFrame-this.firstFrame,timestampedChunks:this.timestampedChunks,untimestampedChunks:this.untimestampedChunks,gapFrames:this.gapFrames,overlapFrames:this.overlapFrames,sequenceGaps:this.sequenceGaps,reorderedChunks:this.reorderedChunks,doneReceived:!!this.done,trailingFrames:trailing,noInputFrames:this.done?.noInputFrames??null,missingTrailingChunks:this.done?Math.max(0,this.done.nextSequence-this.nextSequence):null,qualification:'Render clock only; callback delay and hardware/OS sample loss outside this clock are not proof of PCM gaps.'};}
}

// A reconstruction is a hypothesis about Web Audio time, not recovered sound.
// The input is the exact concatenation of accepted chunks. Never invent a
// position for an untimestamped, overlapping or reordered chunk.
export function reconstructPCM(samples,rate,chunks){
  const rawFrames=samples.length,base={rawFrames,insertedFrames:0,gaps:[],status:'unavailable',reason:'no-timestamps'};
  if(!Array.isArray(chunks)||!chunks.length)return {report:base};
  let at=0,end=null,first=null,inserted=0;const gaps=[];
  const fail=reason=>({report:{...base,reason,gaps,observedGapFrames:inserted}});
  for(const c of chunks){
    if(!Number.isSafeInteger(c.startFrame)||c.startFrame<0||!Number.isSafeInteger(c.length)||c.length<=0||!Number.isSafeInteger(c.startFrame+c.length))return fail('invalid-or-mixed-timestamps');
    if(first===null)first=c.startFrame;
    if(end!==null){const d=c.startFrame-end;if(d<0)return fail('overlapping-or-reordered-chunks');if(d>0){gaps.push({startFrame:end-first,endFrame:c.startFrame-first,rawOffset:at,frames:d,startSeconds:(end-first)/rate,durationSeconds:d/rate});inserted+=d;}}
    at+=c.length;end=c.startFrame+c.length;
    if(at>rawFrames)return fail('chunk-length-mismatch');
  }
  if(at!==rawFrames)return fail('chunk-length-mismatch');
  const report={...base,gaps,observedGapFrames:inserted,renderFrames:rawFrames+inserted};
  if(!inserted)return {report:{...report,status:'continuous',reason:null}};
  // Never allocate from an unbounded render clock. Raw analysis remains usable.
  if(rawFrames+inserted>Math.floor(rate*30))return {report:{...report,reason:'render-span-exceeds-30-seconds'}};
  const pcm=new Float32Array(rawFrames+inserted);let from=0,to=0;
  for(const g of gaps){pcm.set(samples.subarray(from,g.rawOffset),to);to+=g.rawOffset-from+g.frames;from=g.rawOffset;}
  pcm.set(samples.subarray(from),to);
  return {samples:pcm,erasures:gaps.map(g=>[g.startFrame,g.endFrame]),report:{...report,status:'reconstructed',reason:null,insertedFrames:inserted}};
}

// Prefix count of baseband samples touched by an erasure (including FIR halo).
// Any symbol whose correlation window touches this mask has no signed evidence.
export function erasurePrefix(length,rate,ranges){
  if(!ranges?.length)return null;
  const stride=Math.round(rate/3000),half=Math.ceil(rate*.0025),n=Math.ceil(length/stride),delta=new Int32Array(n+1);
  for(const [a,b] of ranges){
    if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<0||b<=a||b>length)throw Error('Invalid PCM erasure range');
    const start=Math.max(0,Math.ceil((a-half)/stride)),end=Math.min(n,Math.floor((b-1+half)/stride)+1);
    delta[start]++;delta[end]--;
  }
  const p=new Uint32Array(n+1);let active=0;for(let i=0;i<n;i++){active+=delta[i];p[i+1]=p[i]+Number(active>0);}return p;
}

// Discard startup chunks until a contiguous PCM interval has been observed.
// Untimestamped ScriptProcessor fallback can only qualify by sample count/time.
export class CaptureWarmup {
  constructor(rate,startedAt){this.rate=rate;this.startedAt=startedAt;this.discardedFrames=0;this.contiguousFrames=0;this.gapFrames=0;this.lastEnd=null;this.lastSequence=null;this.lastNoInput=0;this.timestamped=true;this.readyAt=null;}
  add(meta,n,now){
    if(this.readyAt!==null)throw Error('Warmup already completed');
    const valid=Number.isSafeInteger(meta?.startFrame)&&meta.startFrame>=0&&Number.isSafeInteger(meta?.sequence)&&meta.sequence>=0;
    if(!valid)this.timestamped=false;
    if(valid&&this.lastEnd!==null){const d=meta.startFrame-this.lastEnd;if(d>0)this.gapFrames+=d;if(d!==0||meta.sequence!==this.lastSequence+1)this.contiguousFrames=0;}
    if(valid){this.lastEnd=meta.startFrame+n;this.lastSequence=meta.sequence;this.lastNoInput=meta.noInputFrames??this.lastNoInput;}
    else{this.lastEnd=null;this.lastSequence=null;}
    this.discardedFrames+=n;this.contiguousFrames+=n;
    if(this.contiguousFrames>=this.rate*.75&&now-this.startedAt>=1000){this.readyAt=now;return true;}return false;
  }
  normalize(meta){if(!meta||this.lastSequence===null)return meta;const base=this.lastSequence+1;return {...meta,...(Number.isSafeInteger(meta.sequence)?{sequence:meta.sequence-base}:{}),...(Number.isSafeInteger(meta.nextSequence)?{nextSequence:meta.nextSequence-base}:{}),...(Number.isSafeInteger(meta.noInputFrames)?{noInputFrames:Math.max(0,meta.noInputFrames-this.lastNoInput)}:{})};}
  report(){return {discardedFrames:this.discardedFrames,discardedSeconds:this.discardedFrames/this.rate,contiguousFrames:this.contiguousFrames,gapFrames:this.gapFrames,elapsedSeconds:this.readyAt===null?null:(this.readyAt-this.startedAt)/1000,timestamped:this.timestamped,qualification:'Startup PCM discarded before Ready; render-clock continuity only, ultrasonic bandwidth unverified.'};}
}
