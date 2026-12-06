// Two lungs either side of the heart, in world coordinates (<0 inside).
// Index 0 is the body's right lung (on the viewer's left), index 1 the body's left lung, which has a notch for the heart.

export const LUNG_C = [[-0.6, -1.8, -0.04], [0.64, -1.82, -0.04]];
const SIDE = [-1, 1];
function smin(a, b, k) { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; }
const ellD = (x, y, z, rx, ry, rz) => (Math.hypot(x / rx, y / ry, z / rz) - 1) * Math.min(rx, ry, rz);

export function oneLung(x, y, z, i) {
  const c = LUNG_C[i], s = SIDE[i];
  const lx = (x - c[0]) * s, ly = y - c[1], lz = z - c[2]; // lx > 0 points away from the heart
  // a tall cone: narrow rounded apex at the top, broad base below
  const taper = 1 - 0.45 * Math.min(1, Math.max(0, ly / 0.56));
  let d = ellD(lx, ly, lz, 0.3 * taper, 0.56, 0.38 * taper);
  d = smin(d, ellD(lx - 0.02, ly + 0.22, lz, 0.33, 0.34, 0.42), 0.12);
  d = Math.max(d, -lx - 0.17);                                         // flat inner face toward the heart
  d = Math.max(d, 0.6 - Math.hypot(lx - 0.05, ly + 1.05, lz));         // dome-shaped base resting on the diaphragm
  if (i === 1) d = Math.max(d, -ellD(x - 0.24, y + 1.95, z - 0.3, 0.3, 0.36, 0.3)); // cardiac notch
  d += 0.006 * Math.sin(17 * x + 3) * Math.sin(15 * y) * Math.sin(19 * z + 1);
  return d;
}
export const lungField = (x, y, z) => Math.min(oneLung(x, y, z, 0), oneLung(x, y, z, 1));

// the lobes are split by fissures, which show as faint lines on the surface
function fissure(x, y, z, i) {
  const c = LUNG_C[i], ly = y - c[1], lz = z - c[2];
  let f = Math.exp(-Math.pow((ly + 0.05 - 0.9 * lz) / 0.025, 2));           // oblique fissure
  if (i === 0 && lz > -0.05) f = Math.max(f, Math.exp(-Math.pow((ly - 0.1) / 0.025, 2))); // horizontal fissure, right lung only
  return f;
}

// surface points for one lung, relative to its centre so it can breathe around it
export function sampleLung(i, N, rand) {
  const c = LUNG_C[i], pos = new Float32Array(N * 3), rnd = new Float32Array(N), nrm = new Float32Array(N * 3), crease = new Float32Array(N);
  const C = 0.06, X0 = c[0] - 0.5, Y0 = -2.5, Z0 = -0.55, NX = 17, NY = 24, NZ = 17, cells = [], e = 0.004;
  for (let a = 0; a < NX; a++) for (let b = 0; b < NY; b++) for (let l = 0; l < NZ; l++) {
    const x = X0 + (a + 0.5) * C, y = Y0 + (b + 0.5) * C, z = Z0 + (l + 0.5) * C;
    if (Math.abs(oneLung(x, y, z, i)) < C * 0.9) cells.push(x - C / 2, y - C / 2, z - C / 2);
  }
  const nc = cells.length / 3; let k = 0, guard = 0;
  while (k < N && nc && guard++ < 2e6) {
    const q = ((rand() * nc) | 0) * 3, x = cells[q] + rand() * C, y = cells[q + 1] + rand() * C, z = cells[q + 2] + rand() * C;
    if (Math.abs(oneLung(x, y, z, i)) >= 0.01) continue;
    const ga = oneLung(x + e, y - e, z - e, i), gb = oneLung(x - e, y - e, z + e, i), gc = oneLung(x - e, y + e, z - e, i), gd = oneLung(x + e, y + e, z + e, i);
    const gx = ga - gb - gc + gd, gy = -ga - gb + gc + gd, gz = -ga + gb - gc + gd, gl = Math.hypot(gx, gy, gz) || 1;
    pos.set([x - c[0], y - c[1], z - c[2]], k * 3); nrm.set([gx / gl, gy / gl, gz / gl], k * 3);
    rnd[k] = rand(); crease[k] = fissure(x, y, z, i); k++;
  }
  return { pos: pos.subarray(0, k * 3), rnd: rnd.subarray(0, k), nrm: nrm.subarray(0, k * 3), crease: crease.subarray(0, k) };
}

// where each main bronchus enters its lung
export const HILUM = [[-0.44, -1.62, -0.12], [0.48, -1.64, -0.12]];
export const TRACHEA = [[0, -1.12, -0.2], [0, -1.5, -0.2]];

// the bronchial tree: branches that split and shrink as they spread through each lung.
// Returns segments in world space: [x0,y0,z0, x1,y1,z1, depth]
export function bronchi(i, rand) {
  const segs = [], s = SIDE[i];
  const grow = (p, dir, len, depth) => {
    let end = [p[0] + dir[0] * len, p[1] + dir[1] * len, p[2] + dir[2] * len];
    if (oneLung(...end, i) > -0.03) { len *= 0.5; end = [p[0] + dir[0] * len, p[1] + dir[1] * len, p[2] + dir[2] * len]; if (oneLung(...end, i) > -0.02) return; }
    segs.push([...p, ...end, depth]);
    if (depth >= 6) return;
    for (let b = 0; b < 2; b++) {
      // tilt each child away from its parent, with a pull down and outward to fill the lung
      const r = [rand() - 0.5, rand() - 0.5, rand() - 0.5];
      const nd = [dir[0] + r[0] * 1.3 + s * 0.15, dir[1] + r[1] * 1.3 - 0.2, dir[2] + r[2] * 1.3 + (b ? 0.35 : -0.35)];
      const l = Math.hypot(...nd) || 1;
      grow(end, [nd[0] / l, nd[1] / l, nd[2] / l], len * 0.74, depth + 1);
    }
  };
  const d0 = [s * 0.55, -0.75, 0.05], l0 = Math.hypot(...d0);
  grow(HILUM[i], d0.map(v => v / l0), 0.2, 1);
  return segs;
}

// a random point inside a lung (for notes that live there)
export function insideLung(rand) {
  for (let t = 0; t < 400; t++) {
    const i = rand() < 0.5 ? 0 : 1, c = LUNG_C[i];
    const x = c[0] + (rand() - 0.5) * 0.7, y = -2.35 + rand() * 1.15, z = c[2] + (rand() - 0.5) * 0.8;
    if (oneLung(x, y, z, i) < -0.05) return [x, y, z];
  }
  return LUNG_C[0].slice();
}
