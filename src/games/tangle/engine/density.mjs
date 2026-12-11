export const BANDS=3, SECTORS=8, N=BANDS*SECTORS;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function bins(g){const R=g.rings.length;return g.nodes.map(n=>Math.min(2,Math.floor((n.ring-1)*3/R))*8+Math.floor(((n.a%(2*Math.PI)+2*Math.PI)%(2*Math.PI)+1e-9)/(Math.PI/4))%8);}
export function vacancies(paths,g){const used=new Set(paths.flat());return g.nodes.flatMap((_,i)=>used.has(i)?[]:[i]);}
// Linear angular interpolation makes boundary points equivariant under rotations/reflections.
export function membership(g){const R=g.rings.length;return g.nodes.map(n=>{const band=Math.min(2,Math.floor((n.ring-1)*3/R))*8,x=n.j*8/g.rings[n.ring-1],k=Math.floor(x),f=x-k;return [[band+k%8,1-f],[band+(k+1)%8,f]];});}
const weighted=(w,m)=>m.reduce((s,[i,f])=>s+w[i]*f,0);
const rank=(opts,r)=>opts.map(o=>({...o,key:o.s-Math.log(-Math.log(Math.max(1e-12,r())))})).sort((a,b)=>b.key-a.key)[0];
export function relocate(paths,g,gen,r,{guided=true,bs=bins(g)}={}){const used=new Set(paths.flat()),p=paths.map(x=>x.slice()),mem=membership(g),w=v=>guided?weighted(gen.weights,mem[v]):0,opts=[],max=Math.ceil(g.nodes.length/p.length*2.6);for(let i=0;i<p.length;i++)if(p[i].length<max)for(const end of [0,1])for(const v of g.near[end?p[i].at(-1):p[i][0]])if(!used.has(v))opts.push({i,end,v,s:-w(v)-(end?1:0)});if(!opts.length)return null;const a=rank(opts,r),cuts=[];for(let i=0;i<p.length;i++)if(i!==a.i&&p[i].length>3)for(const end of [0,1]){const v=end?p[i].at(-1):p[i][0];cuts.push({i,end,v,s:w(v)-(end?1:0)});}if(!cuts.length)return null;const b=rank(cuts,r);a.end?p[a.i].push(a.v):p[a.i].unshift(a.v);b.end?p[b.i].pop():p[b.i].shift();return p;}
// Symmetric Jaccard, normalized over union rather than the first board's edge count.
export function jaccard(a,b){let i=0;for(const k of a)if(b.has(k))i++;const u=a.size+b.size-i;return u?1-i/u:0;}
export function structural(a,b){return Math.min(...b.map(y=>jaccard(a[0],y)));}
