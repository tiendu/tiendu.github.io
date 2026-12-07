import {DIAGNOSTIC_BUILD,buildFingerprint} from './diagnostic-research.mjs';
const EXPECTED_BUILD='0.7.16';
export const WORKER_URL='./ultrasonic-worker.mjs?build=0716';
// Check before capture and again before analysis. No PCM crosses the boundary.
export function verifyWorker(worker,kind,timeoutMs=10000){
  return new Promise((resolve,reject)=>{
    const done=(error,value)=>{clearTimeout(timer);worker.onmessage=null;worker.onerror=null;error?reject(error):resolve(value);};
    const timer=setTimeout(()=>done(Error('Worker handshake timed out; reload both devices.')),timeoutMs);
    worker.onerror=e=>done(Error(e.message||'Worker load failed; reload both devices.'));
    worker.onmessage=({data})=>{
      if(DIAGNOSTIC_BUILD!==EXPECTED_BUILD||!data?.hello||data.workerVersion!==EXPECTED_BUILD||JSON.stringify(data.build)!==JSON.stringify(buildFingerprint(kind)))return done(Error('Worker build mismatch; reload both devices before recording.'));
      done(null,data.build);
    };
    try{worker.postMessage({kind:'hello',analysisKind:kind});}catch(e){done(e);}
  });
}
