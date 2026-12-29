// 一致度：できた形と色を、絵と同じ向きから写して見くらべる（画面の機能は使わない。計算だけ）
//   返り値 { list: [{ id, shape, color, W, H, seen, want }], shape, color }　shape・color は 0〜1
import { raster } from './unwrap.js';
const TALL = 420, NEAR = 1; // 見くらべる絵の高さと、ずれを許す点の数
const SEE = { front: [0, 2, -1], back: [0, 2, 1], left: [2, 0, 1], right: [2, 0, -1] }; // [見ている軸, 絵の横になる軸, 絵の右に向かう符号]。奥から手前は front・left が +、back・right が -
const lab = (r, g, b) => { const f = (v) => { v /= 255; return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92; }, R = f(r), G = f(g), B = f(b), h = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116), y = h(0.2126 * R + 0.7152 * G + 0.0722 * B); return [116 * y - 16, 500 * (h((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047) - y), 200 * (y - h((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883))]; };

function shrink({ width, height, data }, k, W, H, x0) { // 絵を縮める（色は、見えている所だけで平均する）
  const c = new Float32Array(W * H * 3), a = new Float32Array(W * H);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { let s = 0, n = 0; const o = [0, 0, 0], u0 = Math.floor((x - x0) * k), u1 = Math.max(u0 + 1, Math.floor((x - x0 + 1) * k)); for (let v = Math.floor(y * k); v < Math.max(Math.floor(y * k) + 1, Math.floor((y + 1) * k)); v += 1) for (let u = u0; u < u1; u += 1) { n += 1; if (u < 0 || v >= height || u >= width) continue; const i = (v * width + u) * 4; if (data[i + 3] < 128) continue; s += 1; for (let e = 0; e < 3; e += 1) o[e] += data[i + e]; } a[y * W + x] = s / n; if (s) for (let e = 0; e < 3; e += 1) c[(y * W + x) * 3 + e] = o[e] / s; }
  return { c, a };
}
function shoot({ positions: P, index: I, uvs }, image, id, W, H, px, top, mid, size) { // 絵と同じ向きから、遠近感なしで写す
  const [d, h, sg] = SEE[id], near = id === 'front' || id === 'left' ? 1 : -1, z = new Float32Array(W * H).fill(-Infinity), c = new Float32Array(W * H * 3), a = new Float32Array(W * H);
  for (let f = 0; f < I.length; f += 3) { const v = [0, 1, 2].map((e) => I[f + e] * 3), t = v.map((o) => [W / 2 + ((P[o + h] - mid) * sg) / px, (top - P[o + 1]) / px]); raster(t, W, H, (x, y, l, m, n) => { const o = y * W + x, q = (l * P[v[0] + d] + m * P[v[1] + d] + n * P[v[2] + d]) * near; if (q <= z[o]) return; z[o] = q; a[o] = 1; const g = f * 2, u = Math.min(size - 1, Math.max(0, Math.floor((l * uvs[g] + m * uvs[g + 2] + n * uvs[g + 4]) * size))), w = Math.min(size - 1, Math.max(0, Math.floor((1 - (l * uvs[g + 1] + m * uvs[g + 3] + n * uvs[g + 5])) * size))), i = (w * size + u) * 4; for (let e = 0; e < 3; e += 1) c[o * 3 + e] = image[i + e]; }, 0); }
  return { c, a };
}
const grow = (a, W, H, r) => { const o = new Uint8Array(W * H); for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if (a[y * W + x] >= 0.5) for (let j = Math.max(0, y - r); j <= Math.min(H - 1, y + r); j += 1) for (let i = Math.max(0, x - r); i <= Math.min(W - 1, x + r); i += 1) o[j * W + i] = 1; return o; };

export function score(mesh, image, views, size = 512) {
  const P = mesh.positions, lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; for (let i = 0; i < P.length; i += 1) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]); }
  // 細い先は、作るときに少し短くなることがある。上と下の欠けた分（ts・bs）と横の位置は、いちばん重なる所で見る
  const list = []; let ts = [0, 3, 6, 10], bs = [0, 3, 6]; for (const id of Object.keys(SEE)) {
    const v = views[id]; if (!v) continue; const [, h, sg] = SEE[id], k = v.height / TALL, H = TALL, W = Math.ceil(Math.max(v.width / k, (hi[h] - lo[h]) / ((hi[1] - lo[1]) / TALL))) + 24;
    const base = Math.round((W - v.width / k) / 2), wants = []; for (let s = -12; s <= 12; s += 1) wants.push(shrink(v, k, W, H, base + s)); let best = null;
    for (const t of ts) for (const b of bs) { const px = (hi[1] - lo[1]) / (TALL - t - b), seen = shoot(mesh, image, id, W, H, px, hi[1] + t * px, (lo[h] + hi[h]) / 2, size); for (const want of wants) { let n = 0; for (let i = 0; i < want.a.length; i += 1) { const a = want.a[i] >= 0.5; if (a && seen.a[i]) n += 1; else if (a || seen.a[i]) n -= 0.5; } if (!best || n > best.n) best = { n, want, seen, t, b }; } }
    ts = [best.t]; bs = [best.b]; const { want, seen } = best, A = grow(want.a, W, H, NEAR), B = grow(seen.a, W, H, NEAR); let w = 0, s = 0, wb = 0, sa = 0, e = 0, m = 0;
    for (let i = 0; i < W * H; i += 1) { const a = want.a[i] >= 0.5, b = seen.a[i] > 0; if (a) { w += 1; wb += B[i]; } if (b) { s += 1; sa += A[i]; } if (a && b) { const p = lab(want.c[i * 3], want.c[i * 3 + 1], want.c[i * 3 + 2]); let d = 60; for (const o of [0, -1, 1, -W, W]) if (seen.a[i + o]) { const q = lab(seen.c[(i + o) * 3], seen.c[(i + o) * 3 + 1], seen.c[(i + o) * 3 + 2]); d = Math.min(d, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])); } e += d; m += 1; } }
    const kept = w ? wb / w : 0, clean = s ? sa / s : 0; list.push({ id, shape: kept + clean ? (2 * kept * clean) / (kept + clean) : 0, kept, clean, color: m ? Math.max(0, 1 - e / m / 50) : 0, W, H, seen, want });
  }
  const f = list.find((x) => x.id === 'front'), rest = list.filter((x) => x !== f), mix = (key) => (f ? (f[key] * 2 + rest.reduce((t, x) => t + x[key], 0)) / (2 + rest.length) : 0);
  return { list, shape: mix('shape'), color: mix('color') };
}
