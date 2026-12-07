import {ROOM_TYPES as T,packRoom,unpackRoom,randomRoomSession,pinBytes,readPin,fragmentRoomText,RoomReassembly,ROOM_QUEUE,ROOM_SEQ_MAX,ROOM_BLOCK} from './room-wire.mjs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export const ROOM_LIMITS=Object.freeze({attempts:3,responseMs:26000,joinMs:50000,pinMs:300000,failedPins:5,autoEmpty:3,pollMs:15000});
const parse=b=>{try{return unpackRoom(b);}catch{return null;}};
// Only one device schedules traffic after admission. JOIN is the sole member-
// initiated operation; room PIN admission is plaintext, not secure pairing.
class RoomPeer{
  constructor(io,{event=()=>{},limits=ROOM_LIMITS,now=()=>Date.now(),pause=sleep,blockSize=ROOM_BLOCK}={}){this.io=io;this.event=event;this.limits=limits;this.now=now;this.pause=pause;this.active=true;this.connected=false;this.session=null;this.queue=[];this.seq=0;this.rx=new RoomReassembly();this.pending=null;this.setBlockSize(blockSize);}
  setBlockSize(n){if(![12,26,58].includes(n))throw Error('Invalid block size');this.blockSize=n;}
  enqueue(text,id){if(!this.connected||!this.active)throw Error('Join a room first');const fragments=fragmentRoomText(text,this.blockSize);if(this.queue.length>=ROOM_QUEUE)throw Error('Queue full');if(this.seq+this.queue.reduce((n,q)=>n+q.fragments.length,0)+fragments.length>ROOM_SEQ_MAX)throw Error('Sequence exhausted; open a new room');this.queue.push({id,fragments,total:fragments.length,started:false});this.event({type:'queued',id});}
  cancel(id){const i=this.queue.findIndex(q=>q.id===id&&!q.started);if(i<0)return false;this.queue.splice(i,1);this.event({type:'cancelled',id});return true;}
  stop(){this.active=false;this.connected=false;}
  send(type,seq=0,extra={}){if(!this.active)throw Error('Room closed');return this.io.send(packRoom({type,session:this.session,seq,...extra}));}
  async wait(match,ms){const end=this.now()+ms;for(let ignored=0;this.active&&ignored<32&&this.now()<end;ignored++){const b=await this.io.receive(Math.max(1,end-this.now()));if(!b)return null;const p=parse(b);if(p&&p.session===this.session&&match(p))return p;}return null;}
  async exchange(type,seq,extra,match,ms=this.limits.responseMs){for(let attempt=1;this.active&&attempt<=this.limits.attempts;attempt++){if(attempt>1){this.event({type:'retry',attempt});await this.pause(350);}const start=this.now();await this.send(type,seq,extra);const p=await this.wait(match,ms);if(p){this.event({type:'response',rttMs:this.now()-start,attempt});return p;}}throw Error('No matching response; delivery uncertain. Reopen the room.');}
  accept(p){const a=this.rx.accept(p);if(!a.accepted)return false;if(a.duplicate)this.event({type:'duplicate'});if(a.text!==undefined)this.event({type:'message',text:a.text});return true;}
  commit(){const q=this.queue[0];q.fragments.shift();this.pending=null;this.seq++;this.event({type:'progress',id:q.id,done:q.total-q.fragments.length,total:q.total});if(!q.fragments.length){this.queue.shift();this.event({type:'delivered',id:q.id});}}
}
export class RoomHost extends RoomPeer{
  constructor(io,{pin,approve=async()=>false,...options}={}){super(io,options);pinBytes(pin);this.pin=pin;this.approve=approve;this.expires=this.now()+this.limits.pinMs;this.failedPins=0;this.pollRequested=false;this.auto=false;this.emptyCount=0;this.nextPoll=0;}
  requestPoll(){if(this.connected)this.pollRequested=true;}
  setAuto(v){this.auto=!!v;this.emptyCount=0;this.nextPoll=this.now()+this.limits.pollMs;}
  async admit(){this.event({type:'waiting'});while(this.active&&this.now()<this.expires){const b=await this.io.receive(Math.max(1,this.expires-this.now()));if(!b)break;const p=parse(b);if(p?.type!==T.JOIN)continue;if(readPin(p.body)!==this.pin){this.failedPins++;this.event({type:'join-rejected',remaining:Math.max(0,this.limits.failedPins-this.failedPins)});if(this.failedPins>=this.limits.failedPins)throw Error('Too many incorrect PIN requests. Create a new room.');continue;}if(!await this.approve()||!this.active||this.now()>=this.expires)continue;this.session=p.session;await this.exchange(T.ACCEPT,0,{},q=>q.type===T.READY&&q.seq===0);this.pin=null;this.connected=true;this.event({type:'connected'});return true;}if(this.active)throw Error('Room invitation expired. Create a new room.');return false;}
  async sendBlock(){const q=this.queue[0];q.started=true;const f=q.fragments[0];this.event({type:'sending',id:q.id});await this.exchange(T.DATA,this.seq,f,p=>p.type===T.ACK&&p.seq===this.seq);this.commit();}
  async poll(){const seq=this.rx.next,p=await this.exchange(T.POLL,seq,{},p=>p.seq===seq&&(p.type===T.DATA||p.type===T.EMPTY));if(p.type===T.EMPTY){if(this.rx.bytes.length)throw Error('Incomplete peer message');this.event({type:'empty'});return false;}if(!this.accept(p))throw Error('Invalid peer fragment');await this.send(T.ACK,p.seq);return !p.final?'more':true;}
  async run(){if(!await this.admit())return;let more=false;while(this.active){if(more||this.pollRequested||this.auto&&this.now()>=this.nextPoll){this.pollRequested=false;const result=await this.poll();more=result==='more';if(!more){this.emptyCount=result?0:this.emptyCount+1;this.nextPoll=this.now()+this.limits.pollMs;if(this.auto&&this.emptyCount>=this.limits.autoEmpty){this.auto=false;this.event({type:'auto-paused'});}}continue;}if(this.queue.length){await this.sendBlock();continue;}await this.pause(100);}}
}
export class RoomMember extends RoomPeer{
  constructor(io,{pin,session=randomRoomSession(),...options}={}){super(io,options);this.pin=pin;pinBytes(pin);this.session=session;}
  async run(){this.event({type:'joining'});await this.exchange(T.JOIN,0,{body:pinBytes(this.pin)},p=>p.type===T.ACCEPT&&p.seq===0,this.limits.joinMs);this.pin=null;await this.send(T.READY);this.connected=true;this.event({type:'connected'});while(this.active){const b=await this.io.receive(1000);if(!b)continue;const p=parse(b);if(!p||p.session!==this.session)continue;
      if(p.type===T.ACCEPT){await this.send(T.READY);continue;}
      if(p.type===T.DATA){if(this.accept(p))await this.send(T.ACK,p.seq);continue;}
      if(p.type===T.ACK){if(this.pending&&p.seq===this.seq)this.commit();continue;}
      if(p.type===T.POLL){if(this.pending&&p.seq===this.seq+1)this.commit();if(p.seq!==this.seq)continue;const q=this.queue[0];if(!q){await this.send(T.EMPTY,p.seq);continue;}q.started=true;this.pending=true;this.event({type:'sending',id:q.id});await this.send(T.DATA,this.seq,q.fragments[0]);continue;}
      if(p.type===T.CLOSE){this.stop();this.event({type:'closed'});}
    }}
}
