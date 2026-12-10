import { N, measure, profile } from './geometry-v7.mjs';
import { solve, turns } from './puzzle.mjs';

import {metrics,exact} from './metrics-v7.mjs';
import {staticV,dynamicV} from './quality-v7.mjs';

// Mandatory geometry, dependency, sampled play-profile and exact state gates.
export function validate(arrows) {
  if (!Array.isArray(arrows) || arrows.length !== 28) throw Error('U7 arrow count');
  const seen = new Set();
  for (const [id, a] of arrows.entries()) {
    if (a.id !== id || !Array.isArray(a.cells) || a.cells.length < 4 || a.cells.length > 28 || turns(a.cells) > 21) throw Error('U7 path length/turns');
    for (const [i, p] of a.cells.entries()) {
      const [x,y] = p;
      if (!Number.isInteger(x) || !Number.isInteger(y) || x<0 || y<0 || x>=N || y>=N || seen.has(y*N+x)) throw Error('U7 overlapping/outside cell');
      if (i && Math.abs(x-a.cells[i-1][0])+Math.abs(y-a.cells[i-1][1])!==1) throw Error('U7 disconnected path');
      seen.add(y*N+x);
    }
    if (a.direction?.length!==2 || a.direction.some((d,i)=>d!==a.cells.at(-1)[i]-a.cells.at(-2)[i])) throw Error('U7 head direction');
  }
  if (seen.size!==N*N || solve(arrows,N)?.length!==arrows.length) throw Error('U7 coverage/solvability');
  const m=measure(arrows), g=metrics(arrows), p=profile(arrows,N,512,1234);
  const v=staticV(m,g);
  if (Object.values(v).some(x=>x>1e-9)) throw Error('U7 quality: '+Object.keys(v).filter(k=>v[k]>1e-9).join(', '));
  const a=exact(arrows), failures={...v,...dynamicV(p,a)};
  if (Object.values(failures).some(x=>x>1e-9)) throw Error('U7 quality: '+Object.keys(failures).filter(k=>failures[k]>1e-9).join(', '));
  return {...m,...p,dependency:g,retention:a,deepNormalized:m.deep/(N*N)};
}
