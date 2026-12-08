import {analyze,plan} from './hardware-lab.mjs';
self.onmessage=({data:d})=>{try{self.postMessage({result:analyze(d.samples,d.rate,plan(d.mode,d.frequency))});}catch(e){self.postMessage({error:String(e.message||e)});}};
