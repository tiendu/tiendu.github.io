import { access, readFile } from "node:fs/promises";
const expected = {
  blackjack: "../../games/blackjack/Game.astro",
  mines: "../../games/mines/Game.astro",
  number: "../../games/number/Game.astro",
  six: "../../games/six/Game.astro",
  tank: "../../games/tank/Game.astro",
  tangle: "../../games/unarrow/Game.astro",
};
for (const [name, importPath] of Object.entries(expected)) {
  const route = `../src/pages/games/${name}.astro`;
  const source = await readFile(new URL(route, import.meta.url), "utf8");
  if (!source.includes(importPath)) throw new Error(`Missing ${name} game module in ${route}`);
  await access(new URL(importPath, new URL(route, import.meta.url)));
}
console.log("Game architecture OK: Blackjack, Mines, Number, SIX, TANK, Tangle.");
