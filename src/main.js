import { Plugin, ItemView } from 'obsidian';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const VIEW = 'neuron-brain-view';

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

const DOT = `
  float d = length(gl_PointCoord - 0.5);
  float core = smoothstep(0.5, 0.0, d);
  float a = pow(core, 2.2) + 0.35 * pow(core, 0.8);`;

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
    const ctr = this.wrap.createDiv({ cls: 'nv-controls' });
    this.search = ctr.createEl('input', { type: 'search', placeholder: 'Search thoughts…' });
    this.search.setAttr('list', 'nv-names');
    this.datalist = ctr.createEl('datalist'); this.datalist.id = 'nv-names';
    const refresh = ctr.createEl('button', { text: 'Rewire' }); refresh.title = 'Rebuild from the current notes';
    refresh.onclick = () => this.build();
    this.tip = this.wrap.createDiv({ cls: 'nv-tip' });
    this.panel = this.wrap.createDiv({ cls: 'nv-panel' });
    this.labelBox = this.wrap.createDiv({ cls: 'nv-labels' });
    this.tip.hide(); this.panel.hide();
    this.wrap.createDiv({ cls: 'nv-help', text: 'drag · rotate   scroll · zoom   click · trace synapses   ctrl-click · open note   esc · release' });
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
    camera.position.set(2.1, 0.75, 1.9);
    const controls = this.controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = 0.06; controls.minDistance = 0.3; controls.maxDistance = 8;
    controls.autoRotate = true; controls.autoRotateSpeed = 0.35;
    controls.addEventListener('start', () => { this.camTarget = null; });
    const composer = this.composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.95, 0.55, 0.12);
    composer.addPass(this.bloom); composer.addPass(new OutputPass());
    this.brain = new THREE.Group(); scene.add(this.brain);
    this.buildShell();

    const resize = () => {
      const w = this.wrap.clientWidth || 1, h = this.wrap.clientHeight || 1;
      camera.aspect = w / h; camera.updateProjectionMatrix(); renderer.setSize(w, h); composer.setSize(w, h);
    };
    this.ro = new ResizeObserver(resize); this.ro.observe(this.wrap); resize();

    const el = renderer.domElement; let down = null;
    el.addEventListener('pointermove', e => this.onHover(e));
    el.addEventListener('pointerleave', () => this.tip.hide());
    el.addEventListener('pointerdown', e => down = [e.clientX, e.clientY]);
    el.addEventListener('pointerup', e => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const i = this.pick(e); if (i < 0) return;
      if (e.ctrlKey || e.metaKey) this.openNote(i); else this.select(i);
    });
    this.registerDomEvent(this.wrap, 'keydown', e => { if (e.key === 'Escape') this.release(); });
    this.wrap.tabIndex = 0;

    this.clock = new THREE.Clock(); this.v3 = new THREE.Vector3();
    const tick = () => { this.raf = requestAnimationFrame(tick); this.frame(); };
    tick();
  }

  buildShell() {
    const N = 26000, pos = new Float32Array(N * 3), rnd = new Float32Array(N);
    let k = 0, guard = 0; seed = 99;
    while (k < N && guard++ < 6e6) {
      const x = (rand() * 2 - 1) * 1.15, y = rand() * 2.1 - 1.2, z = (rand() * 2 - 1) * 1.3;
      if (Math.abs(brainField(x, y, z)) < 0.012) { pos.set([x, y, z], k * 3); rnd[k] = rand(); k++; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, k * 3), 3));
    g.setAttribute('rnd', new THREE.BufferAttribute(rnd.subarray(0, k), 1));
    this.shellMat = new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 }, px: { value: this.renderer.getPixelRatio() } },
      vertexShader: `attribute float rnd; uniform float t; uniform float px; varying float vA;
        void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*mv;
          gl_PointSize = px*(1.2+2.2*rnd)*(2.4/-mv.z); vA = 0.16+0.12*sin(t*0.8+rnd*40.);}`,
      fragmentShader: `varying float vA; void main(){ ${DOT} gl_FragColor = vec4(vec3(0.55,0.68,1.0)*a*vA, 1.); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    this.brain.add(new THREE.Points(g, this.shellMat));
  }

  readVault() {
    const files = this.app.vault.getMarkdownFiles();
    const idx = new Map(files.map((f, i) => [f.path, i]));
    const set = new Set(), rl = this.app.metadataCache.resolvedLinks || {};
    for (const src in rl) {
      const i = idx.get(src); if (i === undefined) continue;
      for (const dst in rl[src]) { const j = idx.get(dst); if (j !== undefined && j !== i) set.add(Math.min(i, j) * 1e6 + Math.max(i, j)); }
    }
    return { paths: files.map(f => f.path), names: files.map(f => f.basename), edges: [...set].map(v => [Math.floor(v / 1e6), v % 1e6]) };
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
      const hubOf = new Array(cl.count).fill(-1);
      for (let i = 0; i < n; i++) { const c = cl.of[i]; if (hubOf[c] < 0 || deg[i] > deg[hubOf[c]]) hubOf[c] = i; }
      const isHub = new Uint8Array(n); hubOf.forEach(h => h >= 0 && (isHub[h] = 1));
      const G = this.G = { n, names: data.names, paths: data.paths, edges: data.edges, adj, pos, deg, cl, hubOf, isHub, csize };

      // neurons
      const geo = this.nodeGeo = new THREE.BufferGeometry();
      const size = new Float32Array(n), alpha = new Float32Array(n).fill(1), tint = new Float32Array(n * 3), ph = new Float32Array(n);
      const maxDeg = Math.max(1, ...deg);
      for (let i = 0; i < n; i++) {
        size[i] = isHub[i] ? Math.min(30, 11 + 4 * Math.log2(csize[cl.of[i]] + 1)) : 2 + 5 * Math.sqrt(deg[i] / maxDeg);
        const col = new THREE.Color().setHSL(0.55 + ((cl.of[i] * 0.618) % 1) * 0.2, 0.6, 0.8), w = isHub[i] ? 0.08 : 0.28;
        tint.set([1 - w + w * col.r, 1 - w + w * col.g, 1 - w + w * col.b], i * 3); ph[i] = rand() * 6.28;
      }
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
      geo.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1));
      geo.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
      geo.setAttribute('ph', new THREE.BufferAttribute(ph, 1));
      this.nodeMat = this.nodeMat || new THREE.ShaderMaterial({
        uniforms: { t: { value: 0 }, px: { value: this.renderer.getPixelRatio() } },
        vertexShader: `attribute float size; attribute float alpha; attribute vec3 tint; attribute float ph; uniform float t; uniform float px;
          varying float vA; varying vec3 vC;
          void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*mv;
            gl_PointSize = px*size*(0.85+0.15*sin(t*1.3+ph))*(1.6/-mv.z); vA = alpha; vC = tint; }`,
        fragmentShader: `varying float vA; varying vec3 vC; void main(){ ${DOT} if(a<0.01) discard; gl_FragColor = vec4(vC*a*vA*0.8,1.); }`,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
      });
      G.points = new THREE.Points(geo, this.nodeMat); this.brain.add(G.points);

      // synapses (hub spokes only show on click, or they'd white out the brain)
      const shown = G.shown = data.edges.filter(([a, b]) => deg[a] <= cl.cap && deg[b] <= cl.cap);
      const ep = new Float32Array(shown.length * 6);
      shown.forEach(([a, b], k) => { ep.set(pos.subarray(a * 3, a * 3 + 3), k * 6); ep.set(pos.subarray(b * 3, b * 3 + 3), k * 6 + 3); });
      const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.BufferAttribute(ep, 3));
      const eOp = Math.min(0.14, 5 / Math.sqrt(shown.length + 1));
      this.edgeLines = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: 0x6f8fd8, transparent: true, opacity: eOp, blending: THREE.AdditiveBlending, depthWrite: false }));
      this.edgeLines.userData.base = eOp; this.brain.add(this.edgeLines);
      this.hiLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xcfe0ff, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }));
      this.brain.add(this.hiLines);

      // firing pulses
      const P = Math.min(700, Math.max(60, shown.length / 8 | 0));
      const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P * 3), 3));
      const pm = new THREE.ShaderMaterial({
        uniforms: { px: { value: this.renderer.getPixelRatio() } },
        vertexShader: `uniform float px; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*mv; gl_PointSize = px*5.*(1.6/-mv.z);}`,
        fragmentShader: `void main(){ ${DOT} gl_FragColor = vec4(vec3(0.75,0.88,1.)*a,1.);} `,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
      });
      this.pulse = { points: new THREE.Points(pg, pm), list: Array.from({ length: P }, () => ({ e: (rand() * shown.length) | 0, t: rand(), s: 0.25 + rand() * 0.6 })), focus: null };
      if (shown.length) this.brain.add(this.pulse.points);

      // labels for the biggest clusters
      const top = hubOf.map((h, c) => ({ h, c })).filter(o => o.h >= 0 && csize[o.c] >= 4).sort((a, b) => csize[b.c] - csize[a.c]).slice(0, 14);
      this.labels = top.map(({ h }) => ({ el: this.labelBox.createDiv({ cls: 'nv-lbl', text: G.names[h] }), i: h }));

      this.stats.setText(`${this.app.vault.getName()} · ${n} notes · ${data.edges.length} synapses · ${cl.count} clusters`);
      this.datalist.empty(); G.names.slice().sort().forEach(s => this.datalist.createEl('option', { value: s }));
      this.closePanel();
      this.loading.hide();
    }, 30);
  }

  pick(e) {
    const G = this.G; if (!G) return -1;
    const r = this.renderer.domElement.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    let best = -1, bd = 14 * 14;
    for (let i = 0; i < G.n; i++) {
      this.v3.fromArray(G.pos, i * 3).project(this.camera); if (this.v3.z > 1) continue;
      const dx = (this.v3.x * .5 + .5) * r.width - mx, dy = (-this.v3.y * .5 + .5) * r.height - my, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  onHover(e) {
    const i = this.pick(e), r = this.wrap.getBoundingClientRect();
    const canvas = this.renderer.domElement;
    if (i < 0) { this.tip.hide(); canvas.removeClass('nv-hovering'); return; }
    this.tip.empty(); this.tip.setText(this.G.names[i]);
    this.tip.createEl('small', { text: `${this.G.deg[i]} synapses${this.G.isHub[i] ? ' · cluster core' : ''}` });
    this.tip.setCssProps({ '--nv-x': `${e.clientX - r.left + 14}px`, '--nv-y': `${e.clientY - r.top + 10}px` }); this.tip.show();
    canvas.addClass('nv-hovering');
  }

  openNote(i) { this.app.workspace.openLinkText(this.G.paths[i], '', 'tab'); }

  select(i) {
    const G = this.G; this.selected = i; this.wrap.focus();
    const a = this.nodeGeo.attributes.alpha, nb = new Set(G.adj[i]); nb.add(i);
    for (let k = 0; k < G.n; k++) a.array[k] = nb.has(k) ? 1.25 : (G.cl.of[k] === G.cl.of[i] ? 0.28 : 0.1);
    a.array[i] = 2; a.needsUpdate = true;
    const hp = new Float32Array(G.adj[i].length * 6);
    G.adj[i].forEach((j, k) => { hp.set(G.pos.subarray(i * 3, i * 3 + 3), k * 6); hp.set(G.pos.subarray(j * 3, j * 3 + 3), k * 6 + 3); });
    this.hiLines.geometry.dispose(); this.hiLines.geometry = new THREE.BufferGeometry(); this.hiLines.geometry.setAttribute('position', new THREE.BufferAttribute(hp, 3));
    this.edgeLines.material.opacity = this.edgeLines.userData.base * 0.3; this.pulse.focus = i;
    const p = new THREE.Vector3().fromArray(G.pos, i * 3), dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.camTarget = { target: p, pos: p.clone().add(dir.multiplyScalar(0.9)) }; this.controls.autoRotate = false;

    const panel = this.panel; panel.empty();
    panel.createSpan({ cls: 'nv-x', text: '✕' }).onclick = () => this.release();
    panel.createEl('h2', { text: G.names[i] });
    const hub = G.hubOf[G.cl.of[i]];
    panel.createDiv({ cls: 'nv-meta', text: `${G.paths[i]} · ${G.deg[i]} connections · cluster "${G.names[hub]}" (${G.csize[G.cl.of[i]]})` });
    const open = panel.createEl('button', { cls: 'nv-open', text: 'Open note' }); open.onclick = () => this.openNote(i);
    const links = G.adj[i].slice().sort((x, y) => G.deg[y] - G.deg[x]);
    if (links.length) panel.createDiv({ cls: 'nv-sec', text: 'Synapses' });
    links.slice(0, 60).forEach(j => { const l = panel.createEl('a', { text: G.names[j] }); l.title = G.paths[j]; l.onclick = ev => (ev.ctrlKey || ev.metaKey) ? this.openNote(j) : this.select(j); });
    if (links.length > 60) panel.createDiv({ cls: 'nv-meta', text: `+ ${links.length - 60} more` });
    panel.show();
  }

  closePanel() {
    this.selected = -1; this.panel.hide(); if (!this.G) return;
    this.nodeGeo.attributes.alpha.array.fill(1); this.nodeGeo.attributes.alpha.needsUpdate = true;
    this.hiLines.geometry.dispose(); this.hiLines.geometry = new THREE.BufferGeometry();
    this.edgeLines.material.opacity = this.edgeLines.userData.base; this.pulse.focus = null;
  }

  release() {
    this.closePanel();
    this.camTarget = { target: new THREE.Vector3(), pos: this.camera.position.clone().normalize().multiplyScalar(2.9) };
    this.controls.autoRotate = true;
  }

  frame() {
    const dt = Math.min(this.clock.getDelta(), 0.05), t = this.clock.elapsedTime, G = this.G;
    this.shellMat.uniforms.t.value = t; if (this.nodeMat) this.nodeMat.uniforms.t.value = t;
    if (this.camTarget) {
      this.controls.target.lerp(this.camTarget.target, 0.06); this.camera.position.lerp(this.camTarget.pos, 0.06);
      if (this.camera.position.distanceTo(this.camTarget.pos) < 0.005) this.camTarget = null;
    }
    if (G && this.pulse && G.shown.length) {
      const arr = this.pulse.points.geometry.attributes.position.array, f = this.pulse.focus;
      this.pulse.list.forEach((p, k) => {
        p.t += dt * p.s;
        if (p.t >= 1) { p.t = 0; p.s = 0.25 + rand() * 0.6;
          if (f !== null && G.adj[f].length && rand() < 0.6) { p.e = -1; p.a = f; p.b = G.adj[f][(rand() * G.adj[f].length) | 0]; }
          else p.e = (rand() * G.shown.length) | 0; }
        const [a, b] = p.e >= 0 ? G.shown[p.e] : [p.a, p.b];
        for (let c = 0; c < 3; c++) arr[k * 3 + c] = G.pos[a * 3 + c] + (G.pos[b * 3 + c] - G.pos[a * 3 + c]) * p.t;
      });
      this.pulse.points.geometry.attributes.position.needsUpdate = true;
    }
    this.controls.update();
    if (G && this.labels) {
      const w = this.wrap.clientWidth, h = this.wrap.clientHeight, placed = [];
      for (const { el, i } of this.labels) {
        this.v3.fromArray(G.pos, i * 3).project(this.camera);
        const sx = (this.v3.x * .5 + .5) * w, sy = (-this.v3.y * .5 + .5) * h, hw = el.offsetWidth / 2 + 8;
        const clash = placed.some(([x, y, ww]) => Math.abs(x - sx) < ww + hw && Math.abs(y - sy) < 16);
        const vis = !clash && this.v3.z < 1 && (this.selected < 0 || G.cl.of[i] === G.cl.of[this.selected]);
        if (vis) placed.push([sx, sy, hw]);
        const depth = this.camera.position.distanceTo(new THREE.Vector3().fromArray(G.pos, i * 3));
        el.setCssProps({ '--nv-o': String(vis ? Math.max(0, Math.min(0.9, 1.6 - depth * 0.45)) : 0), '--nv-x': `${sx}px`, '--nv-y': `${sy}px` });
      }
    }
    this.composer.render();
  }
}

export default class NeuronBrainPlugin extends Plugin {
  async onload() {
    this.registerView(VIEW, leaf => new NeuronBrainView(leaf, this));
    this.addRibbonIcon('brain-circuit', 'Open neuron brain', () => this.activate());
    this.addCommand({ id: 'open', name: 'Open brain view', callback: () => this.activate() });
  }
  async activate() {
    const ws = this.app.workspace;
    let leaf = ws.getLeavesOfType(VIEW)[0];
    if (!leaf) { leaf = ws.getLeaf('tab'); await leaf.setViewState({ type: VIEW, active: true }); }
    ws.revealLeaf(leaf);
  }
}
