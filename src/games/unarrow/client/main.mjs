import { buildPuzzle, canEscape, occupancy, newSeed, dailySeed, normalizeSeed, tutorialSeed, tutorialLevel, TUTORIALS, PENALTY } from '../puzzle.mjs';
const NS = 'http://www.w3.org/2000/svg';
const PROGRESS = 'unarrow:u2:tutorial';
const BEST = 'unarrow:u2:best';
const HELP = [
  'Tap an arrow to slide it out in the direction of its tip.',
  'If another arrow blocks the tip, remove that one first.',
  'Bent arrows follow their own path. Only the tip decides the exit.',
  'Look for an open line to the edge. Every correct move helps.',
  'Clear this board, then race the clock on endless puzzles.',
];
function read(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Private browsing / quota. */ } }
function time(ms) {
  const cs=Math.floor(ms/10);
  return `${String(Math.floor(cs/6000)).padStart(2,'0')}:${String(Math.floor(cs/100)%60).padStart(2,'0')}.${String(cs%100).padStart(2,'0')}`;
}
function svg(tag, attrs={}) { const e=document.createElementNS(NS,tag); for(const [k,v] of Object.entries(attrs)) e.setAttribute(k,v); return e; }
const points = cells => cells.map(p=>p.join(',')).join(' ');
function shape(g, cells, [dx,dy]) {
  const [x,y]=cells.at(-1), tip=[x+dx*.30,y+dy*.30], back=[x-dx*.17,y-dy*.17];
  g.querySelector('.shaft').setAttribute('points',points(cells));
  g.querySelector('.hit').setAttribute('points',points([...cells,tip]));
  g.querySelector('.head').setAttribute('points',points([tip,[back[0]-dy*.25,back[1]+dx*.25],[back[0]+dy*.25,back[1]-dx*.25]]));
}
function segment(a, offset, size) {
  const cells=a.cells, len=cells.length-1, [dx,dy]=a.direction, [hx,hy]=cells.at(-1);
  const at=s=>{ if(s>=len) return [hx+(s-len)*dx,hy+(s-len)*dy]; const i=Math.floor(s), f=s-i; return cells[i].map((v,j)=>v+(cells[i+1][j]-v)*f); };
  const end=offset+len, out=[at(offset)];
  for(let i=Math.floor(offset)+1;i<len&&i<end;i++) out.push(cells[i]);
  if(offset<len&&len<end) out.push(cells[len]);
  out.push(at(end)); return out;
}
export function mountUnarrow() {
  const root=document.querySelector('[data-unarrow]');
  if(!root||root.dataset.mounted) return;
  root.dataset.mounted='true';
  const $=name=>root.querySelector(`[data-${name}]`), board=$('board');
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  let puzzle, active, errors, start, finish, epoch=0, timer=0, scoreText='';
  let progress=Math.max(0,Math.min(TUTORIALS,Number(read(PROGRESS,0))||0));
  const elapsed=()=>start===null?0:(finish??performance.now())-start;
  const score=()=>elapsed()+errors*PENALTY;
  const status=s=>{$('status').textContent=s;};
  function update() { $('time').textContent=time(score()); $('left').textContent=String(active.length); $('errors').textContent=String(errors); }
  function stop() { clearInterval(timer); timer=0; }
  function begin() { if(start!==null)return; start=performance.now(); timer=setInterval(update,40); }
  function link() { const u=new URL(location.href); u.search=''; u.hash=''; u.searchParams.set('seed',puzzle.seed); return u.href; }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); status('Copied.'); }
    catch { window.prompt('Copy this text:',text); }
  }
  function render() {
    board.replaceChildren(); const n=puzzle.size;
    board.setAttribute('viewBox',`-.65 -.65 ${n+.3} ${n+.3}`);
    for(const a of active) {
      const g=svg('g',{class:'unarrow-arrow',tabindex:'0',role:'button','aria-label':`Arrow ${a.id+1}, points ${['right','down','left','up'][[[1,0],[0,1],[-1,0],[0,-1]].findIndex(d=>d[0]===a.direction[0]&&d[1]===a.direction[1])]}`});
      g.append(svg('polyline',{class:'hit'}),svg('polyline',{class:'shaft'}),svg('polygon',{class:'head'}));
      shape(g,a.cells,a.direction);
      g.addEventListener('click',()=>fire(a,g));
      g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();fire(a,g);}});
      board.append(g);
    }
  }
  function complete() {
    finish=performance.now(); stop(); update();
    const level=tutorialLevel(puzzle.seed);
    const result=score();
    $('final').textContent=time(result);
    $('result-meta').textContent=`${errors} ${errors===1?'mistake':'mistakes'} · +${errors*PENALTY/1000}s penalty`;
    if(level) {
      progress=Math.max(progress,level); write(PROGRESS,progress);
      $('best').textContent=level===TUTORIALS?'Tutorial complete.':'Tutorial cleared.';
      $('next').textContent=level===TUTORIALS?'Start playing →':'Next lesson →';
    } else {
      let records=read(BEST,{}); if(!records||typeof records!=='object'||Array.isArray(records))records={};
      const previous=records[puzzle.seed];
      const best=!Number.isFinite(previous)||result<previous;
      if(best){delete records[puzzle.seed];records[puzzle.seed]=result;const keys=Object.keys(records);for(const k of keys.slice(0,Math.max(0,keys.length-250)))delete records[k];write(BEST,records);}
      $('best').textContent=best?'Personal best.':`Best: ${time(previous)}`;
      $('next').textContent='Next puzzle →';
    }
    scoreText=`Unarrow · ${puzzle.seed}\n${time(result)} · ${errors} mistakes\n${link()}`;
    status('All arrows cleared.'); $('result').hidden=false; $('result-heading').focus({preventScroll:true});
  }
  function fire(a,g) {
    if(finish!==null||!active.includes(a))return;
    begin();
    if(!canEscape(a,occupancy(active,puzzle.size),puzzle.size)) {
      errors++;update();status('Blocked. +3 seconds.');g.classList.add('is-blocked');
      setTimeout(()=>g.classList.remove('is-blocked'),350);return;
    }
    const keyboard=document.activeElement===g;
    active=active.filter(x=>x!==a); update();
    g.classList.add('is-exiting');g.removeAttribute('tabindex');g.setAttribute('aria-hidden','true');
    if(keyboard)board.querySelector('.unarrow-arrow:not(.is-exiting)')?.focus({preventScroll:true});
    const token=epoch, t=performance.now(), travel=puzzle.size+a.cells.length+1;
    const duration=reduce.matches?0:Math.min(420,160+travel*9);
    function frame(now){
      if(token!==epoch)return;
      const p=duration?Math.min(1,(now-t)/duration):1;
      shape(g,segment(a,p*travel,puzzle.size),a.direction);
      if(p<1)requestAnimationFrame(frame);else g.remove();
    }
    if(duration) requestAnimationFrame(frame); else g.remove();
    if(active.length===0)complete(); else status(tutorialLevel(puzzle.seed)?HELP[tutorialLevel(puzzle.seed)-1]:'');
  }
  function reset(){ epoch++;stop();active=puzzle.arrows.slice();errors=0;start=null;finish=null;scoreText='';$('result').hidden=true;render();update();status(HELP[tutorialLevel(puzzle.seed)-1]||'Tap arrows to clear the board. Each mistake adds 3 seconds.'); }
  function load(seed){
    const normalized=normalizeSeed(seed); if(!normalized){status('Invalid seed. Use a U2 seed or start a new puzzle.');return;}
    puzzle=buildPuzzle(normalized); const level=tutorialLevel(normalized);
    $('seed').textContent=normalized;$('seed-input').value=normalized;
    $('mode').textContent=level?`TUTORIAL ${level}/${TUTORIALS}`:normalized.startsWith('U2-D')?'DAILY · UTC':'TIME TRIAL';
    history.replaceState(null,'',link());reset();
  }
  $('restart').onclick=reset;$('replay').onclick=reset;
  $('new').onclick=()=>load(newSeed());$('daily').onclick=()=>load(dailySeed());$('tutorial').onclick=()=>load(tutorialSeed(1));
  $('next').onclick=()=>{const level=tutorialLevel(puzzle.seed);load(level&&level<TUTORIALS?tutorialSeed(level+1):newSeed());};
  $('copy').onclick=()=>copy(link());$('share-result').onclick=()=>copy(scoreText);
  $('seed-form').onsubmit=e=>{e.preventDefault();load($('seed-input').value);};
  const supplied=new URL(location.href).searchParams.get('seed');
  load(normalizeSeed(supplied)||(progress<TUTORIALS?tutorialSeed(progress+1):newSeed()));
  if(supplied&&!normalizeSeed(supplied))status('Old or invalid seed. Unarrow now uses U2 seeds; a new puzzle was loaded.');
}
