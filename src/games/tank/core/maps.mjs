export const WIDTH = 21, HEIGHT = 19;
export const TILE = Object.freeze({ empty: 0, brick: 1, steel: 2, water: 3, forest: 4, ice: 5 });
export const PLAYER_SPAWNS = [3, 7, 13, 17].map(x => ({ x: x + .5, y: 17.5 }));
export const ENEMY_SPAWNS = [1, 5, 15, 19].map(x => ({ x: x + .5, y: 1.5 }));
export const ALLY_BASE = { x: 10.5, y: 17.5 };
export function random(seed) {
  let state = seed >>> 0 || 1;
  return () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return (state >>> 0) / 4294967296; };
}
export const cell = (x, y) => y * WIDTH + x;
export const passable = t => t === TILE.empty || t === TILE.forest || t === TILE.ice;
// Authored rectangular motifs: [x,y,width,height,material]. Each stage has its own layout.
const B = TILE.brick, S = TILE.steel, W = TILE.water, F = TILE.forest, I = TILE.ice;
const layouts = [
 [[2,3,2,4,B],[6,4,2,3,B],[9,3,3,4,B],[13,4,2,3,B],[17,3,2,4,B],[2,10,4,2,B],[8,9,2,4,B],[11,9,2,4,B],[15,10,4,2,B],[4,14,3,2,B],[14,14,3,2,B]],
 [[3,3,4,2,B],[14,3,4,2,B],[9,3,3,3,S],[3,8,2,5,B],[16,8,2,5,B],[7,7,7,2,B],[7,12,7,2,B],[9,9,3,2,F]],
 [[1,5,7,2,W],[13,5,7,2,W],[3,9,4,3,B],[14,9,4,3,B],[9,7,3,5,S],[6,14,3,2,F],[12,14,3,2,F]],
 [[2,3,5,4,F],[14,3,5,4,F],[8,3,5,2,B],[2,9,4,3,B],[15,9,4,3,B],[8,8,5,4,F],[7,14,7,2,B]],
 [[3,3,3,5,S],[15,3,3,5,S],[7,4,7,2,B],[2,11,5,2,B],[14,11,5,2,B],[8,8,5,4,I],[8,14,5,2,B]],
 [[3,4,5,2,B],[13,4,5,2,B],[5,8,2,5,S],[14,8,2,5,S],[9,7,3,4,B],[2,12,3,3,F],[16,12,3,3,F]],
 [[2,6,7,2,W],[12,6,7,2,W],[3,3,3,2,B],[15,3,3,2,B],[7,10,7,2,B],[3,12,3,3,B],[15,12,3,3,B]],
 [[3,3,4,4,B],[14,3,4,4,B],[8,5,5,2,S],[3,9,4,4,F],[14,9,4,4,F],[8,10,5,4,B]],
 [[2,4,6,3,I],[13,4,6,3,I],[5,8,3,4,B],[13,8,3,4,B],[9,8,3,3,S],[3,13,4,2,B],[14,13,4,2,B]],
 [[2,3,4,3,S],[15,3,4,3,S],[7,4,7,2,B],[2,8,5,3,W],[14,8,5,3,W],[8,8,5,5,B],[3,14,4,2,F],[14,14,4,2,F]]
];
export function makeMap(stage, seed) {
  const rng = random(seed), tiles = Array(WIDTH * HEIGHT).fill(0);
  const bases = [{ ...ALLY_BASE, team: 'ally', hp: 1 }];
  if (stage >= 6) {
    const xs = stage < 21 ? [10] : stage < 41 ? [5, 15] : [4, 10, 16];
    for (const x of xs) bases.push({ x:x+.5, y:1.5, team:'enemy', hp:3+Math.min(5,Math.floor(stage/10)) });
  }
  const rect = (x,y,w,h,t) => { for(let j=y;j<y+h;j++) for(let i=x;i<x+w;i++) if(i>=0&&i<WIDTH&&j>=0&&j<HEIGHT) tiles[cell(i,j)]=t; };
  if(stage<=layouts.length) for(const r of layouts[stage-1]) rect(...r);
  else {
    const style = Math.floor(rng()*4);
    for(let i=0;i<28;i++) {
      const x=1+Math.floor(rng()*17), y=3+Math.floor(rng()*12);
      const t=[B,B,B,S,F,I,W][Math.floor(rng()*7)];
      rect(x,y,style===1?2:1+Math.floor(rng()*4),style===2?1:1+Math.floor(rng()*3),t);
    }
    if(style===2) rect(0,7,WIDTH,1,W);
  }
  // Guaranteed connected lanes; reserve full cells around all spawn points.
  for(const x of [1,5,10,15,19]) rect(x,0,1,HEIGHT,0);
  for(const y of [1,8,15,17]) rect(0,y,WIDTH,1,0);
  for(const p of [...PLAYER_SPAWNS,...ENEMY_SPAWNS]) rect(Math.floor(p.x),Math.floor(p.y),1,1,0);
  for(const b of bases) {
    const x=Math.floor(b.x), y=Math.floor(b.y), front=b.team==='ally'?-1:1;
    rect(x-1,y,3,1,0); rect(x-1,y+front,3,1,B); rect(x-1,y,1,1,B); rect(x+1,y,1,1,B);
    // Base-adjacent lane connects to the outer network, but leaves its shell intact.
    rect(x-2,y+2*front,5,1,0);
  }
  // Every siege spawn has its own guaranteed exit to the connected arena.
  const spawns=stage<6?ENEMY_SPAWNS.map(p=>({...p})):bases.filter(b=>b.team==='enemy').flatMap(b=>[-2,2].map(dx=>({x:b.x+dx,y:b.y,baseX:b.x})));
  if(stage>=6)for(const p of spawns)rect(Math.floor(p.x),1,1,8,0);
  if(!validateMap({tiles,bases,spawns})) throw Error('Disconnected arena');
  return {tiles,bases,spawns};
}
export function validateMap({tiles,bases,spawns}) {
  const blocked = new Set(bases.map(b=>cell(Math.floor(b.x),Math.floor(b.y))));
  const start = PLAYER_SPAWNS[0], queue=[cell(Math.floor(start.x),Math.floor(start.y))], seen=new Set(queue);
  for(let i=0;i<queue.length;i++) {
    const n=queue[i],x=n%WIDTH,y=Math.floor(n/WIDTH);
    for(const [dx,dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
      const xx=x+dx,yy=y+dy,k=cell(xx,yy);
      if(xx<0||xx>=WIDTH||yy<0||yy>=HEIGHT||seen.has(k)||blocked.has(k)||!passable(tiles[k]))continue;
      seen.add(k);queue.push(k);
    }
  }
  return spawns.length>0 && [...PLAYER_SPAWNS,...spawns].every(p=>seen.has(cell(Math.floor(p.x),Math.floor(p.y)))) && bases.every(b=>seen.has(cell(Math.floor(b.x),Math.floor(b.y)+(b.team==='ally'?-2:2))));
}
