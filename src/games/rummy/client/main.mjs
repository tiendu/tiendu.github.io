import {arrange} from './arrange.mjs';
import {analyzeHand,layoffOps,opCards,canComplete,drawAdvice,publicObservation,inspectCard} from './suggest.mjs';
import {loadPreferences,savePreferences} from './preferences.mjs';
import {capture,animateChange} from './motion.mjs';
import {awareness,moveSummary,newCompletedTurn,seatColor,revealMeld} from './awareness.mjs';
import {tableSound} from './sound.mjs';
import {sessionStats} from '../core/results.mjs';
import {startTable,view,act,auto,done,preview} from '../core/table.mjs';
import {valid,rank,suit} from '../core/engine.mjs';
import {card,label,RANKS,SUITS} from '../../shared/cards/render.mjs';
import {roomSocketURL} from '../../shared/client/rooms.mjs';
import {loadPlayerName,requirePlayerName} from '../../shared/client/player-name.mjs';
const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
const short=c=>c==null?'—':`${RANKS[c%13]}${SUITS[Math.floor(c/13)]}`;
/** @param {Pick<ReturnType<typeof import("../../shared/game-audio").createGameAudio>, "play" | "stop"> | null} [audio] */
export function mountRummy(root=document.querySelector('[data-rummy]'),audio=null){
 if(!root||root.dataset.mounted)return;root.dataset.mounted='1';const $=s=>root.querySelector(`[data-${s}]`),backend=(root.dataset.backend??'').trim().replace(/\/+$/,'');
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
 let local=null,state=null,room=null,identity=null,socket=null,session=null,mode=null,timer=null,retry=null,handshake=null,ack=null,attempt=0,waiting=false,connecting=false,selected=new Set(),ops=[],batches=[],sort='smart',newCard=null,suggestionIndex=-1,suggestionCache=null,resultRev=null,drawHint=null,rosterKey=null,arrangeCache=null,focusedSeat=null,lastMeldScroll=-Infinity,followIndex=0;
 const prefs=loadPreferences();
 // Audio is optional; never let a browser audio failure affect gameplay.
 const playSound=(kind,intensity=0)=>{try{audio?.play(kind,intensity);}catch{}};
 const stopSound=()=>{try{audio?.stop();}catch{}};
 const setStatus=s=>{$('status').textContent=s;};const btn=(s,fn)=>$(s).addEventListener('click',fn);const node=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;};
 $('name').value=loadPlayerName('rummy');
 const requireName=()=>requirePlayerName($('name'),setStatus,'rummy');
 function saveSession(){try{if(session)sessionStorage.setItem('rummy-session',JSON.stringify(session));else sessionStorage.removeItem('rummy-session');}catch{}}
 function resetDraft(){selected.clear();ops=[];batches=[];suggestionIndex=-1;suggestionCache=null;newCard=null;drawHint=null;}
 function playerName(i){return i===state?.you?'You':state?.players[i]?.name??'Player';}
 function stop(){focusedSeat=null;followIndex=0;lastMeldScroll=-Infinity;rosterKey=null;stopSound();$('tools').open=false;for(const d of root.querySelectorAll('dialog[open]'))d.close();resultRev=null;clearTimeout(timer);clearTimeout(retry);clearTimeout(handshake);clearTimeout(ack);timer=retry=handshake=ack=null;const old=socket;socket=null;if(old)old.close();mode=null;local=null;state=null;room=null;identity=null;session=null;waiting=connecting=false;attempt=0;resetDraft();saveSession();render();}
 function receive(s,resync=false){const previous=state,before=capture(root),completed=newCompletedTurn(previous,s),hadDraft=selected.size>0||ops.length>0,sound=tableSound(previous,s,{resync,staged:ops.length>0});if(!state||!s||state.rev!==s.rev||state.phase!==s.phase||state.turn!==s.turn||state.winner!==s.winner||state.stalled!==s.stalled){resetDraft();}if(state&&s&&state.you===s.you&&state.turn===s.turn&&s.you===s.turn&&state.phase==='draw'&&s.phase==='play')newCard=s.hand.find(c=>!state.hand.includes(c))??null;if(s?.source?.forced&&s.you===s.turn&&s.phase==='play'&&s.hand.includes(s.source.card))newCard=s.source.card;state=s;
  if(!previous||!s||(s.turnNumber===0&&previous.turnNumber>0)||JSON.stringify(previous.players.map(p=>p.id))!==JSON.stringify(s.players.map(p=>p.id))){focusedSeat=null;followIndex=0;}
  if(completed)followIndex=0;
  // Presence-only broadcasts can arrive before our move is acknowledged.
  if((!previous&&s)||(previous&&(!s||previous.rev!==s.rev))){waiting=false;clearTimeout(ack);}
  render();
  if(completed&&!resync&&!hadDraft&&performance.now()-lastMeldScroll>2500&&!root.querySelector("dialog[open]")&&!$('melds').contains(document.activeElement))followLatest(false);
  if(!resync)animateChange(root,before,previous,s);
  if(sound)playSound(sound.kind,sound.intensity);
  if(s&&(s.stalled||s.winner!==null)&&resultRev!==s.rev){resultRev=s.rev;openResults();}
  else if(s&&!s.stalled&&s.winner===null){resultRev=null;if($('results-dialog').open)$('results-dialog').close();}
 }
 function localUpdate(){receive(view(local,'local'));clearTimeout(timer);if(!done(local)&&local.players[local.g.turn].bot)timer=setTimeout(()=>{
  try{auto(local,random);localUpdate();}catch(e){
   // Do not strand the UI on a bot turn after an unexpected engine exception.
   console.error('Rummy local bot:',e);local.g.stalled=true;local.g.stallReason='engine-error';local.deadline=0;local.rev++;localUpdate();setStatus('Round ended due to an engine error.');
  }
 },1250);}
 function startLocal(rematch=false){const name=rematch&&local?local.players.find(p=>p.id==='local')?.name:requireName();if(!name)return;const stats=rematch&&local?sessionStats(local):[];stop();mode='local';local=startTable([{id:'local',name}],Number($('seats').value),random,Date.now(),stats);localUpdate();setStatus('');}
 function send(msg){if(!socket||socket.readyState!==1){setStatus('Not connected.');return false;}try{socket.send(JSON.stringify(msg));return true;}catch{setStatus('Unable to send. Reconnect and try again.');return false;}}
 function beginWaiting(){waiting=true;clearTimeout(ack);const ws=socket;ack=setTimeout(()=>{if(waiting&&socket===ws)ws.close(4000,'Move acknowledgement timeout');},12000);}
 function leave(){if(mode==='online'&&socket?.readyState===1)send({type:'leave'});stop();setStatus('');}
 function submit(msg){if(!state||waiting||connecting||state.you!==state.turn||state.stalled||state.winner!==null)return;try{if(mode==='local'){act(local,'local',{...msg,rev:state.rev},random);localUpdate();setStatus('');}else if(send({...msg,rev:state.rev})){beginWaiting();setStatus('');render();}}catch(e){setStatus(e.message);}}
 function requestStart(seats){if(waiting||connecting||identity!==room?.host)return;if(send({type:'start',seats})){beginWaiting();setStatus('');render();}}
 function connect(){
  if(mode!=='online'||!session)return;
  clearTimeout(retry);clearTimeout(handshake);connecting=true;render();
  let ws;try{ws=new WebSocket(roomSocketURL(backend,session.room,'rummy'));}catch{stop();setStatus('Invalid multiplayer endpoint.');return;}
  socket=ws;let joined=false;
  // A socket can open without completing the join handshake. Bound that wait.
  handshake=setTimeout(()=>{if(socket===ws)ws.close(4000,'Join timeout');},12000);
  ws.onopen=()=>{if(socket===ws&&!send({type:'join',name:session.name,key:session.key,token:session.token}))ws.close(4000,'Join failed');};
  ws.onmessage=e=>{
   if(socket!==ws)return;let m;try{m=JSON.parse(e.data);}catch{return;}
   if(m.type==='identity'){
    joined=true;identity=m.you;session.key=m.key;delete session.token;saveSession();
   }else if(m.type==='state'&&joined){
    clearTimeout(handshake);attempt=0;const resync=connecting;room=m;if(connecting)setStatus('');connecting=false;receive(m.table,resync);
   }else if(m.type==='error'){
    waiting=false;clearTimeout(ack);setStatus(m.error);
    // identity from a previous socket must not hide a failed reconnect.
    if(!joined){stop();setStatus(m.error);}else render();
   }
  };
  ws.onclose=e=>{
   if(socket!==ws)return;stopSound();clearTimeout(handshake);clearTimeout(ack);socket=null;waiting=false;connecting=true;render();
   if(e.code===1000||e.code===1001||e.code===1008||attempt>=7){stop();setStatus(e.code===1001?'Room expired.':'Room disconnected. Join again.');return;}
   setStatus('Reconnecting…');retry=setTimeout(connect,Math.min(8000,500*2**attempt++));
  };
  ws.onerror=()=>{};
 }
 async function createRoom(){
  if(!backend||connecting)return;const name=requireName();if(!name)return;$('room-seats').value=$('seats').value;connecting=true;render();
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
  try{const r=await fetch(`${backend}/rummy/rooms`,{method:'POST',signal:controller.signal});if(!r.ok)throw Error(await r.text());const x=await r.json();if(!/^\d{6}$/.test(x.room)||typeof x.token!=='string')throw Error('Invalid room response.');session={room:x.room,token:x.token,name};mode='online';saveSession();connect();}
  catch(e){connecting=false;render();setStatus(e.name==='AbortError'?'Room creation timed out. Try again.':e.message);}finally{clearTimeout(timeout);}
 }
 function joinRoom(){if(!backend||connecting)return;const name=requireName();if(!name)return;const code=$('code').value.trim();if(!/^\d{6}$/.test(code)){setStatus('Enter a six-digit room code.');return;}session={room:code,name};mode='online';saveSession();connect();}
 function staged(){return preview(state.hand,state.melds,ops,state.you);}
 function canStage(){return state&&state.you===state.turn&&state.phase==='play'&&!waiting&&!connecting&&!state.stalled&&state.winner===null;}
 function analysis(p){
  const key=JSON.stringify([p.hand,p.melds,state.taken,state.discard,state.players.map(x=>x.count)]);
  if(suggestionCache?.key!==key)suggestionCache={key,value:analyzeHand(p.hand,p.melds,state.taken,publicObservation(state,p.hand,p.melds))};
  return suggestionCache.value;
 }
 function stage(batch,preferredDiscard=null){
  if(!canStage()||!batch.length)return;
  const before=capture(root);try{
   const next=preview(state.hand,state.melds,[...ops,...batch],state.you);
   if(ops.length+batch.length>8||!canComplete(next.hand,next.melds,state.taken))throw Error('Keep a legal discard or play the drawn card.');
   batches.push(ops.length);ops.push(...batch);playSound('cardMeld',Math.min(1,batch.flatMap(opCards).length/8));selected.clear();if(preferredDiscard!==null&&preferredDiscard!==state.taken&&next.hand.includes(preferredDiscard))selected.add(preferredDiscard);suggestionIndex=-1;render();animateChange(root,before,state,state);setStatus('');
  }catch(e){setStatus(e.message);}
 }
 function suggestionText(choice,p){
  const adds=new Map();let meld=0;
  for(const op of choice.ops){if(op.type==='lay'&&op.index<p.melds.length)adds.set(op.index,(adds.get(op.index)||0)+1);else meld+=opCards(op).length;}
  const parts=[...adds].map(([i,n])=>`Add ${n} to ${playerName(p.melds[i].owner)}’s meld`);
  if(meld)parts.push(`Meld ${meld}`);
  if(!choice.left.length)parts.push(choice.discard===null?'finish to win':`discard ${short(choice.discard)} to win`);
  else parts.push(`discard ${short(choice.discard)} suggested`);
  return parts.join(' · ');
 }
 function describeMove(h){
  const plays=h.ops.map(o=>o.type==='meld'?`melded ${o.cards.map(short).join(' ')}`:`added ${short(o.card)}`);
  return [h.draw==='pile'?`${h.forced?'auto-drew':'took'} ${short(h.took)}`:h.recycled?'recycled stock and drew':'drew from stock',...plays,h.discard===null?'went out':`discarded ${short(h.discard)}`,...(h.recycledAfter?['Stock reshuffled']:[])].join(' · ');
 }

 function arranged(hand,mode){
  const key=hand.join(',');if(arrangeCache?.key!==key)arrangeCache={key,groups:new Map()};
  if(!arrangeCache.groups.has(mode))arrangeCache.groups.set(mode,arrange(hand,mode));return arrangeCache.groups.get(mode);
 }
 function focusSeat(i){const hadFocus=document.activeElement?.dataset?.seatIndex;focusedSeat=focusedSeat===i?null:i;render();if(hadFocus!==undefined)root.querySelector(`[data-seat-index="${hadFocus}"]`)?.focus({preventScroll:true});}
 function followLatest(manual){
  if(!state)return;const {affected}=awareness(state);if(!affected.length)return;
  const container=$('melds');
  if(manual){const i=affected[followIndex++%affected.length];revealMeld(container,container.querySelector(`[data-meld-index="${i}"]`));return;}
  for(const i of affected)if(revealMeld(container,container.querySelector(`[data-meld-index="${i}"]`)))break;
 }
 function actionSummary(move){if(!move)return 'Waiting';const {meld,add,discard}=moveSummary(move);return [meld.length?`Meld ${meld.length}`:'',add.length?`Add ${add.length}`:'',!meld.length&&!add.length&&discard!==null?`Discard ${short(discard)}`:'',discard===null?'Out':''].filter(Boolean).join(' · ');}
 function renderRecent(a){
  const recent=$('recent'),last=a.last;
  if(!last){if(recent.dataset.moveKey!=='empty'){recent.dataset.moveKey='empty';recent.replaceChildren(node('span','','Waiting for the first completed turn.'));}return;}
  const key=JSON.stringify([state.turnNumber,last,state.you]);if(recent.dataset.moveKey===key)return;
  const {meld,add,discard,count}=moveSummary(last),head=node('div','ru-move-head'),actor=node('strong','ru-move-actor',playerName(last.player));actor.style.setProperty('--ru-seat-color',seatColor(last.player));
  head.append(actor,node('span','ru-move-label','LAST MOVE'),node('span','ru-move-count',count?`${count} laid`:discard===null?'Out':'Discard'));
  if(a.affected.length){const show=node('button','ru-show-meld','Show');show.type='button';show.setAttribute('aria-label','Show recently changed melds');show.onclick=()=>followLatest(true);head.append(show);}
  const strip=node('div','ru-move-strip');
  for(const [kind,cards] of [['Meld',meld],['Add',add],['Discard',discard===null?[]:[discard]]]){if(!cards.length)continue;const group=node('span','ru-move-group');group.append(node('small','',kind));for(const c of cards){const tile=node('span','ru-move-tile',short(c));if(suit(c)%2)tile.classList.add('is-red');tile.setAttribute('aria-label',label(c));group.append(tile);}strip.append(group);}
  if(discard===null)strip.append(node('span','ru-move-extra','Went out'));if(last.recycledAfter)strip.append(node('span','ru-move-extra','Stock reshuffled'));
  // Reuse the strip when only selection/presence changed, retaining scroll and focus.
  recent.dataset.moveKey=key;recent.replaceChildren(head,strip);
 }
 function render(){
  const online=mode==='online',over=!!state&&(state.stalled||state.winner!==null),own=!!state&&state.you===state.turn&&!over;
  const active=own&&!waiting&&!connecting,play=active&&state.phase==='play',draw=active&&state.phase==='draw';
  root.classList.toggle('is-playing',!!state);
  root.classList.toggle('no-motion',!prefs.animations);
  for(const key of Object.keys(prefs))$('pref-'+key).checked=prefs[key];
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
   $('start').hidden=!host;$('start').disabled=connecting||waiting||!host;$('room-settings').hidden=!host;
  }
  if(!state){delete $('recent').dataset.moveKey;return;}
  const a=awareness(state);
  const p=staged(),selection=[...selected],focus=document.activeElement?.dataset?.ruCard;
  const groups=arranged(p.hand,sort),ordered=groups.flatMap(g=>g.cards);
  const hints=play&&(prefs.suggest||prefs.hints)?analysis(p):null,choices=prefs.suggest?hints?.choices??[]:[],choice=choices[suggestionIndex];
  const passivePairs=new Set(play&&prefs.hints?(sort==='smart'?groups:arranged(p.hand,'smart')).filter(g=>g.kind==='pair').flatMap(g=>g.cards):[]);
  const suggestedTargets=new Set(choice?.ops.filter(op=>op.type==='lay'&&op.index<p.melds.length).map(op=>op.index)??[]);
  const opponents=state.players.map((x,i)=>({x,i})).filter(({i})=>i!==state.you);
  // Clockwise order from the local seat, without duplicating the local hand.
  if(state.you>=0)opponents.sort((a,b)=>(a.i-state.you+state.players.length)%state.players.length-(b.i-state.you+state.players.length)%state.players.length);
  $('players').style.setProperty('--ru-seats',String(Math.max(1,opponents.length)));
  const nextRosterKey=JSON.stringify([opponents,state.turn,over,online,room?.players,a.last,a.latestBySeat.size,[...a.latestBySeat],focusedSeat,state.source]);
  if(rosterKey!==nextRosterKey){const seatFocus=document.activeElement?.dataset?.seatIndex;rosterKey=nextRosterKey;$('players').replaceChildren(...opponents.map(({x,i})=>{
   const isTurn=i===state.turn&&!over,member=room?.players.find(y=>y.id===x.id),left=online&&!x.bot&&!member,offline=online&&!x.bot&&!member?.online;
   const justPlayed=a.last?.player===i,near=!over&&x.count<=2&&x.count>0;
   const e=node('button','ru-player'+(isTurn?' is-turn':'')+(justPlayed?' is-last':'')+(near?(x.count===1?' is-danger':' is-near'):'')+(focusedSeat===i?' is-focused':''));e.type='button';e.dataset.seatIndex=String(i);e.style.setProperty('--ru-seat-color',seatColor(i));e.setAttribute('aria-pressed',String(focusedSeat===i));e.onclick=()=>focusSeat(i);
   const name=node('strong','',x.name);name.title=x.name;
   const count=node('span','ru-count',String(x.count));count.setAttribute('aria-label',`${x.count} cards`);
   const role=x.bot?'AI':left?'Left':offline?'Offline':'';
   const move=a.latestBySeat.get(i),summary=actionSummary(move);
   const meta=node('small','ru-seat-action',left?'Left':offline?'Offline':isTurn?(state.phase==='draw'?'Drawing…':'Playing…'):move?summary:role||'Waiting');meta.title=[role,summary].filter(Boolean).join(' · ');
   const timerTrack=node('span','ru-seat-timer');timerTrack.append(node('span','ru-seat-progress'));
   e.append(name,count,meta,timerTrack);
   e.setAttribute('aria-label',`${x.name}, ${x.count} cards, ${x.bot?'AI':left?'left':offline?'offline':'human'}${isTurn?', playing':''}${justPlayed?', just played':''}, ${summary}. Show contributed cards`);if(isTurn)e.setAttribute('aria-current','true');return e;
  }));if(seatFocus!==undefined)$('players').querySelector(`[data-seat-index="${seatFocus}"]`)?.focus({preventScroll:true});}
  $('turn').textContent=state.stalled?'Match drawn':state.winner!==null?(state.winner===state.you?'You win!':`${playerName(state.winner)} wins`):connecting?'Reconnecting…':waiting?'Sending move…':own?'Your turn':`${playerName(state.turn)} is playing`;
  $('turn').style.setProperty('--ru-seat-color',seatColor(state.turn));
  $('round-state').textContent=over?'Match complete':state.you<0?'Watching · join next round':state.phase==='draw'?'Draw one card':state.source?.forced?`Auto-drew ${short(state.source.card)}`:state.source?.source==='pile'?`Took ${short(state.source.card)}`:state.source?.source==='stock'?'Drew from stock':'Meld cards, then discard';
  root.querySelector('.ru-turnbar').classList.toggle('is-own',own);
  root.querySelector('.ru-hand').classList.toggle('is-own',own);
  $('stock-count').textContent=state.stock?`${state.stock} left`:state.canDrawStock?'Ready':'Empty';
  $('stock-zone').classList.toggle('can-draw',draw&&state.canDrawStock);$('discard-zone').classList.toggle('can-draw',draw&&state.discard!==null);
  $('stock-zone').classList.toggle('is-advised',draw&&drawHint==='stock');$('discard-zone').classList.toggle('is-advised',draw&&drawHint==='pile');
  $('discard-note').textContent=state.discard!==null&&a.last?.discard===state.discard?`${playerName(a.last.player)} discarded`:draw&&state.discard!==null?'Tap to take':'Top card';
  const stock=card(null,{button:true,disabled:!draw||!state.canDrawStock,onClick:()=>submit({type:'draw',source:'stock'})});stock.setAttribute('aria-label',`Draw from stock, ${$('stock-count').textContent}`);$('stock').replaceChildren(stock);
  const discarded=state.discard===null?node('span','ru-muted','Empty'):card(state.discard,{button:true,disabled:!draw,onClick:()=>submit({type:'draw',source:'pile'})});
  if(state.discard!==null)discarded.setAttribute('aria-label',`Take ${label(state.discard)}`);$('discard').replaceChildren(discarded);
  if(state.discard!==null&&a.last?.discard===state.discard){discarded.style.setProperty('--ru-seat-color',seatColor(a.last.player));discarded.classList.add('ru-last-discard');}
  $('meld-count').textContent=p.melds.length?`(${p.melds.length})`:'';
  let targets=0;
  const meldScroll=$('melds').scrollTop;
  $('melds').replaceChildren(...p.melds.map((m,i)=>{
   const staged=i>=state.melds.length||m.cards.length!==state.melds[i]?.cards.length;
   const batch=play&&!choice?layoffOps(m,selection,i):null;
   const e=node('div','ru-meld'+(staged?' is-staged':'')+(batch?' is-target':suggestedTargets.has(i)?' is-suggested-target':'')),row=node('div','ru-meld-cards');
   e.dataset.meldIndex=String(i);const latest=m.cards.filter(c=>a.recentCards.has(c));
   const heading=node('small','ru-meld-heading'),ownerLabel=node('span','ru-meld-owner',`${playerName(m.owner)} · ${m.cards.every(c=>rank(c)===rank(m.cards[0]))?'SET':'RUN'}${staged?' · PENDING':''}`);ownerLabel.style.setProperty('--ru-seat-color',seatColor(m.owner));heading.append(ownerLabel);
   if(latest.length){const fresh=a.last?.ops?.some(o=>o.type==='meld'&&o.cards.every(c=>m.cards.includes(c))),tag=node('span','ru-meld-activity',fresh?`New · ${playerName(a.last.player)}`:`+${latest.length} ${playerName(a.last.player)}`);tag.style.setProperty('--ru-seat-color',seatColor(a.last.player));heading.append(tag);e.classList.add('is-recent');}
   e.append(heading);
   for(const c of [...m.cards].sort((a,b)=>rank(a)-rank(b)||suit(a)-suit(b))){const el=card(c);el.dataset.tableCard=String(c);const pending=!state.melds[i]?.cards.includes(c),actor=pending?state.you:a.contributors[c];
    if(Number.isInteger(actor)&&actor>=0){el.style.setProperty('--ru-seat-color',seatColor(actor));el.classList.add(pending?'ru-pending-card':'ru-attributed');el.setAttribute('aria-label',`${label(c)}, ${pending?'pending from':'played by'} ${playerName(actor)}`);el.title=el.getAttribute('aria-label');if(focusedSeat===actor&&!pending)el.classList.add('ru-contribution-focus');}
    else{el.classList.add('ru-unattributed');el.setAttribute('aria-label',`${label(c)}, contributor unknown`);el.title=el.getAttribute('aria-label');}
    if(a.recentCards.has(c)&&!pending)el.classList.add('ru-recent-card');row.append(el);}e.append(row);
   if(batch){targets++;const add=node('button','ru-meld-hit',selection.length===1?`Add ${short(selection[0])}`:`Add ${selection.length}`);add.type='button';add.setAttribute('aria-label',`Add ${selection.map(label).join(', ')} to ${playerName(m.owner)}’s ${m.cards.map(short).join(' ')}`);add.onclick=()=>stage(batch);e.append(add);}
   return e;
  }));
  if(!p.melds.length)$('melds').append(node('p','ru-empty','No melds yet.'));
  $('melds').scrollTop=meldScroll;
  $('table-hint').textContent=focusedSeat!==null?`${playerName(focusedSeat)} · ${Object.values(a.contributors).filter(i=>i===focusedSeat).length} cards`:targets?`${targets} compatible meld${targets===1?'':'s'}`:choice&&suggestedTargets.size?`${suggestedTargets.size} suggested target${suggestedTargets.size===1?'':'s'}`:'';
  $('own-seat').disabled=state.you<0;$('own-seat').title='Show your contributed cards';$('own-seat').setAttribute('aria-label','Show your contributed cards');$('own-seat').setAttribute('aria-pressed',String(focusedSeat===state.you));$('own-seat').style.setProperty('--ru-seat-color',seatColor(state.you));
  $('hand-count').textContent=state.you<0?'':`· ${p.hand.length}`;
  $('sort').hidden=state.you<0;
  $('hand').style.setProperty('--ru-hand-n',String(Math.max(1,p.hand.length)));
  const groupStarts=new Map(groups.flatMap(g=>g.cards.map((c,i)=>[c,{kind:g.kind,start:i===0,end:i===g.cards.length-1}])));
  $('hand').replaceChildren(...ordered.map(c=>{
   const e=card(c,{button:true,selected:selected.has(c),disabled:!play,onClick:()=>{suggestionIndex=-1;if(selected.has(c)){selected.delete(c);playSound('cardDeselect');}else{selected.add(c);playSound('cardSelect');}render();}});
   e.dataset.ruCard=String(c);const g=groupStarts.get(c);if(g?.kind){e.classList.add('ru-group-'+g.kind);if(g.start)e.classList.add('ru-group-start');if(g.end)e.classList.add('ru-group-end');}if(c===newCard)e.classList.add('is-new');
   const descriptions=[];if(c===newCard)descriptions.push('just drawn');
   if(play&&prefs.hints&&hints){
    if(hints.layCards.has(c)){e.classList.add('ru-hint-lay');descriptions.push('can add to a meld');}
    if(hints.meldCards.has(c)){e.classList.add('ru-hint-meld');descriptions.push('can form a meld');}
    if(!hints.layCards.has(c)&&!hints.meldCards.has(c)&&passivePairs.has(c)){e.classList.add('ru-hint-pair');descriptions.push('potential pair');}
   }
   if(descriptions.length)e.setAttribute('aria-label',`${label(c)}, ${descriptions.join(', ')}`);return e;
  }));
  if(focus!==undefined&&play)$('hand').querySelector(`[data-ru-card="${focus}"]`)?.focus({preventScroll:true});
  if(!p.hand.length)$('hand').append(node('p','ru-empty',state.you<0?'Watching this round. You can play the next one.':over?'No cards left.':'All cards played.'));
  $('sort').textContent=`Sort: ${sort}`;
  const batchChoice=!!choice&&choice.ops.length>0, meldSelected=play&&!choice&&valid(selection),empty=play&&!p.hand.length,one=play&&selection.length===1;
  const winDiscard=one&&p.hand.length===1&&selection[0]!==state.taken;
  const inspector=play&&prefs.hints&&!choice&&one?inspectCard(selection[0],p.hand,p.melds,state.discard):null;
  $('clear').hidden=!(play&&selection.length||draw&&drawHint);
  $('suggest').hidden=!prefs.suggest||!(draw&&!drawHint||play&&choices.length&&!empty&&(!choice||choices.length>1));$('suggest').disabled=false;$('suggest').textContent=choice?'Next':'Suggest';
  $('stage-suggestion').hidden=!play||!batchChoice;$('stage-suggestion').disabled=!play||!batchChoice;$('stage-suggestion').textContent=choice?`Stage ${choice.cards.length}`:'Stage';
  $('undo').hidden=!play||!batches.length||!!choice;$('undo').disabled=!play||!batches.length;
  $('meld').hidden=!meldSelected;$('meld').disabled=!meldSelected;$('meld').textContent=`Meld ${selection.length} cards`;
  $('discard-action').hidden=!play||empty||meldSelected||batchChoice;$('discard-action').disabled=!one||selection[0]===state.taken;
  $('discard-action').textContent=one?`Discard ${short(selection[0])}${winDiscard?' & win':''}`:'Discard';
  $('finish').hidden=!empty;$('finish').disabled=!empty;
  $('action-message').hidden=(active&&!draw)||over;$('action-message').textContent=connecting?'Reconnecting…':waiting?'Sending move…':draw?(drawHint==='stock'?'Suggested: draw stock':drawHint==='pile'?`Suggested: take ${short(state.discard)}`:state.history[0]?.recycledAfter?'Stock reshuffled · choose a pile':'Choose stock or discard'):`${playerName(state.turn)} is playing…`;
  $('show-results').hidden=!over;
  $('replay').hidden=!over||(online&&room?.host!==identity);$('replay').disabled=connecting||waiting;
  $('rematch-note').hidden=!over||!online||room?.host===identity;
  if(over)renderResults();
  $('hint').classList.toggle('is-suggestion',!!choice);
  $('hint').textContent=choice?`${suggestionIndex+1}/${choices.length} · ${suggestionText(choice,p)}`:over?(state.winner===state.you?'You emptied your hand. Nice play!':'Match finished.'):connecting?'Waiting for the connection.':waiting?'Waiting for server confirmation.':!own?'Waiting for your turn.':draw?'Choose a pile.':!p.hand.length?'Press Finish to win.':!selection.length?(choices.length?'Suggest finds a full turn.':'Select a tile or a set/run.'):targets?(meldSelected?'Meld or tap a highlighted group to add.':`Tap a highlighted group to add ${selection.length}.`):valid(selection)?'Valid meld.':selection.length===1?(selection[0]===state.taken?(targets?'Add this card to a highlighted meld, or use it in a set/run.':'You cannot immediately discard the card you took.'):(targets?'Add to a highlighted meld, or discard this card.':'Discard or select more tiles.')):'Choose 3+ matching or consecutive tiles.';
  if(inspector&&(inspector.melds||inspector.targets||inspector.outs))$('hint').textContent+=` · ${[inspector.melds?`${inspector.melds} melds`:null,inspector.targets?`${inspector.targets} adds`:null,inspector.outs?`${inspector.outs} possible outs`:null].filter(Boolean).join(' · ')}`;
  $('draft').textContent=ops.length?`${state.hand.length-p.hand.length} staged · ${p.hand.length?'discard':'finish'} to confirm`:'';
  const last=a.last,info=$('last');info.replaceChildren();renderRecent(a);
  if(last){
   info.append(node('strong','',playerName(last.player)),node('p','',last.draw==='pile'?`${last.forced?'Auto-drew':'Took'} ${short(last.took)}`:last.recycled?'Stock recycled · drew a card':'Drew from stock'));
   for(const op of last.ops){const cards=node('div','ru-last-cards');for(const c of op.type==='meld'?op.cards:[op.card])cards.append(card(c));info.append(node('small','',op.type==='meld'?'Melded':'Added'),cards);}
   if(last.discard!==null){const row=node('div','ru-last-cards');row.append(card(last.discard));info.append(node('small','','Discarded'),row);}else info.append(node('p','','Went out.'));
   if(last.recycledAfter)info.append(node('p','','Stock reshuffled automatically.'));
  }else{info.append(node('p','ru-muted','No completed turns yet.'));}
  $('history').replaceChildren(...state.history.map(h=>node('li','',`${playerName(h.player)} · ${describeMove(h)}`)));
 }
 function renderResults(){
  const rows=state.results??[],mine=rows.find(r=>r.id===state.players[state.you]?.id),list=$('results-list');
  $('result-kicker').textContent=state.stalled?(state.stallReason==='engine-error'?'Round stopped · engine error':state.stallReason==='no-progress'?'Draw · no progress in 3 rounds':state.stallReason==='no-draw'?'Draw · no cards to draw':state.stallReason==='turn-limit'?'Draw · turn limit':'Draw · ranked by remaining cards'):'Round complete';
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
 btn('own-seat',()=>{if(state?.you>=0)focusSeat(state.you);});
 for(const event of ['pointerdown','touchstart','wheel','keydown'])$('melds').addEventListener(event,()=>{lastMeldScroll=performance.now();},{passive:true});
 $('tools').addEventListener('click',e=>{if(e.target.closest('button'))$('tools').open=false;});
 document.addEventListener('pointerdown',e=>{if(!$('tools').contains(e.target))$('tools').open=false;});
 $('tools').addEventListener('keydown',e=>{if(e.key==='Escape'){$('tools').open=false;$('tools').querySelector('summary').focus();}});
 btn('clear',()=>{if(selected.size||drawHint)playSound('cardDeselect');selected.clear();suggestionIndex=-1;drawHint=null;render();});
 btn('open-results',openResults);btn('show-results',openResults);btn('close-results',()=>$('results-dialog').close());btn('result-exit',leave);
 for(const name of ['history','rules','settings']){const dialog=$(`${name}-dialog`);btn(`open-${name}`,()=>dialog.showModal());btn(`close-${name}`,()=>dialog.close());}
 for(const key of Object.keys(prefs))$('pref-'+key).addEventListener('change',()=>{prefs[key]=$('pref-'+key).checked;savePreferences(prefs);if(key==='suggest'&&!prefs.suggest){if(suggestionIndex>=0)selected.clear();suggestionIndex=-1;drawHint=null;}render();});
 btn('suggest',()=>{if(!prefs.suggest||!state||waiting||connecting)return;if(state.phase==='draw'){drawHint=drawAdvice(state);playSound('cardSelect');render();return;}if(!canStage())return;const {choices}=analysis(staged());if(choices.length){suggestionIndex=(suggestionIndex+1)%choices.length;const c=choices[suggestionIndex];selected=new Set(c.cards.length?c.cards:c.discard===null?[]:[c.discard]);playSound('cardSelect');render();}});
 btn('stage-suggestion',()=>{if(!canStage())return;const choice=analysis(staged()).choices[suggestionIndex];if(choice?.ops.length)stage(choice.ops,choice.discard);});$('room-seats').addEventListener('change',render);$('code').addEventListener('keydown',e=>{if(e.key==='Enter'&&!$('join').disabled)joinRoom();});btn('solo',()=>startLocal());btn('create',createRoom);btn('join',joinRoom);btn('start',()=>requestStart(Number($('room-seats').value)));btn('replay',()=>{if(mode==='local')startLocal(true);else requestStart(Math.max(room.seats,room.players.filter(p=>p.online).length));});btn('back',leave);btn('exit',()=>{if(state&&state.you>=0&&!state.stalled&&state.winner===null&&!confirm('Leave this table?'))return;leave();});btn('invite',async()=>{try{const u=new URL(location.href);u.searchParams.set('room',session.room);await navigator.clipboard.writeText(u.href);setStatus('Invite copied.');}catch{setStatus(`Room code: ${session.room}`);}});btn('sort',()=>{const before=capture(root);sort=sort==='smart'?'rank':sort==='rank'?'suit':'smart';render();animateChange(root,before,state,state);});btn('meld',()=>stage([{type:'meld',cards:[...selected]}]));btn('undo',()=>{if(!canStage()||!batches.length)return;const before=capture(root);ops.length=batches.pop();playSound('cardDeselect');selected.clear();suggestionIndex=-1;render();animateChange(root,before,state,state);setStatus('');});btn('discard-action',()=>{if(!canStage()||selected.size!==1)return;const discard=[...selected][0];if(discard!==state.taken)submit({type:'play',ops,discard});});btn('finish',()=>submit({type:'play',ops,discard:null}));
 setInterval(()=>{const remaining=state?.deadline?Math.max(0,Math.ceil((state.deadline-Date.now())/1000)):0;$('clock').textContent=state&&mode==='online'&&!state.stalled&&state.winner===null?`${remaining}s`:'';$('clock').classList.toggle('is-urgent',!!state&&mode==='online'&&remaining<=10);const active=root.querySelector('.ru-player.is-turn .ru-seat-progress');if(active){const actor=state?.players[state.turn],duration=actor?.bot||(mode==='online'&&!room?.players.some(p=>p.id===actor?.id))?1250:30000;active.style.width=mode==='online'||state?.players[state.turn]?.bot?`${Math.max(0,Math.min(100,(state.deadline-Date.now())/duration*100))}%`:'100%';}},100);const invite=new URL(location.href).searchParams.get('room');if(invite&&/^\d{6}$/.test(invite))$('code').value=invite;try{const saved=JSON.parse(sessionStorage.getItem('rummy-session')||'null');if(backend&&(saved?.key||saved?.token)&&/^\d{6}$/.test(saved.room)&&(!invite||invite===saved.room)){session=saved;mode='online';connect();}}catch{}render();if(!backend)setStatus('Online backend not configured. Local play is available.');
}
