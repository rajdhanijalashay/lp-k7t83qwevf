import * as THREE from 'three';
import { CFG, ASPECT, clamp, ss, damp } from './config.js';
import { createLion } from './lion.js';
import { createButterfly, ButterflyRenderer } from './butterfly.js';
import { Monarch } from './flight.js';

// The whole piece: painted lion + living monarch. Used unchanged by the AR page and by the preview.
// World units are PICTURE WIDTHS (picture = 1 wide, centred on the origin, +z into the room).
export async function createWorld({ mobile = false, onEvent = () => {}, onProgress = () => {} } = {}) {
  let n = 0; const tick = (p) => p.then((r) => { onProgress(++n / 2); return r; });
  const [lion, bf] = await Promise.all([tick(createLion({ mobile, onEvent })), tick(createButterfly({ mobile }))]);
  const scene = new THREE.Scene(); scene.add(lion.group); const br = new ButterflyRenderer(bf, { mobile }); const room = new THREE.Scene(); room.add(br.shadow, br.quad);       // drawn after the picture, with the real lens
  // the painted butterfly itself, flat on the picture, until the 3D one has taken its place
  const sg = new THREE.PlaneGeometry(520 / 2208, 740 / 2208), st = bf.wings['fore-1'].tPaint.value;
  const sprite = new THREE.Mesh(sg, new THREE.ShaderMaterial({ uniforms: { t: { value: st }, o: { value: 1 } }, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'uniform sampler2D t; uniform float o; varying vec2 v; void main(){ vec4 c=texture2D(t,v); gl_FragColor=vec4(c.rgb*c.a,c.a)*o; }' }));
  sprite.position.set((1590 + 260) / 2208 - 0.5, ASPECT / 2 - (500 + 370) / 2208, 0); sprite.renderOrder = 5; scene.add(sprite);
  const bird = new Monarch(5), S = 1 / CFG.printWidth, toWorld = new THREE.Matrix4().makeScale(S, S, S);
  const bp = new THREE.Vector3(), bv = new THREE.Vector3(), cw = new THREE.Vector3(0, 0, 2.2), fwd = new THREE.Vector3();
  const light = { key: new THREE.Vector3(0.42, 0.80, 0.62).normalize(), lum: 1, tint: new THREE.Color(1, 1, 1) };
  let t = 0, acc = 0, opacity = 1, airOp = 1, sub = 1 / 120; const lw = new THREE.Vector3(0, 0, 2.2);
  const api = {
    scene, room, lion, bird, bf, br, light, quality: 1, shutter: 1 / 150,
    get t() { return t; }, get b() { return bp; },
    reset() { t = 0; acc = 0; bird.noseOff.set(0, 0, 0); bird.noseRot = 0; bird.reset(); lion.reset(); this.sync(); },
    // the picture fades with tracking; the insect in the room may outlive it
    setOpacity(o, air = o) { opacity = o; airOp = air; lion.setOpacity(o); lion.group.visible = o > 0.001; },
    // camera: where the viewer is, in world units
    setCamera(cam) { cam.updateMatrixWorld(); cw.setFromMatrixPosition(cam.matrixWorld); const e = cam.matrixWorld.elements, c = bird.cam; c.pos.copy(cw).multiplyScalar(CFG.printWidth); c.right.set(e[0], e[1], e[2]).normalize(); c.up.set(e[4], e[5], e[6]).normalize(); c.fwd.set(-e[8], -e[9], -e[10]).normalize(); },
    sync() { bp.copy(bird.pos).multiplyScalar(S); bv.copy(bird.vel).multiplyScalar(S); },
    step(dt) { acc += Math.min(dt, 0.25); while (acc >= sub - 1e-6) { acc -= sub; t += sub; bird.step(sub); this.sync(); const a = bird.act; lion.step(sub, { pos: bp, vel: bv, onNose: bird.home && bird.mode === 'perch', flap: bird.flapPower(), real: 1 - bird.morph }, cw, t < 0.35 || (a && a.k === 'freeze')); const nm = lion.noseMove; bird.noseOff.set(nm.x, nm.y, 0).multiplyScalar(CFG.printWidth); bird.noseRot = nm.a; } },
    // camera = real lens (insect, shadow) ; picCam = the tracker's own camera (picture), same as camera in the preview
    render(renderer, camera, view, opt = {}) {
      const op = bird.home ? opacity : airOp; lw.setFromMatrixPosition((opt.picCam || camera).matrixWorld);
      const L = bf.L, k = light.lum, tn = light.tint; const inP = 1 - ss(0.02, 0.30, bp.z);       // inside the picture it is lit like the painting, outside like the room
      L.uL.value.copy(light.key); L.uLc.value.setRGB(1.45 * tn.r, 1.36 * tn.g, 1.24 * tn.b).multiplyScalar(THREE.MathUtils.lerp(k, 1.05, inP)); L.uSkyC.value.setRGB(0.60 * tn.r, 0.62 * tn.g, 0.66 * tn.b).multiplyScalar(THREE.MathUtils.lerp(k, 1, inP)); L.uGrdC.value.setRGB(0.36 * tn.r, 0.32 * tn.g, 0.28 * tn.b).multiplyScalar(THREE.MathUtils.lerp(k, 1, inP));
      const x3 = 1 - clamp((bird.morph - 0.45) / 0.5, 0, 1); sprite.visible = bird.home && x3 < 1; sprite.material.uniforms.o.value = opacity * (1 - ss(0.5, 1, x3));
      const rad = bird.unit * S * 1.18, unitPx = bird.unit * S * camera.projectionMatrix.elements[5] * view.h / 2 / Math.max(0.12, bp.distanceTo(cw)); const poses = bird.poses(this.shutter, Math.round(br.maxSub * this.quality) || 1, toWorld, unitPx); const cd = bp.distanceTo(cw) * CFG.printWidth;
      const dof = cd < 0.24 ? (0.24 - cd) * 0.16 : 0;
      lion.setView(lw, opt.pxSize || 0.0012);
      br.render(renderer, camera, poses, bp, rad, view, { blur: dof, opacity: op * ss(0, 0.5, x3), lightDir: light.key.clone().negate(), soft: 0.22, shadow: (opt.shadow ?? 0.5) * op * (bird.mode === 'perch' && bird.home ? 0 : ss(0.0, 0.05, bp.z)), grain: opt.grain || 0, seed: t % 10, motion: bird.motion * bird.unit * S });
    },
    update() {}, inFront(camera) { return br.quad.visible; },
  };
  bird.on = (n) => { if (n === 'launch' || n === 'dart' || n === 'land' || n === 'wake') lion.event(n); onEvent(n); };
  api.sync(); lion.step(0, { pos: bp, vel: bv, onNose: true, flap: 0 }, cw, true); return api;
}
