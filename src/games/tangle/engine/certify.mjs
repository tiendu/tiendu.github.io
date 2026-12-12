import {geometryFor} from './geometry.mjs';
import {LEVELS} from './profiles.mjs';
import {PROFILES} from './physics.mjs';
import {audit} from './dependency.mjs';
import {gate,metrics} from './balance.mjs';
import {canonical} from './canonical.mjs';

// All runtime and offline admissions go through the same physical referee.
// A practice subset intentionally skips the full-board aesthetic gates.
export function certifyGeometry(d,paths,{practice=false}={}){
 if(!Object.hasOwn(LEVELS,d)||!Array.isArray(paths)||paths.length!==(practice?6:LEVELS[d]))return null;
 const g=geometryFor(d),used=new Set();
 for(const p of paths){if(!Array.isArray(p)||p.length<2)return null;for(let i=0;i<p.length;i++){const v=p[i];if(!Number.isInteger(v)||!g.nodes[v]||used.has(v)||(i>0&&g.edge(p[i-1],v)===undefined))return null;used.add(v)}}
 const m=metrics(g,paths);if(!practice&&!gate(m))return null;
 const a=audit(g,paths,PROFILES.strict);if(!a.pass)return null;
 return {...a,metrics:m,fingerprint:canonical(g,paths)};
}
