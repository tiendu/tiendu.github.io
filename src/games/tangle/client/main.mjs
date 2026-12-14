import {geometryFor} from '../engine/geometry.mjs';
import {SPEC,pickInk} from '../engine/physics.mjs';
import {createGame,createSession} from '../engine/engine.mjs';
import catalogue from '../data/catalog.json';
import {readLocal,writeLocal,recordBest,readStats,resumeForSeed} from './storage.mjs';
import {camera} from './viewport.mjs';
import {createSound} from './audio.mjs';
import {createKinetic,panFor,pitchFor} from './kinetic.mjs';
import {createSupply} from './supply.mjs';
import {seedLabel} from './portable.mjs';
import {createLatticeFeedback} from './lattice-feedback.mjs';
const NS='http://www.w3.org/2000/svg';
const practice={id:'practice',d:'easy',paths:[[8,0,1],[25,9,10],[24,40]]};
const node=(tag,attrs={})=>{const e=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);return e;};
const timeText=ms=>{const cs=Math.floor(Math.max(0,ms)/10);return `${String(Math.floor(cs/6000)).padStart(2,'0')}:${String(Math.floor(cs/100)%60).padStart(2,'0')}.${String(cs%100).padStart(2,'0')}`;};
export function mountTangle(root=document.querySelector('[data-tangle]')){
 if(!root||root.dataset.mounted)return;root.dataset.mounted='true';
 const $=x=>root.querySelector(`[data-${x}]`),svg=$('board'),status=$('status'),reduced=matchMedia('(prefers-reduced-motion: reduce)'),fx=createKinetic(root,svg,reduced),lattice=createLatticeFeedback(svg),supply=createSupply(catalogue,{read:readLocal,write:writeLocal});
 let board,game,session,geometry,elements=[],busy=false,epoch=0,openEpoch=0,prefetchTimer=null,pending=null,started=null,elapsed=0,enabled=readLocal('sound',false)===true,haptics=readLocal('haptics',false)===true,stats=readStats(supply.ids()),last=readLocal('session'),activeRound=false;
 const sound=createSound({enabled:()=>enabled}),phase=()=>root.dataset.state,ms=()=>elapsed+(started===null?0:performance.now()-started);
 const play=(k,options={})=>{sound.play(k,options);if(haptics&&navigator.vibrate)try{navigator.vibrate(k==='victory'?[25,45,25]:k==='bonk'?15:8);}catch{}};
 function clock(){$('time').textContent=timeText(ms());}
 function startClock(){if(started===null&&!document.hidden&&phase()==='playing'&&!game.solved(session.state))started=performance.now();}
 function stopClock(){elapsed=ms();started=null;clock();}
 function save(){if(!activeRound||!session||board.id==='practice')return;last={id:board.id,elapsed:ms(),...session.snapshot()};writeLocal('session',last);}
 function setSeed(id){try{const url=new URL(location.href);if(id)url.searchParams.set('seed',id);else url.searchParams.delete('seed');if(url.href!==location.href)history.replaceState(history.state,'',url.href);}catch{}}
 function show(p){if(p!=='playing')lattice.clear();root.dataset.state=p;$('menu').hidden=p!=='menu';$('game').hidden=p==='menu';$('games').hidden=p!=='menu';$('menu-back').hidden=p==='menu';for(const name of ['ready','paused','result','loading'])$(name).hidden=name!==p;}
 function clearPrefetchTimer(){clearTimeout(prefetchTimer);prefetchTimer=null;}
 function cancelPrefetch(){clearPrefetchTimer();supply.cancel();}
 function prefetch(immediate=false){clearPrefetchTimer();if(!board||board.id==='practice'||document.hidden||!['playing','result'].includes(phase())||supply.busy)return;const d=board.d,token=epoch;
  // Aim for a buffer of three unplayed puzzles. One bounded
  // job, continued across victory and same-level Next, never a background loop.
  if(supply.pool(d).filter(b=>b.id!==board.id&&!Object.hasOwn(stats,b.id)).length>=3)return;
  const run=()=>{prefetchTimer=null;if(token===epoch&&['playing','result'].includes(phase())&&!document.hidden&&!supply.busy)void supply.fresh(d,stats);};
  if(immediate)run();else prefetchTimer=setTimeout(run,1800);
 }
 function menu(){openEpoch++;epoch++;cancelPrefetch();pending=null;stopClock();save();activeRound=false;busy=false;fx.clear();view.cancelGesture();sound.cancel();setSeed(null);show('menu');const valid=last&&supply.find(last.id);$('resume').hidden=!valid;if(valid)$('resume-meta').textContent=`${valid.d.toUpperCase()} · ${timeText(last.elapsed??0)}`;const n=Object.keys(stats).length;$('statistics').textContent=n?`${n} unique puzzles completed. Best time is stored per puzzle.`:'No completed puzzles yet.';}
 function update(){if(!game||!session)return;const best=stats[board.id];$('best').textContent=best?`Best ${timeText(best.elapsed)}`:'';const {remaining,tangled}=game.metrics(session.state),initial=game.metrics(game.initial).tangled,won=game.solved(session.state);$('left').textContent=String(tangled);$('count').textContent=`${remaining} strands · ${session.moves} moves · ${session.undoCount} undo`;$('progress').max=Math.max(1,initial);$('progress').value=Math.max(0,initial-tangled);$('undo').disabled=busy||phase()!=='playing'||!session.moves;$('undo-result').disabled=busy||!session.moves;$('restart').disabled=busy;$('pause').disabled=busy||won;$('new').disabled=busy;$('next').disabled=busy;svg.setAttribute('aria-busy',String(busy));}
 function applyPose(el,p){el.querySelector('.shaft').setAttribute('d',p.d);el.querySelector('.head').setAttribute('d',p.head);}
 function headPoint(m,offset){const b=m.at(m.length+offset),v=m.dir(m.length+offset);return [b[0]+SPEC.neck*v[0],b[1]+SPEC.neck*v[1]];}
 function render(){const active=document.activeElement?.closest?.('[data-arrow]')?.dataset.arrow;lattice.clear();svg.replaceChildren();elements=[];svg.classList.remove('inspecting');const grid=node('g',{'aria-hidden':'true',class:'lattice-nodes',stroke:'none'});for(const n of geometry.nodes)grid.append(node('circle',{cx:n.p[0],cy:n.p[1],r:.042,stroke:'none'}));svg.append(grid);
  for(let i=0;i<game.models.length;i++){if(session.state[i]<0)continue;const m=game.models[i],o=m.stops[session.state[i]],tip=headPoint(m,o),g=node('g',{tabindex:'0',role:'button','aria-label':`Move arrow ${i+1}`,'data-arrow':i});g.append(node('circle',{class:'head-focus',stroke:'none',cx:tip[0],cy:tip[1],r:.30}),node('path',{class:'shaft','stroke-width':SPEC.shaft}),node('path',{class:'head','stroke-width':SPEC.headStroke}));applyPose(g,m.pose(o));g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();sound.unlock();shoot(i);}});svg.append(g);elements[i]=g;}
  if(game.solved(session.state))for(const el of elements)if(el){el.removeAttribute('tabindex');el.removeAttribute('role');}if(active!==undefined){const focus=elements[Number(active)];if(focus?.hasAttribute('tabindex'))focus.focus({preventScroll:true});else svg.focus({preventScroll:true});}update();
 }
 function hit(p){if(!p||!game||busy||phase()!=='playing'||game.solved(session.state))return null;const matrix=svg.getScreenCTM();if(!matrix)return null;const q=new DOMPoint(p.x,p.y).matrixTransform(matrix.inverse()),scale=Math.hypot(matrix.a,matrix.b),ids=session.state.flatMap((s,i)=>s>=0?[i]:[]),shapes=game.models.map((m,i)=>session.state[i]>=0?{ink:m.ink(session.state[i])}:null);return pickInk(shapes,ids,[q.x,q.y],Math.min(.40,12/Math.max(scale,1)));}
 function preview(p){for(const el of elements)el?.classList.remove('preview','inspected');svg.classList.remove('inspecting');const id=hit(p);if(id===null){lattice.clearPreview();return;}elements[id]?.classList.add('preview');lattice.showPreview(game.models[id],session.state[id],geometry.rings.length);}
 const view=camera(svg,{onTap:p=>{const id=hit(p);if(id===null)return false;sound.unlock();shoot(id);return true;},onChange:z=>{$('reset-view').hidden=z<=1.001;},onPreview:preview,onInspect:p=>{const id=hit(p);if(id===null)return false;svg.classList.add('inspecting');elements[id]?.classList.add('inspected');lattice.showPreview(game.models[id],session.state[id],geometry.rings.length);play('preview');return true;}});
 function load(row,saved=null,immediate=false){epoch++;clearPrefetchTimer();supply.cancelUnless(row.id==='practice'?null:row.d);fx.clear();view.cancelGesture();activeRound=false;busy=false;started=null;elapsed=0;board=row;geometry=geometryFor(row.d);game=createGame(geometry,row.paths);session=createSession(game);let restoreFailed=false;
  if(saved){try{if(!Number.isFinite(saved.elapsed)||saved.elapsed<0)throw Error('Invalid time');session.restore(saved);elapsed=saved.elapsed;}catch{restoreFailed=true;}}
  $('mode').textContent=row.id==='practice'?'TUTORIAL':row.d.toUpperCase();root.dataset.tutorial=String(row.id==='practice');$('seed').textContent=seedLabel(row.id);$('replace-note').hidden=!last||last.id===row.id||row.id==='practice';view.fit(geometry.rings.length);setSeed(row.id);status.textContent=restoreFailed?'Saved round could not be restored.':'Untangle every strand.';show('ready');render();clock();
  if(saved&&!restoreFailed){activeRound=true;setSeed(board.id);show('playing');if(game.solved(session.state))victory(false);else{startClock();prefetch();}}
  else if(immediate)begin(false);
 }
 function begin(animate=true){if(phase()!=='ready')return;activeRound=true;setSeed(board.id);show('playing');render();const token=epoch;const done=()=>{if(token!==epoch)return;busy=false;update();if(document.hidden)pause();else startClock();save();prefetch();};
  if(animate&&!reduced.matches){busy=true;update();const live=new Map(),models=new Map();for(let id=0;id<elements.length;id++)if(elements[id]){live.set(id,elements[id]);models.set(id,{tip:headPoint(game.models[id],game.models[id].stops[session.state[id]])});}fx.assemble(live,models,done);}else done();
 }
 function victory(record=true){const token=epoch;clearPrefetchTimer();stopClock();busy=true;update();status.textContent='UNTANGLED.';if(record){play('victory');fx.mascot('victory');}save();prefetch(true);
  const rings=[...new Set(game.models.flatMap((m,i)=>session.state[i]>=0?[m.ring]:[]))];const overlay=node('g',{class:'tangle-finale','aria-hidden':'true'});for(const r of rings)overlay.append(node('circle',{r,cx:0,cy:0,fill:'none','stroke-width':SPEC.shaft}));svg.append(overlay);
  const finish=()=>{if(token!==epoch)return;for(const el of elements)el?.remove();overlay.remove();busy=false;$('final').textContent=timeText(elapsed);$('seal-level').textContent=board.id==='practice'?'TUTORIAL':board.d.toUpperCase();$('seal-clear').textContent='UNTANGLED';$('result-meta').textContent=`${session.moves} moves · ${session.undoCount} undo`;$('result-best').textContent=stats[board.id]?`Best ${timeText(stats[board.id].elapsed)}`:'';$('result-status').textContent='';show('result');update();};
  if(reduced.matches||!record||typeof overlay.animate!=='function'){finish();return;}const animations=[];for(const el of elements)if(el){animations.push(el.querySelector('.head').animate([{opacity:1},{opacity:0}],{duration:200,fill:'forwards'}));animations.push(el.querySelector('.shaft').animate([{opacity:1},{opacity:0}],{duration:700,delay:200,fill:'forwards'}));}
  animations.push(overlay.animate([{opacity:0},{opacity:.65,offset:.4},{opacity:0}],{duration:900,fill:'forwards'}));Promise.allSettled(animations.map(a=>a.finished)).then(finish);
 }
 function shoot(id){if(!game||busy||phase()!=='playing'||game.solved(session.state)||session.state[id]<0)return;const model=game.models[id],start=model.stops[session.state[id]],before=game.metrics(session.state),m=session.move(id),el=elements[id],tip=headPoint(model,start),radius=geometry.rings.length,space={pan:panFor(tip[0],radius),pitch:pitchFor(Math.hypot(...tip),radius),length:model.length};preview(null);lattice.clear();
  if(m.kind==='blocked'){play('bonk',space);fx.mascot('bonk');fx.recoil(model.dir(model.length+start));status.textContent='Blocked before the next checkpoint.';lattice.bonk(model,m.to,radius,elements[m.blocker]);el?.classList.add('bonk');setTimeout(()=>el?.classList.remove('bonk'),160);return;}if(m.kind==='noop')return;startClock();play('shot',space);if(game.solved(session.state)){stopClock();if(board.id!=='practice'){stats=recordBest(stats,board.id,elapsed,session.moves,session.undoCount);writeLocal('stats',stats);}}save();
  const done=()=>{fx.endWake(id);busy=false;render();if(game.metrics(session.state).tangled<before.tangled)fx.counter($('left'));if(game.solved(session.state)){victory();return;}if(m.kind==='shift'){play('bonk',space);fx.mascot('bonk');lattice.bonk(model,m.to,radius,elements[m.blocker]);}if(document.hidden)pause();else startClock();status.textContent=m.kind==='shift'?'Shifted.':m.kind==='straighten'?'Straightened.':'Escaped.';};
  if(reduced.matches){done();return;}busy=true;el.classList.add('in-flight');el.querySelector('.head-focus').setAttribute('opacity','0');update();const token=epoch,t0=performance.now(),travel=Math.max(0,m.offset-start),duration=Math.max(150,Math.min(1050,travel*85)),fade=m.kind==='straighten'?160:0;
  function frame(now){if(token!==epoch)return;const dt=now-t0,q=Math.min(1,dt/duration),ease=q*q*(3-2*q),pose=model.pose(start+travel*ease);applyPose(el,pose);if(dt<duration)fx.wake(id,pose,now);if(dt>duration&&fade)el.style.opacity=String(Math.max(0,1-(dt-duration)/fade));if(dt<duration+fade)requestAnimationFrame(frame);else done();}requestAnimationFrame(frame);
 }
 function pause(){if(!game||busy||phase()!=='playing'||game.solved(session.state))return;stopClock();save();cancelPrefetch();show('paused');update();}
 function resume(){if(phase()!=='paused')return;show('playing');startClock();update();prefetch();}
 function undo(){if(!busy&&session&&['playing','result'].includes(phase())&&session.undo()){show('playing');startClock();play('preview');status.textContent='Move undone.';render();save();prefetch();}}
 function loading(title,note,failed=false){show('loading');$('loading-title').textContent=title;$('loading-note').textContent=note;$('retry').hidden=!failed;$('repeat').hidden=!failed||!pending?.d;}
 async function open({d=null,id=null,saved=null,replay=false,exclude=null}={}){const token=++openEpoch;clearPrefetchTimer();if(activeRound){stopClock();save();activeRound=false;}busy=false;epoch++;fx.clear();pending={d,id,saved,replay,exclude};let row=id==='practice'?practice:id?supply.find(id):supply.pick(d,stats,exclude,replay);
  supply.cancelUnless(row===practice?null:row?.d??d);
  if(row===practice){load(row);pending=null;return;}
  if(row&&!row.moves){load(row,saved);pending=null;return;}
  loading(row?'Opening puzzle…':'Making a mess…',row?'Verifying the puzzle.':'Generating a new verified puzzle.');
  if(row)row=await supply.validate(row);else if(!id&&!replay)row=await supply.fresh(d,stats);
  if(token!==openEpoch)return;if(row){try{load(row,saved);pending=null;return;}catch{}}
  loading('No puzzle ready.',id?'This seed is unknown or could not be verified.':'No new puzzle passed the search budget. Try again, or explicitly replay an existing puzzle.',true);
 }
 function next(){if(!busy)void open({d:board.d,exclude:board.id});}
 for(const b of root.querySelectorAll('[data-level]'))b.addEventListener('click',()=>{sound.unlock();void open({d:b.dataset.level});});
 $('practice').addEventListener('click',()=>void open({id:'practice'}));$('resume').addEventListener('click',()=>{if(last)void open({id:last.id,saved:last});});$('menu-back').addEventListener('click',menu);$('cancel-open').addEventListener('click',menu);$('retry').addEventListener('click',()=>{if(pending)void open(pending);});$('repeat').addEventListener('click',()=>{if(pending?.d)void open({d:pending.d,replay:true,exclude:null});});$('start').addEventListener('click',()=>{sound.unlock();begin();});$('pause').addEventListener('click',pause);$('continue').addEventListener('click',resume);$('reset-view').addEventListener('click',view.reset);
 $('undo').addEventListener('click',undo);$('undo-result').addEventListener('click',undo);$('restart').addEventListener('click',()=>{if(!busy)load(board,null,true);});$('replay').addEventListener('click',()=>{if(!busy)load(board,null,true);});$('next').addEventListener('click',next);$('new').addEventListener('click',next);
 async function copy(link){const url=new URL(location.href);url.searchParams.set('seed',board.id);const value=link?url.href:board.id,el=phase()==='result'?$('result-status'):status;try{await navigator.clipboard.writeText(value);el.textContent=link?'Puzzle link copied.':'Seed copied.';}catch{el.textContent='Copy this '+(link?'link: ':'seed: ')+value;}}
 $('share').addEventListener('click',()=>copy(true));$('share-result').addEventListener('click',()=>copy(true));$('copy').addEventListener('click',()=>copy(false));
 $('seed-form').addEventListener('submit',e=>{e.preventDefault();let id=$('seed-input').value.trim();try{if(/^https?:\/\//i.test(id))id=new URL(id).searchParams.get('seed');}catch{}if(id)void open({id,saved:resumeForSeed(id,last)});});
 function soundLabel(){$('sound').textContent=`Sound: ${enabled?'on':'off'}`;$('sound').setAttribute('aria-pressed',String(enabled));}$('sound').addEventListener('click',()=>{enabled=!enabled;writeLocal('sound',enabled);soundLabel();if(enabled){sound.unlock();play('preview');}else sound.cancel();});soundLabel();
 const hb=$('haptics');hb.hidden=typeof navigator.vibrate!=='function';const hapticLabel=()=>{hb.textContent=`Haptics: ${haptics?'on':'off'}`;hb.setAttribute('aria-pressed',String(haptics));};hb.addEventListener('click',()=>{haptics=!haptics;writeLocal('haptics',haptics);hapticLabel();});hapticLabel();
 document.addEventListener('visibilitychange',()=>{if(document.hidden){cancelPrefetch();if(phase()==='playing'){if(!busy)pause();else{stopClock();save();}}}else if(game&&!busy){if(phase()==='playing'){startClock();prefetch();}else if(phase()==='result')prefetch(true);}});window.addEventListener('pagehide',()=>{cancelPrefetch();if(activeRound){stopClock();save();}});window.addEventListener('pageshow',()=>{if(game&&phase()==='playing'&&!busy)startClock();});
 setInterval(()=>{if(phase()==='playing')clock();},70);setInterval(()=>{if(activeRound&&!busy&&phase()==='playing'&&started!==null)save();},1000);
 const seed=new URL(location.href).searchParams.get('seed');menu();if(seed)void open({id:seed,saved:resumeForSeed(seed,last)});
}
