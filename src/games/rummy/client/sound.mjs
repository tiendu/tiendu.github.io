// Derive one sound from an accepted table transition, never from a rerender.
// Only public view fields are needed, and reconnect snapshots are silent.
const over=s=>s.stalled||s.winner!==null;
const own=s=>s.you>=0&&s.turn===s.you&&!over(s);
const cue=(kind,intensity=0)=>({kind,intensity});
export function tableSound(previous,next,{resync=false,staged=false}={}){
 if(!next||resync)return null;
 if(previous&&next.rev<=previous.rev)return null;
 if(over(next)){
  if(!previous||over(previous)||next.you<0)return null;
  return cue(next.stalled?'cardDrawGame':next.winner===next.you?'cardWin':'cardLoss');
 }
 if(!previous||over(previous))return cue(own(next)?'cardTurn':'cardDeal');
 // A bot can draw and play in one revision jump. Forced draws can happen
 // in the same update as a previous player's discard. Prefer the turn alert.
 if(own(next)&&(!own(previous)||previous.turn!==next.turn))return cue('cardTurn');
 const last=next.history?.[0];
 const completed=last&&JSON.stringify(last)!==JSON.stringify(previous.history?.[0]);
 if(completed){
  if(last.recycledAfter)return cue('cardShuffle');
  const count=last.ops.reduce((n,op)=>n+(op.type==='meld'?op.cards.length:1),0);
  // The local player already heard the sound when staging the same tiles.
  if(count&&!(last.player===next.you&&staged))return cue('cardMeld',Math.min(1,count/8));
  return cue('cardDiscard');
 }
 if(previous.phase==='draw'&&next.phase==='play'&&next.turn===previous.turn)
  return cue(next.source?.recycled?'cardShuffle':'cardDraw');
 if(next.recycles>previous.recycles)return cue('cardShuffle');
 return null;
}
