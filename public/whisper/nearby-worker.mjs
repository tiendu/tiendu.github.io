import {parse} from './nearby-wire.mjs';
import {isControl} from './nearby-phy.mjs';
import {RoomScanner} from './room-stream.mjs';
import {fingerprint as roomFingerprint} from './nearby-build.mjs';
let scanners=null,epoch=null;
self.onmessage=({data})=>{try{if(data.kind==='hello'){self.postMessage({kind:'hello',fingerprint:roomFingerprint()});return;}if(data.kind==='reset'){scanners=[new RoomScanner(data.rate),new RoomScanner(data.rate,{compact:true})];epoch=data.epoch;return;}if(data.kind!=='pcm'||!scanners||data.epoch!==epoch)throw Error('Invalid room worker state');const at=performance.now(),results=scanners.map(s=>s.push(data.samples,data.start));const packets=results.flatMap(r=>r.packets).filter(p=>{const frame=parse(Uint8Array.from(p.payload));return frame&&(p.phy!=='compact'||isControl(frame.type));}).sort((a,b)=>a.position-b.position);self.postMessage({kind:'pcm',epoch,gap:results.some(r=>r.gap),scanned:results.some(r=>r.scanned),packets,stage:results.map(r=>r.stage).join('/'),crcMiss:results.some(r=>r.crcMiss),scanMs:performance.now()-at});}catch(e){self.postMessage({kind:'error',epoch:data.epoch,error:e.message});}};
