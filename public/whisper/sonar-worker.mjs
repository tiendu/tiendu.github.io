import {analyzeFrames} from './sonar.mjs';
let job=null;
self.onmessage=({data:m})=>{
  if(m.type==='begin') {job={...m,silence:[],active:[]};return;}
  if(!job||m.id!==job.id)return;
  if(m.type==='gap') {self.postMessage({id:job.id,error:'Microphone capture interrupted.'});job=null;return;}
  if(m.type!=='frame')return;
  if(m.samples.length!==job.period || (job.previousEnd!==undefined && m.start!==job.previousEnd)){self.postMessage({id:job.id,error:'Non-contiguous capture frames.'});job=null;return;}
  const end=m.start+m.samples.length;job.previousEnd=end;
  if(m.start>=job.quietStart&&end<=job.txStart)job.silence.push(m.samples);
  if(m.start>=job.txStart+job.period&&end<=job.txEnd) {
    job.active.push(m.samples);
    self.postMessage({id:job.id,progress:job.active.length/job.frames});
    if(job.active.length>=job.frames) {
      const j=job;job=null;
      try {self.postMessage({id:j.id,result:analyzeFrames(j.rate,j.band,j.silence,j.active)});}
      catch(e){self.postMessage({id:j.id,error:e.message});}
    }
  }
};
