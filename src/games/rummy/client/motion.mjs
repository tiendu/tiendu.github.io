// UI-only transitions. Never delay authoritative messages or expose a stock draw.
const rect=e=>e?.getBoundingClientRect();
const visible=r=>r&&r.width>0&&r.height>0;
export function capture(root){
 const cards=new Map();
 for(const e of root.querySelectorAll('[data-ru-card], [data-table-card]'))cards.set(Number(e.dataset.ruCard??e.dataset.tableCard),rect(e));
 const seats=new Map([...root.querySelectorAll('[data-seat-index]')].map(e=>[Number(e.dataset.seatIndex),rect(e)]));
 return {cards,seats,stock:rect(root.querySelector('[data-stock]')),discard:rect(root.querySelector('[data-discard]'))};
}
function move(e,from,delay=0){
 const to=rect(e);if(!visible(from)||!visible(to)||!e.animate)return;
 const dx=from.left+from.width/2-to.left-to.width/2,dy=from.top+from.height/2-to.top-to.height/2;
 if(Math.abs(dx)+Math.abs(dy)<3)return;
 e.animate([{transform:`translate(${dx}px,${dy}px) scale(${Math.min(1,from.width/to.width)})`,opacity:.5},{transform:'none',opacity:1}],{duration:220,delay,easing:'cubic-bezier(.2,.8,.2,1)',fill:'backwards'});
}
export function animateChange(root,before,previous,next){
 if(!next||!previous||root.classList.contains('no-motion')||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 const changed=previous&&previous.rev!==next.rev;
 const completed=changed&&next.history?.[0]&&JSON.stringify(previous.history?.[0])!==JSON.stringify(next.history[0]);
 const last=completed?next.history[0]:null;
 const actor=last?before.seats.get(last.player):null;
 const newMelds=new Set(last?.ops.flatMap(o=>o.type==='meld'?o.cards:[o.card])??[]);
 let i=0;
 for(const e of root.querySelectorAll('[data-ru-card], [data-table-card]')){
  const c=Number(e.dataset.ruCard??e.dataset.tableCard);
  const old=before.cards.get(c);
  if(old)move(e,old);
  else if(e.hasAttribute('data-ru-card')){
   if(!changed||next.you!==next.turn||next.phase!=='play'||next.source?.player!==next.you)continue;
   const from=next.source.source==='stock'?before.stock:next.source.card===c?(last?.discard===c?before.cards.get(c)??actor:previous.discard===c?before.discard:null):null;
   move(e,from,i++*20);
  }
  else if(last&&newMelds.has(c))move(e,actor,Math.min(160,i++*30));
 }
 if(last&&last.discard!==null&&next.discard===last.discard){const e=root.querySelector('[data-discard] .playing-card');if(e)move(e,before.cards.get(last.discard)??actor,Math.min(180,i*30));}
}
