// Experimental half-duplex rendezvous. Anonymous signatures are not identity,
// authentication or a grant to transmit DATA. All transmissions are serialized.
import {NearbyHost,NearbyMember,LIMITS} from './nearby-session.mjs';
import {N,HOST,ALL,GUEST,CAPACITY,parse,readPin,pinBytes,nameBytes,nameText,equal,Assembly} from './nearby-wire.mjs';
export const RV=Object.freeze({...LIMITS,knockWindow:4500,knockDelay:850,requestSlot:3500,requestDelay:900,requestEvery:9000,inviteWindow:14500,inviteAttempts:2,beaconMs:1200,memberBeaconMs:9000});
export class RendezvousHost extends NearbyHost{
 constructor(io,opts={}){super(io,{...opts,limits:opts.limits??RV,controlPhy:'room',presence:true});this.windowSeq=0;}
 async signal(kind){this.event({type:kind+'-tx'});await this.io.send(new Uint8Array(),{phy:kind});}
 async listenSignals(ms,kind){const start=this.now(),end=start+ms,found=[];while(this.active&&this.now()<end){const b=await this.io.receive(Math.max(1,end-this.now()));if(!b)break;if(b.signal===kind){const at=b.receivedAt??this.now();if(at>=start&&at<end)found.push(at-start);}}return found;}
 async advertise(){if(!this.active||!this.discoverable||this.now()>=this.expires||this.members.size>=3||this.failedPins>=5||this.nextMember>253)return;this.event({type:'advertising'});await this.signal('presence');const knocks=await this.listenSignals(this.limits.knockWindow,'knock');this.nextBeacon=this.now()+(this.members.size?this.limits.memberBeaconMs:this.limits.beaconMs)+this.beaconJitter();if(!knocks.length||!this.active||!this.discoverable||this.now()>=this.expires)return;
  const seq=++this.beaconSeq;if(seq>=65535){this.discoverable=false;return;}this.event({type:'pairing'});let candidate=null;
  // Same invitation transaction for bounded retries. No discovery during pairing.
  for(let a=1;a<=this.limits.inviteAttempts&&this.active&&this.discoverable&&this.now()<this.expires;a++){
   if(a>1)this.event({type:'retry',attempt:a,stage:'invitation'});await this.send(N.INVITE,ALL,seq,{body:Uint8Array.of(this.members.size+1,CAPACITY),phy:'room'});const end=this.now()+this.limits.inviteWindow;
   while(this.active&&this.now()<end){const p=await this.wait(q=>q.type===N.JOIN&&q.seq===seq,end-this.now());if(!p)break;if(readPin(p.body.slice(0,3))!==this.pin){if(++this.failedPins>=5){this.discoverable=false;this.event({type:'invitation-locked'});}continue;}if(!candidate)candidate=p;}
   // A second guest may be on air; finish this reserved slot before accepting.
   if(this.active&&this.now()<end)await this.pause(end-this.now());if(candidate||!this.discoverable)break;
  }
  if(!candidate||!this.active||!this.discoverable||this.now()>=this.expires)return;this.event({type:'admission'});const name=nameText(candidate.body.slice(7)),challenge=candidate.body.slice(3,7);if(!await this.approve(name)||!this.active||this.now()>=this.expires)return;
  this.event({type:'handshake'});const id=this.nextMember++,body=Uint8Array.of(...challenge,id,this.groupSeq>>>8,this.groupSeq,this.members.size+2);const p=await this.exchange(N.ACCEPT,GUEST,seq,{body,phy:'room'},q=>q.type===N.READY&&q.src===id&&q.seq===seq&&equal(q.body,challenge));if(!p)return;
  this.members.set(id,{name,rx:new Assembly(),last:this.now(),misses:0});this.announce();this.event({type:'member-joined',name,member:id});this.notices.push({body:Uint8Array.of(1,id,this.members.size+1,...nameBytes(name))});this.pollRequested=true;
 }
 async requestWindow(){const ids=[...this.members.keys()];if(!ids.length)return;const seq=this.windowSeq++&65535;await this.send(N.WINDOW,ALL,seq,{body:Uint8Array.from(ids),phy:'room'});this.event({type:'request-window',slots:ids.length});const hits=await this.listenSignals(ids.length*this.limits.requestSlot,'knock');const requested=new Set(hits.map(t=>ids[Math.floor(t/this.limits.requestSlot)]).filter(Boolean));for(const id of requested){if(!this.active)break;this.event({type:'grant',member:id});await this.pollOne(id);}this.nextPoll=this.now()+this.limits.requestEvery;}
 async run(){this.announce();this.event({type:'waiting'});while(this.active){if(this.closing){await this.send(N.CLOSE,ALL);this.stop();return;}if(this.discoverable&&this.now()>=this.expires){this.discoverable=false;this.event({type:'invitation-expired'});}if(this.members.size&&(this.pollRequested||this.auto&&this.now()>=this.nextPoll)){this.pollRequested=false;await this.requestWindow();continue;}if(this.notices.length){await this.send(N.NOTICE,ALL,0,this.notices.shift());continue;}if(this.queue.length){await this.broadcast(this.queue[0]);continue;}if(this.discoverable&&this.members.size<3&&this.now()>=this.nextBeacon){await this.advertise();continue;}await this.pause(100);}}
}
export class RendezvousMember extends NearbyMember{
 constructor(io,opts={}){super(io,{...opts,limits:opts.limits??RV,controlPhy:'room'});this.target=opts.room||0;this.knockJitter=opts.knockJitter??(()=>Math.random()*500);this.inviteBackoff=opts.inviteBackoff??(()=>600+Math.random()*700);}
 async next(match,ms){const end=this.now()+ms;while(this.active&&this.now()<end){const b=await this.io.receive(Math.max(1,end-this.now()));if(!b)return null;const p=parse(b);if(p){p.phy=b.phy??'room';p.seen=b.receivedAt??this.now();}if(match(b,p))return {b,p};}return null;}
 async join(){this.event({type:'joining'});const body=Uint8Array.of(...pinBytes(this.pin),...this.challenge,...nameBytes(this.name));for(let round=1;round<=3&&this.active;round++){
  const heard=await this.next((b)=>b.signal==='presence',this.limits.joinWait);if(!heard)continue;const heardAt=heard.b.receivedAt??this.now();const delay=this.limits.knockDelay+this.knockJitter()-(this.now()-heardAt);if(delay<0)continue;await this.pause(delay);if(!this.active)return false;if(this.now()-heardAt>this.limits.knockDelay+Math.max(500,this.limits.knockWindow*.2))continue;this.event({type:'knock-tx'});await this.io.send(new Uint8Array(),{phy:'knock'});this.event({type:'pairing'});
  let seq=null,room=null;const end=this.now()+2*this.limits.joinWait;while(this.active&&this.now()<end){const found=await this.next((b,p)=>p&&(p.type===N.INVITE&&(!this.target||p.room===this.target)&&(seq===null||p.seq===seq&&p.room===room)||p.type===N.ACCEPT&&seq!==null&&p.room===room&&p.seq===seq&&equal(p.body.slice(0,4),this.challenge)),Math.min(this.limits.joinWait,end-this.now()));if(!found)break;const p=found.p;
   if(p.type===N.INVITE){room=p.room;seq=p.seq;this.room=room;this.event({type:'identity',room});this.event({type:'admission'});await this.pause(this.inviteBackoff());if(!this.active)return false;await this.send(N.JOIN,HOST,seq,{body,phy:'room'});continue;}
   this.event({type:'handshake'});this.id=p.body[4];this.group=new Assembly((p.body[5]<<8)|p.body[6],530);this.acceptSeq=p.seq;this.count=p.body[7];this.event({type:'membership',count:this.count});await this.send(N.READY,HOST,p.seq,{body:this.challenge,phy:'room'});this.pin=null;return true;
  }
 }throw Error('Pairing not confirmed. Check PIN or retry nearby.');}
 async onWindow(p){const slot=p.body.indexOf(this.id);if(slot<0)return;this.count=p.body.length+1;this.event({type:'membership',count:this.count});if(!this.connected){this.connected=true;this.event({type:'connected',member:this.id});}if(!this.leaving&&!this.queue.length&&!this.pending)return;
  // A late worker result must never result in an out-of-slot reply.
  const delay=this.limits.requestDelay+slot*this.limits.requestSlot-(this.now()-p.seen);if(delay<0){this.event({type:'missed-request-slot'});return;}await this.pause(delay);if(!this.active)return;if(this.now()-p.seen>this.limits.requestDelay+slot*this.limits.requestSlot+Math.min(300,this.limits.requestSlot*.2)){this.event({type:'missed-request-slot'});return;}this.event({type:'request-tx',slot});await this.io.send(new Uint8Array(),{phy:'knock'});}
}
