import {compareResearch,measureAmbient} from './weak-research.mjs';
import {analyzeResearchProbe,analyzeResearchSweep} from './ultrasonic.mjs';
self.onmessage=({data})=>{try{const {samples,rate,kind,options}=data;if(kind!=='probe'&&kind!=='sweep'&&kind!=='compare'&&kind!=='ambient')throw Error('Invalid analysis type');self.postMessage({result:kind==='sweep'?analyzeResearchSweep(samples,rate):kind==='ambient'?measureAmbient(samples,rate):kind==='compare'?compareResearch(samples,rate,options):analyzeResearchProbe(samples,rate)});}catch(e){self.postMessage({error:e.message});}};
