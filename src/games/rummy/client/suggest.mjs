import {DECK,rank,valid} from '../core/engine.mjs';
import {allMelds,plans} from '../core/solver.mjs';
import {PAIRS,riskModel} from '../ai/features.mjs';
import {evaluatedDraw} from '../ai/ai.mjs';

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
const compare=(a,b)=>a.left.length-b.left.length||b.cards.length-a.cards.length||a.ops.length-b.ops.length||b.quality-a.quality||points(b.discard)-points(a.discard)||(a.discard??-1)-(b.discard??-1);
// Only public information from the projection. Older discarded cards and
// opponents' cards are not known with certainty; do not claim exact odds.
export function publicObservation(state,hand=state.hand,melds=state.melds){
 return {me:state.you,hand:[...hand],counts:state.players.map((p,i)=>i===state.you?hand.length:p.count),stock:state.stock,pile:state.discard==null?[]:[state.discard],melds,known:state.players.map(()=>[]),turn:state.turn,phase:state.phase,taken:state.taken,moves:state.rev??0};
}
export function drawAdvice(state){
 if(!state||state.you!==state.turn||state.phase!=='draw'||state.stalled||state.winner!==null)return null;
 if(!state.canDrawStock)return state.discard==null?null:'pile';
 if(state.discard==null||!state.stock)return 'stock'; // legacy stock fallback
 return evaluatedDraw(publicObservation(state),'balanced');
}
function unknownCards(hand,melds,discard=null){const blocked=new Set([...hand,...melds.flatMap(m=>m.cards),discard]);return DECK.filter(c=>!blocked.has(c));}
function outs(hand,unknown){const owned=new Set(hand);return unknown.filter(c=>PAIRS[c].some(([a,b])=>owned.has(a)&&owned.has(b))).length;}
export function inspectCard(card,hand,melds,discard=null){
 if(!hand.includes(card))return null;
 const owned=new Set(hand),unknown=unknownCards(hand,melds,discard);
 return {melds:allMelds(hand).filter(m=>m.cards.includes(card)).length,targets:melds.filter(m=>valid([...m.cards,card])).length,outs:unknown.filter(c=>PAIRS[c].some(([a,b])=>(a===card&&owned.has(b))||(b===card&&owned.has(a)))).length};
}

// Use the same public-information enumeration as the bot, but rank by hand
// reduction, not AI strategy. Collapse plans that differ only in discard or
// meld order. Keep passive hints from ALL legal plans, not just the top few.
export function analyzeHand(hand,melds,taken=null,observation=null){
 const choices=new Map(),meldCards=new Set(),layCards=new Set(),targets=new Set();
 const unknown=unknownCards(hand,melds,observation?.pile.at(-1)),risk=observation?riskModel(observation):null;
 const qualityCache=new Map();
 for(const p of plans([...hand].sort((a,b)=>a-b),melds,taken)){
  for(const op of p.ops){
   if(op.type==='lay'&&op.index<melds.length){layCards.add(op.card);targets.add(op.index);}
   else for(const c of opCards(op))meldCards.add(c);
  }
  const cards=p.ops.flatMap(opCards).sort((a,b)=>a-b);
  // For equal-size batches, preserve promising pairs and avoid feeding the
  // next player when the public table makes a discard immediately useful.
  const leftKey=[...p.left].sort((a,b)=>a-b).join(',');
  if(!qualityCache.has(leftKey))qualityCache.set(leftKey,outs(p.left,unknown));
  const danger=p.discard===null?0:p.table.some(m=>valid([...m.cards,p.discard]))?1:risk?.[p.discard]??0;
  const quality=p.left.length?.2*qualityCache.get(leftKey)-.7*danger:0;
  const option={ops:p.ops,cards,discard:p.discard,left:p.left,quality};
  // A public meld's index is meaningful; newly created melds can be reordered.
  const normalized=p.table.map(m=>[...m.cards].sort((a,b)=>a-b).join(','));
  const key=JSON.stringify([normalized.slice(0,melds.length),normalized.slice(melds.length).sort(),cards,...(!cards.length?[p.discard]:[])]);
  const old=choices.get(key);if(!old||compare(option,old)<0)choices.set(key,option);
 }
 const ranked=[...choices.values()].sort(compare),top=ranked.slice(0,12);
 const fallback=ranked.find(c=>!c.ops.length);if(fallback&&!top.some(c=>!c.ops.length))top[top.length-1]=fallback;
 return {choices:top,meldCards,layCards,targets};
}
