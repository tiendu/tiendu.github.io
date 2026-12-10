import { buildPuzzle, DIFFICULTIES, difficultyForSeed, isImmediate, newSeed, normalizeSeed, seedFromNumber, starterSeed } from '../puzzle-v8.mjs';
const CAPACITY=2, TIMEOUT=90_000;
function worker(){return new Worker(new URL('./puzzle-worker.mjs',import.meta.url),{type:'module'});}
function requireDifficulty(name){if(!Object.hasOwn(DIFFICULTIES,name))throw Error('Unknown difficulty: '+name);return name;}
// One active difficulty, at most two completed boards and one running worker.
// An in-flight prefetch can be promoted, preserving work already done.
export function createPuzzleBuffer(initial='hard'){
  let difficulty=requireDifficulty(initial),producer=null,foreground=null,ready=[],failed=false,current=null,revision=0;
  function stop(job){if(!job)return;clearTimeout(job.timeout);try{job.worker.terminate();}catch{/* already stopped */}}
  function cancel(){revision++;const p=producer,f=foreground;producer=foreground=null;stop(p);stop(f);}
  function setDifficulty(name){requireDifficulty(name);if(name===difficulty)return;cancel();difficulty=name;ready=[];failed=false;current=null;}
  function fresh(exclude){
    for(let i=0;i<8;i++){
      const seed=newSeed(difficulty);
      if(seed!==exclude&&seed!==current&&seed!==producer?.seed&&seed!==foreground?.seed&&!ready.some(p=>p.seed===seed))return seed;
    }
    return null;
  }
  function acceptable(seed,p){
    if(p?.seed!==seed||!Array.isArray(p.arrows)||!Number.isSafeInteger(p.size)||p.size<=0)return false;
    const d=difficultyForSeed(seed),profile=DIFFICULTIES[d];
    return !d||(p.difficulty===d&&p.size===profile.size&&p.arrows.length===profile.count);
  }
  function finish(job,data,error){
    const fg=foreground===job,bg=producer===job;if(!fg&&!bg)return;
    if(fg)foreground=null;else producer=null;stop(job);
    const p=data?.seed===job.seed&&acceptable(job.seed,data.puzzle)?data.puzzle:null;
    if(bg){if(p){ready.push(p);fill();}else failed=true;return;}
    const rev=revision;
    if(p){current=p.seed;failed=false;job.done(p);}else{failed=true;job.fail(Error(error??data?.error??'Puzzle worker returned an invalid result'));}
    if(rev===revision)fill();
  }
  function launch(seed,done,fail){
    const job={seed,done,fail,worker:null,timeout:null};
    try{job.worker=worker();}catch(e){failed=true;fail?.(e);return;}
    if(done)foreground=job;else producer=job;
    const w=job.worker;
    w.onmessage=({data})=>finish(job,data);
    w.onerror=()=>finish(job,null,'Puzzle worker failed');
    w.onmessageerror=()=>finish(job,null,'Puzzle worker message could not be decoded');
    job.timeout=setTimeout(()=>finish(job,null,'Puzzle worker timed out'),TIMEOUT);
    try{w.postMessage(seed);}catch(e){finish(job,null,String(e?.message??e));}
  }
  function fill(){
    if(failed||producer||foreground||ready.length>=CAPACITY||typeof Worker==='undefined')return;
    const seed=fresh(current);if(seed)launch(seed);
  }
  function load(raw,done,fail){
    const seed=normalizeSeed(raw);if(!seed){fail(Error('Invalid puzzle seed'));return;}
    const d=difficultyForSeed(seed);if(d)setDifficulty(d);
    revision++;const old=foreground;foreground=null;stop(old);
    const i=ready.findIndex(p=>p.seed===seed);
    const immediate=()=>{
      let p;try{p=buildPuzzle(seed);}catch(e){fail(e);return;}
      current=p.seed;failed=false;const rev=revision;done(p);if(rev===revision)fill();
    };
    if(i>=0){const [p]=ready.splice(i,1);current=p.seed;failed=false;const rev=revision;done(p);if(rev===revision)fill();return;}
    if(isImmediate(seed)){immediate();return;}
    if(typeof Worker==='undefined'){failed=true;fail(Error('This browser cannot generate this seed without Web Workers. Choose a difficulty for a ready-made puzzle.'));return;}
    if(producer?.seed===seed){foreground=producer;producer=null;foreground.done=done;foreground.fail=fail;return;}
    // Explicit navigation takes priority over unrelated background generation.
    const p=producer;producer=null;stop(p);launch(seed,done,fail);
  }
  function starter(exclude){
    let seed=starterSeed(difficulty,exclude);
    if(seed!==current)return seed;
    // A caller may exclude another seed as well as the last committed board.
    for(let i=0;i<DIFFICULTIES[difficulty].catalogueSize;i++){
      seed=seedFromNumber(difficulty,i);if(seed!==current&&seed!==exclude)return seed;
    }
    throw Error('No starter board available');
  }
  function next(exclude){
    exclude=normalizeSeed(exclude)??current;
    const p=ready.find(p=>p.seed!==exclude&&p.seed!==current);if(p)return p.seed;
    if(failed||typeof Worker==='undefined'||difficultyForSeed(exclude)!==difficulty)return starter(exclude);
    if(producer&&producer.seed!==exclude)return producer.seed;
    return fresh(exclude)??starter(exclude);
  }
  return {fill,load,next,cancel,setDifficulty,get difficulty(){return difficulty;}};
}
