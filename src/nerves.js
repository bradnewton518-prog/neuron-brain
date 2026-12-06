// The human nervous system below the brain, laid out like an anatomy chart.
// World coordinates: x to the viewer's right, y up, z toward the viewer. s = -1 is the body's right side, +1 its left.
// Each nerve is { pts, r, u, d }: waypoints, thickness, brightness tier (0 bright trunk .. 1 faint twig) and point density.

// the spine's natural S-curve: neck forward, upper back rounded, lower back forward, sacrum back
const SPINE = [[-1.1, -0.4], [-1.3, -0.55], [-1.9, -0.7], [-2.45, -0.66], [-2.85, -0.56], [-3.15, -0.62], [-3.4, -0.75]];
export function spineZ(y) {
  if (y >= SPINE[0][0]) return SPINE[0][1];
  for (let i = 1; i < SPINE.length; i++) if (y >= SPINE[i][0]) { const [y0, z0] = SPINE[i - 1], [y1, z1] = SPINE[i], f = (y - y0) / (y1 - y0); return z0 + (z1 - z0) * f; }
  return SPINE[SPINE.length - 1][1];
}
export const sp = (y, x = 0, dz = 0) => [x, y, spineZ(y) + dz];
const CONUS = -2.5; // the cord ends here (top of the lower back); roots below form the cauda equina

// the 31 spinal levels: 8 cervical, 12 thoracic, 5 lumbar, 5 sacral, 1 coccygeal
export const LEVELS = [];
for (let k = 0; k < 8; k++) LEVELS.push({ name: 'C' + (k + 1), y: -1.12 - k * 0.027 });
for (let k = 0; k < 12; k++) LEVELS.push({ name: 'T' + (k + 1), y: -1.34 - k * 0.094 });
for (let k = 0; k < 5; k++) LEVELS.push({ name: 'L' + (k + 1), y: -2.47 - k * 0.1 });
for (let k = 0; k < 5; k++) LEVELS.push({ name: 'S' + (k + 1), y: -2.97 - k * 0.06 });
LEVELS.push({ name: 'Co1', y: -3.28 });
const lvl = name => LEVELS.find(l => l.name === name);

export function nervousSystem(heartAt, HILUM, rand) {
  const nerves = [], clumps = [], sensors = [], H = p => heartAt(p).toArray();
  const add = (pts, r, u, d = 600) => { nerves.push({ pts, r, u, d }); return pts; };
  const jit = (p, a) => [p[0] + (rand() - 0.5) * a, p[1] + (rand() - 0.5) * a, p[2] + (rand() - 0.5) * a];

  // spinal cord from the brain stem down to the conus, then the thin filum to the tailbone
  const cordYs = []; for (let y = -1.1; y >= CONUS + 0.08; y -= 0.1) cordYs.push(y);
  add([[0, -0.5, -0.38], [0, -0.8, -0.38], ...cordYs.map(y => sp(y))], 0.017, 0, 1000);
  add([sp(CONUS + 0.1), sp(CONUS - 0.05)], 0.008, 0, 900);
  add([sp(CONUS - 0.05), sp(-2.9), sp(-3.3)], 0.003, 0.6, 500);

  // every level: a root leaves the cord (below the conus it runs down the canal first), swells into
  // the dorsal root ganglion, then splits into a small branch to the back and the main nerve forward
  const exitOf = {};
  for (const L of LEVELS) for (const s of [-1, 1]) {
    const y = L.y, z = spineZ(y), ex = [s * 0.04, y, z], drg = [s * 0.075, y - 0.012, z + 0.005];
    if (y > CONUS) add([[s * 0.01, y + 0.02, z], ex, drg], 0.005, 0.15, 900);
    else add([[s * 0.008, CONUS, spineZ(CONUS)], [s * 0.018, (CONUS + y) / 2, spineZ((CONUS + y) / 2)], [s * 0.025, y + 0.04, z], ex, drg], 0.003, 0.3, 700); // cauda equina
    clumps.push({ c: drg, r: 0.009, n: 22, u: 0.1 });
    add([drg, [s * 0.1, y - 0.03, z - 0.12], [s * 0.17, y - 0.06, z - 0.16]], 0.003, 0.8, 400); // dorsal ramus
    exitOf[L.name + s] = drg;
  }
  const ex = (name, s) => exitOf[name + s];

  for (const s of [-1, 1]) {
    // cervical plexus (C1–C4): short nerves fanning over the neck
    for (const n of ['C1', 'C2', 'C3', 'C4']) {
      const a = ex(n, s), y = a[1];
      const end = add([a, [s * 0.2, y - 0.03, a[2] + 0.18], [s * 0.3, y - 0.06, a[2] + 0.36]], 0.004, 0.7, 450);
      add([end[1], [s * 0.34, y + 0.03, a[2] + 0.2]], 0.003, 0.9, 400);
    }
    // phrenic nerve (C3–C5): down between the heart and lung to fan out over the diaphragm
    const ph = add([ex('C4', s), [s * 0.22, -1.3, -0.2], [s * 0.38, -1.5, 0.12], [s * 0.43, -1.85, 0.2], [s * 0.45, -2.2, 0.12], [s * 0.46, -2.3, 0.05]], 0.005, 0.35, 700);
    for (let b = 0; b < 6; b++) { const a = b / 6 * Math.PI * 2; add([ph[5], [s * 0.46 + Math.cos(a) * 0.25, -2.33, 0.05 + Math.sin(a) * 0.25], [s * 0.46 + Math.cos(a) * 0.42, -2.38, 0.05 + Math.sin(a) * 0.4]], 0.003, 0.85, 400); }
    sensors.push({ pts: ph.slice().reverse(), level: 'C4' });

    // brachial plexus (C5–T1): five roots merge into trunks and cords, then run down the arm
    const trunk = [s * 0.32, -1.33, -0.4], cord = [s * 0.55, -1.38, -0.32], axilla = [s * 0.85, -1.45, -0.22];
    for (const n of ['C5', 'C6', 'C7', 'C8', 'T1']) add([ex(n, s), [s * 0.2, (ex(n, s)[1] + trunk[1]) / 2, -0.45], trunk], 0.005, 0.25, 700);
    add([trunk, cord, axilla], 0.011, 0.2, 800);
    const shoulder = [s * 1.05, -1.55, -0.2], elbow = [s * 1.3, -2.45, -0.12], wrist = [s * 1.42, -3.35, 0.0], hand = [s * 1.45, -3.58, 0.02];
    const median = add([axilla, shoulder, [s * 1.2, -1.95, -0.16], elbow, [s * 1.37, -2.95, -0.03], wrist, hand], 0.007, 0.3, 600);
    const ulnar = add([axilla, [s * 1.02, -1.58, -0.26], [s * 1.16, -1.98, -0.24], [s * 1.25, -2.45, -0.2], [s * 1.33, -2.95, -0.1], [s * 1.38, -3.35, -0.05], [s * 1.4, -3.58, -0.03]], 0.006, 0.3, 600);
    const radial = add([axilla, [s * 1.0, -1.6, -0.3], [s * 1.18, -1.95, -0.3], [s * 1.34, -2.4, -0.16], [s * 1.43, -2.95, -0.05], [s * 1.47, -3.35, 0.02], [s * 1.5, -3.55, 0.04]], 0.006, 0.3, 600);
    add([axilla, [s * 1.0, -1.5, -0.32], [s * 1.08, -1.6, -0.36]], 0.004, 0.7, 450); // axillary nerve
    add([axilla, [s * 1.06, -1.7, -0.12], [s * 1.2, -2.1, -0.08], [s * 1.28, -2.4, -0.04]], 0.004, 0.6, 450); // musculocutaneous
    // fingers: the median and ulnar nerves split into digital branches
    for (let f = 0; f < 5; f++) {
      const from = f < 3 ? median[6] : ulnar[6], tip = [s * (1.36 + f * 0.035), -3.85 + (f === 0 ? 0.12 : f === 4 ? 0.05 : 0), 0.06 - f * 0.025];
      const end = add([from, [(from[0] + tip[0]) / 2, (from[1] + tip[1]) / 2, (from[2] + tip[2]) / 2 + 0.01], tip], 0.003, 0.75, 500);
      sensors.push({ pts: [end[2], end[1], ...(f < 3 ? median : ulnar).slice().reverse(), cord, trunk, ex('C7', s)], level: 'C7' });
    }
    sensors.push({ pts: [...radial].reverse().concat([cord, trunk, ex('C6', s)]), level: 'C6' });

    // intercostal nerves (T1–T12): each follows its rib around the chest to the front
    for (let k = 1; k <= 12; k++) {
      const a = ex('T' + k, s), y = a[1], upper = k <= 6;
      const side = [s * 1.0, y - 0.2, 0.12];
      const pts = [a, [s * 0.14, y, a[2] - 0.01], [s * 0.45, y - 0.02, a[2] + 0.02], [s * 0.85, y - 0.1, -0.25], side,
        ...(upper ? [[s * 0.78, y - 0.32, 0.5], [s * 0.14, y - 0.38, 0.6]] : [[s * 0.75, y - 0.4, 0.45], [s * 0.36, y - 0.56, 0.52]])];
      add(pts, 0.004, 0.55, 380);
      add([side, [s * 1.07, y - 0.27, 0.16], [s * 1.1, y - 0.33, 0.22]], 0.0025, 0.9, 350);           // lateral cutaneous branch
      const fr = pts[pts.length - 1];
      add([fr, [fr[0] - s * 0.04, fr[1] - 0.03, fr[2] + 0.05]], 0.0025, 0.9, 350);                    // anterior cutaneous branch
      if (k % 3 === 0) sensors.push({ pts: pts.slice().reverse(), level: 'T' + k });
    }

    // lumbar plexus (L1–L4): belly-wall nerves, then the femoral and obturator nerves into the leg
    add([ex('L1', s), [s * 0.5, -2.6, -0.42], [s * 0.78, -2.75, -0.02], [s * 0.4, -3.05, 0.45]], 0.004, 0.6, 400);
    const psoas = [s * 0.25, -3.05, -0.45];
    for (const n of ['L2', 'L3', 'L4']) add([ex(n, s), [s * 0.17, (ex(n, s)[1] + psoas[1]) / 2, -0.52], psoas], 0.005, 0.3, 650);
    const femoral = add([psoas, [s * 0.36, -3.3, -0.2], [s * 0.42, -3.6, 0.04], [s * 0.43, -4.1, 0.06], [s * 0.42, -4.5, 0.03]], 0.008, 0.3, 550);
    for (let b = 0; b < 4; b++) add([femoral[2], [s * (0.36 + b * 0.05), -3.85 - b * 0.08, 0.1], [s * (0.34 + b * 0.06), -4.2 - b * 0.1, 0.12]], 0.003, 0.85, 350);
    add([psoas, [s * 0.22, -3.4, -0.22], [s * 0.26, -3.8, -0.12]], 0.005, 0.5, 450); // obturator
    sensors.push({ pts: femoral.slice().reverse().concat([ex('L3', s)]), level: 'L3' });

    // sacral plexus (L4–S3): merges into the sciatic nerve, the thickest in the body, down the back of the leg
    const sac = [s * 0.22, -3.3, -0.64];
    for (const n of ['L4', 'L5', 'S1', 'S2', 'S3']) add([ex(n, s), [s * 0.14, (ex(n, s)[1] + sac[1]) / 2, -0.66], sac], 0.006, 0.25, 650);
    const sciatic = add([sac, [s * 0.36, -3.5, -0.6], [s * 0.42, -4.0, -0.5], [s * 0.42, -4.6, -0.42]], 0.013, 0.2, 700);
    add([sciatic[3], [s * 0.4, -5.0, -0.45], [s * 0.38, -5.5, -0.48]], 0.008, 0.35, 500); // tibial
    add([sciatic[3], [s * 0.5, -4.9, -0.36], [s * 0.54, -5.4, -0.25]], 0.007, 0.35, 500); // common fibular
    sensors.push({ pts: sciatic.slice().reverse().concat([ex('S1', s)]), level: 'S1' });
    add([ex('S4', s), [s * 0.08, -3.32, -0.6], [s * 0.04, -3.45, -0.5]], 0.003, 0.7, 400); // pudendal

    // sympathetic trunk: a beaded chain beside the spine, joined to each spinal nerve
    const chain = LEVELS.filter(L => L.y > -3.2).map(L => [s * 0.11, L.y - 0.01, spineZ(L.y) + 0.1]);
    add(chain, 0.003, 0.5, 700);
    LEVELS.filter(L => L.y > -3.2).forEach((L, i) => {
      const big = L.name === 'C1' || L.name === 'C5' || L.name === 'C8';
      clumps.push({ c: chain[i], r: big ? 0.016 : 0.008, n: big ? 60 : 18, u: 0.3 });
      if (!/^C[2-46-7]$/.test(L.name)) add([chain[i], ex(L.name, s)], 0.002, 0.7, 500);
    });
    // splanchnic nerves (T5–T9) gather into the celiac ganglion: the solar plexus
    const celiac = [0, -2.6, -0.25];
    for (const n of ['T5', 'T7', 'T9']) { const g = chain[LEVELS.findIndex(L => L.name === n)]; add([g, [s * 0.08, (g[1] + celiac[1]) / 2, -0.45], celiac], 0.003, 0.6, 450); }

    // vagus nerve: from the brain stem down the neck beside the carotid artery
    const v0 = [s * 0.11, -0.98, -0.33], v1 = [s * 0.12, -1.12, -0.25], v2 = [s * 0.16, -1.26, -0.08], v3 = [s * 0.18, -1.4, -0.04], v4 = [s * 0.2, -1.55, -0.28];
    add([v0, v1, v2, v3, v4], 0.006, 0.2, 700);
    // recurrent laryngeal nerve: the left hooks under the aortic arch, the right under the subclavian artery, then climbs back to the throat
    if (s > 0) add([v3, H([0.5, 1.05, -0.38]), H([0.35, 1.02, -0.2]), [0.05, -1.3, -0.08], [0.04, -1.18, -0.06]], 0.003, 0.6, 500);
    else add([v3, [-0.24, -1.46, -0.12], [-0.17, -1.44, -0.02], [-0.06, -1.3, -0.07], [-0.04, -1.18, -0.06]], 0.003, 0.6, 500);
    // pulmonary plexus at the root of each lung, and cardiac branches into the plexus over the heart
    const hil = HILUM[s < 0 ? 0 : 1];
    for (let b = 0; b < 4; b++) add([v4, jit(hil, 0.08)], 0.003, 0.65, 500);
    const card0 = H([s * 0.3, 0.6, 0.3]), card1 = H([s * 0.25, -0.2, 0.8]);
    add([v3, card0, card1], 0.004, 0.4, 600);
    for (let b = 0; b < 6; b++) {
      const end = H([s * (0.1 + rand() * 0.6), -0.1 - rand() * 0.95, 0.5 + rand() * 0.3]);
      add([card1, [(card1[0] + end[0]) / 2 + (rand() - 0.5) * 0.05, (card1[1] + end[1]) / 2, (card1[2] + end[2]) / 2 + 0.04], end], 0.0025, 0.85, 450);
    }
    sensors.push({ pts: [card1, card0, v3, v2, v1, v0], level: 'vagus' }, { pts: [hil, v4, v3, v2, v1, v0], level: 'vagus' });
    // down behind the heart along the food pipe, through the diaphragm, to the solar plexus
    const e0 = [s * 0.05, -1.85, -0.42], e1 = [s * 0.04, -2.2, -0.4], e2 = [s * 0.03, -2.45, -0.35];
    add([v4, e0, e1, e2, celiac], 0.005, 0.35, 650);
  }
  // esophageal plexus: the two vagus nerves braid around the food pipe
  for (let k = 0; k < 6; k++) { const y = -1.9 - k * 0.08, a = k % 2 ? 1 : -1; nerves.push({ pts: [[a * 0.05, y, -0.42], [0, y - 0.04, -0.39], [-a * 0.05, y - 0.08, -0.41]], r: 0.002, u: 0.7, d: 500 }); }
  // the solar plexus: a starburst of fibres around the celiac ganglion
  clumps.push({ c: [0, -2.6, -0.25], r: 0.02, n: 90, u: 0.2 });
  for (let k = 0; k < 14; k++) {
    const a = k / 14 * Math.PI * 2, e = [Math.cos(a) * 0.22, -2.6 + Math.sin(a) * 0.12, -0.25 + Math.sin(a * 2) * 0.08];
    nerves.push({ pts: [[0, -2.6, -0.25], [e[0] * 0.5, -2.6 + (e[1] + 2.6) * 0.5, e[2]], e], r: 0.0025, u: 0.8, d: 450 });
  }
  return { nerves, clumps, sensors };
}

// the vertebral column: each vertebra is a body in front of the cord, an arch around it and a spine behind
export function vertebrae(rand) {
  const P = [];
  for (const L of LEVELS) {
    if (L.name === 'C1' || L.name === 'Co1') continue;
    const y = L.y + (L.name[0] === 'T' ? -0.047 : L.name[0] === 'L' ? -0.05 : -0.014), z = spineZ(y);
    const sacral = L.name[0] === 'S', rb = L.name[0] === 'C' ? 0.045 : L.name[0] === 'T' ? 0.06 : sacral ? 0.07 : 0.08, hb = L.name[0] === 'C' ? 0.016 : L.name[0] === 'T' ? 0.055 : 0.06;
    const n = Math.round(rb * hb * 9000) + 40;
    for (let q = 0; q < n; q++) { const a = rand() * Math.PI * 2; P.push(Math.cos(a) * rb, y + (rand() - 0.5) * hb, z + 0.04 + rb + Math.sin(a) * rb * 0.8); }
    for (let q = 0; q < 50; q++) { const a = Math.PI * (0.9 + rand() * 1.2); P.push(Math.cos(a) * 0.035, y + (rand() - 0.5) * hb * 0.6, z + Math.sin(a) * 0.035); }
    for (let q = 0; q < 24; q++) { const f = rand(); P.push((rand() - 0.5) * 0.008, y - f * 0.03, z - 0.035 - f * 0.07); }
  }
  return new Float32Array(P);
}
