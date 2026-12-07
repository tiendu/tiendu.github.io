import {RoomScanner} from './room-stream.mjs';
import {parseFrame} from './broadcast-wire.mjs';
import {fingerprint} from './broadcast-phy.mjs';
let scanner=null,epoch=null;
self.onmessage=({data})=>{try{
 if(data.kind==='hello'){self.postMessage({kind:'hello',fingerprint:fingerprint()});return;}
 if(data.kind==='reset'){scanner=new RoomScanner(data.rate,{diagnostics:true});epoch=data.epoch;return;}
 if(data.kind!=='pcm'||!scanner||data.epoch!==epoch)throw Error('Invalid broadcast worker state');
 const at=performance.now(),r=scanner.push(data.samples,data.start),packets=r.packets.filter(p=>parseFrame(Uint8Array.from(p.payload)));
 self.postMessage({kind:'pcm',epoch,gap:r.gap,scanned:r.scanned,packets,stage:r.stage,acquisition:r.acquisition,crcMiss:r.crcMiss,scanMs:performance.now()-at});
 }catch(e){self.postMessage({kind:'error',epoch:data.epoch,error:e.message});}};
