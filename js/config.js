// One place for the numbers that describe the real world.
export const CFG = {
  printWidth: 0.45,          // metres: width of the printed picture on the wall. Change this if you print another size.
  insectScale: 1.2,          // 1 = exact life size (about 9.5 cm wingspan); 1.2 = a large monarch, easier to see on a phone
  frameLedge: 0.012,         // metres above the picture's top edge where the butterfly perches
  beat: 10.6,                // wingbeats per second (measured on live monarchs: 10.4 to 10.9)
  cruise: 1.15,              // metres per second (measured: 0.8 to 1.3)
  cameraLongFov: 63,         // degrees seen along the long side of a phone's main camera in video mode
  relief: 0.2,               // depth of the lion behind the glass, in picture widths
};
export const ASPECT = 2760 / 2208;
export const px = (x, y) => [x / 2208 - 0.5, 0.5 * ASPECT - y / 2208];   // original image pixels -> picture units
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export function rng(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// spring with damping ratio; state = [value, velocity]
export function spring(s, target, w, z, dt) { const a = w * w * (target - s[0]) - 2 * z * w * s[1]; s[1] += a * dt; s[0] += s[1] * dt; return s[0]; }
export async function retry(fn, n = 4) { for (let i = 0; ; i++) { try { return await fn(); } catch (e) { if (i >= n - 1) throw e instanceof Error ? e : new Error('could not load a file'); await new Promise((r) => setTimeout(r, 300 * (i + 1))); } } }
