// An anatomical heart built from a signed distance field (<0 inside).
// Local axes: x to the viewer's right, y up, z toward the viewer (the heart's front).
// Parts: 0 ventricle muscle, 1 atrium, 2 artery (aorta and its branches), 3 vein (venae cavae, pulmonary vessels)

const ell = (x, y, z, c) => Math.hypot((x - c[0]) / c[3], (y - c[1]) / c[4], (z - c[2]) / c[5]) - 1;
function smin(a, b, k) { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; }
function cap(x, y, z, s) {
  const pax = x - s[0], pay = y - s[1], paz = z - s[2], bax = s[3] - s[0], bay = s[4] - s[1], baz = s[5] - s[2];
  const h = Math.min(1, Math.max(0, (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz)));
  return Math.hypot(pax - bax * h, pay - bay * h, paz - baz * h) - s[6];
}
const tube = (pts, r) => pts.slice(1).map((p, i) => [...pts[i], ...p, r]);
const minCaps = (x, y, z, caps) => { let d = 1e9; for (const s of caps) { const v = cap(x, y, z, s); if (v < d) d = v; } return d; };

// ventricles: a full, rounded base tapering to a blunt apex down and to the body's left
const VENT = [[0.02, 0.0, 0, 0.92, 0.8, 0.78], [0.3, -0.6, 0.06, 0.62, 0.7, 0.58], [-0.22, -0.15, 0.24, 0.72, 0.72, 0.6]];
// atria sit plump on top, with their ear-like auricles folding forward
const ATRIA = [[-0.7, 0.5, 0, 0.45, 0.45, 0.46], [0.36, 0.55, -0.38, 0.5, 0.36, 0.4], [0.72, 0.52, 0.22, 0.27, 0.16, 0.19], [-0.52, 0.7, 0.36, 0.25, 0.16, 0.18]];

export const AORTA_ROOT = [0.02, 0.5, 0.1];
export const AORTA_UP = [-0.02, 1.0, 0.08];
export const AORTA_ARCH = [0.12, 1.3, -0.1];
// the three arch branches; the carotids carry blood up to the brain
export const CAROTIDS = [[0.0, 1.62, -0.12], [0.22, 1.66, -0.22], [0.44, 1.6, -0.32]];
const ARTERY = [
  ...tube([AORTA_ROOT, AORTA_UP, AORTA_ARCH, [0.4, 1.36, -0.3], [0.6, 1.12, -0.45], [0.64, 0.6, -0.52]], 0.2),
  ...tube([[0.04, 1.38, -0.12], CAROTIDS[0]], 0.075), ...tube([[0.22, 1.44, -0.2], CAROTIDS[1]], 0.07), ...tube([[0.4, 1.4, -0.3], CAROTIDS[2]], 0.07)
];
const VEIN = [
  ...tube([[0.2, 0.4, 0.48], [0.26, 0.8, 0.38], [0.4, 1.0, 0.12]], 0.17),          // pulmonary trunk
  ...tube([[0.4, 1.0, 0.12], [0.92, 0.95, -0.08]], 0.12), ...tube([[0.4, 1.0, 0.12], [-0.3, 0.92, -0.35]], 0.12),
  ...tube([[-0.68, 0.7, -0.02], [-0.64, 1.38, -0.05]], 0.15),                       // superior vena cava
  ...tube([[-0.6, 0.05, -0.2], [-0.58, -0.45, -0.25]], 0.14),                       // inferior vena cava
  ...tube([[0.5, 0.55, -0.55], [0.95, 0.6, -0.7]], 0.075), ...tube([[0.22, 0.52, -0.62], [-0.12, 0.56, -0.85]], 0.075) // pulmonary veins
];

// soft, uneven bumps so the muscle doesn't look machined
const lumps = (x, y, z) => 0.014 * Math.sin(7 * x + 2) * Math.sin(6 * y + 1) * Math.sin(8 * z) + 0.008 * Math.sin(13 * x + 9 * y) * Math.sin(11 * z - 5 * y);

function chambers(x, y, z) {
  let v = ell(x, y, z, VENT[0]); v = smin(v, ell(x, y, z, VENT[1]), 0.35); v = smin(v, ell(x, y, z, VENT[2]), 0.35);
  let a = 1e9; for (const c of ATRIA) a = smin(a, ell(x, y, z, c), 0.12);
  return { v, a, d: smin(v, a, 0.2) + lumps(x, y, z) };
}

// coronary arteries run in grooves over the surface, so their paths are pulled onto the chambers first
const CORONARY_PATHS = [
  [[0.14, 0.5, 0.72], [0.12, 0.06, 0.9], [0.24, -0.54, 0.72], [0.46, -1.2, 0.3]],      // left anterior descending
  [[0.14, 0.18, 0.86], [0.54, -0.18, 0.72], [0.74, -0.54, 0.42]],                      // diagonal
  [[-0.14, 0.38, 0.72], [-0.66, 0.24, 0.6], [-1.0, -0.06, 0.12], [-0.72, -0.36, -0.54]],// right coronary
  [[-0.9, 0.06, 0.42], [-0.66, -0.54, 0.42], [-0.24, -0.96, 0.36]],                    // right marginal
  [[0.3, 0.46, 0.6], [0.84, 0.34, 0.3], [0.96, 0, -0.3]],                              // circumflex
  [[0.86, 0.26, 0.24], [0.9, -0.36, 0.18], [0.66, -0.84, 0.06]]                        // obtuse marginal
];
function toSurface(p) {
  const e = 0.004;
  for (let it = 0; it < 14; it++) {
    const d = chambers(p[0], p[1], p[2]).d;
    const g = [0, 1, 2].map(k => { const q = p.slice(), r = p.slice(); q[k] += e; r[k] -= e; return (chambers(...q).d - chambers(...r).d) / (2 * e); });
    const gg = g[0] * g[0] + g[1] * g[1] + g[2] * g[2] || 1;
    for (let k = 0; k < 3; k++) p[k] -= d * g[k] / gg;
  }
  return p;
}
function catmull(pts, n) {
  const out = [];
  for (let s = 0; s < n; s++) {
    const f = s / (n - 1) * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)), t = f - i;
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    out.push([0, 1, 2].map(k => 0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t * t * t)));
  }
  return out;
}
let CORONARY = null;
function coronaries() {
  if (CORONARY) return CORONARY;
  CORONARY = [];
  for (const path of CORONARY_PATHS) {
    const pts = catmull(path, 22).map(p => toSurface(p.slice()));
    // centre lines only (radius 0): the field adds the tube and the groove around it
    for (let i = 0; i < pts.length - 1; i++) CORONARY.push([...pts[i], ...pts[i + 1], 0, 0.032 * (1 - 0.45 * i / pts.length)]);
  }
  return CORONARY;
}

// full field, plus which part a point belongs to and whether it sits on a coronary artery or the fat beside it
export function heartField(x, y, z, info) {
  const c = chambers(x, y, z);
  const art = minCaps(x, y, z, ARTERY), vein = minCaps(x, y, z, VEIN);
  let ch = c.d, cor = 1e9, line = 1e9;
  if (Math.abs(c.d) < 0.12) {
    for (const s of coronaries()) { const l = cap(x, y, z, s); if (l - s[7] < cor) { cor = l - s[7]; line = l; } }
    ch += 0.03 * Math.exp(-Math.pow(line / 0.07, 2)); // the groove the vessel lies in
  }
  let d = smin(smin(ch, art, 0.12), vein, 0.1);
  if (cor < 1e8) d = smin(d, cor, 0.035);
  if (info) {
    const m = Math.min(c.v, c.a, art, vein);
    info.part = m === c.v ? 0 : m === c.a ? 1 : m === art ? 2 : 3;
    info.coronary = cor < 0.014 ? 1 : 0;
    info.fat = !info.coronary && line < 0.11 && info.part < 2 ? 1 : 0;
  }
  return d;
}
export const insideChambers = (x, y, z) => chambers(x, y, z).d < -0.06;

const COLORS = [[0.82, 0.13, 0.2], [0.72, 0.17, 0.28], [0.95, 0.36, 0.4], [0.36, 0.42, 0.95]];
const CORONARY_COLOR = [1.0, 0.3, 0.28], FAT_COLOR = [1.0, 0.72, 0.38];

// sample glowing points over the surface
let CACHE = null;
export function sampleHeart(N, rand) {
  if (CACHE && CACHE.N === N) return CACHE;
  const pos = new Float32Array(N * 3), rnd = new Float32Array(N), nrm = new Float32Array(N * 3), crease = new Float32Array(N), col = new Float32Array(N * 3), part = new Float32Array(N);
  const e = 0.004, info = {}; let k = 0, guard = 0;
  // coarse grid first: only cells the surface passes through get sampled
  const C = 0.06, X0 = -1.3, Y0 = -1.5, Z0 = -1.05, NX = 45, NY = 55, NZ = 37, cells = [];
  for (let i = 0; i < NX; i++) for (let j = 0; j < NY; j++) for (let l = 0; l < NZ; l++) {
    const cx = X0 + (i + 0.5) * C, cy = Y0 + (j + 0.5) * C, cz = Z0 + (l + 0.5) * C;
    if (Math.abs(heartField(cx, cy, cz)) < C * 0.9) cells.push(cx - C / 2, cy - C / 2, cz - C / 2);
  }
  const nc = cells.length / 3;
  while (k < N && guard++ < 3e6) {
    const c = ((rand() * nc) | 0) * 3, x = cells[c] + rand() * C, y = cells[c + 1] + rand() * C, z = cells[c + 2] + rand() * C;
    if (Math.abs(heartField(x, y, z)) >= 0.011) continue;
    heartField(x, y, z, info);
    // tetrahedral gradient: four samples instead of six
    const a = heartField(x + e, y - e, z - e), b = heartField(x - e, y - e, z + e), c2 = heartField(x - e, y + e, z - e), d2 = heartField(x + e, y + e, z + e);
    const gx = a - b - c2 + d2, gy = -a - b + c2 + d2, gz = -a + b - c2 + d2;
    const gl = Math.hypot(gx, gy, gz) || 1;
    pos.set([x, y, z], k * 3); nrm.set([gx / gl, gy / gl, gz / gl], k * 3); rnd[k] = rand();
    // coronaries and their fat ride on the muscle, so they move with it
    part[k] = info.coronary || info.fat ? (info.part === 1 ? 1 : 0) : info.part;
    // faint spiralling muscle fibres on the ventricles
    const fibre = info.part === 0 ? Math.pow(Math.max(0, Math.sin(30 * y + 5 * Math.atan2(z, x))), 10) * 0.2 : 0;
    crease[k] = info.coronary ? 0.7 : info.fat ? 0.3 : fibre;
    const base = info.coronary ? CORONARY_COLOR : info.fat ? FAT_COLOR : COLORS[info.part], j = 0.85 + 0.3 * rand();
    col.set([base[0] * j, base[1] * j, base[2] * j], k * 3);
    k++;
  }
  return CACHE = { N, k, pos: pos.subarray(0, k * 3), rnd: rnd.subarray(0, k), nrm: nrm.subarray(0, k * 3), crease: crease.subarray(0, k), col: col.subarray(0, k * 3), part: part.subarray(0, k) };
}
