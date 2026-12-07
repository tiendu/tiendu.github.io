import {TYPES as T,packLive,unpackLive,fragmentText,Reassembly,randomSession,MAX_SEQUENCE} from './live-link-wire.mjs';
export const LINK_LIMITS=Object.freeze({attempts:3,ackWaitMs:16000,queue:3});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const parse=bytes=>{try{return unpackLive(bytes);}catch{return null;}};
// A owns the channel. B responds to requests only. No competing initiators,
// automatic idle emissions, or unbounded retries. Controller methods serialize.
export class LiveController{
  constructor(io,{session=randomSession(),event=()=>{},limits=LINK_LIMITS,now=()=>Date.now(),pause=sleep}={}){
    this.io=io;this.session=session;this.event=event;this.limits=limits;this.now=now;this.pause=pause;this.seq=0;this.rx=new Reassembly();this.connected=false;this.failed=false;this.pending=0;this.tail=Promise.resolve();
  }
  serial(fn){if(this.pending>=this.limits.queue)throw Error('Link queue full');this.pending++;const run=this.tail.then(()=>{if(this.failed)throw Error('Link uncertain; reconnect both devices');return fn();});this.tail=run.catch(()=>{});return run.finally(()=>this.pending--);}
  async exchange(frame,match){
    const bytes=packLive({...frame,session:this.session});
    for(let attempt=1;attempt<=this.limits.attempts;attempt++){
      if(attempt>1){this.event({type:'retry',seq:frame.seq??0,attempt});await this.pause(350);}
      const started=this.now();await this.io.send(bytes);const end=this.now()+this.limits.ackWaitMs;
      for(let ignored=0;ignored<16&&this.now()<end;ignored++){
        const data=await this.io.receive(Math.max(1,end-this.now()));if(!data)break;
        const p=parse(data);if(p?.session===this.session&&match(p)){this.event({type:'response',seq:p.seq,rttMs:this.now()-started,attempt});return p;}
      }
    }
    this.failed=true;this.connected=false;throw Error('No matching response after 3 attempts; delivery uncertain. Reconnect both devices.');
  }
  connect(){return this.serial(async()=>{if(this.connected)return;await this.exchange({type:T.HELLO},p=>p.type===T.HELLO_ACK&&p.seq===0);this.connected=true;this.event({type:'connected',session:this.session});});}
  sendText(text,id){const fragments=fragmentText(text);return this.serial(async()=>{
    if(!this.connected)throw Error('Connect first');if(this.seq+fragments.length>MAX_SEQUENCE)throw Error('Sequence limit; reconnect both devices');
    for(const f of fragments){const seq=this.seq;await this.exchange({type:T.DATA,seq,...f},p=>p.type===T.ACK&&p.seq===seq);this.seq++;this.event({type:'fragment-acked',seq,id});}
    this.event({type:'delivered',id});
  });}
  poll(){return this.serial(async()=>{
    if(!this.connected)throw Error('Connect first');
    // At most eight fragments of one message; one empty response terminates.
    for(let i=0;i<8;i++){
      const seq=this.rx.next;const p=await this.exchange({type:T.POLL,seq},p=>p.seq===seq&&(p.type===T.EMPTY||p.type===T.DATA));
      if(p.type===T.EMPTY){if(this.rx.bytes.length){this.failed=true;this.connected=false;throw Error('Incomplete peer message; reconnect both devices');}this.event({type:'empty'});return false;}
      const accepted=this.rx.accept(p);if(!accepted.accepted){this.failed=true;this.connected=false;throw Error('Invalid peer fragment; reconnect both devices');}
      if(accepted.text!==undefined)this.event({type:'message',text:accepted.text});
      await this.io.send(packLive({type:T.ACK,session:this.session,seq:p.seq}));
      if(p.final)return true;
    }
    this.failed=true;this.connected=false;throw Error('Peer message exceeds fragment limit');
  });}
}
export class LiveResponder{
  constructor({event=()=>{}}={}){this.event=event;this.session=null;this.rx=new Reassembly();this.seq=0;this.queue=[];this.pending=null;}
  enqueue(text,id){const fragments=fragmentText(text);if(this.queue.length>=LINK_LIMITS.queue)throw Error('Link queue full');if(this.seq+this.queue.reduce((n,q)=>n+q.fragments.length,0)+fragments.length>MAX_SEQUENCE)throw Error('Sequence limit; reconnect both devices');this.queue.push({id,fragments});this.event({type:'queued',id});}
  commit(){if(!this.pending)return;const q=this.queue[0],seq=this.seq;q.fragments.shift();this.pending=null;this.seq++;this.event({type:'fragment-acked',seq,id:q.id});if(!q.fragments.length){this.queue.shift();this.event({type:'delivered',id:q.id});}}
  handle(bytes){const p=parse(bytes);if(!p)return null;
    if(p.type===T.HELLO){if(this.session!==null&&this.session!==p.session)return null;if(this.session===null){this.session=p.session;this.event({type:'connected',session:this.session});}return packLive({type:T.HELLO_ACK,session:p.session});}
    if(this.session===null||p.session!==this.session)return null;
    const reply=(type,seq,extra={})=>packLive({type,session:this.session,seq,...extra});
    if(p.type===T.DATA){const a=this.rx.accept(p);if(!a.accepted)return null;if(a.text!==undefined)this.event({type:'message',text:a.text});if(a.duplicate)this.event({type:'duplicate',seq:p.seq});return reply(T.ACK,p.seq);}
    if(p.type===T.ACK){if(this.pending&&p.seq===this.seq)this.commit();return null;}
    if(p.type===T.POLL){
      // Next expected sequence is implicit ACK for the previous DATA, so a
      // lost final ACK is recoverable on a later poll without duplicate delivery.
      if(this.pending&&p.seq===this.seq+1)this.commit();
      if(p.seq!==this.seq)return null;
      if(!this.queue.length)return reply(T.EMPTY,p.seq);
      if(!this.pending)this.pending=reply(T.DATA,this.seq,this.queue[0].fragments[0]);
      return this.pending.slice();
    }
    if(p.type===T.CLOSE){this.event({type:'closed'});}
    return null;
  }
}
