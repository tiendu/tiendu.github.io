import { CHUNK_BYTES, MAX_CHUNKS, pack } from "./codec.mjs?v=2";

// The QR budget includes the UTF-8 filename, MIME type and envelope header.
export function imageBudget(name, mime) {
  return CHUNK_BYTES * MAX_CHUNKS - pack({name, mime, bytes:new Uint8Array()}).length;
}

export function candidateSizes(width, height) {
  const longest = Math.max(width, height);
  return [...new Set([Math.min(longest, 1600), 1280, 1024, 800, 640, 480, 320, 160]
    .filter(side => side <= longest))]
    .map(side => [Math.max(1, Math.round(width * side / longest)), Math.max(1, Math.round(height * side / longest))]);
}

// Compare all candidate images at the same viewing size, including local
// edge differences so a blurry high-quality encode doesn't always win.
export function visualLoss(reference, candidate, width, height) {
  const luma = (p, i) => .299 * p[i] + .587 * p[i+1] + .114 * p[i+2];
  let color = 0, edges = 0, count = 0, edgeCount = 0;
  for (let y = 0; y < height; y += 2) for (let x = 0; x < width; x += 2) {
    const i = (y * width + x) * 4;
    const r = reference[i] - candidate[i], g = reference[i+1] - candidate[i+1], b = reference[i+2] - candidate[i+2];
    color += .25 * r * r + .5 * g * g + .25 * b * b;
    count++;
    for (const next of [x + 2 < width ? i + 8 : -1, y + 2 < height ? i + width * 8 : -1]) {
      if (next < 0) continue;
      const d = (luma(reference,i) - luma(reference,next)) - (luma(candidate,i) - luma(candidate,next));
      edges += d * d;
      edgeCount++;
    }
  }
  return color / Math.max(1,count) + .55 * edges / Math.max(1,edgeCount);
}

// Maximize quality for a fixed resolution and codec with a bounded search.
// Browser encoders are not guaranteed monotone, so retain the best tested fit.
export async function fitQuality(encode, budget, {high=.97,low=.34,steps=5}={}) {
  const top = await encode(high);
  if (!top) return null; // unsupported output format
  if (top.size <= budget) return top;
  let best = await encode(low);
  if (!best || best.size > budget) return null;
  let lo = low, hi = high;
  for (let i = 0; i < steps; i++) {
    const mid = (lo + hi) / 2;
    const blob = await encode(mid);
    if (!blob) break;
    if (blob.size <= budget) { best = blob; lo = mid; }
    else hi = mid;
  }
  return best;
}

// White-backed grayscale keeps smooth luminance instead of spending scarce
// paper bytes on high-frequency dithering or color information.
export function grayscale(data) {
  for(let i=0;i<data.length;i+=4){
    const a=data[i+3]/255;
    const y=Math.round((.299*data[i]+.587*data[i+1]+.114*data[i+2])*a+255*(1-a));
    data[i]=data[i+1]=data[i+2]=y;data[i+3]=255;
  }
  return data;
}

export function printPhotoSizes(width,height) {
  const longest=Math.max(width,height);
  if(!Number.isFinite(longest)||width<1||height<1)throw new Error("Invalid image dimensions.");
  const max=Math.min(longest,1024);
  return [...new Set([max,800,640,512,400,320,240,160,96,64,32].filter(n=>n<=max))]
    .map(n=>[Math.max(1,Math.round(width*n/longest)),Math.max(1,Math.round(height*n/longest))]);
}
