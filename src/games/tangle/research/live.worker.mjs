import catalog from '../data/catalog.json';
import certificates from './certificates.json';
const parents=catalog.map(b=>({...b,moves:certificates.boards.find(c=>c.id===b.id)?.moves}));
import {geometryFor} from '../engine/geometry.mjs';
import {canonicalKey} from './factory.mjs';
import {generateOne,verifyWitness} from './live-quality.mjs';
import {encodePuzzle,decodePuzzle} from '../client/portable.mjs';
self.onmessage=({data})=>{
 try{
  if(data.op==='validate'){const row=decodePuzzle(data.id);if(!verifyWitness(row.d,row.paths,row.moves))throw Error('Puzzle has no valid untangle witness');self.postMessage({row});return;}
  if(data.op!=='generate')throw Error('Unknown operation');
  const {d,seed}=data,g=geometryFor(d),known=catalog.filter(b=>b.d===d).map(b=>canonicalKey(g,b.paths)),extras=[];
  for(const id of (data.known??[]).slice(-120)){try{const b=decodePuzzle(id);if(b.d!==d)continue;known.push(canonicalKey(g,b.paths));if(extras.length<4&&verifyWitness(d,b.paths,b.moves))extras.push(b);}catch{}}
  const start=performance.now();let r=generateOne(d,[...parents,...extras],{seed,attempts:24,budget:90,known});
  if(!r&&performance.now()-start<8000)r=generateOne(d,[...parents,...extras],{seed:(seed+9923)>>>0,attempts:12,budget:90,known});if(!r){self.postMessage({row:null});return;}
  const id=encodePuzzle(r);self.postMessage({row:{id,d:r.d,paths:r.paths,moves:r.moves}});
 }catch(e){self.postMessage({error:e instanceof Error?e.message:String(e)});}
};
