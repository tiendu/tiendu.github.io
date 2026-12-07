import {Assembly,fragments,textBytes,text,read16,u16,eq,MAX_TEXT} from './broker-wire.mjs';
export const LIMITS=Object.freeze({store:256,outbox:32,assemblies:32,sessionMs:15*60*1000});
// Origin identity is stable throughout the lifetime of a room. No ID reuse.
export class EventStore{
 constructor(limit=LIMITS.store){this.limit=limit;this.events=new Map();this.origins=new Map();this.high=0;this.floor=1;}
 append(origin,local,name,message){const key=`${origin}:${local}`,known=this.origins.get(key);if(known!==undefined)return {event:this.events.get(known)??null,duplicate:true};if(this.high>=65534)throw Error('Room event sequence exhausted');const bytes=textBytes(message);const label=textBytes(name,16);const e={id:++this.high,origin,local,name,message,bytes:Uint8Array.of(label.length,...label,...bytes)};this.events.set(e.id,e);this.origins.set(key,e.id);while(this.events.size>this.limit){this.events.delete(this.floor++);}return {event:e,duplicate:false};}
 // Origins remain until room closes, bounded by 65534 events, not evicted with payload.
 get(id){return this.events.get(id);}
}
export class Broker{
 constructor({limit=LIMITS.store,event=()=>{},block=12}={}){this.store=new EventStore(limit);this.event=event;this.block=block;this.jobs=new Map();this.partial=new Map();}
 schedule(e){if(e&&!this.jobs.has(e.id))this.jobs.set(e.id,{e,parts:fragments(e.bytes,this.block),at:0});}
 accept(origin,local,name,message){const r=this.store.append(origin,local,name,message);if(r.event){this.schedule(r.event);if(!r.duplicate)this.event({type:'stored',id:r.event.id,origin,local});}else this.event({type:'expired-origin',origin,local});return r;}
 uplink(p,name){const key=`${p.src}:${p.id}`,known=this.store.origins.get(key);if(known!==undefined){this.schedule(this.store.get(known));return;}let a=this.partial.get(key);if(!a){if(this.partial.size>=LIMITS.assemblies)this.partial.delete(this.partial.keys().next().value);this.partial.set(key,a=new Assembly(MAX_TEXT));}const b=a.add(p.body);if(b){this.partial.delete(key);try{this.accept(p.src,p.id,name,text(b));}catch{this.event({type:'invalid-message'});}}}
 // Round robin at fragment boundaries. Never waits for a receiver ACK.
 next(){while(this.jobs.size){const [id,j]=this.jobs.entries().next().value;this.jobs.delete(id);if(!this.store.get(id))continue;const body=Uint8Array.of(j.e.origin,...u16(j.e.local),...j.parts[j.at++]);if(j.at<j.parts.length)this.jobs.set(id,j);return {id,body};}return null;}
 sync(base,mask){for(let i=0;i<16;i++)if(!(mask&(1<<i)))this.schedule(this.store.get(base+i));}
}
export class Inbox{
 constructor(){this.floor=1;this.high=0;this.complete=new Map();this.partial=new Map();this.seen=new Set();this.cursor=1;}
 bounds(floor,high){if(floor>this.floor){this.floor=floor;for(const id of this.complete.keys())if(id<floor)this.complete.delete(id);for(const id of this.partial.keys())if(id<floor)this.partial.delete(id);for(const id of this.seen)if(id<floor)this.seen.delete(id);this.cursor=Math.max(this.cursor,floor);}this.high=Math.max(this.high,high);}
 receive(p){if(p.id<this.floor||this.seen.has(p.id))return null;this.high=Math.max(this.high,p.id);let a=this.partial.get(p.id);const prefix=p.body.slice(0,3);if(!a){if(this.partial.size>=LIMITS.assemblies)this.partial.delete(this.partial.keys().next().value);this.partial.set(p.id,a={prefix,assembly:new Assembly()});}if(!eq(a.prefix,prefix))return null;const b=a.assembly.add(p.body.slice(3));if(!b)return null;this.partial.delete(p.id);try{const n=b[0];if(!n||n>16||n>=b.length-1)return null;const e={id:p.id,origin:prefix[0],local:read16(prefix,1),name:text(b.slice(1,1+n)),message:text(b.slice(1+n))};if(!e.message)return null;this.seen.add(p.id);this.complete.set(p.id,e);return e;}catch{return null;}}
 status(){if(this.high<this.floor)return null;let base=Math.max(this.floor,this.cursor);for(let i=0;i<=this.high-this.floor;i++){if(base>this.high)base=this.floor;if(!this.seen.has(base)){let mask=0;for(let j=0;j<16;j++)if(base+j>this.high||this.seen.has(base+j))mask|=1<<j;this.cursor=base+16;return {base,mask};}base++;}return null;}
}
