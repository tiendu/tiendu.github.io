// Research only: a time-aligned, uncalibrated end-to-end acoustic measurement.
export const VERSION='0.1.0', MARKER=[1000,0,1500,0,1000,0], MARK_SLOT=.25, LEAD=.5, TONE=.5, GAP=.25, FIRST=2.25, MAX_SECONDS=120, GAIN=.12;
export const COARSE=[1000,4000,8000,12000,15000,16000,17000,17500,18000,18250,18500,18750,19000,19500,20000,20500,21000,21500,22000];
export const FINE=Array.from({length:61},(_,i)=>17000+i*50);
export function plan(mode='coarse',frequency=18000){
 const frequencies=mode==='coarse'?COARSE.slice():mode==='fine'?FINE.slice():mode==='single'?[Number(frequency)]:null;
 if(!frequencies||frequencies.some(f=>!Number.isFinite(f)||f<1000||f>22000))throw Error('Invalid test frequency (1000–22000 Hz)');
 const marker=MARKER.map((hz,i)=>({hz,start:LEAD+i*MARK_SLOT,duration:MARK_SLOT}));
 const tones=frequencies.map((hz,i)=>({hz,start:FIRST+i*(TONE+GAP),duration:TONE}));
 return {mode,frequencies,marker,tones,seconds:FIRST+tones.length*(TONE+GAP)+.25};
}
export function validateRate(p,rate){if(!Number.isFinite(rate)||rate<16000||rate>96000||Math.max(1500,...p.frequencies)>=rate/2-100)throw Error(`Sample rate ${rate} Hz cannot represent this sweep`);}
export function waveform(p,rate=48000,gain=GAIN){validateRate(p,rate);if(!Number.isFinite(gain)||gain<0||gain>1)throw Error('Invalid gain');const x=new Float32Array(Math.ceil(p.seconds*rate));for(const t of [...p.marker,...p.tones]){if(!t.hz)continue;const n=Math.round(t.duration*rate),at=Math.round(t.start*rate);for(let i=0;i<n;i++){const s=i/rate,w=Math.min(1,s/.01,(n-i)/rate/.01);x[at+i]=gain*(.5-.5*Math.cos(Math.PI*w))*Math.sin(2*Math.PI*t.hz*s);}}return x;}
export function wav(x,rate){const out=new ArrayBuffer(44+x.length*2),v=new DataView(out),str=(i,s)=>{for(let k=0;k<s.length;k++)v.setUint8(i+k,s.charCodeAt(k));};str(0,'RIFF');v.setUint32(4,out.byteLength-8,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,x.length*2,true);for(let i=0;i<x.length;i++)v.setInt16(44+2*i,Math.round(Math.max(-1,Math.min(1,x[i]))*32767),true);return out;}
const db=p=>10*Math.log10(Math.max(1e-18,p)),median=a=>{const s=a.slice().sort((x,y)=>x-y);return s.length?s[Math.floor(s.length/2)]:0;};
// 40 ms Hann windows; absolute level is a digital mean-square estimate, not SPL.
export function analyze(x,rate,p){validateRate(p,rate);if(!(x instanceof Float32Array)||x.length>rate*(MAX_SECONDS+1))throw Error('Invalid capture');const n=Math.round(rate*.04),w=Float64Array.from({length:n},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/(n-1))),norm=w.reduce((s,v)=>s+v,0),coeff=new Map();
 function power(hz,t){const at=Math.round(t*rate-n/2);if(at<0||at+n>x.length||hz<=0||hz>=rate/2)return 0;let c=coeff.get(hz);if(!c){c=2*Math.cos(2*Math.PI*hz/rate);coeff.set(hz,c);}let a=0,b=0;for(let i=0;i<n;i++){const q=x[at+i]*w[i]+c*a-b;b=a;a=q;}return Math.max(0,2*(a*a+b*b-c*a*b)/(norm*norm));}
 // Marker on/off pattern, matched to capture clock. All three on slots must
 // exceed both off slots and the other marker frequency. No peak-only ranking.
 const step=.025,ng=Math.floor(x.length/rate/step),a=[],b=[];for(let i=0;i<ng;i++){a.push(power(1000,i*step));b.push(power(1500,i*step));}
 const slot=Math.round(MARK_SLOT/step),center=Math.round(.125/step),at=(arr,i)=>median([arr[i-1]??0,arr[i]??0,arr[i+1]??0]);let best=null;
 for(let k=0;k+5*slot+center+2<ng;k++){const vals=MARKER.map((_,i)=>[at(a,k+i*slot+center),at(b,k+i*slot+center)]);const off=median([vals[1],vals[3],vals[5]].flat());const ratios=[0,2,4].map(i=>{const j=i===2?1:0;return db(vals[i][j])-db(Math.max(off,vals[i][1-j]));});const strength=Math.min(vals[0][0],vals[2][1],vals[4][0]),score=Math.min(...ratios);if(score<15||db(strength)<-105)continue;if(!best||score>best.score)best={startSeconds:k*step,score,levelsDbfs:[db(vals[0][0]),db(vals[2][1]),db(vals[4][0])]};}
 const result={version:VERSION,type:'whisper-hardware-profile',sampleRate:rate,durationSeconds:x.length/rate,mode:p.mode,frequencies:p.frequencies,marker:best,status:'unverified',tones:[],qualification:'Relative digital levels of this directional path; not calibrated SPL, not a hardware cutoff or delivery guarantee. Requires matching TX plan and audible marker.'};
 if(!best)return result;
 const offset=best.startSeconds-LEAD;result.status='complete';
 for(const t of p.tones){const s=offset+t.start;if(s+.72>x.length/rate){result.status='partial';result.tones.push({frequencyHz:t.hz,status:'not-captured'});continue;}
  // Search a small frequency tolerance but use identical estimator on silence.
  const band=(time,hz=t.hz)=>Math.max(...[-20,0,20].map(d=>power(hz+d,time)));
  const onTimes=[.10,.17,.24,.31,.38].map(v=>s+v),offTimes=[-.12,-.06,.57,.64,.70].map(v=>s+v);
  const on=onTimes.map(v=>band(v)),off=offTimes.map(v=>band(v)),noise=median(off),adj=median(onTimes.flatMap(v=>[band(v,t.hz-150),band(v,t.hz+150)])),base=Math.max(noise,adj),level=median(on),contrast=db(level)-db(base),hits=on.filter(v=>db(v)-db(base)>=10).length;
  result.tones.push({frequencyHz:t.hz,startSeconds:s,signalDbfs:db(level),baselineDbfs:db(noise),adjacentDbfs:db(adj),contrastDb:contrast,stableWindows:hits,status:contrast>=12&&hits>=4?'detected':'not-detected'});
 }
 return result;
}
