import {generate,refine} from './generator.mjs';
import {fromPaths} from './progressive.mjs';
import {evaluate} from './src/elite.mjs';
import {exactAudit} from './src/engine.mjs';
import {fairness} from './src/gameplay.mjs';
import {stableBand} from './audit-helpers.mjs';
import {engine,LEVELS,parseSeed,makePuzzle} from './puzzle.mjs';
// T1 generation is deterministic: fixed search budget, fixed evaluation seeds.
// Cancellation is a transport failure, never a different board under the same seed.
export async function generatePuzzle(raw){const s=parseSeed(raw);if(!s||s.kind!=='G')throw Error('Invalid generation seed');let p=generate(s.n,{budget:400});if(!p)return null;p=refine(p,s.n^441337,{budget:12}).paths;const e=engine('evil'),g=e.g,b=e.assess(p);if(!fromPaths(p,g)||!b||b.free!==1)return null;const q=p.slice(0,LEVELS[s.d]),x=e.assess(q);if(!x)return null;const f=fairness(x,g),scores=[509131,509431].map(z=>evaluate(x,g,12,z).absolute);if(stableBand(scores)!==s.d||f.grazingHits+f.grazingMisses>2||new Set(x.kinds).size!==4||!exactAudit(x,g,100000).complete)return null;
 if(s.d==='evil'){const [{certify},{default:ref},{default:models}]=await Promise.all([import('./certify.mjs'),import('./data/references.mjs'),import('./data/models.mjs')]);if(!(await certify(p,{ref,models,scan:65})).pass)return null}
 return makePuzzle({d:s.d,lattice:'evil',paths:q,status:'generated research'},s.seed)}
