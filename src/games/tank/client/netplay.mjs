import { DT, NEUTRAL, predictMovement, movementPositionClear, DIRS } from '../core/world.mjs';
const MS=DT*1000, LIMIT=400;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const same=(a,b)=>a.dir===b.dir&&a.fire===b.fire;
// Input history is local time, not a client-supplied simulation tick. The
// server acknowledges the first tick that consumed a sequence. Replay from
// that time anchor, bounded to 400ms; the server remains authoritative.
export class LocalPrediction {
 constructor(){this.corrections=0;this.reset();}
 reset(){this.history=[];this.sent=new Map();this.base=null;this.display=null;this.offset=null;this.input=NEUTRAL;this.received=0;this.minBaseAt=-Infinity;}
 record(input,now){if(!same(input,this.input)||!this.history.length){if(input.dir!==this.input.dir)this.offset=null;this.input={...input};this.history.push({at:now,input:this.input});}while(this.history.length>1&&this.history[1].at<now-1200)this.history.shift();}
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
  if(!t||t.dead||g.status!=='playing'){this.base=this.display=this.offset=null;return;}
  const previous=this.base,old=this.replay(now);
  const discontinuity=!previous||previous.g.stage!==g.stage||previous.g.tick>g.tick||previous.t.spawnUntil!==t.spawnUntil||previous.t.lives!==t.lives;
  if(discontinuity){this.offset=null;this.display=null;}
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
   const fade=this.offset?Math.max(0,1-(now-this.offset.at)/90):0;
   const dx=old.x+(this.offset?.dx??0)*fade-predicted.x,dy=old.y+(this.offset?.dy??0)*fade-predicted.y,error=Math.hypot(dx,dy);
   this.offset=null;
   if(error>.035){
    this.corrections++;
    // Never blend perpendicular corrections, after releasing, or into a wall.
    // A small same-axis error can fade only while actually driving that way.
    const dir=this.input.dir;
    if(dir>=0&&predicted.moving&&old.dir===dir&&predicted.dir===dir){
     const [vx,vy]=DIRS[dir],along=dx*vx+dy*vy,cross=dx*vy-dy*vx;
     if(Math.abs(cross)<.01&&Math.abs(along)<.10)this.offset={dx:vx*along,dy:vy*along,at:now,dir};
    }
   }
  }
 }
 view(now,enabled=true){
  if(!enabled||!this.base||now-this.received>500)return null;
  const t=this.replay(now);if(!t)return null;
  if(this.offset){
   const fade=Math.max(0,1-(now-this.offset.at)/90),x=t.x+this.offset.dx*fade,y=t.y+this.offset.dy*fade;
   if(fade&&this.input.dir===this.offset.dir&&t.moving&&[.25,.5,.75,1].every(f=>movementPositionClear(this.base.g,t,t.x+(x-t.x)*f,t.y+(y-t.y)*f))){t.x=x;t.y=y;}else this.offset=null;
  }
  // Show the requested facing immediately, even before the next predicted step.
  if(this.input.dir>=0)t.dir=this.input.dir;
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
