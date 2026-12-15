import {rank,suit,valid} from '../core/engine.mjs';
const ordered=cards=>[...cards].sort((a,b)=>rank(a)-rank(b)||suit(a)-suit(b));
export function suggestions(hand){
 const choices=[];
 for(let mask=1;mask<2**hand.length;mask++){
  const cards=hand.filter((_,i)=>mask&(1<<i));
  if(valid(cards))choices.push(ordered(cards));
 }
 return choices.sort((a,b)=>b.length-a.length||a.join(',').localeCompare(b.join(',')));
}
// Exact disjoint partition. Complete sets/runs dominate potential pairs; pairs
// with adjacent ranks or a single gap are suggestions, never legal melds.
export function arrange(hand,mode='smart'){
 if(mode==='rank')return [{cards:ordered(hand),kind:''}];
 if(mode==='suit')return [{cards:[...hand].sort((a,b)=>a-b),kind:''}];
 const cards=ordered(hand),n=cards.length,groups=[];
 for(let mask=1;mask<2**n;mask++){
  const a=cards.filter((_,i)=>mask&(1<<i));
  if(valid(a))groups.push({mask,cards:a,kind:'meld',score:100*a.length});
  else if(a.length===2&&(rank(a[0])===rank(a[1])||(suit(a[0])===suit(a[1])&&rank(a[1])-rank(a[0])<=2)))groups.push({mask,cards:a,kind:'pair',score:rank(a[0])===rank(a[1])?5:rank(a[1])-rank(a[0])===1?4:2});
 }
 const memo=new Map([[0,{score:0,groups:[]}]]);
 function solve(mask){if(memo.has(mask))return memo.get(mask);const bit=mask&-mask;let best=solve(mask^bit);for(const g of groups){if(!(g.mask&bit)||(mask&g.mask)!==g.mask)continue;const rest=solve(mask^g.mask),score=g.score+rest.score;if(score>best.score)best={score,groups:[g,...rest.groups]};}memo.set(mask,best);return best;}
 const picked=solve((1<<n)-1).groups.sort((a,b)=>Number(b.kind==='meld')-Number(a.kind==='meld')||b.cards.length-a.cards.length);
 const used=new Set(picked.flatMap(g=>g.cards)),rest=cards.filter(c=>!used.has(c));
 return [...picked,...(rest.length?[{cards:rest,kind:''}]:[])];
}
