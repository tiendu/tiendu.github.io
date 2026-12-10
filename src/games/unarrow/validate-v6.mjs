import { N, measure, profile, violations } from './geometry-v6.mjs';
import { solve, turns } from './puzzle.mjs';

// Geometry and all 13 Balance Lab thresholds are mandatory. The three
// play-profile thresholds use 512 deterministic simulated legal play orders.
export function validate(arrows) {
  if (!Array.isArray(arrows) || arrows.length < 25 || arrows.length > 27) throw Error('U6 arrow count');
  const seen = new Set();
  for (const [id, a] of arrows.entries()) {
    if (a.id !== id || !Array.isArray(a.cells) || a.cells.length < 4 || a.cells.length > 42 || turns(a.cells) > 21) throw Error('U6 path length/turns');
    for (const [i, p] of a.cells.entries()) {
      const [x,y] = p;
      if (!Number.isInteger(x) || !Number.isInteger(y) || x<0 || y<0 || x>=N || y>=N || seen.has(y*N+x)) throw Error('U6 overlapping/outside cell');
      if (i && Math.abs(x-a.cells[i-1][0])+Math.abs(y-a.cells[i-1][1])!==1) throw Error('U6 disconnected path');
      seen.add(y*N+x);
    }
    if (a.direction?.length!==2 || a.direction.some((d,i)=>d!==a.cells.at(-1)[i]-a.cells.at(-2)[i])) throw Error('U6 head direction');
  }
  if (seen.size!==N*N || solve(arrows,N)?.length!==arrows.length) throw Error('U6 coverage/solvability');
  const metrics=measure(arrows), play=profile(arrows,N,512,1234), failures=violations(metrics,play);
  if (Object.values(failures).some(v=>v!==0)) throw Error('U6 quality: '+Object.keys(failures).filter(k=>failures[k]!==0).join(', '));
  return {...metrics,...play};
}
