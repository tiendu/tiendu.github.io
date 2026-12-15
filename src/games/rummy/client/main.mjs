import {arrange,suggestions} from './arrange.mjs';
import {capture,animateChange} from './motion.mjs';
import {sessionStats} from '../core/results.mjs';
import {startTable,view,act,auto,done,preview} from '../core/table.mjs';
import {valid,rank,suit} from '../core/engine.mjs';
import {card,label,RANKS,SUITS} from '../../shared/cards/render.mjs';
import {roomSocketURL} from '../../shared/client/rooms.mjs';
const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
const short=c=>c==null?'—':`${RANKS[c%13]}${SUITS[Math.floor(c/13)]}`;
export function mountRummy(root=document.querySelector('[data-rummy]')){
 if(!root||root.dataset.mounted)return;root.dataset.mounted='1';const $=s=>root.querySelector(`[data-${s}]`),backend=root.dataset.backend.replace(/\/$/,'');
 root.closest('.game-page')?.classList.add('ru-game-page');
 // Older mobile browsers may lack dynamic viewport units or :has().
 function updateViewport(){
  const v=window.visualViewport;
  if(v&&v.scale!==1)return;
  root.style.setProperty('--ru-viewport-height',`${Math.floor(v?.height||window.innerHeight)}px`);
 }
 window.addEventListener('resize',updateViewport);
 window.visualViewport?.addEventListener('resize',updateViewport);
 updateViewport();
 let local=null,state=null,room=null,identity=null,socket=null,session=null,mode=null,timer=null,retry=null,attempt=0,waiting=false,connecting=false,selected=new Set(),ops=[],sort='smart',newCard=null,suggestionIndex=0,resultRev=null;
 const setStatus=s=>{$('status').textContent=s;};const btn=(s,fn)=>$(s).addEventListener('click',fn);const node=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;};
 function saveSession(){try{if(session)sessionStorage.setItem('rummy-session',JSON.stringify(session));else sessionStorage.removeItem('rummy-session');}catch{}}
 function resetDraft(){selected.clear();ops=[];suggestionIndex=0;newCard=null;}
 function playerName(i){return i===state?.you?'You':state?.players[i]?.name??'Player';}
 function stop(){$('tools').open=false;for(const d of root.querySelectorAll('dialog[open]'))d.close();resultRev=null;clearTimeout(timer);clearTimeout(retry);timer=retry=null;const old=socket;socket=null;if(old)old.close();mode=null;local=null;state=null;room=null;identity=null;session=null;waiting=connecting=false;attempt=0;resetDraft();saveSession();render();}
 function receive(s){const previous=state,before=capture(root);if(!state||!s||state.rev!==s.rev||state.phase!==s.phase||state.turn!==s.turn||state.winner!==s.winner||state.stalled!==s.stalled){resetDraft();}if(state&&s&&state.you===s.you&&state.turn===s.turn&&s.you===s.turn&&state.phase==='draw'&&s.phase==='play')newCard=s.hand.find(c=>!state.hand.includes(c))??null;if(s?.source?.forced&&s.you===s.turn&&s.phase==='play'&&s.hand.includes(s.source.card))newCard=s.source.card;state=s;waiting=false;render();animateChange(root,before,previous,s);
  if(s&&(s.stalled||s.winner!==null)&&resultRev!==s.rev){resultRev=s.rev;openResults();}
  else if(s&&!s.stalled&&s.winner===null){resultRev=null;if($('results-dialog').open)$('results-dialog').close();}
 }
 function localUpdate(){receive(view(local,'local'));clearTimeout(timer);if(!done(local)&&local.players[local.g.turn].bot)timer=setTimeout(()=>{try{auto(local,random);localUpdate();}catch(e){setStatus(e.message);}},1250);}
 function startLocal(rematch=false){const stats=rematch&&local?sessionStats(local):[];stop();mode='local';local=startTable([{id:'local',name:$('name').value.trim().slice(0,16)||'You'}],Number($('seats').value),random,Date.now(),stats);localUpdate();setStatus('');}
 function send(msg){if(!socket||socket.readyState!==1){setStatus('Reconnecting…');return false;}socket.send(JSON.stringify(msg));return true;}
 function submit(msg){if(!state||waiting)return;try{if(mode==='local'){act(local,'local',{...msg,rev:state.rev},random);localUpdate();}else if(send({...msg,rev:state.rev})){waiting=true;render();}setStatus('');}catch(e){setStatus(e.message);}}
 function connect(){if(mode!=='online'||!session)return;clearTimeout(retry);connecting=true;render();const ws=new WebSocket(roomSocketURL(backend,session.room,'rummy'));socket=ws;ws.onopen=()=>{if(socket!==ws)return;send({type:'join',name:session.name,key:session.key,token:session.token});};ws.onmessage=e=>{if(socket!==ws)return;let m;try{m=JSON.parse(e.data);}catch{return;}if(m.type==='identity'){identity=m.you;session.key=m.key;delete session.token;saveSession();attempt=0;connecting=false;setStatus('');}else if(m.type==='state'){room=m;connecting=false;receive(m.table);}else if(m.type==='error'){waiting=false;setStatus(m.error);if(!identity){stop();setStatus(m.error);}else render();}};ws.onclose=e=>{if(socket!==ws)return;socket=null;waiting=false;connecting=true;render();if(e.code===1000||e.code===1008||attempt>=7){stop();setStatus('Room disconnected. Join again.');return;}setStatus('Reconnecting…');retry=setTimeout(connect,Math.min(8000,500*2**attempt++));};ws.onerror=()=>{};}
 async function createRoom(){if(!backend||connecting)return;$('room-seats').value=$('seats').value;connecting=true;render();try{const r=await fetch(`${backend}/rummy/rooms`,{method:'POST'});if(!r.ok)throw Error(await r.text());const x=await r.json();session={room:x.room,token:x.token,name:$('name').value.trim()||'Player'};mode='online';saveSession();connect();}catch(e){connecting=false;render();setStatus(e.message);}}
 function joinRoom(){if(!backend||connecting)return;const code=$('code').value.trim();if(!/^\d{6}$/.test(code)){setStatus('Enter a six-digit room code.');return;}session={room:code,name:$('name').value.trim()||'Player'};mode='online';saveSession();connect();}
 function staged(){return preview(state.hand,state.melds,ops,state.you);}
 function stage(op){const before=capture(root);try{preview(state.hand,state.melds,[...ops,op],state.you);ops.push(op);selected.clear();render();animateChange(root,before,state,state);setStatus('');}catch(e){setStatus(e.message);}}
 function describeMove(h){
  const plays=h.ops.map(o=>o.type==='meld'?`melded ${o.cards.map(short).join(' ')}`:`added ${short(o.card)}`);
  return [h.draw==='pile'?`${h.forced?'auto-drew':'took'} ${short(h.took)}`:h.recycled?'recycled stock and drew':'drew from stock',...plays,h.discard===null?'went out':`discarded ${short(h.discard)}`,...(h.recycledAfter?['Stock reshuffled']:[])].join(' · ');
 }
 function render(){
  const online=mode==='online',over=!!state&&(state.stalled||state.winner!==null),own=!!state&&state.you===state.turn&&!over;
  const active=own&&!waiting&&!connecting,play=active&&state.phase==='play',draw=active&&state.phase==='draw';
  root.classList.toggle('is-playing',!!state);
  document.body.classList.toggle('ru-table-open',!!state);
  $('board').classList.toggle('is-draw',draw);
  $('board').classList.toggle('is-waiting',!active&&!over);
  $('menu').hidden=!!mode;$('lobby').hidden=!online||!!state;$('board').hidden=!state;
  $('mode-label').textContent=online?`Room ${session?.room??''}`:mode==='local'?'Local table':'2–6 players';
  $('open-history').hidden=!state;$('open-results').hidden=!over;$('exit').hidden=!state;
  if(!state&&$('history-dialog').open)$('history-dialog').close();
  $('board').classList.toggle('is-over',over);
  $('create').disabled=!backend||connecting;$('join').disabled=!backend||connecting;$('solo').disabled=connecting;
  if(online){
   $('room').textContent=`ROOM ${session?.room??''}`;
   const host=identity&&room?.host===identity;
   const players=room?.players??[];
   const seats=Math.max(2,Number($('room-seats').value),players.filter(p=>p.online).length);
   if(host)$('room-seats').value=String(seats);
   $('roster').replaceChildren(...players.map(p=>{
    const e=node('div','ru-lobby-seat');e.append(node('strong','',p.id===identity?`${p.name} (you)`:p.name),node('small','',!p.online?'OFFLINE':p.id===room.host?'HOST':'READY'));return e;
   }));
   if(!room)$('roster').append(node('p','ru-muted','Connecting…'));
   else if(host){const empty=seats-players.filter(p=>p.online).length;if(empty>0)$('roster').append(node('p','ru-muted',`${empty} open seat${empty===1?'':'s'} · AI fills on start`));}
   $('start').hidden=!host;$('start').disabled=connecting||!host;$('room-settings').hidden=!host;
  }
  if(!state)return;
  const p=staged(),selection=[...selected],focus=document.activeElement?.dataset?.ruCard;
  const groups=arrange(p.hand,sort),ordered=groups.flatMap(g=>g.cards);
  const choices=play?suggestions(ordered):[];
  const opponents=state.players.map((x,i)=>({x,i})).filter(({i})=>i!==state.you);
  // Clockwise order from the local seat, without duplicating the local hand.
  if(state.you>=0)opponents.sort((a,b)=>(a.i-state.you+state.players.length)%state.players.length-(b.i-state.you+state.players.length)%state.players.length);
  $('players').style.setProperty('--ru-seats',String(Math.max(1,opponents.length)));
  $('players').replaceChildren(...opponents.map(({x,i})=>{
   const isTurn=i===state.turn&&!over,offline=online&&!x.bot&&!room?.players.find(y=>y.id===x.id)?.online;
   const e=node('div','ru-player'+(isTurn?' is-turn':'')+(x.count===1?' is-danger':''));e.dataset.seatIndex=String(i);
   const name=node('strong','',x.name);name.title=x.name;
   const count=node('span','ru-count',String(x.count));count.setAttribute('aria-label',`${x.count} cards`);
   const meta=node('small','',x.bot?'AI':offline?'Offline':'Player');
   const timerTrack=node('span','ru-seat-timer');timerTrack.append(node('span','ru-seat-progress'));
   e.append(name,count,meta,timerTrack);
   e.setAttribute('aria-label',`${x.name}, ${x.count} cards, ${x.bot?'AI':offline?'offline':'human'}${isTurn?', playing':''}`);if(isTurn)e.setAttribute('aria-current','true');return e;
  }));
  $('turn').textContent=state.stalled?'Match drawn':state.winner!==null?(state.winner===state.you?'You win!':`${playerName(state.winner)} wins`):connecting?'Reconnecting…':waiting?'Sending move…':own?'Your turn':`${playerName(state.turn)} is playing`;
  $('round-state').textContent=over?'Match complete':state.phase==='draw'?'Draw one card':own&&state.source?.forced?`Auto-drawn ${short(state.source.card)}`:'Meld cards, then discard';
  root.querySelector('.ru-turnbar').classList.toggle('is-own',own);
  root.querySelector('.ru-hand').classList.toggle('is-own',own);
  $('stock-count').textContent=state.stock?`${state.stock} left`:state.canDrawStock?'Ready':'Empty';
  $('stock-zone').classList.toggle('can-draw',draw&&state.canDrawStock);$('discard-zone').classList.toggle('can-draw',draw&&state.discard!==null);
  $('discard-note').textContent=draw&&state.discard!==null?'Tap to take':'Top card';
  const stock=card(null,{button:true,disabled:!draw||!state.canDrawStock,onClick:()=>submit({type:'draw',source:'stock'})});stock.setAttribute('aria-label',`Draw from stock, ${$('stock-count').textContent}`);$('stock').replaceChildren(stock);
  const discarded=state.discard===null?node('span','ru-muted','Empty'):card(state.discard,{button:true,disabled:!draw,onClick:()=>submit({type:'draw',source:'pile'})});
  if(state.discard!==null)discarded.setAttribute('aria-label',`Take ${label(state.discard)}`);$('discard').replaceChildren(discarded);
  $('meld-count').textContent=p.melds.length?`(${p.melds.length})`:'';
  let targets=0;
  const meldScroll=$('melds').scrollTop;
  $('melds').replaceChildren(...p.melds.map((m,i)=>{
   const staged=i>=state.melds.length||m.cards.length!==state.melds[i]?.cards.length;
   const target=play&&selection.length===1&&valid([...m.cards,selection[0]]);
   const e=node('div','ru-meld'+(staged?' is-staged':'')+(target?' is-target':'')),row=node('div','ru-meld-cards');
   e.append(node('small','',`${m.owner===state.you?'You':playerName(m.owner)} · ${m.cards.every(c=>rank(c)===rank(m.cards[0]))?'SET':'RUN'}${staged?' · PENDING':''}`));
   for(const c of [...m.cards].sort((a,b)=>rank(a)-rank(b)||suit(a)-suit(b))){const el=card(c);el.dataset.tableCard=String(c);row.append(el);}e.append(row);
   if(target){targets++;const add=node('button','ru-meld-hit',`Add ${short(selection[0])}`);add.type='button';add.setAttribute('aria-label',`Add ${label(selection[0])} to ${playerName(m.owner)}’s ${m.cards.map(short).join(' ')}`);add.onclick=()=>stage({type:'lay',index:i,card:selection[0]});e.append(add);}
   return e;
  }));
  if(!p.melds.length)$('melds').append(node('p','ru-empty','No melds yet.'));
  $('melds').scrollTop=meldScroll;
  $('table-hint').textContent=targets?`${targets} compatible meld${targets===1?'':'s'}`:'';
  $('hand-count').textContent=`· ${p.hand.length}`;
  $('hand').style.setProperty('--ru-hand-n',String(Math.max(1,p.hand.length)));
  const groupStarts=new Map(groups.flatMap(g=>g.cards.map((c,i)=>[c,{kind:g.kind,start:i===0,end:i===g.cards.length-1}])));
  $('hand').replaceChildren(...ordered.map(c=>{
   const e=card(c,{button:true,selected:selected.has(c),disabled:!play,onClick:()=>{if(selected.has(c))selected.delete(c);else selected.add(c);render();}});
   e.dataset.ruCard=String(c);const g=groupStarts.get(c);if(g?.kind){e.classList.add('ru-group-'+g.kind);if(g.start)e.classList.add('ru-group-start');if(g.end)e.classList.add('ru-group-end');}if(c===newCard){e.classList.add('is-new');e.setAttribute('aria-label',`${label(c)}, just drawn`);}return e;
  }));
  if(focus!==undefined&&play)$('hand').querySelector(`[data-ru-card="${focus}"]`)?.focus({preventScroll:true});
  if(!p.hand.length)$('hand').append(node('p','ru-empty',over?'No cards left.':'All cards played.'));
  $('sort').textContent=`Sort: ${sort}`;
  const meldSelected=play&&valid(selection),empty=play&&!p.hand.length,one=play&&selection.length===1;
  $('clear').hidden=!play||!selection.length;
  $('suggest').hidden=!play||!choices.length||meldSelected||empty;$('suggest').disabled=!choices.length;$('suggest').textContent='Find meld';
  $('undo').hidden=!play||!ops.length;$('undo').disabled=!play||!ops.length;
  $('meld').hidden=!meldSelected;$('meld').disabled=!meldSelected;$('meld').textContent=`Meld ${selection.length} cards`;
  $('discard-action').hidden=!play||empty||meldSelected;$('discard-action').disabled=!one||selection[0]===state.taken;
  $('discard-action').textContent=one?`Discard ${short(selection[0])}`:'Discard';
  $('finish').hidden=!empty;$('finish').disabled=!empty;
  $('action-message').hidden=(active&&!draw)||over;$('action-message').textContent=connecting?'Reconnecting…':waiting?'Sending move…':draw?(state.history[0]?.recycledAfter?'Stock reshuffled · choose a pile':'Choose stock or discard'):`${playerName(state.turn)} is playing…`;
  $('show-results').hidden=!over;
  $('replay').hidden=!over||(online&&room?.host!==identity);$('replay').disabled=connecting||waiting;
  $('rematch-note').hidden=!over||!online||room?.host===identity;
  if(over)renderResults();
  $('hint').textContent=over?(state.winner===state.you?'You emptied your hand. Nice play!':'Match finished.'):connecting?'Waiting for the connection.':waiting?'Waiting for server confirmation.':!own?'Waiting for your turn.':draw?'Choose a pile.':!p.hand.length?'Press Finish to win.':!selection.length?'Select a tile or a set/run.':valid(selection)?'Valid meld.':selection.length===1?(selection[0]===state.taken?(targets?'Add this card to a highlighted meld, or use it in a set/run.':'You cannot immediately discard the card you took.'):(targets?'Add to a highlighted meld, or discard this card.':'Discard or select more tiles.')):'Choose 3+ matching or consecutive tiles.';
  $('draft').textContent=ops.length?`${ops.length} pending · ${p.hand.length?'discard':'finish'} to confirm`:'';
  const last=state.history[0],info=$('last'),recent=$('recent');info.replaceChildren();recent.replaceChildren();
  if(last){
   if(last.recycledAfter)recent.append(node('strong','','Stock reshuffled · '));
   recent.append(node('strong','',`${playerName(last.player)}: `),document.createTextNode(describeMove(last)));
   info.append(node('strong','',playerName(last.player)),node('p','',last.draw==='pile'?`${last.forced?'Auto-drew':'Took'} ${short(last.took)}`:last.recycled?'Stock recycled · drew a card':'Drew from stock'));
   for(const op of last.ops){const cards=node('div','ru-last-cards');for(const c of op.type==='meld'?op.cards:[op.card])cards.append(card(c));info.append(node('small','',op.type==='meld'?'Melded':'Added'),cards);}
   if(last.discard!==null){const row=node('div','ru-last-cards');row.append(card(last.discard));info.append(node('small','','Discarded'),row);}else info.append(node('p','','Went out.'));
   if(last.recycledAfter)info.append(node('p','','Stock reshuffled automatically.'));
  }else{recent.append(node('span','','Waiting for the first completed turn.'));info.append(node('p','ru-muted','No completed turns yet.'));}
  if(state.source&&!over){const line=node('span','',` · ${playerName(state.source.player)} ${state.source.forced?`auto-drew ${short(state.source.card)}`:state.source.recycled?'recycled stock and drew':`drew ${state.source.source==='stock'?'from stock':short(state.source.card)}`}`);recent.append(line);}
  $('history').replaceChildren(...state.history.map(h=>node('li','',`${playerName(h.player)} · ${describeMove(h)}`)));
 }
 function renderResults(){
  const rows=state.results??[],mine=rows.find(r=>r.id===state.players[state.you]?.id),list=$('results-list');
  $('result-kicker').textContent=state.stalled?(state.stallReason==='no-progress'?'Draw · no progress in 3 rounds':state.stallReason==='no-draw'?'Draw · no cards to draw':state.stallReason==='turn-limit'?'Draw · turn limit':'Draw · ranked by remaining cards'):'Round complete';
  $('result-title').textContent=state.stalled?'Match drawn':state.winner===state.you?'You win!':`${playerName(state.winner)} wins`;
  $('result-caption').textContent=mine?`Your place: ${mine.place} of ${rows.length} · ${mine.count} cards left`:'Final standings';
  const open=new Set([...list.querySelectorAll('details[open]')].map(e=>e.dataset.resultId));
  list.replaceChildren(...rows.map(r=>{
   const d=node('details','ru-result-row'+(r.winner?' is-winner':''));d.dataset.resultId=r.id;d.open=open.has(r.id);
   const summary=node('summary','ru-result-summary'),who=node('span','ru-result-name'),name=node('strong','',r.id===state.players[state.you]?.id?'You':r.name);
   who.append(node('span','ru-place',String(r.place)),name);if(r.bot)who.append(node('small','','AI'));
   summary.append(who,node('span','',String(r.count)),node('span','',String(r.points)));d.append(summary);
   const reveal=node('div','ru-reveal');for(const c of r.cards)reveal.append(card(c));if(!r.cards.length)reveal.append(node('span','ru-muted','No cards left'));d.append(reveal);return d;
  }));
  if(!rows.length)list.append(node('p','ru-muted','Results unavailable on this backend.'));
  const stats=$('session-stats'),table=node('table','ru-stats'),thead=node('thead'),header=node('tr');
  for(const title of ['Player','Played','Wins','Avg. place'])header.append(node('th','',title));thead.append(header);table.append(thead);
  const body=node('tbody');for(const s of state.sessionStats??[]){const row=node('tr');for(const value of [s.id===state.players[state.you]?.id?'You':s.name,s.played,s.wins,(s.rankTotal/s.played).toFixed(1)])row.append(node('td','',String(value)));body.append(row);}table.append(body);stats.replaceChildren(table);
 }
 function openResults(){if(!state||(!state.stalled&&state.winner===null))return;renderResults();for(const d of root.querySelectorAll('dialog[open]'))if(d!==$('results-dialog'))d.close();if(!$('results-dialog').open)$('results-dialog').showModal();}
 $('tools').addEventListener('click',e=>{if(e.target.closest('button'))$('tools').open=false;});
 document.addEventListener('pointerdown',e=>{if(!$('tools').contains(e.target))$('tools').open=false;});
 $('tools').addEventListener('keydown',e=>{if(e.key==='Escape'){$('tools').open=false;$('tools').querySelector('summary').focus();}});
 btn('clear',()=>{selected.clear();render();});
 btn('open-results',openResults);btn('show-results',openResults);btn('close-results',()=>$('results-dialog').close());btn('result-exit',()=>{send({type:'leave'});stop();});
 for(const name of ['history','rules']){const dialog=$(`${name}-dialog`);btn(`open-${name}`,()=>dialog.showModal());btn(`close-${name}`,()=>dialog.close());}
 btn('suggest',()=>{if(!state)return;const options=suggestions(staged().hand.sort((a,b)=>sort==='rank'?rank(a)-rank(b)||suit(a)-suit(b):a-b));if(options.length){selected=new Set(options[suggestionIndex++%options.length]);render();}});$('room-seats').addEventListener('change',render);$('code').addEventListener('keydown',e=>{if(e.key==='Enter'&&!$('join').disabled)joinRoom();});btn('solo',()=>startLocal());btn('create',createRoom);btn('join',joinRoom);btn('start',()=>send({type:'start',seats:Number($('room-seats').value)}));btn('replay',()=>{if(mode==='local')startLocal(true);else if(send({type:'start',seats:room.seats})){waiting=true;render();}});btn('back',()=>{send({type:'leave'});stop();});btn('exit',()=>{if(state&&!state.stalled&&state.winner===null&&!confirm('Leave this table?'))return;send({type:'leave'});stop();});btn('invite',async()=>{try{const u=new URL(location.href);u.searchParams.set('room',session.room);await navigator.clipboard.writeText(u.href);setStatus('Invite copied.');}catch{setStatus(`Room code: ${session.room}`);}});btn('sort',()=>{const before=capture(root);sort=sort==='smart'?'rank':sort==='rank'?'suit':'smart';render();animateChange(root,before,state,state);});btn('meld',()=>stage({type:'meld',cards:[...selected]}));btn('undo',()=>{const before=capture(root);ops.pop();selected.clear();render();animateChange(root,before,state,state);});btn('discard-action',()=>submit({type:'play',ops,discard:[...selected][0]}));btn('finish',()=>submit({type:'play',ops,discard:null}));
 setInterval(()=>{const remaining=state?.deadline?Math.max(0,Math.ceil((state.deadline-Date.now())/1000)):0;$('clock').textContent=state&&mode==='online'&&!state.stalled&&state.winner===null?`${remaining}s`:'';$('clock').classList.toggle('is-urgent',!!state&&mode==='online'&&remaining<=10);const active=root.querySelector('.ru-player.is-turn .ru-seat-progress');if(active){const duration=state?.players[state.turn]?.bot?1250:30000;active.style.width=mode==='online'||state?.players[state.turn]?.bot?`${Math.max(0,Math.min(100,(state.deadline-Date.now())/duration*100))}%`:'100%';}},100);const invite=new URL(location.href).searchParams.get('room');if(invite&&/^\d{6}$/.test(invite))$('code').value=invite;try{const saved=JSON.parse(sessionStorage.getItem('rummy-session')||'null');if(backend&&saved?.key&&(!invite||invite===saved.room)){session=saved;mode='online';connect();}}catch{}render();if(!backend)setStatus('Online backend not configured. Local play is available.');
}
