// 一致度：できた形と色を、絵と同じ向きから写して見くらべる（画面の機能は使わない。計算だけ）
//   返り値 { list: [{ id, shape, color, W, H, seen, want }], shape, color }　shape・color は 0〜1
import { raster } from './unwrap.js';
const TALL = 420, NEAR = 1; // 見くらべる絵の高さと、ずれを許す点の数
export const SEE = { front: [0, 2, -1], back: [0, 2, 1], left: [2, 0, 1], right: [2, 0, -1] }; // [見ている軸, 絵の横になる軸, 絵の右に向かう符号]。奥から手前は front・left が +、back・right が -
export const lab = (r, g, b) => { const f = (v) => { v /= 255; return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92; }, R = f(r), G = f(g), B = f(b), h = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116), y = h(0.2126 * R + 0.7152 * G + 0.0722 * B); return [116 * y - 16, 500 * (h((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047) - y), 200 * (y - h((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883))]; };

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
function slide({ c, a }, W, H, s) { const C = new Float32Array(c.length), A = new Float32Array(a.length); for (let y = 0; y < H; y += 1) { const from = Math.max(0, -s), to = Math.min(W, W - s), o = y * W; A.set(a.subarray(o + from, o + to), o + from + s); C.set(c.subarray((o + from) * 3, (o + to) * 3), (o + from + s) * 3); } return { c: C, a: A }; } // 横へ s だけずらす
// 2倍で写した絵を縮める（素材の絵と同じように、細かい模様をならしてからくらべる）
function halve({ c, a }, W, H) { const C = new Float32Array(W * H * 3), A = new Float32Array(W * H); for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { let n = 0; const o = y * W + x; for (const i of [(y * 2) * W * 2 + x * 2, (y * 2) * W * 2 + x * 2 + 1, (y * 2 + 1) * W * 2 + x * 2, (y * 2 + 1) * W * 2 + x * 2 + 1]) if (a[i]) { n += 1; for (let e = 0; e < 3; e += 1) C[o * 3 + e] += c[i * 3 + e]; } if (n) for (let e = 0; e < 3; e += 1) C[o * 3 + e] /= n; A[o] = n >= 2 ? 1 : 0; } return { c: C, a: A }; }
const grow = (a, W, H, r) => { const o = new Uint8Array(W * H); for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if (a[y * W + x] >= 0.5) for (let j = Math.max(0, y - r); j <= Math.min(H - 1, y + r); j += 1) for (let i = Math.max(0, x - r); i <= Math.min(W - 1, x + r); i += 1) o[j * W + i] = 1; return o; };

export function score(mesh, image, views, size = 512) {
  const P = mesh.positions, lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; for (let i = 0; i < P.length; i += 1) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]); }
  // 細い先は、作るときに少し短くなることがある。上と下の欠けた分（ts・bs）と横の位置は、いちばん重なる所で見る
  const list = []; let ts = [0, 3, 6, 10], bs = [0, 3, 6]; for (const id of Object.keys(SEE)) {
    const v = views[id]; if (!v) continue; const [, h, sg] = SEE[id], k = v.height / TALL, H = TALL, W = Math.ceil(Math.max(v.width / k, (hi[h] - lo[h]) / ((hi[1] - lo[1]) / TALL))) + 24;
    const base = Math.round((W - v.width / k) / 2), wants = []; const one = shrink(v, k, W, H, base); for (let s = -12; s <= 12; s += 1) wants.push(s ? slide(one, W, H, s) : one); let best = null;
    const shot = (t, b, m = 1) => { const px = (hi[1] - lo[1]) / (TALL - t - b); return shoot(mesh, image, id, W * m, H * m, px / m, hi[1] + t * px, (lo[h] + hi[h]) / 2, size); }, tried = new Set();
    const go = (t, b, from = 0, to = wants.length - 1) => { if (t < 0 || b < 0 || tried.has(`${t},${b}`)) return; tried.add(`${t},${b}`); const seen = shot(t, b); for (let s = Math.max(0, from); s <= Math.min(wants.length - 1, to); s += 1) { const want = wants[s]; let n = 0; for (let i = 0; i < want.a.length; i += skip) { const a = want.a[i] >= 0.5; if (a && seen.a[i]) n += 1; else if (a || seen.a[i]) n -= 0.5; } if (!best || n > best.n) best = { n, want, t, b, s }; } }, skip = W % 5 ? 5 : 7; // ここは、だいたいの場所を探すだけなので、とびとびに見る
    for (const t of ts) for (const b of bs) go(t, b);
    for (let n = 0; n < 4; n += 1) { const { t, b, s } = best; for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]]) go(t + i, b + j, s - 1, s + 1); if (best.t === t && best.b === b) break; }
    // 輪郭だけでは1点ほどずれることがあるので、まわりから、模様がいちばん合う所を選ぶ
    const around = []; for (let t = best.t - 1; t <= best.t + 1; t += 1) for (let b = best.b - 1; b <= best.b + 1; b += 1) if (t >= 0 && b >= 0) { const seen = shot(t, b); for (let s = Math.max(0, best.s - 1); s <= Math.min(wants.length - 1, best.s + 1); s += 1) { const want = wants[s]; let n = 0, e = 0, m = 0; for (let i = 0; i < want.a.length; i += 1) { const a = want.a[i] >= 0.5; if (a && seen.a[i]) { n += 1; if (i % 2) { e += Math.min(200, Math.abs(want.c[i * 3] - seen.c[i * 3]) + Math.abs(want.c[i * 3 + 1] - seen.c[i * 3 + 1]) + Math.abs(want.c[i * 3 + 2] - seen.c[i * 3 + 2])); m += 1; } } else if (a || seen.a[i]) n -= 0.5; } around.push({ t, b, s, n, want, cost: e / Math.max(1, m) }); } }
    const most = around.reduce((m, q) => Math.max(m, q.n), -9e9), good = around.filter((q) => q.n >= most - Math.abs(most) * 0.06); if (good.length) best = good.reduce((m, q) => (q.cost < m.cost ? q : m));
    ts = [best.t]; bs = [best.b]; const { want } = best, seen = halve(shot(best.t, best.b, 2), W, H), A = grow(want.a, W, H, NEAR), B = grow(seen.a, W, H, NEAR); let w = 0, s = 0, wb = 0, sa = 0, e = 0, m = 0;
    for (let i = 0; i < W * H; i += 1) { const a = want.a[i] >= 0.5, b = seen.a[i] > 0; if (a) { w += 1; wb += B[i]; } if (b) { s += 1; sa += A[i]; } if (a && b) { const p = lab(want.c[i * 3], want.c[i * 3 + 1], want.c[i * 3 + 2]); let d = 60; for (const o of [0, -1, 1, -W, W]) if (seen.a[i + o]) { const q = lab(seen.c[(i + o) * 3], seen.c[(i + o) * 3 + 1], seen.c[(i + o) * 3 + 2]); d = Math.min(d, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])); } e += d; m += 1; } }
    const kept = w ? wb / w : 0, clean = s ? sa / s : 0; list.push({ id, shape: kept + clean ? (2 * kept * clean) / (kept + clean) : 0, kept, clean, color: m ? Math.max(0, 1 - e / m / 50) : 0, W, H, seen, want, at: { top: hi[1] + best.t * ((hi[1] - lo[1]) / (TALL - best.t - best.b)), px: (hi[1] - lo[1]) / (TALL - best.t - best.b), mid: (lo[h] + hi[h]) / 2, x0: base - 12 + best.s, k } });
  }
  const f = list.find((x) => x.id === 'front'), rest = list.filter((x) => x !== f), mix = (key) => (f ? (f[key] * 2 + rest.reduce((t, x) => t + x[key], 0)) / (2 + rest.length) : 0);
  return { list, shape: mix('shape'), color: mix('color') };
}
