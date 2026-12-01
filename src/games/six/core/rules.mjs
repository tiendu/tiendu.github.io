export const MAX_PLAYERS = 20;
export const DEFAULT_ROUNDS = 10;
export const DICE_SIDES = [6, 12, 20];
export const DEFAULT_SIDES = 12;
export const SCORING_VERSION = 2;
// Retained only for matches already in progress at deployment.
export const TIE_JACKPOTS = Object.freeze({ 6: 12, 12: 36, 20: 80 });
export const validRounds = n => Number.isInteger(n) && n >= 1 && n <= 99;
export const validSides = n => DICE_SIDES.includes(n);
export const CHOICES = ['higher', 'lower', 'tie'];

// Rejection sampling avoids modulo bias for any supported die.
export function rollDie(sides = DEFAULT_SIDES) {
  if (!validSides(sides)) throw Error('Die must be D6, D12, or D20.');
  const n = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / sides) * sides;
  do { crypto.getRandomValues(n); } while (n[0] >= limit);
  return 1 + n[0] % sides;
}

export function createGame(ids, firstRoll = undefined, maxRounds = DEFAULT_ROUNDS, dieSides = DEFAULT_SIDES) {
  if (!Array.isArray(ids) || ids.length < 2 || ids.length > MAX_PLAYERS || new Set(ids).size !== ids.length)
    throw Error('Need 2–20 unique players.');
  if (!validRounds(maxRounds)) throw Error('Rounds must be 1–99.');
  if (!validSides(dieSides)) throw Error('Die must be D6, D12, or D20.');
  if (firstRoll === undefined) firstRoll = rollDie(dieSides);
  if (!Number.isInteger(firstRoll) || firstRoll < 1 || firstRoll > dieSides) throw Error('Invalid roll.');
  // Neutral reference roll: every seat makes a prediction in round one.
  return {
    ids: [...ids], maxRounds, dieSides, scoringVersion: SCORING_VERSION,
    scores: Object.fromEntries(ids.map(id => [id, 0])),
    alive: [...ids], previous: firstRoll, turn: 0, moves: 0, round: 1,
    over: false, winner: null,
    last: { player: null, roll: firstRoll, opening: true, delta: 0 },
  };
}

export function currentPlayer(game) { return game.over ? null : game.ids[game.turn]; }
export function allowedChoice(previous, choice, sides) {
  return CHOICES.includes(choice) && (choice !== 'higher' || previous < sides) && (choice !== 'lower' || previous > 1);
}

export function usesDistanceScoring(game) {
  return game?.scoringVersion === SCORING_VERSION;
}

// Only the immediately preceding positive reward is exposed to theft.
export function stealableReward(game) {
  const last = game?.last;
  return last && !last.opening && last.player !== currentPlayer(game) && game.alive.includes(last.player)
    ? Math.max(0, Math.min(last.delta, game.scores[last.player])) : 0;
}

export function allowedGameChoice(game, choice) {
  if (game.over) return false;
  if (game.dieSides == null && !usesDistanceScoring(game)) return CHOICES.includes(choice);
  return allowedChoice(game.previous, choice, game.dieSides)
    && (choice !== 'tie' || !usesDistanceScoring(game) || stealableReward(game) > 0);
}

function predictionDelta(previous, choice, die, tieReward, distance, legacy = false) {
  const correct = choice === 'tie' ? die === previous
    : choice === 'higher' ? die > previous : die < previous;
  if (distance) {
    if (choice === 'tie') return correct ? tieReward : 0;
    const gap = Math.abs(die - previous);
    return correct ? gap : -Math.max(1, gap);
  }
  return correct ? (choice === 'tie' ? (legacy ? die * 2 : tieReward) : die) : -die;
}

export function guess(game, id, choice, die) {
  if (game.over || currentPlayer(game) !== id) throw Error('Not your turn.');
  // In-flight rooms created before polyhedral dice existed are D6 matches.
  const legacy = game.dieSides == null;
  const sides = legacy ? 6 : game.dieSides;
  if (!validSides(sides) || !Number.isInteger(die) || die < 1 || die > sides) throw Error('Invalid roll.');
  if (!allowedGameChoice(game, choice))
    throw Error('Prediction is unavailable for this die.');
  // Old active snapshots may not include a maxRounds property.
  game.maxRounds ??= DEFAULT_ROUNDS;
  const correct = choice === 'tie' ? die === game.previous
    : choice === 'higher' ? die > game.previous : die < game.previous;
  const before = game.scores[id];
  const distance = usesDistanceScoring(game);
  const tieReward = distance ? stealableReward(game) : TIE_JACKPOTS[sides];
  const raw = predictionDelta(game.previous, choice, die, tieReward, distance, legacy);
  // Round one clamps losses at zero; preserve the old reset rule for legacy matches.
  const delta = !distance && !correct && game.round === 1 ? -before : raw;
  const stolenFrom = distance && choice === 'tie' && correct ? game.last.player : null;
  if (stolenFrom !== null) game.scores[stolenFrom] -= raw;
  game.scores[id] = Math.max(0, before + delta);
  const eliminated = game.round > 1 && before + delta < 0;
  if (eliminated) game.alive = game.alive.filter(p => p !== id);
  game.last = {
    player: id, choice, previous: game.previous, roll: die, correct,
    delta: game.scores[id] - before, eliminated,
    ...(stolenFrom !== null ? { stolenFrom, stolenAmount: raw } : {}),
  };
  // Every roll becomes the next player's reference, including failed predictions.
  game.previous = die;
  game.moves++;
  if (game.alive.length <= 1) {
    game.over = true;
    game.winner = game.alive[0] ?? null;
    return game;
  }
  let next = (game.turn + 1) % game.ids.length;
  while (!game.alive.includes(game.ids[next])) next = (next + 1) % game.ids.length;
  game.turn = next;
  if (next <= game.ids.indexOf(id)) game.round++;
  if (game.round > game.maxRounds) {
    game.over = true;
    const best = Math.max(...game.alive.map(p => game.scores[p]));
    const leaders = game.alive.filter(p => game.scores[p] === best);
    game.winner = leaders.length === 1 ? leaders[0] : null;
  }
  return game;
}

export function botChoice(previous, score, leaderScore = score, sides = DEFAULT_SIDES, game = null) {
  if (!validSides(sides) || !Number.isInteger(previous) || previous < 1 || previous > sides)
    throw Error('Invalid die.');
  const distance = !game || usesDistanceScoring(game);
  const legacy = !!game && game.dieSides == null;
  const tieReward = distance ? (game ? stealableReward(game) : 0) : TIE_JACKPOTS[sides];
  const outcomes = CHOICES.filter(choice => game ? allowedGameChoice(game, choice)
    : allowedChoice(previous, choice, sides) && (choice !== 'tie' || tieReward > 0)).map(choice => {
    const deltas = Array.from({ length: sides }, (_, i) =>
      predictionDelta(previous, choice, i + 1, tieReward, distance, legacy));
    const protectedRound = distance && game?.round === 1;
    const survival = protectedRound ? 1 : deltas.filter(d => score + d >= 0).length / sides;
    const mean = deltas.reduce((a, b) => a + (protectedRound ? Math.max(-score, b) : b), 0) / sides;
    // A transfer improves the score gap to the victim by twice its amount.
    const attack = distance && choice === 'tie' ? tieReward / sides : 0;
    return { choice, value: mean + attack + survival * (score < leaderScore ? 1 : 3) };
  });
  outcomes.sort((a, b) => b.value - a.value);
  return outcomes[0].choice;
}
