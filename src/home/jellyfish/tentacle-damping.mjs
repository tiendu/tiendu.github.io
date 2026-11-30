// Spatial velocity diffusion dissipates short-wavelength motion without
// flattening the actual chain pose. Verlet history stores displacement,
// so this works in all three axes without changing positions or link lengths.
function diffuseAxis(position, previous, count, weight) {
  if (!position || !previous || count < 3) return;
  let left = position[1] - previous[1];
  let current = left;
  // Read the old right neighbor before writing the current history (Jacobi).
  // No flux at either end of the free nodes: coherent translation is preserved.
  for (let i = 1; i < count; i++) {
    const right = i + 1 < count ? position[i + 1] - previous[i + 1] : current;
    const filtered = current + weight * (left + right - 2 * current);
    previous[i] = position[i] - filtered;
    left = current;
    current = right;
  }
}

export function dampTentacleMotion(chain, dt) {
  if (!(dt > 0) || !Number.isFinite(dt)) return;
  // At 60 Hz the alternating-node mode retains only 12% of its amplitude
  // per step in the interior. Broad waves lose much less. The cap keeps
  // the explicit diffusion stable for larger timesteps.
  const weight = Math.min(0.24, 0.22 * dt * 60);
  diffuseAxis(chain.x, chain.px, chain.count, weight);
  diffuseAxis(chain.y, chain.py, chain.count, weight);
  diffuseAxis(chain.z, chain.pz, chain.count, weight);
}

// A diagnostic in squared displacement units, excluding the anchored node.
// Useful for tests or optional profiling, not part of the integration loop.
export function motionRoughness(chain) {
  let energy = 0;
  for (let i = 2; i < chain.count; i++) {
    const x = (chain.x[i] - chain.px[i]) - (chain.x[i-1] - chain.px[i-1]);
    const y = (chain.y[i] - chain.py[i]) - (chain.y[i-1] - chain.py[i-1]);
    const z = chain.z ? (chain.z[i] - chain.pz[i]) - (chain.z[i-1] - chain.pz[i-1]) : 0;
    energy += x*x + y*y + z*z;
  }
  return energy / Math.max(1, chain.count - 2);
}
