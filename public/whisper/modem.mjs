// Shared modem implementation; compatible waveforms remain unchanged.
function createModem(quiet=false){
// Whisper Acoustic v0/v1 — reference JavaScript modem; no external dependencies.
const RATE=48000, MAX_PAYLOAD=1024, MAX_SECONDS=90;
// Quiet bandpass sampling: 18.5–20.5 kHz maps to 3.5–5.5 kHz at 24 kHz.
// Both received and reference signals are band-filtered before decimation;
// final candidate refinement and demodulation use full-rate PCM.
const SYNC_N=4800, GUARD=960, LEAD=4800, TRAIL=4800, D=quiet?2:4;
const frequency=f=>quiet?18500+(f-1000)/2:f;
const speed=quiet?2:1, chirpStart=frequency(1200), chirpSpan=frequency(5000)-chirpStart;
const PROFILES=Object.freeze(Object.fromEntries(Object.entries({
  robust:{id:0,baud:125,tones:[1250,1750,2250,2750],fec:true,bits:2,samples:384},
  fast:{id:1,baud:250,tones:Array.from({length:16},(_,i)=>1500+250*i),fec:true,bits:4,samples:192},
  burst:{id:2,baud:250,tones:Array.from({length:16},(_,i)=>1500+250*i),fec:false,bits:4,samples:192},
  wide:{id:3,baud:250,tones:Array.from({length:8},(_,i)=>1000+500*i),fec:true,bits:3,samples:192},
  guarded:{id:4,baud:RATE/288,tones:Array.from({length:8},(_,i)=>1000+500*i),fec:true,bits:3,samples:288,active:192},
  low:{id:5,baud:250,tones:[1000,1750,2500,3250],fec:true,bits:2,samples:192},
  trained:{id:6,baud:125,tones:Array.from({length:8},(_,i)=>1000+500*i),fec:true,bits:3,samples:384,active:192,wireVersion:1},
  trained2:{id:7,baud:RATE/288,tones:Array.from({length:8},(_,i)=>1000+500*i),fec:true,bits:3,samples:288,active:192,wireVersion:1},
  trained8:{id:8,baud:RATE/576,tones:Array.from({length:8},(_,i)=>1000+500*i),fec:true,bits:3,samples:576,active:192,wireVersion:1},
}).map(([name,p])=>[name,quiet?{...p,tones:p.tones.map(frequency),samples:p.samples*speed,active:(p.active??p.samples)*speed,baud:p.baud/speed}:p])));
const P=Object.values(PROFILES);
// Internal v1 header: same four tones, but 8 ms active + 4 ms guard.
const TRAIN_HEADER={...P[0],id:9,samples:576*speed,active:384*speed};
const PHY=[...P,TRAIN_HEADER];
const TRAIN_TONES=[...TRAIN_HEADER.tones,...PROFILES.trained.tones];
const TRAIN_SLOT=1440, TRAIN_ACTIVE=960, TRAIN_N=TRAIN_SLOT*TRAIN_TONES.length;
const headerProfile=p=>p.wireVersion===1?TRAIN_HEADER:P[0];
const symbolCount=(n,p)=>Math.ceil(n*(p.fec?2:1)*8/p.bits);
function frameSamples(bytes,profile){const p=PROFILES[profile];if(!p||!Number.isInteger(bytes)||bytes<0||bytes>MAX_PAYLOAD)throw Error('invalid frame size/profile');const hp=headerProfile(p);return LEAD+SYNC_N+GUARD+(p.wireVersion===1?TRAIN_N:0)+symbolCount(10,hp)*hp.samples+symbolCount(bytes+4,p)*p.samples+TRAIL;}
const activeSamples=p=>p.active??p.samples;
const TONE_POOL=Object.freeze(Array.from({length:8},(_,i)=>frequency(1000+500*i)));
const TIMINGS=Object.freeze([[4,2],[4,4],[4,8],[8,8]].map(t=>Object.freeze(t.map(x=>x*speed))));
const dynamicProfiles=new Map();
function adaptiveProfile(config){
  const {mask,timing}=config??{};
  if(!Number.isInteger(mask)||mask<1||mask>255||!Number.isInteger(timing)||!TIMINGS[timing])throw Error('invalid adaptive configuration');
  const tones=TONE_POOL.filter((_,i)=>mask&(1<<i));
  if(![2,4,8].includes(tones.length))throw Error('invalid adaptive tone count');
  const key=mask*4+timing;
  if(!dynamicProfiles.has(key)){
    const [active,guard]=TIMINGS[timing];const p={id:10+key,tones,active:active*48,samples:(active+guard)*48,bits:Math.log2(tones.length),fec:true,wireVersion:2,mask,timing};
    p.bank=makeBank(p);p.det=makeDet(p);
    if(dynamicProfiles.size>=24)dynamicProfiles.delete(dynamicProfiles.keys().next().value);
    dynamicProfiles.set(key,p);
  }
  return dynamicProfiles.get(key);
}
function adaptiveFrameSamples(bytes,config){const p=adaptiveProfile(config);if(!Number.isInteger(bytes)||bytes<0||bytes>MAX_PAYLOAD)throw Error('invalid frame size');return LEAD+SYNC_N+GUARD+TRAIN_N+symbolCount(10,TRAIN_HEADER)*TRAIN_HEADER.samples+symbolCount(bytes+4,p)*p.samples+TRAIL;}

const CRC_TABLE=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++) c=(c>>>1)^((c&1)?0xedb88320:0);return c;});
function crc32(data){let c=0xffffffff;for(const b of data)c=(c>>>8)^CRC_TABLE[(c^b)&255];return (c^0xffffffff)>>>0;}
const crcBytes=data=>{const out=new Uint8Array(4);new DataView(out.buffer).setUint32(0,crc32(data));return out;};
const validCRC=data=>data.length>=4&&crc32(data.subarray(0,-4))===new DataView(data.buffer,data.byteOffset+data.length-4,4).getUint32(0);
const concat=(...arr)=>{const out=new arr[0].constructor(arr.reduce((n,a)=>n+a.length,0));let k=0;for(const a of arr){out.set(a,k);k+=a.length;}return out;};
function hamEncode(n){const a=n>>3&1,b=n>>2&1,c=n>>1&1,d=n&1;const bits=[a^b^d,a^c^d,a,b^c^d,b,c,d];bits.push(bits.reduce((x,y)=>x^y,0));return bits.reduce((x,y)=>(x<<1)|y,0);}
function hamDecode(x){const b=Array.from({length:8},(_,i)=>x>>(7-i)&1);let s=0;for(let i=0;i<7;i++)if(b[i])s^=i+1;const odd=b.reduce((a,v)=>a^v,0);if(s&&!odd)throw Error('uncorrectable FEC codeword');if(odd)b[s?s-1:7]^=1;return [b[2]<<3|b[4]<<2|b[5]<<1|b[6],odd];}
function fecEncode(data){const codes=new Uint8Array(data.length*2);data.forEach((b,i)=>{codes[2*i]=hamEncode(b>>4);codes[2*i+1]=hamEncode(b&15);});const out=new Uint8Array(codes.length);for(let k=0;k<codes.length;k+=8){const m=Math.min(8,codes.length-k);let j=0;for(let shift=7;shift>=0;shift--)for(let i=0;i<m;i++,j++)out[k+(j>>3)]|=((codes[k+i]>>shift)&1)<<(7-(j&7));}return out;}
function fecDecode(data){if(data.length%2)throw Error('odd FEC length');const out=new Uint8Array(data.length/2);let corrected=0;for(let k=0;k<data.length;k+=8){const m=Math.min(8,data.length-k);for(let j=0;j<m;j++){let c=0;for(let i=0;i<8;i++){const bit=i*m+j;c=(c<<1)|((data[k+(bit>>3)]>>(7-(bit&7)))&1);}const [n,fix]=hamDecode(c);corrected+=fix;const pos=k+j;out[pos>>1]|=n<<(pos%2?0:4);}}return {data:out,corrected};}
function taper(i,n,edge){const k=Math.min(i,n-1-i);return k<edge?0.5-0.5*Math.cos(Math.PI*k/edge):1;}
const SYNC=Float32Array.from({length:SYNC_N},(_,i)=>{const t=i/RATE;return .65*Math.sin(2*Math.PI*(chirpStart*t+chirpSpan*t*t/(2*SYNC_N/RATE)))*taper(i,SYNC_N,240);});
const makeBank=p=>p.tones.map(f=>Float32Array.from({length:p.samples},(_,i)=>i<activeSamples(p)?.65*Math.sin(2*Math.PI*f*i/RATE)*taper(i,activeSamples(p),activeSamples(p)>>4):0));
const BANK=PHY.map(makeBank);
const makeDet=p=>p.tones.map(f=>[Float64Array.from({length:activeSamples(p)},(_,i)=>Math.cos(2*Math.PI*f*i/RATE)),Float64Array.from({length:activeSamples(p)},(_,i)=>Math.sin(2*Math.PI*f*i/RATE))]);
const DET=PHY.map(makeDet);
function modulate(data,p){
  if(p.fec)data=fecEncode(data);
  const count=Math.ceil(data.length*8/p.bits),out=new Float32Array(count*p.samples);
  for(let j=0;j<count;j++){let tone=0;for(let k=0;k<p.bits;k++){const bit=j*p.bits+k;tone=(tone<<1)|((data[bit>>3]||0)>>(7-(bit&7))&1);}out.set((p.bank??BANK[p.id])[tone],j*p.samples);}return out;
}
const TRAIN=Float32Array.from({length:TRAIN_N},(_,i)=>{const k=i%TRAIN_SLOT,f=TRAIN_TONES[Math.floor(i/TRAIN_SLOT)];return k<TRAIN_ACTIVE?.65*Math.sin(2*Math.PI*f*k/RATE)*taper(k,TRAIN_ACTIVE,96):0;});
function encode(payload,profile='fast'){payload=new Uint8Array(payload);if(payload.length>MAX_PAYLOAD)throw Error('payload exceeds 1024 bytes');const p=PROFILES[profile];if(!p)throw Error('unknown profile');const prefix=Uint8Array.of(87,72,p.wireVersion??0,p.id,payload.length>>8,payload.length&255);return concat(new Float32Array(LEAD),SYNC,new Float32Array(GUARD),p.wireVersion===1?TRAIN:new Float32Array(0),modulate(concat(prefix,crcBytes(prefix)),headerProfile(p)),modulate(concat(payload,crcBytes(payload)),p),new Float32Array(TRAIL));}
// Wire v2: keep the trained header waveform; byte 3 is a tone bitmask,
// byte 4 packs timing in the top five bits and length in the low three.
function encodeAdaptive(payload,config){
  payload=new Uint8Array(payload);if(payload.length>MAX_PAYLOAD)throw Error('payload exceeds 1024 bytes');
  const p=adaptiveProfile(config),prefix=Uint8Array.of(87,72,2,p.mask,(p.timing<<3)|(payload.length>>8),payload.length&255);
  return concat(new Float32Array(LEAD),SYNC,new Float32Array(GUARD),TRAIN,modulate(concat(prefix,crcBytes(prefix)),TRAIN_HEADER),modulate(concat(payload,crcBytes(payload)),p),new Float32Array(TRAIL));
}
// A bounded, zero-phase receive filter. The encoder/wire format is unchanged.
function biquad(x,f,high){const w=2*Math.PI*f/RATE,c=Math.cos(w),alpha=Math.sin(w)/Math.SQRT2,a0=1+alpha;
  const b0=(high?(1+c):(1-c))/(2*a0),b1=(high?-2:2)*b0,b2=b0,a1=-2*c/a0,a2=(1-alpha)/a0;
  let z1=0,z2=0;for(let i=0;i<x.length;i++){const v=x[i],y=b0*v+z1;z1=b1*v-a1*y+z2;z2=b2*v-a2*y;x[i]=y;}}
function filterReceive(samples){const x=Float32Array.from(samples);for(let pass=0;pass<2;pass++){biquad(x,quiet?17800:800,true);biquad(x,quiet?21100:6500,false);x.reverse();}return x;}
const RX_SYNC=filterReceive(SYNC);
function demod(x,start,n,p,{scale=1,gains=null,windowed=false}={}){
  const wire=n*(p.fec?2:1),symbols=symbolCount(n,p),end=start+symbols*p.samples*scale;
  if(start<0||Math.ceil(end)>x.length)throw Error('truncated frame');
  const data=new Uint8Array(wire),segment=new Float64Array(activeSamples(p));let confidence=0,weak=0;
  for(let j=0;j<symbols;j++){let best=-1,second=-1,chosen=0;const offset=start+j*p.samples*scale;
    for(let k=0;k<segment.length;k++){const t=offset+k*scale,i=Math.floor(t),f=t-i;segment[k]=((x[i]||0)*(1-f)+(x[i+1]||0)*f)*(windowed?taper(k,segment.length,segment.length>>2):1);}
    for(let t=0;t<p.tones.length;t++){const [cos,sin]=(p.det??DET[p.id])[t];let a=0,b=0;for(let k=0;k<segment.length;k++){const v=segment[k];a+=v*cos[k];b+=v*sin[k];}const e=(a*a+b*b)*(gains?.[t]??1);if(e>best){second=best;best=e;chosen=t;}else if(e>second)second=e;}
    const margin=Math.max(0,(best-second)/Math.max(best,1e-20));confidence+=margin;if(margin<.25)weak++;
    for(let k=0;k<p.bits;k++){const bit=j*p.bits+k;if(bit<wire*8)data[bit>>3]|=((chosen>>(p.bits-1-k))&1)<<(7-(bit&7));}}
  const result=p.fec?fecDecode(data):{data,corrected:0};return {...result,end,meanConfidence:confidence/Math.max(1,symbols),weakSymbols:weak,symbols};
}
// Estimate relative tone attenuation from the known chirp, not the payload.
// Clamp compensation to avoid magnifying deep nulls/noise. Retry only.
function toneGains(x,start,p){const power=p.tones.map(f=>{const half=192,center=start+Math.max(half,Math.min(SYNC_N-half,(f-chirpStart)/chirpSpan*SYNC_N));let e=0,n=0;for(let i=Math.max(0,Math.round(center-half));i<Math.min(x.length,Math.round(center+half));i++){e+=x[i]*x[i];n++;}return e/Math.max(1,n);});const sorted=power.slice().sort((a,b)=>a-b),median=sorted[sorted.length>>1];return power.map(v=>Math.max(.4,Math.min(2.5,median/Math.max(v,1e-12))));}
// Known-tone calibration, measured in the centre of each 20 ms tone.
// Quiet interval power is a residual (noise + reverberation), not calibrated SNR.
function trainChannel(x,start,scale,shift){
  const base=start+(SYNC_N+GUARD)*scale+shift;
  if(base<0||Math.ceil(base+TRAIN_N*scale)>x.length)throw Error('training incomplete');
  const measure=(at,n,f)=>{let a=0,b=0,e=0;for(let k=0;k<n;k++){const t=at+k*scale,i=Math.floor(t),u=t-i,v=(x[i]||0)*(1-u)+(x[i+1]||0)*u,w=2*Math.PI*f*k/RATE;a+=v*Math.cos(w);b+=v*Math.sin(w);e+=v*v;}return {tone:2*(a*a+b*b)/(n*n),total:e/n};};
  const tones=TRAIN_TONES.map((f,j)=>{const at=base+j*TRAIN_SLOT*scale,m=measure(at+192*scale,576,f),q=measure(at+1152*scale,192,f);return {frequencyHz:f,power:m.tone,purity:m.tone/Math.max(m.total,1e-20),residualPower:q.total};});
  // Do not reject a narrow channel just because unused payload tones fade.
  const usable=t=>t.purity>.30&&t.power>1e-12;
  if(tones.slice(0,4).filter(usable).length<3||tones.slice(4).filter(usable).length<2)throw Error('training pattern not found');
  function gains(group){const sorted=group.map(t=>t.power).sort((a,b)=>a-b),median=sorted[Math.floor(sorted.length/2)];return group.map(t=>Math.max(.125,Math.min(8,median/Math.max(t.power,1e-12))));}
  return {headerGains:gains(tones.slice(0,4)),bodyGains:gains(tones.slice(4)),tones:tones.map(t=>({frequencyHz:t.frequencyHz,toneDbfs:10*Math.log10(Math.max(t.power,1e-12)),residualDbfs:10*Math.log10(Math.max(t.residualPower,1e-12)),purity:Math.min(1,t.purity)}))};
}
// Iterative radix-2 complex FFT, used only for matched-filter synchronization.
function fft(re,im,inverse=false){const n=re.length;if(n!==im.length||!n||(n&(n-1)))throw Error('FFT length must be power of two');for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){let t=re[i];re[i]=re[j];re[j]=t;t=im[i];im[i]=im[j];im[j]=t;}}for(let len=2;len<=n;len*=2){const a=(inverse?2:-2)*Math.PI/len,cr=Math.cos(a),ci=Math.sin(a),h=len/2;for(let i=0;i<n;i+=len){let wr=1,wi=0;for(let j=0;j<h;j++){const u=i+j,v=u+h,vr=re[v]*wr-im[v]*wi,vi=re[v]*wi+im[v]*wr;re[v]=re[u]-vr;im[v]=im[u]-vi;re[u]+=vr;im[u]+=vi;const nw=wr*cr-wi*ci;wi=wr*ci+wi*cr;wr=nw;}}}if(inverse)for(let i=0;i<n;i++){re[i]/=n;im[i]/=n;}}
function syncCandidates(x){const ny=Math.ceil(x.length/D),m=SYNC_N/D;if(ny<m)return [];let n=1;while(n<ny+m-1)n*=2;const re=new Float64Array(n),im=new Float64Array(n),rr=new Float64Array(n),ri=new Float64Array(n),power=new Float64Array(ny+1);let norm=0;for(let i=0;i<ny;i++){const v=x[i*D];re[i]=v;power[i+1]=power[i]+v*v;}for(let i=0;i<m;i++){const v=RX_SYNC[i*D];rr[m-1-i]=v;norm+=v*v;}fft(re,im);fft(rr,ri);for(let i=0;i<n;i++){const a=re[i]*rr[i]-im[i]*ri[i];im[i]=re[i]*ri[i]+im[i]*rr[i];re[i]=a;}fft(re,im,true);const scores=new Float64Array(ny-m+1);for(let i=0;i<scores.length;i++){const e=power[i+m]-power[i];scores[i]=e<m*1e-12?0:Math.abs(re[i+m-1])/Math.sqrt(e*norm);}let sumSquares=0;for(const v of scores)sumSquares+=v*v;const threshold=Math.max(.12,Math.min(.22,4*Math.sqrt(sumSquares/scores.length)));const result=[];let fullNorm=0;for(const v of RX_SYNC)fullNorm+=v*v;for(let trial=0;trial<16;trial++){let i=0;for(let j=1;j<scores.length;j++)if(scores[j]>scores[i])i=j;if(scores[i]<threshold)break;scores.fill(0,Math.max(0,i-120),Math.min(scores.length,i+121));let best=-1,start=0;for(let k=Math.max(0,i*D-16);k<=Math.min(x.length-SYNC_N,i*D+16);k++){let a=0,e=0;for(let j=0;j<SYNC_N;j++){const v=x[k+j];a+=v*RX_SYNC[j];e+=v*v;}const s=Math.abs(a)/Math.sqrt(Math.max(e*fullNorm,1e-20));if(s>best){best=s;start=k;}}if(best>=0)result.push([best,start]);}return result;}
// Preserve legacy linear interpolation. Quiet uses a cached fractional-delay
// windowed-sinc bank to avoid repeatedly evaluating trig in streaming scans.
let sincRate=0,sincBank=null;
function resample(x,rate){
  if(!Number.isFinite(rate)||rate<=0)throw Error('invalid sample rate');
  if(quiet&&rate<43000)throw Error('Quiet band requires at least 43 kHz capture');
  if(rate===RATE)return x;
  const out=new Float32Array(Math.round(x.length*RATE/rate));
  if(quiet&&sincRate!==rate){
    const cutoff=Math.min(1,RATE/rate)*.96;
    sincBank=Array.from({length:257},(_,phase)=>{
      const a=Float64Array.from({length:32},(_,i)=>{const d=phase/256-(i-15),z=Math.PI*d*cutoff;return Math.abs(d)>=16?0:cutoff*(Math.abs(z)<1e-10?1:Math.sin(z)/z)*(.5+.5*Math.cos(Math.PI*d/16));});
      const norm=a.reduce((sum,v)=>sum+v,0);return a.map(v=>v/norm);
    });sincRate=rate;
  }
  for(let i=0;i<out.length;i++){const p=i*rate/RATE,j=Math.floor(p),f=p-j;if(!quiet){out[i]=(x[j]||0)*(1-f)+(x[j+1]||0)*f;continue;}
    const weights=sincBank[Math.round(f*256)];let sum=0;for(let k=0;k<32;k++)sum+=(x[j+k-15]||0)*weights[k];out[i]=sum;
  }return out;
}
// Read just the robust header, so a streaming receiver knows when the body ends.
function readHeader(x,start,score,scale=1,shift=0,version=0,calibrated=true){
  const training=version===1?trainChannel(x,start,scale,shift):null;
  const hp=version===1?TRAIN_HEADER:P[0];
  const h=demod(x,start+(SYNC_N+GUARD+(version===1?TRAIN_N:0))*scale+shift,10,hp,{scale,gains:calibrated?training?.headerGains:null}),a=h.data;
  if(a[0]!==87||a[1]!==72||!(a[2]===version||(version===1&&a[2]===2))||!validCRC(a))throw Error('header CRC/magic/version mismatch');
  const dynamic=a[2]===2,config=dynamic?{mask:a[3],timing:a[4]>>3}:null;
  const p=dynamic?adaptiveProfile(config):P[a[3]],len=(dynamic?(a[4]&7):a[4])*256+a[5];
  if(!p||len>MAX_PAYLOAD||(p.wireVersion??0)!==a[2])throw Error('invalid profile or payload length');
  return {startSample:start,bodyStart:h.end,endSample:h.end+symbolCount(len+4,p)*p.samples*scale,bytes:len,profile:dynamic?'adaptive':Object.keys(PROFILES)[p.id],config,wireVersion:a[2],syncScore:score,correctedCodewords:h.corrected,scale,shift,training,calibrated};
}
const SCALES=[1,1.0005,.9995,1.001,.999,1.002,.998];
const SHIFTS=[0,-12,12,-24,24];
function* headers(x,start,score){
  // Legacy nominal path remains cheap. Gate trained search on the known pattern.
  if(!quiet)try{yield readHeader(x,start,score);}catch{}
  let trained=false;try{trainChannel(x,start,1,0);trained=true;}catch{}
  if(trained)for(const scale of SCALES)for(const shift of SHIFTS){
    try{yield readHeader(x,start,score,scale,shift,1);}catch{try{yield readHeader(x,start,score,scale,shift,1,false);}catch{}}
  }
  if(!quiet)for(const scale of SCALES)for(const shift of SHIFTS)if(scale!==1||shift!==0)try{yield readHeader(x,start,score,scale,shift);}catch{}
}
function probeFrame(samples,rate=RATE,diagnostics=null){
  const x=filterReceive(resample(samples,rate));
  const candidates=syncCandidates(x);
  if(diagnostics){diagnostics.syncCandidates=candidates.length;diagnostics.bestSyncScore=candidates.reduce((m,c)=>Math.max(m,c[0]),0);diagnostics.stage=candidates.length?'sync candidate; waiting for valid header':'no sync candidate';}
  for(const [score,start] of candidates)for(const h of headers(x,start,score)){if(diagnostics)diagnostics.stage='validated header';return h;}
  return null;
}
function decodeBody(x,h,enhanced,attempts){
  const p=h.config?adaptiveProfile(h.config):PROFILES[h.profile];
  const gains=h.training?(h.config?p.tones.map(f=>h.training.bodyGains[TONE_POOL.indexOf(f)]):h.training.bodyGains):null;
  const d=demod(x,h.bodyStart,h.bytes+4,p,{scale:h.scale,gains:h.training?(enhanced?null:gains):enhanced?toneGains(x,h.startSample,p):null,windowed:enhanced});
  if(!validCRC(d.data))throw Error('payload CRC mismatch');
  return {...(quiet?{band:'quiet'}:{}),payload:d.data.slice(0,-4),profile:h.profile,config:h.config??null,wireVersion:h.wireVersion??0,training:h.training?.tones??null,syncScore:h.syncScore,correctedCodewords:h.correctedCodewords+d.corrected,startSample:h.startSample,meanConfidence:d.meanConfidence,weakSymbols:d.weakSymbols,symbols:d.symbols,clockPpm:Math.round((h.scale-1)*1e6),timingShift:h.shift,recovery:h.training?(enhanced?'trained fallback':'trained equalization'):enhanced?'equalized':h.scale!==1||h.shift!==0?'timing search':'nominal',attempts};
}
function checkedInput(samples,rate){if(!Number.isFinite(rate)||rate<=0||samples.length>MAX_SECONDS*rate||!samples.every(Number.isFinite))throw Error('invalid audio or recording exceeds 90 seconds');return filterReceive(resample(samples,rate));}
// header is a CRC-validated hypothesis produced by probeFrame on the SAME
// prefix of samples (same origin and sample rate). Try it before re-scanning.
function decode(samples,rate=RATE,header=null){
  const x=checkedInput(samples,rate);let last='sync not found',attempts=0,bodyFailed=false;
  const attempt=(h,enhanced)=>{if(++attempts>40)throw Error('receiver retry budget exhausted');return decodeBody(x,h,enhanced,attempts);};
  if(header){for(const enhanced of [false,true])try{return {...attempt(header,enhanced),reusedHeader:true};}catch(e){last=e.message;bodyFailed=true;}}
  for(const [score,start] of syncCandidates(x)){
    if(!bodyFailed)last='sync found; header CRC/magic/version mismatch';let first=null;
    for(const h of headers(x,start,score)){
      if(first&&(h.profile!==first.profile||h.bytes!==first.bytes||h.wireVersion!==first.wireVersion||h.config?.mask!==first.config?.mask||h.config?.timing!==first.config?.timing))continue;
      first??=h;
      for(const enhanced of (h===first?[false,true]:[false]))try{
        if(header&&h.startSample===header.startSample&&h.scale===header.scale&&h.shift===header.shift)continue;
        return {...attempt(h,enhanced),reusedHeader:false};
      }catch(e){last=e.message;bodyFailed=true;if(attempts>40)throw Error(`no valid frame: ${last}`);}
    }
  }
  throw Error(`no valid frame: ${last}`);
}
// Dedicated ACK: known length, no generic header/training. The caller must
// supply the expected transaction token; unrelated frames cannot acknowledge it.
function fastAckProfile(config){
  const p=adaptiveProfile(config);
  if(p.tones.length>4)throw Error('fast ACK requires 2 or 4 tones');
  return p;
}
function fastAckSamples(config){const p=fastAckProfile(config);return LEAD+SYNC_N+GUARD+symbolCount(8,p)*p.samples+TRAIL;}
function encodeFastAck(token,config){
  if(!(token instanceof Uint8Array)||token.length!==8)throw Error('invalid ACK token');
  const p=fastAckProfile(config);
  return concat(new Float32Array(LEAD),SYNC,new Float32Array(GUARD),modulate(token,p),new Float32Array(TRAIL));
}
function matchFastAck(samples,rate,token,config){
  if(!(token instanceof Uint8Array)||token.length!==8)throw Error('invalid ACK token');
  const p=fastAckProfile(config),x=checkedInput(samples,rate);
  const span=SYNC_N+GUARD+symbolCount(8,p)*p.samples;
  if(x.length<span)return null;
  for(const [score,start] of syncCandidates(x).slice(0,3)){
    if(score<.25||start+span>x.length)continue;
    for(const scale of [1,1.0005,.9995,1.001,.999])for(const shift of [0,12,-12,24,-24]){
      for(const gains of [null,toneGains(x,start,p)])try{
        const d=demod(x,start+(SYNC_N+GUARD)*scale+shift,8,p,{scale,gains});
        if(d.meanConfidence>=.35&&d.data.every((v,i)=>v===token[i]))return {fastAck:true,band:quiet?'quiet':'compatible',syncScore:score,meanConfidence:d.meanConfidence,correctedCodewords:d.corrected};
      }catch{}
    }
  }
  return null;
}
function wav(samples,rate=RATE){const b=new ArrayBuffer(44+samples.length*2),v=new DataView(b);const text=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i));};text(0,'RIFF');v.setUint32(4,b.byteLength-8,true);text(8,'WAVE');text(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);text(36,'data');v.setUint32(40,samples.length*2,true);samples.forEach((s,i)=>v.setInt16(44+2*i,Math.round(Math.max(-1,Math.min(1,s))*32767),true));return b;}

return {RATE,MAX_PAYLOAD,MAX_SECONDS,PROFILES,frameSamples,TONE_POOL,TIMINGS,adaptiveProfile,adaptiveFrameSamples,crc32,fecEncode,fecDecode,encode,encodeAdaptive,filterReceive,fft,resample,probeFrame,decode,wav,fastAckSamples,encodeFastAck,matchFastAck};
}
const compatible=createModem();
export const {RATE,MAX_PAYLOAD,MAX_SECONDS,PROFILES,frameSamples,TONE_POOL,TIMINGS,adaptiveProfile,adaptiveFrameSamples,crc32,fecEncode,fecDecode,encode,encodeAdaptive,filterReceive,fft,resample,probeFrame,decode,wav,fastAckSamples,encodeFastAck,matchFastAck}=compatible;
export const quietModem=createModem(true);
