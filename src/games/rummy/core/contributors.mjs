// Attribution belongs to the authoritative table, not to the AI/engine.
// Older rooms know only the most recent eight moves. Never guess the actor
// of an older card from its meld owner: it may have been laid off by anyone.
export const cardsPlayed=move=>move?.ops?.flatMap(op=>op.type==='meld'?op.cards:[op.card])??[];
export function publicContributors(melds,history,stored,seatCount){
 const publicCards=new Set(melds.flatMap(m=>m.cards)),out={};
 const add=(card,seat)=>{if(publicCards.has(card)&&Number.isInteger(seat)&&seat>=0&&seat<seatCount)out[card]=seat;};
 for(const [card,seat] of Object.entries(stored??{}))add(Number(card),seat);
 for(const move of [...(history??[])].reverse())for(const card of cardsPlayed(move))add(card,move.player);
 return out;
}
