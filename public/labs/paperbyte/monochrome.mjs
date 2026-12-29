/* A real 1-bit grayscale PNG (black/white), with error-diffusion dithering. */
import { crc32, CHUNK_BYTES, MAX_CHUNKS, pack } from "./codec.mjs?v=2";

export const MAX_MONO_SIDE = 1600;

export function monoBudget(name) {
  return CHUNK_BYTES * MAX_CHUNKS - pack({name,mime:"image/png",bytes:new Uint8Array()}).length;
}

// Floyd-Steinberg error diffusion, alternating row direction. PNG scanlines
// start with filter byte 0, followed by packed MSB-first bits (1 = white).
export function ditherRows({width,height,data}) {
  if (!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||
      width>MAX_MONO_SIDE||height>MAX_MONO_SIDE||data.length!==width*height*4) throw new Error("Invalid photo dimensions.");
  const stride = 1+Math.ceil(width/8);
  const rows = new Uint8Array(stride*height);
  let current = new Float32Array(width+2), next = new Float32Array(width+2);
  for (let y=0;y<height;y++) {
    const dir = y%2 ? -1 : 1;
    for (let x=dir===1?0:width-1; x>=0&&x<width; x+=dir) {
      const i=(y*width+x)*4,j=x+1;
      const alpha=data[i+3]/255;
      const luma=(.299*data[i]+.587*data[i+1]+.114*data[i+2])*alpha+255*(1-alpha);
      const value=Math.max(0,Math.min(255,luma+current[j]));
      const white=value>=128;
      if (white) rows[y*stride+1+(x>>>3)] |= 128>>(x&7);
      const error=value-(white?255:0);
      current[j+dir]+=error*7/16;
      next[j-dir]+=error*3/16;
      next[j]+=error*5/16;
      next[j+dir]+=error/16;
    }
    [current,next]=[next,current];
    next.fill(0);
  }
  return rows;
}
function concat(parts) {
  const out=new Uint8Array(parts.reduce((sum,p)=>sum+p.length,0));
  let offset=0;
  for(const part of parts){out.set(part,offset);offset+=part.length}
  return out;
}
function chunk(type,data) {
  const name=new TextEncoder().encode(type);
  const out=new Uint8Array(12+data.length),v=new DataView(out.buffer);
  v.setUint32(0,data.length);
  out.set(name,4);out.set(data,8);
  v.setUint32(8+data.length,crc32(out.subarray(4,8+data.length)));
  return out;
}
// Fallback zlib/DEFLATE stored blocks, for browsers without CompressionStream.
export function storedZlib(bytes) {
  const parts=[Uint8Array.of(0x78,0x01)];
  let a=1,b=0;
  for(let i=0;i<bytes.length;i+=65535) {
    const length=Math.min(65535,bytes.length-i);
    const header=new Uint8Array(5), v=new DataView(header.buffer);
    header[0]=i+length===bytes.length?1:0;
    v.setUint16(1,length,true);v.setUint16(3,(~length)&65535,true);
    parts.push(header,bytes.subarray(i,i+length));
    for(let j=i;j<i+length;j++){a=(a+bytes[j])%65521;b=(b+a)%65521}
  }
  const checksum=new Uint8Array(4);new DataView(checksum.buffer).setUint32(0,((b<<16)|a)>>>0);
  parts.push(checksum);
  return concat(parts);
}
export async function encodeMonoPng(imageData,{compress=true}={}) {
  const {width,height}=imageData, rows=ditherRows(imageData);
  let compressed;
  if (compress&&typeof CompressionStream==="function") {
    try{compressed=new Uint8Array(await new Response(new Blob([rows]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer())}
    catch{/* use the portable lossless fallback */}
  }
  compressed ||= storedZlib(rows);
  const ihdr=new Uint8Array(13),v=new DataView(ihdr.buffer);
  v.setUint32(0,width);v.setUint32(4,height);ihdr[8]=1; // 1-bit grayscale
  return concat([Uint8Array.of(137,80,78,71,13,10,26,10),chunk("IHDR",ihdr),chunk("IDAT",compressed),chunk("IEND",new Uint8Array())]);
}

// Choose the largest tested raster that fits the exact QR envelope budget.
// Never upscale. Compression ratios vary, so search nearby after first fit.
export async function fitMono(width,height,budget,convert) {
  const longest=Math.max(width,height),max=Math.min(longest,MAX_MONO_SIDE);
  let rejected=max+1,accepted=0,best=null;
  async function trySide(side){
    const w=Math.max(1,Math.round(width*side/longest)),h=Math.max(1,Math.round(height*side/longest));
    const bytes=await convert(w,h);
    if(bytes.length<=budget){if(side>accepted){accepted=side;best={width:w,height:h,bytes}};return true}
    rejected=Math.min(rejected,side);return false;
  }
  let side=max;
  while(side>=1){
    if(await trySide(side))break;
    if(side===1)break;
    side=Math.max(1,Math.floor(side*.76));
  }
  if(!best)throw new Error("Could not fit a monochrome image into 32 QR codes.");
  for(let i=0;i<5&&rejected-accepted>1;i++)await trySide(Math.floor((accepted+rejected)/2));
  return best;
}
