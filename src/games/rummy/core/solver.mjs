// Shared legal meld enumeration and turn plans. No AI policy or hidden state.
import {rank,suit,valid} from './engine.mjs';
export function allMelds(h){
 const out=[],groups=Array.from({length:14},()=>[]),suits=Array.from({length:4},()=>[]);
 for(let i=0;i<h.length;i++){groups[rank(h[i])].push(i);suits[suit(h[i])].push(i);}
 const push=ids=>out.push({mask:ids.reduce((m,i)=>m|(1<<i),0),cards:ids.map(i=>h[i])});
 for(const g of groups){if(g.length===3)push(g);if(g.length===4){push(g);for(let i=0;i<4;i++)push(g.filter((_,j)=>i!==j));}}
 for(const g of suits){g.sort((a,b)=>rank(h[a])-rank(h[b]));for(let i=0;i<g.length;i++)for(let j=i+1;j<g.length;j++){if(rank(h[g[j]])!==rank(h[g[j-1]])+1)break;if(j-i>=2)push(g.slice(i,j+1));}}
 return out.sort((a,b)=>a.mask-b.mask);
}
export function exact(h){const melds=allMelds(h),memo=new Map();function dp(mask){if(memo.has(mask))return memo.get(mask);let best=0;for(const m of melds)if((mask&m.mask)===m.mask)best=Math.max(best,m.cards.length+dp(mask^m.mask));memo.set(mask,best);return best;}return dp((1<<h.length)-1);}
const adds=(cards,c)=>valid([...cards,c]);
// Enumerate all reachable meld/layoff combinations (including intentionally holding sets).
export function plans(h,table,taken=null){const out=[],seen=new Set(),melds=allMelds(h);function walk(mask,t,ops){const key=mask+'|'+t.map(m=>[...m.cards].sort((a,b)=>a-b).join(',')).join(';');if(seen.has(key))return;seen.add(key);const left=h.filter((_,i)=>mask&(1<<i));if(!left.length)out.push({ops,discard:null,left:[],table:t});for(const c of left)if(c!==taken)out.push({ops,discard:c,left:left.filter(x=>x!==c),table:t});for(const m of melds)if((mask&m.mask)===m.mask)walk(mask^m.mask,[...t,{cards:m.cards}], [...ops,{type:'meld',cards:m.cards}]);for(let i=0;i<h.length;i++)if(mask&(1<<i))for(let j=0;j<t.length;j++)if(adds(t[j].cards,h[i])){const nt=t.map((m,k)=>k===j?{cards:[...m.cards,h[i]]}:m);walk(mask^(1<<i),nt,[...ops,{type:'lay',index:j,card:h[i]}]);}}walk((1<<h.length)-1,table,[]);return out;}
