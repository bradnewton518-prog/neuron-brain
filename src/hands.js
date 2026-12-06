// Arms and hands: the bones, the brachial plexus and its nerves, and the hands where client sites live.
// World coordinates: x to the viewer's right, y up, z toward the viewer. s = -1 is the body's right side, +1 its left.
// Arms hang in the anatomical position: palms facing forward, thumbs pointing away from the body.
import { LEVELS, spineZ, sp } from './nerves.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lerp = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];

export const SHOULDER = s => [s * 1.1, -1.24, -0.14];
export const ELBOW = s => [s * 1.18, -2.35, -0.12];
export const WRIST = s => [s * 1.27, -3.12, 0.0];
const AXILLA = s => [s * 0.86, -1.42, -0.17];

// the hand's own frame: u across the palm toward the thumb, v from the wrist toward the fingertips, w out of the palm
const FRAME = [-1, 1].map(s => {
  const v = norm([s * 0.08, -1, 0.06]), w0 = [0, 0.06, 1];
  const c = norm(cross(w0, v)), u = [c[0] * s, c[1] * s, c[2] * s];
  const w = norm(cross(v, c)); // out of the palm, toward the viewer
  return { u, v: [-v[0], -v[1], -v[2]], w };
});
// local hand point [u, v, w] (v negative toward the fingers) to world
export function handToWorld(s, p) {
  const F = FRAME[s < 0 ? 0 : 1], o = WRIST(s);
  return [0, 1, 2].map(k => o[k] + F.u[k] * p[0] + F.v[k] * p[1] + F.w[k] * p[2]);
}
export const handDir = (s, n) => { const F = FRAME[s < 0 ? 0 : 1]; return [0, 1, 2].map(k => F.u[k] * n[0] + F.v[k] * n[1] + F.w[k] * n[2]); };

// fingers in hand coordinates: index (thumb side) to little finger, then the thumb
const KNUCKLE_V = -0.235;
export const FINGERS = [
  { name: 'index', base: [0.066, KNUCKLE_V, 0], tip: [0.088, KNUCKLE_V - 0.2, 0.01], r: 0.021 },
  { name: 'middle', base: [0.022, KNUCKLE_V - 0.008, 0], tip: [0.026, KNUCKLE_V - 0.225, 0.01], r: 0.022 },
  { name: 'ring', base: [-0.022, KNUCKLE_V - 0.004, 0], tip: [-0.032, KNUCKLE_V - 0.205, 0.01], r: 0.021 },
  { name: 'little', base: [-0.064, KNUCKLE_V + 0.01, 0], tip: [-0.09, KNUCKLE_V - 0.15, 0.008], r: 0.018 },
  { name: 'thumb', base: [0.075, -0.05, 0.01], mid: [0.145, -0.13, 0.03], tip: [0.19, -0.22, 0.045], r: 0.024 }
];

const capsule = (p, a, b, r) => {
  const ab = sub(b, a), ap = sub(p, a), h = Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2)));
  return Math.hypot(ap[0] - ab[0] * h, ap[1] - ab[1] * h, ap[2] - ab[2] * h) - r;
};
function smin(a, b, k) { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; }

// the hand's surface: a rounded palm, four fingers and a thumb, in hand coordinates
export function handField(u, v, w) {
  const qx = Math.abs(u) - 0.085, qy = Math.abs(v + 0.12) - 0.1, qz = Math.abs(w) - 0.012;
  let d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - 0.022;
  const p = [u, v, w];
  for (const f of FINGERS) {
    d = smin(d, f.mid ? Math.min(capsule(p, f.base, f.mid, f.r), capsule(p, f.mid, f.tip, f.r * 0.92)) : capsule(p, f.base, f.tip, f.r), 0.03);
  }
  return d;
}
// creases: finger joints and the lines across the palm
export function handCrease(u, v, w) {
  let c = 0;
  for (const f of FINGERS.slice(0, 4)) {
    const L = f.tip[1] - f.base[1];
    for (const fr of [0.05, 0.47, 0.73]) c = Math.max(c, Math.exp(-Math.pow((v - (f.base[1] + L * fr)) / 0.006, 2)) * (Math.abs(u - (f.base[0] + (f.tip[0] - f.base[0]) * fr)) < f.r * 1.3 ? 1 : 0));
  }
  if (w > 0) {
    c = Math.max(c, Math.exp(-Math.pow((v + 0.18 - 0.25 * u) / 0.006, 2)) * (u < 0.07 ? 1 : 0)); // heart line
    c = Math.max(c, Math.exp(-Math.pow((v + 0.15 + 0.15 * u) / 0.006, 2)) * (u > -0.04 ? 1 : 0)); // head line
    c = Math.max(c, Math.exp(-Math.pow((Math.hypot(u - 0.11, v + 0.21) - 0.13) / 0.006, 2)) * (v > -0.2 && v < -0.03 ? 1 : 0)); // life line
  }
  return c;
}

// points on a hand's surface, already in world space
export function sampleHand(s, N, rand) {
  const pos = [], nrm = [], rnd = [], crease = [], col = [], part = [], e = 0.003;
  let guard = 0;
  while (pos.length < N * 3 && guard++ < 4e6) {
    const u = -0.13 + rand() * 0.36, v = -0.48 + rand() * 0.5, w = -0.06 + rand() * 0.13;
    if (Math.abs(handField(u, v, w)) >= 0.005) continue;
    const g = norm([handField(u + e, v, w) - handField(u - e, v, w), handField(u, v + e, w) - handField(u, v - e, w), handField(u, v, w + e) - handField(u, v, w - e)]);
    const c = handCrease(u, v, w);
    pos.push(...handToWorld(s, [u, v, w])); nrm.push(...handDir(s, g)); rnd.push(rand()); crease.push(c * 0.8);
    col.push(...(c > 0.3 ? [1.0, 0.82, 0.55] : [0.85, 0.62, 0.5])); part.push(3);
  }
  return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), rnd: new Float32Array(rnd), crease: new Float32Array(crease), col: new Float32Array(col), part: new Float32Array(part) };
}

// where a spinal nerve root leaves the spine (matches nerves.js)
const root = (name, s) => { const y = LEVELS.find(l => l.name === name).y; return [s * 0.075, y - 0.012, spineZ(y) + 0.005]; };

// the brachial plexus (C5–T1) and the five big nerves of the arm, down to every fingertip
export function armNerves(s) {
  const nerves = [], add = (pts, r, u, d = 600) => { nerves.push({ pts, r, u, d }); return pts; };
  const H = p => handToWorld(s, p), ax = AXILLA(s);
  // roots join into upper, middle and lower trunks, pass behind the collarbone and regroup as cords in the armpit
  const upper = [s * 0.28, -1.27, -0.36], middle = [s * 0.29, -1.31, -0.38], lower = [s * 0.3, -1.35, -0.4], div = [s * 0.55, -1.36, -0.26];
  for (const n of ['C5', 'C6']) add([root(n, s), [s * 0.17, root(n, s)[1] - 0.02, -0.42], upper], 0.004, 0.3);
  add([root('C7', s), [s * 0.17, -1.3, -0.44], middle], 0.004, 0.3);
  for (const n of ['C8', 'T1']) add([root(n, s), [s * 0.17, root(n, s)[1] - 0.015, -0.45], lower], 0.004, 0.3);
  for (const t of [upper, middle, lower]) add([t, lerp(t, div, 0.5), div, ax], 0.006, 0.15, 800);
  // median nerve: down the inside of the arm, through the wrist to the thumb, index, middle and ring fingers
  const median = add([ax, [s * 1.02, -1.9, -0.07], [s * 1.14, -2.33, -0.04], [s * 1.21, -2.75, -0.01], H([0.01, 0.0, 0.02]), H([0.01, -0.1, 0.02])], 0.006, 0.1, 800);
  // ulnar nerve: behind the elbow (the funny bone) and down the little-finger side
  const ulnar = add([ax, [s * 0.99, -1.9, -0.15], [s * 1.08, -2.36, -0.2], [s * 1.17, -2.78, -0.05], H([-0.07, 0.0, 0.01]), H([-0.06, -0.1, 0.015])], 0.005, 0.15, 750);
  // radial nerve: spirals round the back of the upper arm, then down the thumb side to the back of the hand
  add([ax, [s * 1.08, -1.65, -0.26], [s * 1.2, -2.0, -0.2], [s * 1.25, -2.33, -0.12], [s * 1.31, -2.75, -0.07], H([0.07, 0.0, -0.02]), H([0.09, -0.08, -0.03]), H([0.12, -0.12, -0.01])], 0.005, 0.2, 700);
  // musculocutaneous (front of the upper arm) and axillary (round the shoulder) nerves
  add([ax, [s * 1.03, -1.7, -0.02], [s * 1.17, -2.28, 0.0], [s * 1.27, -2.7, 0.0]], 0.004, 0.4, 600);
  add([ax, [s * 1.06, -1.42, -0.26], [s * 1.16, -1.36, -0.1]], 0.004, 0.45, 600);
  // digital nerves along every finger
  const digital = [];
  FINGERS.forEach((f, k) => {
    const from = k >= 2 && k <= 3 ? ulnar[ulnar.length - 1] : median[median.length - 1];
    const tip = lerp(f.base, f.tip, 0.92), pts = [from, H([f.base[0], f.base[1] + 0.06, 0.02]), H(f.mid || lerp(f.base, f.tip, 0.5)), H([tip[0], tip[1], tip[2] + 0.012])];
    add(pts, 0.003, 0.6, 600); digital.push(pts);
  });
  return { nerves, median, ulnar, digital };
}

// the route a command takes from the brain stem down the cord, out through the plexus and down the arm to the hand
export function armRoute(s) {
  return [[0, -0.5, -0.38], [0, -0.8, -0.38], sp(-1.1), sp(-1.25), root('C7', s), [s * 0.29, -1.31, -0.38], [s * 0.55, -1.36, -0.26], AXILLA(s),
    [s * 1.02, -1.9, -0.07], [s * 1.14, -2.33, -0.04], [s * 1.21, -2.75, -0.01], handToWorld(s, [0.01, 0.0, 0.02])];
}

// a feeling from a fingertip travels up the finger, the median (or ulnar) nerve and the plexus, then up the cord
export function armSensor(s, k) {
  const A = armNerves(s), nerve = k >= 2 && k <= 3 ? A.ulnar : A.median;
  return [...A.digital[k].slice().reverse(), ...nerve.slice(0, -1).reverse(), [s * 0.55, -1.36, -0.26], [s * 0.29, -1.31, -0.38], root('C7', s), sp(-1.2), sp(-1.1), [0, -1.0, -0.39]];
}

// the arm and hand bones as faint ivory dust
export function armBones(rand) {
  const P = [];
  const bone = (a, b, r, dens = 9000) => {
    const L = Math.hypot(...sub(b, a)), n = Math.max(20, L * r * dens | 0), d = norm(sub(b, a));
    const t1 = norm(cross(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), t2 = cross(d, t1);
    for (let q = 0; q < n; q++) {
      const f = rand(), ang = rand() * Math.PI * 2, rr = r * (1 + 0.6 * Math.pow(Math.abs(f - 0.5) * 2, 6)); // ends swell
      for (let k = 0; k < 3; k++) P.push(a[k] + (b[k] - a[k]) * f + (t1[k] * Math.cos(ang) + t2[k] * Math.sin(ang)) * rr);
    }
  };
  const ball = (c, r, n) => { for (let q = 0; q < n; q++) { const u = rand() * 2 - 1, a = rand() * Math.PI * 2, k = Math.sqrt(1 - u * u); P.push(c[0] + r * k * Math.cos(a), c[1] + r * u, c[2] + r * k * Math.sin(a)); } };
  for (const s of [-1, 1]) {
    const H = p => handToWorld(s, p), sh = SHOULDER(s), el = ELBOW(s), wr = WRIST(s);
    bone([s * 0.09, -1.27, 0.1], [s * 0.55, -1.24, 0.05], 0.011); bone([s * 0.55, -1.24, 0.05], [s * 1.02, -1.2, -0.1], 0.011); // collarbone
    ball([sh[0] - s * 0.02, sh[1] - 0.06, sh[2]], 0.045, 160);                                                                    // head of the humerus
    bone([sh[0] - s * 0.01, sh[1] - 0.08, sh[2]], el, 0.018);                                                                       // humerus
    bone([el[0] + s * 0.03, el[1] - 0.02, el[2] + 0.02], H([0.05, 0.01, 0]), 0.012);                                               // radius (thumb side)
    bone([el[0] - s * 0.03, el[1] + 0.03, el[2] - 0.03], H([-0.05, 0.01, 0]), 0.012);                                              // ulna
    ball(H([0, -0.035, 0]), 0.035, 140);                                                                                            // wrist bones
    for (const f of FINGERS) {
      if (f.mid) { bone(H([0.04, -0.04, 0.005]), H(f.base.map((v, k) => (v + f.mid[k]) / 2)), 0.009); bone(H(lerp(f.base, f.mid, 0.6)), H(lerp(f.mid, f.tip, 0.85)), 0.008); continue; }
      bone(H([f.base[0] * 0.55, -0.07, 0]), H([f.base[0], f.base[1] + 0.01, 0]), 0.008);                                        // metacarpal
      const L = [0.04, 0.5, 0.76, 0.95];
      for (let j = 0; j < 3; j++) bone(H(lerp(f.base, f.tip, L[j] + 0.02)), H(lerp(f.base, f.tip, L[j + 1] - 0.02)), 0.007 - j * 0.001); // finger bones
    }
  }
  return new Float32Array(P);
}

// spots where client sites sit: fingertips first, then the palm, alternating hands
export function clientSpots(count, rand) {
  const perHand = [];
  for (const s of [-1, 1]) {
    const list = [];
    [1, 0, 2, 4, 3].forEach(k => { const f = FINGERS[k], p = lerp(f.mid || f.base, f.tip, 0.9); list.push({ s, p: handToWorld(s, [p[0], p[1], p[2] + 0.03]), finger: k }); });
    for (const v of [-0.09, -0.15, -0.2]) for (const u of [0.05, 0.0, -0.05]) list.push({ s, p: handToWorld(s, [u, v, 0.045]), finger: -1, local: [u, v] });
    perHand.push(list);
  }
  const out = [];
  for (let k = 0; k < count; k++) {
    const s = k % 2 ? 1 : -1, list = perHand[k % 2], j = k >> 1;
    if (j < list.length) out.push(list[j]);
    else { const u = (rand() - 0.5) * 0.14, v = -0.05 - rand() * 0.17; out.push({ s, p: handToWorld(s, [u, v, 0.05 + rand() * 0.03]), finger: -1, local: [u, v] }); }
  }
  return out;
}
// the last stretch of a command, from the wrist to the client's spot
export function spotRoute(spot) {
  const s = spot.s, H = p => handToWorld(s, p);
  if (spot.finger >= 0) {
    const f = FINGERS[spot.finger], mid = f.mid || lerp(f.base, f.tip, 0.5);
    return [H([0.01, -0.1, 0.02]), H([f.base[0], f.base[1] + 0.06, 0.03]), H([mid[0], mid[1], mid[2] + 0.025]), spot.p];
  }
  return [H([0.01, -0.06, 0.03]), spot.p];
}
