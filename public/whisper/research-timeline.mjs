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
