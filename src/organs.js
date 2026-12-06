// Eyes, kidneys and spleen. World coordinates: x to the viewer's right, y up, z toward the viewer.
// s = -1 is the body's right side, +1 its left.

const ellD = (x, y, z, rx, ry, rz) => (Math.hypot(x / rx, y / ry, z / rz) - 1) * Math.min(rx, ry, rz);

// eyes sit under the front of the brain
export const EYES = [[-0.3, -0.3, 1.08], [0.3, -0.3, 1.08]];
export const EYE_R = 0.12;
// the visual pathway: optic nerves cross at the chiasm, the tracts run to the thalamus, then fan to the vision area at the back
export const CHIASM = [0, -0.36, 0.62];
export const visualPath = s => [[s * 0.22, -0.22, 0.28], [s * 0.3, -0.1, 0.0], [s * 0.34, 0.0, -0.4], [s * 0.3, 0.05, -0.78]];

export const KIDNEYS = [[-0.42, -2.58, -0.45], [0.42, -2.62, -0.45]];
export const SPLEEN = [0.68, -2.42, -0.22];
export const AORTA_LOW = [0.04, -2.6, -0.38], IVC_LOW = [-0.06, -2.6, -0.34];

// a kidney: a bean with the dent (hilum) facing the spine. Local coords, lx > 0 away from the spine
export function kidneyField(lx, ly, lz) {
  let d = ellD(lx, ly, lz, 0.12, 0.2, 0.09);
  d = Math.max(d, -ellD(lx + 0.12, ly, lz, 0.06, 0.075, 0.07));
  return d + 0.004 * Math.sin(30 * ly + 2) * Math.sin(25 * lz);
}
// the spleen: a curved, flattened bean tucked under the left lung
export function spleenField(lx, ly, lz) {
  const bend = 0.12 * ly * ly;
  let d = ellD(lx + bend, ly, lz, 0.075, 0.2, 0.11);
  d = Math.max(d, -ellD(lx + 0.1 + bend, ly, lz - 0.02, 0.05, 0.1, 0.07));
  return d + 0.004 * Math.sin(28 * ly) * Math.sin(22 * lz + 1);
}

// surface points of a field in a box around the origin, with a colour per point
export function sampleField(field, half, N, rand, colour) {
  const pos = [], nrm = [], rnd = [], crease = [], col = [], part = [], e = 0.003;
  let guard = 0;
  while (pos.length < N * 3 && guard++ < 3e6) {
    const x = (rand() * 2 - 1) * half[0], y = (rand() * 2 - 1) * half[1], z = (rand() * 2 - 1) * half[2];
    if (Math.abs(field(x, y, z)) >= 0.006) continue;
    const gx = field(x + e, y, z) - field(x - e, y, z), gy = field(x, y + e, z) - field(x, y - e, z), gz = field(x, y, z + e) - field(x, y, z - e), gl = Math.hypot(gx, gy, gz) || 1;
    const c = colour(x, y, z);
    pos.push(x, y, z); nrm.push(gx / gl, gy / gl, gz / gl); rnd.push(rand()); crease.push(c[3] || 0); col.push(c[0], c[1], c[2]); part.push(3);
  }
  return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), rnd: new Float32Array(rnd), crease: new Float32Array(crease), col: new Float32Array(col), part: new Float32Array(part) };
}

// an eyeball looking down +z: white of the eye, a glowing streaked iris, and an empty dark pupil
export function sampleEye(N, rand) {
  const pos = [], nrm = [], rnd = [], crease = [], col = [], part = [];
  while (pos.length < N * 3) {
    const u = rand() * 2 - 1, a = rand() * Math.PI * 2, r = Math.sqrt(1 - u * u);
    const n = [r * Math.cos(a), r * Math.sin(a), u], ang = Math.acos(Math.max(-1, Math.min(1, u)));
    if (ang < 0.13) continue; // the pupil
    let c, rad = EYE_R, cr = 0;
    if (ang < 0.45) { const streak = 0.5 + 0.5 * Math.sin(a * 23); c = [0.25 + 0.25 * streak, 0.78, 1.0]; cr = 1.1 + 0.6 * streak; rad = EYE_R * 1.012; }
    else if (ang < 0.5) { c = [0.15, 0.35, 0.6]; cr = 0.2; }             // dark rim around the iris
    else { c = [0.5, 0.54, 0.68]; if (rand() < 0.04) { c = [0.9, 0.35, 0.4]; cr = 0.3; } } // white, with a few tiny vessels
    pos.push(n[0] * rad, n[1] * rad, n[2] * rad); nrm.push(...n); rnd.push(rand()); crease.push(cr); col.push(...c); part.push(3);
  }
  return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), rnd: new Float32Array(rnd), crease: new Float32Array(crease), col: new Float32Array(col), part: new Float32Array(part) };
}
