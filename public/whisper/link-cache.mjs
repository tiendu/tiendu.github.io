import {validId,randomId} from './link-packet.mjs';
import {fallbackConfigs} from './autotune.mjs';
import {CONTROL_PATHS} from './control.mjs';
import {validBand} from './bands.mjs';
export const CACHE_KEY='whisper-acoustic.link.v1';
export const CACHE_TTL=24*60*60*1000;
const MAX_PEERS=8;
function browserStorage(){try{return globalThis.localStorage;}catch{return null;}}
function validTx(tx){try{fallbackConfigs(tx.config);return (tx.band===undefined||validBand(tx.band))&&Number.isInteger(tx.path)&&tx.path>=0&&tx.path<CONTROL_PATHS.length&&Number.isFinite(tx.calibratedAt)&&Number.isFinite(tx.lastUsedAt);}catch{return false;}}
export class LinkCache{
  constructor(storage=browserStorage(),now=Date.now){this.storage=storage;this.now=now;this.persistent=!!storage;this.state={schema:1,deviceId:randomId(),preferred:null,peers:{}};
    try{const raw=JSON.parse(storage?.getItem(CACHE_KEY)??'null');if(raw?.schema===1&&validId(raw.deviceId)){this.state.deviceId=raw.deviceId;for(const [id,p] of Object.entries(raw.peers??{}).slice(0,MAX_PEERS)){if(!validId(id)||id===raw.deviceId||!p||typeof p!=='object')continue;this.state.peers[id]={lastSeen:Number.isFinite(p.lastSeen)?p.lastSeen:0,rx:validTx(p.rx)?{config:{mask:p.rx.config.mask,timing:p.rx.config.timing,fallbackMask:p.rx.config.fallbackMask},...(p.rx.band?{band:p.rx.band}:{}),path:p.rx.path,calibratedAt:p.rx.calibratedAt,lastUsedAt:p.rx.lastUsedAt}:null,tx:validTx(p.tx)?{config:{mask:p.tx.config.mask,timing:p.tx.config.timing,fallbackMask:p.tx.config.fallbackMask},...(p.tx.band?{band:p.tx.band}:{}),path:p.tx.path,calibratedAt:p.tx.calibratedAt,lastUsedAt:p.tx.lastUsedAt}:null};}if(validId(raw.preferred)&&this.state.peers[raw.preferred])this.state.preferred=raw.preferred;}}catch{this.persistent=false;}this.save();}
  get deviceId(){return this.state.deviceId;}
  get peer(){return this.state.preferred;}
  save(){try{if(!this.storage)throw Error('storage unavailable');this.storage.setItem(CACHE_KEY,JSON.stringify(this.state));this.persistent=true;}catch{this.persistent=false;}}
  remember(id){if(!validId(id)||id===this.deviceId)throw Error('invalid peer');const p=this.state.peers[id]??={lastSeen:0,tx:null,rx:null};p.lastSeen=this.now();this.state.preferred=id;const keys=Object.keys(this.state.peers).sort((a,b)=>this.state.peers[b].lastSeen-this.state.peers[a].lastSeen);for(const k of keys.slice(MAX_PEERS))if(k!==id)delete this.state.peers[k];if(Object.keys(this.state.peers).length>MAX_PEERS){const k=keys.findLast(k=>k!==id);delete this.state.peers[k];}return p;}
  notePeer(id){this.remember(id);this.save();}
  getTx(id=this.peer){const tx=this.state.peers[id]?.tx;return validTx(tx)&&this.now()>=tx.calibratedAt&&this.now()-tx.calibratedAt<CACHE_TTL?{...tx,config:{...tx.config}}:null;}
  setTx(id,config,path,{calibratedAt=this.now(),band}={}){const tx={config:{mask:config.mask,timing:config.timing,fallbackMask:config.fallbackMask},path,calibratedAt,lastUsedAt:this.now(),...(band!==undefined?{band}:{})};if(!validTx(tx))throw Error('invalid cached configuration');this.remember(id).tx=tx;this.save();return tx;}
  getRx(id=this.peer){const rx=this.state.peers[id]?.rx;return validTx(rx)&&this.now()>=rx.calibratedAt&&this.now()-rx.calibratedAt<CACHE_TTL?{...rx,config:{...rx.config}}:null;}
  setRx(id,config,path,{calibratedAt=this.now(),band}={}){const rx={config:{...config},path,calibratedAt,lastUsedAt:this.now(),band};if(!validTx(rx))throw Error('invalid reverse configuration');this.remember(id).rx=rx;this.save();return rx;}
  invalidatePair(id=this.peer){if(this.state.peers[id])this.state.peers[id].rx=null;this.invalidate(id);}
  invalidate(id=this.peer){if(this.state.peers[id])this.state.peers[id].tx=null;this.save();}
  clear(){this.state.preferred=null;this.state.peers={};this.save();}
}
