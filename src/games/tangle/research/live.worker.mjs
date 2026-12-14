import catalog from '../data/catalog.json';
import certificates from './certificates.json';
const parents=catalog.map(b=>({...b,moves:certificates.boards.find(c=>c.id===b.id)?.moves}));
import {geometryFor} from '../engine/geometry.mjs';
import {canonicalKey} from './factory.mjs';
import {generateOne,verifyWitness} from './live-quality.mjs';
import {encodePuzzle,decodePuzzle} from '../client/portable.mjs';
import {generateEvilComposition} from './compose-evil.mjs';
import priors from './composition-priors.json';
self.onmessage=({data})=>{
 try{
  if(data.op==='validate'){const row=decodePuzzle(data.id);if(!verifyWitness(row.d,row.paths,row.moves))throw Error('Puzzle has no valid untangle witness');self.postMessage({row});return;}
  if(data.op!=='generate')throw Error('Unknown operation');
  const deadline=performance.now()+14500;
  const {d,seed}=data,g=geometryFor(d),known=catalog.filter(b=>b.d===d).map(b=>canonicalKey(g,b.paths)),knownPaths=[],extras=[];
  for(const id of (data.known??[]).slice(-120).reverse()){try{const b=decodePuzzle(id);if(b.d!==d)continue;known.push(canonicalKey(g,b.paths));knownPaths.push(b.paths);if(d!=='evil'&&extras.length<4&&performance.now()<deadline&&verifyWitness(d,b.paths,b.moves))extras.push(b);}catch{}}
  const shouldStop=()=>performance.now()>=deadline;
  // Composition gives Evil a different search path from local mutation.
  // Both paths have exactly the same complete witness and challenge gates.
  const r=(d==='evil'?generateEvilComposition(parents,{...priors,seed,attempts:320,budget:90,known,knownPaths,shouldStop}):null)??(!shouldStop()?generateOne(d,[...parents,...extras],{seed,attempts:96,budget:90,known,knownPaths,shouldStop}):null);
  if(!r){self.postMessage({row:null});return;}
  const id=encodePuzzle(r);self.postMessage({row:{id,d:r.d,paths:r.paths,moves:r.moves}});
 }catch(e){self.postMessage({error:e instanceof Error?e.message:String(e)});}
};
