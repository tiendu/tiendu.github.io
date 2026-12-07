// Bounded acquisition window, independent candidate lifetimes. No wire changes.
export class BroadcastScannerCore {
 constructor(rate,{find,decode,seconds,valid=()=>true,measure=()=>null,captureFailure=false,scanInterval=.3,pendingScanInterval=.6,windowSeconds=6}={}){
  if(!Number.isInteger(rate)||rate<44100||rate>96000)throw Error('Unsupported sample rate');
  Object.assign(this,{rate,find,decode,seconds,valid,measure,captureFailure,scanInterval,pendingScanInterval,windowSeconds});this.storage=new Float32Array(rate*12);this.reset();
 }
 reset(){this.used=0;this.end=null;this.lastScan=null;this.pending=[];this.resolved=[];}
 push(samples,start){
  const r=this.rate;if(!(samples instanceof Float32Array)||!Number.isSafeInteger(start)||start<0||samples.length>r*2||!samples.every(Number.isFinite))throw Error('Invalid broadcast PCM chunk');
  const gap=this.end!==null&&start!==this.end;if(gap)this.reset();
  const drop=Math.max(0,this.used+samples.length-this.storage.length);if(drop){this.storage.copyWithin(0,drop,this.used);this.used-=drop;}
  this.storage.set(samples,this.used);this.used+=samples.length;this.end=start+samples.length;
  const b=this.storage.subarray(0,this.used),offset=this.end-this.used,packets=[],failures=[],frames=[];
  const diag={lengthRejected:0,duplicateCandidates:0,candidateLimit:0,candidateExpired:0,invalidPayload:0,acceptedCandidates:0};let scanned=false,acquisitionRan=false,crcMiss=false;
  this.resolved=this.resolved.filter(c=>c.position>=offset-r);this.pending=this.pending.filter(c=>{if(c.position<offset){diag.candidateExpired++;return false;}return true;});
  const near=(a,c)=>Math.abs(a.position-c.position)<.10*r;
  if(b.length>=2.2*r&&(this.lastScan===null||this.end-this.lastScan>=Math.round((this.pending.length?this.pendingScanInterval:this.scanInterval)*r))){
   scanned=true;acquisitionRan=true;this.lastScan=this.end;const scanStart=Math.max(0,b.length-Math.round(this.windowSeconds*r)),d={};
   const candidates=this.find(b.subarray(scanStart),r,d);Object.assign(diag,d);
   for(const c of candidates){
    if(!Number.isInteger(c.length)||c.length<9||c.length>20){diag.lengthRejected++;continue;}
    const p={...c,position:offset+scanStart+Math.round(c.startSeconds*r)};if(!Number.isFinite(p.position)||p.position<offset)continue;
    if(this.resolved.some(x=>near(x,p)&&(x.ok||x.length===p.length))||this.pending.some(x=>near(x,p)&&x.length===p.length)){diag.duplicateCandidates++;continue;}
    if(this.pending.length>=8){diag.candidateLimit++;continue;}this.pending.push(p);diag.acceptedCandidates++;
   }
  }
  // Do not consume a failed candidate's presumed body: it may overlap a real frame.
  // Decode at most two complete candidates per callback to bound worker latency.
  let budget=2;this.pending.sort((a,b)=>a.position+this.seconds(a.length)*r-b.position-this.seconds(b.length)*r);
  for(const c of [...this.pending]){
   if(!budget)break;const at=c.position-offset,needed=Math.ceil((this.seconds(c.length)+.06)*r);if(at<0||b.length-at<needed)continue;
   budget--;scanned=true;this.pending.splice(this.pending.indexOf(c),1);
   const from=Math.max(0,at-Math.round(.12*r)),clip=b.subarray(from,at+needed),p=this.decode(clip,r,{...c,startSeconds:(at-from)/r});
   const ok=!!p&&this.valid(p),meta={length:c.length,position:c.position,rate:r,bootstrapSync:c.bootstrapSync,clockPpm:c.ppm,tones:this.measure(clip,r),outcome:ok?'decoded':p?'invalid-payload':'crc-miss'};
   frames.push(meta);this.resolved.push({...c,ok});if(this.resolved.length>64)this.resolved.shift();
   if(ok){packets.push({...p,position:c.position,phy:'room'});this.pending=this.pending.filter(x=>!near(x,c));}
   else if(p)diag.invalidPayload++;
   else {crcMiss=true;failures.push({...meta,phy:'room',...(this.captureFailure?{samples:clip.slice()}:{})});}
  }
  const pendingMs=this.pending.reduce((max,c)=>Math.max(max,(c.position+Math.ceil((this.seconds(c.length)+.06)*r)-this.end)*1000/r),0);
  return {gap,scanned,acquisitionRan,packets,frames,failures,crcMiss,stage:packets.length?'decoded':crcMiss?'crc-miss':diag.acceptedCandidates?'header':this.pending.length?'body':'idle',acquisition:diag,pending:this.pending.length,pendingMs};
 }
}
