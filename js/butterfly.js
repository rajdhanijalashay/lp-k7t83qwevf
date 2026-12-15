import * as THREE from 'three';
import { clamp, rng, retry } from './config.js';

// A monarch in its own units: 1 unit = 4.7 cm at life size (a forewing is 1.06 units).
// Body frame: +x head, +y back (dorsal), +z its right side.
const LIGHT = /* glsl */`
uniform vec3 uL, uLc, uSkyC, uGrdC, uEyeP; uniform float uPainted; uniform highp float uShadowPass;
vec3 toLin(vec3 c) { return pow(c, vec3(2.2)); } vec3 toSrgb(vec3 c) { c = c / (1. + max(c - .8, 0.) * .55); return pow(clamp(c, 0., 1.), vec3(1. / 2.2)); }
vec3 hemi(vec3 n) { return mix(uGrdC, uSkyC, n.y * .5 + .5); }`;

const VEL = /* glsl */`
varying vec4 vC0, vC1; layout(location = 0) out vec4 outC; layout(location = 1) out vec4 outV; uniform vec2 uVelS;
void motion(vec3 w, vec3 e) { if (w.z < 0. && e.z > 0.) { vec2 g = e.xy + (w.xy - e.xy) * (e.z / (e.z - w.z)); if (abs(g.x) > .5 || abs(g.y) > .625) discard; }  vec2 v = clamp((vC1.xy / vC1.w - vC0.xy / vC0.w) * uVelS, -1., 1.); outV = vec4(v * .5 + .5, 0., 1.); }`;
const wingVert = /* glsl */`
varying vec4 vC0, vC1; uniform mat4 uBodyB; uniform float uFlapB, uFeatherB, uSweepB, uBendB, uTwistB, uMorphB;
attribute vec2 paint, uvd, uvv, uvp; attribute float aR;
uniform highp float uShadowPass; uniform mat4 uBody; uniform float uSide, uFlap, uFeather, uSweep, uBend, uTwist, uCamber, uMorph, uLead; uniform vec3 uHinge;
varying vec2 vD, vVv, vPp; varying vec3 vW, vN, vT; varying float vR, vSpan;
vec3 wing(vec2 w, float h, float flap, float feather, float sweep) {      // wing plane -> body frame
  float cs = cos(sweep), sn = sin(sweep); w = vec2(cs * w.x - sn * w.y, sn * w.x + cs * w.y);
  float ct = cos(feather), st = sin(feather); vec3 q = vec3(w.y, h, w.x); q = vec3(ct * q.x + st * q.y, -st * q.x + ct * q.y, q.z);   // nose-down/up about the span
  float cf = cos(flap), sf = sin(flap); return uHinge * vec3(1., 1., uSide) + vec3(q.x, q.y * cf + q.z * sf, (q.z * cf - q.y * sf) * uSide);
}
float hgt(vec2 w, float bend, float twist) { float s = max(w.x, 0.); float ch = uLead * s - w.y; return bend * s * s + twist * s * ch + uCamber * (s * (1. - s * .8) * .35 + sin(w.y * 21. + s * 5.) * .006 * s); }
vec3 painted(float flap) { vec3 A = vec3(paint.y, paint.x, uSide * (.012 + .02 * paint.x)); float tilt = flap - 1.5; return vec3(A.x, A.y * cos(tilt), A.z + A.y * -sin(tilt) * uSide); }
void main() {
  vec2 w = position.xy; float e = .01; float h = hgt(w, uBend, uTwist), hx = (hgt(w + vec2(e, 0.), uBend, uTwist) - h) / e, hy = (hgt(w + vec2(0., e), uBend, uTwist) - h) / e;
  vec3 P = wing(w, h, uFlap, uFeather, uSweep), Px = wing(w + vec2(e, 0.), h + hx * e, uFlap, uFeather, uSweep) - P, Py = wing(w + vec2(0., e), h + hy * e, uFlap, uFeather, uSweep) - P;
  vec3 N = normalize(cross(Px, Py)) * uSide;                            // dorsal normal
  P = mix(P, painted(uFlap), uMorph); vec3 Q = mix(wing(w, hgt(w, uBendB, uTwistB), uFlapB, uFeatherB, uSweepB), painted(uFlapB), uMorphB);
  vec4 wp = modelMatrix * uBody * vec4(P, 1.); vW = wp.xyz; vN = mat3(modelMatrix) * mat3(uBody) * N; vT = mat3(modelMatrix) * mat3(uBody) * Px;
  if (uShadowPass > .5) wp.z = max(wp.z, 0.); vD = uvd; vVv = uvv; vPp = uvp; vR = aR; vSpan = w.x; gl_Position = projectionMatrix * viewMatrix * wp; vC0 = gl_Position; vC1 = projectionMatrix * viewMatrix * modelMatrix * uBodyB * vec4(Q, 1.);
}`;
const wingFrag = /* glsl */`
precision highp float; ${LIGHT} ${VEL}
uniform sampler2D tWings, tBump, tPaint; uniform float uMorphTex, uSide;
varying vec2 vD, vVv, vPp; varying vec3 vW, vN, vT; varying float vR, vSpan;
void main() {
  if (uShadowPass > .5) { outC = vec4(0., 0., 0., 1.); outV = vec4(.5, .5, 0., 1.); return; }
  vec3 V = normalize(uEyeP - vW), N = normalize(vN); float top = dot(N, V) > 0. ? 1. : 0.; vec2 uv = top > .5 ? vD : vVv; if (top < .5) N = -N;
  vec2 ux = dFdx(uv), uy = dFdy(uv);
  vec3 alb = texture(tWings, uv).rgb; vec3 other = toLin(texture(tWings, top > .5 ? vVv : vD).rgb);
  // veins stand proud of the membrane
  float h0 = texture(tBump, uv).r, hx = texture(tBump, uv + vec2(.0012, 0.)).r - h0, hy = texture(tBump, uv + vec2(0., .0016)).r - h0;
  vec3 T = normalize(vT - N * dot(N, vT)), B = cross(N, T); N = normalize(N - (T * hx + B * hy) * 1.5);
  vec3 a = toLin(alb); float ink = 1. - smoothstep(.02, .22, max(a.r, a.g));
  float nl = dot(N, uL), wrap = clamp((nl + .18) / 1.18, 0., 1.);
  vec3 c = a * (hemi(N) + uLc * wrap);
  // light coming through: warm, stronger between the veins, none through the black scales
  float back = clamp(-nl, 0., 1.); vec3 tr = a * sqrt(other + .02) * (1. - ink); c += tr * (uLc * back * 1.15 + hemi(-N) * .42);
  // rows of scales: a soft satin sheen, cool on black, golden on orange
  vec3 H = normalize(uL + V); float ta = dot(T, H), an = pow(max(1. - ta * ta, 0.), 22.) * max(nl, 0.); float fr = pow(1. - clamp(dot(N, V), 0., 1.), 4.);
  c += mix(vec3(1., .62, .30) * .10, vec3(.34, .40, .52) * .10, ink) * an * uLc; c += (hemi(reflect(-V, N)) * .20 * fr + uLc * pow(max(dot(N, H), 0.), 26.) * .05) * mix(vec3(1., .8, .6), vec3(.75, .85, 1.), ink);
  vec3 col = toSrgb(c);
  vec4 pt = texture(tPaint, vPp); col = mix(col, pt.rgb / max(pt.a, .35) * 1., uMorphTex * step(.5, 1. - uSide * .5) * smoothstep(.3, .7, pt.a));
  motion(vW, uEyeP); outC = vec4(col, 1.);
}`;

const bodyVert = /* glsl */`
uniform highp float uShadowPass; attribute vec3 color; attribute vec4 aKind;       // x: 0 rigid 1 abdomen 2 antenna 3 leg 4 fuzz ; y: position along the part ; z: gloss ; w: segment id
varying vec4 vC0, vC1; uniform mat4 uBody, uBodyB; uniform float uAbd, uAbdB, uAbdLen, uBreath, uAntL, uAntR, uAntFwd; uniform vec3 uJ[24], uJB[24]; varying vec3 vC, vN, vW; varying float vG;
vec3 legP(vec3 A, vec3 B, out vec3 sd, out vec3 up) { vec3 ax = normalize(B - A + 1e-5); sd = normalize(cross(ax, vec3(.31, .12, .94))); up = cross(sd, ax); return mix(A, B, aKind.y) + (sd * position.x + up * position.z); }
vec3 curl(vec3 p, float ab, inout vec3 n) { float a = ab * aKind.y; vec3 o = vec3(-.115, -.004, 0.); vec3 d = p - o; float c = cos(a), s = sin(a); n = vec3(c * n.x + s * n.y, -s * n.x + c * n.y, n.z); p = o + vec3(c * d.x + s * d.y, -s * d.x + c * d.y, d.z); p.yz *= 1. + uBreath * .03 * sin(aKind.y * 3.1); return p; }
void main() {
  vec3 p = position, n = normal, q = position, n2 = normal, s1, u1;
  if (aKind.x > .5 && aKind.x < 1.5 || aKind.x > 3.5 && aKind.y > 0.) { p = curl(position, uAbd, n); q = curl(position, uAbdB, n2); }
  else if (aKind.x > 1.5 && aKind.x < 2.5) { float a = p.z > 0. ? uAntR : uAntL; vec3 o = vec3(.152, .03, p.z > 0. ? .018 : -.018); vec3 d = p - o; float t = aKind.y, c = cos(a * t), s = sin(a * t); d = vec3(d.x, c * d.y - s * d.z, s * d.y + c * d.z); c = cos(uAntFwd * t); s = sin(uAntFwd * t); p = o + vec3(c * d.x + s * d.y, -s * d.x + c * d.y, d.z); q = p; }
  else if (aKind.x > 2.5 && aKind.x < 3.5) { int k = int(aKind.w + .5); q = legP(uJB[k], uJB[k + 1], s1, u1); p = legP(uJ[k], uJ[k + 1], s1, u1); n = s1 * normal.x + u1 * normal.z; }
  vec4 wp = modelMatrix * uBody * vec4(p, 1.); if (uShadowPass > .5) wp.z = max(wp.z, 0.); vW = wp.xyz; vN = mat3(modelMatrix) * mat3(uBody) * n; vC = color; vG = aKind.z; gl_Position = projectionMatrix * viewMatrix * wp;
  vC0 = gl_Position; vC1 = projectionMatrix * viewMatrix * modelMatrix * uBodyB * vec4(q, 1.);
}`;
const bodyFrag = /* glsl */`
precision highp float; ${LIGHT} ${VEL}
varying vec3 vC, vN, vW; varying float vG;
void main() {
  if (uShadowPass > .5) { outC = vec4(0., 0., 0., 1.); outV = vec4(.5, .5, 0., 1.); return; }
  vec3 V = normalize(uEyeP - vW), N = normalize(vN); if (dot(N, V) < 0.) N = -N; vec3 a = toLin(vC); float nl = dot(N, uL);
  vec3 c = a * (hemi(N) + uLc * clamp((nl + .25) / 1.25, 0., 1.)); vec3 H = normalize(uL + V); float fr = pow(1. - clamp(dot(N, V), 0., 1.), 3.);
  c += uLc * (pow(max(dot(N, H), 0.), mix(12., 140., vG)) * mix(.03, 1.1, vG)) + hemi(reflect(-V, N)) * fr * mix(.10, .5, vG) + vec3(.055, .045, .04) * fr * uLc * (1. - vG);
  motion(vW, uEyeP); outC = vec4(toSrgb(c), 1.);
}`;

function bodyGeometry() {
  const P = [], N = [], C = [], K = [], I = []; const r = rng(3);
  const add = (p, n, c, k) => { P.push(...p); N.push(...n); C.push(...c); K.push(...k); return P.length / 3 - 1; };
  const BLK = [0.052, 0.043, 0.043], PALE = [0.93, 0.91, 0.85];
  // surface of revolution-ish blob: rings(t) -> centre, half height, half width
  function loft(n, m, f, col, kind) {
    const base = P.length / 3;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const t = i / n, a = j / m * Math.PI * 2, q = f(t), q2 = f(Math.min(1, t + 0.01)), q1 = f(Math.max(0, t - 0.01)); const ca = Math.cos(a), sa = Math.sin(a);
      const sl = -((q2[2] + q2[3]) - (q1[2] + q1[3])) / 2 / Math.max(1e-4, Math.hypot(q2[0] - q1[0], q2[1] - q1[1])) * Math.sign(q2[0] - q1[0] || 1); const nn = new THREE.Vector3(sl, ca, sa).normalize();
      const p = [q[0], q[1] + ca * q[2], sa * q[3]]; add(p, nn.toArray(), col(t, a, p), [kind, kind === 1 ? t : 0, 0.10, 0]); }
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = base + i * (m + 1) + j, b = a + m + 1; I.push(a, a + 1, b, a + 1, b + 1, b); }
  }
  const dots = (p, list) => { for (const [x, y, z, s] of list) if (Math.hypot(p[0] - x, p[1] - y, Math.abs(p[2]) - z) < s) return true; return false; };
  const TD = [[0.075, 0.012, 0.052, 0.013], [0.048, -0.028, 0.05, 0.012], [0.015, 0.02, 0.06, 0.012], [0.0, -0.03, 0.055, 0.013], [-0.04, 0.012, 0.058, 0.012], [-0.05, -0.03, 0.05, 0.012], [0.09, 0.045, 0.02, 0.008], [0.085, -0.03, 0.03, 0.01]];
  // thorax
  loft(26, 30, (t) => { const x = 0.115 - 0.235 * t, e = Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)) ** 0.8; return [x, 0.004 + 0.012 * Math.sin(t * 3.1), 0.070 * e * (1 + 0.1 * Math.sin(t * 3.1)), 0.061 * e]; }, (t, a, p) => (dots(p, TD) ? PALE : BLK.map((v) => v * (0.85 + 0.3 * r()))), 0);
  // head
  const HD = [[0.165, 0.028, 0.0, 0.009], [0.15, 0.036, 0.024, 0.0075], [0.15, -0.02, 0.026, 0.009], [0.172, -0.012, 0.008, 0.007]];
  loft(16, 22, (t) => { const x = 0.183 - 0.082 * t, e = Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)); return [x, 0.004, 0.039 * e, 0.041 * e]; }, (t, a, p) => (dots(p, HD) ? PALE : BLK), 0);
  // compound eyes: glossy dark hemispheres with faint facets
  for (const s of [-1, 1]) { const b = P.length / 3, n = 14, m = 20; for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const th = i / n * Math.PI, ph = j / m * Math.PI * 2, d = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)]; const f = 0.8 + 0.2 * Math.sin(i * 9.1) * Math.sin(j * 7.7); add([0.150 + d[0] * 0.024, 0.006 + d[1] * 0.030, s * 0.028 + d[2] * 0.021], d, [0.075 * f, 0.055 * f, 0.05 * f], [0, 0, 0.95, 0]); } for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = b + i * (m + 1) + j, c = a + m + 1; I.push(a, a + 1, c, a + 1, c + 1, c); } }
  // abdomen: eight segments, slim, with faint pale joints and belly
  loft(64, 24, (t) => { const seg = 1 + 0.05 * Math.sqrt(Math.abs(Math.sin(t * Math.PI * 8))) - 0.03; const rr = (0.047 * Math.pow(Math.sin(Math.min(1, t * 1.5 + 0.28) * Math.PI / 2), 0.7)) * (t > 0.62 ? Math.sqrt(Math.max(0, 1 - ((t - 0.62) / 0.385) ** 2.4)) * 0.999 + 0.001 : 1) * seg; return [-0.108 - 0.345 * t, -0.004 + 0.018 * Math.sin(t * 2.6) , rr * 1.06, rr * 0.94]; },
    (t, a) => { const j = Math.abs(Math.sin(t * Math.PI * 8)); const belly = Math.cos(a) < -0.55, side = Math.abs(Math.cos(a) + 0.15) < 0.10; const k = j < 0.20 ? 0.11 : 0; return side && j > 0.5 && t < 0.85 ? [0.52, 0.48, 0.42] : belly && j < 0.26 ? [0.42, 0.37, 0.31] : [BLK[0] + k * 0.6, BLK[1] + k * 0.5, BLK[2] + k * 0.42]; }, 1);
  // tubes
  function tube(pts, rad, col, kind, gloss, m = 7) { const b = P.length / 3, n = pts.length; for (let i = 0; i < n; i++) { const a = pts[Math.max(0, i - 1)], c = pts[Math.min(n - 1, i + 1)], d = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]).normalize(), s = new THREE.Vector3(0.3, 0.1, 0.95).cross(d).normalize(), u = d.clone().cross(s); for (let j = 0; j <= m; j++) { const an = j / m * Math.PI * 2, nn = s.clone().multiplyScalar(Math.cos(an)).addScaledVector(u, Math.sin(an)), R = rad(i / (n - 1)); add([pts[i][0] + nn.x * R, pts[i][1] + nn.y * R, pts[i][2] + nn.z * R], nn.toArray(), col(i / (n - 1)), [kind, i / (n - 1), gloss, 0]); } } for (let i = 0; i < n - 1; i++) for (let j = 0; j < m; j++) { const a = b + i * (m + 1) + j, c = a + m + 1; I.push(a, a + 1, c, a + 1, c + 1, c); } }
  for (const s of [-1, 1]) { const pts = []; for (let i = 0; i <= 26; i++) { const t = i / 26; pts.push([0.152 + 0.30 * t + 0.02 * Math.sin(t * 3), 0.03 + 0.26 * t - 0.05 * t * t, s * (0.018 + 0.135 * t + 0.03 * t * t)]); } tube(pts, (t) => 0.0036 - 0.0006 * t + 0.0068 * Math.exp(-(((t - 0.93) / 0.055) ** 2)) * (t > 0.995 ? 0.3 : 1), (t) => (Math.sin(t * 95) > 0.8 && t < 0.8 ? [0.2, 0.18, 0.16] : [0.035, 0.028, 0.028]), 2, 0.25); }
  { const pts = []; for (let i = 0; i <= 46; i++) { const a = i / 46 * Math.PI * 4.4, R = 0.022 - 0.0034 * a / 2; pts.push([0.176 + Math.cos(a) * R - 0.012, -0.044 - Math.sin(a) * R, 0.0012 * i / 46]); } tube(pts, (t) => 0.0034 * (1 - t * 0.5), () => [0.07, 0.045, 0.04], 0, 0.3, 5); }   // coiled tongue
  for (const s of [-1, 1]) tube([[0.165, -0.022, s * 0.014], [0.186, -0.006, s * 0.016], [0.196, 0.018, s * 0.015]], (t) => 0.0078 * (1 - t * 0.7), () => [0.16, 0.14, 0.13], 0, 0.05, 6);                                                                                   // palps
  // legs: six chains of four joints (hip, knee, ankle, toe) = 3 tubes each
  for (let L = 0; L < 6; L++) for (let q = 0; q < 3; q++) { const b = P.length / 3, m = 6, n = 5, r0 = [0.0082, 0.0062, 0.0040][q] * (L < 2 ? 0.7 : 1), r1 = [0.0064, 0.0044, 0.0026][q] * (L < 2 ? 0.7 : 1); for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const a = j / m * Math.PI * 2, R = r0 + (r1 - r0) * i / n; add([Math.cos(a) * R, 0, Math.sin(a) * R], [Math.cos(a), 0, Math.sin(a)], q === 0 && i > 3 ? [0.13, 0.12, 0.115] : [0.045, 0.037, 0.037], [3, i / n, 0.22, L * 4 + q]); } for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = b + i * (m + 1) + j, c = a + m + 1; I.push(a, a + 1, c, a + 1, c + 1, c); } }
  // fuzz: fine tapered hairs on thorax, head and the root of the abdomen
  const hair = (p, n, len, w, c, ab) => { const d = new THREE.Vector3(...n).add(new THREE.Vector3(-0.55 + (r() - 0.5) * 0.5, (r() - 0.5) * 0.5, (r() - 0.5) * 0.5)).normalize(), s = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).cross(d).normalize(); const a = add([p[0] - s.x * w, p[1] - s.y * w, p[2] - s.z * w], n, c, [4, ab, 0, 0]), b = add([p[0] + s.x * w, p[1] + s.y * w, p[2] + s.z * w], n, c, [4, ab, 0, 0]), e = add([p[0] + d.x * len, p[1] + d.y * len, p[2] + d.z * len], d.toArray(), c.map((v) => v * 1.5 + 0.02), [4, ab, 0, 0]); I.push(a, b, e); };
  for (let i = 0; i < 1500; i++) { const t = r(), a = r() * 6.283, e = Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)) ** 0.8, ca = Math.cos(a), sa = Math.sin(a); const p = [0.115 - 0.235 * t, 0.004 + 0.012 * Math.sin(t * 3.1) + ca * 0.071 * e, sa * 0.060 * e]; const wh = dots(p, TD); hair(p, [(1 - 2 * t) * 0.7, ca, sa], 0.014 + r() * 0.020, 0.0011, wh ? [0.8, 0.78, 0.72] : [0.10 + r() * 0.07, 0.085 + r() * 0.05, 0.075 + r() * 0.04], 0); }
  for (let i = 0; i < 260; i++) { const t = 0.1 + 0.8 * r(), a = r() * 6.283, e = Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)); hair([0.183 - 0.082 * t, 0.004 + Math.cos(a) * 0.038 * e, Math.sin(a) * 0.036 * e], [0.3, Math.cos(a), Math.sin(a)], 0.009 + r() * 0.011, 0.0009, [0.11, 0.095, 0.085], 0); }
  for (let i = 0; i < 500; i++) { const t = r() ** 1.6 * 0.8 + 0.01, a = r() * 6.283; const rr = 0.044 * (t > 0.6 ? 0.85 : 1); hair([-0.108 - 0.345 * t, -0.004 + 0.018 * Math.sin(t * 2.6) + Math.cos(a) * rr, Math.sin(a) * rr * 0.92], [0, Math.cos(a), Math.sin(a)], 0.007 + r() * 0.011 * (1 - t), 0.0008, [0.10, 0.085, 0.08], t); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('aKind', new THREE.Float32BufferAttribute(K, 4)); g.setIndex(I); return g;
}

// legs: hips fixed on the thorax, feet wherever they are told to be, knees by two-bone IK
const HIP = [[0.085, -0.052, 0.022], [0.04, -0.062, 0.030], [-0.02, -0.060, 0.032]], SEG = [[0.07, 0.06, 0.03], [0.165, 0.165, 0.085], [0.175, 0.18, 0.095]];
export const FOOT = [[0.12, -0.07, 0.03], [0.15, -0.205, 0.165], [-0.14, -0.205, 0.175]];          // resting feet in body space (the front pair stays folded, as in real monarchs)

export async function createButterfly({ mobile = false } = {}) {
  const A = new URL('../assets/', import.meta.url).href, tl = new THREE.TextureLoader();
  const tex = async (n, an) => { const t = await retry(() => tl.loadAsync(A + n)); t.colorSpace = THREE.NoColorSpace; t.anisotropy = an; return t; };
  const [W, tW, tB, tP] = await Promise.all([retry(() => fetch(A + 'wings.json').then((r) => r.json())), tex('wings.jpg', 8), tex('wings_h.jpg', 4), tex('print_butterfly.png', 4)]);
  const L = { uL: { value: new THREE.Vector3(0.35, 0.75, 0.55).normalize() }, uLc: { value: new THREE.Color(1.5, 1.42, 1.3) }, uSkyC: { value: new THREE.Color(0.62, 0.64, 0.68) }, uGrdC: { value: new THREE.Color(0.34, 0.31, 0.28) }, uEyeP: { value: new THREE.Vector3() }, uPainted: { value: 0 }, uShadowPass: { value: 0 }, uBody: { value: new THREE.Matrix4() }, uBodyB: { value: new THREE.Matrix4() }, uVelS: { value: new THREE.Vector2(1, 1) }, uMorph: { value: 0 }, uMorphB: { value: 0 }, uMorphTex: { value: 0 } };
  const scene = new THREE.Scene(); const wings = {};
  const geo = (w) => { const g = new THREE.BufferGeometry(), n = w.pos.length / 2, p = new Float32Array(n * 3); for (let i = 0; i < n; i++) { p[i * 3] = w.pos[i * 2]; p[i * 3 + 1] = w.pos[i * 2 + 1]; } g.setAttribute('position', new THREE.BufferAttribute(p, 3)); for (const [k, a, s] of [['paint', 'paint', 2], ['uvd', 'uvd', 2], ['uvv', 'uvv', 2], ['uvp', 'uvp', 2], ['aR', 'r', 1]]) g.setAttribute(k, new THREE.Float32BufferAttribute(w[a], s)); g.setIndex(w.idx); return g; };
  const gf = geo(W.fore), gh = geo(W.hind);
  for (const [k, g, hinge, lead] of [['hind', gh, [-0.022, 0.034, 0.030], 0.02], ['fore', gf, [0.034, 0.045, 0.034], 0.52]]) for (const s of [-1, 1]) {
    const u = { ...L, uSide: { value: s }, uFlap: { value: 1.5 }, uFeather: { value: 0 }, uSweep: { value: 0 }, uBend: { value: 0 }, uTwist: { value: 0 }, uFlapB: { value: 1.5 }, uFeatherB: { value: 0 }, uSweepB: { value: 0 }, uBendB: { value: 0 }, uTwistB: { value: 0 }, uCamber: { value: 1 }, uLead: { value: lead }, uHinge: { value: new THREE.Vector3(...hinge) }, tWings: { value: tW }, tBump: { value: tB }, tPaint: { value: tP } };
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: wingVert, fragmentShader: wingFrag, uniforms: u, side: THREE.DoubleSide, blending: THREE.NoBlending })); m.frustumCulled = false; scene.add(m); wings[k + s] = u;
  }
  let J = null; const noJ = Array.from({ length: 24 }, () => new THREE.Vector3());
  const bu = { ...L, uAbd: { value: 0 }, uAbdB: { value: 0 }, uAbdLen: { value: 0.345 }, uBreath: { value: 0 }, uAntL: { value: 0 }, uAntR: { value: 0 }, uAntFwd: { value: 0 }, uJ: { value: noJ }, uJB: { value: noJ } };
  const body = new THREE.Mesh(bodyGeometry(), new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: bodyVert, fragmentShader: bodyFrag, uniforms: bu, side: THREE.DoubleSide, blending: THREE.NoBlending })); body.frustumCulled = false; scene.add(body);

  const v = new THREE.Vector3(), d = new THREE.Vector3(), pole = new THREE.Vector3();
  function leg(i, foot) {                                   // i 0..5: pairs front, mid, hind ; odd = right (+z)
    const p = i >> 1, s = i & 1 ? 1 : -1, hip = J[i * 4], kn = J[i * 4 + 1], an = J[i * 4 + 2], toe = J[i * 4 + 3], [a, b, c] = SEG[p];
    hip.set(HIP[p][0], HIP[p][1], HIP[p][2] * s); toe.copy(foot);
    // the last part of the foot lies along the ground, pointing away from the body
    d.set(foot.x - hip.x, 0, foot.z - hip.z).normalize(); an.copy(foot).addScaledVector(d, -c * 0.75); an.y += c * 0.55;
    v.copy(an).sub(hip); let l = v.length(); const mx = (a + b) * 0.985; if (l > mx) { an.copy(hip).addScaledVector(v, mx / l); v.copy(an).sub(hip); l = mx; const e = toe.clone().sub(an); if (e.length() > c) toe.copy(an).addScaledVector(e.normalize(), c); }
    v.divideScalar(l || 1); const x = (a * a - b * b + l * l) / (2 * l || 1), h = Math.sqrt(Math.max(0, a * a - x * x)); pole.set(p === 2 ? -0.25 : 0.15, 1, s * 0.75); pole.addScaledVector(v, -pole.dot(v)).normalize(); kn.copy(hip).addScaledVector(v, x).addScaledVector(pole, h);
  }
  const joints = (p) => { if (!p.J) { J = p.J = Array.from({ length: 24 }, () => new THREE.Vector3()); for (let i = 0; i < 6; i++) leg(i, p.feet[i]); } return p.J; };
  return {
    scene, L, wings, bu,
    // p: the pose to draw ; n: the pose one sub-sample later (for the motion vectors)
    apply(p, n = p) {
      L.uBody.value.copy(p.m); L.uBodyB.value.copy(n.m); L.uMorph.value = p.morph; L.uMorphB.value = n.morph; L.uMorphTex.value = p.morphTex;
      for (const s of [-1, 1]) { const f = wings['fore' + s], h = wings['hind' + s], as = p.asym * s;
        f.uFlap.value = p.flapF + as; h.uFlap.value = p.flapH + as * 0.8; f.uFeather.value = p.featherF; h.uFeather.value = p.featherH; f.uSweep.value = p.sweepF; h.uSweep.value = p.sweepH; f.uBend.value = p.bend; h.uBend.value = p.bend * 0.8; f.uTwist.value = p.twist; h.uTwist.value = p.twist * 0.7; f.uCamber.value = h.uCamber.value = p.camber;
        f.uFlapB.value = n.flapF + as; h.uFlapB.value = n.flapH + as * 0.8; f.uFeatherB.value = n.featherF; h.uFeatherB.value = n.featherH; f.uSweepB.value = n.sweepF; h.uSweepB.value = n.sweepH; f.uBendB.value = n.bend; h.uBendB.value = n.bend * 0.8; f.uTwistB.value = n.twist; h.uTwistB.value = n.twist * 0.7; }
      bu.uAbd.value = p.abd; bu.uAbdB.value = n.abd; bu.uBreath.value = p.breath; bu.uAntL.value = p.antL; bu.uAntR.value = p.antR; bu.uAntFwd.value = p.antF; bu.uJ.value = joints(p); bu.uJB.value = joints(n);
    },
  };
}

// Renders the insect into its own tight buffer several times along the shutter, averages them (true motion blur),
// then places the result in the main picture. Also renders its silhouette for the shadow on the wall.
export class ButterflyRenderer {
  constructor(bf, { mobile = false } = {}) {
    this.bf = bf; this.size = mobile ? 768 : 1024; this.maxSub = mobile ? 8 : 14; this.taps = mobile ? 6 : 9; this.budget = mobile ? 1.5e6 : 3.2e6;
    const o = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true, generateMipmaps: false };
    this.rt = new THREE.WebGLMultipleRenderTargets(this.size, this.size, 2, { ...o, samples: 4 }); this.acc = new THREE.WebGLRenderTarget(this.size, this.size, { ...o, depthBuffer: false });
    this.srt = new THREE.WebGLRenderTarget(256, 256, { ...o, samples: 4 }); this.sacc = new THREE.WebGLRenderTarget(256, 256, { ...o, depthBuffer: false });
    this.cam = new THREE.PerspectiveCamera(); this.cam.matrixAutoUpdate = false; this.scam = new THREE.Camera(); this.scam.matrixAutoUpdate = false;
    // averaging pass: every sub-sample is smeared along its own motion up to the next one, so nothing shows as separate copies
    this.add = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ defines: { TAPS: this.taps }, uniforms: { t: { value: null }, tv: { value: null }, k: { value: 1 }, s: { value: 1 }, px: { value: 1 }, vm: { value: 0 }, ph: { value: 0 } }, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: 'varying vec2 v; uniform float s; void main(){ v=uv*s; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: `precision highp float; uniform sampler2D t, tv; uniform float k, s, px, vm, ph; varying vec2 v;       // px: one texel ; vm: largest motion in texels
        void main(){ if (vm < .75) { gl_FragColor = texture2D(t, v) * k; return; }
          vec4 a = texture2D(tv, v); vec2 sum = (a.xy - .5 * a.w) * 1.5; float w = a.w * 1.5; float r = vm * .55;                // motion here, or of whatever is about to pass here
          if (a.w < .99) for (int i = 0; i < 8; i++) { float b = float(i) * .7854; vec2 p = v + vec2(cos(b), sin(b)) * r * px; if (p.x > s - px || p.y > s - px) continue; vec4 q = texture2D(tv, p); sum += q.xy - .5 * q.w; w += q.w; }
          if (w < .01) { gl_FragColor = vec4(0.); return; } vec2 m = sum / w * 2. * vm * px; float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))) + ph);
          vec4 c = vec4(0.); for (int i = 0; i < TAPS; i++) { vec2 p = v - m * ((float(i) + j) / float(TAPS)); if (p.x < s - px && p.y < s - px && p.x > 0. && p.y > 0.) c += texture2D(t, p); } gl_FragColor = c / float(TAPS) * k; }` })); this.add.frustumCulled = false; this.addScene = new THREE.Scene(); this.addScene.add(this.add);
    const prem = { transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ ...prem, uniforms: { t: { value: this.acc.texture }, r: { value: new THREE.Vector4() }, s: { value: 1 }, blur: { value: 0 }, o: { value: 1 }, grain: { value: 0 }, seed: { value: 0 } },
      vertexShader: 'varying vec2 v; uniform vec4 r; uniform float s; void main(){ v=uv*s; gl_Position=vec4(mix(r.xy,r.zw,uv),0.,1.); }',
      fragmentShader: `precision highp float; uniform sampler2D t; uniform float blur,o,grain,seed,s; varying vec2 v; void main(){ vec4 c=vec4(0.); vec2 m=vec2(s-.004*s); if(v.x>m.x||v.y>m.y||v.x<.004*s||v.y<.004*s) discard; if(blur<.0008){ c=texture2D(t,v); } else { float a=2.4*fract(sin(dot(gl_FragCoord.xy,vec2(12.99,78.23)))*43758.5); float w=0.; for(int i=0;i<26;i++){ float q=sqrt((float(i)+.5)/26.); float b=a+float(i)*2.39996; vec2 p=v+vec2(cos(b),sin(b))*q*blur*s; if(p.x<m.x&&p.y<m.y&&p.x>0.&&p.y>0.) c+=texture2D(t,p); w+=1.; } c/=w; }
        float g=(fract(sin(dot(gl_FragCoord.xy+seed,vec2(91.7,37.3)))*43758.5)-.5)*grain; c.rgb+=g*c.a; gl_FragColor=c*o; }` })); this.quad.frustumCulled = false; this.quad.renderOrder = 50;
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ ...prem, uniforms: { t: { value: this.sacc.texture }, b: { value: 0 }, o: { value: 0 }, c: { value: new THREE.Vector3(0.05, 0.045, 0.05) } },
      vertexShader: 'varying vec2 v; varying vec2 w; void main(){ v=uv; w=(modelMatrix*vec4(position,1.)).xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `precision highp float; varying vec2 w; uniform sampler2D t; uniform float b,o; uniform vec3 c; varying vec2 v; void main(){ float a=0.; float j=6.28*fract(sin(dot(gl_FragCoord.xy,vec2(12.99,78.23)))*43758.5); for(int i=0;i<24;i++){ float q=sqrt((float(i)+.5)/24.); float n=j*.25+float(i)*2.39996; a+=texture2D(t,v+vec2(cos(n),sin(n))*q*b).a; } a=a/24.; vec2 e=smoothstep(vec2(0.),vec2(.06),v)*smoothstep(vec2(0.),vec2(.06),1.-v); vec2 g=smoothstep(vec2(.5,.625)+.004,vec2(.5,.625)-.004,abs(w)); a*=o*e.x*e.y*(1.-.62*g.x*g.y); gl_FragColor=vec4(c*a,a); }` })); this.shadow.frustumCulled = false; this.shadow.renderOrder = 10;
    this.c = new THREE.Vector3(); this.sv = new THREE.Vector4(); this.T = new THREE.Matrix4(); this.state = new THREE.Vector4();
  }
  // poses: newest first; centre/radius in world units; view: {w,h} device pixels; opt: {blur, opacity, shadow, lightDir}
  render(renderer, camera, poses, centre, radius, view, opt) {
    const { bf } = this; const old = renderer.getRenderTarget(), auto = renderer.autoClear, ca = renderer.getClearAlpha(); renderer.autoClear = false; renderer.setClearAlpha(0);
    const e = camera.matrixWorld.elements; bf.L.uEyeP.value.set(e[12], e[13], e[14]);
    const c = this.c.copy(centre).applyMatrix4(camera.matrixWorldInverse); const z = -c.z; this.quad.visible = false;
    if (z > radius * 0.3 + camera.near && opt.opacity > 0) {
      const P = camera.projectionMatrix.elements, zz = Math.max(z, radius * 0.6), cx = (P[0] * c.x + P[8] * c.z) / z, cy = (P[5] * c.y + P[9] * c.z) / z, rx = P[0] * radius / zz * 1.04, ry = P[5] * radius / zz * 1.04;
      if (Math.abs(cx) < 1 + rx && Math.abs(cy) < 1 + ry) {
        const pxn = Math.max(rx * view.w, ry * view.h); let n = Math.ceil(pxn * 1.12 / 64) * 64; const subs = poses.length - 1; if (subs > 1) n = Math.min(n, Math.ceil(Math.sqrt(this.budget / subs) / 32) * 32); n = clamp(n, 128, this.size); const s = n / this.size;          // blurred frames share a fixed pixel budget: fast wings do not need full sharpness
        this.T.set(1 / rx, 0, 0, -cx / rx, 0, 1 / ry, 0, -cy / ry, 0, 0, 1, 0, 0, 0, 0, 1);
        this.cam.matrixWorld.copy(camera.matrixWorld); this.cam.matrixWorldInverse.copy(camera.matrixWorldInverse); this.cam.matrix.copy(camera.matrixWorld); this.cam.matrixWorldAutoUpdate = false; this.cam.projectionMatrix.multiplyMatrices(this.T, camera.projectionMatrix); this.cam.projectionMatrixInverse.copy(this.cam.projectionMatrix).invert();
        this.accumulate(renderer, this.rt, this.acc, this.cam, poses, n, s, (opt.motion || 0) * n / (2.08 * radius), opt.seed || 0);
        const u = this.quad.material.uniforms; u.r.value.set(cx - rx, cy - ry, cx + rx, cy + ry); u.s.value = s; u.blur.value = opt.blur / (2 * Math.max(rx, 1e-4)); u.o.value = opt.opacity; u.grain.value = opt.grain || 0; u.seed.value = opt.seed || 0; this.quad.visible = true;
      }
    }
    // shadow: look along the light at the wall (z = 0)
    const D = opt.lightDir, k = -centre.z / D.z; const sx = centre.x + D.x * k, sy = centre.y + D.y * k; const pen = Math.max(0, centre.z) * opt.soft; const sr = radius * 1.12 + pen; this.shadow.visible = opt.shadow > 0.01 && centre.z > 0;
    if (this.shadow.visible) {
      const M = this.scam.projectionMatrix; M.set(1 / sr, 0, -D.x / D.z / sr, -sx / sr, 0, 1 / sr, -D.y / D.z / sr, -sy / sr, 0, 0, -0.1, 0, 0, 0, 0, 1);
      bf.L.uShadowPass.value = 1; const ps = []; { const m = poses.length - 1, c = m > 1 ? Math.min(m, this.maxSub > 10 ? 7 : 5) : 1; for (let i = 0; i < c; i++) ps.push(poses[Math.floor(i * m / c)]); ps.push(ps[ps.length - 1]); } this.accumulate(renderer, this.srt, this.sacc, this.scam, ps, 256, 1); bf.L.uShadowPass.value = 0;
      this.shadow.position.set(sx, sy, 0.0012); this.shadow.scale.set(sr, sr, 1); this.shadow.updateMatrixWorld(); const su = this.shadow.material.uniforms; su.b.value = 0.006 + pen / sr * 0.5; su.o.value = opt.shadow;
    }
    renderer.setRenderTarget(old); renderer.autoClear = auto; renderer.setClearAlpha(ca);
  }
  // poses has one more entry than there are sub-samples: the last is only where the last one is heading. mv: motion of the fastest point per sub-sample, in texels
  accumulate(renderer, rt, acc, cam, poses, n, s, mv = 0, seed = 0) {
    for (const t of [rt, acc]) { t.viewport.set(0, 0, n, n); t.scissor.set(0, 0, n, n); t.scissorTest = true; }
    const N = Math.max(1, poses.length - 1), u = this.add.material.uniforms, tx = Array.isArray(rt.texture) ? rt.texture : [rt.texture, null], vm = Math.min(mv, 40); renderer.setRenderTarget(acc); renderer.clear(true, false, false); u.t.value = tx[0]; u.tv.value = tx[1]; u.k.value = 1 / N; u.s.value = s; u.px.value = s / n; u.vm.value = tx[1] && N > 1 ? vm : 0; this.bf.L.uVelS.value.setScalar(vm > 0 ? n * 0.5 / vm : 1);
    for (let i = 0; i < N; i++) { const p = poses[i], q = poses[i + 1] || p; this.bf.apply(p, q); u.ph.value = (i * 0.618 + seed * 7.3) % 1; renderer.setRenderTarget(rt); renderer.clear(true, true, false); renderer.render(this.bf.scene, cam); renderer.setRenderTarget(acc); renderer.render(this.addScene, this.cam); }
  }
}
