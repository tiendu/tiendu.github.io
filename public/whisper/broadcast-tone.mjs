// Per-tone peak/median contrast, not a calibrated SNR measurement.
// 20 ms Hann windows over a candidate; exact frequencies, no audible fallback.
export function toneContrast(x,rate){
 const n=Math.round(rate*.02),hop=n,frequencies=[18000,18250,18500,18750],win=Float64Array.from({length:n},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/(n-1))),norm=win.reduce((a,b)=>a+b,0);
 return frequencies.map(hz=>{const a=win.map((w,i)=>w*Math.cos(2*Math.PI*hz*i/rate)),b=win.map((w,i)=>w*Math.sin(2*Math.PI*hz*i/rate)),powers=[];
  for(let k=0;k+n<=x.length;k+=hop){let u=0,v=0;for(let j=0;j<n;j++){u+=x[k+j]*a[j];v+=x[k+j]*b[j];}powers.push(2*(u*u+v*v)/(norm*norm));}
  powers.sort((a,b)=>a-b);const db=v=>Math.round(10*Math.log10(Math.max(1e-20,v??0))*10)/10,peakDbfs=db(powers[Math.floor((powers.length-1)*.95)]),baselineDbfs=db(powers[Math.floor((powers.length-1)*.25)]);return {hz,peakDbfs,baselineDbfs,contrastDb:Math.round((peakDbfs-baselineDbfs)*10)/10};
 });
}
