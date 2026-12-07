import {analyzeResearchProbe,analyzeResearchSweep} from './ultrasonic.mjs';
self.onmessage=({data})=>{try{const {samples,rate,kind}=data;if(kind!=='probe'&&kind!=='sweep')throw Error('Invalid analysis type');self.postMessage({result:kind==='sweep'?analyzeResearchSweep(samples,rate):analyzeResearchProbe(samples,rate)});}catch(e){self.postMessage({error:e.message});}};
