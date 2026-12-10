import {solve,turns} from '../puzzle.mjs';
import {geometry,rng} from './geometry.mjs';
import {metrics} from './dependencies.mjs';
import {exact,sample,StateLimitError} from './audit.mjs';
import {score as connectivityScore} from './connectivity.mjs';
import {getProfile,PROFILES} from './profiles.mjs';
export {PROFILES,StateLimitError};
const def=(x,lo,hi=Infinity)=>Math.max(0,lo-x,x-hi);
const EPS=1e-9;
const pass=v=>Object.values(v).every(x=>Number.isFinite(x)&&x<=EPS);
const weights={free:12,depth:100,diversity:120,straight:5,inside:100,deep:120,reentries:15,pairs:15,fd:180,weakLong:14,share:100,lengthCost:10,mean:300,median:150,width:20,width3:40,local:200,forced:40,episodes:70,interior:80,shock:10,early:130,mid:140,contact:120};
const loss=v=>Object.entries(v).reduce((s,[k,x])=>s+weights[k]*x,0);
// Full directed geometry, independent of arrow IDs and square symmetry.
export function fingerprint(arrows,n){
  return Array.from({length:8},(_,s)=>arrows.map(a=>a.cells.map(([x,y])=>{
    if(s&4)x=n-1-x;
    for(let k=0;k<(s&3);k++)[x,y]=[n-1-y,x];
    return y*n+x;
  }).join(',')).sort().join(';')).sort()[0];
}
export function fromPaths(paths,n){return paths.map((p,id)=>{const cells=p.map(v=>[v%n,Math.floor(v/n)]);return {id,cells,direction:cells.at(-1).map((v,k)=>v-cells.at(-2)[k])};});}
export function createEngine(difficulty){
  const c=getProfile(difficulty),geo=geometry(c),{N,A}=geo;
  const pathsOf=arrows=>arrows.map(a=>a.cells.map(([x,y])=>y*N+x));
  function geometryCheck(arrows){
    if(!Array.isArray(arrows)||arrows.length!==c.count)throw Error('Arrow count');
    const seen=new Set();
    for(const [id,a] of arrows.entries()){
      if(!a||a.id!==id||!Array.isArray(a.cells)||a.cells.length<c.minLength||a.cells.length>c.maxLength)throw Error('Path length or ID');
      for(const [i,p] of a.cells.entries()){
        if(!Array.isArray(p)||p.length!==2)throw Error('Invalid cell');
        const [x,y]=p;if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||x>=N||y<0||y>=N||seen.has(y*N+x))throw Error('Overlapping/outside cell');
        if(i&&Math.abs(x-a.cells[i-1][0])+Math.abs(y-a.cells[i-1][1])!==1)throw Error('Disconnected path');seen.add(y*N+x);
      }
      if(turns(a.cells)>c.maxTurns||!Array.isArray(a.direction)||a.direction.length!==2||a.direction.some((d,i)=>d!==a.cells.at(-1)[i]-a.cells.at(-2)[i]))throw Error('Turns/head direction');
    }
    if(seen.size!==A||solve(arrows,N)?.length!==c.count)throw Error('Coverage/solvability');
  }
  function staticV(m,g){return {free:def(m.free,...c.free),depth:def(m.depth/c.count,...c.depth),diversity:def(m.diversity,c.diversity),straight:def(m.straight,0,c.straight),inside:def(m.inside,c.inside),deep:def(m.deep/A,c.deep),reentries:def(m.reentries,c.reentries),pairs:def(g.pairs,0,c.pairs),fd:def(g.fd,c.fd),weakLong:def(g.weakLong,0,c.weakLong),share:def(g.maxShare,0,c.share),lengthCost:g.violations,mean:def(g.normalizedMean,...c.mean),median:def(g.median/(c.count-1),c.median),width:def(g.meanWidth,c.width),width3:def(g.width3,c.width3)};}
  function dynamicV(p,a){return {local:def(p.local,0,c.local),forced:def(p.forced,...c.forced),episodes:def(p.episodes/(c.count-4),c.episodes),interior:def(p.interior,c.interior),shock:def(a.maxShock,0,c.shock),early:def(a.w1,c.early),mid:def(a.w2,c.mid),contact:def(a.contact,c.contact)};}
  function report(arrows,m,g,p,a){const violations={...staticV(m,g),...dynamicV(p,a)};return {passed:pass(violations),violations,loss:loss(violations),geometry:{...m,deepNormalized:m.deep/A},dependency:g,profile:p,retention:a};}
  function analyze(arrows){geometryCheck(arrows);return report(arrows,geo.measure(arrows),metrics(arrows,geo,c),geo.profile(arrows,N,c.samples,1234),exact(arrows,geo,c.stateCap));}
  function validate(arrows){const r=analyze(arrows);if(!r.passed)throw Error('Quality: '+Object.keys(r.violations).filter(k=>r.violations[k]>EPS).join(', '));return r;}
  function quality(m,g,p,a,v){return -loss(v)-1.7*g.shortfall+m.deep/A*8+m.inside*3+m.reentries*.6+g.meanWidth*1.5+g.fd*15+a.contact*6+a.w1*4+a.w2*5-p.local*12;}
  // Internal numeric seeds. Public seeds and fixed runtime budgets live in puzzle-v8.mjs. A bounded search
  // returns a certified board or null, never an uncertified best candidate.
  function search(seed,{start=null,iterations=c.iterations,initialAttempts=c.initialAttempts,mode="baseline",regional=false,starts=null,strategy="single",exclude=[],collect=false}={}){
    if(!Number.isSafeInteger(seed)||!Number.isSafeInteger(iterations)||iterations<0||!Number.isSafeInteger(initialAttempts)||initialAttempts<0)throw Error('Invalid search budget or seed');
    if(start)geometryCheck(start);
    const r=rng(seed),initial=start?fingerprint(start,N):null,excluded=new Set([initial,...exclude]);
    if(!['single','pool'].includes(strategy)||!['baseline','static'].includes(mode))throw Error('Unsupported search strategy');
    const diverse=strategy==='pool',multi=diverse;
    const seen=new Set(),pool=[],lanes=[];let duplicate=0,poolAdds=0,restarts=0;
    function edgeSet(paths){const out=new Set();for(const p of paths)for(let i=1;i<p.length;i++){const x=p[i-1],y=p[i];out.add(Math.min(x,y)*A+Math.max(x,y));}return out;}
    function distance(a,b){let same=0;for(const x of a)if(b.has(x))same++;return 1-same/Math.max(a.size,b.size,1);}
    function addPool(o){if(!diverse)return;o.edges??=edgeSet(o.paths);let closest=-1,d=Infinity;for(let i=0;i<pool.length;i++){const v=distance(o.edges,pool[i].edges);if(v<d){d=v;closest=i;}}
      if(d<.025){if(o.s>pool[closest].s){pool[closest]=o;poolAdds++;}return;}
      if(pool.length<8){pool.push(o);poolAdds++;return;}
      const all=[...pool,o],scores=all.map((x,i)=>x.s+18*Math.min(...all.filter((_,j)=>j!==i).map(y=>distance(x.edges,y.edges)))),worst=scores.indexOf(Math.min(...scores));if(worst<pool.length){pool[worst]=o;poolAdds++;}
    }
    let current=null,searchBest=null,best=null,bestScore=-Infinity,checks=0,audits=0,capped=0,accepted=0;
    const shortlist=[],certified=new Map();
    function certify(o){
      try{audits++;const a=exact(o.arrows,geo,c.stateCap),p=geo.profile(o.arrows,N,c.samples,1234),report0=report(o.arrows,o.m,o.g,p,a);
        const s=quality(o.m,o.g,p,a,report0.violations)+o.bonus,fp=fingerprint(o.arrows,N);
        if(report0.passed&&!excluded.has(fp)){accepted++;if(collect&&!certified.has(fp))certified.set(fp,{arrows:o.arrows,metrics:report0,fingerprint:fp,score:s});if(s>bestScore){best={arrows:o.arrows,metrics:report0,fingerprint:fp};bestScore=s;}}
        return report0;
      }catch(e){if(!(e instanceof StateLimitError))throw e;capped++;return null;}
    }
    function evaluate(paths,previous,arrows){
      if(!paths||paths.length!==c.count||paths.some(p=>p.length<c.minLength||p.length>c.maxLength||turns(p.map(geo.xy))>c.maxTurns))return null;
      arrows??=r()<.8?geo.prefer(paths,previous,r):geo.orient(paths,r);if(!arrows)return null;
      if(diverse){const key=arrows.map(a=>a.cells.map(([x,y])=>y*N+x).join(',')).sort().join(';');if(seen.has(key)){duplicate++;return null;}seen.add(key);}
      checks++;const m=geo.measure(arrows),g=metrics(arrows,geo,c),p=geo.profile(arrows,N,c.searchSamples,1234),a=sample(arrows,geo,rng(1234),c.searchSamples),sv=staticV(m,g),v={...sv,...dynamicV(p,a)},bonus=connectivityScore(arrows,geo,mode),s=quality(m,g,p,a,v)+bonus,o={paths,arrows,m,g,p,a,s,bonus};
      if(!searchBest||s>searchBest.s){searchBest=o;shortlist.push(o);if(shortlist.length>6)shortlist.shift();}
      addPool(o);
      if(pass(sv)&&loss(v)<=28&&(!best||s>=bestScore-2))certify(o);
      return o;
    }
    if(multi&&starts?.length){for(const a of starts){geometryCheck(a);const o=evaluate(pathsOf(a),a,a);if(o)lanes.push({current:o,best:o});}current=lanes[0]?.current;}
    else if(start)current=evaluate(pathsOf(start),start,start);
    else for(let i=0;i<initialAttempts;i++){
      const paths=geo.partition(geo.hamilton(r),r),arrows=geo.orient(paths,r);if(!arrows)continue;
      const o=evaluate(paths,null,arrows);if(o&&(!current||o.s>current.s))current=o;
    }
    if(current)for(let k=0;k<iterations;k++){
      const lane=multi&&lanes.length?lanes[Math.floor(k/100)%lanes.length]:null;
      if(lane){current=lane.current;if(k&&k%100===0){restarts++;if(diverse&&pool.length&&r()<.55){const sorted=pool.slice().sort((a,b)=>b.s-a.s);current=sorted[Math.floor(r()*Math.min(5,sorted.length))];}else current=lane.best;}}
      else if(k&&k%600===0)current=searchBest;
      const u=r(),paths=u<.25?current.paths:regional&&u<.60?geo.regional(current.paths,r):geo.modify(current.paths,r);
      const o=evaluate(paths,current.arrows);
      if(o&&(o.s>current.s||r()<Math.exp((o.s-current.s)/(.6+2*(1-(k%600)/600)))))current=o;
      if(lane){lane.current=current;if(o&&o.s>lane.best.s)lane.best=o;}
    }
    let nearest=null;
    for(const o of shortlist.reverse()){
      const m=certify(o);if(m&&(!nearest||m.loss<nearest.metrics.loss))nearest={arrows:o.arrows,metrics:m};
    }
    if(best)validate(best.arrows);
    return {board:best,nearest,checks,audits,capped,accepted,duplicate,poolAdds,restarts,poolSize:pool.length,...(collect?{certified:[...certified.values()]}:{})};
  }
  // Catalogue fallback requires a validated input, and is reported explicitly.
  function generate(seed,catalogue,options={}){
    if(!Number.isSafeInteger(seed)||!Array.isArray(catalogue)||!catalogue.length)throw Error('Validated catalogue required');
    const start=catalogue[(seed>>>0)%catalogue.length],base=validate(start),r=search(seed,{...options,start,starts:options.strategy&&options.strategy!=="single"?Array.from({length:catalogue.length},(_,i)=>catalogue[((seed>>>0)+i)%catalogue.length]):null,exclude:catalogue.map(a=>fingerprint(a,N))});
    return {...r,board:r.board??{arrows:start,metrics:base,fingerprint:fingerprint(start,N)},source:r.board?'generated':'catalog-fallback'};
  }
  return Object.freeze({profile:c,analyze,validate,search,generate});
}
