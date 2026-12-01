import { DT, NEUTRAL, predictMovement } from '../core/world.mjs';
const MS=DT*1000, LIMIT=400;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const same=(a,b)=>a.dir===b.dir&&a.fire===b.fire;
const sameSegment=(a,b)=>!!a&&!!b&&a.fromX===b.fromX&&a.fromY===b.fromY&&a.toX===b.toX&&a.toY===b.toY;
// Input history is local time, not a client-supplied simulation tick. The
// server acknowledges the first tick that consumed a sequence. Replay from
// that time anchor, bounded to 400ms; the server remains authoritative.
export class LocalPrediction {
 constructor(){this.corrections=0;this.reset();}
 reset(){this.history=[];this.sent=new Map();this.base=null;this.display=null;this.input=NEUTRAL;this.received=0;this.minBaseAt=-Infinity;this.correction=null;}
 record(input,now){if(!same(input,this.input)||!this.history.length){if(input.dir!==this.input.dir)this.correction=null;this.input={...input};this.history.push({at:now,input:this.input});}while(this.history.length>1&&this.history[1].at<now-1200)this.history.shift();}
 sentInput(seq,now){if(!this.sent.has(seq))this.sent.set(seq,now);while(this.sent.size>128)this.sent.delete(this.sent.keys().next().value);}
 replay(now){
  const base=this.base;if(!base)return null;
  const end=Math.min(now,base.at+LIMIT);let t={...base.t},time=base.at;
  let input=NEUTRAL,index=0;
  while(index<this.history.length&&this.history[index].at<=time)input=this.history[index++].input;
  // Respect command transitions, but no substep can exceed the server DT.
  while(time<end-1e-5){
   while(index<this.history.length&&this.history[index].at<=time+1e-5)input=this.history[index++].input;
   const next=Math.min(end,time+MS,this.history[index]?.at??Infinity);
   if(next<=time+1e-5){time=next;continue;}
   t=predictMovement(base.g,t,input,(next-time)/1000,base.g.tick+Math.ceil((next-base.at)/MS));time=next;
  }
  return t;
 }
 receive(g,id,ack,now,rtt){
  const t=g?.players.find(p=>p.id===id);
  if(!t||t.dead||g.status!=='playing'){this.base=this.display=null;this.correction=null;return;}
  const previous=this.base,old=this.correct(this.replay(now),now);this.correction=null;
  const discontinuity=!previous||previous.g.stage!==g.stage||previous.g.tick>g.tick||previous.t.spawnUntil!==t.spawnUntil||previous.t.lives!==t.lives;
  if(discontinuity)this.display=null;
  // Without a usable acknowledgement, keep the previous server-tick time
  // anchor instead of injecting arrival jitter into movement every snapshot.
  let at=previous?previous.at+(g.tick-previous.g.tick)*MS:now-clamp((rtt??100)/2,0,LIMIT);
  const sent=this.sent.get(ack?.seq);
  if(sent!==undefined&&Number.isSafeInteger(ack.tick)&&ack.tick<=g.tick){
   // First applied command tick corresponds approximately to its local send.
   at=sent+(g.tick-ack.tick+1)*MS;
  }
  if(discontinuity){at=now;this.minBaseAt=now;}
  this.base={g,t,at:clamp(at,Math.max(now-LIMIT,this.minBaseAt),now)};this.received=now;
  const predicted=this.replay(now);
  if(!discontinuity&&old&&predicted){
   // Reconcile exactly to the replayed segment, never a free-floating offset.
   if(Math.hypot(old.x-predicted.x,old.y-predicted.y)>.035){
    this.corrections++;
    const m=predicted.cellMove;
    if(sameSegment(old.cellMove,m)&&this.input.dir===m.dir){
     const offset=old.cellMove.progress-m.progress;
     if(Math.abs(offset)<=.18)this.correction={segment:m,offset,at:now};
    }
   }
  }
 }
 correct(t,now){
  const c=this.correction,m=t?.cellMove;
  if(!c||!sameSegment(m,c.segment)||this.input.dir!==m.dir||now-c.at>=80){this.correction=null;return t;}
  const progress=clamp(m.progress+c.offset*(1-(now-c.at)/80),0,1);
  return {...t,x:m.fromX+(m.toX-m.fromX)*progress,y:m.fromY+(m.toY-m.fromY)*progress,cellMove:{...m,progress}};
 }
 view(now,enabled=true){
  if(!enabled||!this.base||now-this.received>500)return null;
  const t=this.correct(this.replay(now),now);if(!t)return null;
  this.display=t;return t;
 }
}
export class NetStats {
 constructor(){this.reset();}
 reset(){this.rtt=null;this.jitter=0;this.gap=1000/15;this.gapJitter=0;this.lastState=null;this.samples=[];this.frames=0;this.bytes=0;this.lastReport=null;this.tick=null;this.report=null;}
 pong(ms){if(ms<0||ms>10000)return;if(this.rtt!==null)this.jitter+=.2*(Math.abs(ms-this.rtt)-this.jitter);this.rtt=this.rtt===null?ms:this.rtt+.25*(ms-this.rtt);}
 state(now,tick){if(this.lastState!==null){const gap=now-this.lastState;if(gap>0&&gap<1000){this.gapJitter+=.2*(Math.abs(gap-this.gap)-this.gapJitter);this.gap+=.2*(gap-this.gap);}}this.lastState=now;this.samples.push({now,tick});while(this.samples.length>1&&this.samples[1].now<now-1200)this.samples.shift();this.tick=tick;}
 interpolation(){return clamp(this.gap+this.gapJitter*.5,55,150);}
 frame(now,corrections){this.frames++;if(this.lastReport===null){this.lastReport=now;return null;}const seconds=(now-this.lastReport)/1000;if(seconds<1)return null;const first=this.samples[0],last=this.samples.at(-1),span=first&&last&&now-last.now<500?(last.now-first.now)/1000:0;
  this.report={fps:Math.round(this.frames/seconds),kb:Math.round(this.bytes/seconds/100)/10,hz:span>0?Math.round((last.tick-first.tick)/span):null,snapshots:span>0?Math.round((this.samples.length-1)/span):null,corrections};
  this.frames=0;this.bytes=0;this.lastReport=now;return this.report;
 }
 text(){const r=this.report??{};return `RTT ${this.rtt===null?'—':Math.round(this.rtt)+'ms'} · JITTER ${this.rtt===null?'—':Math.round(this.jitter)+'ms'}\nFPS ${r.fps??'—'} · SERVER ${r.hz??'—'}Hz · SNAP ${r.snapshots??'—'}Hz\n${r.kb??'—'} KB/s · CORRECTIONS ${r.corrections??0}`;}
}
