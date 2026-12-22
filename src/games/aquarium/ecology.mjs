import { SPECIES, PLANTS, HOUR } from "./species.mjs";
import { sizeFactor } from "./genetics.mjs";
import { scaleDeposits, grazeDeposits, reconcileDeposits, depositOrganic, availableDetritus } from "./nutrition.mjs";

const boundEco = n => Math.max(0, Math.min(100, n));
const safeEco = (n, fallback) => boundEco(Number.isFinite(n) ? n : fallback);

export function initialEcology(waste = 7) {
  return { nutrients: Math.min(55, 13 + waste * 0.6), algae: Math.min(40, 10 + waste * 0.4), detritus: Math.min(40, 2 + waste * 0.25), oxygen: 86, microbes: 24, biofilm: 11, glass: Math.min(25, waste * 0.5), wash: 0 };
}

export function normalizeEcology(raw, waste) {
  const defaults = initialEcology(waste);
  return {
    nutrients: safeEco(raw?.nutrients, defaults.nutrients),
    algae: safeEco(raw?.algae, defaults.algae),
    detritus: safeEco(raw?.detritus, defaults.detritus),
    oxygen: safeEco(raw?.oxygen, defaults.oxygen),
    microbes: safeEco(raw?.microbes, defaults.microbes),
    biofilm: safeEco(raw?.biofilm, defaults.biofilm),
    glass: safeEco(raw?.glass, defaults.glass),
    wash: Math.min(32, safeEco(raw?.wash, 0)),
  };
}

export function organicInput(state, amount) {
  state.ecology.detritus = boundEco(state.ecology.detritus + amount);
}

export function cleanEcology(state) {
  const e = state.ecology;
  // Remove sludge, some dissolved nutrients and a little algae, but leave
  // enough living biofilm for grazers. Cleaning is not a total tank reset.
  e.detritus *= 0.32;
  if(state.deposits)state.deposits.length=0;
  e.nutrients *= 0.65;
  e.algae *= 0.65;
  e.glass *= 0.28;
  e.biofilm *= 0.82; // Living film on substrate survives a partial cleaning.
  e.microbes *= 0.96;
  e.oxygen = Math.min(100, e.oxygen + 12);
}

export function applyEcology(state, light) {
  const e = state.ecology;
  const load = state.fish.reduce((sum, fish) => sum + SPECIES[fish.species].load * sizeFactor(fish), 0);
  const plants = state.plants.reduce((sum, plant) => sum + PLANTS[plant.species].absorb * plant.growth, 0);
  const matureBiomass = plants ? state.plants.reduce((sum, plant) => sum + PLANTS[plant.species].absorb * plant.growth * Math.max(0, (plant.growth - 0.75) / 0.25), 0) / plants : 0;
  const floating = state.plants.reduce((sum, plant) => sum + (PLANTS[plant.species].layer === "surface" ? plant.growth * 0.065 : 0), 0);
  const usableLight = light * (1 - Math.min(0.68, floating)) * (1 - Math.min(0.42, e.glass * 0.0042));

  // Previously all basal excretion entered the diffuse pool. Give a
  // rotating subset of that same load a physical origin. Feeding-related
  // digestion produces its own delayed deposits in the model.
  for(const fish of state.fish){
    const mass=SPECIES[fish.species].load*sizeFactor(fish)*.095;
    if(fish.hunger<85&&(Math.floor(state.lastTick/HOUR)+fish.id)%3===0){
      depositOrganic(state,{kind:"fish",mass,x:fish.x-fish.dir*.025,y:fish.y+.035,createdAt:state.lastTick});
    }else e.detritus=boundEco(e.detritus+mass);
  }
  // Beneficial decomposers establish on plants and hardscape, and
  // decline when oxygen is poor. Mineralization moves existing organic mass.
  const surfaces=Math.min(1,.18+state.decor.length*.07+plants*.47);
  const substrateFood=e.detritus/(e.detritus+9);
  const oxygenSupport=e.oxygen/(e.oxygen+22);
  const microbialTarget=boundEco(8+surfaces*66*oxygenSupport+substrateFood*22*oxygenSupport);
  e.microbes=boundEco(e.microbes+(microbialTarget-e.microbes)*.042);
  const mineralized = Math.min(e.detritus, 0.055 + e.detritus * (.038+e.microbes*.00027));
  if(e.detritus>0)scaleDeposits(state,1-mineralized/e.detritus);
  e.detritus -= mineralized;
  e.nutrients = boundEco(e.nutrients + mineralized * 0.93 + load * 0.075 + 0.08);

  // Plants compete with algae for nutrients; light and available nutrients
  // both regulate growth. Darkness slows growth instead of killing vegetation.
  const nutrientAvailability = e.nutrients / (e.nutrients + 7);
  const uptake = Math.min(e.nutrients, plants * (0.15 + usableLight * 0.95) * nutrientAvailability);
  e.nutrients -= uptake;
  // Mature plants shed some old growth into the substrate. A tiny background
  // nutrient input represents background recycling; biofilm uses that pool.
  e.detritus = boundEco(e.detritus + uptake * matureBiomass * 0.85);
  const algalGrowth = Math.min(e.nutrients, (1.35 + e.algae * 0.037)
    * nutrientAvailability * usableLight * (1 - e.algae / 100));
  e.nutrients -= algalGrowth;
  e.algae = boundEco(e.algae + algalGrowth);
  // Biofilm grows from dissolved nutrients; no free food is created by
  // the animation or by grazers revisiting a patch.
  const filmGrowth=Math.min(e.nutrients,(.10+surfaces*.50+e.microbes*.008)*nutrientAvailability*(.65+usableLight*.35)*(1-e.biofilm/100));
  e.nutrients-=filmGrowth;
  e.biofilm=boundEco(e.biofilm+filmGrowth);
  const filmDecay=Math.min(e.biofilm,e.biofilm*(.003+Math.max(0,32-e.oxygen)*.0003));
  e.biofilm-=filmDecay;e.detritus=boundEco(e.detritus+filmDecay);
  const dieback = Math.min(e.algae, e.algae * (0.0018 + (1 - usableLight) * 0.0016));
  e.algae -= dieback;
  e.detritus = boundEco(e.detritus + dieback);

  // Clear waste gradually, not instantaneously. Dense algae and decomposing
  // sludge can foul the water, while vegetation buffers the load.
  const wash = Math.min(8, e.wash);
  e.wash -= wash;
  state.waste = boundEco(state.waste + load * 0.16 + mineralized * 0.31
    + Math.max(0, e.algae - 52) * 0.022 + Math.max(0, e.detritus - 20) * 0.035
    - plants * (0.95 + usableLight * 0.95) - 0.055 - wash);
  // Dissolved oxygen equilibrates gradually; dense plants support the tank
  // by day, respire at night, and biofilm/decomposition use oxygen.
  const targetOxygen = boundEco(86 + plants * (usableLight * 18 - 4) - load * 2.25
    - e.detritus * 0.38 - e.microbes*.018 - e.biofilm*.012 - state.waste * 0.35 - e.glass * 0.22 + wash * 1.2);
  e.oxygen = boundEco(e.oxygen + (targetOxygen - e.oxygen) * 0.10);
  const coat = (0.63 + e.algae * 0.025 + e.nutrients * 0.014 + state.waste * 0.016) * (0.48 + usableLight * 0.52);
  e.glass = boundEco(e.glass + coat * (1 - e.glass / 115) - (0.012 + plants * 0.035));
  return { light: usableLight, nutrientAvailability, oxygen: e.oxygen };
}

// Fish need food, but shrimp and snails can live largely on biofilm and
// detritus in a lightly stocked tank. Corydoras forage only opportunistically.
export function grazeNaturally(state, fish, onMeal = null, now=state.lastTick) {
  const def = SPECIES[fish.species];
  if (fish.hunger < 6 || fish.health <= 0) return 0;
  const e = state.ecology;
  const appetite = fish.hunger / 3.5;
  const algae = Math.min(e.algae, def.graze || 0, appetite);
  const detritus = Math.min(availableDetritus(state,now), def.scavenge || 0, Math.max(0, appetite - algae));
  const filtered = Math.min(e.nutrients, def.filter || 0, Math.max(0, appetite - algae - detritus));
  e.nutrients -= filtered;
  const biofilm = Math.min(e.biofilm, (def.biofilm ?? (def.graze||0)*.22)*e.biofilm/(e.biofilm+2.5), Math.max(0,appetite-algae-detritus-filtered));
  e.biofilm -= biofilm;
  const consumed = algae + detritus + filtered + biofilm;
  if (!consumed) return 0;
  e.algae -= algae;
  e.glass = boundEco(e.glass - algae * 0.17);
  grazeDeposits(state,detritus,fish.x,now);
  e.detritus -= detritus;
  // A fraction of the meal returns as dissolved nutrients.
  e.nutrients = boundEco(e.nutrients + consumed * 0.78);
  e.detritus = boundEco(e.detritus + consumed * 0.09);
  reconcileDeposits(state);
  state.waste = boundEco(state.waste - consumed * 0.13);
  fish.hunger = Math.max(0, fish.hunger - consumed * 3.5);
  // Optional presentation observer: report what was actually removed. The
  // quantities above remain the only natural-food accounting, online or away.
  onMeal?.({ id: fish.id, algae, detritus, filtered, biofilm });
  return consumed;
}
