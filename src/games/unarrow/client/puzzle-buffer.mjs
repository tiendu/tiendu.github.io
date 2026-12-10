import { buildPuzzle, isImmediate, newSeed, starterSeed } from '../puzzle-v7.mjs';
function worker(){return new Worker(new URL('./puzzle-worker.mjs',import.meta.url),{type:'module'});}
// Single background producer, two completed boards max. Foreground navigation
// has its own worker and cancellation, so stale loads cannot replace a round.
export function createPuzzleBuffer(){
  let producer=null,foreground=null,ready=[],failed=false;
  function fill(){
    if(failed||producer||ready.length>=2||typeof Worker==='undefined')return;
    let seed=newSeed();while(ready.some(p=>p.seed===seed))seed=newSeed();
    try{producer=worker();}catch{failed=true;return;}
    const w=producer;
    const finish=(p)=>{if(producer!==w)return;w.terminate();producer=null;if(p){ready.push(p);fill();}else failed=true;};
    w.onmessage=({data})=>finish(data.seed===seed?data.puzzle:null);w.onerror=()=>finish(null);w.postMessage(seed);
  }
  function cancel(){foreground?.terminate();foreground=null;}
  function load(seed,done,fail){
    cancel();const i=ready.findIndex(p=>p.seed===seed);
    if(i>=0){const [p]=ready.splice(i,1);done(p);fill();return;}
    if(isImmediate(seed)||typeof Worker==='undefined'){try{done(buildPuzzle(seed));}catch(e){fail(e);}fill();return;}
    try{foreground=worker();}catch(e){fail(e);return;}
    const w=foreground;
    const finish=(p,e)=>{if(foreground!==w)return;w.terminate();foreground=null;if(p)done(p);else fail(e??Error('Worker failed'));fill();};
    w.onmessage=({data})=>finish(data.seed===seed?data.puzzle:null,data.error);w.onerror=()=>finish(null,Error('Puzzle worker failed'));w.postMessage(seed);
  }
  function next(exclude){const p=ready.find(p=>p.seed!==exclude);return p?.seed??(failed||!exclude||!exclude.startsWith('U7-')||typeof Worker==='undefined'?starterSeed(exclude):newSeed());}
  return {fill,load,next,cancel};
}
