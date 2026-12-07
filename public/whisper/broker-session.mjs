import {T,HOST,ALL,GUEST,pack,parse,eq,u16,read16,textBytes,text,fragments,BLOCK} from './broker-wire.mjs';
import {Broker,Inbox,LIMITS} from './broker-store.mjs';
import {playbackSeconds} from './broker-phy.mjs';
import {randomRoomSession,pinBytes,readPin} from './room-wire.mjs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export const SCHEDULE=Object.freeze({knockWindow:4500,inviteWindow:15000,joinWait:50000,slot:15000,slotDelay:1250,guard:850,idle:1200,windowEvery:12000,discoverEvery:12000,acceptCopies:2,inviteCopies:2,sessionMs:LIMITS.sessionMs});
class Peer{
 constructor(io,{room=0,name='Guest',event=()=>{},now=()=>Date.now(),pause=sleep,schedule=SCHEDULE,block=BLOCK}={}){textBytes(name,16);this.io=io;this.room=room;this.name=name;this.event=event;this.now=now;this.pause=pause;this.s=schedule;this.block=block;this.active=true;this.connected=false;this.lastHost=0;this.generation=io.transportGeneration??0;}
 stop(){this.active=false;this.connected=false;}
 checkTransport(){this.io.checkAudio?.();if(this.io.interrupted||(this.io.transportGeneration??0)!==this.generation){const e=new Error('Audio transport interrupted');e.code='AUDIO_INTERRUPTED';throw e;}}
 async recoverTransport(){await this.io.waitAvailable?.();this.generation=this.io.transportGeneration??0;}
 checkDeadline(deadline){if(Number.isFinite(deadline)&&this.now()>deadline){const e=new Error('Transmission deadline missed');e.code='AUDIO_INTERRUPTED';throw e;}}
 async send(type,dst,id,body=new Uint8Array(),deadline){if(!this.active)return;this.checkTransport();this.checkDeadline(deadline);const b=pack({type,room:this.room,src:this.id,dst,id,body});this.event({type:'packet-tx',packetType:type,bytes:b.length,id});await this.io.send(b,{phy:'room',deadline});this.checkTransport();}
 async signal(kind,deadline){if(!this.active)return;this.checkTransport();this.checkDeadline(deadline);this.event({type:kind+'-tx'});await this.io.send(new Uint8Array(),{phy:kind,deadline});this.checkTransport();}
 async listen(ms,fn){const end=this.now()+ms;while(this.active&&this.now()<end){this.checkTransport();const b=await this.io.receive(Math.max(1,end-this.now()));this.checkTransport();if(!b)break;const p=parse(b);if(p)this.event({type:'packet-rx',packetType:p.type,bytes:b.length,id:p.id});const v=await fn(b,p);if(v)return v;}return null;}
}
export class Host extends Peer{
 constructor(io,{pin,approve=async()=>false,room=randomRoomSession(),...opts}={}){super(io,{...opts,room});pinBytes(pin);this.id=HOST;this.pin=pin;this.approve=approve;this.members=new Map();this.transactions=new Map();this.nextMember=1;this.invite=0;this.window=0;this.local=0;this.expires=this.now()+300000;this.discoverable=true;this.failedPins=0;this.nextDiscovery=0;this.nextWindow=0;this.broker=new Broker({block:this.block,event:e=>{this.event(e);if(e.type==='stored'&&e.origin!==0){const m=this.broker.store.get(e.id);this.event({type:'message',...m});}}});this.connected=true;this.closing=false;this.reservedUntil=0;}
 roster(){this.event({type:'roster',members:[{id:0,name:this.name},...[...this.members].map(([id,m])=>({id,name:m.name,last:m.last}))]});}
 enqueue(message,id){if(this.local>=65534)throw Error('Room sequence exhausted');if(this.broker.jobs.size>=LIMITS.outbox)throw Error('Distribution queue full');const r=this.broker.accept(0,++this.local,this.name,message);this.event({type:'local-stored',id,eventId:r.event.id});return r.event.id;}
 get queue(){return [...this.broker.jobs.values()];}
 setDiscoverable(v){this.discoverable=!!v;this.nextDiscovery=0;}
 async advertise(){this.event({type:'advertising'});this.reservedUntil=this.now()+3000+this.s.knockWindow;await this.signal('presence');let knock=false;const until=this.now()+this.s.knockWindow;this.reservedUntil=until;await this.listen(this.s.knockWindow,b=>{if(b.signal==='knock')knock=true;return false;});if(this.active&&this.now()<until)await this.pause(until-this.now());this.nextDiscovery=this.now()+(this.members.size?this.s.discoverEvery:this.s.idle);if(!knock||!this.active)return;
 // Reserve the rest of the knock window even if the first guest responded early.
 // The full window is consumed by the caller's listen below in production.
 await this.pause(this.s.guard);if(++this.invite>=65535)throw Error('Invitation sequence exhausted');let join=null;this.event({type:'pairing'});
 for(let i=0;i<this.s.inviteCopies&&this.active&&!join;i++){this.reservedUntil=this.now()+playbackSeconds(8)*1000+1500+this.s.inviteWindow;await this.send(T.INVITE,ALL,this.invite);const end=this.now()+this.s.inviteWindow;this.reservedUntil=end;await this.listen(this.s.inviteWindow,(_b,p)=>{if(p?.room!==this.room||p.type!==T.JOIN||p.id!==this.invite)return false;const key=Array.from(p.body.slice(3,7)).join(',');if(readPin(p.body.slice(0,3))!==this.pin){this.failedPins++;this.event({type:'join-pin-rejected'});return false;}if(!join){join={p,key};this.event({type:'join-rx'});}return false;});if(this.active&&this.now()<end)await this.pause(end-this.now());}
 if(join&&this.active){await this.pause(this.s.guard);this.checkTransport();}
 if(!join||!this.active){this.event({type:'join-timeout'});return;}const {p,key}=join;let m=this.transactions.get(key);if(!m){if(this.members.size>=3||this.nextMember>253||this.now()>=this.expires||this.failedPins>=5)return;const name=text(p.body.slice(7));if(!await this.approve(name)||!this.active||!this.discoverable||this.now()>=this.expires)return;this.checkTransport();m={id:this.nextMember++,name,nonce:p.body.slice(3,7),last:this.now(),reachable:false};this.transactions.set(key,m);this.members.set(m.id,m);this.roster();this.event({type:'admitted',member:m.id});}else if(!this.members.has(m.id))return;
 const body=Uint8Array.of(...m.nonce,m.id,...u16(this.broker.store.floor),...u16(this.broker.store.high));for(let i=0;i<this.s.acceptCopies&&this.active;i++){await this.send(T.ACCEPT,GUEST,this.invite,body);if(i+1<this.s.acceptCopies)await this.pause(this.s.guard);}this.nextWindow=0;}
 async windowOnce(){const ids=[...this.members.keys()];if(!ids.length)return;const seq=++this.window;if(seq>=65535)throw Error('Window sequence exhausted');this.reservedUntil=this.now()+playbackSeconds(12+ids.length)*1000+1500+ids.length*this.s.slot;await this.send(T.WINDOW,ALL,seq,Uint8Array.of(...u16(this.broker.store.floor),...u16(this.broker.store.high),...ids));const start=this.now(),end=start+ids.length*this.s.slot;this.reservedUntil=end;this.event({type:'window',slots:ids.length});await this.listen(end-start,(_b,p)=>{if(!p||p.room!==this.room||p.dst!==HOST||!ids.includes(p.src))return false;const m=this.members.get(p.src);if(!m)return false;const slot=ids.indexOf(p.src);const elapsed=(_b.receivedAt??this.now())-start;if(elapsed<slot*this.s.slot||elapsed>=(slot+1)*this.s.slot)return false;if(![T.UP,T.SYNC,T.LEAVE].includes(p.type)||p.type===T.SYNC&&p.id!==seq)return false;m.last=this.now();if(!m.reachable){m.reachable=true;this.event({type:'reachable',member:p.src});}if(p.type===T.UP)this.broker.uplink(p,m.name);else if(p.type===T.SYNC)this.broker.sync(read16(p.body),read16(p.body,2));else {this.members.delete(p.src);this.roster();}return false;});if(this.active&&this.now()<end)await this.pause(end-this.now());this.nextWindow=this.now()+this.s.windowEvery;}
 async run(){this.roster();while(this.active){try{this.checkTransport();if(this.closing){await this.send(T.CLOSE,ALL,0);this.stop();return;}for(const [id,m] of this.members)if(this.now()-m.last>this.s.sessionMs){this.members.delete(id);this.event({type:'expired',member:id});this.roster();}if(this.members.size&&this.now()>=this.nextWindow){await this.windowOnce();continue;}if(this.discoverable&&this.now()<this.expires&&this.failedPins<5&&(this.members.size<3||[...this.members.values()].some(m=>!m.reachable))&&this.now()>=this.nextDiscovery){await this.advertise();continue;}const p=this.broker.next();if(p){try{await this.send(T.EVENT,ALL,p.id,p.body);}catch(e){if(e.code==='AUDIO_INTERRUPTED'){this.broker.jobs.delete(p.id);this.broker.schedule(this.broker.store.get(p.id));}throw e;}await this.pause(this.s.guard);continue;}await this.listen(Math.min(this.s.idle,1000),()=>false);
 }catch(e){if(e.code!=='AUDIO_INTERRUPTED')throw e;this.event({type:'transport-recovery'});await this.recoverTransport();if(!this.active)return;
  // A WINDOW/INVITE may already have reached another device. Do not reuse its airtime.
  const wait=this.reservedUntil+this.s.guard-this.now();if(wait>0)await this.pause(wait);this.nextWindow=0;this.nextDiscovery=0;
 }}}
}
export class Member extends Peer{
 constructor(io,{pin,target=0,nonce=globalThis.crypto.getRandomValues(new Uint8Array(4)),...opts}={}){super(io,opts);pinBytes(pin);this.pin=pin;this.random=opts.random??Math.random;this.target=target;this.nonce=nonce;this.id=GUEST;this.inbox=new Inbox();this.queue=[];this.local=0;this.lastWindow=0;this.turn=0;this.leaving=false;}
 enqueue(message,id){if(!this.connected)throw Error('Join first');if(this.queue.length>=LIMITS.outbox||this.local>=65534)throw Error('Outbox full or sequence exhausted');const local=++this.local;this.queue.push({id,local,parts:fragments(textBytes(message),this.block),at:0,attempts:0});this.event({type:'queued',id,local});}
 async join(){
  const body=Uint8Array.of(...pinBytes(this.pin),...this.nonce,...textBytes(this.name,16));let presence=null;
  for(let i=0;i<4&&this.active;i++){
   const b=presence??await this.listen(this.s.joinWait,b=>b.signal==='presence'?b:null);presence=null;
   if(!b||this.now()-(b.receivedAt??this.now())>500)continue;
   const knockAt=this.now()+1000+this.random()*400;await this.pause(knockAt-this.now());if(!this.active)return false;await this.signal('knock',knockAt+650);this.event({type:'pairing',attempt:i+1});
   let invite=null;const end=this.now()+2*this.s.joinWait;let sentAt=0;
   while(this.active&&this.now()<end){
    const hit=await this.listen(Math.min(this.s.joinWait,end-this.now()),(raw,p)=>{
     // Unaddressed presence: retry hint, never proof of host identity.
     if(raw.signal==='presence'&&this.now()-sentAt>2000)return {presence:raw};
     if(p&&(p.type===T.INVITE&&(!this.target||this.target===p.room)&&(!invite||invite.room===p.room)||p.type===T.ACCEPT&&invite&&p.room===invite.room&&p.id===invite.id&&eq(p.body.slice(0,4),this.nonce)))return {p,seen:raw.receivedAt??this.now()};
     return null;
    });
    if(!hit)break;
    if(hit.presence){presence=hit.presence;this.event({type:'admission-retry',reason:'presence-resumed'});break;}
    const p=hit.p;
    if(p.type===T.INVITE){invite=p;this.room=p.room;const joinAt=hit.seen+1000+this.random()*300;await this.pause(Math.max(0,joinAt-this.now()));if(!this.active)return false;await this.send(T.JOIN,HOST,p.id,body,joinAt+650);sentAt=this.now();this.event({type:'admission'});continue;}
    this.id=p.body[4];this.inbox.bounds(read16(p.body,5),read16(p.body,7));this.connected=true;this.lastHost=this.now();this.pin=null;this.event({type:'connected',member:this.id});return true;
   }
  }
  if(!this.active)return false;throw Error('Admission not confirmed; try again.');
 }
 async onWindow(p,seen){if(p.id<=this.lastWindow)return;this.lastWindow=p.id;this.inbox.bounds(read16(p.body),read16(p.body,2));const ids=Array.from(p.body.slice(4)),slot=ids.indexOf(this.id);this.event({type:'membership',count:ids.length+1});if(slot<0){this.connected=false;this.event({type:'membership-absent'});throw Error('Membership expired or removed; rejoin.');}const missing=this.inbox.status();if(!this.queue.length&&!missing&&!this.leaving)return;const delay=this.s.slotDelay+slot*this.s.slot-(this.now()-seen);if(delay<0){this.event({type:'missed-slot'});return;}await this.pause(delay);if(!this.active||this.now()-seen>this.s.slotDelay+slot*this.s.slot+300){this.event({type:'missed-slot'});return;}this.checkTransport();const deadline=seen+this.s.slotDelay+slot*this.s.slot+650;if(this.leaving){await this.send(T.LEAVE,HOST,0,new Uint8Array(),deadline);this.stop();return;}
 // Alternate new uplink work with missing-message recovery. One datagram per slot.
 const q=this.queue[0];if(missing&&(!q||this.turn++%2)){await this.send(T.SYNC,HOST,p.id,Uint8Array.of(...u16(missing.base),...u16(missing.mask)),deadline);return;}if(q){this.queue.shift();if(q.at>=q.parts.length*5){this.event({type:'unconfirmed',id:q.id});return;}this.queue.push(q);await this.send(T.UP,HOST,q.local,q.parts[q.at%q.parts.length],deadline);q.at++;this.event({type:'attempted',id:q.id});}}
 async run(){while(this.active){try{this.checkTransport();if(!this.connected&&!await this.join())return;const hit=await this.listen(1000,(b,p)=>p?.room===this.room&&p.src===HOST?{b,p}:null);if(!hit){if(this.now()-this.lastHost>this.s.sessionMs)throw Error('Room session expired');continue;}const {b,p}=hit;this.lastHost=this.now();if(p.type===T.CLOSE){this.stop();return;}if(p.type===T.WINDOW){await this.onWindow(p,b.receivedAt??this.now());continue;}if(p.type===T.EVENT){const e=this.inbox.receive(p);if(!e)continue;if(e.origin===this.id){const i=this.queue.findIndex(q=>q.local===e.local);if(i>=0){const [q]=this.queue.splice(i,1);this.event({type:'host-stored',id:q.id,eventId:e.id});}}else this.event({type:'message',...e});}
 }catch(e){if(e.code!=='AUDIO_INTERRUPTED')throw e;this.event({type:'transport-recovery'});await this.recoverTransport();}
 }}
}
