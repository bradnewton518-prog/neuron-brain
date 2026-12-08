// Shaders and helpers for the look of the brain.

export const DOT = `
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float core = smoothstep(0.5, 0.0, d);
  float a = pow(core, 2.2) + 0.35 * pow(core, 0.8);`;

// Ripple: a shockwave of light spreading from rO, rT seconds ago
const RIPPLE = `
  uniform vec3 rO; uniform float rT;
  float ripple(vec3 p, float sharp) {
    float d = distance(p, rO);
    return exp(-pow((d - rT * 1.1) * sharp, 2.0)) * exp(-rT * 1.1);
  }`;

export const shellShader = {
  vertex: `
    attribute float rnd; attribute vec3 nrm; attribute float crease;
    uniform float t; uniform float px; uniform float uIntro;
    varying float vA;
    ${RIPPLE}
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      vec3 n = normalize(normalMatrix * nrm);
      vec3 v = normalize(-mv.xyz);
      float rim = pow(1.0 - abs(dot(n, v)), 2.2);
      float w = ripple(position, 8.0);
      float tw = 0.75 + 0.25 * sin(t * 0.8 + rnd * 40.0);
      float intro = smoothstep(0.0, 1.0, uIntro);
      vA = (0.05 + 0.5 * rim + 0.2 * crease) * tw * intro + w * 0.7;
      gl_PointSize = px * (1.0 + 1.8 * rnd) * (1.0 + 2.0 * w) * (2.4 / -mv.z);
    }`,
  fragment: `
    uniform vec3 color; varying float vA;
    void main() { ${DOT} gl_FragColor = vec4(color * a * vA, 1.0); }`
};

export const nodeShader = {
  vertex: `
    attribute float size; attribute float alpha; attribute vec3 tint; attribute float ph;
    attribute float hub; attribute float flash;
    uniform float t; uniform float px; uniform float uIntro;
    varying float vA; varying vec3 vC; varying float vHub;
    ${RIPPLE}
    void main() {
      float st = fract(ph * 0.1591549);
      float li = clamp(uIntro * 1.7 - st * 0.7, 0.0, 1.0);
      li = 1.0 - pow(1.0 - li, 3.0);
      vec3 p = mix(position * 0.02, position, li);
      float f = flash + ripple(position, 10.0) * 1.3;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      float sz = size * (0.85 + 0.15 * sin(t * 1.3 + ph)) * (1.0 + 1.6 * f) * (hub > 0.5 ? 1.8 : 1.0);
      gl_PointSize = px * sz * smoothstep(0.0, 0.25, li) * (1.6 / -mv.z);
      vA = alpha * (1.0 + f * 1.5);
      vC = mix(tint, vec3(1.0), clamp(f, 0.0, 1.0) * 0.6);
      vHub = hub;
    }`,
  fragment: `
    varying float vA; varying vec3 vC; varying float vHub;
    void main() {
      vec2 c = gl_PointCoord - 0.5;
      float k = vHub > 0.5 ? 1.8 : 1.0;
      float d = length(c) * k;
      float core = smoothstep(0.5, 0.0, d);
      float a = pow(core, 2.2) + 0.35 * pow(core, 0.8);
      if (vHub > 0.5) {
        // four-point star flare on cluster cores
        float sx = exp(-abs(c.y) * 70.0) * smoothstep(0.5, 0.0, abs(c.x));
        float sy = exp(-abs(c.x) * 70.0) * smoothstep(0.5, 0.0, abs(c.y));
        a += (sx + sy) * 0.6;
      }
      if (a < 0.01) discard;
      gl_FragColor = vec4(vC * a * vA * 0.5, 1.0);
    }`
};

export const pulseShader = {
  vertex: `
    attribute float fade; attribute float kind;
    uniform float px; uniform float uSize;
    varying float vF; varying float vK;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      // a bright dot at the head, with a short tail that shrinks fast
      float head = step(0.99, fade);
      gl_PointSize = px * uSize * (kind > 0.5 ? 10.0 : 7.5) * mix(0.25 + 0.4 * fade * fade, 1.0, head) * (1.6 / -mv.z);
      vF = fade; vK = kind;
    }`,
  fragment: `
    uniform vec3 color; uniform vec3 hot;
    varying float vF; varying float vK;
    void main() {
      ${DOT}
      vec3 col = mix(color, hot, vK);
      float head = step(0.99, vF);
      float k = mix(0.3 * vF * vF, 1.5, head) * (vK > 0.5 ? 1.3 : 1.0);
      gl_FragColor = vec4(col * a * k, 1.0);
    }`
};

// The anatomical heart: lit muscle with glowing coronary arteries. The atria squeeze first,
// then the ventricles contract while the aorta swells with the pushed blood.
export const heartShader = {
  vertex: `
    attribute float rnd; attribute vec3 nrm; attribute float crease; attribute vec3 col; attribute float part;
    uniform float t; uniform float px; uniform float uIntro; uniform float sys; uniform float atr; uniform float gain; uniform float pulse;
    varying vec3 vC; varying float vA;
    void main() {
      float amp = part < 0.5 ? -0.075 * sys : (part < 1.5 ? -0.06 * atr : (part < 2.5 ? 0.04 * sys : 0.0));
      vec3 p = position + nrm * amp;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      vec3 n = normalize(normalMatrix * nrm);
      vec3 v = normalize(-mv.xyz);
      float rim = pow(1.0 - abs(dot(n, v)), 2.0);
      float key = max(dot(n, normalize(vec3(0.5, 0.8, 0.5))), 0.0);
      float intro = smoothstep(0.0, 1.0, uIntro);
      float glow = 1.0 + pulse * ((part < 0.5 ? 0.8 * sys : 0.4 * sys) + 0.6 * crease * sys);
      vA = (0.06 + 0.42 * rim + 0.22 * key + 0.55 * crease) * (0.85 + 0.15 * sin(t * 0.7 + rnd * 30.0)) * intro * gain * glow;
      vC = col;
      gl_PointSize = px * (1.0 + 1.4 * rnd) * (1.0 + 0.6 * crease) * (2.4 / -mv.z);
    }`,
  fragment: `
    varying vec3 vC; varying float vA;
    void main() { ${DOT} gl_FragColor = vec4(vC * a * vA, 1.0); }`
};

// Arteries from the heart: blood-red near the heart, turning violet as they reach the brain
export const arteryShader = {
  vertex: `
    attribute float u; attribute float rnd;
    uniform float t; uniform float px; uniform float uIntro; uniform float beat;
    uniform vec3 colA; uniform vec3 colB;
    varying vec3 vC; varying float vA;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      float flow = 0.5 + 0.5 * sin(u * 40.0 - t * 5.0 + rnd * 2.0);
      vA = (0.3 + 0.3 * flow + 0.7 * beat * (1.0 - u)) * smoothstep(0.3, 1.0, uIntro);
      vC = mix(colA, colB, smoothstep(0.3, 1.0, u));
      gl_PointSize = px * (1.2 + 1.6 * rnd) * (2.2 / -mv.z);
    }`,
  fragment: `
    varying vec3 vC; varying float vA;
    void main() { ${DOT} gl_FragColor = vec4(vC * a * vA, 1.0); }`
};

export const dustShader = {
  vertex: `
    attribute float rnd; uniform float t; uniform float px; varying float vA;
    void main() {
      vec3 p = position + 0.04 * vec3(sin(t * 0.21 + rnd * 30.0), sin(t * 0.17 + rnd * 50.0), cos(t * 0.19 + rnd * 70.0));
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = px * (0.8 + 2.2 * rnd * rnd) * (2.0 / -mv.z);
      vA = (0.12 + 0.25 * rnd) * (0.6 + 0.4 * sin(t * (0.5 + rnd) + rnd * 20.0));
    }`,
  fragment: `
    uniform vec3 color; varying float vA;
    void main() { ${DOT} gl_FragColor = vec4(color * a * vA, 1.0); }`
};

// Final pass: soft colour fringe toward the edges, vignette and a little film grain
export const FinishShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uRes: { value: null } },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uRes; varying vec2 vUv;
    void main() {
      vec2 dc = vUv - 0.5;
      vec2 off = dc * dot(dc, dc) * 0.02;
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      float vig = smoothstep(0.85, 0.2, length(dc));
      col *= mix(0.3, 1.0, vig);
      // small-argument hash so the grain stays random instead of forming stripes
      vec2 g = floor(gl_FragCoord.xy) + floor(fract(uTime * 0.37) * 97.0);
      vec3 p3 = fract(vec3(g.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      float n = fract((p3.x + p3.y) * p3.z);
      col += (n - 0.5) * 0.016;
      gl_FragColor = vec4(col, 1.0);
    }`
};
