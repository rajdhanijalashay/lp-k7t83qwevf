import * as THREE from 'three';
import { CFG, ASPECT, px, clamp, ss, damp, spring, rng, retry } from './config.js';

// The painted lion as a relief that really turns, behind the picture plane.
// All image work happens in display (sRGB) values so that, at rest, the output IS the print.
const HH = ASPECT / 2, SB = Math.sin(25 * Math.PI / 180), CB = Math.cos(25 * Math.PI / 180);      // the painted head points 25 degrees towards you
const V = (a) => `vec2(${a[0].toFixed(5)}, ${a[1].toFixed(5)})`;

const WARP = /* glsl */`
uniform sampler2D tHead, tFlow;
uniform mat3 uHead, uMane; uniform vec3 uHeadT, uPivot, uCam; uniform float uDref, uLayer, uTurn, uRelief, uTime, uWind, uGust, uLive;
uniform vec2 uEar; uniform float uBrow, uFrown, uSniff, uNostril, uLip, uBreath, uJaw; uniform vec4 uFan;
const float HH = ${HH.toFixed(5)};
float gs(vec2 p, vec2 c, vec2 s) { vec2 d = (p - c) / s; return exp(-.5 * dot(d, d)); }
vec2 toUv(vec2 p) { return vec2(p.x + .5, (p.y + HH) / (2. * HH)); }
float border(vec2 p, float w) { vec2 d = vec2(.5, HH) - abs(p); return smoothstep(0., w, min(d.x, d.y)); }
// the line between the lips, and how far the lower jaw drops
float lipY(float x) { float X = (x + .5) * 2208., t = (X - 1400.) / 430.; return HH - (1850. - 52. * t - 41. * t * t + 88. * smoothstep(1765., 1865., X)) / 2208.; }
float gapAt(float x) { return uJaw * .052 * smoothstep(${px(1370,0)[0].toFixed(4)}, ${px(1720,0)[0].toFixed(4)}, x); }
float jawFall(float d) { return 1. - smoothstep(.02, .20, d); }
float windAt(vec2 p, vec2 f) {           // slow gusts travelling through the mane
  float a = dot(p, vec2(7.1, 4.3)), b = dot(p, vec2(-3.7, 9.2));
  float w = sin(a * 1.7 - uTime * 1.35 + sin(b * .8 + uTime * .31) * 1.4) * .55 + sin(b * 2.6 - uTime * 2.2 + a) * .28 + sin(a * 5.3 + b * 3.1 - uTime * 3.7) * .12;
  vec2 d = p - uFan.xy; float n = exp(-dot(d, d) / .05) * uFan.w;       // air pushed by the wings
  return w * uWind * (1. + uGust) + n * (sin(uTime * 23. - length(d) * 40.) * .6 + .8);
}
vec2 faceWarp(vec2 p, vec4 sh) {
  // ear: turns about its root, folds when it goes back
  vec2 ec = ${V(px(690,690))}; float ew = sh.b * uLive; float a = uEar.x * ew; vec2 e = p - ec; float ca = cos(a), sa = sin(a);
  p = ec + vec2(ca * e.x - sa * e.y, sa * e.x + ca * e.y) * (1. - uEar.y * .10 * ew);
  p.y += uBrow * .0125 * gs(p, ${V(px(1245,800))}, vec2(.085, .036)) + uBrow * .006 * gs(p, ${V(px(1450,700))}, vec2(.07, .05));
  p += uFrown * vec2(.006, -.0085) * gs(p, ${V(px(1300,820))}, vec2(.07, .035));
  p += uSniff * vec2(-.0035, .0085) * gs(p, ${V(px(1800,1400))}, vec2(.085, .062));
  p += uSniff * vec2(-.002, .0065) * gs(p, ${V(px(1600,1600))}, vec2(.10, .05));
  vec2 nc = ${V(px(1690,1480))}; p += (p - nc) * vec2(.9, 1.15) * uNostril * .24 * gs(p, nc, vec2(.042, .032));
  p += uLip * vec2(-.010, .0095) * gs(p, ${V(px(1430,1815))}, vec2(.075, .045));
  p += uLip * vec2(-.001, .0035) * gs(p, ${V(px(1130,1130))}, vec2(.09, .06));
  vec2 cc = ${V(px(900,1900))}; p += (p - cc) * uBreath * .011 * gs(p, cc, vec2(.26, .30)) * border(p, .12);
  return p;
}
// The scene stands behind the glass. Painted point -> its depth -> its place on the line of sight from straight ahead at distance uDref,
// so the resting scene seen head-on is exactly the print; after that everything is rigid 3D. uLayer: 0 head, 1 outer mane, 2 the head's far half.
vec2 drawnOut(vec2 p) { vec2 o = max(abs(p) - vec2(.5, HH), 0.); vec2 q = sign(p) * (min(abs(p), vec2(.5, HH)) - o * .30); q.x += o.y * (p.y > 0. ? .85 : .2); q.y += o.x * .75 * step(p.x, 0.); return clamp(q, vec2(-.4995, -HH + .0005), vec2(.4995, HH - .0005)); }
const vec3 SIDE = vec3(-${SB.toFixed(6)}, 0., ${CB.toFixed(6)});
vec3 place(vec2 p, vec4 h, float lift) {
  bool mane = uLayer > .5 && uLayer < 1.5;
  float z = mane ? h.g : (h.r + ${SB.toFixed(6)} * (p.x - uPivot.x) + ${CB.toFixed(6)} * uPivot.z) / (${CB.toFixed(6)} + ${SB.toFixed(6)} * p.x / uDref); z = z * uRelief + lift * uRelief;
  vec2 q = mane ? p : faceWarp(p, h); vec3 P = vec3(q * (1. - z / uDref), z), S = vec3(uPivot.xy, uPivot.z * uRelief);
  if (uLayer > 1.5) P -= 2. * dot(P - S, SIDE) * SIDE;
  vec3 R = (mane ? uMane : uHead) * (P - S) + S + uHeadT; P = mane ? mix(P, R, h.a) : R;
  P.z = min(P.z, -.004 * uRelief); return P;
}`;

// keep everything inside the picture: cut where the view ray crosses the wall outside the frame
const CLIPF = /* glsl */`
varying vec3 vP; uniform vec3 uG0, uGx, uGy, uOff; uniform float uFeather, uSoft, uNoise, uSeed; float wEdge; vec2 wPos;
void windowClip() { wPos = uCam.xy + (vP.xy - uCam.xy) * (uCam.z / (uCam.z - vP.z)); vec2 e = vec2(.5, ${HH.toFixed(5)}) - abs(wPos); wEdge = smoothstep(0., uFeather, min(e.x, e.y)); if (wEdge <= 0.) discard; }
vec4 finish(vec3 c, float a) { c = c * (uG0 + uGx * wPos.x + uGy * wPos.y) + uOff; float n = fract(sin(dot(floor(gl_FragCoord.xy * .5) + uSeed, vec2(91.7, 37.3))) * 43758.5) - .5; return vec4(clamp(c + n * uNoise, 0., 1.) * a, a) * wEdge; }`;
const CLIP = 'uniform vec3 uCam;' + CLIPF;

const EYE = px(1238, 960), PXU = 1 / 2208;

const lionFrag = /* glsl */`
precision highp float;
${WARP}
${CLIPF}
uniform sampler2D tLion, tMatte, tFur, tMane, tLayers; uniform float uReal, uEyeLive, uOpacity; uniform vec3 uGaze; uniform vec3 uFeet; uniform float uPupil, uBlink, uWide, uSquint, uWet;
varying vec2 vU;
float h11(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float vn(float x) { float i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(h11(i), h11(i + 1.), f); }
const vec3 LIPC = vec3(.085, .055, .062);
const vec3 LINER = vec3(.052, .043, .058);               // the painted black rim of the eye
vec3 eyeball(vec2 e, float yU, float yL, float O) {      // e: pixels of the print, from the eye's centre, y up ; O: how open, 0..1
  float sh = 1. - O;
  vec2 uGz = uLayer > 1.5 ? vec2(uGaze.z, uGaze.y) : uGaze.xy; vec2 c = uGz * vec2(27., 15.) - vec2(0., 11. * sh); vec2 d = e - c; d.x /= 1. - .16 * abs(uGz.x);
  float R = 57., r = length(d) / R, a = atan(d.y, d.x);
  // iris: painted palette, with fibres
  vec3 lo = vec3(.945, .715, .315), mi = vec3(.80, .47, .20), hi = vec3(.48, .27, .18);
  float ty = clamp((d.y + 52.) / 100., 0., 1.); vec3 iris = mix(lo, mi, smoothstep(.12, .56, ty)); iris = mix(iris, hi, smoothstep(.52, .95, ty));
  float fb = vn(a * 23. + 9.) * .5 + vn(a * 51. + r * 3.) * .32 + vn(a * 97.) * .18; iris *= .78 + .44 * mix(.5, fb, smoothstep(.2, .5, r));
  iris = mix(iris, vec3(.98, .80, .42), .34 * smoothstep(.62, .36, r) * smoothstep(.2, .34, r) * (.4 + .6 * fb));
  iris = mix(iris, vec3(1., .86, .55), .55 * smoothstep(.70, .86, r) * smoothstep(1.0, .88, r) * smoothstep(.45, .0, ty));
  iris *= mix(1., .32, smoothstep(.80, 1.0, r));
  vec2 pc = d - uGz * vec2(5., 3.); float pr = length(pc * vec2(1.04, .98)) / R; iris = mix(vec3(.028, .026, .038), iris, smoothstep(uPupil - .045, uPupil + .045, pr));
  vec3 scl = mix(vec3(.30, .20, .16), vec3(.50, .37, .30), smoothstep(1.9, 1.1, r)) * (.75 + .25 * vn(a * 40.));
  vec3 col = mix(iris, scl * .62, smoothstep(.97, 1.07, r));
  // the upper lid and its lashes shade the ball: the lower the lid, the deeper the shade
  float du = yU - e.y, dl = e.y - yL; float lash = vn(e.x * .30 + 3.) * .55 + vn(e.x * .85) * .45;
  col *= mix(.10, 1., smoothstep(0., mix(20., 36., O), du)) * mix(.55, 1., smoothstep(0., 8., dl)) * (1. - .50 * lash * smoothstep(mix(30., 18., O), 1., du));
  col *= mix(vec3(.17, .15, .19), vec3(1.), smoothstep(.10, .80, O));
  // wet cornea: a window-shaped catchlight that stays with the light, a sky sheen, and the tear line
  vec2 k = e - vec2(21., 23.) - uGz * vec2(6., 4.) + vec2(0., 16. * sh); k.y += k.x * k.x * .012; vec2 kb = abs(k) - vec2(5.5, 1.); float bx = length(max(kb, 0.)) + min(max(kb.x, kb.y), 0.);
  float cl = smoothstep(5.6, 2.4, bx) * (.80 + .20 * smoothstep(-8., 8., k.x)) + .55 * smoothstep(5.2, 1., length(k - vec2(15., -7.))) + .16 * O * smoothstep(15., 2., length((e - vec2(-20., -30.)) * vec2(.7, 1.3)));
  col = mix(col, vec3(1., .985, .955), clamp(cl, 0., 1.) * .93 * smoothstep(2., 11., du) * smoothstep(.16, .62, O));
  col += vec3(.22, .34, .46) * .30 * O * smoothstep(1.05, .2, length((e - vec2(-6., 26.)) / vec2(40., 18.))) * smoothstep(0., 10., du);
  col += vec3(1., .91, .80) * .30 * uWet * smoothstep(.06, .30, O) * smoothstep(2.6, .4, abs(dl - 3.)) * smoothstep(46., 12., abs(e.x - 4.)) * (.45 + .55 * vn(e.x * .22));
  return mix(LINER, col, smoothstep(.05, .19, O));       // the last of the close is only the dark lash line
}
void main() {
  windowClip(); if (vU.x > .499 || ((uLayer < .5 || uLayer > 1.5) && vU.x < -.499)) discard;
  vec2 q = drawnOut(vU); vec2 uv = toUv(q);
  bool isMane = uLayer > .5 && uLayer < 1.5; { vec3 c0 = textureLod(tLayers, uv, 4.).rgb; if ((isMane ? c0.g : uLayer > 1.5 ? c0.b : c0.r) < .003 || textureLod(tMatte, uv, 4.).r < .003) discard; }      // nothing here: stop before any work
  vec4 fl = texture2D(tFlow, uv); vec2 f = fl.rg * 2. - 1.; vec2 pf = vec2(f.y, f.x);      // image-space flow has y down
  vec2 side = normalize(vec2(f.y, f.x) + 1e-5); vec2 along = vec2(f.x, -f.y);
  float w = windAt(q, f) * fl.b * border(q, .09) * uLive;
  vec2 s = q - vec2(-along.y, along.x) * w * .0042 - along * w * .0016;
  // lower jaw: below the lip line the picture slides down; what opens between is the mouth
  float ly = lipY(q.x), d = ly - q.y, g = gapAt(q.x), inMouth = 0., X = (q.x + .5) * 2208., open = smoothstep(.0010, .0045, g);
  if (!isMane && g > .0002 && X > 1340. && d > 0. && d < .3) { float d0 = d - g * jawFall(max(d - g, 0.)); if (d < g) { inMouth = 1.; d0 = 0.; } s.y = ly - max(d0, 0.); }
  if (uLayer > 1.5) { float w1 = smoothstep(.0, .08, texture2D(tHead, uv).r) * smoothstep(.05, .10, distance(q, ${V(EYE)})); s += w1 * .0075 * vec2(vn(q.y * 19. + 4.) - .5, vn(q.x * 23. + 9.) - .5); }      // spots and stripes do not sit where their twins do
  // eye: the lids slide over the ball and take the painted skin with them
  vec2 e = (q - ${V(EYE)}) / ${PXU.toFixed(8)}; float ex = e.x / 60.; float yU0 = 56. - 44. * ex * ex - 9. * ex, yL0 = -60. + 40. * ex * ex - 4. * ex, span = yU0 - yL0;
  float cu = clamp(uBlink + uSquint * .42, 0., 1.), cd = clamp(uBlink + uSquint * .50, 0., 1.), meet = yL0 + .38 * span;
  float yU = mix(yU0 + uWide * 11., meet - 1.5, cu), yL = mix(yL0 - uWide * 3., meet, cd), O = clamp((mix(56. + uWide * 11., -17.4, cu) - mix(-60. - uWide * 3., -15.9, cd)) / 116., 0., 1.); bool inGap = false;
  if (!isMane && span > 0. && e.y < 172. && e.y > -130.) {
    float DU = yU0 - yU, DL = yL - yL0;
    if (e.y >= yU) { float h = e.y - yU, y = h < 24. ? yU0 + h : e.y + DU * pow(clamp(1. - (h - 24.) / max(148. - yU, 1.), 0., 1.), 1.15); s.y += (y - e.y) * ${PXU.toFixed(8)}; }
    else if (e.y <= yL) { float h = yL - e.y, y = h < 16. ? yL0 - h : e.y - DL * clamp(1. - (h - 16.) / max(114. + yL, 1.), 0., 1.); s.y += (y - e.y) * ${PXU.toFixed(8)}; }
    else inGap = true;
  }
  vec2 suv = toUv(s); float bz = exp2(uSoft); vec2 gx0 = dFdx(uv) * bz, gy0 = dFdy(uv) * bz; vec4 ly4 = texture2D(tLayers, suv); vec3 col = textureGrad(tLion, suv, gx0, gy0).rgb; float al = textureGrad(tMatte, suv, gx0, gy0).r; if (uLayer > .5 && uLayer < 1.5) { col = mix(col, textureGrad(tMane, suv, gx0, gy0).rgb, smoothstep(.96, 1., ly4.r)); al = mix(al, ly4.g, smoothstep(.002, .05, ly4.r)); }
  // fur detail and relief light: both vanish at rest
  float fur = textureGrad(tFur, suv, gx0, gy0).r - .502; float lum = dot(col, vec3(.3, .59, .11));
  col *= 1. + fur * uReal * (1.15 - .45 * lum); col += fur * uReal * .05;
  vec2 tx = vec2(1. / 276., 1. / 345.) * 1.5; float zx = texture2D(tHead, uv + vec2(tx.x, 0.)).r - texture2D(tHead, uv - vec2(tx.x, 0.)).r, zy = texture2D(tHead, uv + vec2(0., tx.y)).r - texture2D(tHead, uv - vec2(0., tx.y)).r;
  vec3 n0 = normalize(vec3(-zx / (2. * tx.x) * .8, -zy / (2. * tx.y * 1.25) * .8, 1.)), nw = n0; float cen = (1. - smoothstep(.0, .055, abs(texture2D(tHead, uv).r))) * uTurn; if (!isMane) nw = normalize(nw - dot(nw, SIDE) * SIDE * cen); if (uLayer > 1.5) nw -= 2. * dot(nw, SIDE) * SIDE; vec3 n1 = normalize(isMane ? mix(n0, uMane * n0, texture2D(tHead, uv).a) : uHead * nw);
  vec3 Lk = normalize(vec3(.62, .62, .48)); float dl = max(dot(n1, Lk), 0.) - max(dot(n0, Lk), 0.); col *= 1. + clamp(dl, uLayer > 1.5 ? -.16 : -.38, .30) * .95 * uLive * uRelief;
  if (!isMane) { float bl = clamp((col.b - col.r) * 6., 0., 1.); col = mix(col, vec3(dot(col, vec3(.3, .59, .11))) * vec3(1.04, 1., .95), bl * cen); }      // the painter's blue shadows would double up at the join
  if (uLayer > 1.5) { float w0 = smoothstep(.0, .07, texture2D(tHead, uv).r); float n2 = vn(q.x * 31. + vn(q.y * 23.) * 2.5) * .6 + vn(q.y * 57. + q.x * 40.) * .4; col *= mix(1., (.80 + .22 * n2) * mix(.90, 1., clamp(n1.z * 1.5, 0., 1.)), w0); col = mix(col, col * vec3(.94, .97, 1.05), w0); }      // the far side: its own tone, and a little in shade
  col *= 1. + uReal * .16 * (max(dot(n0, Lk), 0.) - .5);
  float tl = dot(along, normalize(Lk.xy)), sheen = pow(max(1. - tl * tl, 0.), 4.); col += col * sheen * fl.b * uReal * (.12 + .45 * w) * smoothstep(.12, .6, lum);
  col *= 1. - uFeet.z * (.34 * gs(q, uFeet.xy, vec2(.030, .011)) + .16 * gs(q, uFeet.xy + vec2(-.02, -.012), vec2(.06, .028)));      // the insect's contact shadow on the nose
  // mouth interior
  if (!isMane && open > 0. && d > -.016 && d < g + .030 && X > 1340. && X < 1900.) {
    float fp = max(fwidth(q.y) * 2208., 1.), gp = g * 2208., y = d * 2208., v = clamp(y / gp, 0., 1.), up = gp - y;          // pixels of the print: y from the upper lip, up from the lower
    float big = smoothstep(4., 60., gp), xr = mix(1812., 1796., v) - min(15., gp * .17) * sin(3.1416 * v);                              // front of the mouth: hollow, just inside the line from lip to chin
    float lit = smoothstep(1430., 1800., X);
    vec3 mo = mix(vec3(.034, .030, .046), vec3(.17, .066, .066), smoothstep(.25, 1., v) * (.35 + .65 * lit)); mo *= .92 + .14 * vn(X * .03 + v * 2.);
    float tt = (X - 1625.) / 175., vt = .50 + .62 * tt * tt, tg = smoothstep(-.10, .16, v - vt) * step(abs(tt), 1.05);          // tongue
    vec3 tc = mix(vec3(.23, .090, .095), vec3(.47, .205, .195), lit * smoothstep(vt, 1., v)); tc += vec3(.20, .15, .15) * lit * smoothstep(.07, .0, abs(v - vt - .13)) * (.55 + .45 * vn(X * .045 + 2.)); mo = mix(mo, tc * (.90 + .16 * vn(X * .03 + v * 3.)), tg * .9);
    mo = mix(mo, vec3(.135, .070, .076) * (.8 + .5 * lit), smoothstep(9., 2., up) * .85);                                      // gum and lip edge
    mo *= mix(.30, 1., smoothstep(0., 13., y));                                                                                  // shade under the upper lip
    float hT = min(gp * .74, 40.), h = up / hT, wT = 8.4 * pow(clamp(1. - h, 0., 1.), .72), cx = X - 1764. + 3.5 * h * h;       // lower canine, curving back
    float tooth = smoothstep(.55 * fp, -.55 * fp, abs(cx) - wT) * step(h, 1.) * smoothstep(10., 26., gp);
    vec3 iv = mix(vec3(.66, .54, .38), vec3(.93, .89, .79), smoothstep(.05, .55, h)) * (.72 + .30 * smoothstep(-6., 4., cx)) * mix(.45, 1., smoothstep(4., 20., y)); iv += .22 * smoothstep(2.2, .4, abs(cx - 1.6)) * smoothstep(.15, .5, h) * smoothstep(1., .7, h);
    mo = mix(mo, iv, tooth);
    
    // in front of it open air: the far lip and the chin both curve away from the opening (while the lips barely part, the fur just stretches)
    float aa = .7 * fp + .5, ms = max(smoothstep(xr + aa, xr - aa, X), uTurn), air = smoothstep(7., 22., gp), q1 = smoothstep(1806., 1852., X), q2 = clamp((X - 1792.) / 62., 0., 1.), hr = (vn(X * .33) - .5) * 5. * q2;
    float hole = smoothstep(-24. * q1 - aa, -24. * q1 + aa, y) * smoothstep(-58. * q2 * q2 + hr - aa, -58. * q2 * q2 + hr + aa, up) * (1. - ms);
    if (inMouth > 0.) col = mix(col, mix(mo, LIPC, smoothstep(xr - 9., xr - 2., X) * .85), open * ms * smoothstep(-.4 * fp, 2.2 * fp, y));
    else if (d >= g) { float rim = smoothstep(10., 0., y - gp) * open * smoothstep(1812., 1786., X); col *= mix(vec3(1.), vec3(.40, .34, .37), rim); }
    al *= 1. - hole * air * (1. - uTurn);
  }
  if (!isMane && uEyeLive > 0. && span > 0. && abs(e.y) < 90.) {
    float fe = max(fwidth(e.y) * 2.1, 3.), cn = smoothstep(0., 12., span); if (inGap) col = mix(col, LINER, uEyeLive * cn);
    float m = smoothstep(yU + fe * .25, yU - fe, e.y) * smoothstep(yL - fe * .25, yL + fe, e.y) * cn * uEyeLive; if (m > 0.) col = mix(col, eyeball(e, yU, yL, O), m);
    float ll = smoothstep(.34, .06, O) * exp(-pow((e.y - .5 * (yU + yL)) / 5.5, 2.)) * cn * uEyeLive; col = mix(col, LINER * .8, ll * .9);      // lashes meet
  }
  float lat = texture2D(tHead, uv).r; if (!isMane) al *= mix(1., smoothstep(-.0035, -.0005, lat), smoothstep(.35, 1., uTurn) * smoothstep(${px(0,560)[1].toFixed(4)}, ${px(0,860)[1].toFixed(4)}, q.y));
  if (!isMane) al *= uLayer > 1.5 ? smoothstep(.3, .62, ly4.b) * smoothstep(0., .35, uTurn) : mix(ly4.r, 1., step(.997, ly4.r));
  float ov = vU.y - HH; if (ov > 0.) al *= smoothstep(1., .55, ov / (.028 + .055 * vn(vU.x * 70. - ov * 90.) + .035 * vn(vU.x * 23.)));      // above the painting the crown ends in loose hair
  gl_FragColor = finish(col, al) * uOpacity; if (al < .012) discard;
}`;

const lionVert = /* glsl */`
${WARP}
varying vec2 vU; varying vec3 vP;
void main() { vU = position.xy * 1.6; vec4 sh = texture2D(tHead, toUv(clamp(vU, vec2(-.496, -HH + .004), vec2(.496, HH - .004)))); vP = place(vU, sh, 0.); gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.); }`;

const strandVert = /* glsl */`
${WARP}
attribute vec4 a01, a23, a45, a67, aM, aC0, aC1, aC2; uniform float uWhisk, uPxSize;
varying vec4 vC; varying vec3 vP; varying vec3 vW;       // vW: across (pixels), half width drawn solid (pixels)
vec2 un(vec2 q) { vec2 p = vec2(q.x * 3008. - 400., q.y * 3560. - 400.); return vec2(p.x / 2208. - .5, HH - p.y / 2208.); }
vec2 pt(int i) { return un(i <= 0 ? a01.xy : i == 1 ? a01.zw : i == 2 ? a23.xy : i == 3 ? a23.zw : i == 4 ? a45.xy : i == 5 ? a45.zw : i == 6 ? a67.xy : a67.zw); }
vec2 curve(float u) {                                     // smooth curve through the eight traced points
  float t = clamp(u, 0., 1.) * 7.; int i = int(min(floor(t), 6.)); float f = t - float(i); vec2 p0 = pt(i - 1), p1 = pt(i), p2 = pt(i + 1), p3 = pt(min(i + 2, 7));
  return .5 * ((2. * p1) + (p2 - p0) * f + (2. * p0 - 5. * p1 + 4. * p2 - p3) * f * f + (3. * p1 - p0 - 3. * p2 + p3) * f * f * f);
}
vec2 hair(float t, float kind, vec2 r, vec2 d) {
  vec2 p = curve(t), n = vec2(-d.y, d.x); float ph = aM.z * 6.283;
  if (kind > .6) { float a = uWhisk * t * .9 + sin(uTime * 1.7 + ph * 3.) * .03 * t * uLive; vec2 e = p - r; a *= r.x > .33 ? -1. : 1.; p = r + vec2(cos(a) * e.x + sin(a) * e.y, -sin(a) * e.x + cos(a) * e.y); }
  else { float w = windAt(p, d), A = t * t * aM.y * 1.275 * border(p, .10) * uLive; p += n * A * (w * .030 + .011 * uWind * sin(uTime * (2. + aM.z * 2.2) + ph - t * 2.6)); p -= d * A * abs(w) * .004;
    float dd = lipY(p.x) - p.y; if (p.x > ${px(1340,0)[0].toFixed(4)} && dd > 0. && dd < .3) p.y -= gapAt(p.x) * jawFall(dd); }
  return p;
}
void main() {
  float kind = aM.w, u = position.x; vec2 r = pt(0), dr = normalize(pt(7) - r + 1e-5);
  vec2 p = hair(u, kind, r, dr), q0 = hair(max(u - .03, 0.), kind, r, dr), q1 = hair(min(u + .03, 1.), kind, r, dr), d = normalize(q1 - q0 + 1e-6), n = vec2(-d.y, d.x);
  // true width, then at least 1.25 px on screen with the missing coverage taken out of the opacity
  float wd = aM.x * 12.75 / 2208. * (kind > .6 ? 1.0 * smoothstep(-.02, .10, u) * mix(1., .10, pow(u, .85)) : (kind > .2 ? .9 : 1.) * smoothstep(0., .2, u) * pow(1. - u, .55) * 1.35);
  float ps = uPxSize * (1. + .55 * uTurn), wp = wd / ps, dw = max(wp, 1.25), hw = dw * .5 + .75; p += n * position.y * hw * ps;      // turned hair is foreshortened: keep it wide enough to draw whole
  vec4 sh = texture2D(tHead, toUv(clamp(kind > .6 ? r : p, vec2(-.499, -HH + .001), vec2(.499, HH - .001))));
  vP = place(p, sh, kind > .6 ? .02 * u : kind > .2 ? .004 * u : .016 * sin(u * 3.14) * aM.y);
  vec3 c = u < .45 ? mix(aC0.rgb, aC1.rgb, u / .45) : mix(aC1.rgb, aC2.rgb, (u - .45) / .55);
  float lr = texture2D(tHead, toUv(clamp(r, vec2(-.499, -HH + .001), vec2(.499, HH - .001)))).r; bool onHeadS = uLayer < .5 || uLayer > 1.5; float keep = onHeadS ? mix(1., smoothstep(-.006, -.001, lr), smoothstep(.35, 1., uTurn) * smoothstep(${px(0,560)[1].toFixed(4)}, ${px(0,860)[1].toFixed(4)}, r.y)) : 1.; if (uLayer > 1.5) c *= mix(1., .80 + .22 * aM.z, smoothstep(0., .07, lr));
  if (kind > .6) c *= mix(vec3(.50, .40, .34), vec3(1.), smoothstep(.0, .16, u));
  float a = kind > .6 ? .92 * smoothstep(0., .07, u) * smoothstep(1., .55, u) : smoothstep(0., .22, u) * smoothstep(1., .62, u) * (kind > .2 ? .5 : .78);
  vC = vec4(c, a * keep * min(wp / dw, 1.)); vW = vec3(position.y * hw, dw * .5, 0.); gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.); gl_Position.z -= .0022 * gl_Position.w;
}`;
const strandFrag = /* glsl */`
precision highp float; ${CLIP}
uniform float uStrands, uOpacity; varying vec4 vC; varying vec3 vW;
void main() { windowClip(); float x = abs(vW.x), cov = clamp(vW.y + .5 - x, 0., 1.); float a = vC.a * uStrands * uOpacity * cov; vec3 c = vC.rgb * (1.10 - .20 * min(1., x / max(vW.y, .01))); gl_FragColor = finish(c, a); if (a < .004) discard; }`;

const skyVert = /* glsl */`
uniform vec3 uCam; uniform float uRelief, uDref; varying vec2 vU; varying vec3 vP;
void main() { vU = position.xy * 4.; float z = -.95 * uRelief; vP = vec3(vU * (1. - z / uDref), z); gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.); }`;
const skyFrag = /* glsl */`
precision highp float; ${CLIP}
uniform sampler2D tSky; uniform float uOpacity, uTime, uLive, uRelief, uKey; varying vec2 vU;
void main() { windowClip(); vec2 uv = vec2(vU.x + .5, vU.y / ${ASPECT.toFixed(5)} + .5); vec2 e = min(uv, 1. - uv); float b = smoothstep(0., .1, min(e.x, e.y)) * uLive;
  uv += b * .0022 * vec2(sin(uv.y * 9. + uTime * .5), cos(uv.x * 8. - uTime * .4)); uv = clamp(uv, vec2(.02 * uRelief), vec2(1. - .02 * uRelief)); /* past the painting the last strokes simply run on */ float out1 = max(abs(vU.x) - .5, abs(vU.y) - ${HH.toFixed(5)}); vec3 c = texture2D(tSky, uv, uSoft).rgb; if (out1 > -.07) { vec3 w = vec3(0.); for (int i = -3; i <= 3; i++) w += textureLod(tSky, clamp(uv + vec2(-.06, float(i) * .075), vec2(.06), vec2(.94)), 7.).rgb / 7.; c = mix(c, w, smoothstep(-.07, .05, out1) * uRelief); }
  if (uKey > .5) c = vec3(1., 0., 1.); gl_FragColor = finish(c, 1.) * uOpacity; }`;

export async function createLion({ mobile = false, onEvent = () => {} } = {}) {
  const A = new URL('../assets/', import.meta.url).href;
  const tl = new THREE.TextureLoader();
  const tex = async (n, mip = true) => { const t = await retry(() => tl.loadAsync(A + n)); t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.generateMipmaps = mip; t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.anisotropy = mip ? 4 : 1; return t; };
  const bytes = (n) => retry(() => fetch(A + n).then((r) => { if (!r.ok) throw new Error(n); return r.arrayBuffer(); }));
  const [tLion, tMatte, tFur, tSky, tMane, tFlow, tLayers, headBin, bin] = await Promise.all([tex('lion.jpg'), tex('matte.png'), tex('fur.jpg'), tex('sky.jpg'), tex('mane.jpg'), tex('flow.png', false), tex('layers.png'), bytes('head.bin'), retry(() => fetch(A + 'strands.bin').then((r) => { if (!r.ok) throw new Error('strands'); return r.arrayBuffer(); }))]);
  const hd = new Uint16Array(headBin), tHead = new THREE.DataTexture(hd, 276, 345, THREE.RGBAFormat, THREE.HalfFloatType); tHead.minFilter = tHead.magFilter = THREE.LinearFilter; tHead.wrapS = tHead.wrapT = THREE.MirroredRepeatWrapping; tHead.needsUpdate = true;
  const P = [-0.10, px(0, 1330)[1]];
  const U = {
    tLion: { value: tLion }, tMatte: { value: tMatte }, tFur: { value: tFur }, tSky: { value: tSky }, tHead: { value: tHead }, tMane: { value: tMane }, tLayers: { value: tLayers }, tFlow: { value: tFlow },
    uHead: { value: new THREE.Matrix3() }, uMane: { value: new THREE.Matrix3() }, uDref: { value: 2.2 }, uG0: { value: new THREE.Vector3(1, 1, 1) }, uGx: { value: new THREE.Vector3() }, uGy: { value: new THREE.Vector3() }, uOff: { value: new THREE.Vector3() }, uFeather: { value: 0.0015 }, uSoft: { value: 0 }, uNoise: { value: 0 }, uSeed: { value: 0 }, uTurn: { value: 0 }, uKey: { value: 0 }, uHeadT: { value: new THREE.Vector3() }, uPivot: { value: new THREE.Vector3(P[0], P[1], -0.50) }, uCam: { value: new THREE.Vector3(0, 0, 2) },
    uRelief: { value: 0 }, uTime: { value: 0 }, uWind: { value: 1 }, uGust: { value: 0 }, uLive: { value: 0 }, uEar: { value: new THREE.Vector2() }, uBrow: { value: 0 }, uFrown: { value: 0 }, uSniff: { value: 0 }, uNostril: { value: 0 },
    uLip: { value: 0 }, uBreath: { value: 0 }, uJaw: { value: 0 }, uFan: { value: new THREE.Vector4(0, 0, 0, 0) }, uReal: { value: 0 }, uEyeLive: { value: 0 }, uOpacity: { value: 1 },
    uGaze: { value: new THREE.Vector3() }, uFeet: { value: new THREE.Vector3(0, 0, 0) }, uPupil: { value: 0.33 }, uBlink: { value: 0 }, uWide: { value: 0 }, uSquint: { value: 0 }, uWet: { value: 1 }, uWhisk: { value: 0 }, uPxSize: { value: 0.001 }, uStrands: { value: 0 },
  };
  const mat = (v, f, layer, depth = true) => new THREE.ShaderMaterial({ vertexShader: v, fragmentShader: f, uniforms: { ...U, uLayer: { value: layer } }, transparent: true, depthTest: depth, depthWrite: depth, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  const group = new THREE.Group(), plane = new THREE.PlaneGeometry(1, ASPECT, mobile ? 120 : 180, mobile ? 150 : 225), hairs = [];
  const put = (m, o, clear) => { m.renderOrder = o; m.frustumCulled = false; if (clear) m.onBeforeRender = (r) => { r.state.buffers.depth.setMask(true); r.clearDepth(); }; group.add(m); return m; };
  put(new THREE.Mesh(new THREE.PlaneGeometry(1, ASPECT), mat(skyVert, skyFrag, 0, false)), 1);
  const N = bin.byteLength / 48, src = new Uint8Array(bin), SEG = mobile ? 10 : 15, vp = [], ix = []; for (let i = 0; i <= SEG; i++) { vp.push(i / SEG, -1, 0, i / SEG, 1, 0); if (i < SEG) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); }
  const hair = (want, layer, order) => { const id = []; for (let i = 0; i < N; i++) if (want(src[i * 48 + 39], i)) id.push(i); const buf = new Uint8Array(id.length * 48); id.forEach((i, k) => buf.set(src.subarray(i * 48, i * 48 + 48), k * 48)); const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(vp, 3)); g.setIndex(ix);
    const b16 = new THREE.InstancedInterleavedBuffer(new Uint16Array(buf.buffer), 24), b8 = new THREE.InstancedInterleavedBuffer(buf, 48); ['a01', 'a23', 'a45', 'a67'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(b16, 4, i * 4, true))); ['aM', 'aC0', 'aC1', 'aC2'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(b8, 4, 32 + i * 4, true)));
    g.instanceCount = id.length; const M = mat(strandVert, strandFrag, layer); M.depthWrite = false; hairs.push({ g, n: id.length, m: put(new THREE.Mesh(g, M), order) }); return hairs[hairs.length - 1]; };
  const farSheet = put(new THREE.Mesh(plane, mat(lionVert, lionFrag, 2)), 2, true), farHair = hair((f, i) => f === 255 && (i % 2 || !mobile && i % 3), 2, 3);
  put(new THREE.Mesh(plane, mat(lionVert, lionFrag, 1)), 4, true); hair((f) => f === 0, 1, 5); put(new THREE.Mesh(plane, mat(lionVert, lionFrag, 0)), 6, true); hair((f) => f > 0, 0, 7);
  // the same surface on the CPU, for whatever sits on the head
  const hAt = (x, y, c) => { const u = clamp((x + 0.5) * 276 - 0.5, 0, 275), v = clamp((y + HH) / ASPECT * 345 - 0.5, 0, 344); return THREE.DataUtils.fromHalfFloat(hd[(Math.round(v) * 276 + Math.round(u)) * 4 + c]); };
  const restAt = (x, y, out) => { const D = U.uDref.value, r = U.uRelief.value, z = (hAt(x, y, 0) + SB * (x - P[0]) + CB * -0.5) / (CB + SB * x / D) * r; return out.set(x * (1 - z / D), y * (1 - z / D), z); };
  const onHead = (v) => { const r = U.uRelief.value; v.x -= P[0]; v.y -= P[1]; v.z += 0.5 * r; v.applyMatrix3(U.uHead.value); v.x += P[0]; v.y += P[1]; v.z -= 0.5 * r; return v.add(U.uHeadT.value); };

  // ------------------------------------------------------------------ behaviour
  const r = rng(77), eyeW = new THREE.Vector3(EYE[0], EYE[1], -0.04), lag = { yaw: [0, 0], pitch: [0, 0], roll: [0, 0] }, mq = new THREE.Matrix4(), ax = new THREE.Vector3(), LIM = { toward: 0.66, away: 0.33, up: 0.40, down: 0.44, seenMax: 0.80, seenMin: -0.62, seenUp: 0.60, seenDown: 0.62 }, tmp = new THREE.Vector3(), m4 = new THREE.Matrix4(), eu = new THREE.Euler();
  const S = { t: 0, yaw: [0, 0], pitch: [0, 0], roll: [0, 0], gx: 0, gy: 0, gtx: 0, gty: 0, sac: 0, arouse: 0, startle: 0, content: 0, sniffT: -1, sniffAmt: 0, blinkT: -1, blinkDur: 0.26, blinkDepth: 1, nextBlink: 2.6, earT: -1, nextEar: 5, earX: [0, 0], jaw: 0, chuff: -1,
    hx: 0, hy: 0, hd: 0.8, breath: 0, brow: 0, frown: 0, wide: 0, squint: 0, pupil: 0.33, whisk: [0, 0], recoil: [0, 0], ramp: 0, lookAt: 'butterfly' };
  const blink = (dur = 0.26, depth = 1) => { if (S.blinkT < 0) { S.blinkT = 0; S.blinkDur = dur; S.blinkDepth = depth; } };
  const sniff = (amt = 1) => { S.sniffT = 0; S.sniffAmt = amt; onEvent('sniff', { amt }); };
  const NB = px(1690, 1112);
  const api = {
    group, U, S, LIM, restAt, hAt, nose: { pos: new THREE.Vector3(), q: new THREE.Quaternion(), k: 1 },
    event(n) {
      if (n === 'launch') { S.startle = 1; blink(0.22); S.recoil[1] -= 1.8; onEvent('startle'); }
      else if (n === 'dart') { S.startle = Math.max(S.startle, 0.75); blink(0.2); S.recoil[1] -= 1.1; }
      else if (n === 'land') { sniff(0.8); S.content = 0.01; }
      else if (n === 'wake') sniff(0.55);
      else if (n === 'poke') { if (r() < 0.5) { blink(0.75); S.content = Math.max(S.content, 0.4); } else { sniff(1.1); S.earT = 0; } }
      else if (n === 'sniff') sniff(1);
    },
    reset() { for (const k in lag) lag[k][0] = lag[k][1] = 0; Object.assign(S, { t: 0, deep: 0, yaw: [0, 0], pitch: [0, 0], roll: [0, 0], gx: 0, gy: 0, gtx: 0, gty: 0, sac: 0, arouse: 0, startle: 0, content: 0, sniffT: -1, blinkT: -1, nextBlink: 2.6, earT: -1, nextEar: 5, earX: [0, 0], jaw: 0, chuff: -1, brow: 0, frown: 0, wide: 0, squint: 0, pupil: 0.33, whisk: [0, 0], recoil: [0, 0], ramp: 0 }); },
    // bf: { pos (picture units), vel, onNose, visible, flap }, cam: viewer position in picture units
    step(dt, bf, cam, calm) {
      S.t += dt; S.deep = calm ? Math.max(0, (S.deep || 0) - dt / 0.9) : (bf.real === undefined || bf.real > 0.97) ? Math.min(1, (S.deep || 0) + dt / 2.2) : S.deep || 0; if (!(S.deep > 0.02)) U.uDref.value = clamp(cam.z, 0.7, 5); S.ramp = calm ? Math.max(0, S.ramp - dt / 1.4) : Math.min(1, S.ramp + dt / 1.8);
      const near = bf.pos.distanceTo(eyeW), behind = bf.pos.z > cam.z - 0.05;
      const T = behind ? cam : bf.pos; tmp.copy(T).sub(eyeW); const ln = tmp.length(); tmp.divideScalar(ln || 1);
      const az = Math.atan2(tmp.z, tmp.x), el = Math.asin(clamp(tmp.y, -1, 1));
      const AZ0 = 25 * Math.PI / 180;                                              // where the painted head points, measured from the wall towards you
      const speed = bf.vel.length();
      S.arouse = damp(S.arouse, bf.onNose ? 0.35 : clamp(0.45 + speed * 0.16 + (near < 0.8 ? 0.25 : 0), 0, 1), 2.2, dt);
      S.startle = Math.max(0, S.startle - dt / 1.5); S.content = S.content > 0 ? (bf.onNose ? Math.min(1, S.content + dt / 2.4) : Math.max(0, S.content - dt / 0.8)) : 0;
      const quiet = bf.onNose ? 0.35 : 1;
      // head follows late and heavy; the eyes have already got there
      const soft = (v, lo, hi) => (v > 0 ? hi * Math.tanh(v / hi) : -lo * Math.tanh(-v / lo)), L = LIM;                    // ease into the end of the neck's range
      // where the viewer stands counts as much as how far he turns: together they decide which side of him is seen
      const vh = Math.atan2(cam.x - P[0], cam.z + 0.45), vv = Math.atan2(cam.y - P[1], cam.z + 0.45); api.view = [vh, vv];
      const inYaw = (v) => clamp(v, Math.min(L.toward, Math.max(-L.away, L.seenMin - vh)), Math.max(-L.away, Math.min(L.toward, L.seenMax - vh))), inPit = (v) => clamp(v, Math.min(L.up, Math.max(-L.down, vv - L.seenDown)), Math.max(-L.down, Math.min(L.up, vv + L.seenUp)));
      const yawT = inYaw(bf.onNose ? 0.05 : soft((az - AZ0) * 0.92, L.away, L.toward)), pitT = inPit(bf.onNose ? -0.05 : soft(el * 0.85, L.down, L.up)), rolT = bf.onNose ? 0.03 : clamp(0.20 * yawT * Math.sign(el) * Math.min(1, Math.abs(el) * 2) + 0.07 * Math.sin(S.t * 0.31), -0.16, 0.16);
      spring(S.yaw, yawT, 4.2, 0.78, dt); spring(S.pitch, pitT, 4.4, 0.78, dt); spring(S.roll, rolT, 2.8, 0.9, dt); spring(S.recoil, 0, 9, 0.55, dt); for (const k of ['yaw', 'pitch', 'roll']) spring(lag[k], S[k][0], 5.2, 0.42, dt);
      // what the head has not covered, the eyes do (mirrored for the far eye)
      const ra = az - AZ0 - S.yaw[0], gx = clamp(-ra / 0.75 + (bf.onNose ? 0.2 : 0), -1, 1), gy = clamp((el - S.pitch[0]) / 0.55, -1, 1);
      const err = Math.hypot(gx - S.gtx, gy - S.gty); S.sac -= dt;
      if ((err > 0.13 && S.sac <= 0) || err > 0.5) { S.gtx = gx + (r() - 0.5) * 0.05; S.gty = gy + (r() - 0.5) * 0.05; S.sac = 0.16 + r() * 0.22; if (err > 0.95 && r() < 0.5) blink(0.2); }
      else { S.gtx = damp(S.gtx, gx, 5, dt); S.gty = damp(S.gty, gy, 5, dt); }                         // smooth pursuit between jumps
      S.gx = damp(S.gx, S.gtx, 55, dt); S.gy = damp(S.gy, S.gty, 55, dt);
      // blinks
      S.nextBlink -= dt; if (S.nextBlink < 0) { blink(S.content > 0.6 ? 1.7 : 0.25 + r() * 0.08, 1); S.nextBlink = S.content > 0.6 ? 2.6 + r() * 1.5 : 2.4 + r() * 4; }
      let bk = 0; if (S.blinkT >= 0) { S.blinkT += dt; const u = S.blinkT / S.blinkDur; if (u >= 1) S.blinkT = -1; else bk = S.blinkDepth * (u < 0.35 ? ss(0, 0.35, u) : 1 - ss(0.5, 1, u)); }
      // sniff: three quick pulls through the nose
      let sn = 0, ns = 0; if (S.sniffT >= 0) { S.sniffT += dt; const u = S.sniffT / 1.15; if (u >= 1) S.sniffT = -1; else { const e = Math.sin(Math.PI * u) ** 0.7; sn = e * (0.45 + 0.55 * Math.sin(S.sniffT * 2 * Math.PI * 3.4)) * S.sniffAmt; ns = e * (0.55 + 0.45 * Math.sin(S.sniffT * 2 * Math.PI * 3.4 + 0.9)) * S.sniffAmt; } }
      // ears
      S.nextEar -= dt; if (S.nextEar < 0) { S.earT = 0; S.nextEar = 3.5 + r() * 5; }
      let fl = 0; if (S.earT >= 0) { S.earT += dt; const u = S.earT / 0.42; if (u >= 1) S.earT = -1; else fl = Math.sin(u * Math.PI * 3) * (1 - u) * 0.10; }
      spring(S.earX, -0.16 * S.arouse * (1 - S.startle) + 0.22 * S.startle + 0.05 * S.content, 13, 0.6, dt);
      const bp = S.t * 2 * Math.PI / 4.3 + 0.3 * Math.sin(S.t * 0.23), br = 0.5 - 0.5 * Math.cos(bp); S.breath = br; api.breathRate = Math.sin(bp);
      S.brow = damp(S.brow, 0.75 * S.arouse + 0.9 * S.startle - 0.25 * S.content, 6, dt); S.frown = damp(S.frown, bf.onNose && S.content < 0.3 ? 0.35 : near < 0.55 && !bf.onNose ? 0.3 : 0, 4, dt);
      S.wide = damp(S.wide, S.startle * 1.2 + (bf.onNose ? 0 : 0.35 * S.arouse), 12, dt); S.squint = damp(S.squint, S.content * 0.74, 2.5, dt);
      S.pupil = damp(S.pupil, 0.30 + 0.17 * S.arouse + 0.16 * S.startle - 0.03 * S.content, S.startle > 0.3 ? 7 : 2.5, dt);
      spring(S.whisk, 0.10 * S.arouse + 0.34 * S.startle + sn * 0.16 - 0.05 * S.content, 14, 0.5, dt);
      S.jaw = damp(S.jaw, S.startle > 0.2 ? 0.88 * S.startle : (S.t % 19 > 14.5 && S.t % 19 < 17.5 && !bf.onNose ? 0.40 : 0), 5, dt); if (S.jaw < 0.004) S.jaw = 0;
      S.lip = damp(S.lip || 0, 0.9 * S.content + 0.25 * S.arouse - 0.4 * S.startle, 3, dt);
      // write uniforms
      const k = S.ramp, kk = ss(0, 1, k);
      U.uTime.value = S.t; U.uLive.value = kk; U.uReal.value = ss(0.1, 1, k); U.uEyeLive.value = ss(0, 0.45, k); U.uStrands.value = ss(0.2, 1, k);
      U.uRelief.value = ss(0, 1, S.deep); const kd = U.uRelief.value, aim = (m, y, p, r) => { m.makeRotationY(-y); mq.makeRotationAxis(ax.set(-SB, 0, CB), p); m.multiply(mq); mq.makeRotationAxis(ax.set(CB, 0, SB), r); return m.multiply(mq); };
      aim(m4, (S.yaw[0] + S.recoil[0] * 0.14) * kd, (S.pitch[0] - S.recoil[0] * 0.30 + (br - 0.5) * 0.012 + sn * 0.010) * kd, S.roll[0] * kd); U.uHead.value.setFromMatrix4(m4); api.nose.q.setFromRotationMatrix(m4); aim(m4, lag.yaw[0] * kd, lag.pitch[0] * kd, lag.roll[0] * kd); U.uMane.value.setFromMatrix4(m4);
      U.uHeadT.value.set(0, br * 0.004 * kd, 0); onHead(restAt(0.385, px(0, 1430)[1], tmp)); if (tmp.z > -0.035 * kd) U.uHeadT.value.z = -0.035 * kd - tmp.z;      // the neck draws back so the nose never passes the glass
      onHead(restAt(EYE[0], EYE[1], eyeW)); { const seen = S.yaw[0] + (api.view ? api.view[0] : 0); U.uTurn.value = ss(0.20, 0.36, seen) * ss(0.3, 0.8, kd); farSheet.visible = farHair.m.visible = U.uTurn.value > 0.001; }      // the far half only exists when it can be seen
      { const c0 = px(1735, 1010), zc = restAt(NB[0], NB[1], tmp).z + 0.012 * kd, k1 = 1 - zc / U.uDref.value; api.nose.k = k1; onHead(api.nose.pos.set(c0[0] * k1, c0[1] * k1, zc)); api.nose.pos.y += 0.004 * sn * kk; }
      U.uFeet.value.set(NB[0] + 0.012, NB[1] - 0.004, bf.onNose ? ss(0.2, 1, bf.real || 0) * kk : 0);
      U.uEar.value.set((S.earX[0] + fl) * 1.22 * kk, clamp(S.earX[0] * 3.4, 0, 1.2) * kk); U.uBrow.value = S.brow * 1.22 * kk; U.uFrown.value = S.frown * 1.2 * kk; U.uSniff.value = sn * 1.18 * kk; U.uNostril.value = (ns * 0.8 + 0.18 * br + S.startle * 0.6) * kk;
      U.uLip.value = S.lip * 1.22 * kk; U.uBreath.value = (br - 0.2) * kk; U.uJaw.value = S.jaw * kk; U.uWhisk.value = S.whisk[0] * kk;
      U.uGaze.value.set(S.gx * kk, S.gy * kk, -S.gx * kk); U.uPupil.value = S.pupil; U.uBlink.value = bk; U.uWide.value = S.wide * kk; U.uSquint.value = S.squint * kk;
      U.uGust.value = 0.5 + 0.5 * Math.sin(S.t * 0.37) * Math.sin(S.t * 0.83); U.uFan.value.set(bf.pos.x, bf.pos.y, bf.pos.z, (bf.onNose ? bf.flap * 0.4 : bf.flap) * clamp(0.5 - bf.pos.z, 0, 0.5) * 2 * kk);
    },
    setDetail(k) { for (const h of hairs) h.g.instanceCount = Math.round(h.n * clamp(k, 0.3, 1)); },
    setView(cam, pxSize) { U.uCam.value.copy(cam); U.uPxSize.value = pxSize; },
    setOpacity(o) { U.uOpacity.value = o;  },
    hit(p) { return Math.abs(p.x) < 0.5 && Math.abs(p.y) < HH && p.x < 0.40; },
    eye: eyeW,
  };
  return api;
}
