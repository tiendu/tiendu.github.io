// Whisper Acoustic v0 — reference JavaScript modem; no external dependencies.
export const RATE=48000, MAX_PAYLOAD=1024, MAX_SECONDS=90;
const SYNC_N=4800, GUARD=960, LEAD=4800, TRAIL=4800, D=4;
export const PROFILES=Object.freeze({
  robust:{id:0,baud:125,tones:[1250,1750,2250,2750],fec:true,bits:2,samples:384},
  fast:{id:1,baud:250,tones:Array.from({length:16},(_,i)=>1500+250*i),fec:true,bits:4,samples:192},
  burst:{id:2,baud:250,tones:Array.from({length:16},(_,i)=>1500+250*i),fec:false,bits:4,samples:192},
});
const P=Object.values(PROFILES);
const CRC_TABLE=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++) c=(c>>>1)^((c&1)?0xedb88320:0);return c;});
export function crc32(data){let c=0xffffffff;for(const b of data)c=(c>>>8)^CRC_TABLE[(c^b)&255];return (c^0xffffffff)>>>0;}
const crcBytes=data=>{const out=new Uint8Array(4);new DataView(out.buffer).setUint32(0,crc32(data));return out;};
const validCRC=data=>data.length>=4&&crc32(data.subarray(0,-4))===new DataView(data.buffer,data.byteOffset+data.length-4,4).getUint32(0);
const concat=(...arr)=>{const out=new arr[0].constructor(arr.reduce((n,a)=>n+a.length,0));let k=0;for(const a of arr){out.set(a,k);k+=a.length;}return out;};
function hamEncode(n){const a=n>>3&1,b=n>>2&1,c=n>>1&1,d=n&1;const bits=[a^b^d,a^c^d,a,b^c^d,b,c,d];bits.push(bits.reduce((x,y)=>x^y,0));return bits.reduce((x,y)=>(x<<1)|y,0);}
function hamDecode(x){const b=Array.from({length:8},(_,i)=>x>>(7-i)&1);let s=0;for(let i=0;i<7;i++)if(b[i])s^=i+1;const odd=b.reduce((a,v)=>a^v,0);if(s&&!odd)throw Error('uncorrectable FEC codeword');if(odd)b[s?s-1:7]^=1;return [b[2]<<3|b[4]<<2|b[5]<<1|b[6],odd];}
export function fecEncode(data){const codes=new Uint8Array(data.length*2);data.forEach((b,i)=>{codes[2*i]=hamEncode(b>>4);codes[2*i+1]=hamEncode(b&15);});const out=new Uint8Array(codes.length);for(let k=0;k<codes.length;k+=8){const m=Math.min(8,codes.length-k);let j=0;for(let shift=7;shift>=0;shift--)for(let i=0;i<m;i++,j++)out[k+(j>>3)]|=((codes[k+i]>>shift)&1)<<(7-(j&7));}return out;}
export function fecDecode(data){if(data.length%2)throw Error('odd FEC length');const out=new Uint8Array(data.length/2);let corrected=0;for(let k=0;k<data.length;k+=8){const m=Math.min(8,data.length-k);for(let j=0;j<m;j++){let c=0;for(let i=0;i<8;i++){const bit=i*m+j;c=(c<<1)|((data[k+(bit>>3)]>>(7-(bit&7)))&1);}const [n,fix]=hamDecode(c);corrected+=fix;const pos=k+j;out[pos>>1]|=n<<(pos%2?0:4);}}return {data:out,corrected};}
function taper(i,n,edge){const k=Math.min(i,n-1-i);return k<edge?0.5-0.5*Math.cos(Math.PI*k/edge):1;}
const SYNC=Float32Array.from({length:SYNC_N},(_,i)=>{const t=i/RATE;return .65*Math.sin(2*Math.PI*(1200*t+3800*t*t/(2*SYNC_N/RATE)))*taper(i,SYNC_N,240);});
const BANK=P.map(p=>p.tones.map(f=>Float32Array.from({length:p.samples},(_,i)=>.65*Math.sin(2*Math.PI*f*i/RATE)*taper(i,p.samples,p.samples>>4))));
const DET=P.map(p=>p.tones.map(f=>[Float64Array.from({length:p.samples},(_,i)=>Math.cos(2*Math.PI*f*i/RATE)),Float64Array.from({length:p.samples},(_,i)=>Math.sin(2*Math.PI*f*i/RATE))]));
function modulate(data,p){if(p.fec)data=fecEncode(data);const out=new Float32Array(data.length*8/p.bits*p.samples);let k=0;for(const b of data)for(let s=8-p.bits;s>=0;s-=p.bits){out.set(BANK[p.id][(b>>s)&((1<<p.bits)-1)],k);k+=p.samples;}return out;}
export function encode(payload,profile='fast'){payload=new Uint8Array(payload);if(payload.length>MAX_PAYLOAD)throw Error('payload exceeds 1024 bytes');const p=PROFILES[profile];if(!p)throw Error('unknown profile');const prefix=Uint8Array.of(87,72,0,p.id,payload.length>>8,payload.length&255);return concat(new Float32Array(LEAD),SYNC,new Float32Array(GUARD),modulate(concat(prefix,crcBytes(prefix)),P[0]),modulate(concat(payload,crcBytes(payload)),p),new Float32Array(TRAIL));}
function demod(x,start,n,p){const wire=n*(p.fec?2:1),symbols=wire*8/p.bits,end=start+symbols*p.samples;if(start<0||end>x.length)throw Error('truncated frame');const data=new Uint8Array(wire);for(let j=0;j<symbols;j++){let best=-1,chosen=0;const offset=start+j*p.samples;for(let t=0;t<p.tones.length;t++){const [cos,sin]=DET[p.id][t];let a=0,b=0;for(let k=0;k<p.samples;k++){const v=x[offset+k];a+=v*cos[k];b+=v*sin[k];}const e=a*a+b*b;if(e>best){best=e;chosen=t;}}const bit=j*p.bits;data[bit>>3]|=chosen<<(8-p.bits-(bit&7));}const result=p.fec?fecDecode(data):{data,corrected:0};return {...result,end};}
// Iterative radix-2 complex FFT, used only for matched-filter synchronization.
export function fft(re,im,inverse=false){const n=re.length;if(n!==im.length||!n||(n&(n-1)))throw Error('FFT length must be power of two');for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){let t=re[i];re[i]=re[j];re[j]=t;t=im[i];im[i]=im[j];im[j]=t;}}for(let len=2;len<=n;len*=2){const a=(inverse?2:-2)*Math.PI/len,cr=Math.cos(a),ci=Math.sin(a),h=len/2;for(let i=0;i<n;i+=len){let wr=1,wi=0;for(let j=0;j<h;j++){const u=i+j,v=u+h,vr=re[v]*wr-im[v]*wi,vi=re[v]*wi+im[v]*wr;re[v]=re[u]-vr;im[v]=im[u]-vi;re[u]+=vr;im[u]+=vi;const nw=wr*cr-wi*ci;wi=wr*ci+wi*cr;wr=nw;}}}if(inverse)for(let i=0;i<n;i++){re[i]/=n;im[i]/=n;}}
function syncCandidates(x){const ny=Math.ceil(x.length/D),m=SYNC_N/D;if(ny<m)return [];let n=1;while(n<ny+m-1)n*=2;const re=new Float64Array(n),im=new Float64Array(n),rr=new Float64Array(n),ri=new Float64Array(n),power=new Float64Array(ny+1);let norm=0;for(let i=0;i<ny;i++){const v=x[i*D];re[i]=v;power[i+1]=power[i]+v*v;}for(let i=0;i<m;i++){const v=SYNC[i*D];rr[m-1-i]=v;norm+=v*v;}fft(re,im);fft(rr,ri);for(let i=0;i<n;i++){const a=re[i]*rr[i]-im[i]*ri[i];im[i]=re[i]*ri[i]+im[i]*rr[i];re[i]=a;}fft(re,im,true);const scores=new Float64Array(ny-m+1);for(let i=0;i<scores.length;i++){const e=power[i+m]-power[i];scores[i]=e<m*1e-9?0:Math.abs(re[i+m-1])/Math.sqrt(e*norm);}const result=[];let fullNorm=0;for(const v of SYNC)fullNorm+=v*v;for(let trial=0;trial<16;trial++){let i=0;for(let j=1;j<scores.length;j++)if(scores[j]>scores[i])i=j;if(scores[i]<.18)break;scores.fill(0,Math.max(0,i-120),Math.min(scores.length,i+121));let best=-1,start=0;for(let k=Math.max(0,i*D-16);k<=Math.min(x.length-SYNC_N,i*D+16);k++){let a=0,e=0;for(let j=0;j<SYNC_N;j++){const v=x[k+j];a+=v*SYNC[j];e+=v*v;}const s=Math.abs(a)/Math.sqrt(Math.max(e*fullNorm,1e-20));if(s>best){best=s;start=k;}}if(best>=0)result.push([best,start]);}return result;}
// Linear interpolation for browser sample rates. Python uses a polyphase filter.
export function resample(x,rate){if(!Number.isFinite(rate)||rate<=0)throw Error('invalid sample rate');if(rate===RATE)return x;const out=new Float32Array(Math.round(x.length*RATE/rate));for(let i=0;i<out.length;i++){const p=i*rate/RATE,j=Math.floor(p),f=p-j;out[i]=(x[j]||0)*(1-f)+(x[j+1]||0)*f;}return out;}
// Read just the robust header, so a streaming receiver knows when the body ends.
function readHeader(x,start,score){
  const h=demod(x,start+SYNC_N+GUARD,10,P[0]),a=h.data;
  if(a[0]!==87||a[1]!==72||a[2]!==0||!validCRC(a))throw Error('header CRC/magic/version mismatch');
  const p=P[a[3]],len=a[4]*256+a[5];
  if(!p||len>MAX_PAYLOAD)throw Error('invalid profile or payload length');
  return {startSample:start,bodyStart:h.end,endSample:h.end+(len+4)*(p.fec?2:1)*8/p.bits*p.samples,bytes:len,profile:Object.keys(PROFILES)[p.id],syncScore:score,correctedCodewords:h.corrected};
}
export function probeFrame(samples,rate=RATE){
  const x=resample(samples,rate);
  for(const [score,start] of syncCandidates(x))try{return readHeader(x,start,score);}catch{}
  return null;
}
export function decode(samples,rate=RATE){
  if(!Number.isFinite(rate)||rate<=0||samples.length>MAX_SECONDS*rate||!samples.every(Number.isFinite))throw Error('invalid audio or recording exceeds 90 seconds');
  const x=resample(samples,rate);let last='sync not found';
  for(const [score,start] of syncCandidates(x))try{
    const h=readHeader(x,start,score),p=PROFILES[h.profile],d=demod(x,h.bodyStart,h.bytes+4,p);
    if(!validCRC(d.data))throw Error('payload CRC mismatch');
    return {payload:d.data.slice(0,-4),profile:h.profile,syncScore:score,correctedCodewords:h.correctedCodewords+d.corrected,startSample:start};
  }catch(e){last=e.message;}
  throw Error(`no valid frame: ${last}`);
}
export function wav(samples,rate=RATE){const b=new ArrayBuffer(44+samples.length*2),v=new DataView(b);const text=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i));};text(0,'RIFF');v.setUint32(4,b.byteLength-8,true);text(8,'WAVE');text(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);text(36,'data');v.setUint32(40,samples.length*2,true);samples.forEach((s,i)=>v.setInt16(44+2*i,Math.round(Math.max(-1,Math.min(1,s))*32767),true));return b;}
