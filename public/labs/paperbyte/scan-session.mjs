// Only decoded packet strings are cached, not camera frames or recovered files.
// sessionStorage survives reloads in the same browser tab. Memory-only scanning
// still works if storage is disabled or full.
import { Receiver, parseFrame, MAX_CHUNKS } from "./codec.mjs?v=3";

export const SCAN_CACHE_KEY="paperbyte-incomplete-scan-v1";
const CACHE_LIMIT=110_000;

export function sessionStorageOrNull(){
  try{return globalThis.sessionStorage||null}catch{return null}
}

export class ScanSession {
  constructor(storage=sessionStorageOrNull()) {
    this.storage=storage;
    this.receiver=new Receiver();
    this.packets=new Map();
    this.saved=false;
  }
  save(){
    try{
      if(!this.storage)return;
      this.storage.setItem(SCAN_CACHE_KEY,JSON.stringify([...this.packets.values()]));
      this.saved=true;
    }catch{
      // Never leave an older, misleading partial snapshot after a failed write.
      this.saved=false;
      try{this.storage?.removeItem(SCAN_CACHE_KEY)}catch{}
    }
  }
  restore(){
    try{
      const raw=this.storage?.getItem(SCAN_CACHE_KEY);
      if(!raw)return false;
      if(raw.length>CACHE_LIMIT)throw new Error("Scan cache too large.");
      const packets=JSON.parse(raw);
      if(!Array.isArray(packets)||!packets.length||packets.length>MAX_CHUNKS)throw new Error("Invalid scan cache.");
      const receiver=new Receiver(),map=new Map();
      for(const text of packets){
        const frame=parseFrame(text);
        if(map.has(frame.index))throw new Error("Duplicate cached packet.");
        const result=receiver.add(text);
        if(result.file)throw new Error("A completed file is not an incomplete scan.");
        map.set(frame.index,text);
      }
      this.receiver=receiver;this.packets=map;this.saved=true;
      return true;
    }catch{this.clear();return false;}
  }
  add(text){
    const frame=parseFrame(text);
    const previous=this.receiver.id===frame.id&&this.receiver.prefix===frame.prefix&&this.receiver.total===frame.total&&this.receiver.frames.get(frame.index);
    if(previous&&previous.length===frame.bytes.length&&previous.every((v,i)=>v===frame.bytes[i]))
      return {count:this.receiver.frames.size,total:this.receiver.total,file:null,duplicate:true,index:frame.index};
    let result;
    try{result=this.receiver.add(text)}catch(error){
      // Receiver validates the checksum only after inserting the final
      // packet. Roll back that unverified packet rather than showing 100%
      // progress or persisting a corrupt completed scan.
      if(this.receiver.id===frame.id&&this.receiver.prefix===frame.prefix&&
         this.receiver.total===frame.total&&!this.packets.has(frame.index)&&
         this.receiver.frames.has(frame.index)){
        this.receiver.frames.delete(frame.index);
        if(!this.receiver.frames.size)this.receiver.reset();
      }
      throw error;
    }
    if(result.file){
      // Keep the in-memory receiver for its final progress UI; never persist
      // a completed payload in the scan cache.
      this.eraseCache();
    }else{
      this.packets.set(frame.index,text);this.save();
    }
    return {...result,duplicate:false,index:frame.index};
  }
  eraseCache(){
    this.packets.clear();this.saved=false;
    try{this.storage?.removeItem(SCAN_CACHE_KEY)}catch{}
  }
  clear(){
    this.receiver.reset();this.eraseCache();
  }
}
