import {packMessage,parseFrame,unpackMessage} from './broadcast-wire.mjs';
export const LIMITS=Object.freeze({outbox:16,partial:64,seen:512,ttl:180000,history:128});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const randomID=()=>{let n=0;while(!n)n=globalThis.crypto.getRandomValues(new Uint32Array(1))[0];return n;};
export class Receiver{
 constructor({now=Date.now}={}){this.now=now;this.partial=new Map();this.seen=new Map();}
 prune(){const t=this.now();for(const [k,v] of this.partial)if(t-v.at>=LIMITS.ttl)this.partial.delete(k);for(const [k,v] of this.seen)if(t-v>=LIMITS.ttl)this.seen.delete(k);}
 accept(b){this.prune();const f=parseFrame(b);if(!f||this.seen.has(f.key))return null;
  let a=this.partial.get(f.key);if(!a){if(this.partial.size>=LIMITS.partial)this.partial.delete(this.partial.keys().next().value);a={at:this.now(),count:f.count,parts:new Map()};this.partial.set(f.key,a);}
  if(a.count!==f.count)return null;const prev=a.parts.get(f.index);if(prev){if(prev.length!==f.part.length||prev.some((v,i)=>v!==f.part[i]))return null;}else a.parts.set(f.index,f.part);
  if(a.parts.size!==a.count)return null;this.partial.delete(f.key);const m=unpackMessage(Array.from({length:a.count},(_,i)=>a.parts.get(i)));if(!m)return null;
  if(this.seen.size>=LIMITS.seen)this.seen.delete(this.seen.keys().next().value);this.seen.set(f.key,this.now());return {...m,sender:f.sender,seq:f.seq,key:f.key};
 }
}
// RX is a callback, not a request/response or competing receive() loop.
// Exactly one TX pump owns playback. UI enqueue never awaits the radio.
export class Peer{
 constructor(io,{sender=randomID(),event=()=>{},now=Date.now,pause=sleep,random=Math.random,copies=2,gapMs=350}={}){
  if(!Number.isInteger(copies)||copies<1||copies>3)throw Error('Invalid repeat count');
  if(!Number.isInteger(gapMs)||gapMs<350||gapMs>5000)throw Error('Invalid gap');this.gapMs=gapMs;this.io=io;this.sender=sender;this.event=event;this.now=now;this.pause=pause;this.random=random;this.copies=copies;this.seq=0;this.queue=[];this.rx=new Receiver({now});this.active=false;this.running=false;
 }
 enqueue(name,text){if(!this.active)throw Error('Start listening first');if(this.queue.length>=LIMITS.outbox)throw Error('Queue full');if(this.seq===65535)throw Error('Sequence exhausted; restart peer');const seq=this.seq+1,frames=packMessage(this.sender,seq,name,text);this.seq=seq;
  const q={key:`${this.sender}:${seq}`,seq,frames,at:0,created:this.now()};this.queue.push(q);this.event({type:'queued',key:q.key,seq,fragments:frames.length,copies:this.copies});return q.key;
 }
 receive(b){if(!this.active)return;const f=parseFrame(b);if(!f||f.sender===this.sender)return;this.event({type:'fragment-rx',sender:f.sender,seq:f.seq,index:f.index,count:f.count});const m=this.rx.accept(b);if(m)this.event({type:'message',...m});}
 stop(){this.active=false;}
 async run(){if(this.running)throw Error('TX pump already running');this.running=true;this.active=true;let busyReported=false;
  try{while(this.active){this.rx.prune();for(let i=this.queue.length-1;i>=0;i--){const q=this.queue[i];if(this.now()-q.created>=LIMITS.ttl){this.queue.splice(i,1);this.event({type:'expired',key:q.key});}}
   if(!this.queue.length||!this.io.available()){busyReported=false;await this.pause(150);continue;}
   if(this.io.busy()){if(!busyReported){busyReported=true;this.event({type:'channel-deferred',key:this.queue[0].key,reason:'busy'});}await this.pause(150);continue;}busyReported=false;
   const generation=this.io.generation(),revision=this.io.channelRevision?.(),delay=300+Math.floor(this.random()*900);await this.pause(delay);
   if(!this.active)break;if(!this.io.available()||generation!==this.io.generation()||this.io.busy()||revision!==this.io.channelRevision?.()){this.event({type:'channel-deferred',key:this.queue[0]?.key,reason:'backoff'});continue;}
   const q=this.queue[0];if(!q||this.now()-q.created>=LIMITS.ttl)continue;
   try{this.event({type:'broadcasting',key:q.key,index:q.at%q.frames.length,copy:Math.floor(q.at/q.frames.length)+1});await this.io.send(q.frames[q.at%q.frames.length],{phy:'room'});}
   catch(e){if(e.code==='CHANNEL_BUSY'){this.event({type:'channel-deferred',key:q.key,reason:'turnaround'});await this.pause(150);continue;}if(e.code!=='AUDIO_INTERRUPTED')throw e;this.event({type:'interrupted',key:q.key});await this.pause(250);continue;}
   if(!this.active)break;q.at++;this.queue.shift();if(q.at<q.frames.length*this.copies)this.queue.push(q);else this.event({type:'completed',key:q.key});
   // Give other peers a chance to speak and preserve an RX interval.
   await this.pause(this.gapMs+Math.floor(this.random()*650));
  }}finally{this.active=false;this.running=false;}
 }
}
