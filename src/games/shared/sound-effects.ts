// Frequencies are in Hz. Duration and delay are in seconds.
type Tone = (from: number, to: number, duration: number, delay?: number, volume?: number, wave?: OscillatorType) => void;
type Effect = (tone: Tone, intensity: number, noiseBurst: () => void) => void;

export const effects = {
  // Interface and rewards shared across games.
  confirm(tone) {
    tone(660, 660, 0.06);
    tone(990, 990, 0.09, 0.07);
  },
  pickup(tone) {
    tone(880, 1175, 0.045, 0, 0.08);
    tone(1568, 1760, 0.055, 0.035, 0.045, "triangle");
  },
  impact(tone) {
    tone(120, 45, 0.12, 0, 0.2, "triangle");
    tone(380, 100, 0.035, 0, 0.06);
  },
  bonus(tone) {
    tone(660, 880, 0.08);
    tone(1100, 1100, 0.12, 0.09);
    tone(1320, 1320, 0.1, 0.12, 0.045, "triangle");
  },
  clear(tone) {
    tone(440, 440, 0.07);
    tone(660, 660, 0.07, 0.08);
    tone(880, 990, 0.13, 0.16);
  },

  // SIX: the roll is a few quiet clacks, not a looping sound effect.
  // A D6 sounds heavier; a D20 rattles with more, lighter contacts.
  diceRoll(tone, intensity) {
    const count = 5 + Math.round(intensity * 4);
    for (let i = 0; i < count; i++) {
      const frequency = 210 + intensity * 150 + (i % 3) * 65;
      tone(frequency, 90 + intensity * 90, 0.027, i * 0.055, 0.09 - intensity * 0.02, "triangle");
    }
  },
  diceLand(tone) {
    tone(250, 70, 0.11, 0, 0.2, "triangle");
    tone(800, 220, 0.03, 0.015, 0.055);
  },

  // Rummy: short, low-volume tile contacts and restrained melodic cues.
  cardSelect(tone) { tone(850, 420, 0.028, 0, 0.06, "triangle"); },
  cardDeselect(tone) { tone(430, 230, 0.032, 0, 0.05, "triangle"); },
  cardDraw(tone) {
    tone(550, 180, 0.055, 0, 0.075, "triangle");
    tone(1040, 360, 0.025, 0.028, 0.04, "sine");
  },
  cardDiscard(tone) {
    tone(230, 85, 0.065, 0, 0.11, "triangle");
    tone(770, 180, 0.023, 0, 0.04, "sine");
  },
  cardMeld(tone, intensity) {
    const count = Math.max(2, Math.min(5, Math.round(intensity * 8)));
    for (let i = 0; i < count; i++) tone(340 + i * 75, 135, 0.043, i * 0.035, 0.085, "triangle");
    tone(660, 660, 0.075, count * 0.035, 0.05, "sine");
  },
  cardShuffle(tone) {
    for (let i = 0; i < 5; i++) tone(650 + (i % 3) * 170, 160, 0.042, i * 0.027, 0.055, "triangle");
  },
  cardDeal(tone) {
    for (let i = 0; i < 4; i++) tone(440 + i * 70, 160, 0.04, i * 0.045, 0.07, "triangle");
  },
  cardTurn(tone) {
    tone(520, 520, 0.065, 0, 0.08, "sine");
    tone(780, 780, 0.10, 0.065, 0.08, "triangle");
  },
  cardWin(tone) {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, f, i === 3 ? 0.22 : 0.11, i * 0.085, 0.10, "triangle"));
  },
  cardLoss(tone) {
    tone(392, 392, 0.12, 0, 0.075, "triangle");
    tone(294, 262, 0.17, 0.11, 0.07, "sine");
  },
  cardDrawGame(tone) {
    tone(440, 440, 0.11, 0, 0.07, "sine");
    tone(440, 440, 0.13, 0.12, 0.06, "sine");
  },

  // Aquarium: soft, short, water-like cues rather than arcade beeps.
  aquariumFeed(tone, intensity) {
    for (let i = 0; i < 2 + Math.round(intensity * 2); i++) {
      tone(420 + i * 105, 950 + i * 160, 0.065, i * 0.055, 0.075, "sine");
      tone(240 + i * 40, 100, 0.045, i * 0.055, 0.04, "triangle");
    }
  },
  aquariumClean(tone) {
    tone(190, 520, 0.25, 0, 0.09, "sine");
    tone(530, 285, 0.26, 0.13, 0.065, "sine");
    tone(720, 360, 0.15, 0.18, 0.035, "triangle");
  },
  aquariumAdd(tone) {
    tone(520, 660, 0.085, 0, 0.075, "sine");
    tone(780, 890, 0.12, 0.08, 0.06, "sine");
  },
  aquariumPlant(tone) {
    tone(360, 530, 0.095, 0, 0.075, "sine");
    tone(480, 380, 0.1, 0.064, 0.05, "triangle");
  },
  aquariumTap(tone) { tone(540, 320, 0.055, 0, 0.045, "sine"); },
  aquariumHatch(tone) {
    tone(510, 670, 0.12, 0, 0.065, "sine");
    tone(725, 950, 0.13, 0.10, 0.055, "sine");
    tone(910, 1200, 0.15, 0.20, 0.04, "sine");
  },

  // Number keypad and explosion.
  tap(tone) { tone(720, 480, 0.035); },
  delete(tone) { tone(300, 160, 0.045); },
  enter(tone) { tone(540, 760, 0.07); },
  leave(tone) {
    tone(440, 440, 0.06);
    tone(220, 180, 0.07, 0.07);
  },
  explode(tone, _intensity, noiseBurst) {
    tone(125, 28, 0.4, 0, 0.5, "triangle");
    noiseBurst();
  },
} satisfies Record<string, Effect>;

export type GameSound = keyof typeof effects;
