import * as THREE from 'three';
import { CFG, ASPECT, px, clamp, ss, damp, spring, rng, retry } from './config.js';

// The painted lion as a relief that really turns, behind the picture plane.
// All image work happens in display (sRGB) values so that, at rest, the output IS the print.
const HH = ASPECT / 2;
const V = (a) => `vec2(${a[0].toFixed(5)}, ${a[1].toFixed(5)})`;

const WARP = /* glsl */`
uniform sampler2D tShape, tFlow;
uniform mat3 uHead; uniform vec3 uHeadT, uPivot, uCam; uniform float uRelief, uTime, uWind, uGust, uLive;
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
vec2 faceWarp(vec2 p, vec3 sh) {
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
vec3 place(vec2 p, vec3 sh, float lift) {
  float b = border(p, .13);
  float z = -(1. - sh.r) * ${CFG.relief.toFixed(3)} - .012 + lift;
  vec2 q = faceWarp(p, sh);
  vec3 P = vec3(q, z), R = uHead * (P - uPivot) + uPivot + uHeadT;
  P = mix(P, R, sh.g);
  P.z = min(P.z, -.004) * b * uRelief;
  float D = clamp(uCam.z, .5, 6.); P.xy *= (D - P.z) / D;           // head-on, depth never moves the picture
  return P;
}`;

// keep everything inside the picture: cut where the view ray crosses the wall outside the frame
const CLIPF = /* glsl */`
varying vec3 vP;
void windowClip() { vec2 w = uCam.xy + (vP.xy - uCam.xy) * (uCam.z / (uCam.z - vP.z)); if (abs(w.x) > .5 || abs(w.y) > ${HH.toFixed(5)}) discard; }`;
const CLIP = 'uniform vec3 uCam;' + CLIPF;

const EYE = px(1238, 960), PXU = 1 / 2208;

const lionFrag = /* glsl */`
precision highp float;
${WARP}
${CLIPF}
uniform sampler2D tLion, tMatte, tFur; uniform float uReal, uEyeLive, uOpacity; uniform vec2 uGaze; uniform vec3 uFeet; uniform float uPupil, uBlink, uWide, uSquint, uWet;
varying vec2 vU;
float h11(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float vn(float x) { float i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(h11(i), h11(i + 1.), f); }
const vec3 LIPC = vec3(.085, .055, .062);
const vec3 LINER = vec3(.052, .043, .058);               // the painted black rim of the eye
vec3 eyeball(vec2 e, float yU, float yL, float O) {      // e: pixels of the print, from the eye's centre, y up ; O: how open, 0..1
  float sh = 1. - O;
  vec2 c = uGaze * vec2(27., 15.) - vec2(0., 11. * sh); vec2 d = e - c; d.x /= 1. - .16 * abs(uGaze.x);
  float R = 57., r = length(d) / R, a = atan(d.y, d.x);
  // iris: painted palette, with fibres
  vec3 lo = vec3(.945, .715, .315), mi = vec3(.80, .47, .20), hi = vec3(.48, .27, .18);
  float ty = clamp((d.y + 52.) / 100., 0., 1.); vec3 iris = mix(lo, mi, smoothstep(.12, .56, ty)); iris = mix(iris, hi, smoothstep(.52, .95, ty));
  float fb = vn(a * 23. + 9.) * .5 + vn(a * 51. + r * 3.) * .32 + vn(a * 97.) * .18; iris *= .78 + .44 * mix(.5, fb, smoothstep(.2, .5, r));
  iris = mix(iris, vec3(.98, .80, .42), .34 * smoothstep(.62, .36, r) * smoothstep(.2, .34, r) * (.4 + .6 * fb));
  iris = mix(iris, vec3(1., .86, .55), .55 * smoothstep(.70, .86, r) * smoothstep(1.0, .88, r) * smoothstep(.45, .0, ty));
  iris *= mix(1., .32, smoothstep(.80, 1.0, r));
  vec2 pc = d - uGaze * vec2(5., 3.); float pr = length(pc * vec2(1.04, .98)) / R; iris = mix(vec3(.028, .026, .038), iris, smoothstep(uPupil - .045, uPupil + .045, pr));
  vec3 scl = mix(vec3(.30, .20, .16), vec3(.50, .37, .30), smoothstep(1.9, 1.1, r)) * (.75 + .25 * vn(a * 40.));
  vec3 col = mix(iris, scl * .62, smoothstep(.97, 1.07, r));
  // the upper lid and its lashes shade the ball: the lower the lid, the deeper the shade
  float du = yU - e.y, dl = e.y - yL; float lash = vn(e.x * .30 + 3.) * .55 + vn(e.x * .85) * .45;
  col *= mix(.10, 1., smoothstep(0., mix(20., 36., O), du)) * mix(.55, 1., smoothstep(0., 8., dl)) * (1. - .50 * lash * smoothstep(mix(30., 18., O), 1., du));
  col *= mix(vec3(.17, .15, .19), vec3(1.), smoothstep(.10, .80, O));
  // wet cornea: a window-shaped catchlight that stays with the light, a sky sheen, and the tear line
  vec2 k = e - vec2(21., 23.) - uGaze * vec2(6., 4.) + vec2(0., 16. * sh); k.y += k.x * k.x * .012; vec2 kb = abs(k) - vec2(5.5, 1.); float bx = length(max(kb, 0.)) + min(max(kb.x, kb.y), 0.);
  float cl = smoothstep(5.6, 2.4, bx) * (.80 + .20 * smoothstep(-8., 8., k.x)) + .55 * smoothstep(5.2, 1., length(k - vec2(15., -7.))) + .16 * O * smoothstep(15., 2., length((e - vec2(-20., -30.)) * vec2(.7, 1.3)));
  col = mix(col, vec3(1., .985, .955), clamp(cl, 0., 1.) * .93 * smoothstep(2., 11., du) * smoothstep(.16, .62, O));
  col += vec3(.22, .34, .46) * .30 * O * smoothstep(1.05, .2, length((e - vec2(-6., 26.)) / vec2(40., 18.))) * smoothstep(0., 10., du);
  col += vec3(1., .91, .80) * .30 * uWet * smoothstep(.06, .30, O) * smoothstep(2.6, .4, abs(dl - 3.)) * smoothstep(46., 12., abs(e.x - 4.)) * (.45 + .55 * vn(e.x * .22));
  return mix(LINER, col, smoothstep(.05, .19, O));       // the last of the close is only the dark lash line
}
void main() {
  windowClip();
  vec2 q = vU; vec2 uv = toUv(q);
  vec4 fl = texture2D(tFlow, uv); vec2 f = fl.rg * 2. - 1.; vec2 pf = vec2(f.y, f.x);      // image-space flow has y down
  vec2 side = normalize(vec2(f.y, f.x) + 1e-5); vec2 along = vec2(f.x, -f.y);
  float w = windAt(q, f) * fl.b * border(q, .09) * uLive;
  vec2 s = q - vec2(-along.y, along.x) * w * .0042 - along * w * .0016;
  // lower jaw: below the lip line the picture slides down; what opens between is the mouth
  float ly = lipY(q.x), d = ly - q.y, g = gapAt(q.x), inMouth = 0., X = (q.x + .5) * 2208., open = smoothstep(.0010, .0045, g);
  if (g > .0002 && X > 1340. && d > 0. && d < .3) { float d0 = d - g * jawFall(max(d - g, 0.)); if (d < g) { inMouth = 1.; d0 = 0.; } s.y = ly - max(d0, 0.); }
  // eye: the lids slide over the ball and take the painted skin with them
  vec2 e = (q - ${V(EYE)}) / ${PXU.toFixed(8)}; float ex = e.x / 60.; float yU0 = 56. - 44. * ex * ex - 9. * ex, yL0 = -60. + 40. * ex * ex - 4. * ex, span = yU0 - yL0;
  float cu = clamp(uBlink + uSquint * .42, 0., 1.), cd = clamp(uBlink + uSquint * .50, 0., 1.), meet = yL0 + .38 * span;
  float yU = mix(yU0 + uWide * 11., meet - 1.5, cu), yL = mix(yL0 - uWide * 3., meet, cd), O = clamp((mix(56. + uWide * 11., -17.4, cu) - mix(-60. - uWide * 3., -15.9, cd)) / 116., 0., 1.); bool inGap = false;
  if (span > 0. && e.y < 172. && e.y > -130.) {
    float DU = yU0 - yU, DL = yL - yL0;
    if (e.y >= yU) { float h = e.y - yU, y = h < 24. ? yU0 + h : e.y + DU * pow(clamp(1. - (h - 24.) / max(148. - yU, 1.), 0., 1.), 1.15); s.y += (y - e.y) * ${PXU.toFixed(8)}; }
    else if (e.y <= yL) { float h = yL - e.y, y = h < 16. ? yL0 - h : e.y - DL * clamp(1. - (h - 16.) / max(114. + yL, 1.), 0., 1.); s.y += (y - e.y) * ${PXU.toFixed(8)}; }
    else inGap = true;
  }
  vec2 suv = toUv(s), gx0 = dFdx(uv), gy0 = dFdy(uv); vec3 col = textureGrad(tLion, suv, gx0, gy0).rgb; float al = textureGrad(tMatte, suv, gx0, gy0).r;
  // fur detail and relief light: both vanish at rest
  float fur = textureGrad(tFur, suv, gx0, gy0).r - .502; float lum = dot(col, vec3(.3, .59, .11));
  col *= 1. + fur * uReal * (1.15 - .45 * lum); col += fur * uReal * .05;
  vec2 tx = vec2(1. / 552., 1. / 690.) * 2.5; float zx = texture2D(tShape, uv + vec2(tx.x, 0.)).r - texture2D(tShape, uv - vec2(tx.x, 0.)).r, zy = texture2D(tShape, uv + vec2(0., tx.y)).r - texture2D(tShape, uv - vec2(0., tx.y)).r;
  vec3 n0 = normalize(vec3(-zx * 5.5, -zy * 5.5, 1.)); float hw = texture2D(tShape, uv).g; vec3 n1 = normalize(mix(n0, uHead * n0, hw));
  vec3 Lk = normalize(vec3(.62, .62, .48)); float dl = max(dot(n1, Lk), 0.) - max(dot(n0, Lk), 0.); col *= 1. + dl * 1.5 * uLive;
  col *= 1. + uReal * .22 * (max(dot(n0, Lk), 0.) - .5) ;                                             // a little more roundness once alive
  float tl = dot(along, normalize(Lk.xy)), sheen = pow(max(1. - tl * tl, 0.), 4.); col += col * sheen * fl.b * uReal * (.12 + .45 * w) * smoothstep(.12, .6, lum);
  col *= 1. - uFeet.z * (.34 * gs(q, uFeet.xy, vec2(.030, .011)) + .16 * gs(q, uFeet.xy + vec2(-.02, -.012), vec2(.06, .028)));      // the insect's contact shadow on the nose
  // mouth interior
  if (open > 0. && d > -.016 && d < g + .030 && X > 1340. && X < 1900.) {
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
    float aa = .7 * fp + .5, ms = smoothstep(xr + aa, xr - aa, X), air = smoothstep(7., 22., gp), q1 = smoothstep(1806., 1852., X), q2 = clamp((X - 1792.) / 62., 0., 1.), hr = (vn(X * .33) - .5) * 5. * q2;
    float hole = smoothstep(-24. * q1 - aa, -24. * q1 + aa, y) * smoothstep(-58. * q2 * q2 + hr - aa, -58. * q2 * q2 + hr + aa, up) * (1. - ms);
    if (inMouth > 0.) col = mix(col, mix(mo, LIPC, smoothstep(xr - 9., xr - 2., X) * .85), open * ms * smoothstep(-.4 * fp, 2.2 * fp, y));
    else if (d >= g) { float rim = smoothstep(10., 0., y - gp) * open * smoothstep(1812., 1786., X); col *= mix(vec3(1.), vec3(.40, .34, .37), rim); }
    al *= 1. - hole * air;
  }
  if (uEyeLive > 0. && span > 0.) {
    float fe = max(fwidth(e.y) * 2.1, 3.), cn = smoothstep(0., 12., span); if (inGap) col = mix(col, LINER, uEyeLive * cn);
    float m = smoothstep(yU + fe * .25, yU - fe, e.y) * smoothstep(yL - fe * .25, yL + fe, e.y) * cn * uEyeLive; if (m > 0.) col = mix(col, eyeball(e, yU, yL, O), m);
    float ll = smoothstep(.34, .06, O) * exp(-pow((e.y - .5 * (yU + yL)) / 5.5, 2.)) * cn * uEyeLive; col = mix(col, LINER * .8, ll * .9);      // lashes meet
  }
  gl_FragColor = vec4(col, al) * uOpacity; gl_FragColor.rgb *= al; if (gl_FragColor.a < .002) discard;
}`;

const lionVert = /* glsl */`
${WARP}
varying vec2 vU; varying vec3 vP;
void main() { vU = position.xy; vec3 sh = texture2D(tShape, toUv(vU)).rgb; vP = place(vU, sh, 0.); gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.); }`;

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
  float wp = wd / uPxSize, dw = max(wp, 1.25), hw = dw * .5 + .75; p += n * position.y * hw * uPxSize;
  vec3 sh = texture2D(tShape, toUv(clamp(kind > .6 ? r : p, vec2(-.499, -HH + .001), vec2(.499, HH - .001)))).rgb;
  vP = place(p, sh, kind > .6 ? .02 * u : kind > .2 ? .004 * u : .016 * sin(u * 3.14) * aM.y);
  vec3 c = u < .45 ? mix(aC0.rgb, aC1.rgb, u / .45) : mix(aC1.rgb, aC2.rgb, (u - .45) / .55);
  if (kind > .6) c *= mix(vec3(.50, .40, .34), vec3(1.), smoothstep(.0, .16, u));
  float a = kind > .6 ? .92 * smoothstep(0., .07, u) * smoothstep(1., .55, u) : smoothstep(0., .22, u) * smoothstep(1., .62, u) * (kind > .2 ? .5 : .78);
  vC = vec4(c, a * min(wp / dw, 1.)); vW = vec3(position.y * hw, dw * .5, 0.); gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.);
}`;
const strandFrag = /* glsl */`
precision highp float; ${CLIP}
uniform float uStrands, uOpacity; varying vec4 vC; varying vec3 vW;
void main() { windowClip(); float x = abs(vW.x), cov = clamp(vW.y + .5 - x, 0., 1.); float a = vC.a * uStrands * uOpacity * cov; vec3 c = vC.rgb * (1.10 - .20 * min(1., x / max(vW.y, .01))); gl_FragColor = vec4(c * a, a); }`;

const skyVert = /* glsl */`
uniform vec3 uCam; uniform float uRelief; varying vec2 vU; varying vec3 vP;
void main() { vU = position.xy; vec2 e = vec2(.5, ${HH.toFixed(5)}) - abs(vU); float b = smoothstep(0., .16, min(e.x, e.y)); float z = -.30 * b * uRelief; float D = clamp(uCam.z, .5, 6.); vP = vec3(vU * (D - z) / D, z); gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.); }`;
const skyFrag = /* glsl */`
precision highp float; ${CLIP}
uniform sampler2D tSky; uniform float uOpacity, uTime, uLive; varying vec2 vU;
void main() { windowClip(); vec2 uv = vec2(vU.x + .5, vU.y / ${ASPECT.toFixed(5)} + .5); vec2 e = min(uv, 1. - uv); float b = smoothstep(0., .1, min(e.x, e.y)) * uLive;
  uv += b * .0022 * vec2(sin(uv.y * 9. + uTime * .5), cos(uv.x * 8. - uTime * .4)); gl_FragColor = vec4(texture2D(tSky, uv).rgb, 1.) * uOpacity; }`;

export async function createLion({ mobile = false, onEvent = () => {} } = {}) {
  const A = new URL('../assets/', import.meta.url).href;
  const tl = new THREE.TextureLoader();
  const tex = async (n, mip = true) => { const t = await retry(() => tl.loadAsync(A + n)); t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = mip; t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.anisotropy = mip ? 4 : 1; return t; };
  const [tLion, tMatte, tFur, tSky, tShape, tFlow, bin] = await Promise.all([tex('lion.jpg'), tex('matte.png'), tex('fur.jpg'), tex('sky.jpg'), tex('shape.png', false), tex('flow.png', false), retry(() => fetch(A + 'strands.bin').then((r) => { if (!r.ok) throw new Error('strands'); return r.arrayBuffer(); }))]);
  const P = px(800, 1330);
  const U = {
    tLion: { value: tLion }, tMatte: { value: tMatte }, tFur: { value: tFur }, tSky: { value: tSky }, tShape: { value: tShape }, tFlow: { value: tFlow },
    uHead: { value: new THREE.Matrix3() }, uHeadT: { value: new THREE.Vector3() }, uPivot: { value: new THREE.Vector3(P[0], P[1], -0.17) }, uCam: { value: new THREE.Vector3(0, 0, 2) },
    uRelief: { value: 0 }, uTime: { value: 0 }, uWind: { value: 1 }, uGust: { value: 0 }, uLive: { value: 0 }, uEar: { value: new THREE.Vector2() }, uBrow: { value: 0 }, uFrown: { value: 0 }, uSniff: { value: 0 }, uNostril: { value: 0 },
    uLip: { value: 0 }, uBreath: { value: 0 }, uJaw: { value: 0 }, uFan: { value: new THREE.Vector4(0, 0, 0, 0) }, uReal: { value: 0 }, uEyeLive: { value: 0 }, uOpacity: { value: 1 },
    uGaze: { value: new THREE.Vector2() }, uFeet: { value: new THREE.Vector3(0, 0, 0) }, uPupil: { value: 0.33 }, uBlink: { value: 0 }, uWide: { value: 0 }, uSquint: { value: 0 }, uWet: { value: 1 }, uWhisk: { value: 0 }, uPxSize: { value: 0.001 }, uStrands: { value: 0 },
  };
  const mat = (v, f) => new THREE.ShaderMaterial({ vertexShader: v, fragmentShader: f, uniforms: U, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  const group = new THREE.Group();
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(1, ASPECT, 24, 30), mat(skyVert, skyFrag)); sky.renderOrder = 1;
  const head = new THREE.Mesh(new THREE.PlaneGeometry(1, ASPECT, mobile ? 96 : 140, mobile ? 120 : 175), mat(lionVert, lionFrag)); head.renderOrder = 2;
  // strands
  const N = bin.byteLength / 48, g = new THREE.InstancedBufferGeometry(); const vp = [], ix = [];
  const SEG = mobile ? 10 : 15; for (let i = 0; i <= SEG; i++) { vp.push(i / SEG, -1, 0, i / SEG, 1, 0); if (i < SEG) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(vp, 3)); g.setIndex(ix);
  const b16 = new THREE.InstancedInterleavedBuffer(new Uint16Array(bin), 24), b8 = new THREE.InstancedInterleavedBuffer(new Uint8Array(bin), 48);
  ['a01', 'a23', 'a45', 'a67'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(b16, 4, i * 4, true)));
  ['aM', 'aC0', 'aC1', 'aC2'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(b8, 4, 32 + i * 4, true)));
  g.instanceCount = N; const strands = new THREE.Mesh(g, mat(strandVert, strandFrag)); strands.renderOrder = 3;
  for (const m of [sky, head, strands]) { m.frustumCulled = false; group.add(m); }

  // ------------------------------------------------------------------ behaviour
  const r = rng(77), eyeW = new THREE.Vector3(EYE[0], EYE[1], -0.04), tmp = new THREE.Vector3(), m4 = new THREE.Matrix4(), eu = new THREE.Euler();
  const S = { t: 0, yaw: [0, 0], pitch: [0, 0], roll: [0, 0], gx: 0, gy: 0, gtx: 0, gty: 0, sac: 0, arouse: 0, startle: 0, content: 0, sniffT: -1, sniffAmt: 0, blinkT: -1, blinkDur: 0.26, blinkDepth: 1, nextBlink: 2.6, earT: -1, nextEar: 5, earX: [0, 0], jaw: 0, chuff: -1,
    hx: 0, hy: 0, hd: 0.8, breath: 0, brow: 0, frown: 0, wide: 0, squint: 0, pupil: 0.33, whisk: [0, 0], recoil: [0, 0], ramp: 0, lookAt: 'butterfly' };
  const blink = (dur = 0.26, depth = 1) => { if (S.blinkT < 0) { S.blinkT = 0; S.blinkDur = dur; S.blinkDepth = depth; } };
  const sniff = (amt = 1) => { S.sniffT = 0; S.sniffAmt = amt; onEvent('sniff', { amt }); };
  const NB = px(1690, 1112);
  const api = {
    group, U, S, noseMove: { x: 0, y: 0, a: 0 },
    event(n) {
      if (n === 'launch') { S.startle = 1; blink(0.22); S.recoil[1] -= 1.8; onEvent('startle'); }
      else if (n === 'dart') { S.startle = Math.max(S.startle, 0.75); blink(0.2); S.recoil[1] -= 1.1; }
      else if (n === 'land') { sniff(0.8); S.content = 0.01; }
      else if (n === 'wake') sniff(0.55);
      else if (n === 'poke') { if (r() < 0.5) { blink(0.75); S.content = Math.max(S.content, 0.4); } else { sniff(1.1); S.earT = 0; } }
      else if (n === 'sniff') sniff(1);
    },
    reset() { Object.assign(S, { t: 0, yaw: [0, 0], pitch: [0, 0], roll: [0, 0], gx: 0, gy: 0, gtx: 0, gty: 0, sac: 0, arouse: 0, startle: 0, content: 0, sniffT: -1, blinkT: -1, nextBlink: 2.6, earT: -1, nextEar: 5, earX: [0, 0], jaw: 0, chuff: -1, brow: 0, frown: 0, wide: 0, squint: 0, pupil: 0.33, whisk: [0, 0], recoil: [0, 0], ramp: 0 }); },
    // bf: { pos (picture units), vel, onNose, visible, flap }, cam: viewer position in picture units
    step(dt, bf, cam, calm) {
      S.t += dt; S.ramp = calm ? Math.max(0, S.ramp - dt / 1.4) : Math.min(1, S.ramp + dt / 1.8);
      const near = bf.pos.distanceTo(eyeW), behind = bf.pos.z > cam.z - 0.05;
      const T = behind ? cam : bf.pos; tmp.copy(T).sub(eyeW); const ln = tmp.length(); tmp.divideScalar(ln || 1);
      const az = Math.atan2(Math.max(tmp.z, -0.2) + 0.02, tmp.x), el = Math.asin(clamp(tmp.y, -1, 1));
      const AZ0 = 0.62;                                              // where the painted head points, measured from the wall towards you
      const speed = bf.vel.length();
      S.arouse = damp(S.arouse, bf.onNose ? 0.35 : clamp(0.45 + speed * 0.16 + (near < 0.8 ? 0.25 : 0), 0, 1), 2.2, dt);
      S.startle = Math.max(0, S.startle - dt / 1.5); S.content = S.content > 0 ? (bf.onNose ? Math.min(1, S.content + dt / 2.4) : Math.max(0, S.content - dt / 0.8)) : 0;
      const quiet = bf.onNose ? 0.35 : 1;
      // head follows late and heavy; the eyes have already got there
      const yawT = clamp((az - AZ0) * 0.26, -0.14, 0.36) * quiet, pitT = (clamp(el * 0.42, -0.19, 0.18) + (bf.onNose ? -0.012 : 0)) * (bf.onNose ? 0.6 : 1);
      spring(S.yaw, yawT, 4.6, 0.72, dt); spring(S.pitch, pitT, 5.0, 0.7, dt); spring(S.roll, clamp(-(az - AZ0) * 0.035 + S.arouse * 0.02 + (S.t % 23 > 17 ? 0.05 : 0), -0.07, 0.08) * quiet, 2.6, 0.9, dt); spring(S.recoil, 0, 9, 0.55, dt);
      // gaze in eye units, after the head has taken its share
      const gx = clamp(-(az - AZ0 - S.yaw[0] * 1.25) / 1.05 + (bf.onNose ? 0.95 : 0.08), -1, 1), gy = clamp((el - S.pitch[0]) / 0.62, -1, 1);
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
      U.uTime.value = S.t; U.uLive.value = kk; U.uRelief.value = ss(0.15, 1, k); U.uReal.value = ss(0.1, 1, k); U.uEyeLive.value = ss(0, 0.45, k); U.uStrands.value = ss(0.2, 1, k);
      eu.set((S.roll[0] + br * 0.006) * kk, -(S.yaw[0] + S.recoil[0] * 0.10) * kk, (S.pitch[0] - S.recoil[0] * 0.28 + (br - 0.5) * 0.010 + sn * 0.008) * kk, 'ZYX'); m4.makeRotationFromEuler(eu); U.uHead.value.setFromMatrix4(m4);
      U.uHeadT.value.set(S.recoil[0] * 0.06 * kk, (br * 0.004 + S.recoil[0] * -0.01) * kk, 0);
      // how far the bridge of the nose has moved: whatever sits there rides along
      const np = api.noseMove, hm = U.uHead.value.elements, q0 = NB[0] - P[0], q1 = NB[1] - P[1], q2 = -0.03 + 0.17; np.x = hm[0] * q0 + hm[3] * q1 + hm[6] * q2 - q0 + U.uHeadT.value.x - 0.0025 * sn * kk; np.y = hm[1] * q0 + hm[4] * q1 + hm[7] * q2 - q1 + U.uHeadT.value.y + 0.0040 * sn * kk; np.a = Math.atan2(hm[1], hm[0]);
      U.uFeet.value.set(NB[0] + 0.012, NB[1] - 0.004, bf.onNose ? ss(0.2, 1, bf.real || 0) * kk : 0);
      U.uEar.value.set((S.earX[0] + fl) * 1.22 * kk, clamp(S.earX[0] * 3.4, 0, 1.2) * kk); U.uBrow.value = S.brow * 1.22 * kk; U.uFrown.value = S.frown * 1.2 * kk; U.uSniff.value = sn * 1.18 * kk; U.uNostril.value = (ns * 0.8 + 0.18 * br + S.startle * 0.6) * kk;
      U.uLip.value = S.lip * 1.22 * kk; U.uBreath.value = (br - 0.2) * kk; U.uJaw.value = S.jaw * kk; U.uWhisk.value = S.whisk[0] * kk;
      U.uGaze.value.set(S.gx * kk, S.gy * kk); U.uPupil.value = S.pupil; U.uBlink.value = bk; U.uWide.value = S.wide * kk; U.uSquint.value = S.squint * kk;
      U.uGust.value = 0.5 + 0.5 * Math.sin(S.t * 0.37) * Math.sin(S.t * 0.83); U.uFan.value.set(bf.pos.x, bf.pos.y, bf.pos.z, (bf.onNose ? bf.flap * 0.4 : bf.flap) * clamp(0.5 - bf.pos.z, 0, 0.5) * 2 * kk);
    },
    setDetail(k) { g.instanceCount = Math.round(N * clamp(k, 0.3, 1)); },
    setView(cam, pxSize) { U.uCam.value.copy(cam); U.uPxSize.value = pxSize; },
    setOpacity(o) { U.uOpacity.value = o; strands.visible = o > 0.01; },
    hit(p) { return Math.abs(p.x) < 0.5 && Math.abs(p.y) < HH && p.x < 0.40; },
    eye: eyeW,
  };
  return api;
}
