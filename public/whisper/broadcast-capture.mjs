// Repair tiny render-frame discontinuities without resetting an entire decoder.
// Missing samples are represented by zeros, NOT reconstructed; large gaps retain
// the base transport's hard reset. Duplicate/overlapping positions are trimmed.
export function repairCaptureChunk(data,expected,rate){
 const {samples,startFrame}=data;
 if(!(samples instanceof Float32Array)||!Number.isSafeInteger(startFrame)||!Number.isSafeInteger(expected)||!Number.isFinite(rate))return {data};
 const gap=startFrame-expected,limit=Math.min(256,Math.floor(rate*.006));
 if(!gap||Math.abs(gap)>limit)return {data};
 if(gap>0){const out=new Float32Array(gap+samples.length);out.set(samples,gap);return {data:{...data,samples:out,startFrame:expected},gap,action:'zero-fill'};}
 if(-gap>=samples.length)return {data:null,gap,action:'drop-overlap'};
 return {data:{...data,samples:samples.subarray(-gap),startFrame:expected},gap,action:'trim-overlap'};
}
