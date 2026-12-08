// The circulatory system: the named arteries and veins of the head, neck, chest, abdomen, pelvis, arms and hands,
// plus the pulmonary circuit through the lungs. World coordinates: x to the viewer's right, y up, z toward the viewer.
// s = -1 is the body's right side, +1 its left.
//
// Each vessel tree is rooted at the heart and grows outward, so every vessel knows its route back to the heart:
//   art  systemic arteries  (oxygenated, red,  blood flows away from the heart)
//   vein systemic veins     (deoxygenated, blue, blood flows back to the heart)
//   pa   pulmonary arteries (deoxygenated, blue, heart to lungs)
//   pv   pulmonary veins    (oxygenated, red,  lungs to heart)
import { spineZ } from './nerves.js';
import { handToWorld, FINGERS } from './hands.js';
import { oneLung, HILUM } from './lungs.js';
import { KIDNEYS, SPLEEN } from './organs.js';

const S = [-1, 1];
const lerp = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const norm = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// the brain's surfaces (matching the brain shell), so cerebral vessels lie on the cortex
function hemi(s, n, k = 1.03) { const d = norm(n); return [s * (0.46 + 0.6 * d[0] * k), 0.12 + 0.72 * d[1] * k, 1.12 * d[2] * k]; }
function temporal(s, n, k = 1.04) { const d = norm(n); return [s * (0.62 + 0.36 * d[0] * k), -0.32 + 0.3 * d[1] * k, 0.18 + 0.62 * d[2] * k]; }
// the medial face of a hemisphere, angle a from the front (0) over the top to the back (PI)
const medial = (s, a, k = 0.97) => [s * 0.05, 0.12 + 0.5 * Math.sin(a) * k, 0.79 * Math.cos(a) * k];
// the midline crest between the hemispheres, where the superior sagittal sinus runs
const crest = a => [0, 0.12 + 0.56 * Math.sin(a), 0.84 * Math.cos(a)];

// closest point on a polyline: the segment index k before it
function segIndex(pts, p) {
  let best = 1e9, bi = 0;
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k], b = pts[k + 1], ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const L2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1;
    const h = Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / L2));
    const d = dist(p, lerp(a, b, h)); if (d < best) { best = d; bi = k; }
  }
  return bi;
}

export function circulation(H, rand) {
  const V = [];
  // tier: 0 great vessel .. 4 twig; sets thickness, density and how strongly it pulses
  const R = [0.016, 0.009, 0.006, 0.0038, 0.0024], D = [1100, 850, 650, 450, 320];
  const add = (kind, name, pts, tier, parent = null) => {
    const v = { kind, name, pts, tier, r: R[tier], d: D[tier], parent, at: parent ? segIndex(parent.pts, pts[0]) : 0, kids: 0 };
    if (parent) parent.kids++;
    V.push(v); return v;
  };

  /* ---------------- systemic arteries ---------------- */
  // aorta: ascending, the arch, then down the left front of the spine, through the diaphragm (T12) to the
  // bifurcation in front of L4
  const z = (y, dz) => spineZ(y) + dz;
  const AO = add('art', 'aorta', [
    H([0.02, 0.5, 0.1]), H([-0.02, 1.0, 0.08]), H([0.12, 1.3, -0.1]), H([0.4, 1.36, -0.3]), H([0.6, 1.12, -0.45]), H([0.64, 0.6, -0.52]),
    [0.13, -1.7, -0.36], [0.09, -1.85, z(-1.85, 0.2)], [0.08, -2.05, z(-2.05, 0.2)], [0.07, -2.25, z(-2.25, 0.2)], [0.06, -2.4, z(-2.4, 0.22)],
    [0.05, -2.5, z(-2.5, 0.24)], [0.045, -2.6, z(-2.6, 0.24)], [0.04, -2.7, z(-2.7, 0.24)], [0.03, -2.8, z(-2.8, 0.25)]
  ], 0);
  const aoAt = y => { const p = AO.pts; for (let k = 6; k < p.length - 1; k++) if (y <= p[k][1] && y >= p[k + 1][1]) return lerp(p[k], p[k + 1], (p[k][1] - y) / (p[k][1] - p[k + 1][1])); return p[p.length - 1]; };

  // the three branches of the arch
  const RS = [-0.07, -1.12, 0.12]; // where the brachiocephalic trunk splits, behind the right sternoclavicular joint
  const BT = add('art', 'brachiocephalic trunk', [H([0.04, 1.38, -0.12]), H([0.0, 1.62, -0.12]), RS], 1, AO);
  const LCC = add('art', 'left common carotid', [H([0.22, 1.44, -0.2]), H([0.22, 1.66, -0.22]), [0.12, -1.05, 0.05], [0.14, -0.93, -0.02]], 1, AO);
  const RCC = add('art', 'right common carotid', [RS, [-0.12, -1.02, 0.04], [-0.14, -0.93, -0.02]], 1, BT);
  const LSA0 = H([0.4, 1.4, -0.3]);

  const ICAend = s => [s * 0.13, -0.47, 0.32], basTip = [0, -0.5, -0.12];
  let basilar = null;
  for (const s of S) {
    const CC = s < 0 ? RCC : LCC, CB = [s * 0.14, -0.93, -0.02];
    // internal carotid: up the neck, through the skull base and the S-bend of the carotid siphon
    const ICA = add('art', 'internal carotid', [CB, [s * 0.16, -0.82, -0.08], [s * 0.15, -0.66, -0.04], [s * 0.13, -0.56, 0.12], [s * 0.14, -0.5, 0.25], ICAend(s)], 1, CC);
    // external carotid and its main branches to the face and scalp
    const ECA = add('art', 'external carotid', [CB, [s * 0.2, -0.86, 0.1], [s * 0.3, -0.74, 0.24], [s * 0.36, -0.66, 0.3]], 2, CC);
    add('art', 'facial', [[s * 0.2, -0.86, 0.1], [s * 0.3, -0.82, 0.42], [s * 0.34, -0.66, 0.7], [s * 0.24, -0.5, 0.95]], 3, ECA);
    add('art', 'superficial temporal', [[s * 0.36, -0.66, 0.3], [s * 0.82, -0.62, 0.22], [s * 1.06, -0.32, 0.2], hemi(s, [0.85, 0.45, 0.3], 1.1)], 3, ECA);
    add('art', 'occipital', [[s * 0.22, -0.84, 0.0], [s * 0.42, -0.8, -0.45], [s * 0.42, -0.6, -0.95], hemi(s, [0.4, 0.0, -1.0], 1.1)], 3, ECA);
    add('art', 'maxillary', [[s * 0.33, -0.7, 0.27], [s * 0.36, -0.6, 0.48], [s * 0.28, -0.5, 0.62]], 3, ECA);
    add('art', 'middle meningeal', [[s * 0.35, -0.67, 0.29], [s * 0.7, -0.5, 0.3], hemi(s, [1, 0, 0.3], 1.06), hemi(s, [0.75, 0.65, 0.05], 1.06)], 4, ECA);

    // middle cerebral: out through the Sylvian fissure over the insula, then fanning across the side of the brain
    const ins = [s * 0.78, -0.16, 0.16];
    const MCA = add('art', 'middle cerebral', [ICAend(s), [s * 0.3, -0.47, 0.32], [s * 0.52, -0.42, 0.3], [s * 0.7, -0.28, 0.24], ins], 2, ICA);
    for (const n of [[0.6, 0.25, 0.85], [0.75, 0.6, 0.45], [0.8, 0.6, -0.05], [0.85, 0.35, -0.45], [0.8, 0.0, -0.75], [0.9, 0.55, 0.2]]) {
      const mid = hemi(s, [1, 0.15 + n[1] * 0.5, n[2] * 0.55]), end = hemi(s, n);
      const br = add('art', 'middle cerebral branch', [ins, mid, end], 3, MCA);
      add('art', 'cortical twig', [end, hemi(s, [n[0], n[1] + 0.25, n[2] + 0.15])], 4, br);
      add('art', 'cortical twig', [mid, hemi(s, [1, n[1] * 0.3 - 0.1, n[2] * 0.75 + 0.1])], 4, br);
    }
    for (const n of [[0.9, -0.3, 0.6], [1, -0.5, 0.0], [0.8, -0.6, -0.55]]) add('art', 'temporal branch', [ins, temporal(s, [1, 0.3, n[2] * 0.6]), temporal(s, n)], 3, MCA);
    // anterior cerebral: forward to meet its twin at the anterior communicating artery, then back over the corpus callosum
    const ACA = add('art', 'anterior cerebral', [ICAend(s), [s * 0.06, -0.45, 0.45], [s * 0.025, -0.42, 0.53], medial(s, -0.6, 0.92), medial(s, -0.1, 0.9), medial(s, 0.6, 0.88), medial(s, 1.3, 0.86), medial(s, 2.0, 0.86)], 2, ICA);
    for (const a of [-0.2, 0.4, 0.95, 1.5, 2.05]) add('art', 'anterior cerebral branch', [medial(s, a, 0.88), medial(s, a + 0.15, 1.0), hemi(s, [0.25, Math.sin(a + 0.25), Math.cos(a + 0.25) * 0.9])], 4, ACA);
    if (s < 0) add('art', 'anterior communicating', [[-0.025, -0.42, 0.53], [0.025, -0.42, 0.53]], 4, ACA);
    // posterior communicating: links the carotid to the posterior cerebral, closing the circle of Willis
    add('art', 'posterior communicating', [ICAend(s), [s * 0.14, -0.49, 0.12], [s * 0.11, -0.5, -0.08]], 4, ICA);

    // subclavian, axillary and brachial: one continuous artery from the arch (or brachiocephalic) to the elbow
    const start = s < 0 ? [RS, [-0.2, -1.13, 0.07]] : [LSA0, H([0.44, 1.6, -0.32]), [0.3, -1.15, 0.02]];
    const SA = add('art', s < 0 ? 'right subclavian' : 'left subclavian', [...start, [s * 0.36, -1.16, 0.01], [s * 0.52, -1.21, -0.02], [s * 0.7, -1.3, -0.07],
      [s * 0.86, -1.42, -0.1], [s * 0.96, -1.65, -0.06], [s * 1.03, -1.9, -0.04], [s * 1.1, -2.15, -0.01], [s * 1.15, -2.33, 0.01]], 1, s < 0 ? BT : AO);
    // vertebral: up through the holes in the neck vertebrae, round the atlas and into the skull
    const VA = add('art', 'vertebral', [[s * 0.3, -1.155, 0.015], [s * 0.15, -1.22, -0.2], [s * 0.065, -1.255, z(-1.255, 0.09)], [s * 0.06, -1.12, z(-1.12, 0.07)],
      [s * 0.1, -1.07, -0.46], [s * 0.05, -1.0, -0.33], [s * 0.015, -0.93, -0.22]], 2, SA);
    add('art', 'posterior inferior cerebellar', [[s * 0.05, -1.0, -0.33], [s * 0.16, -0.95, -0.5], [s * 0.26, -0.84, -0.86], [s * 0.12, -0.74, -1.12]], 3, VA);
    if (s > 0) basilar = add('art', 'basilar', [[0.015, -0.93, -0.22], [0, -0.85, -0.2], [0, -0.7, -0.2], [0, -0.58, -0.18], basTip], 2, VA);
    add('art', 'internal thoracic', [[s * 0.33, -1.16, 0.01], [s * 0.16, -1.3, 0.4], [s * 0.12, -1.7, 0.47], [s * 0.12, -2.1, 0.45], [s * 0.1, -2.5, 0.38], [s * 0.1, -2.9, 0.34]], 3, SA);
    add('art', 'thyrocervical trunk', [[s * 0.33, -1.16, 0.01], [s * 0.2, -1.12, -0.04], [s * 0.07, -1.12, -0.1]], 4, SA);
    add('art', 'thoracoacromial', [[s * 0.72, -1.31, -0.06], [s * 0.82, -1.26, 0.1], [s * 0.98, -1.27, 0.12]], 4, SA);
    add('art', 'lateral thoracic', [[s * 0.82, -1.38, -0.09], [s * 0.86, -1.7, 0.04], [s * 0.82, -2.05, 0.08]], 4, SA);
    add('art', 'subscapular', [[s * 0.88, -1.46, -0.1], [s * 0.84, -1.7, -0.32], [s * 0.72, -1.95, -0.5]], 3, SA);
    add('art', 'circumflex humeral', [[s * 0.9, -1.5, -0.09], [s * 1.04, -1.44, -0.3], [s * 1.2, -1.38, -0.14], [s * 1.12, -1.36, 0.04]], 4, SA);
    add('art', 'deep brachial', [[s * 0.97, -1.68, -0.06], [s * 1.12, -1.88, -0.26], [s * 1.26, -2.2, -0.19], [s * 1.27, -2.36, -0.08]], 3, SA);

    // forearm: radial down the thumb side, ulnar down the little-finger side; they meet again in the palmar arches
    const Hh = p => handToWorld(s, p), cub = [s * 1.15, -2.33, 0.01];
    const RA = add('art', 'radial', [cub, [s * 1.2, -2.45, 0.03], [s * 1.25, -2.75, 0.03], [s * 1.28, -3.0, 0.02], Hh([0.075, 0.01, 0.015]),
      Hh([0.095, -0.03, -0.02]), Hh([0.06, -0.08, -0.008]), Hh([0.03, -0.088, 0.004]), Hh([-0.02, -0.088, 0.004]), Hh([-0.062, -0.08, 0.008])], 2, SA);
    const UA = add('art', 'ulnar', [cub, [s * 1.12, -2.45, 0.02], [s * 1.13, -2.75, 0.02], [s * 1.18, -3.0, 0.02], Hh([-0.065, 0.01, 0.018]),
      Hh([-0.056, -0.08, 0.026]), Hh([-0.02, -0.126, 0.029]), Hh([0.025, -0.126, 0.029]), Hh([0.062, -0.09, 0.024]), Hh([0.075, -0.02, 0.018])], 2, SA);
    add('art', 'common interosseous', [[s * 1.125, -2.5, 0.015], [s * 1.2, -2.8, -0.04], [s * 1.26, -3.05, -0.03]], 3, UA);
    // proper digital arteries run along both sides of every finger, fed from the superficial arch
    FINGERS.forEach((f, k) => {
      const thumb = f.name === 'thumb';
      for (const side of [-1, 1]) {
        const at = g => { const p = f.mid && g < 0.5 ? lerp(f.base, f.mid, g * 2) : f.mid ? lerp(f.mid, f.tip, (g - 0.5) * 2) : lerp(f.base, f.tip, g); return Hh([p[0] + side * f.r * 0.62, p[1], p[2] + f.r * 0.55]); };
        const from = thumb ? Hh([0.06, -0.08, -0.004]) : Hh([f.base[0] * 0.8, -0.126, 0.029]);
        add('art', thumb ? 'princeps pollicis' : 'digital', [from, Hh([f.base[0] + side * f.r * 0.5, f.base[1] + 0.04, 0.026]), at(0.0), at(0.5), at(0.93)], 4, thumb ? RA : UA);
      }
    });
  }
  // posterior cerebrals and the arteries of the cerebellum, from the basilar
  for (const s of S) {
    const PCA = add('art', 'posterior cerebral', [basTip, [s * 0.11, -0.5, -0.1], [s * 0.28, -0.44, -0.42], [s * 0.36, -0.28, -0.82], hemi(s, [0.0, -0.05, -1.0])], 2, basilar);
    add('art', 'calcarine', [[s * 0.36, -0.28, -0.82], hemi(s, [-0.3, 0.05, -1.0]), medial(s, 2.6, 1.0)], 4, PCA);
    add('art', 'temporal branch', [[s * 0.28, -0.44, -0.42], temporal(s, [0.3, -1, -0.6]), temporal(s, [0.9, -0.6, -0.9])], 4, PCA);
    add('art', 'superior cerebellar', [[0, -0.53, -0.16], [s * 0.2, -0.52, -0.4], [s * 0.36, -0.42, -0.7], [s * 0.22, -0.32, -0.92]], 3, basilar);
    add('art', 'anterior inferior cerebellar', [[0, -0.75, -0.2], [s * 0.25, -0.76, -0.42], [s * 0.52, -0.68, -0.72]], 3, basilar);
  }

  // chest wall: posterior intercostal arteries from the aorta follow the ribs round to the front
  const rib = (s, y, k = 1) => {
    const w = 0.78 + 0.18 * Math.min(1, Math.max(0, (-1.3 - y) / 0.45)), b = z(y, 0.05);
    return [[s * 0.22, y, b], [s * 0.5, y - 0.02, b + 0.12], [s * w * 0.95, y - 0.06, -0.22], [s * w, y - 0.11, 0.08], [s * w * 0.72, y - 0.16, 0.38], [s * 0.24, y - 0.19, 0.48 * k]];
  };
  for (let L = 3; L <= 11; L++) {
    const y = -1.34 - (L - 1) * 0.094;
    for (const s of S) { const a = aoAt(y); add('art', 'intercostal', [a, ...rib(s, y)], 4, AO); }
  }

  // abdomen: the unpaired gut arteries in front, the paired ones to the sides
  const CT = [0.03, -2.47, -0.24];
  add('art', 'celiac trunk', [aoAt(-2.44), [0.035, -2.46, -0.3], CT], 2, AO);
  const celiac = V[V.length - 1];
  const CHA = add('art', 'common hepatic', [CT, [-0.12, -2.46, -0.2], [-0.25, -2.42, -0.14], [-0.33, -2.35, -0.1], [-0.46, -2.28, -0.02]], 3, celiac);
  add('art', 'right hepatic', [[-0.46, -2.28, -0.02], [-0.66, -2.3, 0.02]], 4, CHA);
  add('art', 'left hepatic', [[-0.33, -2.35, -0.1], [-0.18, -2.25, 0.08], [0.02, -2.22, 0.12]], 4, CHA);
  const GDA = add('art', 'gastroduodenal', [[-0.25, -2.42, -0.14], [-0.25, -2.55, -0.05], [-0.2, -2.62, 0.02]], 4, CHA);
  add('art', 'right gastro-omental', [[-0.2, -2.62, 0.02], [0.0, -2.68, 0.1], [0.18, -2.63, 0.12]], 4, GDA);
  const SPA = add('art', 'splenic', [CT, [0.12, -2.46, -0.26], [0.22, -2.43, -0.22], [0.32, -2.47, -0.26], [0.42, -2.42, -0.22], [0.52, -2.45, -0.24], [SPLEEN[0] - 0.07, SPLEEN[1], SPLEEN[2]]], 3, celiac);
  add('art', 'left gastro-omental', [[0.52, -2.45, -0.24], [0.42, -2.58, 0.04], [0.2, -2.63, 0.12]], 4, SPA);
  add('art', 'left gastric', [CT, [0.08, -2.4, -0.18], [0.16, -2.3, -0.1], [0.26, -2.28, -0.01]], 4, celiac);
  const SMA = add('art', 'superior mesenteric', [aoAt(-2.52), [0.04, -2.55, -0.25], [0.02, -2.65, -0.1], [-0.02, -2.85, -0.02], [-0.12, -3.02, 0.0]], 2, AO);
  add('art', 'middle colic', [[0.03, -2.6, -0.16], [0.0, -2.56, 0.04], [-0.12, -2.52, 0.12], [0.12, -2.52, 0.12]], 4, SMA);
  add('art', 'right colic', [[0.0, -2.76, -0.05], [-0.18, -2.76, -0.02], [-0.32, -2.74, 0.0]], 4, SMA);
  add('art', 'ileocolic', [[-0.06, -2.92, -0.01], [-0.2, -3.0, 0.0], [-0.32, -3.06, 0.0]], 4, SMA);
  for (let k = 0; k < 5; k++) { const y = -2.68 - k * 0.07, a = [0.0 - k * 0.02, y, -0.06]; add('art', 'jejunal', [a, [0.16, y - 0.03, 0.04], [0.3, y - 0.02 + (k % 2 ? 0.04 : -0.04), 0.08]], 4, SMA); }
  KIDNEYS.forEach((c, i) => {
    const s = i ? 1 : -1, hil = [c[0] - s * 0.1, c[1], c[2] + 0.02];
    // the right renal artery is longer and passes behind the inferior vena cava
    const RnA = add('art', 'renal', [aoAt(-2.56), [s * 0.15, -2.57, -0.42], hil], 2, AO);
    for (const dy of [-0.12, 0, 0.12]) add('art', 'segmental', [hil, [c[0], c[1] + dy, c[2] + 0.02]], 4, RnA);
    add('art', 'gonadal', [aoAt(-2.64), [s * 0.2, -2.8, -0.25], [s * 0.25, -3.05, -0.15], [s * 0.25, -3.3, -0.08]], 4, AO);
  });
  const IMA = add('art', 'inferior mesenteric', [aoAt(-2.72), [0.1, -2.78, -0.25], [0.2, -2.9, -0.15], [0.18, -3.1, -0.2], [0.08, -3.25, -0.3]], 3, AO);
  add('art', 'left colic', [[0.2, -2.9, -0.15], [0.32, -2.76, -0.05], [0.34, -2.6, -0.02]], 4, IMA);
  for (let L = 1; L <= 4; L++) { const y = -2.47 - (L - 1) * 0.1; for (const s of S) add('art', 'lumbar', [aoAt(y), [s * 0.12, y, z(y, 0.13)], [s * 0.22, y - 0.02, z(y, -0.04)]], 4, AO); }
  add('art', 'median sacral', [AO.pts[AO.pts.length - 1], [0.0, -3.0, -0.45], [0.0, -3.3, -0.56]], 4, AO);
  // the pelvis: common iliacs split into the external iliac (on to the leg) and internal iliac (pelvic organs)
  for (const s of S) {
    const CI = add('art', 'common iliac', [AO.pts[AO.pts.length - 1], [s * 0.12, -2.92, -0.32], [s * 0.22, -3.05, -0.3]], 1, AO);
    const EI = add('art', 'external iliac', [[s * 0.22, -3.05, -0.3], [s * 0.32, -3.2, -0.18], [s * 0.38, -3.35, -0.02], [s * 0.4, -3.5, 0.08]], 1, CI);
    add('art', 'inferior epigastric', [[s * 0.37, -3.33, -0.04], [s * 0.2, -3.15, 0.28], [s * 0.1, -2.92, 0.34]], 4, EI);
    const II = add('art', 'internal iliac', [[s * 0.22, -3.05, -0.3], [s * 0.2, -3.18, -0.42], [s * 0.17, -3.3, -0.48]], 2, CI);
    add('art', 'superior gluteal', [[s * 0.2, -3.18, -0.42], [s * 0.32, -3.2, -0.6]], 4, II);
    add('art', 'obturator', [[s * 0.19, -3.24, -0.45], [s * 0.3, -3.36, -0.2]], 4, II);
  }

  /* ---------------- systemic veins (rooted at the right atrium, drawn outward) ---------------- */
  const svcTop = H([-0.64, 1.38, -0.05]);
  const SVC = add('vein', 'superior vena cava', [H([-0.68, 0.7, -0.02]), lerp(H([-0.68, 0.7, -0.02]), svcTop, 0.5), svcTop], 0);
  const SSS = []; let rightTS = null, leftTS = null;
  for (const s of S) {
    const angle = [s * 0.24, -1.17, 0.1]; // where the internal jugular meets the subclavian vein
    const BCV = add('vein', 'brachiocephalic vein', s < 0 ? [svcTop, [-0.2, -1.21, 0.17], angle] : [svcTop, [-0.05, -1.22, 0.27], [0.12, -1.19, 0.21], angle], 1, SVC);
    // internal jugular, outside the carotid, up to the jugular foramen; then the sigmoid and transverse sinuses
    const IJV = add('vein', 'internal jugular', [angle, [s * 0.22, -1.05, 0.03], [s * 0.22, -0.95, -0.05], [s * 0.24, -0.85, -0.15], [s * 0.3, -0.78, -0.3],
      [s * 0.45, -0.68, -0.45], [s * 0.55, -0.5, -0.62], [s * 0.5, -0.38, -0.86], [s * 0.25, -0.31, -0.98], [0, -0.29, -1.0]], 1, BCV);
    if (s < 0) rightTS = IJV; else leftTS = IJV;
    add('vein', 'facial vein', [[s * 0.23, -0.88, -0.02], [s * 0.3, -0.82, 0.4], [s * 0.3, -0.62, 0.72], [s * 0.2, -0.45, 0.95]], 3, IJV);

    // subclavian and axillary veins, then the basilic vein down the inside of the arm to the back of the hand
    const Hh = p => handToWorld(s, p);
    const SV = add('vein', 'subclavian vein', [angle, [s * 0.4, -1.2, 0.05], [s * 0.62, -1.28, 0.0], [s * 0.84, -1.4, -0.08], [s * 0.98, -1.7, -0.02],
      [s * 1.05, -2.0, 0.0], [s * 1.08, -2.2, 0.025], [s * 1.1, -2.33, 0.04], [s * 1.12, -2.6, 0.035], [s * 1.15, -2.9, 0.02], Hh([-0.065, 0.02, -0.016]),
      Hh([-0.052, -0.085, -0.026]), Hh([0.0, -0.13, -0.03]), Hh([0.052, -0.11, -0.026])], 1, BCV);
    add('vein', 'external jugular', [[s * 0.4, -1.2, 0.05], [s * 0.35, -1.0, 0.13], [s * 0.38, -0.8, 0.16], [s * 0.56, -0.68, 0.2]], 3, SV);
    // cephalic vein: up the thumb side, over the front of the shoulder through the deltopectoral groove
    const CV = add('vein', 'cephalic', [[s * 0.62, -1.28, 0.0], [s * 0.85, -1.3, 0.13], [s * 1.1, -1.46, 0.09], [s * 1.2, -1.9, 0.07], [s * 1.27, -2.33, 0.065],
      [s * 1.32, -2.7, 0.045], [s * 1.33, -3.0, 0.0], Hh([0.085, 0.0, -0.02]), Hh([0.06, -0.1, -0.026])], 2, SV);
    add('vein', 'median cubital', [[s * 1.1, -2.31, 0.04], [s * 1.18, -2.37, 0.065], [s * 1.27, -2.42, 0.065]], 3, SV);
    add('vein', 'brachial veins', [[s * 1.0, -1.75, -0.03], [s * 1.06, -1.95, -0.06], [s * 1.13, -2.3, -0.02], [s * 1.2, -2.5, -0.02]], 3, SV);
    // dorsal digital veins on the back of each finger
    FINGERS.forEach(f => {
      if (f.name === 'thumb') { add('vein', 'dorsal digital', [Hh([0.07, -0.06, -0.022]), Hh([f.mid[0], f.mid[1], f.mid[2] - f.r * 0.7]), Hh([f.tip[0], f.tip[1] + 0.02, f.tip[2] - f.r * 0.6])], 4, CV); return; }
      add('vein', 'dorsal digital', [Hh([f.base[0] * 0.85, -0.12, -0.03]), Hh([f.base[0], f.base[1], f.base[2] - f.r * 0.75]), Hh([...lerp(f.base, f.tip, 0.5).slice(0, 2), -f.r * 0.7]), Hh([f.tip[0], f.tip[1] + 0.02, f.tip[2] - f.r * 0.6])], 4, SV);
    });
  }
  // dural sinuses: the superior sagittal sinus drains to the right transverse sinus, the straight sinus to the left
  const conf = [0, -0.29, -1.0];
  // crest(a) runs front (a=0) to back (a=PI); walk from the back over the top to the front
  const sssPts = [conf]; for (let k = 0; k <= 9; k++) sssPts.push(crest(Math.PI * (0.95 - k * 0.095)));
  const sss = add('vein', 'superior sagittal sinus', sssPts, 1, rightTS);
  // superior cerebral veins bridge from the cortex up to the sinus
  for (const s of S) for (let k = 0; k < 6; k++) {
    const a = Math.PI * (0.15 + k * 0.14), top = crest(a);
    add('vein', 'superior cerebral vein', [top, hemi(s, [0.35, Math.sin(a) * 1.4, Math.cos(a)]), hemi(s, [0.9, 0.15 + 0.1 * (k % 2), Math.cos(a) * 0.9])], 4, sss);
  }
  const ST = add('vein', 'straight sinus', [conf, [0, -0.12, -0.74], [0, 0.04, -0.4], [0, 0.22, -0.1], [0, 0.34, 0.3]], 2, leftTS);
  for (const s of S) add('vein', 'internal cerebral vein', [[0, 0.04, -0.4], [s * 0.06, 0.08, -0.15], [s * 0.08, 0.1, 0.15]], 4, ST);

  // azygos system: up the right of the spine, arching over the right lung root into the superior vena cava
  const AZ = add('vein', 'azygos', [lerp(H([-0.68, 0.7, -0.02]), svcTop, 0.5), [-0.13, -1.38, -0.05], [-0.08, -1.46, -0.38], [-0.055, -1.65, z(-1.65, 0.16)],
    [-0.05, -2.0, z(-2.0, 0.17)], [-0.05, -2.35, z(-2.35, 0.18)], [-0.06, -2.6, z(-2.6, 0.2)]], 2, SVC);
  const HAZ = add('vein', 'hemiazygos', [[-0.05, -2.0, z(-2.0, 0.17)], [0.02, -2.02, z(-2.02, 0.12)], [0.07, -2.06, z(-2.06, 0.15)], [0.075, -2.35, z(-2.35, 0.16)], [0.07, -2.6, z(-2.6, 0.18)]], 3, AZ);
  const AHAZ = add('vein', 'accessory hemiazygos', [[-0.05, -1.9, z(-1.9, 0.17)], [0.02, -1.88, z(-1.88, 0.12)], [0.075, -1.84, z(-1.84, 0.15)], [0.08, -1.6, z(-1.6, 0.16)], [0.08, -1.45, z(-1.45, 0.16)]], 3, AZ);
  for (let L = 3; L <= 11; L++) {
    const y = -1.34 - (L - 1) * 0.094 + 0.025; // the vein runs just above its artery
    for (const s of S) {
      const p = s < 0 ? AZ : (y < -1.95 ? HAZ : AHAZ), from = p.pts[Math.min(p.pts.length - 1, segIndex(p.pts, [s * 0.05, y, z(y, 0.16)]) + 1)];
      add('vein', 'intercostal vein', [[from[0], y, z(y, 0.16)], ...rib(s, y, 0.98)], 4, p);
    }
  }
  // inferior vena cava: from the right atrium down through the liver, right of the aorta, to L5
  const ivcTop = H([-0.58, -0.45, -0.25]);
  const IVC = add('vein', 'inferior vena cava', [H([-0.6, 0.05, -0.2]), ivcTop, [-0.15, -2.15, -0.05], [-0.12, -2.35, -0.2], [-0.1, -2.55, -0.32], [-0.08, -2.75, -0.33], [-0.05, -2.88, -0.32]], 0);
  for (const e of [[-0.7, -2.3, 0.0], [-0.36, -2.13, 0.16], [0.05, -2.2, 0.1]]) add('vein', 'hepatic vein', [[-0.15, -2.15, -0.05], lerp([-0.15, -2.15, -0.05], e, 0.5), e], 2, IVC);
  KIDNEYS.forEach((c, i) => {
    const s = i ? 1 : -1, hil = [c[0] - s * 0.1, c[1] + 0.03, c[2] + 0.04];
    // the left renal vein crosses in front of the aorta, just under the superior mesenteric artery
    const RV = add('vein', 'renal vein', s < 0 ? [[-0.1, -2.57, -0.32], [-0.22, -2.57, -0.37], hil] : [[-0.1, -2.55, -0.32], [0.05, -2.55, -0.29], [0.2, -2.57, -0.35], hil], 2, IVC);
    if (s > 0) add('vein', 'left gonadal vein', [[0.22, -2.57, -0.35], [0.26, -2.9, -0.2], [0.21, -3.28, -0.09]], 4, RV);
    else add('vein', 'right gonadal vein', [[-0.09, -2.66, -0.33], [-0.2, -2.9, -0.2], [-0.21, -3.28, -0.09]], 4, IVC);
  });
  for (const s of S) {
    const CIV = add('vein', 'common iliac vein', [[-0.05, -2.88, -0.32], [s * 0.15 - 0.02, -2.99, -0.36], [s * 0.24, -3.12, -0.34]], 1, IVC);
    add('vein', 'external iliac vein', [[s * 0.24, -3.12, -0.34], [s * 0.33, -3.28, -0.13], [s * 0.35, -3.5, 0.05]], 1, CIV);
    add('vein', 'internal iliac vein', [[s * 0.24, -3.12, -0.34], [s * 0.19, -3.25, -0.5]], 2, CIV);
  }
  // hepatic portal system: gut and spleen blood is filtered by the liver before it returns to the heart
  const PH = [-0.32, -2.32, -0.1], PC = [-0.1, -2.46, -0.19];
  const PV = add('vein', 'hepatic portal vein', [[-0.55, -2.25, 0.0], PH, PC], 1);
  add('vein', 'portal branch', [PH, [-0.15, -2.22, 0.06]], 3, PV);
  const SPV = add('vein', 'splenic vein', [PC, [0.15, -2.46, -0.27], [0.4, -2.44, -0.27], [SPLEEN[0] - 0.07, SPLEEN[1] + 0.02, SPLEEN[2] - 0.02]], 2, PV);
  add('vein', 'inferior mesenteric vein', [[0.17, -2.46, -0.27], [0.24, -2.66, -0.2], [0.26, -2.9, -0.14], [0.15, -3.2, -0.25]], 3, SPV);
  const SMV = add('vein', 'superior mesenteric vein', [PC, [-0.06, -2.6, -0.12], [-0.1, -2.85, -0.03], [-0.2, -3.05, 0.0]], 2, PV);
  for (let k = 0; k < 4; k++) { const y = -2.7 - k * 0.08; add('vein', 'jejunal vein', [[-0.08 - k * 0.01, y, -0.07], [0.12, y - 0.04, 0.06], [0.28, y - 0.03, 0.1]], 4, SMV); }

  /* ---------------- pulmonary circuit ---------------- */
  const PT = add('pa', 'pulmonary trunk', [H([0.2, 0.4, 0.48]), H([0.26, 0.8, 0.38]), H([0.4, 1.0, 0.12])], 0);
  const lungTree = (kind, root, parent, dirs, lung, tier0) => {
    const s = lung ? 1 : -1;
    const grow = (p, dir, len, depth, par) => {
      let end = add3(p, dir.map(v => v * len));
      if (oneLung(...end, lung) > -0.035) { len *= 0.55; end = add3(p, dir.map(v => v * len)); if (oneLung(...end, lung) > -0.02) return; }
      const mid = add3(lerp(p, end, 0.5), [(rand() - 0.5) * len * 0.15, (rand() - 0.5) * len * 0.15, (rand() - 0.5) * len * 0.15]);
      const v = add(kind, kind === 'pa' ? 'pulmonary artery branch' : 'pulmonary vein branch', [p, mid, end], Math.min(4, tier0 + depth), par);
      if (depth >= 4) return;
      for (let b = 0; b < 2; b++) {
        const r = [rand() - 0.5, rand() - 0.5, rand() - 0.5];
        grow(end, norm([dir[0] + r[0] * 1.2 + s * 0.15, dir[1] + r[1] * 1.2 - 0.1, dir[2] + r[2] * 1.2 + (b ? 0.4 : -0.4)]), len * 0.72, depth + 1, v);
      }
    };
    for (const d of dirs) grow(root, norm(d), 0.17, 1, parent);
  };
  S.forEach((s, i) => {
    const hil = HILUM[i];
    const PAi = add('pa', s < 0 ? 'right pulmonary artery' : 'left pulmonary artery', s < 0
      ? [H([0.4, 1.0, 0.12]), H([-0.3, 0.92, -0.35]), [-0.25, -1.55, -0.05], [hil[0], hil[1] + 0.03, hil[2] + 0.02]]
      : [H([0.4, 1.0, 0.12]), H([0.92, 0.95, -0.08]), [0.42, -1.5, -0.02], [hil[0], hil[1] + 0.04, hil[2] + 0.02]], 1, PT);
    lungTree('pa', PAi.pts[PAi.pts.length - 1], PAi, s < 0 ? [[-0.4, 0.8, 0], [-0.9, -0.1, 0.2], [-0.5, -0.8, -0.1]] : [[0.4, 0.8, 0], [0.6, -0.8, 0.1]], i, 2);
    // two pulmonary veins per lung, leaving below the arteries and running to the left atrium
    const la = s < 0 ? H([-0.12, 0.56, -0.85]) : H([0.95, 0.6, -0.7]);
    for (const [dy, dirs] of [[-0.07, [[s * 0.5, 0.7, 0.2], [s * 0.9, 0.1, 0.3]]], [-0.16, [[s * 0.8, -0.4, -0.2], [s * 0.4, -0.9, 0.1]]]]) {
      const root = [hil[0] - s * 0.02, hil[1] + dy, hil[2] - 0.05];
      const PVi = add('pv', 'pulmonary vein', [la, lerp(la, root, 0.5), root], 1);
      lungTree('pv', root, PVi, dirs, i, 2);
    }
  });

  // routes for flowing blood: every vessel's path from the heart, reversed where blood flows back toward it
  const routeOf = v => {
    let chain = v.pts.slice();
    for (let c = v; c.parent; c = c.parent) chain = c.parent.pts.slice(0, c.at + 1).concat(chain);
    return chain;
  };
  const routes = { art: [], vein: [], pa: [], pv: [] };
  for (const v of V) {
    if (v.kids) continue;
    const r = routeOf(v).filter((p, k, a) => !k || dist(p, a[k - 1]) > 0.004);
    if (r.length < 2) continue;
    routes[v.kind].push(v.kind === 'vein' || v.kind === 'pv' ? r.reverse() : r);
  }
  return { vessels: V, routes };
}
