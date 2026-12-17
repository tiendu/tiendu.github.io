// UI-only transitions. Never delay authoritative messages or expose a stock draw.
import {card} from '../../shared/cards/render.mjs';
import {newCompletedTurn} from './awareness.mjs';
const rect=e=>e?.getBoundingClientRect();
const visible=r=>r&&r.width>0&&r.height>0;
const intersects=(a,b)=>visible(a)&&visible(b)&&a.bottom>b.top&&a.top<b.bottom&&a.right>b.left&&a.left<b.right;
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
// Fixed-position clones can travel across the scrollable public meld area.
// They are purely decorative, never interactive, and always removed on finish.
function fly(root,tile,from,to,delay=0,destination=null){
 if(!visible(from)||!visible(to)||!tile.animate)return;
 const width=Math.min(48,to.width),height=Math.min(42,to.height),x=to.left+(to.width-width)/2,y=to.top+(to.height-height)/2;
 const dx=from.left+from.width/2-x-width/2,dy=from.top+from.height/2-y-height/2;
 if(Math.abs(dx)+Math.abs(dy)<3)return;
 tile.classList.add('ru-flight');tile.removeAttribute('data-table-card');tile.removeAttribute('data-ru-card');tile.removeAttribute('aria-label');tile.setAttribute('aria-hidden','true');
 tile.style.cssText+=`;left:${x}px;top:${y}px;width:${width}px;height:${height}px;`;
 root.append(tile);
 try{
  const animation=tile.animate([{transform:`translate(${dx}px,${dy}px)`,opacity:.65},{transform:'none',opacity:1}],{duration:220,delay,fill:'backwards',easing:'cubic-bezier(.2,.8,.2,1)'});
  if(destination)destination.animate([{opacity:0},{opacity:0},{opacity:1}],{duration:220,delay,fill:'backwards'});
  animation.onfinish=animation.oncancel=()=>tile.remove();
 }catch{tile.remove();}
}
export function animateChange(root,before,previous,next){
 for(const ghost of root.querySelectorAll('.ru-flight'))ghost.remove();
 if(!next||!previous||root.classList.contains('no-motion')||matchMedia('(prefers-reduced-motion: reduce)').matches||globalThis.document?.hidden)return;
 const changed=next.rev>previous.rev,completed=newCompletedTurn(previous,next),last=completed?next.history[0]:null;
 if(next.turnNumber===0&&previous.turnNumber>0)return;
 const actor=last?before.seats.get(last.player):null;
 const newMelds=new Set(last?.ops.flatMap(o=>o.type==='meld'?o.cards:[o.card])??[]);
 const meldViewport=rect(root.querySelector('[data-melds]'));
 let i=0;
 // Public draws by other seats use a face-down tile for stock, and the known
 // discard for pile draws. A bot can complete both phases in one update.
 const otherDraw=(player,source,c,origin)=>{
  if(player===next.you||!source)return;
  const to=rect(root.querySelector(`[data-seat-index="${player}"]`));
  fly(root,card(source==='stock'?null:c),origin,to);
 };
 if(last&&previous.turn===last.player&&previous.phase==='draw')otherDraw(last.player,last.draw,last.took,last.draw==='stock'?before.stock:before.discard);
 const drew=changed&&next.phase==='play'&&next.source?.player===next.turn&&(previous.phase==='draw'||previous.turn!==next.turn||completed);
 if(drew){const source=next.source;otherDraw(source.player,source.source,source.card,source.source==='stock'?before.stock:last?.discard===source.card?before.cards.get(source.card)??actor??before.discard:before.discard);}
 for(const e of root.querySelectorAll('[data-ru-card], [data-table-card]')){
  const c=Number(e.dataset.ruCard??e.dataset.tableCard),old=before.cards.get(c),isHand=e.hasAttribute('data-ru-card');
  if(isHand){
   if(old)move(e,old);
   else if(drew&&next.you===next.turn){const from=next.source.source==='stock'?before.stock:next.source.card===c?(last?.discard===c?before.cards.get(c)??actor??before.discard:previous.discard===c?before.discard:null):null;move(e,from,i++*20);}
  }else if(last&&newMelds.has(c)&&!old&&intersects(rect(e),meldViewport))fly(root,card(c),actor,rect(e),Math.min(120,i++*22),e);
  else if(!changed&&old)move(e,old); // Local staging/undo only, not table scrolling.
  else if(last&&newMelds.has(c)&&old&&intersects(rect(e),meldViewport))move(e,old);
 }
 if(last&&last.discard!==null&&next.discard===last.discard){const e=root.querySelector('[data-discard] .playing-card');if(e)fly(root,card(last.discard),before.cards.get(last.discard)??actor,rect(e),Math.min(120,i*22),e);}
}
