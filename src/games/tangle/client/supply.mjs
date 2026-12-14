// One bounded worker job at a time; terminate rather than keep burning CPU in
// a hidden tab. The foreground never executes the search algorithm.
import {decodePuzzle,isPortable} from './portable.mjs';
export function createSupply(catalog,{read,write,spawn=()=>new Worker(new URL('../research/live.worker.mjs',import.meta.url),{type:'module'}),timeout=18000}={}){
 const raw=read('generated-straighten-v3',[]),cache=new Map(),trusted=new Set();
 for(const id of Array.isArray(raw)?raw.slice(-96):[]){try{const row=decodePuzzle(id);cache.set(id,row);}catch{}}
 let active=null,generation=null;
 function cancel(){if(active)active.finish(null);generation=null;}
 function cancelUnless(d){if((active||generation)&&generation?.d!==d)cancel();}
 function call(data){cancel();return new Promise(resolve=>{let worker;try{worker=spawn();}catch{resolve(null);return;}
  const finish=value=>{if(active?.worker!==worker)return;clearTimeout(timer);worker.terminate();active=null;resolve(value);};
  const timer=setTimeout(()=>finish(null),timeout);active={worker,finish};worker.onmessage=e=>finish(e.data?.row??null);worker.onerror=()=>finish(null);
  try{worker.postMessage(data);}catch{finish(null);}
 });}
 function put(row){cache.set(row.id,row);trusted.add(row.id);for(const d of ['easy','medium','hard','evil']){const ids=[...cache.values()].filter(b=>b.d===d).map(b=>b.id);for(const id of ids.slice(0,Math.max(0,ids.length-24))){cache.delete(id);trusted.delete(id);}}write('generated-straighten-v3',[...cache.keys()]);return row;}
 const pool=d=>[...catalog,...cache.values()].filter(b=>b.d===d);
 const pick=(d,stats,exclude=null,replay=false,random=Math.random)=>{const rows=pool(d).filter(b=>b.id!==exclude&&(replay||!Object.hasOwn(stats,b.id))),ready=rows.filter(b=>!isPortable(b.id)||trusted.has(b.id)),choices=ready.length?ready:rows;return choices[Math.floor(random()*choices.length)]??null;};
 async function validate(row){if(!row)return null;if(!isPortable(row.id))return catalog.find(b=>b.id===row.id)??null;if(trusted.has(row.id))return cache.get(row.id)??row;const r=await call({op:'validate',id:row.id});if(r&&r.id===row.id)return put(r);cache.delete(row.id);trusted.delete(row.id);write('generated-straighten-v3',[...cache.keys()]);return null;}
 function fresh(d,stats={}){
  // Next and prefetch share the same promise and original deadline. A result
  // screen is not a cancellation boundary; a different level or hidden tab is.
  if(generation?.d===d)return generation.promise.then(row=>row&&!Object.hasOwn(stats,row.id)?row:null);
  const known=[...new Set([...Object.keys(stats).filter(isPortable),...cache.keys()])].filter(id=>id[3]===({easy:'E',medium:'M',hard:'H',evil:'X'}[d]));
  const job={d,promise:null};const pending=call({op:'generate',d,seed:Math.floor(Math.random()*0x100000000),known});
  generation=job;job.promise=pending.then(row=>{
   if(generation!==job)return null;
   if(!row||row.d!==d||!isPortable(row.id)||known.includes(row.id)||Object.hasOwn(stats,row.id))return null;
   return put(row);
  }).finally(()=>{if(generation===job)generation=null;});return job.promise;
 }
 function find(id){const row=catalog.find(b=>b.id===id)??cache.get(id);if(row)return row;try{return decodePuzzle(id);}catch{return null;}}
 return {cancel,cancelUnless,validate,fresh,find,pick,pool,ids:()=>[...catalog.map(b=>b.id),...cache.keys()],get busy(){return !!active||!!generation;}};
}
