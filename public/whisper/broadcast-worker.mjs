import {BroadcastScanner} from './broadcast-scanner.mjs';
import {fingerprint} from './broadcast-phy.mjs';
let scanner=null,epoch=null;
self.onmessage=({data})=>{try{
 if(data.kind==='hello'){self.postMessage({kind:'hello',fingerprint:fingerprint()});return;}
 if(data.kind==='reset'){scanner=new BroadcastScanner(data.rate,{captureFailure:!!data.captureFailures});epoch=data.epoch;return;}
 if(data.kind!=='pcm'||!scanner||data.epoch!==epoch)throw Error('Invalid broadcast worker state');
 const at=performance.now(),r=scanner.push(data.samples,data.start);
 const transfer=r.failures.flatMap(f=>f.samples?[f.samples.buffer]:[]);
 self.postMessage({kind:'pcm',epoch,...r,scanMs:performance.now()-at},transfer);
 }catch(e){self.postMessage({kind:'error',epoch:data.epoch,error:e.message});}};
