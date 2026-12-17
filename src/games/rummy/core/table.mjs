import {create,observation,draw,apply,valid,invariant,STALEMATE_ROUNDS,recycleStock} from './engine.mjs';
import {publicContributors} from './contributors.mjs';
import {results,sessionStats} from './results.mjs';
import {decide,personality} from '../ai/ai.mjs';
export const TURN_MS=30000, BOT_MS=1250;
export function startTable(humans,seats,random=Math.random,now=Date.now(),previousStats=[]){
 if(!Number.isInteger(seats)||seats<2||seats>6||humans.length<1||humans.length>seats)throw Error('Choose 2–6 seats.');
 const players=humans.map(({id,name})=>({id,name,bot:false}));
 while(players.length<seats){const i=players.length-humans.length;players.push({id:`rummy-bot-${i}`,name:['Alex','Robin','Sam','Charlie','Max'][i],bot:true,profile:personality(random)});}
 // Randomize seats (including who starts), without changing identities.
 for(let i=players.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[players[i],players[j]]=[players[j],players[i]];}
 const t={players,g:create(seats,random),rev:0,deadline:0,history:[],contributors:{},source:null,previousStats:structuredClone(previousStats)};schedule(t,now);return t;
}
export const done=t=>t.g.winner!==null||t.g.stalled;
function schedule(t,now){t.deadline=done(t)?0:now+(t.players[t.g.turn].bot?BOT_MS:TURN_MS);}
// Resolve mandatory draws before publishing a turn. Keep the raw engine draw
// primitive explicit for simulations; both local and online tables use this.
// Idempotent, including when a persisted room is loaded during a forced turn.
export function prepareTurn(t,random=Math.random){
 if(done(t)||t.g.phase!=='draw'||t.g.stock.length)return false;
 const g=t.g;
 // Normalize older saved rounds before a player or AI sees the draw choice.
 if(recycleStock(g,random)){g.forcedNoProgress=0;t.rev++;invariant(g);return true;}
 if(!g.pile.length){g.stalled=true;g.stallReason='no-draw';t.deadline=0;t.source=null;t.rev++;return true;}
 const p=g.turn,c=draw(g,p,'pile',random);
 t.source={player:p,source:'pile',card:c,recycled:false,forced:true};t.rev++;
 invariant(g);return true;
}
export function view(t,id){const i=t.players.findIndex(p=>p.id===id),g=t.g;return {players:t.players.map(({id,name,bot},j)=>({id,name,bot,count:g.hands[j].length})),you:i,hand:i<0?[]:[...g.hands[i]],stock:g.stock.length,recycles:g.recycles??0,forcedNoProgress:g.forcedNoProgress??0,forcedLimit:STALEMATE_ROUNDS*g.hands.length,stallReason:g.stallReason??null,canDrawStock:g.stock.length>0||g.pile.length>1,discard:g.pile.at(-1)??null,melds:g.melds.map(m=>({owner:m.owner,cards:[...m.cards]})),contributors:publicContributors(g.melds,t.history,t.contributors,t.players.length),turnNumber:g.moves,turn:g.turn,phase:g.phase,taken:i===g.turn?g.taken:null,rev:t.rev,deadline:t.deadline,winner:g.winner,stalled:g.stalled,history:structuredClone(t.history),source:t.source,results:results(t),sessionStats:sessionStats(t)};}
export function act(t,id,msg,random=Math.random,now=Date.now()){
 const g=t.g,p=g.turn;if(done(t)||t.players[p].id!==id||msg.rev!==t.rev)throw Error('Not your current turn.');
 if(msg.type==='draw'){const recycled=msg.source==='stock'&&!g.stock.length&&g.pile.length>1;const c=draw(g,p,msg.source,random);t.source={player:p,source:msg.source,card:msg.source==='pile'?c:null,recycled};t.rev++;return;}
 if(msg.type!=='play'||!Array.isArray(msg.ops)||msg.ops.length>8||!(msg.discard===null||Number.isInteger(msg.discard)))throw Error('Invalid action.');
 for(const op of msg.ops){if(!op||!['meld','lay'].includes(op.type)||(op.type==='meld'&&(!Array.isArray(op.cards)||op.cards.length>8||!op.cards.every(Number.isInteger)))||(op.type==='lay'&&(!Number.isInteger(op.index)||!Number.isInteger(op.card))))throw Error('Invalid meld action.');}
 const ops=msg.ops.map(op=>op.type==='meld'?{type:'meld',cards:[...op.cards]}:{type:'lay',index:op.index,card:op.card});const beforeRecycles=g.recycles??0;apply(g,p,{ops,discard:msg.discard},random);const recycledAfter=(g.recycles??0)>beforeRecycles;invariant(g);t.history.unshift({player:p,draw:t.source?.source??null,took:t.source?.card??null,recycled:t.source?.recycled??false,forced:t.source?.forced??false,recycledAfter,ops:structuredClone(ops),discard:msg.discard});t.contributors=publicContributors(g.melds,t.history,t.contributors,t.players.length);t.history=t.history.slice(0,8);t.source=null;t.rev++;schedule(t,now);prepareTurn(t,random);
}
export function auto(t,random=Math.random,now=Date.now()){
 prepareTurn(t,random);if(done(t))return;const p=t.g.turn,player=t.players[p],profile=player.profile??'balanced';
 if(t.g.phase==='draw')act(t,player.id,{type:'draw',source:decide(observation(t.g,p),profile),rev:t.rev},random,now);
 const plan=decide(observation(t.g,p),profile);act(t,player.id,{type:'play',ops:plan.ops,discard:plan.discard,rev:t.rev},random,now);
}
// Client-only staging uses the same validation as the engine; no private state required.
export function preview(hand,melds,ops,owner){const h=[...hand],table=melds.map(m=>({owner:m.owner,cards:[...m.cards]}));const remove=c=>{const i=h.indexOf(c);if(i<0)throw Error('Select cards in your hand.');h.splice(i,1);};for(const op of ops){if(op.type==='meld'){if(!valid(op.cards))throw Error('Select a set or run of at least three cards.');op.cards.forEach(remove);table.push({owner,cards:[...op.cards]});}else if(op.type==='lay'){const m=table[op.index];if(!m||!valid([...m.cards,op.card]))throw Error('That card cannot join this meld.');remove(op.card);m.cards.push(op.card);}else throw Error('Invalid action.');}return {hand:h,melds:table};}
