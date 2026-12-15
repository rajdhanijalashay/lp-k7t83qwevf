import * as THREE from 'three';
import { CFG, ASPECT, px, clamp, lerp, ss, damp, rng } from './config.js';
import { FOOT } from './butterfly.js';

// The monarch's mind and body. Everything here is in METRES, wall at z = 0, picture centred on the origin, +z into the room.
// Kinematics follow RESEARCH.md: ~10.6 Hz, near-sinusoidal stroke centred above the body, beat-coupled heave, pitch and
// abdomen counter-swing, flap-glide bouts, saccadic banked turns, legs-first take-off, pitch-up landing.
const PW = CFG.printWidth, PH = PW * ASPECT, TAU = Math.PI * 2, G = 9.81;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), X = V3(1, 0, 0), Y = V3(0, 1, 0), Z = V3(0, 0, 1);
const PAINT_U = 468 / 2208 * PW, ROOM_U = 0.047 * CFG.insectScale;                              // metres per body unit: in the picture, in the room
const basis = (f, u, q) => { const r = f.clone().cross(u).normalize(), uu = r.clone().cross(f).normalize(); return q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.clone().normalize(), uu, r)); };
const nosePx = px(1735, 1010);
export const NOSE = { kind: 'nose', body: V3(nosePx[0] * PW, nosePx[1] * PW, 0.004), q: basis(V3(-0.627, 0.779, 0), V3(0.779, 0.627, 0), new THREE.Quaternion()),
  feet: [null, null, V3(-0.007, -0.30, -0.045), V3(-0.10, -0.285, 0.05), V3(-0.30, -0.165, -0.03), V3(-0.199, -0.262, 0.045)] };
export function framePerch(x, dir = 1, turn = 1.0) { const f = V3(dir * Math.cos(turn), 0.10, Math.sin(turn)).normalize(); return { kind: 'frame', n: Y.clone(), q: basis(f, Y, new THREE.Quaternion()), at: V3(x, PH / 2 + CFG.frameLedge, 0.018), f }; }
export function wallPerch(x, y, tilt = 0.2) { const f = V3(Math.sin(tilt), Math.cos(tilt), 0.10).normalize(); return { kind: 'wall', n: Z.clone(), q: basis(f, Z, new THREE.Quaternion()), at: V3(x, y, 0.001), f }; }
const STAND = 0.200;
export const fresh = () => crypto.getRandomValues(new Uint32Array(1))[0];

export class Monarch {
  constructor(seed = null) { this.fixed = seed !== null; this.seed = this.fixed ? seed : fresh(); this.nose = { pos: NOSE.body.clone(), q: new THREE.Quaternion(), k: 1 }; this.cam = { pos: V3(0, 0, 1.1), fwd: V3(0, 0, -1), right: V3(1, 0, 0), up: V3(0, 1, 0) }; this.on = () => {}; this.reset(); }
  reset() {
    if (!this.fixed && this.used) this.seed = fresh(); this.used = true; this.r = rng(this.seed); this.t = 0; this.pos = NOSE.body.clone(); this.vel = V3(); this.q = NOSE.q.clone(); this.unit = PAINT_U; this.mode = 'perch'; this.perch = NOSE;
    this.yaw = 0; this.yawRate = 0; this.bank = 0; this.pitch = 0.45; this.psi = 0; this.amp = 0; this.mean = 1.5; this.fly = 0; this.glide = 0; this.bout = 0.8; this.freq = CFG.beat;
    this.open = 0; this.openT = 0; this.morph = 1; this.morphTex = 1; this.wander = V3(); this.sacc = 0; this.abd = 0.12; this.abdV = 0; this.legs = 0; this.crouch = 0; this.walk = 0; this.walkV = 0; this.ant = [0, 0, 0]; this.antT = 0; this.antG = [0, 0, 0]; this.flutter = 0; this.breath = 0;
    this.act = null; this.queue = []; this.home = true; this.legs = 1; this.script(true); this.dartCool = 0; this.shiver = 0; this.loops = 0;
  }
  // ------------------------------------------------------------------ script
  // Only waking on the nose and coming home are fixed. Everything between is drawn afresh: which places, in what order, how high, how fast,
  // where it rests and for how long. A shuffled bag makes sure each visit goes left, right, high, low, close to you and round behind you.
  script() {
    const q = this.queue, c = this.cam, r = this.r, R = (a, b) => a + (b - a) * r(), pick = (a) => a[Math.floor(r() * a.length)], P = (x, y, z) => { const v = V3(x, y, z); return () => v.clone(); };
    const go = (to, sp, near, o) => q.push({ k: 'go', to, sp: sp * R(0.86, 1.16), near, ...o }), gl = () => (r() < 0.45 ? { gl: 1 } : {}); let last = V3(0.2, 0.2, 0.3);
    const spot = (x, y, z) => { const t = V3(clamp(x, -0.85, 0.85), clamp(y, -0.62, 0.66), clamp(z, 0.06, 0.95)), d = t.distanceTo(last); if (d > 0.55) { const m = last.clone().lerp(t, R(0.4, 0.6)); m.add(V3(R(-0.16, 0.16), R(-0.14, 0.16), R(0, 0.16))); m.z = Math.max(m.z, 0.10); go(P(m.x, m.y, m.z), 0.74, 0.12, gl()); } go(P(t.x, t.y, t.z), 0.70, 0.10, gl()); last = t; };
    const rest = () => { const n = r() < 0.5 ? 1 : 2; q.push({ k: 'sit', t: R(0.5, 1.3), open: R(0, 0.12) }); for (let i = 0; i < n; i++) q.push({ k: 'sit', t: R(1.4, 3.2), open: R(0.7, 1) * this.openMax, bask: 1 }); if (r() < 0.6) q.push({ k: 'walk', t: R(1.1, 1.9), d: R(0.015, 0.04) }, { k: 'sit', t: R(0.5, 1.4), open: R(0.1, 0.5) * this.openMax, bask: 1 }); };
    const wander = (cx, cy, cz, w, h, n) => { for (let i = 0; i < n; i++) spot(cx + R(-w, w), cy + R(-h, h), cz + R(-0.12, 0.16)); };
    const part = {
      left: () => wander(-0.58, R(-0.2, 0.3), 0.26, 0.18, 0.22, 2), right: () => wander(0.58, R(-0.2, 0.3), 0.26, 0.18, 0.22, 2), high: () => wander(R(-0.4, 0.4), 0.54, 0.26, 0.25, 0.10, 2), low: () => wander(R(-0.4, 0.4), -0.48, 0.26, 0.25, 0.10, 2), front: () => wander(0, 0, 0.42, 0.26, 0.24, 3),
      frame: () => { this.openMax = 0.6; const x = R(-0.18, 0.18); spot(x, 0.42, 0.14); q.push({ k: 'land', p: framePerch(x, pick([-1, 1]), R(0.8, 1.35)) }); rest(); q.push({ k: 'off', dir: V3(R(-0.8, 0.8), 0.6, 0.6) }); last = V3(x, 0.42, 0.2); },
      wall: () => { this.openMax = 1; const s = pick(['l', 'r', 'a', 'b']), x = s === 'l' ? -R(0.30, 0.46) : s === 'r' ? R(0.30, 0.46) : R(-0.22, 0.22), y = s === 'a' ? R(0.40, 0.52) : s === 'b' ? -R(0.37, 0.48) : R(-0.24, 0.28); q.push({ k: 'land', p: wallPerch(x, y, R(-0.7, 0.7)) }); rest(); q.push({ k: 'off', dir: V3(R(-0.5, 0.5), 0.6, 1) }); last = V3(x, y + 0.1, 0.22); },
      skim: () => { let a = R(0, TAU); const s = pick([-1, 1]), n = 3 + Math.floor(r() * 3); for (let i = 0; i < n; i++) { go(P(Math.cos(a) * R(0.32, 0.46), Math.sin(a) * R(0.36, 0.48), R(0.06, 0.10)), 0.66, 0.09, gl()); a += s * R(0.6, 1.15); } last = V3(Math.cos(a) * 0.35, Math.sin(a) * 0.35, 0.1); },
      dart: () => { spot(R(-0.25, 0.25), R(-0.1, 0.25), 0.34); go(P(R(0.0, 0.10), R(0.04, 0.12), 0.085), 1.05, 0.05, { dart: 1 }); last = V3(0.1, 0.1, 0.1); spot(R(-0.3, 0.35), R(-0.2, 0.35), 0.36); },
      viewer: () => {                                      // once round the person, either way. The lap keeps the direction they faced when it began
        const F = {}, m = pick([-1, 1]), k = R(0.9, 1.2), lap = (x, u, f) => { const du = R(-0.08, 0.10); return () => { if (!F.f) { F.f = V3(c.fwd.x, 0, c.fwd.z).normalize(); if (!(F.f.length() > 0.5)) F.f.set(0, 0, -1); F.r = F.f.clone().cross(Y); } return c.pos.clone().addScaledVector(F.r, x * m * k).addScaledVector(Y, u + du).addScaledVector(F.f, f * k); }; };
        go(lap(0.12, 0.03, 0.36), 0.74, 0.10); go(lap(0.50, 0.04, 0.10), 0.66, 0.14); go(lap(0.42, 0.06, -0.38), 0.62, 0.15); go(lap(-0.04, 0.06, -0.54), 0.62, 0.15, gl()); go(lap(-0.46, 0.04, -0.34), 0.62, 0.15); go(lap(-0.50, 0.03, 0.12), 0.62, 0.14); go(lap(-0.17, 0.02, 0.36), 0.62, 0.10); last = V3(0, 0, 0.6); },
      hover: () => { const a = R(-0.06, 0.06), b = R(-0.05, 0.05), d = R(0.32, 0.46); q.push({ k: 'hover', to: () => c.pos.clone().addScaledVector(c.right, a).addScaledVector(c.up, b).addScaledVector(c.fwd, d), t: R(1.6, 3.4), side: pick([0, 1]) }); last = V3(0, 0, 0.6); },
    };
    const mix = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    q.push({ k: 'wake', t: R(4.4, 5.2) }, { k: 'off', dir: V3(R(-0.35, 0.5), R(0.3, 0.8), 1), from: 'nose' });
    const bag = mix(['left', 'right', 'high', 'low', 'viewer', pick(['frame', 'wall']), pick(['dart', 'front', 'skim'])]); if (r() < 0.6) bag.splice(Math.floor(r() * bag.length), 0, pick(['wall', 'frame', 'skim', 'dart'])); const i = bag.indexOf('viewer'); if (r() < 0.7) bag.splice(i + 1, 0, 'hover');
    for (const k of bag) part[k](); spot(R(0.10, 0.30), R(0.12, 0.30), R(0.32, 0.44)); go(P(0.21, 0.12, 0.22), 0.52, 0.08); q.push({ k: 'land', p: NOSE }, { k: 'sit', t: R(4.6, 6.4), open: 0, home: 1 }, { k: 'freeze', t: 2.8 });
  }
  override(acts) { if (this.act && this.act.k === 'freeze' || this.act && this.act.k === 'wake') return false; this.queue.length = 0; const sit = this.mode === 'perch'; this.act = null; if (sit) this.queue.push({ k: 'off', dir: this.perch.n ? this.perch.n.clone().addScaledVector(Y, 0.6) : V3(0.15, 0.75, 0.9), from: this.perch.kind }); this.queue.push(...acts); this.back(); return true; }
  back() { this.queue.push({ k: 'go', to: () => V3(0.20, 0.20, 0.34), sp: 1.1, near: 0.12 }, { k: 'go', to: () => V3(0.23, 0.12, 0.22), sp: 0.8, near: 0.08 }, { k: 'land', p: NOSE }, { k: 'sit', t: 5.2, open: 0, home: 1 }, { k: 'freeze', t: 2.8 }); }
  callToWall(x, y) { return this.override([{ k: 'land', p: wallPerch(x, y, (this.r() - 0.5) * 0.7) }, { k: 'sit', t: 1.0, open: 0.1 }, { k: 'sit', t: 4, open: 0.95, bask: 1 }, { k: 'off', dir: V3(0.1, 0.6, 1) }]); }
  callToAir(fn) { return this.override([{ k: 'go', to: fn, sp: 1.2, near: 0.10 }, { k: 'hover', to: fn, t: 2.4 }]); }
  callHome() { return this.override([]); }
  // ------------------------------------------------------------------ one time step
  step(dt) {
    this.t += dt; this.dt = dt; this.breath += dt; this.dartCool -= dt;
    if (!this.act) { this.act = this.queue.shift(); if (!this.act) { this.loops++; if (!this.fixed) this.r = rng(fresh()); this.script(false); this.act = this.queue.shift(); } this.act.s = 0; this.act.init = true; }
    const a = this.act; a.s += dt; const done = this['do_' + a.k](a, dt); a.init = false; if (done) this.act = null;
    if (this.mode === 'air') this.integrate(dt);
    this.wings(dt); this.antennae(dt);
  }
  perchBody(p) { return p.body ? this.nose.pos.clone() : p.at.clone().addScaledVector(p.n, STAND * ROOM_U); }
  do_wake(a) {                                             // the painted insect turns real while it stirs, one slow opening, then it is ready
    this.hold(NOSE, 1); if (a.init) this.on('wake'); const s = a.s; this.morph = 1 - ss(0.9, 2.1, s); this.morphTex = 1 - ss(1.2, 2.2, s); this.openT = s < 1.6 ? 0 : s < 2.9 ? 0.62 : s < 3.9 ? 0.0 : 0.04; this.openK = 2.6; return s > a.t;
  }
  do_freeze(a) { this.hold(NOSE, 1); this.openT = 0; const k = ss(0.9, 1.9, a.s); this.morph = k; this.morphTex = ss(0.6, 1.5, a.s); this.home = a.s > 0.2; return a.s > a.t; }
  do_sit(a, dt) { this.hold(this.perch, 1); if (a.bask) { const w = Math.sin(a.s * 1.9) * 0.5 + 0.5; this.openT = a.open * (0.55 + 0.45 * w); this.openK = 4; } else { this.openT = a.open + (a.home ? 0.10 * ss(0.4, 0.9, a.s) * ss(2.0, 1.2, a.s) : 0); this.openK = 5; } return a.s > a.t; }
  do_walk(a, dt) { const e = ss(0, 0.2, a.s) * ss(a.t, a.t - 0.25, a.s); this.walkV = a.d / (a.t - 0.2) * e; this.walk += this.walkV * dt; this.perch.at.addScaledVector(this.perch.f, this.walkV * dt); this.hold(this.perch, 1); this.openT = 0.12; if (a.s > a.t) { this.walkV = 0; return true; } return false; }
  do_off(a, dt) {                                          // legs first: crouch, spring, then the first big downstroke
    if (a.init) { a.p = this.perch; a.q0 = this.q.clone(); this.openT = 0; this.openK = 14; }
    const C = a.from === 'nose' ? 0.26 : 0.2; if (a.s < C) { this.hold(a.p, 1); this.crouch = ss(0, C, a.s); this.openT = 0; return false; }
    if (this.mode !== 'air') { this.mode = 'air'; const d = a.dir.clone().normalize(); this.vel.copy(d).multiplyScalar(0.72); this.psi = 0.15; this.amp = 1.12; this.glide = 0; this.bout = 1.2; this.home = false; this.yaw = Math.atan2(d.z, d.x); if (a.from === 'nose' || a.p.kind === 'nose') { this.yaw = 1.9; this.on('launch'); } else this.on('off'); this.vd = d.multiplyScalar(0.75); this.q0 = this.q.clone(); this.qb = 0; }
    this.crouch = damp(this.crouch, -0.6, 22, dt); this.vd.y = this.pos.z < 0.02 ? 0.12 : Math.max(this.vd.y, 0.35); return a.s > C + 0.42 && (this.pos.z > 0.05 || a.s > 1.6);
  }
  do_go(a, dt) {
    const T = a.to(); const d = T.clone().sub(this.pos), l = d.length(); if (a.init) { a.l0 = l; a.best = l; } const sp = a.sp * (0.82 + 0.18 * Math.sin(this.t * 1.7));
    this.vd = d.multiplyScalar(sp / (l || 1)); this.allowGlide = !!a.gl || l > 0.35; if (a.dart && l < 0.12 && this.dartCool < 0) { this.dartCool = 4; this.on('dart'); }
    a.best = Math.min(a.best, l); return l < a.near || (l > a.best + 0.07 && a.best < a.near * 2.2) || a.s > 5;
  }
  do_hover(a, dt) { const T = a.to(); T.x += 0.022 * Math.sin(a.s * 2.3); T.y += 0.016 * Math.sin(a.s * 3.1 + 1); const d = T.sub(this.pos); this.vd = d.multiplyScalar(3.2).clampLength(0, 0.7); this.allowGlide = false; this.hoverT = 1; this.faceYaw = a.side ? Math.atan2(-this.cam.fwd.z, -this.cam.fwd.x) + 1.05 + 0.35 * Math.sin(a.s * 0.9) : null; return a.s > a.t; }
  do_land(a, dt) {
    const p = a.p, B = this.perchBody(p), n = p.n || V3(0.45, 0.35, 0.82).normalize(); if (a.init) { a.ph = 0; }
    if (a.ph === 0) { const T = B.clone().addScaledVector(n, 0.085).addScaledVector(Y, p.kind === 'frame' ? 0.01 : 0.03), d = T.sub(this.pos), l = d.length(); this.vd = d.multiplyScalar(clamp(l * 3.4, 0.22, 1.0) / (l || 1)); this.allowGlide = false; this.hoverT = ss(0.25, 0.08, l); this.legs = damp(this.legs, ss(0.22, 0.07, l), 9, dt); if (l < 0.03 || a.s > 4) { a.ph = 1; a.s1 = 0; a.p0 = this.pos.clone(); a.q0 = this.q.clone(); a.v0 = this.vel.clone(); a.u0 = this.unit; this.mode = 'final'; } return false; }
    a.s1 += dt; const D = 0.46, u = clamp(a.s1 / D, 0, 1), u2 = u * u, u3 = u2 * u; const h1 = u3 - 2 * u2 + u, h0 = 2 * u3 - 3 * u2 + 1;                                                   // Hermite: arrive with no speed
    const np = a.p0.clone().multiplyScalar(h0).addScaledVector(a.v0, h1 * D).addScaledVector(B, 1 - h0); this.vel.copy(np).sub(this.pos).divideScalar(dt); this.pos.copy(np); this.q.copy(a.q0).slerp(p.kind === 'nose' ? this.nose.q.clone().multiply(p.q) : p.q, ss(0.1, 0.95, u)); this.legs = damp(this.legs, 1, 14, dt); this.unit = lerp(a.u0, p.kind === 'nose' ? PAINT_U * this.nose.k : ROOM_U, ss(0, 1, u)); this.hoverT = 1;
    if (u >= 1) { this.mode = 'perch'; this.perch = p; this.vel.set(0, 0, 0); this.open = 0.35; this.openT = 0; this.openK = 9; this.crouch = 0.9; if (p.kind === 'nose') { this.home = true; this.on('land'); } else this.on('touch'); return true; } return false;
  }
  hold(p, k) { this.mode = 'perch'; this.perch = p; this.pos.copy(this.perchBody(p)); this.q.copy(p.q); if (p.kind === 'nose') this.q.premultiply(this.nose.q); this.vel.set(0, 0, 0); this.crouch = damp(this.crouch, 0, 7, this.dt); this.legs = 1; this.home = p.kind === 'nose'; this.unit = damp(this.unit, p.kind === 'nose' ? PAINT_U * this.nose.k : ROOM_U, 8, this.dt); }
  // ------------------------------------------------------------------ flight: desired velocity -> limited acceleration -> heading, bank, pitch
  integrate(dt) {
    const v = this.vel, sp = v.length(), r = this.r; this.sacc -= dt;
    if (this.sacc < 0) { this.sacc = 0.28 + r() * 0.5; const k = (this.hoverT > 0.3 ? 0.10 : 0.42) * (this.act && this.act.k === 'land' ? 0.3 : 1); this.wander.set((r() - 0.5) * 2, (r() - 0.42) * 1.5, (r() - 0.5) * 1.6).multiplyScalar(k); this.ampJ = 0.9 + r() * 0.25; }
    const want = this.vd.clone().add(this.wander); const acc = want.sub(v).multiplyScalar(7.5); if (this.glide > 0.5) { acc.multiplyScalar(0.35); acc.y -= 1.4; } acc.clampLength(0, 11);
    // keep clear of the wall, the viewer's face, and the edges of the room
    const wallK = this.act && (this.act.k === 'land' || this.act.k === 'off') ? 0 : clamp((0.06 - this.pos.z) / 0.05, 0, 1); acc.z += wallK * 14; const cv = this.pos.clone().sub(this.cam.pos), cd = cv.length(); if (cd < 0.22) acc.addScaledVector(cv, (0.22 - cd) / cd * 70);
    v.addScaledVector(acc, dt); if (this.pos.z < 0.03 && v.z < 0 && !(this.act && this.act.k === 'land' && this.act.p.kind === 'nose')) v.z *= -0.2; this.pos.addScaledVector(v, dt);
    const hs = Math.hypot(v.x, v.z); let ty = hs > 0.12 ? Math.atan2(v.z, v.x) : this.yaw; if (this.hoverT > 0.4 && this.faceYaw != null) ty = this.faceYaw;
    let e = ((ty - this.yaw + Math.PI) % TAU + TAU) % TAU - Math.PI; const wr = clamp(e * 9, -11, 11); this.yawRate = damp(this.yawRate, wr, 16, dt); this.yaw += this.yawRate * dt;
    this.bank = damp(this.bank, clamp(Math.atan(Math.max(hs, 0.35) * this.yawRate / G) * 1.6, -0.95, 0.95), 12, dt);
    const climb = clamp(v.y / Math.max(0.4, sp), -1, 1); this.pitch = damp(this.pitch, this.glide > 0.5 ? 0.06 + climb * 0.3 : 0.30 + climb * 0.42 + (1 - clamp(hs / 0.9, 0, 1)) * 0.42, 7, dt);
    this.hoverT = damp(this.hoverT || 0, 0, 5, dt); if (!(this.act && this.act.k === 'hover')) this.faceYaw = null;
    this.legs = damp(this.legs, 0, 5, dt); if (!(this.act && this.act.k === 'land' && this.act.p.kind === 'nose')) this.unit = damp(this.unit, ROOM_U, 1.9, dt); else if (this.act.ph === 0) this.unit = damp(this.unit, lerp(ROOM_U, PAINT_U, 0.55), 2.2, dt);
    // orientation
    const f = V3(Math.cos(this.yaw), 0, Math.sin(this.yaw)), right = V3(-Math.sin(this.yaw), 0, Math.cos(this.yaw)); const ff = f.clone().multiplyScalar(Math.cos(this.pitch)).addScaledVector(Y, Math.sin(this.pitch)), up = right.clone().cross(ff).normalize(); up.applyAxisAngle(ff, this.bank); const qt = basis(ff, up, new THREE.Quaternion());
    if (this.qb < 1 && this.q0) { this.qb = Math.min(1, this.qb + dt / 0.4); this.q.copy(this.q0).slerp(qt, ss(0, 1, this.qb)); } else this.q.copy(qt);
    if (this.dartCool < 0 && this.pos.z < 0.16 && sp > 0.75 && Math.hypot(this.pos.x - 0.06, this.pos.y - 0.04) < 0.12 && this.act && this.act.k === 'go') { this.dartCool = 4; this.on('dart'); }
  }
  wings(dt) {
    const air = this.mode !== 'perch'; this.fly = air ? Math.min(1, this.fly + dt / 0.05) : Math.max(0, this.fly - dt / 0.14);
    if (this.mode === 'air') { this.bout -= dt; const cl = this.vd ? this.vd.y : 0; if (this.glide > 0.5) { if (this.bout < 0 || cl > 0.35 || !this.allowGlide) { this.glide = 0; this.bout = (5 + this.r() * 7) / CFG.beat; } } else if (this.bout < 0 && this.allowGlide && cl < 0.3) { if (this.r() < 0.7) { this.glide = 1; this.bout = 0.2 + this.r() * 0.45; } else this.bout = 0.5; } } else this.glide = 0;
    const climb = clamp(this.vel.y, -0.5, 1); const at = !air ? 0 : this.glide > 0.5 ? 0.04 : (this.mode === 'final' ? 0.62 : 0.86 + 0.24 * climb + 0.10 * Math.min(1, Math.abs(this.yawRate) / 6)) * (this.ampJ || 1);
    this.amp = damp(this.amp, at, this.glide > 0.5 ? 13 : 20, dt); this.freq = damp(this.freq, CFG.beat * (1 + 0.10 * climb + 0.07 * Math.sin(this.t * 2.9)) * (this.mode === 'final' ? 1.12 : 1) * (this.slow || 1), 6, dt);
    if (air) this.psi += TAU * this.freq * dt * (0.25 + 0.75 * clamp(this.amp * 2.2, 0, 1)); this.gl = damp(this.gl || 0, this.glide, 15, dt); this.open = damp(this.open, this.openT, this.openK || 5, dt);
    const at2 = -0.20 * Math.cos(this.psi - 0.5) * this.amp + (this.mode === 'final' ? 0.45 : 0.16) - 0.08 * this.gl; const al = air ? at2 : 0.10 + 0.035 * Math.sin(this.breath * 2.1); this.abdV += ((al - this.abd) * 900 - this.abdV * 34) * dt; this.abd += this.abdV * dt;
  }
  antennae(dt) { this.antT -= dt; if (this.antT < 0) { this.antT = 0.25 + this.r() * 0.9; this.antG = [(this.r() - 0.5) * 0.36, (this.r() - 0.5) * 0.36, (this.r() - 0.5) * 0.3]; } for (let i = 0; i < 3; i++) this.ant[i] = damp(this.ant[i], this.antG[i] * (this.morph > 0.5 ? 0.4 : 1) + (this.fly > 0.5 && i === 2 ? -0.1 : 0), 9, dt); }
  flapPower() { return this.fly * this.amp; }
  // ------------------------------------------------------------------ pose at a moment `ago` seconds back (sub-samples of the shutter)
  pose(ago, toWorld) {
    const psi = this.psi - TAU * this.freq * ago, s = Math.sin(psi), c = Math.cos(psi), A = this.amp * this.fly, w = this.fly, gl = this.gl || 0, O = this.open;
    const tri = (x) => Math.asin(0.29 * Math.cos(x)) / Math.asin(0.29), th = (x) => Math.tanh(2.17 * Math.sin(x)) / Math.tanh(2.17);
    // closed at rest = 1.54 rad ; flat = 0.2 ; stroke centred ~35 deg above the body
    const rest = lerp(1.545, 0.16, O), m0 = lerp(0.60, 0.26, gl), flF = m0 + 1.02 * A * tri(psi), flH = m0 - 0.05 + 0.92 * A * tri(psi - 0.30), sag = 0.02 * Math.sin(this.breath * 1.3);
    const closed = (1 - O) * (1 - w);
    const qv = new THREE.Quaternion(), P = this.pos.clone(), U = this.unit; const osc = 0.15 * Math.cos(psi + 0.6) * A;
    P.addScaledVector(this.vel, -ago); P.addScaledVector(Y, -0.0055 * s * A * (U / ROOM_U)); P.addScaledVector(V3(Math.cos(this.yaw), 0, Math.sin(this.yaw)), 0.0032 * Math.sin(psi + 0.7) * A);
    qv.copy(this.q); if (w > 0) qv.multiply(new THREE.Quaternion().setFromAxisAngle(Z, osc * w));
    if (this.mode === 'perch') { const n = V3(0, 1, 0).applyQuaternion(this.q); P.addScaledVector(n, -U * (0.055 * this.crouch) * (1 - this.morph) + U * 0.004 * Math.sin(this.breath * 2.1) * (1 - this.morph)); if (this.walkV > 0) P.addScaledVector(n, U * 0.008 * Math.sin(this.walk / U * 34)); }
    const W = new THREE.Matrix4().compose(P, qv, V3(U, U, U)); if (toWorld) W.premultiply(toWorld);
    const feet = []; const fl = this.legs, stride = this.walk / U, push = this.mode === 'air' ? clamp(-this.crouch, 0, 1) : 0; const cr = this.mode === 'perch' ? 0.055 * this.crouch * (1 - this.morph) : 0;
    for (let i = 0; i < 6; i++) { const p = i >> 1, sd = i & 1 ? 1 : -1; let g; if (p === 0) g = V3(FOOT[0][0], FOOT[0][1], FOOT[0][2] * sd); else if (this.perch.feet && this.mode === 'perch' && this.perch.feet[i]) g = this.perch.feet[i].clone(); else { g = V3(FOOT[p][0], FOOT[p][1] + (1 - fl) * 0 , FOOT[p][2] * sd); if (this.walkV > 0 || this.walk > 0) { const ph = ((stride / 0.11 + ((p + (i & 1)) % 2) * 0.5) % 1 + 1) % 1; const st = ph < 0.6 ? 0.5 - ph / 0.6 : -0.5 + (ph - 0.6) / 0.4; if (this.mode === 'perch') { g.x += st * 0.11 * 0.6; g.y += ph > 0.6 && this.walkV > 0 ? 0.045 * Math.sin((ph - 0.6) / 0.4 * Math.PI) : 0; } } }
      g.y += cr; if (p > 0) { const tk = p === 1 ? V3(0.0, -0.125, 0.07 * sd) : V3(-0.20, -0.13, 0.05 * sd); tk.y += 0.015 * Math.sin(psi - 1 + i); if (this.mode !== 'perch') { g.y -= 0.07 * push; g.x += (p === 1 ? 0.03 : 0.06) * fl * (this.mode === 'final' ? 1 - 0 : 0); g.lerp(tk, 1 - Math.max(fl, push)); } } feet.push(g); }
    return { m: W, flapF: lerp(rest, flF, w), flapH: lerp(rest - 0.0 + 0.012 * closed, flH, w), featherF: w * A * 0.30 * th(psi - 0.14) + gl * 0.02, featherH: w * A * 0.16 * th(psi - 0.45), sweepF: lerp(lerp(-0.165, -0.04, O), lerp(0.05 + 0.10 * c * A, 0.14, gl), w), sweepH: lerp(lerp(0.10, 0.02, O), 0.05, w),
      bend: w * A * 0.26 * Math.sin(psi - 0.4) + 0.05 * gl + 0.03 * O * (1 - w) + sag * (1 - this.morph) * 0.4, twist: w * A * 0.36 * Math.sin(psi - 0.62), camber: lerp(0.35 + 0.65 * O, 1 - 0.3 * s * A, w) * (1 - this.morph), abd: this.abd * (1 - this.morph) + this.morph * 0.05, breath: Math.sin(this.breath * 2.1), antL: -this.ant[0], antR: this.ant[1], antF: this.ant[2] - 0.1, morph: this.morph, morphTex: this.morphTex, asym: clamp(-this.yawRate * 0.010, -0.10, 0.10) * w, feet };
  }
  // Sub-samples of the shutter, spaced so the fastest point (the wing tips) moves at most ~9 px between two; returns one extra pose at the end.
  // unitPx: how many pixels one body unit covers on screen. this.motion = distance moved per sub-sample, in body units.
  poses(shutter, maxN, toWorld, unitPx = 100) {
    const w = TAU * this.freq, tip = 1.06 * 1.15 * this.fly * this.amp * w * shutter, run = this.vel.length() / this.unit * shutter, move = Math.max(tip * 0.9 + run, run), ang = this.fly * this.amp * w * shutter;
    const n = move * unitPx < 0.8 ? 1 : clamp(Math.ceil(Math.max(move * unitPx / clamp(unitPx * 0.07, 9, 17), ang / 0.085)), 2, Math.max(2, maxN)); this.motion = n > 1 ? move / n * 1.1 : 0; const out = [];
    if (n === 1) { const p = this.pose(0, toWorld); return [p, p]; } for (let i = 0; i <= n; i++) out.push(this.pose(shutter * i / n, toWorld)); return out;
  }
}
