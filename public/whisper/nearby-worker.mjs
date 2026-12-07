import {RoomScanner} from './room-stream.mjs';
import {fingerprint as roomFingerprint} from './nearby-build.mjs';
let scanner=null,epoch=null;
self.onmessage=({data})=>{try{if(data.kind==='hello'){self.postMessage({kind:'hello',fingerprint:roomFingerprint()});return;}if(data.kind==='reset'){scanner=new RoomScanner(data.rate);epoch=data.epoch;return;}if(data.kind!=='pcm'||!scanner||data.epoch!==epoch)throw Error('Invalid room worker state');const at=performance.now(),result=scanner.push(data.samples,data.start);self.postMessage({kind:'pcm',epoch,...result,scanMs:performance.now()-at});}catch(e){self.postMessage({kind:'error',epoch:data.epoch,error:e.message});}};
