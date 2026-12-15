import {rank,valid} from '../core/engine.mjs';
import {plans} from '../ai/legacy.mjs';

// A selection is unordered. Grow a valid run at either end (or fill a set)
// using existing single-card lay operations; no new wire action is needed.
export function layoffOps(meld,selection,index){
 if(!selection.length||!valid([...meld.cards,...selection]))return null;
 const cards=[...meld.cards],remaining=[...selection].sort((a,b)=>a-b),ops=[];
 while(remaining.length){
  const i=remaining.findIndex(c=>valid([...cards,c]));
  if(i<0)return null;
  const [card]=remaining.splice(i,1);cards.push(card);ops.push({type:'lay',index,card});
 }
 return ops;
}
export const opCards=op=>op.type==='meld'?op.cards:[op.card];
// Staging must not leave the only remaining card illegal to discard unless
// it can still be laid off. The player can then stage that final card.
export function canComplete(hand,melds,taken){
 return !hand.length||hand.some(c=>c!==taken)||melds.some(m=>valid([...m.cards,hand[0]]));
}
const points=c=>c===null?0:Math.min(rank(c),10);
const compare=(a,b)=>a.left.length-b.left.length||b.cards.length-a.cards.length||a.ops.length-b.ops.length||points(b.discard)-points(a.discard)||(a.discard??-1)-(b.discard??-1);

// Use the same public-information enumeration as the bot, but rank by hand
// reduction, not AI strategy. Collapse plans that differ only in discard or
// meld order. Keep passive hints from ALL legal plans, not just the top few.
export function analyzeHand(hand,melds,taken=null){
 const choices=new Map(),meldCards=new Set(),layCards=new Set(),targets=new Set();
 for(const p of plans([...hand].sort((a,b)=>a-b),melds,taken)){
  if(!p.ops.length)continue;
  for(const op of p.ops){
   if(op.type==='lay'&&op.index<melds.length){layCards.add(op.card);targets.add(op.index);}
   else for(const c of opCards(op))meldCards.add(c);
  }
  const cards=p.ops.flatMap(opCards).sort((a,b)=>a-b);
  const option={ops:p.ops,cards,discard:p.discard,left:p.left};
  // A public meld's index is meaningful; newly created melds can be reordered.
  const normalized=p.table.map(m=>[...m.cards].sort((a,b)=>a-b).join(','));
  const key=JSON.stringify([normalized.slice(0,melds.length),normalized.slice(melds.length).sort(),cards]);
  const old=choices.get(key);if(!old||compare(option,old)<0)choices.set(key,option);
 }
 return {choices:[...choices.values()].sort(compare).slice(0,12),meldCards,layCards,targets};
}
