import * as THREE from 'three';
import { MindARThree } from '../vendor/mindar-image-three.prod.js';
import { CFG, clamp, ss, damp } from './config.js';
import { createWorld } from './world.js';
import { createAudio } from './audio.js';
import { createMatch } from './match.js';
import { refinePose } from './pose.js';

// AR page. MindAR finds the print; the lion is drawn with MindAR's own camera so it lies exactly on the paper; the insect
// is drawn with a realistic phone lens. When the print leaves the view, the gyroscope keeps the room in place.
const q = new URLSearchParams(location.search), $ = (id) => document.getElementById(id);
const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
const audio = createAudio(); let running = null, worldP = null;
globalThis.__cameraLongFov = q.has('fov45') ? 0 : CFG.cameraLongFov;      // our copy of MindAR reads this (it assumes 45 degrees otherwise, which misplaces the picture when seen at an angle)
if (!q.has('norefine')) globalThis.__refinePose = refinePose;
const DPR = Math.min(window.devicePixelRatio || 1, 2);

// ---------------------------------------------------------------- gyroscope
const gyro = { have: false, q: new THREE.Quaternion(), align: new THREE.Quaternion(), ok: false, t: 0 };
const eu = new THREE.Euler(), qh = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2), qz = new THREE.Quaternion(), zed = new THREE.Vector3(0, 0, 1), D2R = Math.PI / 180;
function onOrient(e) { if (e.alpha == null) return; eu.set(e.beta * D2R, e.alpha * D2R, -e.gamma * D2R, 'YXZ'); const so = (screen.orientation && screen.orientation.angle) ?? window.orientation ?? 0; gyro.q.setFromEuler(eu).multiply(qh).multiply(qz.setFromAxisAngle(zed, -so * D2R)); gyro.have = true; gyro.t = performance.now(); }
const asks = typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function';
addEventListener('deviceorientation', onOrient);      // on iPhone nothing arrives until permission is granted
function askMotion() { if (asks && !gyro.asked) { gyro.asked = true; DeviceOrientationEvent.requestPermission().catch(() => { gyro.asked = false; }); } }

async function start() {
  $('err').style.display = 'none'; $('retry').style.display = 'none'; $('line').style.display = 'block'; $('status').textContent = 'Starting the camera…';
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return fail('This page needs the camera. Open it in Safari or Chrome with the https address from the QR code.');
  if (q.has('fakecam')) await (await import('../dev-fakecam.js')).installFakeCam();
  let mind;
  try {
    worldP = worldP || createWorld({ mobile, seed: q.has('seed') ? +q.get('seed') : null, onEvent: (n, d) => audio.event(n, d), onProgress: (p) => { $('line').firstElementChild.style.width = 10 + p * 60 + '%'; } });
    mind = new MindARThree({ container: $('ar'), imageTargetSrc: './targets.mind', uiLoading: 'no', uiScanning: 'no', uiError: 'no', filterMinCF: +(q.get('cf') || 0.001), filterBeta: +(q.get('beta') || 1000), warmupTolerance: 2, missTolerance: 6 });
  } catch (e) { worldP = null; return fail('This phone could not start 3D graphics: ' + e.message); }
  const anchor = mind.addAnchor(0); let world;
  try { const cam = mind.start().catch((e) => { throw Object.assign(new Error('camera'), { why: e }); }); cam.catch(() => {}); world = await worldP; $('line').firstElementChild.style.width = '80%'; $('status').textContent = 'Getting ready…'; const ask = setTimeout(() => ($('status').textContent = 'Allow the camera when your phone asks'), 2500); try { await cam; } finally { clearTimeout(ask); } }
  catch (e) { try { mind.stop(); } catch {} $('ar').innerHTML = ''; if (e.message !== 'camera') { worldP = null; return fail('The artwork could not load. Check the connection and try again.'); } return fail('The camera did not start. Allow camera access for this page, then tap Try again.'); }
  running = run(mind, anchor, world);
  $('intro').style.opacity = 0; setTimeout(() => ($('intro').style.display = 'none'), 520); $('hud').style.display = 'flex'; $('sound').style.display = 'block'; $('hint').style.display = 'block';
}
function fail(msg) { $('intro').style.display = 'flex'; $('intro').style.opacity = 1; $('line').style.display = 'none'; $('status').textContent = ''; $('err').style.display = 'block'; $('err').textContent = msg; $('retry').style.display = 'inline-block'; }

function run(mind, anchor, world) {
  const R = mind.renderer, video = mind.video, pic = new THREE.PerspectiveCamera(45, 1, 0.01, 80), lens = new THREE.PerspectiveCamera(45, 1, 0.01, 80); R.outputColorSpace = THREE.LinearSRGBColorSpace; let dpr = DPR; R.setPixelRatio(dpr); pic.matrixAutoUpdate = lens.matrixAutoUpdate = false;
  const iw = mind.controller.inputWidth, ih = mind.controller.inputHeight, halfM = 1 / mind.controller.getProjectionMatrix()[5], halfR = Math.tan(CFG.cameraLongFov * D2R / 2) * ih / Math.max(iw, ih), K = halfR / halfM;       // K: how much closer we really are than MindAR thinks
  function fit() { const W = $('ar').clientWidth, H = $('ar').clientHeight, va = iw / ih, dh = va > W / H ? H : W / va; R.setPixelRatio(dpr); R.setSize(W, H); for (const [c, h] of [[pic, halfM], [lens, halfR]]) { c.fov = 2 * Math.atan(h * H / dh) / D2R; c.aspect = W / H; c.updateProjectionMatrix(); } }
  addEventListener('resize', fit); fit();
  // a sharper camera picture for the eye; the tracker keeps reading its original small size
  const tr = video.srcObject && video.srcObject.getVideoTracks()[0]; if (tr && tr.applyConstraints && !q.has('sd') && !q.has('fakecam')) { const a = iw / ih, L = 1280; tr.applyConstraints({ width: { ideal: a >= 1 ? L : Math.round(L * a) }, height: { ideal: a >= 1 ? Math.round(L / a) : L }, frameRate: { ideal: 30 } }).then(() => setTimeout(() => { if (Math.abs(video.videoWidth / video.videoHeight - a) > 0.02) tr.applyConstraints({ width: iw, height: ih }); }, 900)).catch(() => {}); }

  // pose of the two cameras in picture space
  const T = { tracked: false, ever: false, lostAt: -1e9, foundAt: 0, pos: new THREE.Vector3(0, 0, 2), quat: new THREE.Quaternion(), pPos: new THREE.Vector3(0, 0, 2), pQuat: new THREE.Quaternion(), p: new THREE.Vector3(), r: new THREE.Quaternion(), blend: 1, bp: new THREE.Vector3(), bq: new THREE.Quaternion() };
  const m = new THREE.Matrix4(), sc = new THREE.Vector3(), tv = new THREE.Vector3(), rq = new THREE.Quaternion(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), e3 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1); let fresh = false;
  anchor.onTargetUpdate = () => { fresh = true; };
  anchor.onTargetFound = () => { const now = performance.now(), away = now - T.lostAt; T.foundAt = now; if (!T.ever || (away > 2500 && !gyro.ok && world.bird.home) || away > 30000) { world.reset(); show = 0; } else if (T.ever && gyro.ok) { T.blend = 0; T.bp.copy(lens.position); T.bq.copy(lens.quaternion); } T.snap = true; T.tracked = T.ever = true; if (match && away > 1500) match.reset(); audio.setActive(true); };
  anchor.onTargetLost = () => { T.tracked = false; T.lostAt = performance.now(); };
  function readPose() {                                    // anchor.group.matrix: picture -> tracker camera, with one uniform scale
    const M = anchor.group.matrix; M.decompose(tv, rq, sc); if (!isFinite(sc.x) || sc.x < 1e-6) return; rq.invert(); T.pPos.copy(tv).divideScalar(-sc.x).applyQuaternion(rq); T.pQuat.copy(rq);
    const e = M.elements, s = sc.x; e1.set(e[0] * K, e[1] * K, e[2]).divideScalar(s); e2.set(e[4] * K, e[5] * K, e[6]).divideScalar(s); const l = (e1.length() + e2.length()) / 2; tv.set(e[12] * K, e[13] * K, e[14]).divideScalar(s * l); e1.normalize(); e2.normalize(); const c = e1.dot(e2) / 2; e3.copy(e1); e1.addScaledVector(e2, -c).normalize(); e2.addScaledVector(e3, -c).normalize(); e3.crossVectors(e1, e2).normalize(); e2.crossVectors(e3, e1);
    m.makeBasis(e1, e2, e3); rq.setFromRotationMatrix(m).invert(); T.r.copy(rq); T.p.copy(tv).negate().applyQuaternion(rq);
  }
  let match = null; createMatch(world.lion.U, 'poster.jpg').then((m) => (match = m), () => {});
  // room light from the camera picture
  const lc = document.createElement('canvas'); lc.width = lc.height = 24; const lx = lc.getContext('2d', { willReadFrequently: true }); let lt = 0; const lg = { l: 1, r: 1, g: 1, b: 1 };
  function roomLight(dt) { lt -= dt; if (lt < 0) { lt = 0.3; try { lx.drawImage(video, 0, 0, 24, 24); const d = lx.getImageData(0, 0, 24, 24).data; let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < d.length; i += 4) { const x = (i / 4) % 24, y = (i / 96) | 0; if (T.tracked && x > 6 && x < 17 && y > 5 && y < 18) continue; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; } r /= n * 255; g /= n * 255; b /= n * 255; const L = r * 0.3 + g * 0.59 + b * 0.11 + 0.02; lg.l = clamp(0.30 + L * 1.35, 0.32, 1.25); lg.r = clamp(1 + (r / L - 1) * 0.55, 0.75, 1.3); lg.g = clamp(1 + (g / L - 1) * 0.55, 0.8, 1.2); lg.b = clamp(1 + (b / L - 1) * 0.55, 0.65, 1.3); } catch {} } const w = world.light; w.lum = damp(w.lum, lg.l, 2, dt); w.tint.r = damp(w.tint.r, lg.r, 2, dt); w.tint.g = damp(w.tint.g, lg.g, 2, dt); w.tint.b = damp(w.tint.b, lg.b, 2, dt); }

  // compile every shader and upload every texture while the intro still covers the screen, so the launch never stutters
  { lens.position.set(0.1, 0, 1.6); pic.position.copy(lens.position); for (const c of [pic, lens]) { c.updateMatrix(); c.matrixWorld.copy(c.matrix); c.matrixWorldInverse.copy(c.matrix).invert(); c.matrixWorldAutoUpdate = false; } world.setCamera(lens); world.setOpacity(1); world.bird.morph = 0.2; world.bird.home = false; world.bird.pos.z = 0.1; world.sync(); world.render(R, lens, { w: 300, h: 300 }, { picCam: pic }); R.render(world.scene, pic); R.render(world.room, lens); world.reset(); R.clear(); }
  let show = 0, air = 0, last = performance.now(), off = 0, slow = 0, fast = 0, level = 0; const dv = new THREE.Vector2(), ndc = new THREE.Vector3(), cv = new THREE.Vector3(), qt = new THREE.Quaternion(), state = { ms: 16 };
  const LV = [[DPR, 1], [Math.min(DPR, 1.6), 0.8], [Math.min(DPR, 1.3), 0.6], [1, 0.45]];
  R.setAnimationLoop(() => {
    const now = performance.now(), raw = (now - last) / 1000, dt = Math.min(raw, 0.1); last = now; state.ms = state.ms * 0.95 + raw * 1000 * 0.05;
    if (raw < 0.2 && T.tracked && now - T.foundAt > 3500) { slow = state.ms > 37 ? slow + dt : 0;      /* 33 ms is a phone capped at 30 fps (low power), not a slow one */ fast = state.ms < 18 ? fast + dt : 0; if (slow > 1.6 && level < 3) { level++; slow = 0; state.ms = 22; dpr = LV[level][0]; world.quality = LV[level][1]; world.lion.setDetail(1 - level * 0.22); fit(); } }       // keep it smooth on slower phones
    world.bird.slow = state.ms > 26 ? 0.82 : 1; world.shutter = clamp(state.ms / 1000 * 0.42, 1 / 150, 1 / 75);
    gyro.ok = gyro.have && now - gyro.t < 1500;
    if (T.tracked) {
      if (fresh || T.snap) { readPose(); fresh = false; } const k = T.snap ? 1 : 1 - Math.exp(-30 * dt); T.snap = false;                      // glide between tracker updates
      pic.position.lerp(T.pPos, k); pic.quaternion.slerp(T.pQuat, k); T.pos.lerp(T.p, k); T.quat.slerp(T.r, k);
      if (gyro.ok) { qt.copy(gyro.q).invert().premultiply(T.quat); if (!gyro.set) { gyro.align.copy(qt); gyro.set = true; } else gyro.align.slerp(qt, 1 - Math.exp(-4 * dt)); }
    } else if (T.ever && gyro.ok && gyro.set) { qt.copy(gyro.align).multiply(gyro.q); T.quat.slerp(qt, 1 - Math.exp(-40 * dt)); }
    T.blend = Math.min(1, T.blend + dt / 0.55); const bl = ss(0, 1, T.blend); lens.position.copy(T.bp).lerp(T.pos, T.blend < 1 ? bl : 1); lens.quaternion.copy(T.bq).slerp(T.quat, T.blend < 1 ? bl : 1);
    for (const c of [pic, lens]) { c.matrix.compose(c.position, c.quaternion, one); c.matrixWorld.copy(c.matrix); c.matrixWorldInverse.copy(c.matrix).invert(); c.matrixWorldAutoUpdate = false; }
    const lost = (now - T.lostAt) / 1000, world3 = T.tracked || (T.ever && gyro.ok && gyro.set);
    show = T.tracked && (!match || match.st.ok || now - T.foundAt > 700) ? Math.min(1, show + dt / 0.45) : Math.max(0, show - dt / 0.3); air = world3 ? Math.min(1, air + dt / 0.35) : lost < 0.35 ? air : Math.max(0, air - dt / 0.4);
    if (T.ever && !T.tracked && !gyro.ok && lost > 1.2 && !world.bird.home && !T.called) { T.called = true; world.bird.callHome(); } if (T.tracked) T.called = false;
    world.setOpacity(ss(0, 1, show), ss(0, 1, air)); roomLight(dt);
    const alive = T.ever && (world3 ? (T.tracked ? show >= 1 || world.t > 0.4 : !world.bird.home || lost < 12) : lost < 2.5);
    world.setCamera(lens); if (alive && !window.__freeze) world.step(dt); if (window.__nolay) world.setOpacity(0, 0);
    R.getDrawingBufferSize(dv); R.autoClear = true;
    if (T.tracked && match) { match.update(dt, video, pic, iw, ih, halfM, R.domElement.height / (2 * Math.tan(pic.fov * D2R / 2)) / ((video.videoHeight || ih) / (2 * halfM))); const s0 = match.st.soft || 0; world.lion.U.uSoft.value = damp(world.lion.U.uSoft.value, s0 * (1 - 0.55 * ss(0.6, 3, world.t)), show < 1 ? 60 : 2, dt); }
    if (T.ever) { world.render(R, lens, { w: dv.x, h: dv.y }, { picCam: pic, pxSize: 2 * Math.tan(pic.fov * D2R / 2) * Math.max(0.3, pic.position.length()) / dv.y, shadow: 0.42 * clamp(world.light.lum, 0.6, 1), noise: match && match.st.noise || 0, grain: 0.05 + 0.05 * clamp(1 - world.light.lum, 0, 0.7) }); R.render(world.scene, pic); R.autoClear = false; R.render(world.room, lens); } else R.clear();
    // where is it? a small arrow at the edge of the screen
    cv.copy(world.b).applyMatrix4(lens.matrixWorldInverse); ndc.copy(world.b).project(lens); const beh = cv.z > -0.02, out = alive && world3 && !world.bird.home && (beh || Math.abs(ndc.x) > 0.98 || Math.abs(ndc.y) > 0.98); off = out ? off + dt : 0; const ar = $('arrow'); ar.classList.toggle('on', off > 0);
    if (off > 0) { const W = $('ar').clientWidth, H = $('ar').clientHeight; let dx = cv.x, dy = cv.y; if (!beh) { dx = ndc.x * W; dy = ndc.y * H; } else if (Math.abs(dx) < 0.25) dx = dx < 0 ? -0.25 : 0.25; if (beh) dy *= 0.35; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l; const f = Math.min((W / 2 - 40) / (Math.abs(dx) || 1e-3), (H / 2 - 84) / (Math.abs(dy) || 1e-3)); ar.style.transform = `translate(${W / 2 + dx * f}px, ${H / 2 - dy * f}px)`; $('arrowTip').setAttribute('transform', `rotate(${-Math.atan2(dy, dx) / D2R} 27 27)`); }
    const hint = !T.tracked && (!T.ever || lost > 0.6) && !(world3 && !world.bird.home && lost < 14); $('hint').style.display = hint ? 'block' : 'none'; if (hint) $('hint').textContent = T.ever ? 'Point back at the painting' : 'Point your camera at the painting';
    if (!world3 && lost > 2.5) audio.setActive(false); audio.update(dt, { pos: world.b, cam: lens, flap: alive ? world.bird.flapPower() : 0, phase: world.bird.psi, breath: T.tracked ? world.lion.breathRate || 0 : 0 });
  });
  // taps
  const ray = new THREE.Raycaster(), P = CFG.printWidth;
  $('ar').onclick = (ev) => {       // on the container: MindAR lays an empty CSS layer over the canvas
    if (!T.ever) return; const b = R.domElement.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2((ev.clientX - b.left) / b.width * 2 - 1, 1 - (ev.clientY - b.top) / b.height * 2), lens); const o = ray.ray.origin, d = ray.ray.direction, k = -o.z / d.z, x = o.x + d.x * k, y = o.y + d.y * k;
    if (k > 0 && T.tracked && world.lion.hit({ x, y })) { world.lion.event('poke'); return; } if (k > 0 && k < 8 && Math.abs(x) < 2.6 && Math.abs(y) < 2) { world.bird.callToWall(x * P, y * P); return; }
    const to = o.clone().addScaledVector(d, 0.42 / P).multiplyScalar(P); world.bird.callToAir(() => to.clone());
  };
  $('replay').onclick = (e) => { e.stopPropagation(); world.reset(); show = 0; };
  window.__match = () => match && match.st; window.__picCorners = () => [[-0.5, 0.625], [0.5, 0.625], [0.5, -0.625], [-0.5, -0.625]].map(([x, y]) => { const v = new THREE.Vector3(x, y, 0).applyMatrix4(m.copy(pic.matrix).invert()); return [iw / 2 + v.x / -v.z * ih / 2 / halfM, ih / 2 - v.y / -v.z * ih / 2 / halfM]; });
  window.__audio = audio; window.__world = world; window.__T = T; window.__gyro = gyro; window.__lens = lens; window.__state = state; window.__ready = true; return { world };
}
let tapped = false; addEventListener('click', (e) => { if (tapped || !running) return; tapped = true; askMotion(); audio.unlock(); $('mute').classList.remove('off'); $('sound').style.display = 'none'; if (e.target.closest && e.target.closest('#mute')) e.stopPropagation(); }, true);
$('mute').onclick = (e) => { e.stopPropagation(); $('mute').classList.toggle('off', !audio.toggle()); };
$('retry').addEventListener('click', start);
start();
