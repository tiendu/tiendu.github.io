import {cardsPlayed,publicContributors} from '../core/contributors.mjs';
// Stable seat colors for the current round, not dependent on viewer/rotation.
const COLORS=['#78c6ed','#e6b66f','#c5a8f4','#83d6bc','#f19aa9','#c9d884'];
export const seatColor=seat=>COLORS[seat]??'#81838d';
export function newCompletedTurn(previous,next){
 if(!previous||!next?.history?.length||next.rev<=previous.rev)return false;
 if(Number.isInteger(previous.turnNumber)&&Number.isInteger(next.turnNumber))return next.turnNumber>previous.turnNumber;
 return JSON.stringify(previous.history?.[0])!==JSON.stringify(next.history[0]);
}
export function moveSummary(move){
 const meld=move?.ops?.filter(o=>o.type==='meld').flatMap(o=>o.cards)??[];
 const add=move?.ops?.filter(o=>o.type==='lay').map(o=>o.card)??[];
 return {meld,add,count:meld.length+add.length,discard:move?.discard??null};
}
export function awareness(state){
 const last=state.history?.[0],recentCards=new Set(cardsPlayed(last));
 const contributors=publicContributors(state.melds,state.history,state.contributors,state.players.length);
 const latestBySeat=new Map();for(const m of state.history??[])if(!latestBySeat.has(m.player))latestBySeat.set(m.player,m);
 const affected=state.melds.flatMap((m,i)=>m.cards.some(c=>recentCards.has(c))?[i]:[]);
 return {last,recentCards,contributors,latestBySeat,affected};
}
// Follow at most one offscreen group, and only inside the table scroller.
export function revealMeld(container,e){
 if(!container||!e)return false;
 const r=container.getBoundingClientRect(),m=e.getBoundingClientRect();
 if(m.top>=r.top&&m.bottom<=r.bottom)return false;
 // If a group is taller than the viewport, align its top rather than oscillate.
 const delta=m.top<r.top||m.height>r.height?m.top-r.top:m.bottom-r.bottom;
 if(Math.abs(delta)<1)return false;
 const before=container.scrollTop;container.scrollTop+=delta;return before!==container.scrollTop;
}
