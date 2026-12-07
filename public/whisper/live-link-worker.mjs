import {LiveScanner,liveFingerprint} from './live-link-stream.mjs';
let scanner=null,epoch=null;
self.onmessage=({data})=>{try{
  if(data.kind==='hello'){self.postMessage({kind:'hello',fingerprint:liveFingerprint()});return;}
  if(data.kind==='reset'){scanner=new LiveScanner(data.rate);epoch=data.epoch;return;}
  if(data.kind!=='pcm'||!scanner||epoch!==data.epoch)throw Error('Invalid live worker state');
  self.postMessage({kind:'pcm',epoch,...scanner.push(data.samples,data.start)});
}catch(e){self.postMessage({kind:'error',epoch:data.epoch,error:e.message});}};
