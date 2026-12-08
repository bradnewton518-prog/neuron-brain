import { Plugin, ItemView, Notice, PluginSettingTab, Setting, getAllTags } from 'obsidian';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { shellShader, nodeShader, pulseShader, arteryShader, heartShader, dustShader, FinishShader } from './fx.js';
import { sampleHeart, insideChambers, AORTA_ROOT, AORTA_UP, AORTA_ARCH, CAROTIDS } from './heart.js';
import { nervousSystem, vertebrae, sp } from './nerves.js';
import { EYES, CHIASM, visualPath, KIDNEYS, SPLEEN, AORTA_LOW, IVC_LOW, kidneyField, spleenField, sampleField, sampleEye } from './organs.js';
import { LUNG_C, HILUM, TRACHEA, oneLung, sampleLung, bronchi, insideLung } from './lungs.js';
import { handToWorld, sampleHand, armNerves, armSensor, armBones, armRoute, clientSpots, spotRoute } from './hands.js';
import { circulation } from './vessels.js';

const SHELL_COLOR = new THREE.Color(0.55, 0.68, 1.0);
const EDGE_BLUE = [0.44, 0.56, 0.85]; // the original synapse colour
const TRAIL = 4;         // points per comet spark
const CASCADE_SLOTS = 180; // sparks reserved for thought cascades
const FAR = 1e4;          // parks unused sparks out of view

/* ---------- the heart: holds the vault's core notes and pumps them up to the brain ---------- */
const HEART_POS = new THREE.Vector3(0.05, -1.76, 0.15), HEART_S = 0.36;
const HEART_M = new THREE.Matrix4().compose(HEART_POS, new THREE.Quaternion().setFromEuler(new THREE.Euler(0.12, 0.25, 0)), new THREE.Vector3(HEART_S, HEART_S, HEART_S));
const VIEW_CENTER = new THREE.Vector3(0, -0.85, 0), VIEW_DIST = 4.0;
const BEAT_T = 1.05;       // seconds per heartbeat
const ART_S = 160;         // samples along each artery
const BLOB_TRAIL = 7, BLOB_SLOTS = 48;
const BREATH_T = 4.2;      // seconds per breath (about four heartbeats)
const O2_TRAIL = 6, O2_SLOTS = 24;
const FRESH_DAYS = 14;     // notes edited this recently count as fresh air
const NERVE_TRAIL = 5, NERVE_SLOTS = 64;
const BEAT_LEAD = 0.45, BREATH_LEAD = 0.6; // seconds a nerve command needs to reach the heart / lungs
// nerve waypoints: down the brain stem, then each vagus nerve (s = -1 body's right, +1 body's left)
const STEM_PATH = [[0, -0.5, -0.38], [0, -0.8, -0.38]];
const vagusPath = s => [[s * 0.11, -0.98, -0.33], [s * 0.12, -1.12, -0.25], [s * 0.16, -1.26, -0.08], [s * 0.18, -1.4, -0.04]];
const cardiacEnd = s => [heartAt([s * 0.3, 0.6, 0.3]), heartAt([s * 0.25, -0.2, 0.8])];
const SWARM_MAX = 160;     // immune cells that can circle problem notes at once
const NERVE_SPEED = 2.2;   // world units per second for sensations and movement signals
const BLOOD_SLOTS = 220, BLOOD_TRAIL = 2; // red blood cells flowing along the links of the note you're on
const DREAM_IDLE = 20;     // seconds without touching the brain before it starts daydreaming
const DREAM_LABELS = 4;    // thoughts shown at once while daydreaming
// client sites live in the hands: notes in a Clients folder, or tagged #client
const CLIENT_DIR = /(^|\/)(\d+\s*)?(clients?|customers?)\//i, CLIENT_TAGS = new Set(['client', 'customer']);
const STATUS_RANK = { live: 0, draft: 1, test: 2 };
function clientStatus(fm, tags) {
  const words = [String(fm?.status ?? ''), ...tags].join(' ').toLowerCase();
  if (/\b(live|launched|published|shipped|done)\b/.test(words)) return 'live';
  if (/\b(test|demo|sample|prototype|mockup)\b/.test(words)) return 'test';
  return 'draft';
}
const HAND_PALM = [-1, 1].map(s => handToWorld(s, [0, -0.12, 0])), HAND_LBL = handToWorld(1, [-0.02, -0.52, 0]);
// where blood from each lung enters the heart (pulmonary veins), and the left atrium it fills
const PULM_VEIN = [[-0.12, 0.56, -0.85], [0.95, 0.6, -0.7]], LEFT_ATRIUM = [0.36, 0.55, -0.38];
// a real cardiac cycle: the atria kick first, then the ventricles squeeze (systole) and relax
const atrialKick = ph => Math.exp(-Math.pow((ph - 0.03) / 0.06, 2));
const systole = ph => ph > 0.1 && ph < 0.48 ? Math.pow(Math.sin(Math.PI * (ph - 0.1) / 0.38), 2) : 0;
const heartWorld = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(HEART_M);
const heartAt = p => heartWorld(p[0], p[1], p[2]);

// Synapses bow outward from the brain's centre, with a little sideways wobble
function curveCtrl(pos, a, b, out) {
  const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2], bx = pos[b * 3], by = pos[b * 3 + 1], bz = pos[b * 3 + 2];
  const mx = (ax + bx) / 2, my = (ay + by) / 2, mz = (az + bz) / 2;
  const dx = bx - ax, dy = by - ay, dz = bz - az, L = Math.hypot(dx, dy, dz);
  let ox = mx, oy = my, oz = mz, ol = Math.hypot(ox, oy, oz);
  if (ol < 1e-3) { ox = 0; oy = 1; oz = 0; ol = 1; }
  ox /= ol; oy /= ol; oz /= ol;
  let px = dy * oz - dz * oy, py = dz * ox - dx * oz, pz = dx * oy - dy * ox; const pl = Math.hypot(px, py, pz) || 1;
  px /= pl; py /= pl; pz /= pl;
  const h = Math.abs(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1 - 0.5;
  let cx = mx + ox * L * 0.22 + px * L * h * 0.3, cy = my + oy * L * 0.22 + py * L * h * 0.3, cz = mz + oz * L * 0.22 + pz * L * h * 0.3;
  if (brainField(cx, cy, cz, false) > -0.02) { cx = mx + (cx - mx) * 0.35; cy = my + (cy - my) * 0.35; cz = mz + (cz - mz) * 0.35; }
  out[0] = cx; out[1] = cy; out[2] = cz; return out;
}
function bezier(pos, a, b, c, t, out, o) {
  const u = 1 - t, w0 = u * u, w1 = 2 * u * t, w2 = t * t;
  for (let k = 0; k < 3; k++) out[o + k] = w0 * pos[a * 3 + k] + w1 * c[k] + w2 * pos[b * 3 + k];
}

const VIEW = 'neuron-brain-view';
const DEFAULT_SETTINGS = { pulse: true, guideFolder: 'Guides' };

/* ---------- guides: a topic becomes a structured reference note, assembled from the notes you already have ---------- */
const STOP = new Set('a an and are as at be by can do does for from get how i if in into is it its make my of on or so that the this to up use using want what when where which why will with you your'.split(' '));
const topicWords = s => [...new Set((s.toLowerCase().match(/[a-z0-9][a-z0-9+#-]*/g) || []).filter(w => w.length > 1 && !STOP.has(w)))];
const clip = (t, n) => t.length <= n ? t : t.slice(0, n).replace(/\s+\S*$/, '') + '…';
// the useful parts of a note: its opening paragraph, its first numbered list, its bullet points and short code examples
function noteParts(md) {
  const body = md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)/g, '');
  const codes = [];
  for (const m of body.matchAll(/```([\w+-]*)\r?\n([\s\S]*?)```/g)) if (codes.length < 2 && m[2].trim() && m[2].split('\n').length <= 30) codes.push({ lang: m[1], code: m[2].trimEnd() });
  const L = body.replace(/```[\s\S]*?```/g, '').split(/\r?\n/);
  // prose paragraphs, skipping status badges (✅ …), navigation lines and lines that are only links
  const paras = []; let cur = [];
  const flush = () => { if (cur.length) paras.push(cur.join(' ')); cur = []; };
  for (const l of L) {
    const t = l.trim();
    if (!t || /^(#|>|\||[-*+] |\d+[.)] |<|---)/.test(t)) { flush(); continue; }
    if (/^[^\w\s`*_[("']/u.test(t) || /^(up|back to|see also|related)\b/i.test(t) || /^(\[\[[^\]]+\]\][\s·,]*)+$/.test(t)) { flush(); continue; }
    cur.push(t);
  }
  flush();
  const para = [paras.find(p => p.length >= 40) || paras[0] || ''];
  // reference notes: a facts table and the first line of the syntax block say what the note is
  const facts = L.map(l => l.match(/^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*$/)).filter(m => m && !/^-+$/.test(m[1]) && !/^(fact|chrome)$/i.test(m[1])).slice(0, 5).map(m => [m[1], m[2]]);
  const syntax = codes[0] && codes[0].code.split('\n')[0].length <= 160 ? codes[0].code.split('\n')[0].trim() : '';
  let steps = [], run = [];
  for (const l of L) { const m = l.match(/^\d+[.)]\s+(.+)/); if (m) run.push(m[1].trim()); else if (l.trim()) { if (run.length >= 2 && !steps.length) steps = run; run = []; } }
  if (run.length >= 2 && !steps.length) steps = run;
  const bullets = L.map(l => l.match(/^[-*+]\s+(.+)/)?.[1].trim()).filter(b => b && b.split(/\s+/).length >= 4 && b.length <= 220 && !/^\[\[[^\]]+\]\]$/.test(b) && !/https?:\/\//.test(b)).slice(0, 6);
  const summary = clip(para[0], 340), gist = summary.length >= 40 ? summary : syntax ? '`' + syntax + '`' : facts.length ? facts.slice(0, 3).map(f => `${f[0]}: ${f[1]}`).join(' · ') : summary;
  return { summary: gist, steps: steps.slice(0, 12), bullets, codes, facts };
}
const titleCase = s => s.replace(/\s+/g, ' ').trim().replace(/^./, c => c.toUpperCase());

/* ---------- seeded random ---------- */
let seed = 1337;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const gauss = () => { let u = 0; while (!u) u = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand()); };

/* ---------- brain shape (signed field, <0 inside) ---------- */
const ell = (x, y, z, cx, cy, cz, rx, ry, rz) => Math.hypot((x - cx) / rx, (y - cy) / ry, (z - cz) / rz) - 1;
const wrinkle = (x, y, z) => Math.sin(9 * x + 3 * Math.sin(6 * z)) * Math.sin(8 * y + 2.5 * Math.sin(7 * x)) * Math.sin(7 * z + 3 * Math.sin(5 * y));
function brainField(x, y, z, wr = true) {
  const yy = y < -0.15 && z > -0.2 ? y * 1.35 : y;
  const r = Math.max(ell(x, yy, z, 0.46, 0.12, 0, 0.6, 0.72, 1.12), 0.035 - x);
  const l = Math.max(ell(x, yy, z, -0.46, 0.12, 0, 0.6, 0.72, 1.12), 0.035 + x);
  const tR = ell(x, y, z, 0.62, -0.32, 0.18, 0.36, 0.3, 0.62);
  const tL = ell(x, y, z, -0.62, -0.32, 0.18, 0.36, 0.3, 0.62);
  const cereb = ell(x, y, z, 0, -0.58, -0.78, 0.68, 0.3, 0.38);
  let stem = Math.hypot(x / 0.14, (z + 0.38) / 0.16) - 1; stem = Math.max(stem, y + 0.45, -1.15 - y);
  let d = Math.min(r, l, tR, tL);
  if (wr) d -= 0.045 * wrinkle(x, y, z);
  return Math.min(d, cereb - (wr ? 0.03 * Math.sin(40 * y + 4 * Math.sin(6 * x)) : 0), stem);
}
const insideCore = (x, y, z) => brainField(x, y, z, false) < -0.16;

/* ---------- clustering ---------- */
function cluster(n, adjAll, paths) {
  const cap = Math.max(40, n * 0.06);
  const adj = adjAll.map(a => a.length > cap ? [] : a.filter(j => adjAll[j].length <= cap));
  const lab = Int32Array.from({ length: n }, (_, i) => i);
  const order = Array.from({ length: n }, (_, i) => i);
  for (let it = 0; it < 20; it++) {
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    let changed = 0;
    for (const i of order) {
      if (!adj[i].length) continue;
      const c = new Map(); let best = lab[i], bc = 0;
      for (const j of adj[i]) { const v = (c.get(lab[j]) || 0) + 1; c.set(lab[j], v); if (v > bc || (v === bc && lab[j] < best)) { bc = v; best = lab[j]; } }
      if (best !== lab[i]) { lab[i] = best; changed++; }
    }
    if (!changed) break;
  }
  const size = new Map(); for (const l of lab) size.set(l, (size.get(l) || 0) + 1);
  const minSize = Math.max(3, Math.round(n / 400)), maxSize = Math.max(60, n * 0.12);
  const folder = i => { const p = paths[i].split('/'); p.pop(); return p.join('/') || '(root)'; };
  const prefix = i => (paths[i].split('/').pop().match(/^[A-Za-z]+/) || ['_'])[0].toLowerCase().slice(0, 6);
  const key = new Array(n), fsize = new Map(), psize = new Map();
  for (let i = 0; i < n; i++) {
    if (adjAll[i].length > cap) key[i] = 'hub' + i;
    else if (size.get(lab[i]) < minSize) key[i] = 'f' + folder(i);
    else if (size.get(lab[i]) > maxSize) key[i] = 'c' + lab[i] + '/' + folder(i);
    else key[i] = 'c' + lab[i];
    fsize.set(key[i], (fsize.get(key[i]) || 0) + 1);
  }
  for (let i = 0; i < n; i++) if (fsize.get(key[i]) > maxSize) { key[i] += '|' + prefix(i); psize.set(key[i], (psize.get(key[i]) || 0) + 1); }
  for (let i = 0; i < n; i++) if (psize.has(key[i]) && psize.get(key[i]) < minSize) key[i] = key[i].split('|')[0] + '|misc';
  const ids = new Map(), out = new Int32Array(n);
  for (let i = 0; i < n; i++) { if (!ids.has(key[i])) ids.set(key[i], ids.size); out[i] = ids.get(key[i]); }
  return { of: out, count: ids.size, cap };
}

/* ---------- layout inside the brain ---------- */
function layout(n, adj, cl) {
  const C = cl.count, centers = [], csize = new Array(C).fill(0);
  for (let i = 0; i < n; i++) csize[cl.of[i]]++;
  for (let c = 0; c < C; c++) {
    let p; do p = [(rand() * 2 - 1) * 0.95, rand() * 1.6 - 0.75, (rand() * 2 - 1) * 1.05]; while (!insideCore(...p));
    centers.push(p);
  }
  const iters = C > 400 ? 40 : 120;
  for (let it = 0; it < iters; it++) {
    for (let a = 0; a < C; a++) {
      const f = [0, 0, 0];
      for (let b = 0; b < C; b++) { if (a === b) continue;
        const d0 = centers[a][0] - centers[b][0], d1 = centers[a][1] - centers[b][1], d2 = centers[a][2] - centers[b][2];
        const w = Math.sqrt(csize[b]) / (d0 * d0 + d1 * d1 + d2 * d2 + 1e-3);
        f[0] += d0 * w; f[1] += d1 * w; f[2] += d2 * w; }
      const s = 0.0009 / Math.sqrt(csize[a]);
      const np = [centers[a][0] + f[0] * s, centers[a][1] + f[1] * s, centers[a][2] + f[2] * s];
      if (insideCore(...np)) centers[a] = np;
    }
  }
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const c = centers[cl.of[i]], s = 0.02 + 0.012 * Math.cbrt(csize[cl.of[i]]); let p, tries = 0;
    do p = [c[0] + gauss() * s, c[1] + gauss() * s, c[2] + gauss() * s]; while (brainField(p[0], p[1], p[2], false) > -0.06 && tries++ < 30);
    if (tries >= 30) p = c.slice();
    pos.set(p, i * 3);
  }
  for (let it = 0; it < 25; it++) {
    const disp = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (const j of adj[i]) {
      if (cl.of[i] === cl.of[j]) continue;
      for (let k = 0; k < 3; k++) disp[i * 3 + k] += (pos[j * 3 + k] - pos[i * 3 + k]) * 0.004;
    }
    for (let i = 0; i < n; i++) {
      const x = pos[i * 3] + disp[i * 3], y = pos[i * 3 + 1] + disp[i * 3 + 1], z = pos[i * 3 + 2] + disp[i * 3 + 2];
      if (brainField(x, y, z, false) < -0.06) { pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; }
    }
  }
  return { pos, csize };
}

/* ---------- the view ---------- */
class NeuronBrainView extends ItemView {
  constructor(leaf, plugin) { super(leaf); this.plugin = plugin; this.G = null; this.selected = -1; }
  getViewType() { return VIEW; }
  getDisplayText() { return 'Neuron brain'; }
  getIcon() { return 'brain-circuit'; }

  async onOpen() {
    const root = this.contentEl; root.empty(); root.addClass('nv-root');
    this.wrap = root.createDiv({ cls: 'nv-wrap' });
    const hud = this.wrap.createDiv({ cls: 'nv-hud' });
    hud.createEl('h1', { text: 'Neuron brain' });
    this.stats = hud.createDiv({ cls: 'nv-stats' });
    this.dreamTag = hud.createDiv({ cls: 'nv-dream-tag', text: 'daydreaming…' });
    const ctr = this.wrap.createDiv({ cls: 'nv-controls' });
    this.search = ctr.createEl('input', { type: 'search', placeholder: 'Search thoughts…' });
    this.search.setAttr('list', 'nv-names');
    this.datalist = ctr.createEl('datalist'); this.datalist.id = 'nv-names';
    const refresh = ctr.createEl('button', { text: 'Rewire' }); refresh.title = 'Rebuild from the current notes';
    refresh.onclick = () => this.build();
    const cap = ctr.createEl('button', { text: '+ Thought' }); cap.title = 'Quick capture: type an idea and a new neuron is born (N)';
    cap.onclick = () => this.openCapture();
    const guide = ctr.createEl('button', { text: '+ Guide' }); guide.title = 'Type a topic and get a full guide note built from your own notes (G)';
    guide.onclick = () => this.openCapture('guide');
    this.tip = this.wrap.createDiv({ cls: 'nv-tip' });
    this.panel = this.wrap.createDiv({ cls: 'nv-panel' });
    this.labelBox = this.wrap.createDiv({ cls: 'nv-labels' });
    // quick capture: type a thought and it becomes a new note and a new neuron
    this.capture = this.wrap.createDiv({ cls: 'nv-capture' });
    this.capIn = this.capture.createEl('input', { type: 'text', placeholder: 'A new thought…  use [[note name]] to connect it' });
    this.capHint = this.capture.createDiv({ cls: 'nv-cap-hint' });
    this.capture.hide();
    this.capIn.addEventListener('keydown', e => {
      e.stopPropagation(); this.lastActive = this.clock?.elapsedTime ?? 0;
      if (e.key === 'Enter') { e.preventDefault(); if (this.capMode === 'guide') this.makeGuide(this.capIn.value); else this.saveThought(this.capIn.value, e.ctrlKey || e.metaKey); }
      else if (e.key === 'Escape') { e.preventDefault(); this.closeCapture(); }
    });
    this.tip.hide(); this.panel.hide();
    this.wrap.createDiv({ cls: 'nv-help', text: 'drag · rotate   scroll · zoom   click · trace synapses   ctrl-click · open note   n · new thought   g · guide   esc · release' });
    this.loading = this.wrap.createDiv({ cls: 'nv-loading', text: 'growing neurons…' });

    this.initThree();
    this.search.addEventListener('change', () => {
      const q = this.search.value.trim().toLowerCase(); if (!q || !this.G) return;
      let i = this.G.names.findIndex(s => s.toLowerCase() === q);
      if (i < 0) i = this.G.names.findIndex(s => s.toLowerCase().includes(q));
      if (i >= 0) this.select(i);
    });
    // build once Obsidian has resolved all links
    // Obsidian keeps indexing links after startup: rebuild when the link count has grown noticeably
    const linkCount = () => { let c = 0; const rl = this.app.metadataCache.resolvedLinks || {}; for (const s in rl) c += Object.keys(rl[s]).length; return c; };
    let timer = null;
    this.registerEvent(this.app.metadataCache.on('resolved', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const c = linkCount();
        if (!this.G || (this.selected < 0 && Math.abs(c - this.builtLinks) > Math.max(20, this.builtLinks * 0.01))) this.build();
      }, 1200);
    }));
    this.linkCount = linkCount;
    // the eyes follow the note you have open: Obsidian tells plugins when a note is opened or tabs change
    this.registerEvent(this.app.workspace.on('file-open', f => { this.lastActive = this.clock?.elapsedTime ?? 0; if (f) this.look(f.path); }));
    this.registerEvent(this.app.workspace.on('layout-change', () => this.refreshOpen()));
    // a deleted note's neuron disappears straight away
    this.registerEvent(this.app.vault.on('delete', f => this.forget(f.path)));
    setTimeout(() => { if (!this.G) this.build(); }, 300);
  }

  async onClose() {
    cancelAnimationFrame(this.raf); this.ro?.disconnect();
    this.renderer?.dispose(); this.composer?.dispose?.();
    this.scene?.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
  }

  initThree() {
    const renderer = this.renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.wrap.prepend(renderer.domElement);
    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color(0x000000);
    scene.fog = new THREE.FogExp2(0x000000, 0.12);
    const camera = this.camera = new THREE.PerspectiveCamera(50, 1, 0.01, 100);
    camera.position.copy(VIEW_CENTER).add(new THREE.Vector3(2.1, 0.75, 1.9).normalize().multiplyScalar(VIEW_DIST));
    const controls = this.controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(VIEW_CENTER);
    controls.enableDamping = true; controls.dampingFactor = 0.06; controls.minDistance = 0.3; controls.maxDistance = 8;
    controls.autoRotate = true; controls.autoRotateSpeed = 0.35;
    controls.addEventListener('start', () => { this.camTarget = null; });
    const composer = this.composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.72, 0.55, 0.18);
    composer.addPass(this.bloom);
    this.finish = new ShaderPass(FinishShader); this.finish.uniforms.uRes.value = new THREE.Vector2(1, 1);
    composer.addPass(this.finish);
    composer.addPass(new OutputPass());
    this.brain = new THREE.Group(); scene.add(this.brain);
    // shared uniforms: intro grow-in and the click shockwave
    this.fxU = { uIntro: { value: 0 }, rO: { value: new THREE.Vector3() }, rT: { value: 99 } };
    this.buildShell();
    this.buildHeart();
    this.buildLungs();
    this.buildNerves();
    this.buildOrgans();
    this.buildHands();
    this.buildBlood();
    this.buildDust();
    this.vessels = new THREE.Group(); scene.add(this.vessels);

    const resize = () => {
      const w = this.wrap.clientWidth || 1, h = this.wrap.clientHeight || 1;
      camera.aspect = w / h; camera.updateProjectionMatrix(); renderer.setSize(w, h); composer.setSize(w, h);
      this.finish.uniforms.uRes.value.set(w, h);
    };
    this.ro = new ResizeObserver(resize); this.ro.observe(this.wrap); resize();

    const el = renderer.domElement; let down = null;
    this.lastActive = 0;
    const wake = () => { this.lastActive = this.clock?.elapsedTime ?? 0; };
    el.addEventListener('pointermove', e => { wake(); this.onHover(e); });
    el.addEventListener('wheel', wake, { passive: true });
    el.addEventListener('pointerleave', () => this.tip.hide());
    el.addEventListener('pointerdown', e => { wake(); down = [e.clientX, e.clientY]; });
    el.addEventListener('pointerup', e => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const nb = this.pickBorn(e); if (nb) { if (e.ctrlKey || e.metaKey) this.app.workspace.getLeaf('tab').openFile(nb.file); else this.selectBorn(nb); return; }
      const org = this.pickOrgan(e); if (org) { this.clickOrgan(org); return; }
      const i = this.pick(e); if (i < 0) return;
      if (e.ctrlKey || e.metaKey) this.openNote(i); else this.select(i);
    });
    this.registerDomEvent(this.wrap, 'keydown', e => {
      wake();
      if (e.key === 'Escape') this.release();
      else if ((e.key === 'n' || e.key === 'N') && e.target === this.wrap && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); this.openCapture(); }
      else if ((e.key === 'g' || e.key === 'G') && e.target === this.wrap && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); this.openCapture('guide'); }
    });
    this.wrap.tabIndex = 0;

    this.clock = new THREE.Clock(); this.v3 = new THREE.Vector3();
    const tick = () => { this.raf = requestAnimationFrame(tick); this.frame(); };
    tick();
  }

  buildShell() {
    // glass-brain shell: surface points with normals (for rim light) and fold lines
    const N = 42000, pos = new Float32Array(N * 3), rnd = new Float32Array(N), nrm = new Float32Array(N * 3), crease = new Float32Array(N);
    let k = 0, guard = 0; seed = 99; const e = 0.01;
    while (k < N && guard++ < 9e6) {
      const x = (rand() * 2 - 1) * 1.15, y = rand() * 2.1 - 1.2, z = (rand() * 2 - 1) * 1.3;
      if (Math.abs(brainField(x, y, z)) >= 0.012) continue;
      pos.set([x, y, z], k * 3); rnd[k] = rand();
      const gx = brainField(x + e, y, z) - brainField(x - e, y, z), gy = brainField(x, y + e, z) - brainField(x, y - e, z), gz = brainField(x, y, z + e) - brainField(x, y, z - e);
      const gl = Math.hypot(gx, gy, gz) || 1; nrm.set([gx / gl, gy / gl, gz / gl], k * 3);
      crease[k] = 1 - Math.min(1, Math.abs(wrinkle(x, y, z)) / 0.3);
      k++;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, k * 3), 3));
    g.setAttribute('rnd', new THREE.BufferAttribute(rnd.subarray(0, k), 1));
    g.setAttribute('nrm', new THREE.BufferAttribute(nrm.subarray(0, k * 3), 3));
    g.setAttribute('crease', new THREE.BufferAttribute(crease.subarray(0, k), 1));
    this.shellMat = new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 }, px: { value: this.renderer.getPixelRatio() }, color: { value: SHELL_COLOR }, ...this.fxU },
      vertexShader: shellShader.vertex, fragmentShader: shellShader.fragment,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    this.brain.add(new THREE.Points(g, this.shellMat));
  }

  buildHeart() {
    // an anatomical heart: chambers, aorta and carotids, pulmonary trunk, venae cavae and coronary arteries
    seed = 4242;
    const h = sampleHeart(24000, rand), g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(h.pos, 3));
    g.setAttribute('rnd', new THREE.BufferAttribute(h.rnd, 1));
    g.setAttribute('nrm', new THREE.BufferAttribute(h.nrm, 3));
    g.setAttribute('crease', new THREE.BufferAttribute(h.crease, 1));
    g.setAttribute('col', new THREE.BufferAttribute(h.col, 3));
    g.setAttribute('part', new THREE.BufferAttribute(h.part, 1));
    this.heartMat = new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 }, px: { value: this.renderer.getPixelRatio() * 1.15 }, uIntro: this.fxU.uIntro, sys: { value: 0 }, atr: { value: 0 }, gain: { value: 1 }, pulse: { value: 1 } },
      vertexShader: heartShader.vertex, fragmentShader: heartShader.fragment,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    this.heart = new THREE.Group(); this.heart.matrixAutoUpdate = false; this.heart.matrix.copy(HEART_M);
    this.heart.add(new THREE.Points(g, this.heartMat)); this.scene.add(this.heart);
    // a warm haze of blood inside the chambers
    const M = 2600, ip = new Float32Array(M * 3), ir = new Float32Array(M); let m = 0, guard = 0;
    while (m < M && guard++ < 1e6) {
      const x = rand() * 2.4 - 1.2, y = rand() * 2.2 - 1.4, z = rand() * 1.8 - 0.9;
      if (insideChambers(x, y, z)) { ip.set([x, y, z], m * 3); ir[m++] = rand(); }
    }
    const ig = new THREE.BufferGeometry();
    ig.setAttribute('position', new THREE.BufferAttribute(ip.subarray(0, m * 3), 3)); ig.setAttribute('rnd', new THREE.BufferAttribute(ir.subarray(0, m), 1));
    this.heartHaze = new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 }, px: { value: this.renderer.getPixelRatio() * 1.3 }, color: { value: new THREE.Color(1.0, 0.2, 0.28) } },
      vertexShader: dustShader.vertex, fragmentShader: dustShader.fragment,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    this.heart.add(new THREE.Points(ig, this.heartHaze));
  }

  buildLungs() {
    // two breathing lungs with a glowing bronchial tree, and the windpipe joining them
    seed = 777;
    this.lungMat = new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 }, px: { value: this.renderer.getPixelRatio() * 1.25 }, color: { value: new THREE.Color(0.95, 0.55, 0.75) },
        uIntro: this.fxU.uIntro, rO: { value: new THREE.Vector3(99, 99, 99) }, rT: { value: 99 } },
      vertexShader: shellShader.vertex, fragmentShader: shellShader.fragment,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    this.bronchMat = new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 }, px: { value: this.renderer.getPixelRatio() * 0.9 }, uIntro: this.fxU.uIntro, beat: { value: 0 },
        colA: { value: new THREE.Color(0.85, 0.8, 1.0) }, colB: { value: new THREE.Color(1.0, 0.55, 0.78) } },
      vertexShader: arteryShader.vertex, fragmentShader: arteryShader.fragment,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    // points scattered along tube segments [x0,y0,z0,x1,y1,z1,depth]; offset makes them local to a lung
    const tubePoints = (segs, off) => {
      const P = [], U = [], R = [];
      for (const sg of segs) {
        const len = Math.hypot(sg[3] - sg[0], sg[4] - sg[1], sg[5] - sg[2]), n = Math.max(4, len * 520 | 0), r = 0.014 * Math.max(0.25, 1 - sg[6] / 7);
        for (let q = 0; q < n; q++) {
          const f = rand();
          P.push(sg[0] + (sg[3] - sg[0]) * f + gauss() * r - off[0], sg[1] + (sg[4] - sg[1]) * f + gauss() * r - off[1], sg[2] + (sg[5] - sg[2]) * f + gauss() * r - off[2]);
          U.push(Math.min(1, sg[6] / 7)); R.push(rand());
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
      g.setAttribute('u', new THREE.BufferAttribute(new Float32Array(U), 1)); g.setAttribute('rnd', new THREE.BufferAttribute(new Float32Array(R), 1));
      return new THREE.Points(g, this.bronchMat);
    };
    this.lungs = [0, 1].map(i => {
      const L = sampleLung(i, 9000, rand), g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(L.pos, 3)); g.setAttribute('rnd', new THREE.BufferAttribute(L.rnd, 1));
      g.setAttribute('nrm', new THREE.BufferAttribute(L.nrm, 3)); g.setAttribute('crease', new THREE.BufferAttribute(L.crease, 1));
      const group = new THREE.Group(); group.position.fromArray(LUNG_C[i]);
      group.add(new THREE.Points(g, this.lungMat));
      group.add(tubePoints(bronchi(i, rand), LUNG_C[i]));
      this.scene.add(group);
      return { group };
    });
    // windpipe down to where it forks, then a main bronchus into each lung
    const air = [[...TRACHEA[0], ...TRACHEA[1], 0], [...TRACHEA[1], ...HILUM[0], 0.5], [...TRACHEA[1], ...HILUM[1], 0.5]];
    this.airway = tubePoints(air.map(sg => sg.slice(0, 6).concat(sg[6])), [0, 0, 0]);
    this.scene.add(this.airway);
  }

  // oxygen routes: from a lung into the heart, out the aorta and up to each fresh note in the brain
  buildOxygen(G) {
    this.o2 = null; G.o2 = [];
    G.fresh.forEach((f, fi) => {
      const i = fi % 2, c = LUNG_C[i]; let src = c.slice();
      for (let t = 0; t < 200; t++) { const q = [c[0] + (rand() - 0.5) * 0.6, c[1] + (rand() - 0.5) * 0.9, c[2] + (rand() - 0.5) * 0.6]; if (oneLung(...q, i) < -0.06) { src = q; break; } }
      const jx = (rand() - 0.5) * 0.12, jz = (rand() - 0.5) * 0.14;
      const stemTop = new THREE.Vector3(jx * 0.7, -0.55, -0.38 + jz * 0.7), tgt = new THREE.Vector3().fromArray(G.pos, f * 3);
      const mid = stemTop.clone().lerp(tgt, 0.5); mid.y += 0.15;
      const pts = [new THREE.Vector3(...src), new THREE.Vector3(...HILUM[i]), heartAt(PULM_VEIN[i]), heartAt(LEFT_ATRIUM), heartAt(AORTA_ROOT), heartAt(AORTA_UP), heartAt(AORTA_ARCH), heartAt(CAROTIDS[fi % 3]),
        new THREE.Vector3(jx * 0.5, -1.24, -0.33 + jz * 0.5), new THREE.Vector3(jx, -1.1, -0.38 + jz), stemTop, mid, tgt];
      const sp = new THREE.CatmullRomCurve3(pts, false, 'centripetal').getSpacedPoints(ART_S - 1);
      const sm = new Float32Array(ART_S * 3); sp.forEach((p, k) => p.toArray(sm, k * 3));
      G.o2.push({ note: f, s: sm });
    });
    if (!G.o2.length) return;
    const bg = new THREE.BufferGeometry(), fade = new Float32Array(O2_SLOTS * O2_TRAIL), kind = new Float32Array(O2_SLOTS * O2_TRAIL).fill(1);
    for (let s = 0; s < O2_SLOTS; s++) for (let k = 0; k < O2_TRAIL; k++) fade[s * O2_TRAIL + k] = 1 - k / O2_TRAIL;
    bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(O2_SLOTS * O2_TRAIL * 3).fill(FAR), 3));
    bg.setAttribute('fade', new THREE.BufferAttribute(fade, 1)); bg.setAttribute('kind', new THREE.BufferAttribute(kind, 1));
    this.o2Mat = this.o2Mat || new THREE.ShaderMaterial({
      uniforms: { px: { value: this.renderer.getPixelRatio() }, uSize: { value: 1.25 }, color: { value: new THREE.Color(0.55, 0.92, 1.0) }, hot: { value: new THREE.Color(0.95, 1.0, 1.0) } },
      vertexShader: pulseShader.vertex, fragmentShader: pulseShader.fragment,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    const pts = new THREE.Points(bg, this.o2Mat); pts.frustumCulled = false; this.vessels.add(pts);
    this.o2 = { points: pts, slots: Array.from({ length: O2_SLOTS }, () => ({ alive: false, x: 0, dur: 3, path: null })), n: 0 };
  }

  // sample a smooth path through waypoints, evenly spaced by length
  curve(pts) {
    const sp = new THREE.CatmullRomCurve3(pts.map(p => p.isVector3 ? p : new THREE.Vector3(...p)), false, 'centripetal').getSpacedPoints(ART_S - 1);
    const s = new Float32Array(ART_S * 3); sp.forEach((p, k) => p.toArray(s, k * 3)); return { s };
  }

  pathLen(path) { let L = 0; const q = path.s; for (let k = 1; k < ART_S; k++) L += Math.hypot(q[k * 3] - q[k * 3 - 3], q[k * 3 + 1] - q[k * 3 - 2], q[k * 3 + 2] - q[k * 3 - 1]); return L; }

  buildNerves() {
    // the human nervous system: spinal cord and vertebrae, 31 pairs of spinal nerves with their plexuses
    // (neck, arms, ribs, belly, legs), the sympathetic chains, and the vagus nerves to the heart, lungs and gut
    seed = 909;
    const P = [], U = [], R = [], tmp = [0, 0, 0];
    const draw = (path, r, u, density) => {
      const n = Math.max(12, this.pathLen(path) * density | 0);
      for (let q = 0; q < n; q++) { this.sampleArt(path, rand(), tmp, 0); P.push(tmp[0] + gauss() * r, tmp[1] + gauss() * r, tmp[2] + gauss() * r); U.push(u); R.push(rand()); }
    };
    const NS = nervousSystem(heartAt, HILUM, rand);
    for (const nv of NS.nerves) draw(this.curve(nv.pts), nv.r, nv.u, nv.d);
    for (const c of NS.clumps) for (let q = 0; q < c.n; q++) { P.push(c.c[0] + gauss() * c.r, c.c[1] + gauss() * c.r, c.c[2] + gauss() * c.r); U.push(c.u); R.push(rand()); }
    // signal routes: down the brain stem and vagus to the heart and lungs; sensations from every nerve up the cord
    this.nervePaths = { beat: [], breath: [] };
    for (const s of [-1, 1]) {
      const vag = vagusPath(s), card = cardiacEnd(s);
      this.nervePaths.beat.push(this.curve([...STEM_PATH, ...vag, ...card]));
      this.nervePaths.breath.push(this.curve([...STEM_PATH, ...vag, [s * 0.2, -1.55, -0.28], HILUM[s < 0 ? 0 : 1]]));
    }
    // each sensor route ends at its spinal level, then climbs the cord (or, for the vagus, starts in the brain stem)
    this.sensors = NS.sensors.map(sn => {
      const end = sn.pts[sn.pts.length - 1], up = [];
      if (sn.level !== 'vagus') for (let y = end[1] + 0.12; y < -1.1; y += 0.15) up.push(sp(y));
      return [...sn.pts.map(p => new THREE.Vector3(...p)), ...up.map(p => new THREE.Vector3(...p)), new THREE.Vector3(0, -1.0, -0.39)];
    });
    // faint ivory vertebrae around the cord
    const vg = new THREE.BufferGeometry(), vp = vertebrae(rand), vr = new Float32Array(vp.length / 3).map(() => rand());
    vg.setAttribute('position', new THREE.BufferAttribute(vp, 3)); vg.setAttribute('rnd', new THREE.BufferAttribute(vr, 1));
    this.boneMat = new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 }, px: { value: this.renderer.getPixelRatio() * 0.9 }, color: { value: new THREE.Color(0.75, 0.72, 0.66) } },
      vertexShader: dustShader.vertex, fragmentShader: dustShader.fragment,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    const bones = new THREE.Points(vg, this.boneMat); bones.frustumCulled = false; this.scene.add(bones);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
    g.setAttribute('u', new THREE.BufferAttribute(new Float32Array(U), 1)); g.setAttribute('rnd', new THREE.BufferAttribute(new Float32Array(R), 1));
    this.nerveMat = new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 }, px: { value: this.renderer.getPixelRatio() * 0.75 }, uIntro: this.fxU.uIntro, beat: { value: 0 },
        colA: { value: new THREE.Color(0.85, 0.72, 0.42) }, colB: { value: new THREE.Color(0.45, 0.33, 0.17) } },
      vertexShader: arteryShader.vertex, fragmentShader: arteryShader.fragment,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    const nerves = new THREE.Points(g, this.nerveMat); nerves.frustumCulled = false; this.scene.add(nerves);
    // signals racing along the nerves
    const bg = new THREE.BufferGeometry(), fade = new Float32Array(NERVE_SLOTS * NERVE_TRAIL), kind = new Float32Array(NERVE_SLOTS * NERVE_TRAIL).fill(1);
    for (let q = 0; q < NERVE_SLOTS; q++) for (let k = 0; k < NERVE_TRAIL; k++) fade[q * NERVE_TRAIL + k] = 1 - k / NERVE_TRAIL;
    bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NERVE_SLOTS * NERVE_TRAIL * 3).fill(FAR), 3));
    bg.setAttribute('fade', new THREE.BufferAttribute(fade, 1)); bg.setAttribute('kind', new THREE.BufferAttribute(kind, 1));
    const sm = new THREE.ShaderMaterial({
      uniforms: { px: { value: this.renderer.getPixelRatio() }, uSize: { value: 0.95 }, color: { value: new THREE.Color(1.0, 0.82, 0.38) }, hot: { value: new THREE.Color(1.0, 0.97, 0.82) } },
      vertexShader: pulseShader.vertex, fragmentShader: pulseShader.fragment,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    const sig = new THREE.Points(bg, sm); sig.frustumCulled = false; this.scene.add(sig);
    this.nerve = { points: sig, slots: Array.from({ length: NERVE_SLOTS }, () => ({ alive: false, x: 0, dur: 1, path: null, done: null })), n: 0, nextSense: 2, lastCoreSig: 0 };
  }

  // send a signal along a nerve path; done() runs when it arrives
  signal(path, dur, done) {
    const p = this.nerve?.slots.find(q => !q.alive); if (!p) return;
    p.alive = true; p.x = 0; p.dur = dur; p.path = path; p.done = done;
  }

  // a route from a body sensor up through the brain stem into a cluster of the brain
  bodyRoute(h) {
    const G = this.G, src = this.sensors[(rand() * this.sensors.length) | 0];
    const tgt = new THREE.Vector3().fromArray(G.pos, h * 3), top = new THREE.Vector3(...STEM_PATH[0]), mid = top.clone().lerp(tgt, 0.5); mid.y += 0.1;
    return [...src, new THREE.Vector3(...STEM_PATH[1]), top, mid, tgt];
  }
  randomHub() { const G = this.G, hubs = G.hubOf.filter(h => h >= 0 && !G.isOrphan[h]); return hubs.length ? hubs[(rand() * hubs.length) | 0] : -1; }

  // a feeling from a hand, a rib, a leg, the heart or the lungs travels up the cord into the brain
  sense() {
    if (!this.G || !this.sensors?.length) return; const h = this.randomHub(); if (h < 0) return;
    const path = this.curve(this.bodyRoute(h));
    this.signal(path, this.pathLen(path) / NERVE_SPEED, () => this.arrive(h));
  }

  // the brain sends a movement command down the cord and out to the body
  motor() {
    if (!this.G || !this.sensors?.length) return; const h = this.randomHub(); if (h < 0) return;
    const path = this.curve(this.bodyRoute(h).reverse());
    if (!this.G.big[h]) this.G.flash[h] = Math.max(this.G.flash[h], 0.8);
    this.signal(path, this.pathLen(path) / NERVE_SPEED);
  }

  // a thought reached a note that links to a core note: the brain signals the heart, and the heart pumps it back up
  signalCore(i, core) {
    const G = this.G, ci = G.cores.indexOf(core); if (ci < 0) return;
    const s = G.pos[core * 3] < HEART_POS.x ? -1 : 1, src = new THREE.Vector3().fromArray(G.pos, i * 3), top = new THREE.Vector3(...STEM_PATH[0]);
    const mid = src.clone().lerp(top, 0.5); mid.y += 0.1;
    const path = this.curve([src, mid, ...STEM_PATH, ...vagusPath(s), cardiacEnd(s)[0], new THREE.Vector3().fromArray(G.pos, core * 3)]);
    this.signal(path, this.pathLen(path) / NERVE_SPEED, () => { G.flash[core] = Math.max(G.flash[core], 0.7); this.pumpCore(ci); });
  }

  pumpCore(ci) {
    const G = this.G, B = this.blobs, list = G?.artsOf?.[ci]; if (!B || !list?.length) return;
    const p = B.slots.find(q => !q.alive); if (!p) return;
    p.alive = true; p.x = 0; p.dur = 1.6 + rand() * 0.4; p.art = list[(rand() * list.length) | 0];
  }

  // a breath in: oxygen sets off from the lungs toward a couple of fresh notes
  inhale() {
    const G = this.G, O = this.o2; if (!G || !O) return;
    for (let k = 0; k < 2; k++) {
      const path = G.o2[(O.n++) % G.o2.length], p = O.slots.find(q => !q.alive); if (!p) return;
      p.alive = true; p.x = -k * 0.08; p.dur = 3.0 + rand() * 0.6; p.path = path;
    }
  }

  // oxygen reached a fresh note: it lights up and passes the thought on
  oxygenate(i) {
    const G = this.G, nb = G.adjLite[i];
    if (!G.big[i]) G.flash[i] = Math.max(G.flash[i], 1.3);
    for (let k = 0; k < Math.min(4, nb.length); k++) this.spawnSpark(i, nb[(rand() * nb.length) | 0], 2);
  }

  // arteries from each core note to the clusters it feeds, plus the pulses that ride them
  buildVessels(G) {
    for (const o of [...this.vessels.children]) { this.vessels.remove(o); o.geometry.dispose(); }
    G.arts = []; const v = new THREE.Vector3();
    G.cores.forEach((c, ci) => {
      const count = new Map();
      for (const j of G.adj[c]) { if (G.isCore[j]) continue; const k = G.cl.of[j]; if (G.hubOf[k] < 0) continue; count.set(k, (count.get(k) || 0) + 1); }
      const targets = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
      targets.forEach(([k], ti) => {
        const h = G.hubOf[k], jx = (rand() - 0.5) * 0.12, jz = (rand() - 0.5) * 0.14;
        const stemTop = new THREE.Vector3(jx * 0.7, -0.55, -0.38 + jz * 0.7), tgt = new THREE.Vector3().fromArray(G.pos, h * 3);
        const mid = stemTop.clone().lerp(tgt, 0.5); mid.y += 0.15;
        // out through the aorta, over the arch and up a carotid artery, like real blood to the brain
        const pts = [new THREE.Vector3().fromArray(G.pos, c * 3), heartAt(AORTA_ROOT), heartAt(AORTA_UP), heartAt(AORTA_ARCH), heartAt(CAROTIDS[G.arts.length % 3]),
          new THREE.Vector3(jx * 0.5, -1.24, -0.33 + jz * 0.5), new THREE.Vector3(jx, -1.1, -0.38 + jz), stemTop, mid, tgt];
        const sp = new THREE.CatmullRomCurve3(pts, false, 'centripetal').getSpacedPoints(ART_S - 1);
        const s = new Float32Array(ART_S * 3); sp.forEach((p, i) => p.toArray(s, i * 3));
        G.arts.push({ core: c, ci, hub: h, s });
      });
    });
    G.artsOf = G.cores.map((c, ci) => G.arts.filter(a => a.ci === ci));
    if (!G.arts.length) { this.blobs = null; return; }
    // vessel walls: a loose tube of glowing points along each artery
    const PER = 520, M = G.arts.length * PER, ap = new Float32Array(M * 3), au = new Float32Array(M), ar = new Float32Array(M);
    G.arts.forEach((a, ai) => { for (let q = 0; q < PER; q++) {
      const u = q / (PER - 1), o = ai * PER + q; this.sampleArt(a, u, ap, o * 3);
      const r = 0.02 * (1 - u) + 0.007;
      ap[o * 3] += gauss() * r; ap[o * 3 + 1] += gauss() * r; ap[o * 3 + 2] += gauss() * r; au[o] = u; ar[o] = rand();
    } });
    const ag = new THREE.BufferGeometry();
    ag.setAttribute('position', new THREE.BufferAttribute(ap, 3)); ag.setAttribute('u', new THREE.BufferAttribute(au, 1)); ag.setAttribute('rnd', new THREE.BufferAttribute(ar, 1));
    this.arteryMat = this.arteryMat || new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 }, px: { value: this.renderer.getPixelRatio() }, uIntro: this.fxU.uIntro, beat: { value: 0 },
        colA: { value: new THREE.Color(1.0, 0.28, 0.38) }, colB: { value: new THREE.Color(0.55, 0.45, 1.0) } },
      vertexShader: arteryShader.vertex, fragmentShader: arteryShader.fragment,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    const walls = new THREE.Points(ag, this.arteryMat); walls.frustumCulled = false; this.vessels.add(walls);
    // pulses of "blood" pumped up the arteries on every beat
    const bg = new THREE.BufferGeometry(), fade = new Float32Array(BLOB_SLOTS * BLOB_TRAIL), kind = new Float32Array(BLOB_SLOTS * BLOB_TRAIL).fill(1);
    for (let s = 0; s < BLOB_SLOTS; s++) for (let k = 0; k < BLOB_TRAIL; k++) fade[s * BLOB_TRAIL + k] = 1 - k / BLOB_TRAIL;
    bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BLOB_SLOTS * BLOB_TRAIL * 3).fill(FAR), 3));
    bg.setAttribute('fade', new THREE.BufferAttribute(fade, 1)); bg.setAttribute('kind', new THREE.BufferAttribute(kind, 1));
    this.blobMat = this.blobMat || new THREE.ShaderMaterial({
      uniforms: { px: { value: this.renderer.getPixelRatio() }, uSize: { value: 1.6 }, color: { value: new THREE.Color(1.0, 0.3, 0.38) }, hot: { value: new THREE.Color(1.0, 0.72, 0.66) } },
      vertexShader: pulseShader.vertex, fragmentShader: pulseShader.fragment,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    const pts = new THREE.Points(bg, this.blobMat); pts.frustumCulled = false; this.vessels.add(pts);
    this.blobs = { points: pts, slots: Array.from({ length: BLOB_SLOTS }, () => ({ alive: false, x: 0, dur: 1.8, art: null })), n: 0 };
  }

  sampleArt(a, u, out, o) {
    const f = Math.min(1, Math.max(0, u)) * (ART_S - 1), i = Math.min(ART_S - 2, f | 0), w = f - i, s = a.s;
    for (let k = 0; k < 3; k++) out[o + k] = s[i * 3 + k] * (1 - w) + s[(i + 1) * 3 + k] * w;
  }

  // one heartbeat: every core note pumps a pulse up one of its arteries, taking turns
  pump() {
    const G = this.G, B = this.blobs; if (!G || !B) return; B.n++;
    G.artsOf.forEach((list, ci) => {
      if (!list.length) return;
      const art = list[(B.n + ci) % list.length], p = B.slots.find(q => !q.alive); if (!p) return;
      p.alive = true; p.x = -0.1; p.dur = 1.6 + rand() * 0.4; p.art = art; // leaves as the ventricles squeeze
      G.flash[art.core] = Math.max(G.flash[art.core], 0.35);
    });
  }

  // a pulse reached the brain: the cluster's core neuron sends the thought outward
  arrive(h) {
    const G = this.G, nb = G.adjLite[h];
    for (let k = 0; k < Math.min(5, nb.length); k++) {
      const j = nb[(rand() * nb.length) | 0]; this.spawnSpark(h, j, 2);
      if (!G.big[j]) G.flash[j] = Math.max(G.flash[j], 0.8);
    }
  }

  buildDust() {
    // drifting motes near the brain and faint stars far behind it
    const N = 3200, pos = new Float32Array(N * 3), rnd = new Float32Array(N); seed = 7;
    for (let i = 0; i < N; i++) {
      const r = i < 1200 ? 1.5 + rand() * 1.2 : 4 + rand() * 6;
      const u = rand() * 2 - 1, th = rand() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      pos.set([r * s * Math.cos(th), r * u, r * s * Math.sin(th)], i * 3); rnd[i] = rand();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('rnd', new THREE.BufferAttribute(rnd, 1));
    this.dustMat = new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 }, px: { value: this.renderer.getPixelRatio() }, color: { value: new THREE.Color(0.55, 0.6, 1.0) } },
      vertexShader: dustShader.vertex, fragmentShader: dustShader.fragment,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    this.dust = new THREE.Points(g, this.dustMat); this.scene.add(this.dust);
  }

  readVault() {
    const files = this.app.vault.getMarkdownFiles();
    const idx = new Map(files.map((f, i) => [f.path, i]));
    const set = new Set(), rl = this.app.metadataCache.resolvedLinks || {};
    for (const src in rl) {
      const i = idx.get(src); if (i === undefined) continue;
      for (const dst in rl[src]) { const j = idx.get(dst); if (j !== undefined && j !== i) set.add(Math.min(i, j) * 1e6 + Math.max(i, j)); }
    }
    const ul = this.app.metadataCache.unresolvedLinks || {};
    const tags = files.map(f => { const c = this.app.metadataCache.getFileCache(f); return c ? (getAllTags(c) || []) : []; });
    const fm = files.map(f => this.app.metadataCache.getFileCache(f)?.frontmatter || null);
    return { tags, fm, broken: files.map(f => Object.keys(ul[f.path] || {})), sizes: files.map(f => f.stat?.size ?? 1),
      paths: files.map(f => f.path), names: files.map(f => f.basename), mtimes: files.map(f => f.stat?.mtime || 0), edges: [...set].map(v => [Math.floor(v / 1e6), v % 1e6]) };
  }

  build() {
    this.loading.show();
    setTimeout(() => {
      seed = 1337;
      this.builtLinks = this.linkCount();
      const data = this.readVault();
      for (const o of [this.edgeLines, this.hiLines, this.pulse?.points, this.G?.points]) if (o) { this.brain.remove(o); o.geometry.dispose(); }
      this.labelBox.empty(); this.labels = [];
      const n = data.paths.length, adj = Array.from({ length: n }, () => []);
      for (const [a, b] of data.edges) { adj[a].push(b); adj[b].push(a); }
      const deg = adj.map(a => a.length);
      const cl = cluster(n, adj, data.paths);
      const { pos, csize } = layout(n, adj, cl);
      // core functions: the vault's main hub notes (the super-connected ones, topped up with
      // the most-linked notes) leave the brain and live in the heart
      // client sites leave the brain and live in the hands
      const isClient = new Uint8Array(n);
      data.paths.forEach((p, i) => { if (CLIENT_DIR.test(p) || data.tags[i].some(t => CLIENT_TAGS.has(t.replace(/^#/, '').toLowerCase()))) isClient[i] = 1; });
      const byDeg = deg.map((_, i) => i).sort((a, b) => deg[b] - deg[a]), cores = [];
      for (const i of byDeg) { if (isClient[i]) continue; if (cores.length >= 9 || deg[i] < 8) break; if (deg[i] > cl.cap || cores.length < 7) cores.push(i); }
      const isCore = new Uint8Array(n); cores.forEach(i => isCore[i] = 1);
      cores.forEach((i, k) => {
        const K = cores.length, ang = k / K * Math.PI * 2 + 0.4, r = K === 1 ? 0 : 0.3;
        heartWorld(0.08 + r * Math.cos(ang), -0.15 + r * Math.sin(ang) * 0.9, 0.08 + (k % 2 ? 0.1 : -0.1)).toArray(pos, i * 3);
      });
      // lungs: orphan notes (no links at all) breathe out there; fresh notes get oxygen breathed in
      const isOrphan = new Uint8Array(n), orphans = [];
      for (let i = 0; i < n; i++) if (deg[i] === 0 && !isCore[i] && !isClient[i]) { isOrphan[i] = 1; orphans.push(i); insideLung(rand).forEach((v, k) => pos[i * 3 + k] = v); }
      const recent = byDeg.filter(i => !isCore[i] && !isOrphan[i] && !isClient[i]).sort((a, b) => data.mtimes[b] - data.mtimes[a]);
      const cutoff = Date.now() - FRESH_DAYS * 864e5;
      let fresh = recent.filter(i => data.mtimes[i] >= cutoff).slice(0, 24);
      if (fresh.length < 6) fresh = recent.slice(0, 8);
      const isFresh = new Uint8Array(n); fresh.forEach(i => isFresh[i] = 1);
      const hubOf = new Array(cl.count).fill(-1);
      for (let i = 0; i < n; i++) { if (isCore[i] || isOrphan[i] || isClient[i]) continue; const c = cl.of[i]; if (hubOf[c] < 0 || deg[i] > deg[hubOf[c]]) hubOf[c] = i; }
      const isHub = new Uint8Array(n); hubOf.forEach(h => h >= 0 && (isHub[h] = 1)); cores.forEach(i => isHub[i] = 1);
      const coreOf = adj.map(list => list.filter(j => isCore[j]));
      const clients = [];
      for (let i = 0; i < n; i++) if (isClient[i]) clients.push({ i, status: clientStatus(data.fm[i], data.tags[i]) });
      clients.sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || data.mtimes[b.i] - data.mtimes[a.i]);
      clientSpots(clients.length, rand).forEach((sp, k) => { clients[k].spot = sp; pos.set(sp.p, clients[k].i * 3); });
      const G = this.G = { coreOf, n, names: data.names, paths: data.paths, edges: data.edges, adj, pos, deg, cl, hubOf, isHub, csize, cores, isCore, orphans, isOrphan, fresh, isFresh, mtimes: data.mtimes, isClient, clients };
      G.clientOf = new Map(clients.map(c => [c.i, c]));
      G.pathIdx = new Map(data.paths.map((p, k) => [p, k]));
      // kidneys filter by tag; the spleen looks after notes with broken links or nothing in them
      const tagMap = new Map();
      data.tags.forEach((ts, k) => new Set(ts.map(t => t.replace(/^#/, '').toLowerCase())).forEach(t => { if (!tagMap.has(t)) tagMap.set(t, []); tagMap.get(t).push(k); }));
      G.tags = [...tagMap.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 30).map(([name, notes]) => ({ name, notes }));
      G.broken = data.broken; G.empty = data.sizes.map(z => z < 20);
      G.problems = data.paths.map((_, k) => k).filter(k => G.broken[k].length || G.empty[k]).sort((a, b) => (G.broken[b].length + G.empty[b] * 3) - (G.broken[a].length + G.empty[a] * 3));
      G.isProblem = new Uint8Array(n); G.problems.forEach(k => G.isProblem[k] = 1);

      // neurons
      const geo = this.nodeGeo = new THREE.BufferGeometry();
      const size = new Float32Array(n), alpha = new Float32Array(n).fill(1), tint = new Float32Array(n * 3), ph = new Float32Array(n);
      const hub = new Float32Array(n), flash = G.flash = new Float32Array(n);
      const maxDeg = Math.max(1, ...deg);
      for (let i = 0; i < n; i++) {
        size[i] = isHub[i] ? Math.min(30, 11 + 4 * Math.log2(csize[cl.of[i]] + 1)) : 2 + 5 * Math.sqrt(deg[i] / maxDeg);
        // cyan through violet to magenta, kept mostly white
        const col = new THREE.Color().setHSL(0.5 + ((cl.of[i] * 0.618) % 1) * 0.36, 0.75, 0.72), w = isHub[i] ? 0.12 : 0.4;
        tint.set([1 - w + w * col.r, 1 - w + w * col.g, 1 - w + w * col.b], i * 3); ph[i] = rand() * 6.28;
        hub[i] = isHub[i];
        if (isCore[i]) { size[i] = 20; tint.set([1.0, 0.72, 0.74], i * 3); }
        else if (isOrphan[i]) { size[i] = 2.6; tint.set([0.62, 0.62, 0.8], i * 3); }
        else if (isFresh[i]) tint.set([0.8, 0.97, 1.0], i * 3);
        if (isClient[i]) { const st = G.clientOf.get(i).status; size[i] = st === 'live' ? 12 : st === 'draft' ? 10 : 8; tint.set([1.0, 0.84, 0.5], i * 3); hub[i] = 1; }
      }
      G.tint = tint;
      // "big" neurons (cluster cores and the most-linked notes) never flash from random cascades
      const degCut = deg.slice().sort((x, y) => y - x)[Math.floor(n * 0.03)] || Infinity;
      G.big = Uint8Array.from({ length: n }, (_, i) => isHub[i] || isClient[i] || deg[i] >= degCut ? 1 : 0);
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
      geo.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1));
      geo.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
      geo.setAttribute('ph', new THREE.BufferAttribute(ph, 1));
      geo.setAttribute('hub', new THREE.BufferAttribute(hub, 1));
      geo.setAttribute('flash', new THREE.BufferAttribute(flash, 1));
      this.nodeMat = this.nodeMat || new THREE.ShaderMaterial({
        uniforms: { t: { value: 0 }, px: { value: this.renderer.getPixelRatio() }, ...this.fxU },
        vertexShader: nodeShader.vertex, fragmentShader: nodeShader.fragment,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
      });
      G.points = new THREE.Points(geo, this.nodeMat); this.brain.add(G.points);

      // synapses: curved arcs shaded between the two neurons' colours
      // (hub spokes only show on click, or they'd white out the brain)
      // Big vaults draw a steady sample of links so each line stays distinct instead of
      // blurring into haze; every link of a neuron still appears when you click it.
      // (core notes reach the brain through the heart's arteries instead)
      const light = i => deg[i] <= cl.cap && !isCore[i] && !isClient[i];
      const lite = data.edges.filter(([a, b]) => light(a) && light(b));
      const keep = Math.min(1, 4000 / (lite.length || 1));
      const shown = G.shown = keep >= 1 ? lite : lite.filter(([a, b]) => (Math.abs(Math.sin(a * 91.17 + b * 47.53) * 24634.6345) % 1) < keep);
      G.adjLite = adj.map((list, i) => light(i) ? list.filter(light) : []);
      const SEG = 8, ctrl = G.ctrl = new Float32Array(shown.length * 3), c3 = [0, 0, 0];
      const ep = new Float32Array(shown.length * SEG * 6), ec = new Float32Array(shown.length * SEG * 6);
      shown.forEach(([a, b], k) => {
        curveCtrl(pos, a, b, c3); ctrl.set(c3, k * 3);
        // short links inside a cluster pile up into a white blur, so they stay faint;
        // longer links reaching between clusters glow as visible lines
        const L = Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2]);
        const x = Math.min(1, Math.max(0, (L - 0.06) / 0.35)), bright = 0.25 + 0.75 * x * x * (3 - 2 * x);
        for (let s = 0; s < SEG; s++) {
          const o = (k * SEG + s) * 6;
          bezier(pos, a, b, c3, s / SEG, ep, o); bezier(pos, a, b, c3, (s + 1) / SEG, ep, o + 3);
          // blue-tinted like the original lines, with a hint of each neuron's colour
          for (let q = 0; q < 2; q++) { const u = (s + q) / SEG; for (let ch = 0; ch < 3; ch++) ec[o + q * 3 + ch] = (tint[a * 3 + ch] * (1 - u) + tint[b * 3 + ch] * u) * EDGE_BLUE[ch] * bright; }
        }
      });
      const eg = new THREE.BufferGeometry();
      eg.setAttribute('position', new THREE.BufferAttribute(ep, 3)); eg.setAttribute('color', new THREE.BufferAttribute(ec, 3));
      const eOp = Math.min(0.2, 6 / Math.sqrt(shown.length + 1));
      this.edgeLines = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      this.edgeLines.userData.base = eOp; this.brain.add(this.edgeLines);
      this.hiLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xd6e4ff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
      this.brain.add(this.hiLines);

      // comet sparks: ambient ones roam the synapses, cascade slots carry chains of thought
      const PA = shown.length ? Math.min(260, Math.max(40, shown.length / 16 | 0)) : 0, cap = PA + CASCADE_SLOTS;
      const pg = new THREE.BufferGeometry(), fade = new Float32Array(cap * TRAIL), kind = new Float32Array(cap * TRAIL);
      for (let s = 0; s < cap; s++) for (let k = 0; k < TRAIL; k++) { fade[s * TRAIL + k] = 1 - k / TRAIL; kind[s * TRAIL + k] = s >= PA ? 1 : 0; }
      pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cap * TRAIL * 3).fill(FAR), 3));
      pg.setAttribute('fade', new THREE.BufferAttribute(fade, 1)); pg.setAttribute('kind', new THREE.BufferAttribute(kind, 1));
      const pm = new THREE.ShaderMaterial({
        uniforms: { px: { value: this.renderer.getPixelRatio() }, uSize: { value: 1 }, color: { value: new THREE.Color(0.5, 0.88, 1.0) }, hot: { value: new THREE.Color(0.85, 0.97, 1.0) } },
        vertexShader: pulseShader.vertex, fragmentShader: pulseShader.fragment,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
      });
      const slots = Array.from({ length: cap }, (_, s) => s < PA
        ? { alive: true, e: (rand() * shown.length) | 0, t: rand(), s: 0.25 + rand() * 0.55, c: [0, 0, 0] }
        : { alive: false, t: 0, s: 0.9, c: [0, 0, 0] });
      slots.forEach(p => { if (p.alive) { [p.a, p.b] = shown[p.e]; p.c = Array.from(ctrl.subarray(p.e * 3, p.e * 3 + 3)); } });
      this.pulse = { points: new THREE.Points(pg, pm), slots, PA, focus: null, nextThought: 1.5 };
      this.pulse.points.frustumCulled = false; // sparks move every frame; never let them be culled
      this.brain.add(this.pulse.points);

      // labels for the biggest clusters
      const top = hubOf.map((h, c) => ({ h, c })).filter(o => o.h >= 0 && csize[o.c] >= 4).sort((a, b) => csize[b.c] - csize[a.c]).slice(0, 14);
      this.labels = [
        ...cores.map(i => ({ el: this.labelBox.createDiv({ cls: 'nv-lbl nv-core', text: G.names[i] }), i })),
        ...top.map(({ h }) => ({ el: this.labelBox.createDiv({ cls: 'nv-lbl', text: G.names[h] }), i: h })),
        ...clients.slice(0, 12).map(c => ({ el: this.labelBox.createDiv({ cls: 'nv-lbl nv-client', text: G.names[c.i] }), i: c.i }))];
      this.buildVessels(G);
      this.buildOxygen(G);
      this.resetOrgans(G);

      this.stats.setText(`${this.app.vault.getName()} · ${n} notes · ${data.edges.length} synapses · ${cl.count} clusters · ${cores.length} core functions · ${fresh.length} fresh · ${orphans.length} unlinked · ${G.problems.length} need care · ${clients.length} client site${clients.length === 1 ? '' : 's'}`);
      this.datalist.empty(); G.names.slice().sort().forEach(s => this.datalist.createEl('option', { value: s }));
      this.closePanel();
      this.introT0 = this.clock.elapsedTime; // replay the grow-in
      this.loading.hide();
    }, 30);
  }

  pick(e) {
    const G = this.G; if (!G) return -1;
    const r = this.renderer.domElement.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    let best = -1, bd = 14 * 14;
    for (let i = 0; i < G.n; i++) {
      if (G.gone.has(i)) continue;
      this.v3.fromArray(G.pos, i * 3).project(this.camera); if (this.v3.z > 1) continue;
      const dx = (this.v3.x * .5 + .5) * r.width - mx, dy = (-this.v3.y * .5 + .5) * r.height - my, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  onHover(e) {
    if (this.hoverOrgan(e)) return;
    const i = this.pick(e), r = this.wrap.getBoundingClientRect();
    const canvas = this.renderer.domElement;
    if (i < 0) { this.tip.hide(); canvas.removeClass('nv-hovering'); return; }
    this.tip.empty(); this.tip.setText(this.G.names[i]);
    this.tip.createEl('small', { text: this.describe(i) });
    this.tip.setCssProps({ '--nv-x': `${e.clientX - r.left + 14}px`, '--nv-y': `${e.clientY - r.top + 10}px` }); this.tip.show();
    canvas.addClass('nv-hovering');
  }

  // ---------- eyes, kidneys and spleen ----------
  tubeCloud(list, mat) {
    const P = [], U = [], R = [], tmp = [0, 0, 0];
    for (const nv of list) {
      const path = this.curve(nv.pts), n = Math.max(12, this.pathLen(path) * (nv.d || 600) | 0);
      for (let q = 0; q < n; q++) { this.sampleArt(path, rand(), tmp, 0); P.push(tmp[0] + gauss() * nv.r, tmp[1] + gauss() * nv.r, tmp[2] + gauss() * nv.r); U.push(nv.u); R.push(rand()); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
    g.setAttribute('u', new THREE.BufferAttribute(new Float32Array(U), 1)); g.setAttribute('rnd', new THREE.BufferAttribute(new Float32Array(R), 1));
    const pts = new THREE.Points(g, mat); pts.frustumCulled = false; this.scene.add(pts); return pts;
  }
  tubeMat(a, b, px = 0.9) {
    return new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 }, px: { value: this.renderer.getPixelRatio() * px }, uIntro: this.fxU.uIntro, beat: { value: 0 }, colA: { value: new THREE.Color(...a) }, colB: { value: new THREE.Color(...b) } },
      vertexShader: arteryShader.vertex, fragmentShader: arteryShader.fragment, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
  }
  organPoints(d, px, mirror = 1) {
    if (mirror < 0) for (let k = 0; k < d.pos.length; k += 3) { d.pos[k] *= -1; d.nrm[k] *= -1; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(d.pos, 3)); g.setAttribute('nrm', new THREE.BufferAttribute(d.nrm, 3));
    g.setAttribute('rnd', new THREE.BufferAttribute(d.rnd, 1)); g.setAttribute('crease', new THREE.BufferAttribute(d.crease, 1));
    g.setAttribute('col', new THREE.BufferAttribute(d.col, 3)); g.setAttribute('part', new THREE.BufferAttribute(d.part, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 }, px: { value: this.renderer.getPixelRatio() * px }, uIntro: this.fxU.uIntro, sys: { value: 0 }, atr: { value: 0 }, gain: { value: 1 }, pulse: { value: 1 } },
      vertexShader: heartShader.vertex, fragmentShader: heartShader.fragment, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    return new THREE.Points(g, m);
  }
  makePool(n, trail, color, hot, size) {
    const g = new THREE.BufferGeometry(), fade = new Float32Array(n * trail), kind = new Float32Array(n * trail).fill(1);
    for (let q = 0; q < n; q++) for (let k = 0; k < trail; k++) fade[q * trail + k] = 1 - k / trail;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * trail * 3).fill(FAR), 3));
    g.setAttribute('fade', new THREE.BufferAttribute(fade, 1)); g.setAttribute('kind', new THREE.BufferAttribute(kind, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { px: { value: this.renderer.getPixelRatio() }, uSize: { value: size }, color: { value: new THREE.Color(...color) }, hot: { value: new THREE.Color(...hot) } },
      vertexShader: pulseShader.vertex, fragmentShader: pulseShader.fragment, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; this.scene.add(pts);
    return { points: pts, trail, slots: Array.from({ length: n }, () => ({ alive: false, x: 0, dur: 1, path: null, done: null })) };
  }
  launch(pool, path, dur, done) { const p = pool.slots.find(q => !q.alive); if (p) Object.assign(p, { alive: true, x: 0, dur, path, done }); }
  runPool(pool, dt, gap) {
    const arr = pool.points.geometry.attributes.position.array, T = pool.trail;
    pool.slots.forEach((p, q) => {
      const o = q * T * 3;
      if (p.alive) { p.x += dt / p.dur; if (p.x >= 1) { p.alive = false; p.done?.(); } }
      if (!p.alive) { for (let k = 0; k < T * 3; k++) arr[o + k] = FAR; return; }
      for (let k = 0; k < T; k++) { const x = p.x - k * gap; if (x < 0) { arr[o + k * 3] = arr[o + k * 3 + 1] = arr[o + k * 3 + 2] = FAR; continue; } this.sampleArt(p.path, x, arr, o + k * 3); }
    });
    pool.points.geometry.attributes.position.needsUpdate = true;
  }

  buildOrgans() {
    seed = 1234;
    // eyes, each in a group so it can turn to look and blink
    this.eyes = EYES.map(c => {
      const pts = this.organPoints(sampleEye(2600, rand), 0.85), grp = new THREE.Group();
      grp.position.fromArray(c); grp.add(pts); this.scene.add(grp);
      return { grp, mat: pts.material };
    });
    this.gazeObj = new THREE.Object3D(); this.gazeJitter = new THREE.Vector3(); this.nextSaccade = 0; this.nextBlink = 3; this.blinkT = -1;
    // optic nerves cross under the brain, then the visual pathway runs back to the vision area
    const eyeBack = s => [EYES[s < 0 ? 0 : 1][0], EYES[0][1], EYES[0][2] - 0.13];
    this.opticPath = s => [EYES[s < 0 ? 0 : 1], eyeBack(s), [s * 0.15, -0.34, 0.85], CHIASM, ...visualPath(s)];
    this.tubeCloud([-1, 1].flatMap(s => [{ pts: [eyeBack(s), [s * 0.15, -0.34, 0.85], CHIASM], r: 0.008, u: 0 }, { pts: [CHIASM, ...visualPath(s)], r: 0.006, u: 0.6, d: 500 }]),
      this.opticMat = this.tubeMat([0.75, 0.95, 1.0], [0.4, 0.6, 0.95]));
    // kidneys and ureters (their blood vessels are part of the circulation below)
    this.kidneys = KIDNEYS.map((c, i) => {
      const s = i ? 1 : -1;
      const d = sampleField(kidneyField, [0.13, 0.21, 0.1], 2600, rand, (x, y, z) => x < -0.06 ? [0.95, 0.55, 0.5, 0.3] : [0.78, 0.26, 0.32, 0]);
      const pts = this.organPoints(d, 0.9, s); pts.position.fromArray(c); this.scene.add(pts);
      return { pts, mat: pts.material, hilum: [c[0] - s * 0.1, c[1], c[2] + 0.02] };
    });
    this.buildCirculation();
    this.ureterMat = this.tubeMat([1.0, 0.9, 0.5], [0.8, 0.7, 0.35], 0.8);
    this.tubeCloud(this.kidneys.map((k, i) => { const s = i ? 1 : -1; return { pts: [k.hilum, [s * 0.3, -2.85, -0.36], [s * 0.2, -3.2, -0.2]], r: 0.004, u: 0.3 }; }), this.ureterMat);
    // spleen
    const sd = sampleField(spleenField, [0.12, 0.22, 0.13], 2200, rand, (x, y, z) => x < -0.05 ? [0.75, 0.45, 0.95, 0.3] : [0.52, 0.26, 0.78, 0]);
    this.spleen = this.organPoints(sd, 0.9); this.spleen.position.fromArray(SPLEEN); this.scene.add(this.spleen);
    // eye beams (cyan), immune cells on their way (white) and the swarms circling problem notes
    this.beams = this.makePool(12, 6, [0.55, 0.95, 1.0], [0.95, 1.0, 1.0], 1.1);
    this.immune = this.makePool(24, 3, [0.92, 0.92, 1.0], [1.0, 1.0, 1.0], 0.75);
    this.swarmPool = this.makePool(SWARM_MAX, 1, [0.92, 0.92, 1.0], [1.0, 1.0, 1.0], 0.5);
    this.swarm = [];
  }

  resetOrgans(G) {
    this.swarm = []; this.tagLock = null; this.tagIdx = -1; this.nextFilter = 2; this.nextImmune = 1; this.spleenIdx = 0; this.kidneyGlow = 0; this.nextBeam = 3;
    for (const P of [this.beams, this.immune]) P.slots.forEach(p => p.alive = false);
    const mk = text => this.labelBox.createDiv({ cls: 'nv-lbl nv-organ', text });
    this.dreams = Array.from({ length: DREAM_LABELS }, () => ({ el: this.labelBox.createDiv({ cls: 'nv-lbl nv-dream' }), i: -1, t0: -99 })); this.nextDream = 1; this.dreamOn = 0;
    this.blood.slots.forEach(c => c.alive = false);
    for (const b of this.born || []) { this.brain.remove(b.pts, b.lines); b.pts.geometry.dispose(); b.lines.geometry.dispose(); b.lines.material.dispose(); }
    this.born = []; G.gone = new Set();
    this.organLbl = { eye: mk(''), kidney: mk(G.tags.length ? '' : 'no tags yet'), spleen: mk(G.problems.length ? `${G.problems.length} need care` : 'all healthy'),
      hands: mk(G.clients.length ? `${G.clients.length} client site${G.clients.length > 1 ? 's' : ''}` : 'no client sites yet') };
    this.refreshOpen();
    // the note you're on, or else the last one you had open
    const recent = [this.app.workspace.getActiveFile()?.path, ...(this.app.workspace.getLastOpenFiles?.() || [])];
    const f = recent.find(p => p && G.pathIdx.has(p));
    if (f) this.look(f, true);
  }

  // ---------- arms and hands: client sites ----------
  // the circulation: named arteries and veins from head to fingertips, and the pulmonary circuit through the lungs
  buildCirculation() {
    const C = circulation(p => heartAt(p).toArray(), rand);
    this.buildVesselGraph(C.vessels);
    // arteries and pulmonary veins carry oxygenated blood (red); veins and pulmonary arteries carry it back (blue)
    const red = v => v.kind === 'art' || v.kind === 'pv';
    this.circArt = this.tubeMat([0.95, 0.13, 0.2], [0.8, 0.1, 0.22], 1.0);
    this.circVein = this.tubeMat([0.28, 0.42, 1.0], [0.24, 0.36, 0.95], 0.95);
    // vessels over the brain stay sparse so the notes underneath still show
    const inHead = v => v.pts.reduce((a, p) => a + p[1], 0) / v.pts.length > -0.7;
    const cloud = (list, mat, u) => this.tubeCloud(list.map(v => ({ pts: v.pts, r: v.r, d: v.d * (inHead(v) ? 0.45 : 0.9), u: u(v) })), mat);
    cloud(C.vessels.filter(red), this.circArt, v => v.tier * 0.06);
    cloud(C.vessels.filter(v => !red(v)), this.circVein, () => 0.75);
    const mk = list => list.map(r => { const c = this.curve(r); c.L = this.pathLen(c); return c; });
    this.circ = { art: mk(C.routes.art), vein: mk(C.routes.vein), pa: mk(C.routes.pa), pv: mk(C.routes.pv), next: 0 };
    this.redCells = this.makePool(220, 5, [1.0, 0.12, 0.16], [1.8, 0.16, 0.22], 1.25);
    this.blueCells = this.makePool(200, 5, [0.3, 0.4, 1.0], [0.45, 0.6, 1.8], 1.25);
  }
  // each beat squirts red cells out through the arteries and blue ones into the lungs
  circBeat() {
    const C = this.circ, pick = l => l[(rand() * l.length) | 0];
    for (let k = 0; k < 7; k++) { const p = pick(C.art); this.launch(this.redCells, p, p.L / 1.5); }
    for (let k = 0; k < 2; k++) { const p = pick(C.pa); this.launch(this.blueCells, p, p.L / 0.8); }
  }
  // venous blood drifts back steadily, without the pulse
  runCirc(dt) {
    const C = this.circ, pick = l => l[(rand() * l.length) | 0];
    if ((C.next -= dt) <= 0) {
      C.next = 0.09;
      const v = pick(C.vein); this.launch(this.blueCells, v, v.L / 0.7);
      if (rand() < 0.35) { const p = pick(C.pv); this.launch(this.redCells, p, p.L / 0.7); }
    }
    this.runPool(this.redCells, dt, 0.0035); this.runPool(this.blueCells, dt, 0.0035);
  }

  buildHands() {
    seed = 4242;
    // the hands: a faint glowing skin with creases at the joints and across the palm
    this.handMats = [-1, 1].map(s => { const pts = this.organPoints(sampleHand(s, 4200, rand), 0.95); this.scene.add(pts); return pts.material; });
    this.handGlow = [0, 0];
    // the brachial plexus and the nerves of each arm, down to every fingertip
    this.tubeCloud([-1, 1].flatMap(s => armNerves(s).nerves), this.nerveMat);
    // the arm and hand bones
    const bp = armBones(rand), bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(bp, 3)); bg.setAttribute('rnd', new THREE.BufferAttribute(new Float32Array(bp.length / 3).map(() => rand()), 1));
    const bones = new THREE.Points(bg, this.boneMat); bones.frustumCulled = false; this.scene.add(bones);
    // touch: feelings from the fingertips travel up the arm into the brain
    for (const s of [-1, 1]) for (const k of [0, 3, 4]) this.sensors.push(armSensor(s, k).map(p => new THREE.Vector3(...p)));
    this.nextHand = 4; this.handIdx = 0;
  }
  // the brain sends a command from one of the notes a site was built from, down the cord and the arm to the site
  handSignal(i) {
    const G = this.G, c = G?.clientOf.get(i); if (!c || !this.nerve || G.gone.has(i)) return;
    const from = G.adj[i].filter(j => !G.isCore[j] && !G.isOrphan[j] && !G.isClient[j]);
    const src = from.length ? from[(rand() * from.length) | 0] : this.randomHub(); if (src < 0) return;
    G.flash[src] = Math.max(G.flash[src], 1.1);
    const a = new THREE.Vector3().fromArray(G.pos, src * 3), mid = a.clone().lerp(new THREE.Vector3(0, -0.5, -0.38), 0.5); mid.y += 0.1;
    const path = this.curve([a, mid, ...armRoute(c.spot.s), ...spotRoute(c.spot)]);
    this.signal(path, this.pathLen(path) / NERVE_SPEED, () => { G.flash[i] = Math.max(G.flash[i], 1.8); this.handGlow[c.spot.s < 0 ? 0 : 1] = 1; });
  }

  // ---------- quick capture ----------
  openCapture(mode = 'thought') {
    if (!this.G) return;
    this.capMode = mode; this.capture.toggleClass('nv-guide', mode === 'guide');
    if (mode === 'guide') {
      this.capIn.placeholder = 'A topic…  e.g. sticky header css, form validation, lazy loading images';
      this.capHint.setText('Enter · build a guide from your notes    Esc · cancel');
    } else {
      const from = this.selected >= 0 ? this.G.names[this.selected] : null;
      this.capIn.placeholder = 'A new thought…  use [[note name]] to connect it';
      this.capHint.setText(`Enter · save${from ? ` (linked to "${from}")` : ''}    Ctrl+Enter · save and open    Esc · cancel`);
    }
    this.capture.show(); this.capIn.value = ''; this.capIn.focus();
  }

  // ---------- guides ----------
  // find the notes that best match a topic: words in the name count most, then headings and tags, plus their neighbours
  guideSources(topic) {
    const G = this.G, words = topicWords(topic), phrase = topic.toLowerCase().trim(), mc = this.app.metadataCache;
    if (!words.length) return [];
    const score = new Float32Array(G.n);
    for (let i = 0; i < G.n; i++) {
      if (G.gone.has(i) || G.isClient[i]) continue;
      const name = G.names[i].toLowerCase(), nw = [...new Set(name.match(/[a-z0-9][a-z0-9+#-]*/g) || [])];
      const dirw = new Set((G.paths[i].toLowerCase().split('/').slice(0, -1).join(' ').match(/[a-z0-9][a-z0-9+#-]*/g) || []));
      let s = 0;
      for (const w of words) {
        if (nw.includes(w)) s += 3;
        else if (w.length >= 4 && nw.some(x => x.startsWith(w) || (x.length >= 4 && w.startsWith(x)))) s += 1.5; // plurals and word forms
        if (dirw.has(w)) s += 2; // the folder it lives in
      }
      if (s === 0) continue;
      if (name.includes(phrase)) s += 6;
      const f = this.app.vault.getAbstractFileByPath(G.paths[i]), c = f && mc.getFileCache(f);
      if (c) {
        const heads = (c.headings || []).map(h => h.heading.toLowerCase()).join(' '), tags = (getAllTags(c) || []).join(' ').toLowerCase();
        for (const w of words) { if (heads.includes(w)) s += 0.5; if (tags.includes(w)) s += 1; }
      }
      score[i] = s + Math.min(1, G.deg[i] / 40); // well-linked notes win ties
    }
    // a note linked to several strong matches is probably on topic too
    const best = Math.max(...score);
    if (best <= 0) return [];
    for (let i = 0; i < G.n; i++) if (score[i] >= best * 0.6 && G.deg[i] <= 50) for (const j of G.adj[i]) if (!G.gone.has(j) && !G.isClient[j]) score[j] += 0.4;
    return [...score.keys()].filter(i => score[i] >= Math.max(2.5, best * 0.35)).sort((a, b) => score[b] - score[a]).slice(0, 12);
  }
  async makeGuide(raw) {
    const topic = raw.trim(), G = this.G; if (!topic || !G) return;
    const src = this.guideSources(topic);
    if (!src.length) { this.capHint.setText('No notes in your vault match that topic yet. Try other words.    Esc · cancel'); return; }
    this.capHint.setText(`Reading ${src.length} notes…`);
    const notes = [];
    for (const i of src) {
      const f = this.app.vault.getAbstractFileByPath(G.paths[i]); if (!f) continue;
      const parts = noteParts(await this.app.vault.cachedRead(f));
      notes.push({ i, name: G.names[i], link: `[[${this.app.metadataCache.fileToLinktext(f, '')}]]`, ...parts });
    }
    const title = titleCase(topic.replace(/[\\/:*?"<>|#^[\]]/g, '')).slice(0, 90) || 'Guide';
    const out = [], said = notes.filter(n => n.summary);
    out.push(`> [!info] Built from ${notes.length} note${notes.length > 1 ? 's' : ''} in your vault. Edit freely: it's a normal note now.`, '');
    // overview: the best match's opening paragraph, then how the other top notes fit in
    out.push('## Overview', '');
    if (said[0]) out.push(`${said[0].summary} (from ${said[0].link})`, '');
    for (const n of said.slice(1, 3)) out.push(`- **${n.link}**: ${clip(n.summary, 200)}`);
    out.push('');
    // the facts table of the best-matching reference note
    const ref = notes.slice(0, 3).find(n => n.facts.length >= 2);
    if (ref) { out.push('## Key facts', '', `*From ${ref.link}*`, '', '| | |', '| --- | --- |', ...ref.facts.map(f => `| ${f[0]} | ${f[1]} |`), ''); }
    // step-by-step instructions from the first note that has a numbered list
    const how = notes.find(n => n.steps.length);
    if (how) { out.push('## Step by step', '', `*From ${how.link}*`, ''); how.steps.forEach((st, k) => out.push(`${k + 1}. ${st}`)); out.push(''); }
    // short, runnable examples
    const ex = notes.flatMap(n => n.codes.map(c => ({ ...c, link: n.link }))).slice(0, 3);
    if (ex.length) { out.push('## Examples', ''); for (const c of ex) out.push(`*From ${c.link}*`, '', '```' + c.lang, c.code, '```', ''); }
    // things worth remembering
    const seen = new Set(), pts = [];
    for (const n of notes) for (const b of n.bullets) { const k = b.toLowerCase().slice(0, 50); if (!seen.has(k) && pts.length < 10) { seen.add(k); pts.push(`- ${b} (${n.link})`); } }
    if (pts.length) out.push('## Key points', '', ...pts, '');
    // a quick reference table of every source
    out.push('## Quick reference', '', '| Note | What it covers |', '| --- | --- |');
    for (const n of notes) out.push(`| ${n.link.replace('|', '\\|')} | ${clip(n.summary || 'see the note', 110).replace(/\|/g, '\\|').replace(/\n/g, ' ')} |`);
    out.push('');
    const body = `---\ntags: [guide]\ntopic: ${JSON.stringify(topic)}\ncreated: ${new Date().toISOString().slice(0, 10)}\n---\n` + out.join('\n');
    const S = this.plugin.settings, dir = (S.guideFolder || '').replace(/^\/+|\/+$/g, '');
    if (dir && !this.app.vault.getAbstractFileByPath(dir)) { try { await this.app.vault.createFolder(dir); } catch (e) { /* made in the meantime */ } }
    const base = dir ? `${dir}/${title}` : title;
    let path = `${base}.md`, k = 2;
    while (this.app.vault.getAbstractFileByPath(path)) path = `${base} ${k++}.md`;
    let file;
    try { file = await this.app.vault.create(path, body); }
    catch (err) { new Notice(`Couldn't save the guide: ${err.message}`); return; }
    this.closeCapture();
    this.birth(file, notes.map(n => n.i));
    new Notice(`Guide built from ${notes.length} notes: ${file.basename}`);
    this.app.workspace.getLeaf('tab').openFile(file);
  }
  closeCapture() { this.capture.hide(); this.wrap.focus(); }
  async saveThought(raw, open) {
    const text = raw.trim(), G = this.G; if (!text || !G) return;
    const from = this.selected >= 0 ? this.selected : -1;
    // the note's name is the thought itself, without link brackets or characters file names can't have
    const clean = text.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (m, a, b) => b || a)
      .replace(/[\\/:*?"<>|#^[\]]/g, '').replace(/\s+/g, ' ').trim();
    const title = clean.length <= 80 ? clean || 'New thought' : clean.slice(0, 80).replace(/\s+\S*$/, '') + '…';
    const parent = this.app.fileManager.getNewFileParent('');
    const dir = !parent || parent.isRoot() ? '' : parent.path + '/';
    let path = `${dir}${title}.md`, k = 2;
    while (this.app.vault.getAbstractFileByPath(path)) path = `${dir}${title} ${k++}.md`;
    let body = text;
    const src = from >= 0 ? this.app.vault.getAbstractFileByPath(G.paths[from]) : null;
    if (src) body += `\n\nRelated: [[${this.app.metadataCache.fileToLinktext(src, path)}]]`;
    let file;
    try { file = await this.app.vault.create(path, body + '\n'); }
    catch (err) { new Notice(`Couldn't save that thought: ${err.message}`); return; }
    this.closeCapture();
    // the neurons it connects to: the one you had selected and any [[links]] you typed
    const targets = new Set(src ? [from] : []);
    for (const m of text.matchAll(/\[\[([^\]|#]+)/g)) {
      const f = this.app.metadataCache.getFirstLinkpathDest(m[1].trim(), path), i = f ? G.pathIdx.get(f.path) : undefined;
      if (i !== undefined) targets.add(i);
    }
    this.birth(file, [...targets]);
    new Notice(`New thought saved: ${file.basename}`);
    if (open) this.app.workspace.getLeaf('tab').openFile(file);
  }
  // a new neuron appears with a flash and a shockwave, and grows synapses to the notes it links to
  birth(file, linked) {
    const G = this.G, p = new THREE.Vector3(), t = this.clock.elapsedTime;
    // core notes live in the heart and unlinked ones in the lungs: they flash, but the new neuron grows in the brain
    const targets = linked.filter(i => !G.isCore[i] && !G.isOrphan[i]);
    linked.forEach(i => { G.flash[i] = Math.max(G.flash[i], 1.4); });
    if (targets.length) {
      for (const i of targets) p.add(this.v3.fromArray(G.pos, i * 3));
      p.divideScalar(targets.length).add(new THREE.Vector3(gauss(), gauss(), gauss()).multiplyScalar(0.06));
    } else for (let k = 0; k < 400; k++) { p.set((rand() - 0.5) * 1.8, -0.4 + rand() * 1.1, (rand() - 0.5) * 2); if (insideCore(p.x, p.y, p.z)) break; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([p.x, p.y, p.z]), 3));
    g.setAttribute('size', new THREE.BufferAttribute(new Float32Array([0]), 1));
    g.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array([1]), 1));
    g.setAttribute('tint', new THREE.BufferAttribute(new Float32Array([1.0, 0.86, 0.55]), 3));
    g.setAttribute('ph', new THREE.BufferAttribute(new Float32Array([0]), 1));
    g.setAttribute('hub', new THREE.BufferAttribute(new Float32Array([1]), 1));
    g.setAttribute('flash', new THREE.BufferAttribute(new Float32Array([2]), 1));
    const pts = new THREE.Points(g, this.nodeMat); pts.frustumCulled = false; this.brain.add(pts);
    // new synapses curve out to each linked note
    const SEG = 12, lp = new Float32Array(Math.max(1, targets.length) * SEG * 6), mid = new THREE.Vector3(), q = new THREE.Vector3();
    targets.forEach((i, k) => {
      const b = new THREE.Vector3().fromArray(G.pos, i * 3);
      mid.copy(p).add(b).multiplyScalar(0.5); mid.multiplyScalar(1.12);
      const curve = new THREE.QuadraticBezierCurve3(p, mid.clone(), b);
      for (let s = 0; s < SEG; s++) { curve.getPoint(s / SEG, q); lp.set([q.x, q.y, q.z], (k * SEG + s) * 6); curve.getPoint((s + 1) / SEG, q); lp.set([q.x, q.y, q.z], (k * SEG + s) * 6 + 3); }
      this.launch(this.beams, this.curve([p.clone(), mid.clone(), b]), 0.9 + 0.2 * k, () => { G.flash[i] = Math.max(G.flash[i], 1.4); });
    });
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(targets.length ? lp : new Float32Array(6), 3));
    const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.brain.add(lines);
    const el = this.labelBox.createDiv({ cls: 'nv-lbl nv-born', text: file.basename });
    this.born.push({ file, pts, lines, el, p, t0: t, n: targets.length });
    // a shockwave from the new neuron, and the camera turns to look at it
    this.fxU.rO.value.copy(p); this.rippleT0 = t;
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.camTarget = { target: p.clone(), pos: p.clone().add(dir.multiplyScalar(1.4)) };
  }
  runBorn(t) {
    if (!this.born?.length) return;
    const w = this.wrap.clientWidth, h = this.wrap.clientHeight;
    for (const b of this.born) {
      const age = t - b.t0, grow = Math.min(1, age / 0.7), pop = grow < 1 ? 1 - Math.pow(1 - grow, 3) * Math.cos(grow * 9) : 1;
      b.pts.geometry.attributes.size.array[0] = 13 * pop;
      b.pts.geometry.attributes.flash.array[0] = 0.35 + 2 * Math.exp(-age * 1.2);
      b.pts.geometry.attributes.size.needsUpdate = b.pts.geometry.attributes.flash.needsUpdate = true;
      b.lines.material.opacity = Math.min(0.7, Math.max(0, age - 0.3) * 0.8) * (this.selected < 0 ? 1 : 0.4);
      this.v3.copy(b.p).applyMatrix4(this.brain.matrixWorld).project(this.camera);
      const env = age < 10 ? Math.min(1, age / 0.6) : 0.55; // bright at first, then a soft label until the next rewire
      b.el.setCssProps({ '--nv-o': String(this.v3.z < 1 ? env : 0), '--nv-x': `${(this.v3.x * .5 + .5) * w}px`, '--nv-y': `${(-this.v3.y * .5 + .5) * h}px` });
      b.sx = (this.v3.x * .5 + .5) * w; b.sy = (-this.v3.y * .5 + .5) * h; b.vis = this.v3.z < 1;
    }
  }
  // the panel for a thought you just captured
  selectBorn(b) {
    this.closePanel();
    const panel = this.panel; panel.empty();
    panel.createSpan({ cls: 'nv-x', text: '✕' }).onclick = () => this.closePanel();
    panel.createEl('h2', { text: b.file.basename });
    panel.createDiv({ cls: 'nv-meta', text: `${b.file.path} · new thought · ${b.n ? `linked to ${b.n} note${b.n > 1 ? 's' : ''}` : 'no links yet'} · press Rewire to wire it in` });
    const row = panel.createDiv({ cls: 'nv-btns' });
    row.createEl('button', { cls: 'nv-open', text: 'Open note' }).onclick = () => this.app.workspace.getLeaf('tab').openFile(b.file);
    this.deleteButton(row, b.file.path);
    panel.show();
  }
  // delete takes two clicks, and the note goes to the trash (Obsidian's or your computer's, as set in Obsidian)
  deleteButton(parent, path) {
    const btn = parent.createEl('button', { cls: 'nv-open nv-del', text: 'Delete' });
    let armed = 0;
    btn.onclick = async () => {
      if (!armed) {
        btn.setText('Click again to delete'); btn.addClass('nv-armed');
        armed = window.setTimeout(() => { armed = 0; btn.setText('Delete'); btn.removeClass('nv-armed'); }, 4000);
        return;
      }
      window.clearTimeout(armed); armed = 0;
      const f = this.app.vault.getAbstractFileByPath(path); if (!f) { this.forget(path); return; }
      if (this.app.fileManager.trashFile) await this.app.fileManager.trashFile(f); else await this.app.vault.trash(f, true);
      new Notice(`Moved to trash: ${f.name}`);
    };
  }
  // a note was deleted: take its neuron out of the brain until the next rewire
  forget(path) {
    const b = this.born?.find(x => x.file.path === path);
    if (b) {
      this.brain.remove(b.pts, b.lines); b.pts.geometry.dispose(); b.lines.geometry.dispose(); b.lines.material.dispose(); b.el.remove();
      this.born.splice(this.born.indexOf(b), 1); this.closePanel();
    }
    const G = this.G, i = G?.pathIdx.get(path); if (i === undefined || G.gone.has(i)) return;
    G.gone.add(i); G.flash[i] = 0;
    this.nodeGeo.attributes.size.array[i] = 0; this.nodeGeo.attributes.size.needsUpdate = true;
    for (const list of [G.adj, G.adjLite]) { list.forEach(l => { const k = l.indexOf(i); if (k >= 0) l.splice(k, 1); }); list[i] = []; }
    this.labels = this.labels.filter(l => l.i !== i || (l.el.remove(), false));
    if (this.seen === i) { this.seen = undefined; this.organLbl?.eye.setText(''); if (this.selected < 0) this.traceLinks(undefined, 0.4); }
    if (this.selected === i) this.release();
  }
  pickBorn(e) {
    const r = this.wrap.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    return this.born?.find(b => b.vis && Math.hypot(b.sx - x, b.sy - y) < 14);
  }

  // ---------- blood and daydreams ----------
  // red cells leave the note you're on along every link, and darker ones come back to it
  buildBlood() {
    const n = BLOOD_SLOTS * BLOOD_TRAIL, g = new THREE.BufferGeometry(), fade = new Float32Array(n);
    for (let q = 0; q < BLOOD_SLOTS; q++) for (let k = 0; k < BLOOD_TRAIL; k++) fade[q * BLOOD_TRAIL + k] = 1 - k / BLOOD_TRAIL;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3).fill(FAR), 3));
    g.setAttribute('fade', new THREE.BufferAttribute(fade, 1)); g.setAttribute('kind', new THREE.BufferAttribute(new Float32Array(n), 1));
    const m = new THREE.ShaderMaterial({
      // kind 1: fresh red cells heading out, kind 0: darker cells returning
      uniforms: { px: { value: this.renderer.getPixelRatio() }, uSize: { value: 1.6 }, color: { value: new THREE.Color(1.1, 0.05, 0.35) }, hot: { value: new THREE.Color(2.6, 0.1, 0.14) } },
      vertexShader: pulseShader.vertex, fragmentShader: pulseShader.fragment, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; this.brain.add(pts);
    this.blood = { points: pts, slots: Array.from({ length: BLOOD_SLOTS }, () => ({ alive: false, a: 0, b: 0, c: [0, 0, 0], t: 0, s: 1, g: 1 })), next: 0 };
  }
  bloodCell(i, j, out) {
    const B = this.blood, q = B.slots.findIndex(c => !c.alive); if (q < 0) return;
    const c = B.slots[q]; Object.assign(c, { alive: true, t: 0, s: 0.3 + rand() * 0.35 });
    [c.a, c.b] = out ? [i, j] : [j, i]; curveCtrl(this.G.pos, c.a, c.b, c.c); c.g = this.linkPace(c.a, c.b); c.s *= c.g;
    const kd = B.points.geometry.attributes.kind; for (let k = 0; k < BLOOD_TRAIL; k++) kd.array[q * BLOOD_TRAIL + k] = out ? 1 : 0; kd.needsUpdate = true;
  }
  // a rush of blood when you open or click a note
  bloodRush(i) {
    const nb = this.G?.adj[i]; if (!nb?.length) return;
    for (let k = 0; k < Math.min(40, nb.length * 2); k++) this.bloodCell(i, nb[(rand() * nb.length) | 0], true);
  }
  runBlood(dt) {
    const B = this.blood, G = this.G, arr = B.points.geometry.attributes.position.array;
    const f = G ? (this.selected >= 0 ? this.selected : this.seen) : undefined, nb = f !== undefined ? G.adj[f] : null;
    if (nb?.length && (B.next -= dt) <= 0) { B.next = 0.025 + 0.1 / Math.sqrt(nb.length); this.bloodCell(f, nb[(rand() * nb.length) | 0], rand() < 0.65); }
    B.slots.forEach((c, q) => {
      const o = q * BLOOD_TRAIL * 3;
      if (c.alive && G) { c.t += dt * c.s; if (c.t >= 1) c.alive = false; }
      if (!c.alive || !G) { for (let k = 0; k < BLOOD_TRAIL * 3; k++) arr[o + k] = FAR; return; }
      for (let k = 0; k < BLOOD_TRAIL; k++) this.linkAt(c.a, c.b, c.c, Math.max(0, c.t - k * 0.012 * c.g), arr, o + k * 3);
    });
    B.points.geometry.attributes.position.needsUpdate = true;
  }
  // left alone, the brain daydreams: random notes surface as passing thoughts
  daydream(dt, t, intro) {
    const G = this.G, D = this.dreams; if (!G || !D) return;
    const dreaming = intro >= 1 && this.selected < 0 && t - this.lastActive > DREAM_IDLE;
    this.dreamOn += ((dreaming ? 1 : 0) - this.dreamOn) * Math.min(1, dt * (dreaming ? 0.8 : 4));
    this.dreamTag.setCssProps({ '--nv-o': String(this.dreamOn * 0.8) });
    if (dreaming && (this.nextDream -= dt) <= 0) {
      this.nextDream = 1.6 + rand() * 2.2;
      const slot = D.reduce((a, b) => (b.t0 < a.t0 ? b : a));
      for (let tries = 0; tries < 12; tries++) {
        const i = (rand() * G.n) | 0;
        if (G.isOrphan[i] || G.gone.has(i) || D.some(d => d.i === i && t - d.t0 < 6)) continue;
        Object.assign(slot, { i, t0: t }); slot.el.setText(G.names[i]);
        G.flash[i] = 1.6; const nb = G.adj[i];
        for (let k = 0; k < Math.min(5, nb.length); k++) this.spawnSpark(i, nb[(rand() * nb.length) | 0], 1);
        break;
      }
    }
    const w = this.wrap.clientWidth, h = this.wrap.clientHeight;
    for (const d of D) {
      const age = t - d.t0;
      if (d.i < 0 || age > 6) { d.el.setCssProps({ '--nv-o': '0' }); continue; }
      const env = Math.min(1, age / 0.9) * Math.min(1, (6 - age) / 1.5) * this.dreamOn;
      this.v3.fromArray(G.pos, d.i * 3).applyMatrix4(this.brain.matrixWorld).project(this.camera);
      d.el.setCssProps({ '--nv-o': String(this.v3.z < 1 ? env * 0.95 : 0), '--nv-x': `${(this.v3.x * .5 + .5) * w}px`, '--nv-y': `${(-this.v3.y * .5 + .5) * h - age * 7}px` });
    }
  }

  refreshOpen() {
    const G = this.G; if (!G) return;
    G.open = new Set(this.app.workspace.getLeavesOfType('markdown').map(l => G.pathIdx.get(l.view?.file?.path)).filter(i => i !== undefined));
  }

  // you opened a note: both eyes send a beam along the optic nerves to its neuron
  look(path, quiet) {
    const G = this.G; if (!G) return; const i = G.pathIdx.get(path); if (i === undefined) return;
    this.seen = i; this.organLbl?.eye.setText(`looking at · ${G.names[i]}`); this.refreshOpen();
    if (this.selected < 0) this.traceLinks(i, 0.4);
    if (!quiet) { this.beam(); this.bloodRush(i); if (G.isClient[i]) this.handSignal(i); }
  }
  beam() {
    const G = this.G, i = this.seen; if (!G || i === undefined || !this.beams) return;
    for (const s of [-1, 1]) {
      const tgt = new THREE.Vector3().fromArray(G.pos, i * 3), occ = visualPath(s)[3], mid = new THREE.Vector3(...occ).lerp(tgt, 0.5);
      const path = this.curve([...this.opticPath(s), mid, tgt]);
      this.launch(this.beams, path, this.pathLen(path) / 2.4, () => { G.flash[i] = Math.max(G.flash[i], 1.2); });
    }
    this.nextBeam = 6;
  }

  // the kidneys filter one tag at a time: every note with it sparkles
  filterTag(k, lock) {
    const G = this.G; if (!G?.tags.length) return;
    const tg = G.tags[k % G.tags.length]; this.tagIdx = k; this.kidneyGlow = 1;
    this.organLbl.kidney.setText(`#${tg.name} · ${tg.notes.length} note${tg.notes.length > 1 ? 's' : ''}`);
    for (const i of tg.notes.slice(0, 400)) if (!G.big[i]) G.flash[i] = Math.max(G.flash[i], 0.8);
    if (!lock) return;
    this.closePanel(); this.tagLock = tg;
    const a = this.nodeGeo.attributes.alpha, on = new Set(tg.notes);
    for (let i = 0; i < G.n; i++) a.array[i] = on.has(i) ? 1.3 : 0.08; a.needsUpdate = true;
    this.edgeLines.material.opacity = this.edgeLines.userData.base * 0.2;
    const panel = this.panel; panel.empty();
    panel.createSpan({ cls: 'nv-x', text: '✕' }).onclick = () => this.release();
    panel.createEl('h2', { text: '#' + tg.name });
    panel.createDiv({ cls: 'nv-meta', text: `${tg.notes.length} notes with this tag · filtered by the kidneys. Click a kidney again for the next tag.` });
    panel.createDiv({ cls: 'nv-sec', text: 'Notes' });
    tg.notes.slice(0, 80).forEach(j => { const l = panel.createEl('a', { text: G.names[j] }); l.title = G.paths[j]; l.onclick = ev => (ev.ctrlKey || ev.metaKey) ? this.openNote(j) : this.select(j); });
    if (tg.notes.length > 80) panel.createDiv({ cls: 'nv-meta', text: `+ ${tg.notes.length - 80} more` });
    panel.show(); this.wrap.focus();
  }

  // white blood cells leave the spleen for a note that needs care, then circle it
  sendImmune() {
    const G = this.G; if (!G?.problems.length) return;
    const targets = G.problems.slice(0, 40), counts = new Map(); this.swarm.forEach(c => counts.set(c.note, (counts.get(c.note) || 0) + 1));
    const i = targets.find(k => (counts.get(k) || 0) < 4) ?? targets[(rand() * targets.length) | 0];
    const tgt = new THREE.Vector3().fromArray(G.pos, i * 3), top = new THREE.Vector3(0, -0.55, -0.38), mid = top.clone().lerp(tgt, 0.5); mid.y += 0.1;
    const path = this.curve([SPLEEN, [0.4, -2.42, -0.3], [0.06, -2.3, -0.44], [0.05, -1.7, -0.42], [0, -1.24, -0.33], [0, -1.1, -0.38], top, mid, tgt]);
    this.launch(this.immune, path, this.pathLen(path) / 1.8, () => {
      if (this.swarm.length >= SWARM_MAX) this.swarm.shift();
      const ax = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(), u = new THREE.Vector3(1, 0, 0).cross(ax).normalize(), v = ax.clone().cross(u);
      this.swarm.push({ note: i, a: rand() * 6.28, r: 0.025 + rand() * 0.02, sp: 2 + rand() * 2, u, v });
    });
  }

  organAt(e) {
    const r = this.renderer.domElement.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const spots = [...EYES.map(c => ['eye', c]), ...KIDNEYS.map(c => ['kidney', c]), ['spleen', SPLEEN], ...HAND_PALM.map(c => ['hand', c])];
    let best = null, bd = 30 * 30;
    for (const [name, c] of spots) {
      this.v3.set(...c).project(this.camera); if (this.v3.z > 1) continue;
      const dx = (this.v3.x * .5 + .5) * r.width - mx, dy = (-this.v3.y * .5 + .5) * r.height - my, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = name; }
    }
    return best;
  }
  pickOrgan(e) {
    const org = this.G ? this.organAt(e) : null;
    // a click on a client site in the palm picks the site, not the hand
    if (org === 'hand') { const i = this.pick(e); if (i >= 0 && this.G.isClient[i]) return null; }
    return org;
  }
  clickOrgan(org) {
    const G = this.G;
    if (org === 'eye') { if (this.seen !== undefined) this.openNote(this.seen); }
    else if (org === 'kidney') { if (G.tags.length) this.filterTag(this.tagLock ? this.tagIdx + 1 : Math.max(0, this.tagIdx), true); }
    else if (org === 'spleen') { if (G.problems.length) this.select(G.problems[(this.spleenIdx++) % Math.min(40, G.problems.length)]); }
    else if (org === 'hand') { if (G.clients.length) this.select(G.clients[(this.handIdx++) % G.clients.length].i); }
  }
  hoverOrgan(e) {
    const org = this.pickOrgan(e), canvas = this.renderer.domElement;
    if (!org) return false;
    const G = this.G, r = this.wrap.getBoundingClientRect();
    const text = org === 'eye' ? ['Eyes', this.seen !== undefined ? `looking at ${G.names[this.seen]} · click to open it` : 'open a note and the eyes will look at it']
      : org === 'kidney' ? ['Kidneys', G.tags.length ? `filtering ${G.tags.length} tags · click to lock onto one` : 'no tags in this vault yet']
      : org === 'hand' ? ['Hands', G.clients.length ? `${G.clients.length} client site${G.clients.length > 1 ? 's' : ''} · ${['live', 'draft', 'test'].map(st => `${G.clients.filter(c => c.status === st).length} ${st}`).join(', ')} · click to visit one` : 'no client sites yet · tag a note #client or put it in a Clients folder']
      : ['Spleen', G.problems.length ? `${G.problems.length} notes need care (broken links or empty) · click to visit one` : 'every note is healthy'];
    this.tip.empty(); this.tip.setText(text[0]); this.tip.createEl('small', { text: text[1] });
    this.tip.setCssProps({ '--nv-x': `${e.clientX - r.left + 14}px`, '--nv-y': `${e.clientY - r.top + 10}px` }); this.tip.show();
    canvas.addClass('nv-hovering'); return true;
  }

  describe(i) {
    const G = this.G, days = Math.max(0, Math.round((Date.now() - G.mtimes[i]) / 864e5));
    const care = G.broken[i].length ? ` · ${G.broken[i].length} broken link${G.broken[i].length > 1 ? 's' : ''}, immune cells on it` : G.empty[i] ? ' · empty note, immune cells on it' : '';
    if (G.isClient[i]) return `client site · ${G.clientOf.get(i).status} · built from ${G.deg[i]} note${G.deg[i] === 1 ? '' : 's'}` + care;
    if (G.isOrphan[i]) return 'no links yet · breathing out in the lungs' + care;
    const tag = G.isCore[i] ? ' · core function' : G.isFresh[i] ? ` · fresh air, edited ${days === 0 ? 'today' : days + 'd ago'}` : G.isHub[i] ? ' · cluster core' : '';
    return `${G.deg[i]} synapses${tag}${care}`;
  }

  // light up a note's synapses so the blood cells have lines to run along
  traceLinks(i, op) {
    const G = this.G, js = i === undefined ? [] : G.adj[i], segs = js.map(j => this.linkPath(i, j) ? 90 : 10);
    const hp = new Float32Array(segs.reduce((a, n) => a + n, 0) * 6), c3 = [0, 0, 0]; let o = 0;
    js.forEach((j, k) => {
      const S = segs[k]; curveCtrl(G.pos, i, j, c3);
      for (let s = 0; s < S; s++, o += 6) { this.linkAt(i, j, c3, s / S, hp, o); this.linkAt(i, j, c3, (s + 1) / S, hp, o + 3); }
    });
    this.hiLines.geometry.dispose(); this.hiLines.geometry = new THREE.BufferGeometry(); this.hiLines.geometry.setAttribute('position', new THREE.BufferAttribute(hp, 3));
    this.hiLines.material.opacity = op;
  }

  // the arteries as a graph, so a link that leaves the brain can travel along real vessels
  // (veins are left out: arteries reach every note, and one tree keeps the routes clean)
  buildVesselGraph(vessels) {
    const list = vessels.filter(v => v.kind !== 'vein'), base = new Map(), P = [];
    list.forEach(v => { base.set(v, P.length / 3); for (const p of v.pts) P.push(p[0], p[1], p[2]); });
    const n = P.length / 3, nb = Array.from({ length: n }, () => []);
    const d = (a, b) => Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
    const link = (a, b) => { const w = d(a, b); nb[a].push(b, w); nb[b].push(a, w); };
    for (const v of list) {
      const b = base.get(v), m = v.pts.length;
      for (let k = 0; k < m - 1; k++) link(b + k, b + k + 1);
      if (v.parent && base.has(v.parent)) { const pb = base.get(v.parent); link(b, pb + v.at); if (v.at + 1 < v.parent.pts.length) link(b, pb + v.at + 1); }
      else { // a trunk with no parent (aorta, pulmonary trunk and veins) joins whatever vessel it starts beside
        let best = -1, bd = 1e9;
        for (let q = 0; q < n; q++) if (q < b || q >= b + m) { const w = d(b, q); if (w < bd) { bd = w; best = q; } }
        if (best >= 0) link(b, best);
      }
    }
    this.vg = { P, nb, n };
  }
  // notes in the heart, lungs and hands are in the body; a link to one runs through the vessels
  linkPath(a, b) {
    const G = this.G; if (!this.vg || !(G.isCore[a] || G.isClient[a] || G.isOrphan[a] || G.isCore[b] || G.isClient[b] || G.isOrphan[b])) return null;
    const lo = Math.min(a, b), hi = Math.max(a, b), key = lo * G.n + hi, M = G.vpaths || (G.vpaths = new Map());
    let p = M.get(key); if (p === undefined) { p = this.vgRoute(lo, hi); M.set(key, p); }
    return p;
  }
  // a point along the link from a to b: through the vessels when it leaves the brain, otherwise its curved synapse
  linkAt(a, b, c, t, out, o) {
    const p = this.linkPath(a, b);
    if (p) this.sampleArt(p, a < b ? t : 1 - t, out, o); else bezier(this.G.pos, a, b, c, t, out, o);
  }
  // long routes through the body slow a traveller down so it moves at its usual pace
  linkPace(a, b) { const p = this.linkPath(a, b); return p ? Math.min(1, 1.1 / p.L) : 1; }
  vgNear(i) {
    const V = this.vg, G = this.G, M = G.vnear || (G.vnear = new Map()); let r = M.get(i); if (r !== undefined) return r;
    const x = G.pos[i * 3], y = G.pos[i * 3 + 1], z = G.pos[i * 3 + 2]; let bd = 1e9; r = 0;
    for (let q = 0; q < V.n; q++) { const w = (V.P[q * 3] - x) ** 2 + (V.P[q * 3 + 1] - y) ** 2 + (V.P[q * 3 + 2] - z) ** 2; if (w < bd) { bd = w; r = q; } }
    M.set(i, r); return r;
  }
  // shortest way through the vessels between the two notes' nearest vessels
  vgRoute(a, b) {
    const V = this.vg, G = this.G, s = this.vgNear(a), e = this.vgNear(b); if (s === e) return null;
    const dist = new Float64Array(V.n).fill(Infinity), prev = new Int32Array(V.n).fill(-1), H = [];
    const push = (w, v) => { H.push([w, v]); let k = H.length - 1; while (k) { const q = (k - 1) >> 1; if (H[q][0] <= H[k][0]) break; [H[q], H[k]] = [H[k], H[q]]; k = q; } };
    const pop = () => { const top = H[0], last = H.pop(); if (H.length) { H[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < H.length && H[l][0] < H[m][0]) m = l; if (r < H.length && H[r][0] < H[m][0]) m = r; if (m === k) break; [H[m], H[k]] = [H[k], H[m]]; k = m; } } return top; };
    dist[s] = 0; push(0, s);
    while (H.length) {
      const [w, u] = pop(); if (u === e) break; if (w > dist[u]) continue;
      const L = V.nb[u]; for (let k = 0; k < L.length; k += 2) { const v = L[k], nw = w + L[k + 1]; if (nw < dist[v]) { dist[v] = nw; prev[v] = u; push(nw, v); } }
    }
    if (prev[e] < 0) return null;
    const pts = [[G.pos[b * 3], G.pos[b * 3 + 1], G.pos[b * 3 + 2]]];
    for (let u = e; u >= 0; u = prev[u]) pts.push([V.P[u * 3], V.P[u * 3 + 1], V.P[u * 3 + 2]]);
    pts.push([G.pos[a * 3], G.pos[a * 3 + 1], G.pos[a * 3 + 2]]); pts.reverse();
    const clean = pts.filter((p, k) => !k || Math.hypot(p[0] - pts[k - 1][0], p[1] - pts[k - 1][1], p[2] - pts[k - 1][2]) > 0.004);
    if (clean.length < 3) return null;
    const path = this.curve(clean); path.L = this.pathLen(path); return path;
  }
  openNote(i) { this.app.workspace.openLinkText(this.G.paths[i], '', 'tab'); }

  select(i) {
    const G = this.G; this.selected = i; this.wrap.focus();
    const a = this.nodeGeo.attributes.alpha, nb = new Set(G.adj[i]); nb.add(i);
    for (let k = 0; k < G.n; k++) a.array[k] = nb.has(k) ? 1.25 : (G.cl.of[k] === G.cl.of[i] ? 0.28 : 0.1);
    a.array[i] = 2; a.needsUpdate = true;
    this.traceLinks(i, 0.8);
    this.edgeLines.material.opacity = this.edgeLines.userData.base * 0.3; this.pulse.focus = i;
    // shockwave of light from the chosen neuron, and a burst of thought along its synapses
    this.fxU.rO.value.fromArray(G.pos, i * 3); this.rippleT0 = this.clock.elapsedTime;
    G.flash[i] = 1.5; G.adj[i].slice(0, 24).forEach(j => this.spawnSpark(i, j, 2)); this.bloodRush(i);
    if (G.isClient[i]) { this.handSignal(i); this.handSignal(i); }
    const p = new THREE.Vector3().fromArray(G.pos, i * 3), dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.camTarget = { target: p, pos: p.clone().add(dir.multiplyScalar(0.9)) }; this.controls.autoRotate = false;

    const panel = this.panel; panel.empty();
    panel.createSpan({ cls: 'nv-x', text: '✕' }).onclick = () => this.release();
    panel.createEl('h2', { text: G.names[i] });
    const hub = G.hubOf[G.cl.of[i]];
    panel.createDiv({ cls: 'nv-meta', text: G.isClient[i]
      ? `${G.paths[i]} · client site · ${G.clientOf.get(i).status} · held in the ${G.clientOf.get(i).spot.s < 0 ? 'right' : 'left'} hand`
      : G.isCore[i]
      ? `${G.paths[i]} · ${G.deg[i]} connections · core function, pumped from the heart`
      : G.isOrphan[i] ? `${G.paths[i]} · no links yet, so it sits in the lungs. Link it to bring it into the brain.`
      : `${G.paths[i]} · ${G.deg[i]} connections · cluster "${G.names[hub] ?? '—'}" (${G.csize[G.cl.of[i]]})` });
    const row = panel.createDiv({ cls: 'nv-btns' });
    row.createEl('button', { cls: 'nv-open', text: 'Open note' }).onclick = () => this.openNote(i);
    this.deleteButton(row, G.paths[i]);
    const links = G.adj[i].slice().sort((x, y) => G.deg[y] - G.deg[x]);
    if (links.length) panel.createDiv({ cls: 'nv-sec', text: G.isClient[i] ? 'Built from' : 'Synapses' });
    links.slice(0, 60).forEach(j => { const l = panel.createEl('a', { text: G.names[j] }); l.title = G.paths[j]; l.onclick = ev => (ev.ctrlKey || ev.metaKey) ? this.openNote(j) : this.select(j); });
    if (links.length > 60) panel.createDiv({ cls: 'nv-meta', text: `+ ${links.length - 60} more` });
    if (G.broken[i].length) {
      panel.createDiv({ cls: 'nv-sec', text: 'Broken links (notes that don\'t exist yet)' });
      G.broken[i].slice(0, 30).forEach(b => panel.createDiv({ cls: 'nv-meta', text: b }));
    } else if (G.empty[i]) panel.createDiv({ cls: 'nv-sec', text: 'This note is empty' });
    panel.show();
  }

  closePanel() {
    this.selected = -1; this.panel.hide(); if (!this.G) return;
    this.nodeGeo.attributes.alpha.array.fill(1); this.nodeGeo.attributes.alpha.needsUpdate = true;
    this.traceLinks(this.seen, 0.4);
    this.edgeLines.material.opacity = this.edgeLines.userData.base; this.pulse.focus = null;
  }

  release() {
    this.closePanel(); this.tagLock = null;
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.camTarget = { target: VIEW_CENTER.clone(), pos: VIEW_CENTER.clone().add(dir.multiplyScalar(VIEW_DIST)) };
    this.controls.autoRotate = true;
  }

  // send a bright spark from neuron a to b; depth limits how far a chain of thought spreads
  spawnSpark(a, b, depth) {
    const P = this.pulse; if (!P) return;
    for (let s = P.PA; s < P.slots.length; s++) {
      const p = P.slots[s]; if (p.alive) continue;
      p.alive = true; p.a = a; p.b = b; p.t = 0; p.s = 0.7 + rand() * 0.5; p.depth = depth;
      curveCtrl(this.G.pos, a, b, p.c); p.g = this.linkPace(a, b); p.s *= p.g; return;
    }
  }

  frame() {
    const dt = Math.min(this.clock.getDelta(), 0.05), t = this.clock.elapsedTime, G = this.G;
    this.shellMat.uniforms.t.value = t; this.dustMat.uniforms.t.value = t; this.finish.uniforms.uTime.value = t;
    if (this.nodeMat) this.nodeMat.uniforms.t.value = t;
    const intro = this.introT0 === undefined ? 0 : Math.min(1, (t - this.introT0) / 2.8);
    this.fxU.uIntro.value = intro;
    this.fxU.rT.value = this.rippleT0 === undefined ? 99 : t - this.rippleT0;
    this.brain.scale.setScalar(1 + 0.006 * Math.sin(t * 0.6)); // the brain breathes
    this.dust.rotation.y = -t * 0.01;
    // the heart beats: atria kick, ventricles squeeze, and each beat pumps the core notes upward
    const ph = (t / BEAT_T) % 1, bi = Math.floor(t / BEAT_T), beat = systole(ph);
    // with pulsing light off the heart still beats, but nothing flashes brighter with it
    const pulseOn = this.plugin.settings.pulse, lit = pulseOn ? beat : 0;
    this.heartMat.uniforms.pulse.value = pulseOn ? 1 : 0;
    this.heartMat.uniforms.t.value = t; this.heartHaze.uniforms.t.value = t;
    this.heartMat.uniforms.sys.value = beat; this.heartMat.uniforms.atr.value = atrialKick(ph);
    this.heartHaze.uniforms.color.value.setRGB(1.0, 0.2, 0.28).multiplyScalar(pulseOn ? 0.7 + 1.2 * beat : 1.0);
    if (this.arteryMat) { this.arteryMat.uniforms.t.value = t; this.arteryMat.uniforms.beat.value = lit; }
    if (bi !== this.lastBeat) { this.lastBeat = bi; if (intro >= 1) { this.pump(); this.circBeat(); } }
    // breathing: the lungs swell and settle, orphan notes fade on the out-breath, and each in-breath sends oxygen to fresh notes
    const bp = (t / BREATH_T) % 1, breath = 0.5 - 0.5 * Math.cos(bp * Math.PI * 2);
    this.lungs.forEach((L, i) => {
      L.group.scale.set(1 + 0.05 * breath, 1 + 0.07 * breath, 1 + 0.06 * breath);
      L.group.position.set(LUNG_C[i][0] + (i ? 0.015 : -0.015) * breath, LUNG_C[i][1] - 0.035 * breath, LUNG_C[i][2]);
    });
    this.lungMat.uniforms.t.value = t; this.lungMat.uniforms.color.value.setRGB(0.95, 0.55, 0.75).multiplyScalar(pulseOn ? 1.0 + 0.6 * breath : 1.3);
    this.bronchMat.uniforms.t.value = t; this.bronchMat.uniforms.beat.value = pulseOn ? breath : 0.5;
    const hb = Math.floor(t / BREATH_T * 2);
    if (hb !== this.lastHalfBreath) { this.lastHalfBreath = hb; if (hb % 2 === 0 && intro >= 1) this.inhale(); }
    // the nervous system: the brain fires each heartbeat and each breath, and the body reports back
    if (this.nerve) {
      const N = this.nerve;
      this.nerveMat.uniforms.t.value = t; this.boneMat.uniforms.t.value = t;
      const bc = Math.floor((t + BEAT_LEAD) / BEAT_T), rc = Math.floor((t + BREATH_LEAD) / BREATH_T);
      if (bc !== N.lastBeatCmd) { N.lastBeatCmd = bc; if (intro >= 0.6) this.signal(this.nervePaths.beat[bc % 2], BEAT_LEAD); }
      if (rc !== N.lastBreathCmd) { N.lastBreathCmd = rc; if (intro >= 0.6) this.nervePaths.breath.forEach(p => this.signal(p, BREATH_LEAD)); }
      if (intro >= 1 && (N.nextSense -= dt) <= 0) { N.nextSense = 0.7 + rand() * 1.1; (rand() < 0.55 ? this.sense() : this.motor()); }
      const arr = N.points.geometry.attributes.position.array;
      N.slots.forEach((p, q) => {
        const o = q * NERVE_TRAIL * 3;
        if (p.alive) { p.x += dt / p.dur; if (p.x >= 1) { p.alive = false; p.done?.(); } }
        if (!p.alive) { for (let k = 0; k < NERVE_TRAIL * 3; k++) arr[o + k] = FAR; return; }
        for (let k = 0; k < NERVE_TRAIL; k++) {
          const x = p.x - k * 0.01;
          if (x < 0) { arr[o + k * 3] = arr[o + k * 3 + 1] = arr[o + k * 3 + 2] = FAR; continue; }
          this.sampleArt(p.path, x, arr, o + k * 3);
        }
      });
      N.points.geometry.attributes.position.needsUpdate = true;
    }
    if (G && G.orphans.length && this.selected < 0) {
      const a = this.nodeGeo.attributes.alpha, v = (0.25 + 0.6 * breath) * intro;
      for (const i of G.orphans) a.array[i] = v; a.needsUpdate = true;
    }
    if (G && this.o2) {
      const O = this.o2, arr = O.points.geometry.attributes.position.array;
      O.slots.forEach((p, s) => {
        const o = s * O2_TRAIL * 3;
        if (p.alive) { p.x += dt / p.dur; if (p.x >= 1) { p.alive = false; this.oxygenate(p.path.note); } }
        if (!p.alive) { for (let k = 0; k < O2_TRAIL * 3; k++) arr[o + k] = FAR; return; }
        for (let k = 0; k < O2_TRAIL; k++) {
          const x = p.x - k * 0.008;
          if (x < 0) { arr[o + k * 3] = arr[o + k * 3 + 1] = arr[o + k * 3 + 2] = FAR; continue; }
          this.sampleArt(p.path, x, arr, o + k * 3);
        }
      });
      O.points.geometry.attributes.position.needsUpdate = true;
    }
    if (G && this.blobs) {
      const B = this.blobs, arr = B.points.geometry.attributes.position.array;
      B.slots.forEach((p, s) => {
        const o = s * BLOB_TRAIL * 3;
        if (p.alive) { p.x += dt / p.dur; if (p.x >= 1) { p.alive = false; this.arrive(p.art.hub); } }
        if (!p.alive) { for (let k = 0; k < BLOB_TRAIL * 3; k++) arr[o + k] = FAR; return; }
        for (let k = 0; k < BLOB_TRAIL; k++) {
          const x = p.x - k * 0.012;
          if (x < 0) { arr[o + k * 3] = arr[o + k * 3 + 1] = arr[o + k * 3 + 2] = FAR; continue; }
          this.sampleArt(p.art, 1 - Math.pow(1 - x, 1.5), arr, o + k * 3); // a strong push out of the heart that eases off
        }
      });
      B.points.geometry.attributes.position.needsUpdate = true;
    }
    if (this.edgeLines && this.selected < 0) this.edgeLines.material.opacity = this.edgeLines.userData.base * intro * intro;
    if (this.camTarget) {
      this.controls.target.lerp(this.camTarget.target, 0.06); this.camera.position.lerp(this.camTarget.pos, 0.06);
      if (this.camera.position.distanceTo(this.camTarget.pos) < 0.005) this.camTarget = null;
    }
    if (G && this.pulse) {
      const P = this.pulse, arr = P.points.geometry.attributes.position.array, f = P.focus;
      // now and then a neuron fires on its own and the thought spreads
      if (intro >= 1 && (P.nextThought -= dt) <= 0) {
        P.nextThought = 0.8 + rand() * 1.6;
        for (let tries = 0; tries < 8; tries++) {
          const i = (rand() * G.n) | 0, nb = G.adjLite[i];
          if (!nb.length || G.big[i]) continue; // big neurons stay calm unless clicked
          G.flash[i] = 1.2;
          for (let k = 0; k < Math.min(4, nb.length); k++) this.spawnSpark(i, nb[(rand() * nb.length) | 0], 1);
          break;
        }
      }
      P.slots.forEach((p, s) => {
        const o = s * TRAIL * 3;
        if (!p.alive || intro < 0.6) { for (let k = 0; k < TRAIL * 3; k++) arr[o + k] = FAR; return; }
        p.t += dt * p.s;
        if (p.t >= 1) {
          if (s < P.PA) { // ambient spark: hop to another synapse (or around the selected neuron)
            p.t = 0; p.s = 0.25 + rand() * 0.55;
            if (f !== null && G.adj[f].length && rand() < 0.6) { p.a = f; p.b = G.adj[f][(rand() * G.adj[f].length) | 0]; curveCtrl(G.pos, p.a, p.b, p.c); p.g = this.linkPace(p.a, p.b); p.s *= p.g; }
            else if (G.shown.length) { p.e = (rand() * G.shown.length) | 0; [p.a, p.b] = G.shown[p.e]; p.c[0] = G.ctrl[p.e * 3]; p.c[1] = G.ctrl[p.e * 3 + 1]; p.c[2] = G.ctrl[p.e * 3 + 2]; p.g = 1; }
          } else { // cascade spark arrived: light the neuron and maybe keep the thought going
            p.alive = false; if (!G.big[p.b]) G.flash[p.b] = Math.max(G.flash[p.b], 1);
            // a note tied to a core function tells the heart about it, now and then
            const cs = G.coreOf[p.b];
            if (cs.length && this.nerve && t - this.nerve.lastCoreSig > 0.6 && rand() < 0.3) { this.nerve.lastCoreSig = t; this.signalCore(p.b, cs[(rand() * cs.length) | 0]); }
            if (p.depth < 4) { const nb = G.adjLite[p.b]; for (let k = 0; k < Math.min(3, nb.length); k++) if (rand() < 0.5) { const j = nb[(rand() * nb.length) | 0]; if (j !== p.a) this.spawnSpark(p.b, j, p.depth + 1); } }
            for (let k = 0; k < TRAIL * 3; k++) arr[o + k] = FAR; return;
          }
        }
        const gap = (s < P.PA ? 0.016 : 0.02) * (p.g || 1);
        for (let k = 0; k < TRAIL; k++) {
          const tt = p.t - k * gap;
          if (tt < 0) { arr[o + k * 3] = arr[o + k * 3 + 1] = arr[o + k * 3 + 2] = FAR; continue; }
          this.linkAt(p.a, p.b, p.c, tt, arr, o + k * 3);
        }
      });
      P.points.geometry.attributes.position.needsUpdate = true;
      // neurons cool down after firing
      let any = false; const decay = Math.exp(-dt * 2.6);
      for (let i = 0; i < G.n; i++) if (G.flash[i] > 0.001) { G.flash[i] *= decay; any = true; }
      if (any) this.nodeGeo.attributes.flash.needsUpdate = true;
      // client sites glow by status: live ones shine, drafts pulse, test sites stay dim
      for (const c of G.clients) {
        if (G.gone.has(c.i)) continue;
        const base = c.status === 'live' ? 0.6 : c.status === 'draft' ? 0.22 + (pulseOn ? 0.22 * Math.sin(t * 2.2 + c.i) : 0.08) : 0.05;
        G.flash[c.i] = Math.max(G.flash[c.i], base);
      }
      if (G.clients.length) this.nodeGeo.attributes.flash.needsUpdate = true;
      // now and then the brain works on a site: a command runs down the arm to it
      if (intro >= 1 && G.clients.length && (this.nextHand -= dt) <= 0) { this.nextHand = 3 + rand() * 4; this.handSignal(G.clients[(rand() * G.clients.length) | 0].i); }
    }
    this.runBlood(dt);
    this.runBorn(t);
    this.daydream(dt, t, intro);
    this.controls.update();
    // eyes follow the viewer with little darting movements, and blink now and then
    if (this.eyes) {
      if ((this.nextSaccade -= dt) <= 0) { this.nextSaccade = 0.8 + rand() * 1.8; this.gazeJitter.set((rand() - 0.5) * 0.6, (rand() - 0.5) * 0.4, 0); }
      if ((this.nextBlink -= dt) <= 0) { this.nextBlink = 3 + rand() * 4; this.blinkT = 0; }
      let lid = 0; if (this.blinkT >= 0) { this.blinkT += dt; lid = Math.sin(Math.min(1, this.blinkT / 0.18) * Math.PI); if (this.blinkT > 0.18) this.blinkT = -1; }
      const look = this.camera.position.clone().add(this.gazeJitter);
      for (const E of this.eyes) {
        this.gazeObj.position.copy(E.grp.position); this.gazeObj.lookAt(look);
        E.grp.quaternion.slerp(this.gazeObj.quaternion, 0.12); E.grp.scale.set(1, 1 - 0.85 * lid, 1);
        E.mat.uniforms.t.value = t; E.mat.uniforms.gain.value = 1 - 0.7 * lid;
      }
      this.opticMat.uniforms.t.value = t; this.ureterMat.uniforms.t.value = t;
      for (const m of [this.circArt, this.circVein]) { m.uniforms.t.value = t; m.uniforms.beat.value = lit; }
      this.kidneyGlow *= Math.exp(-dt * 1.5);
      for (const K of this.kidneys) { K.mat.uniforms.t.value = t; K.mat.uniforms.gain.value = 1 + 1.2 * this.kidneyGlow + (this.tagLock ? 0.5 : 0); }
      this.handMats.forEach((m, k) => { this.handGlow[k] *= Math.exp(-dt * 1.8); m.uniforms.t.value = t; m.uniforms.gain.value = 1.25 + 0.9 * this.handGlow[k]; });
      this.spleen.material.uniforms.t.value = t; this.spleen.material.uniforms.gain.value = 1 + (pulseOn ? 0.3 * Math.sin(t * 1.3) : 0);
      if (G && intro >= 1) {
        if ((this.nextBeam -= dt) <= 0) this.beam();
        if (!this.tagLock && (this.nextFilter -= dt) <= 0) { this.nextFilter = 6; this.filterTag(this.tagIdx + 1, false); }
        if ((this.nextImmune -= dt) <= 0) { this.nextImmune = 1.1 + rand() * 0.8; this.sendImmune(); }
      }
      if (intro >= 1) this.runCirc(dt);
      this.runPool(this.beams, dt, 0.008); this.runPool(this.immune, dt, 0.01);
      // immune cells circle the notes they reached
      const sw = this.swarmPool.points.geometry.attributes.position.array; sw.fill(FAR);
      if (G) this.swarm.forEach((c, k) => {
        c.a += dt * c.sp; const ca = Math.cos(c.a) * c.r, sa = Math.sin(c.a) * c.r;
        sw[k * 3] = G.pos[c.note * 3] + c.u.x * ca + c.v.x * sa; sw[k * 3 + 1] = G.pos[c.note * 3 + 1] + c.u.y * ca + c.v.y * sa; sw[k * 3 + 2] = G.pos[c.note * 3 + 2] + c.u.z * ca + c.v.z * sa;
      });
      this.swarmPool.points.geometry.attributes.position.needsUpdate = true;
      // notes open in tabs glow softly
      if (G?.open) { for (const i of G.open) G.flash[i] = Math.max(G.flash[i], 0.3); this.nodeGeo.attributes.flash.needsUpdate = true; }
    }
    if (G && this.organLbl) {
      const w = this.wrap.clientWidth, h = this.wrap.clientHeight;
      const spots = [[this.organLbl.eye, [0, -0.52, 1.1], this.seen !== undefined], [this.organLbl.kidney, [0, -2.9, -0.45], true], [this.organLbl.spleen, [SPLEEN[0] + 0.12, SPLEEN[1] - 0.3, SPLEEN[2]], true], [this.organLbl.hands, HAND_LBL, true]];
      for (const [el, p, show] of spots) {
        this.v3.set(...p).project(this.camera);
        el.setCssProps({ '--nv-o': String(show && this.v3.z < 1 ? 0.75 : 0), '--nv-x': `${(this.v3.x * .5 + .5) * w}px`, '--nv-y': `${(-this.v3.y * .5 + .5) * h}px` });
      }
    }
    if (G && this.labels) {
      const w = this.wrap.clientWidth, h = this.wrap.clientHeight, placed = [], camD = this.camera.position.distanceTo(this.controls.target);
      for (const { el, i } of this.labels) {
        this.v3.fromArray(G.pos, i * 3).project(this.camera);
        const sx = (this.v3.x * .5 + .5) * w, sy = (-this.v3.y * .5 + .5) * h, hw = el.offsetWidth / 2 + 8;
        const clash = placed.some(([x, y, ww]) => Math.abs(x - sx) < ww + hw && Math.abs(y - sy) < 16);
        const vis = !clash && this.v3.z < 1 && (this.selected < 0 || G.cl.of[i] === G.cl.of[this.selected]);
        if (vis) placed.push([sx, sy, hw]);
        const depth = this.camera.position.distanceTo(new THREE.Vector3().fromArray(G.pos, i * 3));
        el.setCssProps({ '--nv-o': String(vis ? Math.max(0, Math.min(0.9, 0.7 - (depth - camD) * 0.6)) : 0), '--nv-x': `${sx}px`, '--nv-y': `${sy}px` });
      }
    }
    this.composer.render();
  }
}

export default class NeuronBrainPlugin extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    this.addSettingTab(new NeuronBrainSettingTab(this.app, this));
    this.registerView(VIEW, leaf => new NeuronBrainView(leaf, this));
    this.addRibbonIcon('brain-circuit', 'Open neuron brain', () => this.activate());
    this.addCommand({ id: 'open', name: 'Open brain view', callback: () => this.activate() });
  }
  async saveSettings() { await this.saveData(this.settings); }
  async activate() {
    const ws = this.app.workspace;
    let leaf = ws.getLeavesOfType(VIEW)[0];
    if (!leaf) { leaf = ws.getLeaf('tab'); await leaf.setViewState({ type: VIEW, active: true }); }
    ws.revealLeaf(leaf);
  }
}

class NeuronBrainSettingTab extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
  display() {
    const el = this.containerEl, S = this.plugin.settings, save = () => this.plugin.saveSettings();
    el.empty();
    new Setting(el).setName('Pulsing light')
      .setDesc('The heart, blood vessels and lungs glow brighter with every heartbeat and breath, and draft client sites pulse. Turn this off for a steady light. The heart and lungs still move.')
      .addToggle(t => t.setValue(S.pulse).onChange(v => { S.pulse = v; save(); }));
    new Setting(el).setName('Guide folder')
      .setDesc('Where + Guide saves the guides it builds from your notes. Leave empty for the vault root.')
      .addText(t => t.setPlaceholder('Guides').setValue(S.guideFolder).onChange(v => { S.guideFolder = v.trim(); save(); }));
  }
}
