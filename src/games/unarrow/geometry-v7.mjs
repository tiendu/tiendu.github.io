// U7 search primitives, frozen on release.
import { N,A,D,xy } from './geometry-v6.mjs';
import {turns} from './puzzle.mjs';
export {N,A,measure,profile,violations,graph} from './geometry-v6.mjs';
const near=Array.from({length:A},(_,i)=>D.map(([x,y])=>{let a=i%N+x,b=(i/N|0)+y;return a>=0&&a<N&&b>=0&&b<N?b*N+a:-1}).filter(x=>x>=0));
function rng(seed){let x=seed|0;return()=>{x=x+0x6D2B79F5|0;let t=Math.imul(x^x>>>15,x|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296}}
const pick=(a,r)=>a[r()*a.length|0];
function hamilton(r){let p=Array.from({length:A},(_,i)=>{let y=i/N|0,x=i%N;return y*N+(y%2?N-1-x:x)});for(let k=0;k<Math.round(A*5.5);k++){if(r()<.5)p.reverse();const j=p.indexOf(pick(near[p[0]],r));if(j>1)p=p.slice(0,j).reverse().concat(p.slice(j));}return p;}
function orient(paths,r){const occ=new Int16Array(A).fill(-1);paths.forEach((p,i)=>p.forEach(v=>occ[v]=i));const n=paths.length,alive=new Uint8Array(n).fill(1),deps=paths.map(p=>[0,1].map(flip=>{let h=flip?p[0]:p.at(-1),pr=flip?p[1]:p.at(-2),x=h%N,y=h/N|0,dx=x-pr%N,dy=y-(pr/N|0),out=new Set();for(let a=x+dx,b=y+dy;a>=0&&a<N&&b>=0&&b<N;a+=dx,b+=dy){let id=occ[b*N+a];if(id>=0)out.add(id);}return [...out];}));let res=[];for(let k=0;k<n;k++){let opts=[];for(let i=0;i<n;i++)if(alive[i])for(let f=0;f<2;f++)if(deps[i][f].every(j=>!alive[j]))opts.push([i,f]);if(!opts.length)return null;let [id,flip]=pick(opts,r),p=paths[id];if(flip)p=p.slice().reverse();let cells=p.map(xy);res.push({id,cells,direction:cells.at(-1).map((v,j)=>v-cells.at(-2)[j])});alive[id]=0;}return res.sort((a,b)=>a.id-b.id);}
function modify(paths,r){let p=paths.map(a=>a.slice());let i=r()*p.length|0,a=p[i];if(r()<.5)a.reverse();let end=a.at(-1),opts=[];for(let j=0;j<p.length;j++)if(j!==i){let b=p[j];for(let k=0;k<b.length;k++)if(near[end].includes(b[k])){if(k>=2)opts.push([j,k,false]);if(b.length-k-1>=2)opts.push([j,k,true]);if(k===0||k===b.length-1)opts.push([j,k,null]);}}if(!opts.length)return null;let [j,k,rev]=pick(opts,r),b=p[j];if(rev===null){if(k!==0)b.reverse();let c=a.concat(b),cut=2+(r()*(c.length-3)|0);p[i]=c.slice(0,cut);p[j]=c.slice(cut);}else{p[i]=a.concat(rev?b.slice(0,k+1).reverse():b.slice(k));p[j]=rev?b.slice(k+1):b.slice(0,k);}if([p[i],p[j]].some(v=>v.length<4||v.length>N*3||turns(v.map(xy))>Math.round(N*1.5)))return null;return p;}

export {rng,pick,orient,modify,hamilton};
