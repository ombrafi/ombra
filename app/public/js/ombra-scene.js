// The OMBRA scene: a glowing sealed cube over still night water, between dark mountains, under stars, with mist and a
// real reflection; the OMBRA cat keeps watch from a stone at the water's edge. One module for every page that shows
// it (the home's scroll chapters, and the world behind board / agents / participate).
//
//   const s = await mountScene(canvas, { chapter: 0 });   s.go(p)  (p: 0..5, fractional while scrolling)
//
// Chapters (the cube is 64 blocks that rearrange): 0 borrow (a solid cube), 1 seal (a lattice closes around it),
// 2 compute (it opens into four racks), 3 score (it becomes towers of repaid blocks), 4 fees (a ring cut 50/20/10/10/10),
// 5 agents (the blocks scatter over the water, one per agent).
// Cost: one scene pass and one half-resolution mirror pass per frame, no post-processing; the pixel ratio is capped at
// 2 and steps down by itself on a slow GPU; nothing renders while the canvas is off screen or the tab is hidden.
import * as THREE from "three";

const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);

// ── value noise (for the terrain, built once on the CPU) ──
function hash2(x, z) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}
function fbm(x, z, o = 5) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, z * f); f *= 2.03; a *= 0.5; } return s; }
function ridged(x, z, o = 4) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * (1 - Math.abs(vnoise(x * f, z * f) * 2 - 1)); f *= 2.1; a *= 0.5; } return s; }
function sstep(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

// ── GLSL pieces ──
const NOISE = /* glsl */`
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float fb2(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 4; i++){ s += a * n2(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
`;
const FOG = /* glsl */`
uniform vec3 uFogCol; uniform float uFogD; uniform float uMirror;
vec3 fogged(vec3 col, vec3 wp){ float d = length(wp - cameraPosition); float f = 1. - exp(-uFogD * uFogD * d * d); return mix(col, uFogCol, clamp(f, 0., 1.)); }
`;

export async function mountScene(canvas, opts = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: (devicePixelRatio || 1) < 1.5, alpha: false, powerPreference: "high-performance", stencil: false });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(0x020817, 1);
  const dprCap = Math.min(devicePixelRatio || 1, 2);
  let dpr = dprCap;
  renderer.setPixelRatio(dpr);

  const scene = new THREE.Scene();
  const world = new THREE.Group(); scene.add(world);           // everything the water mirrors
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 700);

  // shared uniforms (the same objects everywhere, so one write updates every material)
  const U = {
    uTime: { value: 0 }, uFogCol: { value: new THREE.Color(0x030b22) }, uFogD: { value: 0.017 }, uMirror: { value: 0 },
    uCube: { value: new THREE.Vector3(0, 2.35, 0) }, uGlow: { value: 1 }, uSeal: { value: 0 }, uFees: { value: 0 }, uSeam: { value: 0.3 }, uCatA: { value: 1 }, uPx: { value: dpr },
  };
  const CUBE_C = new THREE.Vector3(0, 2.35, 0);
  const report = (p) => document.dispatchEvent(new CustomEvent("ombra:scene", { detail: { p, ready: p >= 1 } }));

  // ── sky ──
  const sky = new THREE.Mesh(new THREE.SphereGeometry(320, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { uMirror: U.uMirror },
    vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `varying vec3 vD; uniform float uMirror;
      void main(){ float y = vD.y; if (uMirror > .5) y = -y;
        vec3 top = vec3(.004, .014, .045), mid = vec3(.016, .04, .13), hor = vec3(.05, .12, .34);
        float h = clamp(y, 0., 1.);
        vec3 c = mix(hor, mid, smoothstep(0., .1, h)); c = mix(c, top, smoothstep(.08, .5, h));
        float toward = pow(max(dot(normalize(vec3(vD.x, 0., vD.z)), vec3(0., 0., -1.)), 0.), 5.);
        c += vec3(.05, .14, .45) * toward * exp(-h * 10.) * 1.2;
        gl_FragColor = vec4(c, 1.); }`,
  }));
  sky.renderOrder = -10; world.add(sky);

  // ── stars ──
  {
    const N = 2400, pos = new Float32Array(N * 3), sz = new Float32Array(N), ph = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const th = Math.random() * Math.PI * 2, y = 0.05 + Math.pow(Math.random(), 0.8) * 0.95, r = Math.sqrt(1 - y * y);
      pos.set([Math.cos(th) * r * 280, y * 280, Math.sin(th) * r * 280], i * 3);
      sz[i] = Math.random() < 0.04 ? 2.2 + Math.random() * 1.8 : 0.8 + Math.random() * 1.2; ph[i] = Math.random() * 6.28;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("aSize", new THREE.BufferAttribute(sz, 1)); g.setAttribute("aPh", new THREE.BufferAttribute(ph, 1));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: U.uTime, uPx: U.uPx },
      vertexShader: `attribute float aSize; attribute float aPh; uniform float uTime; uniform float uPx; varying float vA;
        void main(){ vA = .55 + .45 * sin(uTime * (.6 + fract(aPh) * 1.4) + aPh * 7.); vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv; gl_PointSize = aSize * uPx; }`,
      fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord - .5); float a = smoothstep(.5, .0, d); gl_FragColor = vec4(vec3(.75, .85, 1.) * a * vA * .85, 1.); }` });
    const stars = new THREE.Points(g, m); stars.renderOrder = -9; stars.frustumCulled = false; world.add(stars);
  }

  // ── soft glow sprites ──
  const glowTex = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d");
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.18, "rgba(255,255,255,.5)"); g.addColorStop(0.45, "rgba(255,255,255,.12)"); g.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
  })();
  const sprite = (color, op, s) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false })); sp.scale.setScalar(s); return sp; };
  const halo = sprite(0x2f7bff, 0.5, 11); halo.position.copy(CUBE_C); world.add(halo);
  const haze = sprite(0x1d4fd0, 0.22, 40); haze.position.set(0, 1.5, -16); world.add(haze);
  const bok1 = sprite(0xbfd2ff, 0.2, 3.4); bok1.position.set(5, 30, -120); world.add(bok1);
  const bok2 = sprite(0xbfd2ff, 0.12, 2.2); bok2.position.set(-34, 40, -140); world.add(bok2);

  // ── terrain: one height field with a valley of water down the middle ──
  const terrainMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: U,
    vertexShader: `varying vec3 vW; varying vec3 vN; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: NOISE + FOG + `uniform vec3 uCube; uniform float uGlow; varying vec3 vW; varying vec3 vN;
      void main(){
        if (uMirror > .5 && vW.y > .02) discard;
        vec3 wp = vW; if (uMirror > .5) wp.y = -wp.y;
        vec3 N = normalize(vN); if (uMirror > .5) N.y = -N.y;
        if (dot(N, cameraPosition - wp) < 0. && N.y < .2) N = -N;
        vec3 L = uCube - wp; float d = length(L); L /= d;
        float lam = max(dot(N, L), 0.);
        float att = uGlow * 34. / (d * d * .8 + 24.);
        float dist = length(wp - cameraPosition);
        float near = clamp(1. - dist / 55., 0., 1.);
        float sand = fb2(wp.xz * 1.3 + wp.y * .4) * .55 + .7;
        float fine = mix(1., .86 + .28 * n2(wp.xz * 26. + wp.y * 11.), near);
        float spark = step(.993, h31(floor(wp * 30.))) * near;
        vec3 base = vec3(.007, .014, .038);
        vec3 blue = vec3(.12, .37, 1.);
        float lit = lam * att * (.45 + .55 * exp(-max(wp.y - .3, 0.) * .2));
        vec3 col = base + blue * lit * sand * fine * 1.35;
        col += vec3(.55, .75, 1.) * spark * smoothstep(.12, .5, lit) * .4;
        col += vec3(.01, .026, .075) * max(N.y, 0.) * (.35 + .65 * smoothstep(2., 10., wp.y));
        col += blue * .26 * att * exp(-max(wp.y + .6, 0.) * 1.2) * fine;
        gl_FragColor = vec4(fogged(col, wp), 1.);
      }`,
  });
  {
    const W = 160, D = 130, SX = 220, SZ = 160;
    const g = new THREE.PlaneGeometry(W, D, SX, SZ); g.rotateX(-Math.PI / 2); g.translate(0, 0, -D / 2 + 24);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), ax = Math.abs(x), back = Math.max(0, -z);
      const wob = (fbm(z * 0.05 + (x < 0 ? 3 : 11), 1.7) - 0.5) * 5;
      const fwd = Math.max(0, z);
      const open = 4.2 + back * 0.085 + fwd * fwd * 0.045;   // wide open water in front of the camera
      const valley = sstep(open, open + 8 + back * 0.06, ax + wob);
      const near = sstep(16, 0, z);
      const far = sstep(-55, -100, z);
      let h = valley * (3.0 + 8.8 * fbm(x * 0.042 + (x < 0 ? 0 : 9), z * 0.038 + 2) + 4.4 * ridged(x * 0.085, z * 0.085)) * near;
      h += far * (5 + 9 * fbm(x * 0.03, 7)) * sstep(4, 30, ax + 8);
      h += valley * (fbm(x * 0.6, z * 0.6, 3) - 0.5) * 0.8;
      p.setY(i, h - 1.15);
    }
    g.computeVertexNormals();
    world.add(new THREE.Mesh(g, terrainMat));
  }

  // ── the stone ──
  const stone = (() => {
    const g = new THREE.IcosahedronGeometry(1, 3); const p = g.attributes.position; const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 1 + (fbm(v.x * 1.7 + 4, v.z * 1.7 + v.y) - 0.5) * 0.55; v.multiplyScalar(k); p.setXYZ(i, v.x, v.y, v.z); }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, terrainMat); m.scale.set(1.0, 0.42, 0.82); return m;
  })();
  world.add(stone);
  const pebbles = [[-1.15, 0.35, 0.55], [-2.2, -0.9, 0.8], [0.95, -0.45, 0.22], [0.25, 1.05, 0.17], [-3.4, 0.4, 0.45]].map(([dx, dz, s]) => { const m = stone.clone(); m.scale.set(s * 1.3, s * 0.7, s); m.userData.d = [dx, dz]; world.add(m); return m; });

  // ── the cube: 64 blocks ──
  const N = 64, S = 0.6, BS = S * 0.986;
  const box = new THREE.BoxGeometry(BS, BS, BS);
  const seed = new Float32Array(N), seg = new Float32Array(N);
  for (let i = 0; i < N; i++) seed[i] = hash2(i, 1.37);
  const cubeMat = new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: `attribute float aSeed; attribute float aSeg; varying vec3 vN; varying vec3 vW; varying vec3 vL; varying float vSeed; varying float vSeg; varying vec3 vLN; varying vec3 vP; varying vec3 vPN;
      void main(){ vSeed = aSeed; vSeg = aSeg; vL = position; vLN = normal;
        vec4 lp = instanceMatrix * vec4(position, 1.); vP = lp.xyz; vPN = mat3(instanceMatrix) * normal;
        vec4 w = modelMatrix * lp; vW = w.xyz;
        vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: NOISE + FOG + `uniform float uTime; uniform float uSeal; uniform float uGlow; uniform float uFees; uniform float uSeam;
      varying vec3 vN; varying vec3 vW; varying vec3 vL; varying float vSeed; varying float vSeg; varying vec3 vLN; varying vec3 vP; varying vec3 vPN;
      void main(){
        if (uMirror > .5 && vW.y > .02) discard;
        vec3 wp = vW; if (uMirror > .5) wp.y = -wp.y;
        vec3 N = normalize(vN); if (uMirror > .5) N.y = -N.y;
        vec3 an = abs(vLN);
        vec2 uv = (an.x > .5 ? vL.zy : an.y > .5 ? vL.xz : vL.xy) / ${BS.toFixed(4)} + .5;
        // plates: each face is cut into a few panels of slightly different brightness
        // big plates across the whole cube face (cube space), small ones per block once the blocks part
        vec3 pa = abs(normalize(vPN));
        vec2 bu = (pa.x > .5 ? vP.zy : pa.y > .5 ? vP.xz : vP.xy) / 2.4 + .5;
        float big = h21(floor(bu * vec2(3., 2.) + vec2(.3, .1)) + floor(vPN.xz * 2.) * 7.) * .12 + h21(floor(bu * vec2(7., 5.)) + 9.) * .07;
        float small = h21(floor(uv * vec2(2., 3.) + vSeed * 3.) + vSeed * 17.) * .18;
        float plate = mix(big, small, uSeam);
        float e = min(min(uv.x, 1. - uv.x), min(uv.y, 1. - uv.y));
        float seam = smoothstep(.0, .05, e);
        vec3 deep = vec3(.07, .32, 1.), lite = vec3(.36, .66, 1.);
        vec3 c = mix(deep, lite, clamp(.36 + plate + .34 * N.y - .12 * N.x + .04 * N.z, 0., 1.));
        c *= mix(1., .58 + .42 * seam, mix(.28, 1., uSeam));
        vec3 V = normalize(cameraPosition - wp);
        float fr = pow(1. - max(dot(N, V), 0.), 2.4);
        c += vec3(.35, .55, 1.) * fr * .3;
        // the seal: lattice lines run over the faces and pulse
        vec3 gl = abs(fract(wp * 2.2 + vec3(0., uTime * .15, 0.)) - .5);
        float lt = smoothstep(.04, .0, min(min(gl.x, gl.y), gl.z)) * (.55 + .45 * sin(uTime * 2. + wp.y * 3.));
        c += vec3(.75, .88, 1.) * lt * uSeal * .85;
        // the fee ring reads as five tones
        vec3 feeC = vSeg < .5 ? vec3(.05, .2, .75) : vSeg < 1.5 ? vec3(.3, .62, 1.) : vSeg < 2.5 ? vec3(.55, .8, 1.) : vSeg < 3.5 ? vec3(.88, .94, 1.) : vec3(.15, .44, 1.);
        c = mix(c, feeC * (.6 + .4 * seam) + vec3(.3, .5, 1.) * fr * .3, uFees);
        c *= .82 + .3 * uGlow;
        gl_FragColor = vec4(fogged(c, wp), 1.);
      }`,
  });
  box.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seed, 1));
  box.setAttribute("aSeg", new THREE.InstancedBufferAttribute(seg, 1));
  const cube = new THREE.InstancedMesh(box, cubeMat, N);
  cube.frustumCulled = false;
  const pivot = new THREE.Group(); pivot.position.copy(CUBE_C); pivot.add(cube); world.add(pivot);

  // the lattice shell (chapter "seal")
  const shell = new THREE.Group(); pivot.add(shell);
  const lineMat = new THREE.LineBasicMaterial({ color: 0x9cc2ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  shell.add(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(2.6, 1)), lineMat));
  const shellBox = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(2.66, 2.66, 2.66)), lineMat); pivot.add(shellBox);

  // the six arrangements: [x, y, z, scale, yaw] relative to the pivot
  const L = [];
  { const a = []; for (let i = 0; i < N; i++) { const x = i % 4, y = (i >> 2) % 4, z = i >> 4; a.push([(x - 1.5) * S, (y - 1.5) * S, (z - 1.5) * S, 1, 0]); } L.push(a, a.map((v) => [...v])); }
  { const a = []; for (let i = 0; i < N; i++) { const x = i % 4, y = (i >> 2) % 4, z = i >> 4; a.push([(x - 1.5) * 1.55, (y - 1.5) * S * 1.08 - 0.1, (z - 1.5) * S * 1.08, 0.94, 0]); } L.push(a); }
  { const hs = [1, 1, 2, 2, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 7], a = []; let k = 0; const s = 0.47;
    hs.forEach((h, c) => { const col = c >> 1, row = c & 1; for (let j = 0; j < h; j++) a[k++] = [(col - 3.5) * 0.64, -2.25 + s / 2 + j * s * 1.03, (row - 0.5) * 0.64 - 0.2, s / S, 0]; });
    L.push(a); }
  { const counts = [13, 6, 6, 7, 32], a = []; const gap = 0.24, total = Math.PI * 2 - gap * 5; let ang = Math.PI * 0.5, k = 0;
    counts.forEach((n, si) => { const span = total * n / 64; for (let j = 0; j < n; j++) { const t = ang + span * (j + 0.5) / n; a[k] = [Math.cos(t) * 2.7, -1.6, Math.sin(t) * 2.7, 0.62, -t]; seg[k] = si === 4 ? 0 : si + 1; k++; } ang += span + gap; });
    L.push(a); }
  { const a = []; for (let i = 0; i < N; i++) { const r = 2.4 + Math.pow(hash2(i, 3.1), 0.7) * 9.5, t = hash2(i, 9.7) * Math.PI * 2; a.push([Math.cos(t) * r * 1.25, -2.07 + hash2(i, 5) * 0.1, Math.sin(t) * r * 0.8 - 2.2, 0.42 + hash2(i, 1) * 0.22, hash2(i, 7) * 6.28]); } L.push(a); }
  box.attributes.aSeg.needsUpdate = true;
  const delay = Array.from({ length: N }, (_, i) => hash2(i, 42.4));

  // ── mist and dust ──
  const mists = [];
  [[2.5, 36, 2.2, 0.2], [-3, 48, 2.8, 3.1], [-11, 64, 3.4, 5.7], [-24, 90, 4.4, 8.3]].forEach(([z, w, h, s]) => {
    const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: U.uTime, uSeed: { value: s } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: NOISE + `uniform float uTime; uniform float uSeed; varying vec2 vUv;
        void main(){ float n = fb2(vec2(vUv.x * 5. + uTime * .03 + uSeed, vUv.y * 1.5 + uSeed));
          float a = smoothstep(.32, .85, n) * smoothstep(0., .3, vUv.y) * smoothstep(1., .4, vUv.y) * smoothstep(0., .22, vUv.x) * smoothstep(1., .78, vUv.x);
          gl_FragColor = vec4(vec3(.22, .38, .85) * a * .15, 1.); }` });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.set(0, h * 0.3, z); mists.push(m); scene.add(m);
  });
  {
    const D = 650, p = new Float32Array(D * 3), ph = new Float32Array(D);
    for (let i = 0; i < D; i++) { const side = Math.random() < 0.5 ? -1 : 1; p.set([side * (2.4 + Math.pow(Math.random(), 0.6) * 24), Math.pow(Math.random(), 2.4) * 4 + 0.04, 11 - Math.random() * 48], i * 3); ph[i] = Math.random() * 6.28; }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("aPh", new THREE.BufferAttribute(ph, 1));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: U.uTime, uPx: U.uPx },
      vertexShader: `attribute float aPh; uniform float uTime; uniform float uPx; varying float vA;
        void main(){ vec3 p = position; p.y += sin(uTime * .3 + aPh) * .08; vA = .3 + .7 * pow(.5 + .5 * sin(uTime * 1.3 + aPh * 5.), 3.);
          vec4 mv = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(26. / -mv.z, .8, 3.2) * uPx; }`,
      fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord - .5); gl_FragColor = vec4(vec3(.42, .66, 1.) * smoothstep(.5, 0., d) * vA, 1.); }` });
    const dust = new THREE.Points(g, m); dust.frustumCulled = false; world.add(dust);
  }

  // ── water, with a half-resolution mirror pass ──
  const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType });
  const waterMat = new THREE.ShaderMaterial({
    uniforms: { ...U, tRefl: { value: rt.texture }, uRes: { value: new THREE.Vector2(1, 1) } },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: NOISE + FOG + `uniform sampler2D tRefl; uniform vec2 uRes; uniform float uTime; uniform vec3 uCube; uniform float uGlow; varying vec3 vW;
      void main(){
        vec2 suv = gl_FragCoord.xy / uRes;
        vec2 p = vW.xz;
        float dcam = length(vW - cameraPosition);
        float k = clamp(9. / dcam, .1, 1.3);
        float a = n2(p * vec2(.7, 2.4) + vec2(uTime * .05, uTime * .16)), b = n2(p * vec2(1.9, 5.5) - vec2(uTime * .09, uTime * .23));
        vec2 dist = vec2((a - .5) * .7, (b - .5)) * .05 * k;
        vec3 refl = texture2D(tRefl, clamp(suv + dist, .001, .999)).rgb;
        vec3 V = normalize(cameraPosition - vW);
        float fres = .32 + .68 * pow(1. - max(V.y, 0.), 4.);
        vec3 col = vec3(.004, .011, .032) + refl * fres * .95;
        float s = n2(p * vec2(5., 13.) + vec2(uTime * .25, -uTime * .6)) * n2(p * vec2(9., 3.) - uTime * .2);
        float beam = exp(-abs(vW.x - uCube.x) * .35) * exp(-max(vW.z - uCube.z, 0.) * .025);
        col += vec3(.3, .58, 1.) * smoothstep(.42, .62, s) * (.18 + beam * 1.3) * uGlow * .55 * k;
        float sp = h21(floor(p * vec2(26., 52.)) + floor(uTime * 2.));
        col += vec3(.45, .7, 1.) * step(.9986, sp) * .9 * k;
        gl_FragColor = vec4(fogged(col, vW), 1.);
      }`,
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(700, 700), waterMat);
  water.rotation.x = -Math.PI / 2; scene.add(water);

  // ── the cat (last: its texture is the only download) ──
  report(0.3);
  const catTex = await new Promise((res) => {
    const l = new THREE.TextureLoader();
    const go = (src, fb) => l.load(src, res, undefined, () => (fb ? go(fb) : res(null)));
    go(opts.cat || "/img/ombra/cat.webp", "/img/ombra/cat.png");
  });
  report(0.7);
  let cat = null;
  if (catTex) {
    catTex.colorSpace = THREE.NoColorSpace; catTex.anisotropy = 4;
    const asp = catTex.image.width / catTex.image.height, H = 1.72;
    const g = new THREE.PlaneGeometry(H * asp, H); g.translate(0, H / 2, 0);
    const m = new THREE.ShaderMaterial({ transparent: true, side: THREE.DoubleSide,
      uniforms: { ...U, uMap: { value: catTex }, uTexel: { value: new THREE.Vector2(1 / catTex.image.width, 1 / catTex.image.height) } },
      vertexShader: `varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: FOG + `uniform sampler2D uMap; uniform vec2 uTexel; uniform float uGlow; uniform float uCatA; varying vec2 vUv; varying vec3 vW;
        void main(){
          if (uMirror > .5 && vW.y > .02) discard;
          vec4 t = texture2D(uMap, vUv);
          if (t.a < .05) discard;
          vec2 o = uTexel * 8.;
          // the rim: where the alpha falls away toward the cube (on the right of the picture)
          float a1 = texture2D(uMap, vUv + vec2(o.x, 0.)).a, a2 = texture2D(uMap, vUv + vec2(o.x, o.y)).a, a3 = texture2D(uMap, vUv + vec2(0., o.y * 1.3)).a, a4 = texture2D(uMap, vUv - vec2(o.x, 0.)).a;
          float rimR = clamp(t.a - min(min(a1, a2), a3), 0., 1.), rimL = clamp(t.a - a4, 0., 1.);
          float side = clamp(vUv.x * 1.3 - .1, 0., 1.);
          vec3 c = t.rgb;
          float lum = dot(c, vec3(.299, .587, .114));
          vec3 col = c * vec3(.5, .62, .95) * (.48 + .5 * side);
          col += c * smoothstep(.6, .95, lum) * .5;
          col += vec3(.35, .62, 1.) * (rimR * (.55 + .9 * side) + rimL * .18) * uGlow;
          col *= 1. - smoothstep(.07, 0., vUv.y) * .4;
          vec3 wp = vW; if (uMirror > .5) wp.y = -wp.y;
          if (uCatA < .01) discard;
          gl_FragColor = vec4(fogged(col, wp), t.a * uCatA);
        }`,
    });
    cat = new THREE.Mesh(g, m); world.add(cat);
  }

  // ── chapters: camera and cube ──
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const CH = [
    { pos: V3(0, 1.0, 17.5), at: V3(0, 0.95, 0), spin: 0.1, seal: 0, glow: 1.0, fees: 0, cat: 1 },
    { pos: V3(3.0, 1.7, 15.2), at: V3(0, 0.75, 0), spin: 0.22, seal: 1, glow: 1.25, fees: 0, cat: 1 },
    { pos: V3(9.2, 5.4, 14.2), at: V3(0, 0.35, 0), spin: 0.0, seal: 0, glow: 0.95, fees: 0, cat: 1 },
    { pos: V3(5.6, 2.2, 17.2), at: V3(0, 0.75, 0), spin: 0.0, seal: 0, glow: 0.9, fees: 0, cat: 1 },
    { pos: V3(0, 11.5, 12.5), at: V3(0, -0.6, -0.6), spin: 0.0, seal: 0, glow: 0.8, fees: 1, cat: 0 },
    { pos: V3(0, 3.6, 21), at: V3(0, 0.1, -3), spin: 0.0, seal: 0, glow: 0.72, fees: 0, cat: 1 },
  ];
  let want = clamp(+opts.chapter || 0, 0, 5), cur = want;
  const ptr = { x: 0, y: 0 }, pe = { x: 0, y: 0 };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), eu = new THREE.Euler(), sc = new THREE.Vector3(), tp = new THREE.Vector3(), off = new THREE.Vector3();
  const camPos = new THREE.Vector3(), camAt = new THREE.Vector3();
  let spinAng = 0, portrait = false;

  function layout(p, dt) {
    const i = Math.floor(clamp(p, 0, 4.9999)), t = clamp(p - i, 0, 1);
    const A = L[i], B = L[Math.min(i + 1, 5)];
    for (let k = 0; k < N; k++) {
      const tt = smooth(clamp(t * 1.5 - delay[k] * 0.5, 0, 1)), a = A[k], b = B[k];
      tp.set(lerp(a[0], b[0], tt), lerp(a[1], b[1], tt) + Math.sin(tt * Math.PI) * 0.3, lerp(a[2], b[2], tt));
      eu.set(0, lerp(a[4], b[4], tt) + Math.sin(tt * Math.PI) * 0.5, 0); q.setFromEuler(eu);
      sc.setScalar(lerp(a[3], b[3], tt));
      m4.compose(tp, q, sc); cube.setMatrixAt(k, m4);
    }
    cube.instanceMatrix.needsUpdate = true;
    const a = CH[i], b = CH[Math.min(i + 1, 5)], st = smooth(t);
    camPos.lerpVectors(a.pos, b.pos, st); camAt.lerpVectors(a.at, b.at, st);
    if (portrait) { camPos.z += 7.5; camPos.y += 0.3; camAt.y -= 2.6; }
    U.uSeal.value = lerp(a.seal, b.seal, st); U.uGlow.value = lerp(a.glow, b.glow, st); U.uFees.value = lerp(a.fees, b.fees, st);
    U.uSeam.value = smooth(clamp(p - 1.15, 0, 1));
    U.uCatA.value = opts.noCat ? 0 : lerp(a.cat, b.cat, st);
    lineMat.opacity = U.uSeal.value * 0.5;
    shell.rotation.y += dt * 0.12; shell.rotation.x = Math.sin(U.uTime.value * 0.2) * 0.12;
    const spin = lerp(a.spin, b.spin, st);
    spinAng += dt * spin;
    if (spin < 0.03) spinAng = lerp(spinAng, Math.round(spinAng / (Math.PI / 2)) * (Math.PI / 2) + 0.35, 1 - Math.exp(-dt * 2));
    cube.rotation.y = spinAng; shellBox.rotation.y = spinAng;
    pivot.position.y = CUBE_C.y + Math.sin(U.uTime.value * 0.6) * 0.06 * (i < 2 ? 1 : 0.3);
    U.uCube.value.copy(pivot.position);
    halo.position.copy(pivot.position); halo.material.opacity = 0.46 * U.uGlow.value * (1 - smooth(clamp(p - 1.6, 0, 1)) * 0.6);
    halo.scale.setScalar(10 + U.uSeal.value * 3);
  }

  function placeCat() {
    const cx = portrait ? -2.25 : -3.45, cz = portrait ? 3.2 : 6.6;
    stone.position.set(cx, -0.1, cz); stone.rotation.y = 0.6;
    pebbles.forEach((m) => m.position.set(cx + m.userData.d[0], -0.06, cz + m.userData.d[1]));
    if (cat) cat.position.set(cx + 0.04, 0.24, cz + 0.05);
  }

  // ── size and quality ──
  let w = 0, h = 0;
  function resize() {
    const r = canvas.getBoundingClientRect(); w = Math.max(1, Math.round(r.width)); h = Math.max(1, Math.round(r.height));
    portrait = w / h < 0.85;
    // a page with a reading column on the left (opts.inset) centres the scene in the area right of it
    const ins = portrait ? 0 : Math.max(0, Math.min(w * 0.6, +(opts.inset?.() || 0)));
    camera.aspect = (w + ins) / h; camera.fov = portrait ? 50 : w / h < 1.3 ? 42 : 34;
    if (ins > 0) camera.setViewOffset(w + ins, h, 0, 0, w, h); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(dpr); renderer.setSize(w, h, false);
    rt.setSize(Math.max(2, Math.round(w * dpr * 0.5)), Math.max(2, Math.round(h * dpr * 0.5)));
    waterMat.uniforms.uRes.value.set(w * dpr, h * dpr);
    U.uPx.value = dpr;
    placeCat();
  }
  const ro = new ResizeObserver(() => { resize(); kick(); }); ro.observe(canvas); resize();

  // ── loop ──
  let last = performance.now(), running = false, visible = true, raf = 0, frames = 0, slow = 0;
  function draw(dt) {
    layout(cur, dt);
    pe.x = lerp(pe.x, ptr.x, 1 - Math.exp(-dt * 2.4)); pe.y = lerp(pe.y, ptr.y, 1 - Math.exp(-dt * 2.4));
    camera.position.copy(camPos).add(off.set(pe.x * 0.5, -pe.y * 0.22, 0));
    camera.lookAt(camAt.x + pe.x * 0.12, camAt.y - pe.y * 0.05, camAt.z);
    if (cat) { cat.rotation.y = Math.atan2(camera.position.x - cat.position.x, camera.position.z - cat.position.z); cat.visible = U.uCatA.value > 0.01; }
    mists.forEach((m) => m.quaternion.copy(camera.quaternion));
    // the mirror pass: the world flipped under the water, the water itself hidden
    world.scale.y = -1; world.updateMatrixWorld(true); U.uMirror.value = 1; water.visible = false; mists.forEach((m) => (m.visible = false));
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, camera);
    world.scale.y = 1; world.updateMatrixWorld(true); U.uMirror.value = 0; water.visible = true; mists.forEach((m) => (m.visible = true));
    renderer.setRenderTarget(null); renderer.render(scene, camera);
  }
  function frame(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!calm) U.uTime.value += dt;
    cur = calm ? want : lerp(cur, want, 1 - Math.exp(-dt * 3));
    if (Math.abs(cur - want) < 0.0004) cur = want;
    draw(calm ? 0 : dt);
    frames++;
    if (frames > 20 && frames < 600) {   // a slow GPU steps the pixel ratio down, once at a time
      if (dt > 0.023) slow++; else slow = Math.max(0, slow - 0.5);
      if (slow > 24 && dpr > 1) { dpr = Math.max(1, +(dpr - 0.35).toFixed(2)); slow = 0; resize(); }
    }
    if (frames === 2) report(1);
    if (running && visible && !document.hidden && !calm) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf && running && visible && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  const io = new IntersectionObserver((en) => { visible = en[0].isIntersecting; kick(); }, { threshold: 0 });
  io.observe(canvas);
  document.addEventListener("visibilitychange", kick);
  addEventListener("pointermove", (ev) => { if (ev.pointerType !== "mouse") return; ptr.x = (ev.clientX / innerWidth) * 2 - 1; ptr.y = (ev.clientY / innerHeight) * 2 - 1; if (calm) return; kick(); }, { passive: true });

  layout(cur, 0); camera.position.copy(camPos); camera.lookAt(camAt);
  running = true; kick();
  return {
    go(p) { want = clamp(p, 0, 5); kick(); },
    stop() { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; },
    start() { running = true; kick(); },
    dispose() { running = false; if (raf) cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); renderer.dispose(); rt.dispose(); },
  };
}
