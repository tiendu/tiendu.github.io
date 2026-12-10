// Exact reachable-state DAG audit. BigInt masks work beyond 32 arrows.
export class StateLimitError extends Error { constructor(cap){super(`State cap ${cap}`);this.name='StateLimitError';} }
function model(arrows,geo){
  const {N,A,graph}=geo,n=arrows.length,{deps,nearby}=graph(arrows,N);
  const bits=arrows.map((_,i)=>1n<<BigInt(i)),mask=(1n<<BigInt(n))-1n;
  const dm=deps.map(ds=>ds.reduce((m,i)=>m|bits[i],0n)),lens=arrows.map(a=>a.cells.length);
  const occ=new Int16Array(A).fill(-1),edges=[];
  arrows.forEach(a=>a.cells.forEach(([x,y])=>occ[y*N+x]=a.id));
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){
    const i=occ[y*N+x];
    for(const [dx,dy] of [[1,0],[0,1]]){
      if(x+dx>=N||y+dy>=N)continue;
      const j=occ[(y+dy)*N+x+dx];if(i>=0&&j>=0&&i!==j)edges.push(bits[i]|bits[j]);
    }
  }
  const valid=m=>bits.flatMap((b,i)=>(m&b)&&!(m&dm[i])?[i]:[]);
  return {n,bits,mask,valid,lens,edges,nearby,A};
}
export function exact(arrows,geo,cap=200000){
  const {n,bits,mask,valid,lens,edges,nearby,A}=model(arrows,geo);
  const q1=Math.floor(n/4),q2=Math.floor(n/2),q3=Math.floor(n*.75);
  let states=new Map([[mask,1]]),total=0,maxShock=0,maxEarlyShock=0,shock3=0,shock4=0,midSearch=0,midLocal=0,midCount=0;
  const stages=[];
  for(let k=0;k<=n;k++){
    total+=states.size;if(total>cap)throw new StateLimitError(cap);
    let next=new Map(),min=Infinity,mean=0,contactMean=0,contactMin=Infinity,choices=0;
    for(const [m,p] of states){
      let left=0,contacts=0;for(let i=0;i<n;i++)if(m&bits[i])left+=lens[i];
      for(const e of edges)if((m&e)===e)contacts++;
      min=Math.min(min,left);mean+=p*left;contactMin=Math.min(contactMin,contacts);contactMean+=p*contacts;
      if(k===n)continue;
      const f=valid(m);if(!f.length)throw Error('Deadlock in state audit');choices+=p*f.length;
      for(const i of f){
        const nm=m^bits[i],s=valid(nm).length-f.length+1,w=p/f.length;
        maxShock=Math.max(maxShock,s);if(k<q3)maxEarlyShock=Math.max(maxEarlyShock,s);
        shock3+=w*(s>=3);shock4+=w*(s>=4);
        if(k>=q1&&k<q3){midSearch+=w*(n-k)/f.length;midLocal+=w*nearby[i].some(j=>f.includes(j));midCount+=w;}
        next.set(nm,(next.get(nm)||0)+w);
        // Bound the next frontier too, not just the already visited states.
        if(total+next.size>cap)throw new StateLimitError(cap);
      }
    }
    stages.push({k,states:states.size,min:min/A,mean:mean/A,contactMean:contactMean/(edges.length||1),contactMin:contactMin/(edges.length||1),choices});states=next;
  }
  return {maxShock,maxEarlyShock,shock3:shock3/n,shock4:shock4/n,midSearch:midSearch/midCount,midLocal:midLocal/midCount,w1:stages[q1].min,w2:stages[q2].min,contact:stages[q2].contactMean,states:total,stages};
}
// Fast sampled search surrogate; never used for final admission.
export function sample(arrows,geo,r,samples){
  const {n,bits,mask,valid,lens,edges,A}=model(arrows,geo);
  const q1=Math.floor(n/4),q2=Math.floor(n/2);let w1=1,w2=1,contact=0,maxShock=0;
  for(let k=0;k<samples;k++){
    let m=mask,left=A;
    for(let j=0;j<n;j++){
      const f=valid(m),i=f[r()*f.length|0];m^=bits[i];left-=lens[i];
      maxShock=Math.max(maxShock,valid(m).length-f.length+1);
      if(j+1===q1)w1=Math.min(w1,left/A);
      if(j+1===q2){w2=Math.min(w2,left/A);contact+=edges.filter(e=>(m&e)===e).length/(edges.length||1)/samples;}
    }
  }
  return {w1,w2,contact,maxShock};
}
