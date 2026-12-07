// Capture diagnostics report requested/supported/applied settings separately.
// No device IDs, group IDs or labels are included.
const keys=['sampleRate','channelCount','autoGainControl','echoCancellation','noiseSuppression','sampleSize','latency','volume'];
const pick=o=>Object.fromEntries(keys.filter(k=>o?.[k]!==undefined).map(k=>[k,o[k]]));
export function captureConstraints(profile,supported={}){
  if(profile==='default')return true;
  if(!['raw','strict','agc'].includes(profile))throw Error('Unknown capture profile');
  const audio={channelCount:{ideal:1}};for(const k of ['autoGainControl','echoCancellation','noiseSuppression']){
    const value=profile==='agc'&&k==='autoGainControl';if(profile==='strict'){if(supported[k])audio[k]={exact:value};}else audio[k]={ideal:value};
  }return audio;
}
function safe(fn){try{return fn()??null;}catch{return null;}}
export function captureDiagnostics(track,media,ctx,nav,profile,requested,sessionRequested){return {profile,requested,supported:pick(safe(()=>media.getSupportedConstraints())),capabilities:pick(safe(()=>track.getCapabilities())),constraints:pick(safe(()=>track.getConstraints())),settings:pick(safe(()=>track.getSettings())),contextSampleRate:ctx.sampleRate,audioSessionRequested:sessionRequested,audioSessionType:safe(()=>nav.audioSession.type),userAgent:nav.userAgent??null};}
// A requested 48 kHz context is not proof of a 48 kHz physical microphone.
export function captureRateInfo(contextRate,trackRate,center=null){
  const valid=n=>Number.isFinite(n)&&n>0;
  const trackSampleRate=valid(trackRate)?trackRate:null;
  const effectiveSampleRate=valid(contextRate)?Math.min(contextRate,trackSampleRate??contextRate):null;
  const availableCenters=[18500,19500,20500,21500].filter(f=>effectiveSampleRate>=44100&&effectiveSampleRate<=96000&&effectiveSampleRate/2-f>=2000&&contextRate<=96000);
  const label=`Context ${contextRate??'unknown'} Hz · mic ${trackSampleRate??'unknown'}${trackSampleRate?' Hz':''}`;
  return {contextSampleRate:contextRate??null,trackSampleRate,effectiveSampleRate,availableCenters,label,error:center!==null&&!availableCenters.includes(center)?`Carrier ${center} Hz unavailable (${label}). Try Microphone diagnostics or a different capture profile.`:!availableCenters.length?`No supported research carrier (${label}). Try Microphone diagnostics.`:null};
}
// IEEE Float32 RIFF/WAVE (format 3). Preserve tiny PCM values without quantization.
export function floatWav(samples,rate){if(!(samples instanceof Float32Array)||!Number.isInteger(rate)||rate<44100||rate>96000||samples.length>30*rate||!samples.every(Number.isFinite))throw Error('Invalid Float32 PCM');const b=new ArrayBuffer(56+samples.length*4),d=new DataView(b),tag=(i,s)=>{for(let j=0;j<s.length;j++)d.setUint8(i+j,s.charCodeAt(j));};tag(0,'RIFF');d.setUint32(4,b.byteLength-8,true);tag(8,'WAVE');tag(12,'fmt ');d.setUint32(16,16,true);d.setUint16(20,3,true);d.setUint16(22,1,true);d.setUint32(24,rate,true);d.setUint32(28,rate*4,true);d.setUint16(32,4,true);d.setUint16(34,32,true);tag(36,'fact');d.setUint32(40,4,true);d.setUint32(44,samples.length,true);tag(48,'data');d.setUint32(52,samples.length*4,true);for(let i=0;i<samples.length;i++)d.setFloat32(56+4*i,samples[i],true);return b;}
export function readResearchWav(b){const d=new DataView(b),tag=i=>String.fromCharCode(...new Uint8Array(b,i,4));if(d.byteLength<44||tag(0)!=='RIFF'||tag(8)!=='WAVE')throw Error('Expected RIFF/WAVE');let fmt,data;const end=d.getUint32(4,true)+8;if(end>d.byteLength)throw Error('Truncated WAV');for(let i=12;i+8<=end;){const id=tag(i),n=d.getUint32(i+4,true),o=i+8;if(o+n>end)throw Error('Truncated WAV chunk');if(id==='fmt '&&n>=16)fmt={format:d.getUint16(o,true),channels:d.getUint16(o+2,true),rate:d.getUint32(o+4,true),align:d.getUint16(o+12,true),bits:d.getUint16(o+14,true)};if(id==='data'&&!data)data={o,n};i=o+n+(n&1);}
  if(!fmt||!data||![1,2].includes(fmt.channels)||fmt.rate<44100||fmt.rate>96000||!((fmt.format===3&&fmt.bits===32)||(fmt.format===1&&fmt.bits===16))||fmt.align!==fmt.channels*fmt.bits/8||data.n%fmt.align)throw Error('Expected PCM16 or Float32 WAV, mono/stereo, 44.1–96 kHz');const n=data.n/fmt.align;if(n>fmt.rate*30)throw Error('WAV exceeds 30 seconds');const samples=new Float32Array(n);for(let i=0;i<n;i++){let v=0;for(let c=0;c<fmt.channels;c++){const at=data.o+i*fmt.align+c*fmt.bits/8;v+=fmt.format===3?d.getFloat32(at,true):d.getInt16(at,true)/32768;}samples[i]=v/fmt.channels;}if(!samples.every(Number.isFinite))throw Error('Non-finite WAV samples');return {samples,rate:fmt.rate};}

// Full-band digital health, not calibrated SPL or proof of ultrasonic bandwidth.
// A quiet room is not necessarily a muted mic. Exact zeros are reported separately.
export function pcmHealth(samples,rate){
  const n=samples.length;let sum=0,peak=0,zeros=0,clipped=0,invalid=0,zeroRun=0,longest=0;
  const db=v=>20*Math.log10(Math.max(v,1e-7));
  for(const x of samples){if(!Number.isFinite(x)){invalid++;continue;}const a=Math.abs(x);sum+=x*x;peak=Math.max(peak,a);if(a===0){zeros++;longest=Math.max(longest,++zeroRun);}else zeroRun=0;if(a>=.999)clipped++;}
  const rms=Math.sqrt(sum/Math.max(1,n-invalid));
  return {sampleCount:n,durationSeconds:n/rate,rmsDbfs:db(rms),peakDbfs:db(peak),zeroFraction:n?zeros/n:1,longestZeroSeconds:longest/rate,clippedFraction:n?clipped/n:0,nonFiniteSamples:invalid,status:!n||invalid?'invalid':zeros===n?'all-zero':zeros/n>.98?'mostly-zero':clipped/n>.01?'clipping':rms<1e-6?'very-low-level':'pcm-present'};
}
export function captureWarning(rateInfo,health=null){
  if(Number.isFinite(rateInfo?.effectiveSampleRate)&&rateInfo.effectiveSampleRate<44100)return 'Low sample rate. Disconnect Bluetooth / hands-free audio and retry with built-in microphone. Browser cannot confirm the audio route.';
  if(health&&['all-zero','mostly-zero','invalid','very-low-level'].includes(health.status))return 'PCM is absent or very weak. Check microphone mute, audio routing and Bluetooth; silence alone is not proof of filtering.';
  return null;
}
