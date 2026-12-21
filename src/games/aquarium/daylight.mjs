import { HOUR } from "./species.mjs";

// A deterministic 24-hour aquarium clock. A newly created tank starts at
// 10:00, independent of the device's timezone or daylight saving changes.
export function aquariumLight(state, now = Date.now()) {
  const hour = ((10 + (now - state.createdAt) / HOUR) % 24 + 24) % 24;
  const minutes = Math.floor(hour * 60 + 1e-7) % (24 * 60);
  const clock = Math.floor(minutes / 60).toString().padStart(2, "0") + ":" +
    (minutes % 60).toString().padStart(2, "0");
  if (hour < 6 || hour >= 20) return { hour, clock, phase: "Night", level: 0.12 };
  if (hour < 8) return { hour, clock, phase: "Dawn", level: 0.12 + (hour - 6) * 0.44 };
  if (hour < 18) return { hour, clock, phase: "Day", level: 1 };
  return { hour, clock, phase: "Dusk", level: 1 - (hour - 18) * 0.44 };
}
