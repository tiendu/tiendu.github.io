import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
test('Tangle keeps the original visual components and all static client data hooks',()=>{
 const game=read('../Game.astro'),main=read('../client/main.mjs');
 assert.match(game,/import '\.\/tangle\.css'/);assert.match(game,/import Mascot from '\.\/Mascot\.astro'/);
 for(const c of ['tangle-nav','tangle-brand','tangle-levels','tangle-hud','tangle-stage','tangle-footer','tangle-seal'])assert.ok(game.includes(c),c);
 for(const m of main.matchAll(/\$\('([\w-]+)'\)/g))assert.match(game,new RegExp('\\bdata-'+m[1]+'(?:[\\s=>]|$)'),m[1]);
 assert.doesNotMatch(game,/<style\b|\sstyle=/);assert.match(main,/from '\.\/kinetic\.mjs'/);assert.match(main,/from '\.\/audio\.mjs'/);assert.match(main,/from '\.\/viewport\.mjs'/);
});
test('lattice dots are fill-only and stage retains the original flexible viewport layout',()=>{
 const css=read('../untangle.css'),base=read('../tangle.css'),main=read('../client/main.mjs');
 assert.match(css,/\.lattice-nodes circle\s*\{\s*stroke:\s*none/);assert.match(css,/box-sizing:\s*border-box/);assert.match(base,/grid-template-rows:\s*auto minmax\(0,1fr\) auto/);assert.match(main,/r:\.032,stroke:'none'/);
});

test('Tangle has one public game route and no retired Pull Lab assets',()=>{
 const menu=read('../../../pages/games/index.astro');
 const routes=[...menu.matchAll(/\{\s*title:\s*"TANGLE",\s*href:\s*"([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(routes,['/games/tangle/']);
 assert.equal(existsSync(new URL('../../../../public/tangle-lab/',import.meta.url)),false);
});
