import {rank,suit} from '../core/engine.mjs';
import {allMelds} from '../core/solver.mjs';
const ordered=cards=>[...cards].sort((a,b)=>rank(a)-rank(b)||suit(a)-suit(b));
export function suggestions(hand){
 return allMelds(hand).map(m=>ordered(m.cards)).sort((a,b)=>b.length-a.length||a.join(',').localeCompare(b.join(',')));
}
// Exact disjoint partition. Complete sets/runs dominate potential pairs; pairs
// with adjacent ranks or a single gap are suggestions, never legal melds.
export function arrange(hand,mode='smart'){
 if(mode==='rank')return [{cards:ordered(hand),kind:''}];
 if(mode==='suit')return [{cards:[...hand].sort((a,b)=>a-b),kind:''}];
 const cards=ordered(hand),n=cards.length,groups=allMelds(cards).map(m=>({...m,kind:'meld',score:100*m.cards.length}));
 for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
  const a=cards[i],b=cards[j],gap=rank(b)-rank(a);
  if(rank(a)===rank(b)||(suit(a)===suit(b)&&gap<=2))groups.push({mask:(1<<i)|(1<<j),cards:[a,b],kind:'pair',score:gap===0?5:gap===1?4:2});
 }
 const memo=new Map([[0,{score:0,groups:[]}]]);
 function solve(mask){if(memo.has(mask))return memo.get(mask);const bit=mask&-mask;let best=solve(mask^bit);for(const g of groups){if(!(g.mask&bit)||(mask&g.mask)!==g.mask)continue;const rest=solve(mask^g.mask),score=g.score+rest.score;if(score>best.score)best={score,groups:[g,...rest.groups]};}memo.set(mask,best);return best;}
 const picked=solve((1<<n)-1).groups.sort((a,b)=>Number(b.kind==='meld')-Number(a.kind==='meld')||b.cards.length-a.cards.length);
 const used=new Set(picked.flatMap(g=>g.cards)),rest=cards.filter(c=>!used.has(c));
 return [...picked,...(rest.length?[{cards:rest,kind:''}]:[])];
}
