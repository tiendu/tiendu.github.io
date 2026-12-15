export const STALEMATE_ROUNDS=3;
export const DECK = Array.from({length:52},(_,i)=>i);
export const rank = c => c%13+1;
export const suit = c => Math.floor(c/13);
export function rng(seed){let s=seed>>>0;return ()=>{s=(s+0x6D2B79F5)>>>0;let t=s;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};}
export function shuffle(a,random){a=[...a];for(let i=a.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
export function valid(cards){if(cards.length<3||new Set(cards).size!==cards.length||cards.some(c=>!Number.isInteger(c)||c<0||c>=52))return false;const r=cards.map(rank).sort((a,b)=>a-b);return (cards.length<=4&&r.every(x=>x===r[0]))||(cards.every(c=>suit(c)===suit(cards[0]))&&r.every((x,i)=>x===r[0]+i));}
export function create(n,random){if(!Number.isInteger(n)||n<2||n>6)throw Error('seats');const stock=shuffle(DECK,random),hands=Array.from({length:n},()=>stock.splice(0,n<=4?7:6));return {hands,stock,pile:[stock.pop()],melds:[],known:hands.map(()=>[]),turn:0,phase:'draw',taken:null,winner:null,moves:0,recycles:0,forcedNoProgress:0,stallReason:null,stalled:false};}
export function observation(g,p){return {me:p,hand:[...g.hands[p]],counts:g.hands.map(h=>h.length),stock:g.stock.length,pile:[...g.pile],melds:g.melds.map(m=>({owner:m.owner,cards:[...m.cards]})),known:g.known.map(a=>[...a]),turn:g.turn,phase:g.phase,taken:g.taken,moves:g.moves,forcedNoProgress:g.forcedNoProgress??0};}
// Refill only from older discards; the visible top card stays available.
export function recycleStock(g,random){
 if(g.stock.length||g.pile.length<2)return false;
 g.stock=shuffle(g.pile.splice(0,g.pile.length-1),random);
 g.recycles=(g.recycles??0)+1;
 return true;
}
export function draw(g,p,source,random){if(g.winner!==null||g.stalled||g.turn!==p||g.phase!=='draw')throw Error('draw phase');let c;if(source==='pile'&&g.pile.length){c=g.pile.pop();g.known[p].push(c);g.taken=c;}else if(source==='stock'){if(!g.stock.length&&!recycleStock(g,random))throw Error('empty stock');c=g.stock.pop();g.taken=null;}else throw Error('draw source');g.hands[p].push(c);g.phase='play';return c;}
export function apply(g,p,plan,random=Math.random){if(g.winner!==null||g.stalled||g.turn!==p||g.phase!=='play')throw Error('play phase');// A forced draw consumes the only discard, leaving both piles empty.
const forced=g.taken!==null&&!g.stock.length&&!g.pile.length;
const previousCount=g.hands[p].length-1;
const h=[...g.hands[p]],melds=g.melds.map(m=>({owner:m.owner,cards:[...m.cards]})),known=[...g.known[p]];const remove=c=>{const i=h.indexOf(c);if(i<0)throw Error('card not owned');h.splice(i,1);const k=known.indexOf(c);if(k>=0)known.splice(k,1);};for(const op of plan.ops){if(op.type==='meld'){if(!valid(op.cards))throw Error('invalid meld');op.cards.forEach(remove);melds.push({owner:p,cards:[...op.cards]});}else if(op.type==='lay'){const m=melds[op.index];if(!m||!valid([...m.cards,op.card]))throw Error('invalid layoff');remove(op.card);m.cards.push(op.card);}else throw Error('invalid operation');}if(plan.discard!==null){if(plan.discard===g.taken)throw Error('cannot return picked discard');remove(plan.discard);}else if(h.length)throw Error('discard required');g.hands[p]=h;g.melds=melds;g.known[p]=known;if(plan.discard!==null)g.pile.push(plan.discard);g.moves++;g.taken=null;
// Count only consecutive completed forced turns with no reduction in hand size.
// Existing persisted tables may not have the counter yet.
g.forcedNoProgress=forced&&h.length===previousCount&&!g.stock.length&&g.pile.length===1?(g.forcedNoProgress??0)+1:0;
if(!h.length)g.winner=p;
else {
 g.turn=(p+1)%g.hands.length;g.phase='draw';
 if(!g.stock.length&&!g.pile.length)g.stallReason='no-draw';
 else if(g.forcedNoProgress>=STALEMATE_ROUNDS*g.hands.length)g.stallReason='no-progress';
 else if(g.moves>=240)g.stallReason='turn-limit';
 if(g.stallReason)g.stalled=true;
 else if(recycleStock(g,random))g.forcedNoProgress=0;
}}
export function invariant(g){const all=[...g.stock,...g.pile,...g.hands.flat(),...g.melds.flatMap(m=>m.cards)];if(all.length!==52||new Set(all).size!==52||all.some(c=>!Number.isInteger(c)||c<0||c>=52)||g.melds.some(m=>!valid(m.cards))||g.known.some((a,i)=>a.some(c=>!g.hands[i].includes(c))))throw Error('invariant');}
