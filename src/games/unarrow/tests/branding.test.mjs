import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {normalizeSeed} from '../puzzle-v8.mjs';

const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const legacy=read('../../../pages/games/unarrow.astro');
const redirect=legacy.match(/<script is:inline>\s*([\s\S]*?)<\/script>/)?.[1];

test('legacy route forwards the exact search and fragment to Tangle',()=>{
  assert.ok(redirect);
  for(const suffix of ['', '?seed=U8-X-5V9FBG', '?seed=7-7k9m2x&keep=a%2Bb#result', '?seed=U4-D20261210#board', '?seed=U8-X-BAD']){
    for(const path of ['/games/unarrow','/games/unarrow/']){
      const source=new URL('https://example.test'+path+suffix);let destination;
      runInNewContext(redirect,{window:{location:{search:source.search,hash:source.hash,replace:p=>{destination=new URL(p,source);}}}});
      assert.equal(destination.origin,source.origin);assert.equal(destination.pathname,'/games/tangle/');assert.equal(destination.search,source.search);assert.equal(destination.hash,source.hash);assert.equal(normalizeSeed(destination.href),normalizeSeed(source.href));
    }
  }
  assert.match(legacy,/<meta name="robots" content="noindex"/);
  assert.match(legacy,/<link rel="canonical" href="https:\/\/tiendu\.github\.io\/games\/tangle\/"/);
});

test('Tangle is the only listed route and still imports the original engine client',()=>{
  const page=read('../../../pages/games/tangle.astro');
  const listing=read('../../../pages/games/index.astro');
  const game=read('../Game.astro');
  assert.match(page,/title="Tangle"/);assert.match(page,/\.\.\/\.\.\/games\/unarrow\/Game\.astro/);assert.match(page,/\.\.\/\.\.\/games\/unarrow\/client\/main\.mjs/);
  assert.match(listing,/title: "TANGLE", href: "\/games\/tangle\/"/);assert.doesNotMatch(listing,/\/games\/unarrow\//);
  assert.match(game,/<h1>TANGLE\.<\/h1>/);assert.match(game,/aria-label="Tangle puzzle"/);assert.match(game,/Next tangle →/);
});
