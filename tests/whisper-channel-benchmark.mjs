// Deterministic synthetic channel, not a hardware reliability estimate.
import {RATE,PROFILES,encode,decode} from '../public/whisper/modem.mjs';
const channels={
  clean:{gain:.1,noise:0,taps:[]},
  weak:{gain:.008,noise:.001,hum:.06,taps:[]},
  shortEcho:{gain:.06,noise:.002,taps:[[133,.5],[251,-.25]]},
  longEcho:{gain:.06,noise:.002,taps:[[240,.65],[480,.4],[753,-.2]]},
  strongEcho:{gain:.035,noise:.003,taps:[[125,.9],[237,-.65],[419,.45],[752,-.3]]},
};
const payload=Uint8Array.from({length:256},(_,i)=>(i*73+19)&255),trials=5;
const rows=[];
for(const profile of Object.keys(PROFILES)){
  const x=encode(payload,profile),row={profile,seconds:(x.length/RATE).toFixed(3)};
  for(const [name,c] of Object.entries(channels)){
    let success=0;
    for(let j=0;j<trials;j++){
      let seed=42+j;
      const y=Float32Array.from({length:x.length+RATE/10},(_,i)=>{
        seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        return c.gain*((x[i]||0)+c.taps.reduce((v,[delay,gain])=>v+(x[i-delay]||0)*gain,0))+(c.hum||0)*Math.sin(2*Math.PI*180*i/RATE)+c.noise*(2*seed/4294967296-1);
      });
      try{const r=decode(y);if(r.payload.length===payload.length&&r.payload.every((v,i)=>v===payload[i]))success++;}catch{}
    }
    row[name]=`${success}/${trials}`;
  }
  rows.push(row);
}
console.table(rows);
