import {PEER,packPeer,unpackPeer,ackConfig,ackToken} from './peer-packet.mjs';
import {randomId,BROADCAST} from './link-packet.mjs';
import {CONTROL_PATHS,controlPath,MAX_MESSAGE,configBytes,readConfig} from './control.mjs';
import {chooseConfig,fallbackConfigs} from './autotune.mjs';
import {bandLabel,validBand} from './bands.mjs';
// Single owner of the half-duplex audio device. All RX/TX happens in run().
export const SESSION_LIMITS=Object.freeze({idle:90000,control:18000,fast:4500,quietFast:7000,probeAttempts:3,dataAttempts:3,backoffMin:800,backoffMax:4500});
const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const isChat=t=>t===PEER.CHAT||t===PEER.CHAT_FULL;
export class PeerSession{
  constructor(io,cache,{bands,limits={},random=Math.random,onStatus=()=>{},onMessage=()=>{},onError=()=>{},seen=new Map()}={}){
    if(!bands?.length||bands.some(b=>!validBand(b)))throw Error('No permitted acoustic band');
    Object.assign(this,{io,cache,bands:[...new Set(bands)],limits:{...SESSION_LIMITS,...limits},random,onStatus,onMessage,onError,seen});
    this.queue=[];this.pendingPairs=new Map();this.connected=false;this.band=null;this.closed=false;this.idle=false;this.running=null;
  }
  state(text){this.onStatus({text,connected:this.connected,band:this.band,peer:this.cache.peer});}
  ready(band){this.connected=true;this.band=band;this.state(`Connected · ${bandLabel(band)} · ready`);}
  validPair(peer=this.cache.peer,band){const tx=this.cache.getTx(peer),rx=this.cache.getRx(peer);return tx&&rx&&tx.band===rx.band&&(!band||tx.band===band)&&this.bands.includes(tx.band)?{tx,rx}:null;}
  start(){if(!this.running)this.running=this.run();return this.running;}
  stop(){this.closed=true;this.connected=false;this.io.close();}
  enqueue(kind,body,id=randomId(),force=false){
    if(this.closed) return Promise.reject(Error('Disconnected'));
    if(this.queue.length>=16)return Promise.reject(Error('Message queue full'));
    return new Promise((resolve,reject)=>{this.queue.push({kind,body,id,force,resolve,reject});if(this.idle)this.io.yieldReceive?.();});
  }
  pair(force=false){return this.enqueue('pair',null,randomId(),force);}
  send(message,{id=randomId()}={}){const body=Uint8Array.from(message);if(!body.length||body.length>MAX_MESSAGE)return Promise.reject(Error(`Message must be 1–${MAX_MESSAGE} bytes`));return this.enqueue('chat',body,id);}
  async run(){
    this.state('Listening · pair from either device');
    try{while(!this.closed){
      const job=this.queue.shift();
      if(job){try{await this.backoff();if(this.closed)throw Error('Disconnected');const r=job.kind==='pair'?await this.ensurePair(job.force):await this.deliver(job);job.resolve(r);}catch(e){this.connected=false;this.state('Not confirmed · retry or reconfigure');job.reject(e);}continue;}
      this.idle=true;try{const f=await this.read(this.limits.idle,{extend:true});if(f)await this.respond(f);}finally{this.idle=false;}
    }}catch(e){if(!this.closed)this.onError(e);}finally{this.closed=true;this.connected=false;this.io.close();for(const j of this.queue.splice(0))j.reject(Error('Disconnected'));this.state('Disconnected');}
  }
  async read(ms,options={}){
    const r=await this.io.receive(ms,this.bands,options);if(!r)return null;
    if(r.fastAck)return options.expected&&r.band===options.expected.band?{fastAck:true,result:r}:null;
    let f;try{f=unpackPeer(r.payload);}catch{return {ignored:true};}
    const band=r.band??'compatible';if(!this.bands.includes(band)||f.source===this.cache.deviceId||!(f.target===this.cache.deviceId||(f.type===PEER.PROBE&&f.target===BROADCAST)))return {ignored:true};
    if(isChat(f.type)?r.wireVersion!==2:controlPath(r)!==f.path)return {ignored:true};
    return {...f,band,result:r};
  }
  async backoff(){
    if(this.closed)throw Error('Disconnected');const l=this.limits;
    // Listen during randomized backoff; service incoming traffic before our TX.
    const f=await this.read(l.backoffMin+Math.floor(this.random()*(l.backoffMax-l.backoffMin)),{extend:true});if(f)await this.respond(f);
  }
  frame(type,id,target,path,body){return {type,id,source:this.cache.deviceId,target,path,body:body??new Uint8Array()};}
  async emit(f,band,config=CONTROL_PATHS[f.path]){if(this.closed||!this.bands.includes(band))throw Error('Band not permitted or disconnected');await this.io.send(packPeer(f),config,band);}
  async wait(ms,accept,expected=null){const deadline=Date.now()+ms;for(let i=0;i<32&&!this.closed;i++){const left=deadline-Date.now();if(left<=0)return null;const f=await this.read(left,{expected});if(!f)return null;if(accept(f))return f;await this.respond(f);}return null;}
  matching(f,id,peer,band,type){return f.type===type&&f.id===id&&f.band===band&&(!peer||f.source===peer);}
  rememberPair(peer,band,tx,rx,path){this.cache.setTx(peer,tx,path,{band});this.cache.setRx(peer,rx,path,{band});}
  async respond(f){
    if(!f||f.ignored||f.fastAck||this.closed)return;
    // A known peer is pinned. Explicit Forget is required to pair another device.
    if(this.cache.peer&&this.cache.peer!==f.source)return;
    const {source:peer,band,id}=f;
    if(f.type===PEER.PROBE){
      let rx;try{rx=chooseConfig(f.result.training,band);}catch{return;}
      const path=controlPath(f.result),key=`${peer}:${id}:${band}`;this.pendingPairs.set(key,{rx,path,time:Date.now()});while(this.pendingPairs.size>8)this.pendingPairs.delete(this.pendingPairs.keys().next().value);
      this.state(`Pairing · replying with ${bandLabel(band)} configuration`);await this.emit(this.frame(PEER.CONFIG,id,peer,path,configBytes(rx)),band);return;
    }
    if(f.type===PEER.CONFIRM){
      const p=this.pendingPairs.get(`${peer}:${id}:${band}`);if(!p||Date.now()-p.time>180000)return;
      this.rememberPair(peer,band,readConfig(f.body),p.rx,p.path);
      await this.emit(this.frame(PEER.ACK,id,peer,f.path),band);this.ready(band);return;
    }
    if(f.type===PEER.HELLO){if(!this.validPair(peer,band))return;await this.emit(this.frame(PEER.ACK,id,peer,f.path),band);this.ready(band);return;}
    if(!isChat(f.type)||!this.validPair(peer,band))return;
    const key=`${peer}:${id}`,body=f.body.slice(2),old=this.seen.get(key);
    if(old&&!same(old,body))return; // same ID with different payload is invalid
    if(!old){this.seen.set(key,body.slice());while(this.seen.size>256)this.seen.delete(this.seen.keys().next().value);this.onMessage(body,{peer,id,band,confidence:f.result.meanConfidence});}
    if(f.type===PEER.CHAT&&this.io.sendFastAck){this.state('Responding · Fast ACK');await this.io.sendFastAck(await ackToken(f),{mask:f.body[0],timing:f.body[1]},band);}
    else{this.state('Responding · full ACK');await this.emit(this.frame(PEER.ACK,id,peer,f.path),band);}
    this.ready(band);
  }
  async ensurePair(force=false){
    const l=this.limits,peer=this.cache.peer;let saved=this.validPair(peer);
    if(!force&&this.connected&&saved)return {peer,band:saved.tx.band,warm:true};
    if(!force&&saved){const band=saved.tx.band,id=randomId();this.state(`Checking saved ${bandLabel(band)} peer…`);await this.emit(this.frame(PEER.HELLO,id,peer,saved.tx.path),band);const r=await this.wait(l.control,f=>this.matching(f,id,peer,band,PEER.ACK));if(r){this.ready(band);return {peer,band,warm:true};}await this.backoff();}
    // A recently successful band is preferred; manual Reconfigure tries Quiet first.
    const order=(!force&&saved)?[saved.tx.band,...this.bands.filter(b=>b!==saved.tx.band)]:this.bands;
    this.connected=false;
    for(const band of order){const count=band==='quiet'&&order.includes('compatible')?1:l.probeAttempts;
      for(let i=0;i<count&&!this.closed;i++){
        // Another peer can complete pairing during backoff, including simultaneous Connect/Pair.
        if(!force&&this.connected&&this.validPair())return {peer:this.cache.peer,band:this.band,warm:false};
        const id=randomId(),path=i%CONTROL_PATHS.length,target=this.cache.peer??BROADCAST;
        this.state(`Pairing · ${bandLabel(band)} probe ${i+1}/${count}`);await this.emit(this.frame(PEER.PROBE,id,target,path),band);
        const r=await this.wait(l.control,f=>this.matching(f,id,target===BROADCAST?null:target,band,PEER.CONFIG));
        if(r){let rx;try{rx=chooseConfig(r.result.training,band);}catch{await this.backoff();continue;}
          const tx=readConfig(r.body),replyPath=controlPath(r.result);this.state('Confirming reverse configuration…');
          const confirm=this.frame(PEER.CONFIRM,id,r.source,replyPath,configBytes(rx));
          for(let j=0;j<2&&!this.closed;j++){
            await this.emit(confirm,band);const ok=await this.wait(l.control,f=>this.matching(f,id,r.source,band,PEER.ACK));
            if(ok){this.rememberPair(r.source,band,tx,rx,replyPath);this.ready(band);return {peer:r.source,band,warm:false};}await this.backoff();
          }
        }else await this.backoff();
      }
    }
    throw Error('Pairing not confirmed. Keep both pages connected; check permitted bands or Reconfigure.');
  }
  async deliver(job){
    let transmissions=0;
    for(let phase=0;phase<2&&!this.closed;phase++){
      let link;try{link=await this.ensurePair(phase>0);}catch(e){if(transmissions)throw Error(`Delivery unconfirmed; peer may already have received it. ${e.message}`);throw e;}
      const {peer,band}=link,{tx,rx}=this.validPair(peer,band),choices=fallbackConfigs(tx.config),ack=ackConfig(rx.config);
      const body=new Uint8Array(job.body.length+2);body.set([ack.mask,ack.timing]);body.set(job.body,2);
      for(let i=0;i<this.limits.dataAttempts&&!this.closed;i++){
        const c=choices[Math.min(i,choices.length-1)],path=(tx.path+i)%CONTROL_PATHS.length,fast=i===0&&!!this.io.sendFastAck;
        const f=this.frame(fast?PEER.CHAT:PEER.CHAT_FULL,job.id,peer,path,body),expected=fast?{token:await ackToken(f),config:ack,band}:null;
        this.state(`Transmitting · ${bandLabel(band)} · attempt ${i+1}`);await this.emit(f,band,c);transmissions++;this.state(fast?'Awaiting Fast ACK…':'Awaiting full ACK…');
        const wait=fast?(band==='quiet'?this.limits.quietFast:this.limits.fast):this.limits.control;
        const r=await this.wait(wait,e=>fast?e.fastAck||this.matching(e,job.id,peer,band,PEER.ACK):this.matching(e,job.id,peer,band,PEER.ACK),expected);
        if(r){this.ready(band);return {id:job.id,peer,band,transmissions,ack:r.fastAck?'fast':'full'};}
        this.state('ACK missing · listening before retry');await this.backoff();
      }
      this.connected=false;this.cache.invalidatePair(peer);
    }
    throw Error('Delivery unconfirmed. Retry the same pending message ID; peer may already have received it.');
  }
}
