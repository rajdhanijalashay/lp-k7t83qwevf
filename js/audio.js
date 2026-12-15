// Everything is synthesised: an airy room pad, the flutter of the wings placed where the insect is, and the lion's
// breath, sniff and low rumble. Nothing plays until the first tap (browsers insist).
export function createAudio() {
  const AC = window.AudioContext || window.webkitAudioContext; let ac = null, on = false, want = false, active = true, N = {};
  function build() {
    ac = new AC(); const m = N.master = ac.createGain(); m.gain.value = 0; const cmp = ac.createDynamicsCompressor(); m.connect(cmp); cmp.connect(ac.destination);
    const nb = ac.createBuffer(1, ac.sampleRate * 3, ac.sampleRate), d = nb.getChannelData(0); let b0 = 0, b1 = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b0 = 0.985 * b0 + w * 0.12; b1 = 0.7 * b1 + w * 0.3; d[i] = (b0 + b1) * 0.5; }
    const noise = (f, q, type) => { const s = ac.createBufferSource(); s.buffer = nb; s.loop = true; const bp = ac.createBiquadFilter(); bp.type = type; bp.frequency.value = f; bp.Q.value = q; const g = ac.createGain(); g.gain.value = 0; s.connect(bp); bp.connect(g); s.start(0, Math.random() * 2); return { g, bp }; };
    // pad: open fifths, slow swells
    const pg = ac.createGain(), lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 760; pg.gain.value = 0.030; pg.connect(lp); lp.connect(m);
    for (const [f, g, r] of [[110, 0.55, 0.071], [164.81, 0.42, 0.053], [220.4, 0.30, 0.091], [329.1, 0.16, 0.117], [493.9, 0.06, 0.139]]) { const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.value = f; const og = ac.createGain(); og.gain.value = g; const l = ac.createOscillator(); l.frequency.value = r; const lg = ac.createGain(); lg.gain.value = g * 0.6; l.connect(lg); lg.connect(og.gain); o.connect(og); og.connect(pg); o.start(); l.start(); }
    const air = noise(520, 0.5, 'bandpass'); air.g.gain.value = 0.05; air.g.connect(m);
    N.pan = ac.createStereoPanner ? ac.createStereoPanner() : ac.createGain(); N.flut = noise(1500, 0.7, 'bandpass'); N.soft = noise(300, 0.6, 'bandpass'); N.flut.g.connect(N.pan); N.soft.g.connect(N.pan); N.pan.connect(m);
    N.breath = noise(330, 0.8, 'bandpass'); N.breath.g.connect(m); N.sniff = noise(1900, 1.1, 'bandpass'); N.sniff.g.connect(m); N.rum = ac.createGain(); N.rum.gain.value = 0; const rl = ac.createBiquadFilter(); rl.type = 'lowpass'; rl.frequency.value = 170; const am = ac.createGain(); am.gain.value = 0.6; const lfo = ac.createOscillator(); lfo.frequency.value = 23; const la = ac.createGain(); la.gain.value = 0.4; lfo.connect(la); la.connect(am.gain); lfo.start();
    for (const f of [46, 69.5, 92.4]) { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const g = ac.createGain(); g.gain.value = 0.34; o.connect(g); g.connect(am); o.start(); } am.connect(rl); rl.connect(N.rum); N.rum.connect(m);
  }
  const level = () => { if (ac) N.master.gain.setTargetAtTime(want && active && !document.hidden ? 0.9 : 0, ac.currentTime, 0.25); };
  document.addEventListener('visibilitychange', level);
  return {
    get nodes() { return ac && { ac, ...N }; },
    unlock() { if (!AC) return; if (!ac) build(); ac.resume(); want = on = true; level(); },
    toggle() { if (!ac || !want) { this.unlock(); return true; } want = false; level(); return false; },
    setActive(a) { active = a; level(); },
    event(n, d = {}) {
      if (!ac || !want) return; const t = ac.currentTime;
      if (n === 'sniff') { const g = N.sniff.g.gain; g.cancelScheduledValues(t); for (let i = 0; i < 3; i++) { const a = t + 0.06 + i * 0.29; g.setValueAtTime(0.0001, a); g.linearRampToValueAtTime(0.055 * (d.amt || 1), a + 0.07); g.linearRampToValueAtTime(0.0001, a + 0.19); } }
      if (n === 'startle' || n === 'dart') { const g = N.rum.gain; g.cancelScheduledValues(t); g.setTargetAtTime(0.11, t, 0.08); g.setTargetAtTime(0, t + 0.45, 0.35); }
      if (n === 'land') { const g = N.rum.gain; g.cancelScheduledValues(t); g.setTargetAtTime(0.055, t + 1.2, 0.6); g.setTargetAtTime(0, t + 4.4, 0.9); }
    },
    // s: { pos: insect in picture units, cam: THREE.Camera, flap 0..1, phase, breath -1..1 }
    update(dt, s) {
      if (!ac || !want) return; const t = ac.currentTime, e = s.cam.matrixWorld.elements, dx = s.pos.x - e[12], dy = s.pos.y - e[13], dz = s.pos.z - e[14], r = Math.hypot(dx, dy, dz) || 1, side = (dx * e[0] + dy * e[1] + dz * e[2]) / r; const near = Math.min(1, 0.55 / r) ** 1.5;
      const beat = Math.max(0, Math.sin(s.phase)) * s.flap; N.flut.g.gain.setTargetAtTime(0.16 * near * beat, t, 0.008); N.soft.g.gain.setTargetAtTime(0.50 * near * beat, t, 0.010); N.flut.bp.frequency.setTargetAtTime(1000 + 900 * near, t, 0.1); if (N.pan.pan) N.pan.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, side)), t, 0.05);
      const b = s.breath; N.breath.g.gain.setTargetAtTime(0.060 * Math.abs(b) ** 1.5 * (b > 0 ? 1 : 0.7), t, 0.12); N.breath.bp.frequency.setTargetAtTime(b > 0 ? 420 : 260, t, 0.2);
    },
  };
}
