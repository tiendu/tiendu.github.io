// Keep the established planar safeguards and add a local 3D bend guard.
// This intentionally does not impose an unsigned total-curvature limit:
// normal alternating folds must be allowed.
export function spatialBend(chain, i, limit, strength = 0) {
  const { x, y, z } = chain;
  if (!z) return false;
  let ax = x[i] - x[i-1], ay = y[i] - y[i-1], az = z[i] - z[i-1];
  let bx = x[i+1] - x[i], by = y[i+1] - y[i], bz = z[i+1] - z[i];
  const al2=ax*ax+ay*ay+az*az, bl2=bx*bx+by*by+bz*bz;
  if (!(al2 > 1e-14 && bl2 > 1e-14)) return false;
  const cos = Math.cos(limit), product = Math.sqrt(al2*bl2);
  const projection=ax*bx+ay*by+az*bz;
  if (projection >= cos*product) return false;
  if (!strength) return true;
  const al=Math.sqrt(al2), bl=Math.sqrt(bl2);
  ax /= al; ay /= al; az /= al; bx /= bl; by /= bl; bz /= bl;
  const dot = Math.max(-1, Math.min(1, projection/product));
  let nx = bx-dot*ax, ny = by-dot*ay, nz = bz-dot*az;
  let nl = Math.hypot(nx,ny,nz);
  if (nl < 1e-7) {
    // Deterministic perpendicular for an exactly reversed segment.
    if (Math.abs(az) < 0.8) { nx = -ay; ny = ax; nz = 0; }
    else { nx = az; ny = 0; nz = -ax; }
    nl = Math.hypot(nx,ny,nz);
  }
  const s = Math.sin(limit) / nl;
  x[i+1] += (bl*(ax*cos+nx*s)-bx*bl)*strength;
  y[i+1] += (bl*(ay*cos+ny*s)-by*bl)*strength;
  z[i+1] += (bl*(az*cos+nz*s)-bz*bl)*strength;
  return true;
}
