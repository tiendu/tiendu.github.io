import {LEVELS,lattice} from './engine.mjs';
import {construct,tighten,strictOpening,profile,rank,admissible,layoutSignatures,layoutDistance} from './generator.mjs';
self.onmessage=({data:{level,seed,references=[]}})=>{try{
  const candidates=[],begin=performance.now(),g=lattice(LEVELS[level]),strict=level==='hard'||level==='evil',refs=references.map(p=>layoutSignatures(g,p)[0]);
  for(let i=0;i<(strict?48:32);i++){
    try{const b=(strict?tighten:construct)(level,(seed+i*7919)>>>0);if(strict&&!strictOpening(g,b))continue;const p=profile(b,1200,600);if(admissible(level,p)){const sig=layoutSignatures(g,b.paths);if(refs.every(r=>layoutDistance(sig,r)>=.18))candidates.push({b,score:rank(b,p)})}}catch{/* reject candidate */}
    finally{if(performance.now()-begin>5500)break}
  }
  candidates.sort((a,b)=>b.score-a.score);let best=null,score=-Infinity;
  for(const {b} of candidates.slice(0,6)){const p=profile(b,12000,6000);if(admissible(level,p)&&rank(b,p)>score){best=b;score=rank(b,p)}if(performance.now()-begin>10000)break}
  if(!best)throw Error('No qualifying puzzle found. Try again.');self.postMessage({board:best});
}catch(e){self.postMessage({error:e.message})}};
