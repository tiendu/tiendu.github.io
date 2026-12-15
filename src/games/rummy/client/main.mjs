import {startTable,view,act,auto,done,preview} from '../core/table.mjs';
import {valid,rank,suit} from '../core/engine.mjs';
import {card,label,RANKS,SUITS} from '../../shared/cards/render.mjs';
import {roomSocketURL} from '../../shared/client/rooms.mjs';
const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
const short=c=>c==null?'—':`${RANKS[c%13]}${SUITS[Math.floor(c/13)]}`;
export function mountRummy(root=document.querySelector('[data-rummy]')){
 if(!root||root.dataset.mounted)return;root.dataset.mounted='1';const $=s=>root.querySelector(`[data-${s}]`),backend=root.dataset.backend.replace(/\/$/,'');
 let local=null,state=null,room=null,identity=null,socket=null,session=null,mode=null,timer=null,retry=null,attempt=0,waiting=false,connecting=false,selected=new Set(),ops=[],sort='rank',newCard=null,suggestionIndex=0;
 const setStatus=s=>{$('status').textContent=s;};const btn=(s,fn)=>$(s).addEventListener('click',fn);const node=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;};
 function saveSession(){try{if(session)sessionStorage.setItem('rummy-session',JSON.stringify(session));else sessionStorage.removeItem('rummy-session');}catch{}}
 function resetDraft(){selected.clear();ops=[];suggestionIndex=0;newCard=null;}
 function playerName(i){return i===state?.you?'You':state?.players[i]?.name??'Player';}
 function stop(){clearTimeout(timer);clearTimeout(retry);timer=retry=null;const old=socket;socket=null;if(old)old.close();mode=null;local=null;state=null;room=null;identity=null;session=null;waiting=connecting=false;attempt=0;resetDraft();saveSession();render();}
 function receive(s){if(!state||!s||state.rev!==s.rev||state.phase!==s.phase||state.turn!==s.turn||state.winner!==s.winner||state.stalled!==s.stalled){resetDraft();}if(state&&s&&state.you===s.you&&state.turn===s.turn&&s.you===s.turn&&state.phase==='draw'&&s.phase==='play')newCard=s.hand.find(c=>!state.hand.includes(c))??null;state=s;waiting=false;render();}
 function localUpdate(){receive(view(local,'local'));clearTimeout(timer);if(!done(local)&&local.players[local.g.turn].bot)timer=setTimeout(()=>{try{auto(local,random);localUpdate();}catch(e){setStatus(e.message);}},1250);}
 function startLocal(){stop();mode='local';local=startTable([{id:'local',name:$('name').value.trim().slice(0,16)||'You'}],Number($('seats').value),random);localUpdate();setStatus('');}
 function send(msg){if(!socket||socket.readyState!==1){setStatus('Reconnecting…');return false;}socket.send(JSON.stringify(msg));return true;}
 function submit(msg){if(!state||waiting)return;try{if(mode==='local'){act(local,'local',{...msg,rev:state.rev},random);localUpdate();}else if(send({...msg,rev:state.rev})){waiting=true;render();}setStatus('');}catch(e){setStatus(e.message);}}
 function connect(){if(mode!=='online'||!session)return;clearTimeout(retry);connecting=true;render();const ws=new WebSocket(roomSocketURL(backend,session.room,'rummy'));socket=ws;ws.onopen=()=>{if(socket!==ws)return;send({type:'join',name:session.name,key:session.key,token:session.token});};ws.onmessage=e=>{if(socket!==ws)return;let m;try{m=JSON.parse(e.data);}catch{return;}if(m.type==='identity'){identity=m.you;session.key=m.key;delete session.token;saveSession();attempt=0;connecting=false;setStatus('');}else if(m.type==='state'){room=m;connecting=false;receive(m.table);}else if(m.type==='error'){waiting=false;setStatus(m.error);if(!identity){stop();setStatus(m.error);}else render();}};ws.onclose=e=>{if(socket!==ws)return;socket=null;waiting=false;connecting=true;render();if(e.code===1000||e.code===1008||attempt>=7){stop();setStatus('Room disconnected. Join again.');return;}setStatus('Reconnecting…');retry=setTimeout(connect,Math.min(8000,500*2**attempt++));};ws.onerror=()=>{};}
 async function createRoom(){if(!backend||connecting)return;$('room-seats').value=$('seats').value;connecting=true;render();try{const r=await fetch(`${backend}/rummy/rooms`,{method:'POST'});if(!r.ok)throw Error(await r.text());const x=await r.json();session={room:x.room,token:x.token,name:$('name').value.trim()||'Player'};mode='online';saveSession();connect();}catch(e){connecting=false;render();setStatus(e.message);}}
 function joinRoom(){if(!backend||connecting)return;const code=$('code').value.trim();if(!/^\d{6}$/.test(code)){setStatus('Enter a six-digit room code.');return;}session={room:code,name:$('name').value.trim()||'Player'};mode='online';saveSession();connect();}
 function staged(){return preview(state.hand,state.melds,ops,state.you);}
 function stage(op){try{const p=preview(state.hand,state.melds,[...ops,op],state.you);ops.push(op);selected.clear();render();if(!p.hand.length)setStatus('Your hand is empty. Press Finish to win.');else setStatus('');}catch(e){setStatus(e.message);}}
 // Enumerate small, visible-only hand subsets. Suggestions select cards; never play a move.
 function suggestions(hand){
  const choices=[];
  for(let mask=0;mask<2**hand.length;mask++){
   const cards=hand.filter((_,i)=>mask&(1<<i));
   if(cards.length>=3&&valid(cards))choices.push(cards);
  }
  return choices.sort((a,b)=>b.length-a.length||a.join(',').localeCompare(b.join(',')));
 }
 function describeMove(h){
  const plays=h.ops.map(o=>o.type==='meld'?`melded ${o.cards.map(short).join(' ')}`:`added ${short(o.card)}`);
  return [h.draw==='pile'?`took ${short(h.took)}`:'drew from stock',...plays,h.discard===null?'went out':`discarded ${short(h.discard)}`].join(' · ');
 }
 function render(){
  const online=mode==='online',over=!!state&&(state.stalled||state.winner!==null),own=!!state&&state.you===state.turn&&!over;
  const active=own&&!waiting&&!connecting,play=active&&state.phase==='play',draw=active&&state.phase==='draw';
  $('menu').hidden=!!mode;$('lobby').hidden=!online||!!state;$('board').hidden=!state;
  $('mode-label').textContent=online?`Room ${session?.room??''}`:mode==='local'?'Local table':'2–6 players';
  $('open-history').hidden=!state;$('exit').hidden=!state;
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
  const ordered=[...p.hand].sort((a,b)=>sort==='rank'?rank(a)-rank(b)||suit(a)-suit(b):a-b);
  const choices=play?suggestions(ordered):[];
  $('players').style.setProperty('--ru-seats',String(state.players.length));
  $('players').replaceChildren(...state.players.map((x,i)=>{
   const isTurn=i===state.turn&&!over;
   const e=node('div','ru-player'+(isTurn?' is-turn':'')+(x.count===1&&i!==state.you?' is-danger':''));
   const tag=isTurn?(x.bot?'AI · Playing':'Playing'):x.bot?'AI':online&&!room?.players.find(y=>y.id===x.id)?.online?'Offline':i===state.you?'Your seat':'Waiting';
   e.append(node('strong','',i===state.you?'You':x.name),node('span','ru-count',String(i===state.you?p.hand.length:x.count)),node('small','',tag));
   e.setAttribute('aria-label',`${playerName(i)}, ${i===state.you?p.hand.length:x.count} cards, ${tag}`);if(isTurn)e.setAttribute('aria-current','true');return e;
  }));
  $('turn').textContent=state.stalled?'Match drawn':state.winner!==null?(state.winner===state.you?'You win!':`${playerName(state.winner)} wins`):connecting?'Reconnecting…':waiting?'Sending move…':own?'Your turn':`${playerName(state.turn)} is playing`;
  $('round-state').textContent=over?'Match complete':state.phase==='draw'?'Draw one card':'Meld cards, then discard';
  root.querySelector('.ru-turnbar').classList.toggle('is-own',own);
  root.querySelector('.ru-hand').classList.toggle('is-own',own);
  $('step-draw').classList.toggle('is-current',!over&&state.phase==='draw');$('step-draw').classList.toggle('is-done',!over&&state.phase==='play');
  $('step-play').classList.toggle('is-current',!over&&state.phase==='play');
  $('stock-count').textContent=state.stock?`${state.stock} cards`:state.canDrawStock?'Recycle discard':'Empty';
  $('stock-zone').classList.toggle('can-draw',draw&&state.canDrawStock);$('discard-zone').classList.toggle('can-draw',draw&&state.discard!==null);
  $('discard-note').textContent=draw&&state.discard!==null?'Tap to take':'Top card';
  const stock=card(null,{button:true,disabled:!draw||!state.canDrawStock,onClick:()=>submit({type:'draw',source:'stock'})});stock.setAttribute('aria-label','Draw from stock');$('stock').replaceChildren(stock);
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
   for(const c of [...m.cards].sort((a,b)=>rank(a)-rank(b)||suit(a)-suit(b)))row.append(card(c));e.append(row);
   if(target){targets++;const add=node('button','',`Add ${short(selection[0])}`);add.type='button';add.onclick=()=>stage({type:'lay',index:i,card:selection[0]});e.append(add);}
   return e;
  }));
  if(!p.melds.length)$('melds').append(node('p','ru-empty','Melds appear here as players lay down cards.'));
  $('melds').scrollTop=meldScroll;
  $('table-hint').textContent=targets?`${targets} compatible meld${targets===1?'':'s'}`:'';
  $('hand-count').textContent=`· ${p.hand.length}`;
  $('hand').style.setProperty('--ru-hand-n',String(Math.max(1,p.hand.length)));
  $('hand').replaceChildren(...ordered.map(c=>{
   const e=card(c,{button:true,selected:selected.has(c),disabled:!play,onClick:()=>{if(selected.has(c))selected.delete(c);else selected.add(c);render();}});
   e.dataset.ruCard=String(c);if(c===newCard){e.classList.add('is-new');e.setAttribute('aria-label',`${label(c)}, just drawn`);}return e;
  }));
  if(focus!==undefined&&play)$('hand').querySelector(`[data-ru-card="${focus}"]`)?.focus({preventScroll:true});
  if(!p.hand.length)$('hand').append(node('p','ru-empty',over?'No cards left.':'All cards played.'));
  $('sort').textContent=`Sort: ${sort}`;
  $('suggest').disabled=!choices.length;$('suggest').textContent=choices.length>1?`Find (${choices.length})`:'Find meld';
  $('meld').disabled=!play||!valid(selection);$('meld').textContent=valid(selection)?`Meld ${selection.length}`:'Meld';
  $('discard-action').disabled=!play||selection.length!==1||selection[0]===state.taken;
  $('discard-action').textContent=selection.length===1?`Discard ${short(selection[0])}`:'Discard';$('discard-action').hidden=play&&!p.hand.length;
  $('undo').disabled=!play||!ops.length;$('finish').hidden=!play||p.hand.length>0;
  $('replay').hidden=!over||(online&&room?.host!==identity);
  $('hint').textContent=over?(state.winner===state.you?'You emptied your hand. Nice play!':'Match finished.'):connecting?'Waiting for the connection.':waiting?'Waiting for server confirmation.':!own?'Waiting for your turn.':draw?'Tap stock or discard to draw.':!p.hand.length?'Press Finish to win.':!selection.length?'Select a card to discard, or select a set/run.':valid(selection)?'Valid meld. Press Meld to stage it.':selection.length===1?(selection[0]===state.taken?(targets?'Add this card to a highlighted meld, or use it in a set/run.':'You cannot immediately discard the card you took.'):(targets?'Add to a highlighted meld, or discard this card.':'Discard this card, or select more cards to meld.')):'Select 3+ matching or consecutive cards.';
  $('draft').textContent=ops.length?`${ops.length} pending · ${p.hand.length?'discard':'finish'} to confirm`:'';
  const last=state.history[0],info=$('last'),recent=$('recent');info.replaceChildren();recent.replaceChildren();
  if(last){
   recent.append(node('strong','',`${playerName(last.player)}: `),document.createTextNode(describeMove(last)));
   info.append(node('strong','',playerName(last.player)),node('p','',last.draw==='pile'?`Took ${short(last.took)}`:'Drew from stock'));
   for(const op of last.ops){const cards=node('div','ru-last-cards');for(const c of op.type==='meld'?op.cards:[op.card])cards.append(card(c));info.append(node('small','',op.type==='meld'?'Melded':'Added'),cards);}
   if(last.discard!==null){const row=node('div','ru-last-cards');row.append(card(last.discard));info.append(node('small','','Discarded'),row);}else info.append(node('p','','Went out.'));
  }else{recent.append(node('span','','Waiting for the first completed turn.'));info.append(node('p','ru-muted','No completed turns yet.'));}
  if(state.source&&!over){const line=node('span','',` · ${playerName(state.source.player)} drew ${state.source.source==='stock'?'from stock':short(state.source.card)}`);recent.append(line);}
  $('history').replaceChildren(...state.history.map(h=>node('li','',`${playerName(h.player)} · ${describeMove(h)}`)));
 }
 for(const name of ['history','rules']){const dialog=$(`${name}-dialog`);btn(`open-${name}`,()=>dialog.showModal());btn(`close-${name}`,()=>dialog.close());}
 btn('suggest',()=>{if(!state)return;const options=suggestions(staged().hand.sort((a,b)=>sort==='rank'?rank(a)-rank(b)||suit(a)-suit(b):a-b));if(options.length){selected=new Set(options[suggestionIndex++%options.length]);render();}});$('room-seats').addEventListener('change',render);$('code').addEventListener('keydown',e=>{if(e.key==='Enter'&&!$('join').disabled)joinRoom();});btn('solo',startLocal);btn('create',createRoom);btn('join',joinRoom);btn('start',()=>send({type:'start',seats:Number($('room-seats').value)}));btn('replay',()=>{if(mode==='local')startLocal();else send({type:'start',seats:room.seats});});btn('back',()=>{send({type:'leave'});stop();});btn('exit',()=>{send({type:'leave'});stop();});btn('invite',async()=>{try{const u=new URL(location.href);u.searchParams.set('room',session.room);await navigator.clipboard.writeText(u.href);setStatus('Invite copied.');}catch{setStatus(`Room code: ${session.room}`);}});btn('sort',()=>{sort=sort==='rank'?'suit':'rank';render();});btn('meld',()=>stage({type:'meld',cards:[...selected]}));btn('undo',()=>{ops.pop();selected.clear();render();});btn('discard-action',()=>submit({type:'play',ops,discard:[...selected][0]}));btn('finish',()=>submit({type:'play',ops,discard:null}));
 setInterval(()=>{const remaining=state?.deadline?Math.max(0,Math.ceil((state.deadline-Date.now())/1000)):0;$('clock').textContent=state&&mode==='online'&&!state.stalled&&state.winner===null?`${remaining}s`:'';$('clock').classList.toggle('is-urgent',!!state&&mode==='online'&&remaining<=10);},250);const invite=new URL(location.href).searchParams.get('room');if(invite&&/^\d{6}$/.test(invite))$('code').value=invite;try{const saved=JSON.parse(sessionStorage.getItem('rummy-session')||'null');if(backend&&saved?.key&&(!invite||invite===saved.room)){session=saved;mode='online';connect();}}catch{}render();if(!backend)setStatus('Online backend not configured. Local play is available.');
}
