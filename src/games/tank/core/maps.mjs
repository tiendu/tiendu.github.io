export const WIDTH = 15, HEIGHT = 15;
// World compatibility includes movement rules, not only tile dimensions.
export const WORLD_VERSION = 4;
export const TILE = Object.freeze({ empty: 0, brick: 1, steel: 2, water: 3, forest: 4, ice: 5, mud: 6, bridge: 7 });
export const PLAYER_SPAWNS = [5, 9, 2, 12].map(x => ({ x: x + .5, y: 13.5 }));
export const ENEMY_SPAWNS = [1, 4, 10, 13].map(x => ({ x: x + .5, y: 1.5 }));
export const ALLY_BASE = { x: 7.5, y: 13.5 };
export function random(seed) {
  let state = seed >>> 0 || 1;
  return () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return (state >>> 0) / 4294967296; };
}
export const cell = (x, y) => y * WIDTH + x;
export const passable = t => t === TILE.empty || t === TILE.forest || t === TILE.ice || t === TILE.mud || t === TILE.bridge;
// Authored rectangular motifs: [x,y,width,height,material]. Each stage has its own layout.
const B = TILE.brick, S = TILE.steel, W = TILE.water, F = TILE.forest, I = TILE.ice, M = TILE.mud;
const layouts = [
 [[2,3,2,2,B],[6,3,3,2,B],[11,3,2,2,B],[3,7,3,2,B],[9,7,3,2,B],[2,10,2,2,B],[11,10,2,2,B]],
 [[2,3,3,2,B],[10,3,3,2,B],[6,4,3,2,S],[2,8,2,3,B],[11,8,2,3,B],[6,9,3,2,B]],
 [[2,3,4,3,F],[9,3,4,3,F],[6,7,3,2,S],[2,9,3,2,B],[10,9,3,2,B]],
 [[2,3,4,3,W],[9,3,4,3,W],[6,3,3,2,B],[2,8,3,2,B],[10,8,3,2,B],[6,9,3,2,F]],
 [[2,3,2,3,S],[11,3,2,3,S],[6,3,3,2,B],[5,7,5,3,I],[2,10,3,2,B],[10,10,3,2,B]],
 [[2,4,3,2,B],[10,4,3,2,B],[5,6,2,3,S],[8,6,2,3,S],[2,10,3,2,F],[10,10,3,2,F]],
 [[2,3,3,2,B],[10,3,3,2,B],[6,8,3,2,B],[2,10,3,2,B],[10,10,3,2,B]],
 [[2,3,3,2,B],[10,3,3,2,B],[6,4,3,2,S],[2,8,4,3,M],[9,8,4,3,M],[6,10,3,2,B]],
 [[2,3,4,3,I],[9,3,4,3,I],[5,7,2,3,B],[8,7,2,3,B],[2,10,3,2,B],[10,10,3,2,B]],
 [[2,3,3,2,S],[10,3,3,2,S],[2,7,3,2,W],[10,7,3,2,W],[6,7,3,3,B],[2,10,3,2,M],[10,10,3,2,M]]
];
export function compatibleWorld(g) {
  return g?.geometry === WORLD_VERSION && Array.isArray(g.tiles) && g.tiles.length === WIDTH*HEIGHT;
}
export function makeMap(stage, seed) {
  const rng = random(seed), tiles = Array(WIDTH * HEIGHT).fill(0);
  const bases = [{ ...ALLY_BASE, team: 'ally', hp: 1 }];
  if (stage >= 6) {
    const xs = stage < 21 ? [7] : stage < 41 ? [4, 10] : [2, 7, 12];
    for (const x of xs) bases.push({ x:x+.5, y:1.5, team:'enemy', hp:3+Math.min(5,Math.floor(stage/10)) });
  }
  const rect = (x,y,w,h,t) => { for(let j=y;j<y+h;j++) for(let i=x;i<x+w;i++) if(i>=0&&i<WIDTH&&j>=0&&j<HEIGHT) tiles[cell(i,j)]=t; };
  let river = stage===7;
  if(stage<=layouts.length) for(const r of layouts[stage-1]) rect(...r);
  else {
    // Seeded themes, not just a single distribution of random rectangles.
    // Mix the stage into theme selection so nearby seeds also vary.
    const style = Math.floor(random(Math.imul((seed ^ stage)>>>0,0x9e3779b9)>>>0)()*6);
    const themes = [
      {count:20, materials:[B,B,B,B,S,M], width:3, height:3}, // urban
      {count:17, materials:[F,F,F,B,M], width:5, height:4},   // forest
      {count:13, materials:[B,B,F,M,S], width:4, height:3},   // river
      {count:18, materials:[I,I,I,S,B], width:5, height:3},   // frozen
      {count:20, materials:[B,B,S,S,M], width:3, height:4},   // fortress
      {count:9, materials:[B,F,M,I], width:3, height:2},     // open
    ];
    const theme=themes[style];river=style===2;
    const count=theme.count+Math.min(4,Math.floor((stage-11)/8));
    for(let i=0;i<count;i++) {
      const x=1+Math.floor(rng()*(WIDTH-4)), y=3+Math.floor(rng()*(HEIGHT-6));
      const t=theme.materials[Math.floor(rng()*theme.materials.length)];
      rect(x,y,1+Math.floor(rng()*theme.width),1+Math.floor(rng()*theme.height),t);
    }
  }
  // Guaranteed connected lanes; reserve full cells around all spawn points.
  for(const x of [1,3,7,11,13]) rect(x,0,1,HEIGHT,0);
  for(const y of [1,5,9,11,13]) rect(0,y,WIDTH,1,0);
  for(const p of [...PLAYER_SPAWNS,...ENEMY_SPAWNS]) rect(Math.floor(p.x),Math.floor(p.y),1,1,0);
  for(const b of bases) {
    const x=Math.floor(b.x), y=Math.floor(b.y), front=b.team==='ally'?-1:1;
    rect(x-1,y,3,1,0); rect(x-1,y+front,3,1,B); rect(x-1,y,1,1,B); rect(x+1,y,1,1,B);
    // Base-adjacent lane connects to the outer network, but leaves its shell intact.
    rect(x-2,y+2*front,5,1,0);
  }
  // Every siege spawn has its own guaranteed exit to the connected arena.
  const spawns=stage<6?ENEMY_SPAWNS.map(p=>({...p})):bases.filter(b=>b.team==='enemy').flatMap(b=>[-2,2].map(dx=>({x:b.x+dx,y:b.y,baseX:b.x})));
  if(stage>=6)for(const p of spawns)rect(Math.floor(p.x),1,1,5,0);
  if(river) {
    // Two genuine crossings. They link the upper and lower lane networks;
    // other vertical lanes stop at the river instead of creating free fords.
    const y=stage===7?6:7;
    rect(0,y,WIDTH,1,W);
    for(const x of [3,11]) {
      rect(x,y-1,1,3,0);
      rect(x,y,1,1,TILE.bridge);
    }
  }
  if(!validateMap({tiles,bases,spawns})) throw Error('Disconnected arena');
  return {geometry:WORLD_VERSION,tiles,bases,spawns};
}
export function validateMap({tiles,bases,spawns}) {
  if(tiles.length!==WIDTH*HEIGHT)return false;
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
