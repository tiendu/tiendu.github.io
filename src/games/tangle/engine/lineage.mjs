// Research-only trajectory objective, not a difficulty classifier.
export const checkpoints=[6,12,18,28,42];
export const bands=[[0,.65],[.65,1.3],[1.3,1.7],[1.7,Infinity]];
export function profile(metrics){if(metrics.length!==5||metrics.some((x,i)=>x.n!==checkpoints[i]||!Number.isFinite(x.absolute)))throw Error('bad trajectory');const costs=metrics.slice(1).map((x,i)=>{const [lo,hi]=bands[i];return Math.max(0,lo-x.absolute,x.absolute-hi);});const hits=metrics.slice(1).map((x,i)=>x.absolute>=bands[i][0]&& (i===3||x.absolute<bands[i][1]));return {absolute:metrics.map(x=>x.absolute),increments:metrics.slice(1).map((x,i)=>x.absolute-metrics[i].absolute),costs,hits,yield:hits.filter(Boolean).length,loss:costs.reduce((s,v)=>s+v,0),downsteps:metrics.slice(1).filter((x,i)=>x.absolute<metrics[i].absolute).length};}
export function objective(p,finalMerit,mode){if(mode==='final')return finalMerit;if(mode==='family')return finalMerit-.9*p.costs.slice(0,3).reduce((s,v)=>s+v,0)+.12*p.hits.slice(0,3).filter(Boolean).length;throw Error('unknown mode');}
export function prefixKey(paths,n){return JSON.stringify(paths.slice(0,n));}
export function evaluateLineage(paths,measure,cache,seed,reps){return checkpoints.map(n=>{const key=JSON.stringify([seed,reps,prefixKey(paths,n)]);if(!cache.has(key))cache.set(key,{n,...measure(paths.slice(0,n),seed,reps)});return cache.get(key);});}
