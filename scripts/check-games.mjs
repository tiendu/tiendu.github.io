import { access, readFile } from "node:fs/promises";
const expected = {
  number: "../../games/number/Game.astro",
  six: "../../games/six/Game.astro",
  rummy: "../../games/rummy/Game.astro",
  tangle: "../../games/tangle/Game.astro",
  aquarium: "../../games/aquarium/Game.astro",
};
for (const [name, importPath] of Object.entries(expected)) {
  const route = `../src/pages/games/${name}.astro`;
  const source = await readFile(new URL(route, import.meta.url), "utf8");
  if (!source.includes(importPath)) throw new Error(`Missing ${name} game module in ${route}`);
  await access(new URL(importPath, new URL(route, import.meta.url)));
}
console.log("Game architecture OK: Number, SIX, Rummy, Tangle, Aquarium.");
