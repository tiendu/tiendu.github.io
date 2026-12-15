import {rank} from './engine.mjs';

// Only the authoritative table may construct results. No private cards before end.
export function results(t){
 const g=t.g;
 if(g.winner===null&&!g.stalled)return null;
 const rows=t.players.map(({id,name,bot},i)=>({id,name,bot,winner:i===g.winner,cards:[...g.hands[i]].sort((a,b)=>rank(a)-rank(b)||a-b),count:g.hands[i].length,points:g.hands[i].reduce((n,c)=>n+Math.min(rank(c),10),0)}));
 rows.sort((a,b)=>Number(b.winner)-Number(a.winner)||a.count-b.count||a.points-b.points);
 let place=1;
 return rows.map((r,i)=>{
  const prev=rows[i-1];
  if(prev&&(r.winner!==prev.winner||r.count!==prev.count||r.points!==prev.points))place=i+1;
  return {...r,place};
 });
}
// Prior rounds are carried forward only on a successful rematch. Reading a view
// repeatedly never accumulates the same round twice; active rounds add no stats.
export function sessionStats(t){
 const rows=new Map((t.previousStats??[]).map(r=>[r.id,{...r}]));
 for(const r of results(t)??[]){
  const s=rows.get(r.id)??{id:r.id,name:r.name,bot:r.bot,played:0,wins:0,rankTotal:0};
  s.name=r.name;s.played++;s.wins+=Number(r.winner);s.rankTotal+=r.place;rows.set(r.id,s);
 }
 return [...rows.values()].sort((a,b)=>b.wins-a.wins||a.rankTotal/a.played-b.rankTotal/b.played||a.name.localeCompare(b.name));
}
