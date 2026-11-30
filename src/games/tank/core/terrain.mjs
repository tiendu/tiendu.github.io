import { WIDTH, HEIGHT, TILE, cell, passable } from './maps.mjs';

// Bit order: TL=1, TR=2, BL=4, BR=8. Intact walls are implicit so
// checkpoints and full WebSocket snapshots only carry *damaged* walls.
export const FULL_BRICK = 15;
export const STEEL_HP = 3;
export const steelHP = (g,n) => g.tiles[n] === TILE.steel ? (g.steelDamage?.[n] ?? STEEL_HP) : 0;
export function hitSteel(g,n,canDamage) {
  if (!canDamage || g.tiles[n] !== TILE.steel) return false;
  const hp=steelHP(g,n)-1;
  if (hp>0) (g.steelDamage??={})[n]=hp;
  else {g.tiles[n]=TILE.empty;if(g.steelDamage)delete g.steelDamage[n];}
  return true;
}
export const brickMask = (g, n) => g.tiles[n] === TILE.brick ? (g.brickMasks?.[n] ?? FULL_BRICK) : 0;
export function restoreBrick(g, n) {
  g.tiles[n] = TILE.brick;
  if (g.brickMasks) delete g.brickMasks[n];
  if (g.steelDamage) delete g.steelDamage[n];
}

// Exact AABB against the half-tile grid; tanks cannot fit through a
// single half-tile lane (diameter .68). Touching an edge is not overlap.
export function terrainBlocks(g, x, y, radius) {
  if (x-radius < 0 || y-radius < 0 || x+radius > WIDTH || y+radius > HEIGHT) return true;
  for (let sy=Math.floor((y-radius)*2); sy<Math.ceil((y+radius)*2); sy++) {
    for (let sx=Math.floor((x-radius)*2); sx<Math.ceil((x+radius)*2); sx++) {
      const n=cell(sx>>1, sy>>1), tile=g.tiles[n];
      if (tile===TILE.brick) {
        if (brickMask(g,n) & (1 << ((sy&1)*2+(sx&1)))) return true;
      } else if (!passable(tile)) return true;
    }
  }
  return false;
}

// A narrow shell cuts the quadrant it strikes. At the central mortar seam
// it can touch both side-by-side quadrants on the same leading face. This
// lets a centered tank (including bots) open a full-width lane in two shots.
export function hitBrick(g, n, x, y, dir, level=0) {
  const mask=brickMask(g,n);
  if (!mask) return false;
  const localX=x-Math.floor(x), localY=y-Math.floor(y);
  const col=localX>=.5?1:0, row=localY>=.5?1:0;
  let hit=1<<(row*2+col);
  const halfShell=.055;
  if (dir===0||dir===2) {
    if (Math.abs(localX-.5)<halfShell) hit|=1<<(row*2+1-col);
  } else if (Math.abs(localY-.5)<halfShell) hit|=1<<((1-row)*2+col);
  if (!(mask&hit)) return false;
  // A shell must actually strike a surviving quadrant before its wider
  // damage can affect neighboring masonry. Empty lanes stay open.
  if(level>=3) hit=FULL_BRICK;
  else if(level>=1) hit=(dir===0||dir===2)?3<<(row*2):5<<col;
  const remaining=mask&~hit;
  if (remaining) (g.brickMasks??={})[n]=remaining;
  else {g.tiles[n]=TILE.empty;if(g.brickMasks)delete g.brickMasks[n];}
  return true;
}
