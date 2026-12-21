// A gentle recirculating current shared by food, swimmers and plants.
export function currentAt(x, y, time) {
  return {
    x: 0.011 * Math.cos(y * Math.PI) + 0.005 * Math.sin(time * 0.39 + x * 5 + y * 3),
    y: 0.0035 * Math.sin(x * Math.PI * 2 + time * 0.24),
  };
}
