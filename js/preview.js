import * as THREE from 'three';
import { CFG, ASPECT, clamp, ss, damp } from './config.js';
import { createWorld } from './world.js';
import { createAudio } from './audio.js';

// The same scene as the AR page, hung on the wall of a simple room. Drag to orbit, scroll to zoom, click to call the butterfly.
const q = new URLSearchParams(location.search), $ = (id) => document.getElementById(id);
if (q.has('clean')) document.body.classList.add('clean');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: q.has('clean') }); renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setClearColor(0x000000, 1); document.body.prepend(renderer.domElement);
const camera = new THREE.PerspectiveCamera(34, 1, 0.02, 60); const audio = createAudio();
const world = await createWorld({ seed: q.has('seed') ? +q.get('seed') : q.has('hold') || q.has('t') ? 5 : null, onEvent: (n, d) => audio.event(n, d) }); const scene = world.scene;

// room: plaster wall with a soft wash of light, a floor line, a thin dark frame
const wall = new THREE.Mesh(new THREE.PlaneGeometry(16, 10), new THREE.ShaderMaterial({ depthWrite: false, vertexShader: 'varying vec3 p; void main(){ p=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: `precision highp float; varying vec3 p;
  float h(vec2 a){ return fract(sin(dot(a,vec2(127.1,311.7)))*43758.5453); } float n(vec2 a){ vec2 i=floor(a),f=fract(a); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y); }
  void main(){ float g=n(p.xy*38.)*.5+n(p.xy*90.)*.3+n(p.xy*7.)*.2; float e=n(p.xy*38.+.12)*.5+n(p.xy*90.+.12)*.3+n(p.xy*7.+.12)*.2; float l=exp(-dot(p.xy-vec2(.1,.35),p.xy-vec2(.1,.35))*.16); vec3 c=mix(vec3(.60,.565,.52),vec3(.885,.86,.82),l); c*=1.+(g-e)*.35+(g-.5)*.02;
  vec2 d=abs(p.xy-vec2(-.02,-.035))-vec2(.52,.645); float s=length(max(d,0.)); c*=1.-.34*exp(-s*26.)*step(0.,max(d.x,d.y)+1.); c+=(h(gl_FragCoord.xy)-.5)/200.; gl_FragColor=vec4(c,1.); }` })); wall.position.z = -0.028; wall.renderOrder = -5; scene.add(wall);
const fm = (w, h, x, y, s) => { const g = new THREE.BoxGeometry(w, h, 0.076); const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { s: { value: s } }, vertexShader: 'varying vec3 n; varying vec3 p; void main(){ n=normal; p=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec3 n; varying vec3 p; uniform float s; void main(){ float l=.45+.4*max(dot(n,normalize(vec3(.42,.8,.62))),0.); float g=.5+.5*sin(p.x*160.*s+p.y*160.*(1.-s)+sin(p.x*31.+p.y*37.)*2.); gl_FragColor=vec4(vec3(.20,.145,.105)*l*(1.+.10*g),1.); }' })); m.position.set(x, y, 0.010); m.renderOrder = -3; scene.add(m); };
const FW = 0.026, HH = ASPECT / 2; fm(1 + FW * 2, FW, 0, HH + FW / 2, 0); fm(1 + FW * 2, FW, 0, -HH - FW / 2, 0); fm(FW, ASPECT, -0.5 - FW / 2, 0, 1); fm(FW, ASPECT, 0.5 + FW / 2, 0, 1);

{ const t = new THREE.TextureLoader().load('poster.jpg'); const m = new THREE.Mesh(new THREE.PlaneGeometry(1, ASPECT), new THREE.MeshBasicMaterial({ map: t, toneMapped: false, depthWrite: false })); m.position.z = -0.001; m.renderOrder = -2; scene.add(m); }      // the paper itself
// camera: a person with a phone. Auto mode leans towards the action; orbit mode is yours.
const orb = { yaw: 0.0, pitch: 0.02, d: 2.75, tx: 0.02, ty: 0.02, auto: !q.has('orbit') }; const look = new THREE.Vector3(0, 0, 0), eye = new THREE.Vector3(0, 0, 2.75), want = new THREE.Vector3(), mid = new THREE.Vector3(0, 0, 2.75), wl = new THREE.Vector3(); let ct = 0;
function autoCam(dt) {
  ct += dt; const b = world.b, tall = innerHeight / innerWidth > 1.1, D = tall ? 2.85 : 2.75; const home = world.bird.home ? 1 : 0; const still = !home && world.bird.mode === 'perch' ? 1 : 0; const near = home ? 0.64 : still ? 0.74 : 0.95; const behind = b.z > eye.z - 0.35;
  want.set(0.16 * Math.sin(ct * 0.21) + (home ? 0.10 : clamp(b.x, -0.8, 0.9) * 0.22), 0.05 + 0.07 * Math.sin(ct * 0.17) + (home ? 0.03 : clamp(b.y, -0.6, 0.8) * 0.10), D * near); if (behind) want.z = D * 0.95; { const sw = ss(5, 8, ct) * 0.80 * Math.sin((ct - 5) * 0.36); want.x += sw; want.y += 0.22 * ss(5, 8, ct) * Math.sin(ct * 0.23); want.z -= Math.abs(sw) * 0.22; }      // walk from side to side: the frame is a window
  wl.set(home ? 0.10 : clamp(b.x, -0.9, 0.9) * (still ? 0.55 : 0.36), home ? 0.06 : clamp(b.y, -0.7, 0.8) * (still ? 0.46 : 0.30), 0); for (const k of ['x', 'y', 'z']) { mid[k] = damp(mid[k], want[k], k === 'z' ? (want.z > eye.z ? 2.6 : 1.1) : 2.2, dt); eye[k] = damp(eye[k], mid[k], k === 'z' ? (want.z > eye.z ? 2.6 : 1.1) : 2.2, dt); } look.x = damp(look.x, wl.x, 1.5, dt); look.y = damp(look.y, wl.y, 1.5, dt);
}
function place() { if (orb.auto) { camera.position.copy(eye); camera.lookAt(look); } else { camera.position.set(orb.tx + Math.sin(orb.yaw) * Math.cos(orb.pitch) * orb.d, orb.ty + Math.sin(orb.pitch) * orb.d, Math.cos(orb.yaw) * Math.cos(orb.pitch) * orb.d); camera.lookAt(orb.tx, orb.ty, 0); } camera.updateMatrixWorld(); }
function size() { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.fov = innerHeight > innerWidth ? 40 : 34; camera.updateProjectionMatrix(); } addEventListener('resize', size); size();
const dv = new THREE.Vector2(); function draw() { place(); world.setCamera(camera); renderer.getDrawingBufferSize(dv); const pxs = 2 * Math.tan(camera.fov * Math.PI / 360) * camera.position.z / dv.y; world.render(renderer, camera, { w: dv.x, h: dv.y }, { pxSize: pxs, shadow: 0.46 }); renderer.autoClear = true; renderer.render(scene, camera); renderer.autoClear = false; renderer.render(world.room, camera); renderer.autoClear = true; }
function advance(dt) { place(); world.setCamera(camera); let r = dt; while (r > 1e-6) { const h = Math.min(r, 1 / 60); autoCam(h); place(); world.setCamera(camera); world.step(h); r -= h; } }
let playing = !q.has('t') && !q.has('hold'), last = 0;
function restart() { ct = 0; eye.set(0.05, 0.03, (innerHeight / innerWidth > 1.1 ? 2.85 : 2.75) * 0.68); mid.copy(eye); look.set(0.05, 0.03, 0); world.reset(); }
restart();
window.__audio = audio; window.__world = world; window.__camera = camera; window.__orb = orb; window.__draw = draw; window.__adv = advance; window.__renderer = renderer;
window.__setT = (t) => { playing = false; if (t < world.t - 1e-4) restart(); advance(t - world.t); draw(); };
window.__look = (x, y, z, fov = 24, bg = 1) => { const b = world.b, k = 1 / CFG.printWidth; camera.fov = fov; camera.updateProjectionMatrix(); camera.position.set(b.x + x * k, b.y + y * k, b.z + z * k); camera.lookAt(b); camera.updateMatrixWorld(); const cp = world.bird.cam.pos.clone(); world.setCamera(camera); renderer.getDrawingBufferSize(dv); world.render(renderer, camera, { w: dv.x, h: dv.y }, { pxSize: 0.0005, shadow: 0.46 }); renderer.autoClear = true; renderer.render(scene, camera); renderer.autoClear = false; renderer.render(world.room, camera); renderer.autoClear = true; size(); };
window.__flat = () => { camera.aspect = innerWidth / innerHeight; camera.fov = 2 * Math.atan(0.625 / 4) * 180 / Math.PI; camera.updateProjectionMatrix(); camera.position.set(0, 0, 4); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(); renderer.getDrawingBufferSize(dv); world.setCamera(camera); world.render(renderer, camera, { w: dv.x, h: dv.y }, { pxSize: 1.25 / dv.y, shadow: 0 }); renderer.autoClear = true; renderer.render(scene, camera); renderer.autoClear = false; renderer.render(world.room, camera); renderer.autoClear = true; size(); };
window.__frame = async (dt, name) => { playing = false; advance(dt); draw(); const b = await new Promise((r) => renderer.domElement.toBlob(r, 'image/jpeg', 0.95)); await fetch('/save?name=' + name, { method: 'POST', body: b }); };
if (q.has('t')) window.__setT(parseFloat(q.get('t'))); else draw();
$('load').remove();
renderer.setAnimationLoop((now) => { const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now; if (!playing) return; advance(dt); draw(); const b = world.b; audio.update(dt, { pos: b, cam: camera, flap: world.bird.flapPower(), phase: world.bird.psi, breath: world.lion.breathRate || 0 }); });
// controls
let dn = null; const c = renderer.domElement, ray = new THREE.Raycaster();
c.addEventListener('pointerdown', (e) => { dn = { x: e.clientX, y: e.clientY, m: 0 }; c.setPointerCapture(e.pointerId); });
c.addEventListener('pointermove', (e) => { if (!dn) return; const dx = e.clientX - dn.x, dy = e.clientY - dn.y; dn.m += Math.abs(dx) + Math.abs(dy); dn.x = e.clientX; dn.y = e.clientY; if (dn.m > 6) { if (orb.auto) { orb.auto = false; orb.yaw = Math.atan2(camera.position.x, camera.position.z); orb.pitch = Math.asin(clamp(camera.position.y / camera.position.length(), -1, 1)); orb.d = camera.position.length(); $('cam').classList.add('off'); } orb.yaw = clamp(orb.yaw - dx * 0.005, -1.35, 1.35); orb.pitch = clamp(orb.pitch + dy * 0.004, -0.7, 0.9); } });
c.addEventListener('pointerup', (e) => { if (dn && dn.m < 6) { ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2), camera); const o = ray.ray.origin, d = ray.ray.direction, k = -o.z / d.z, x = o.x + d.x * k, y = o.y + d.y * k; if (world.lion.hit({ x, y })) world.lion.event('poke'); else if (k > 0 && Math.abs(x) < 2.4 && Math.abs(y) < 1.8) world.bird.callToWall(x * CFG.printWidth, y * CFG.printWidth); } dn = null; });
c.addEventListener('wheel', (e) => { e.preventDefault(); orb.d = clamp(orb.d * (1 + e.deltaY * 0.001), 0.6, 5); }, { passive: false });
$('cam').onclick = () => { orb.auto = !orb.auto; $('cam').classList.toggle('off', !orb.auto); }; $('re').onclick = restart; $('snd').onclick = () => $('snd').classList.toggle('off', !audio.toggle());
window.__ready = true;
