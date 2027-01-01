// 一致度：できた形と色を、絵と同じ向きから写して見くらべる（画面の機能は使わない。計算だけ）
//   返り値 { list: [{ id, shape, color, W, H, seen, want }], shape, color }　shape・color は 0〜1
import { raster } from './unwrap.js';
const FINE = 420, NEAR = 1; // 見くらべる絵の高さと、ずれを許す点の数
export const SEE = { front: [0, 2, -1], back: [0, 2, 1], left: [2, 0, 1], right: [2, 0, -1] }; // [見ている軸, 絵の横になる軸, 絵の右に向かう符号]。奥から手前は front・left が +、back・right が -
const LINE = Float32Array.from({ length: 2041 }, (_, i) => { const v = i / 2040; return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92; }); // 明るさの変換表（毎回計算すると遅い）
export const lab = (r, g, b) => { const f = (v) => LINE[Math.round(v * 8)], R = f(r), G = f(g), B = f(b), h = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116), y = h(0.2126 * R + 0.7152 * G + 0.0722 * B); return [116 * y - 16, 500 * (h((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047) - y), 200 * (y - h((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883))]; };

// すそが丸く描かれた絵を、まっすぐなすその服とくらべるときの、読む高さ。l＝横の位置ごとの、絵のいちばん下（0〜1）、u＝横、r＝高さ（0〜1）
export const lay = (l, u, r) => { const x = Math.min(1, Math.max(0, u)) * (l.length - 1), i = Math.min(l.length - 2, Math.floor(x)), low = l[i] + (l[i + 1] - l[i]) * (x - i), t = Math.min(1, Math.max(0, (r - 0.35) / 0.37)); return r + (r * low * 0.99 - r) * t * t * (3 - 2 * t); };
const flat = ({ c, a }, l, W, H, x0, wide) => { const C = c.slice(); for (let y = Math.floor(H * 0.35); y < H; y += 1) for (let x = 0; x < W; x += 1) { const q = Math.min(H - 1, Math.round(lay(l, (x + 0.5 - x0) / wide, (y + 0.5) / H) * H - 0.5)) * W + x; if (a[q] >= 0.5) for (let e = 0; e < 3; e += 1) C[(y * W + x) * 3 + e] = c[q * 3 + e]; } return { c: C, a }; };
function shrink({ width, height, data }, k, W, H, x0) { // 絵を縮める（色は、見えている所だけで平均する）
  const c = new Float32Array(W * H * 3), a = new Float32Array(W * H);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { let s = 0, n = 0; const o = [0, 0, 0], u0 = Math.floor((x - x0) * k), u1 = Math.max(u0 + 1, Math.floor((x - x0 + 1) * k)); for (let v = Math.floor(y * k); v < Math.max(Math.floor(y * k) + 1, Math.floor((y + 1) * k)); v += 1) for (let u = u0; u < u1; u += 1) { n += 1; if (u < 0 || v >= height || u >= width) continue; const i = (v * width + u) * 4; if (data[i + 3] < 128) continue; s += 1; for (let e = 0; e < 3; e += 1) o[e] += data[i + e]; } a[y * W + x] = s / n; if (s) for (let e = 0; e < 3; e += 1) c[(y * W + x) * 3 + e] = o[e] / s; }
  return { c, a };
}
function shoot({ positions: P, index: I, uvs, hem }, image, id, W, H, px, top, mid, size) { // 絵と同じ向きから、遠近感なしで写す
  const [d, h, sg] = SEE[id], near = id === 'front' || id === 'left' ? 1 : -1, z = new Float32Array(W * H).fill(-Infinity), c = new Float32Array(W * H * 3), a = new Float32Array(W * H), to = new Int32Array(W * H).fill(-1), leg = hem?.limb && new Uint8Array(W * H); // leg：脚とくつ。立ち方が絵とちがうので、色はくらべない（形はくらべる）
  for (let f = 0; f < I.length; f += 3) { const v = [0, 1, 2].map((e) => I[f + e] * 3), t = v.map((o) => [W / 2 + ((P[o + h] - mid) * sg) / px, (top - P[o + 1]) / px]); raster(t, W, H, (x, y, l, m, n) => { const o = y * W + x, q = (l * P[v[0] + d] + m * P[v[1] + d] + n * P[v[2] + d]) * near; if (q <= z[o]) return; z[o] = q; a[o] = 1; if (leg) leg[o] = hem.limb[f / 3]; const g = f * 2, u = Math.min(size - 1, Math.max(0, Math.floor((l * uvs[g] + m * uvs[g + 2] + n * uvs[g + 4]) * size))), w = Math.min(size - 1, Math.max(0, Math.floor((1 - (l * uvs[g + 1] + m * uvs[g + 3] + n * uvs[g + 5])) * size))), i = (w * size + u) * 4; to[o] = i; }, 0); }
  for (let o = 0; o < to.length; o += 1) if (to[o] >= 0) { c[o * 3] = image[to[o]]; c[o * 3 + 1] = image[to[o] + 1]; c[o * 3 + 2] = image[to[o] + 2]; }
  return { c, a, leg };
}
function slide({ c, a }, W, H, s) { const C = new Float32Array(c.length), A = new Float32Array(a.length); for (let y = 0; y < H; y += 1) { const from = Math.max(0, -s), to = Math.min(W, W - s), o = y * W; A.set(a.subarray(o + from, o + to), o + from + s); C.set(c.subarray((o + from) * 3, (o + to) * 3), (o + from + s) * 3); } return { c: C, a: A }; } // 横へ s だけずらす
// 2倍で写した絵を縮める（素材の絵と同じように、細かい模様をならしてからくらべる）
function halve({ c, a, leg }, W, H) { const C = new Float32Array(W * H * 3), A = new Float32Array(W * H); for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { let n = 0; const o = y * W + x; for (const i of [(y * 2) * W * 2 + x * 2, (y * 2) * W * 2 + x * 2 + 1, (y * 2 + 1) * W * 2 + x * 2, (y * 2 + 1) * W * 2 + x * 2 + 1]) if (a[i]) { n += 1; for (let e = 0; e < 3; e += 1) C[o * 3 + e] += c[i * 3 + e]; } if (n) for (let e = 0; e < 3; e += 1) C[o * 3 + e] /= n; A[o] = n >= 2 ? 1 : 0; } return { c: C, a: A, leg: leg && Uint8Array.from({ length: W * H }, (_, o) => leg[((o / W) | 0) * 4 * W + (o % W) * 2]) }; }
const grow = (a, W, H, r) => { const o = new Uint8Array(W * H); for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if (a[y * W + x] >= 0.5) for (let j = Math.max(0, y - r); j <= Math.min(H - 1, y + r); j += 1) for (let i = Math.max(0, x - r); i <= Math.min(W - 1, x + r); i += 1) o[j * W + i] = 1; return o; };

// hold：prior と同じ位置のまま写す（一部だけ形を直したあと、全体の位置がずれて、直した所と絵が合わなくなるのを防ぐ）
// prior：同じ形を前にくらべた結果。色だけ変えたときは、位置合わせをやり直さない　TALL：くらべる細かさ（小さいほど、おおまかで速い）
export function score(mesh, image, views, size = 512, prior = null, TALL = FINE, hold = false) {
  const P = mesh.positions, lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; for (let i = 0; i < P.length; i += 1) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]); }
  // 細い先は、作るときに少し短くなることがある。上と下の欠けた分（ts・bs）と横の位置は、いちばん重なる所で見る
  const rough = !prior && TALL === FINE ? score(mesh, image, views, size, null, FINE / 2) : null, list = []; let ts = [0, 3, 6, 10], bs = [0, 3, 6]; for (const id of Object.keys(SEE)) {
    const v = views[id]; if (!v) continue; const [, h, sg] = SEE[id], k = v.height / TALL, H = TALL, pin = hold && prior?.list.find((x) => x.id === id), W = pin ? pin.W : Math.ceil(Math.max(v.width / k, (hi[h] - lo[h]) / ((hi[1] - lo[1]) / TALL))) + (TALL === FINE ? 40 : 20);
    const base = Math.round((W - v.width / k) / 2), REACH = TALL === FINE ? 26 : 13, wants = [], known = prior?.list.find((x) => x.id === id && x.W === W); let best = known ? { ...known.fit, want: known.raw || known.want } : null;
    const one = known ? null : shrink(v, k, W, H, base), wantAt = (s) => (wants[s] ||= s === REACH ? one : slide(one, W, H, s - REACH));
    const shot = (t, b, m = 1) => { if (pin) return shoot(mesh, image, id, W * m, H * m, pin.at.px / m, pin.at.top, pin.at.mid, size); const px = (hi[1] - lo[1]) / (TALL - t - b); return shoot(mesh, image, id, W * m, H * m, px / m, hi[1] + t * px, (lo[h] + hi[h]) / 2, size); }, tried = new Set(), done = new Map(), once = (t, b) => { const q = `${t},${b}`; if (!done.has(q)) done.set(q, shot(t, b)); return done.get(q); };
    const go = (t, b, from = 0, to = REACH * 2) => { if (t < 0 || b < 0 || tried.has(`${t},${b}`)) return; tried.add(`${t},${b}`); const seen = once(t, b); for (let s = Math.max(0, from); s <= Math.min(REACH * 2, to); s += 1) { const want = wantAt(s); let n = 0; for (let i = 0; i < want.a.length; i += skip) { const a = want.a[i] >= 0.5; if (a && seen.a[i]) n += 1; else if (a || seen.a[i]) n -= 0.5; } if (!best || n > best.n) best = { n, want, t, b, s }; } }, skip = W % 5 ? 5 : 7; // ここは、だいたいの場所を探すだけなので、とびとびに見る
    if (!known) {
    const near = rough?.list.find((x) => x.id === id)?.fit; if (near) go(near.t * 2, near.b * 2, near.s * 2 - 3, near.s * 2 + 3); else for (const t of ts) for (const b of bs) go(t, b); // 半分の大きさで見つけた所のまわりだけを、細かく見る
    for (let n = 0; n < 4; n += 1) { const { t, b, s } = best; for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]]) go(t + i, b + j, s - 1, s + 1); if (best.t === t && best.b === b) break; }
    // 輪郭だけでは1点ほどずれることがあるので、まわりから、模様がいちばん合う所を選ぶ
    const around = []; for (let t = best.t - 1; t <= best.t + 1; t += 1) for (let b = best.b - 1; b <= best.b + 1; b += 1) if (t >= 0 && b >= 0) { const seen = once(t, b); for (let s = Math.max(0, best.s - 1); s <= Math.min(REACH * 2, best.s + 1); s += 1) { const want = wantAt(s); let n = 0, e = 0, m = 0; for (let i = 0; i < want.a.length; i += 1) { const a = want.a[i] >= 0.5; if (a && seen.a[i]) { n += 1; if (i % 2) { e += Math.min(200, Math.abs(want.c[i * 3] - seen.c[i * 3]) + Math.abs(want.c[i * 3 + 1] - seen.c[i * 3 + 1]) + Math.abs(want.c[i * 3 + 2] - seen.c[i * 3 + 2])); m += 1; } } else if (a || seen.a[i]) n -= 0.5; } around.push({ t, b, s, n, want, cost: e / Math.max(1, m) }); } }
    const most = around.reduce((m, q) => Math.max(m, q.n), -9e9), good = around.filter((q) => q.n >= most - Math.abs(most) * 0.06); if (good.length) best = good.reduce((m, q) => (q.cost < m.cost ? q : m));
    }
    ts = [best.t]; bs = [best.b]; const raw = best.want, bend = mesh.hem?.floor?.[id], want = bend ? flat(raw, bend, W, H, base - REACH + best.s, v.width / k) : raw, seen = halve(shot(best.t, best.b, 2), W, H), A = grow(want.a, W, H, NEAR), B = grow(seen.a, W, H, NEAR), L = new Float32Array(W * H * 3); for (let i = 0; i < W * H; i += 1) if (seen.a[i]) L.set(lab(seen.c[i * 3], seen.c[i * 3 + 1], seen.c[i * 3 + 2]), i * 3); let w = 0, s = 0, wb = 0, sa = 0, e = 0, m = 0;
    for (let i = 0; i < W * H; i += 1) { const a = want.a[i] >= 0.5, b = seen.a[i] > 0; if (a) { w += 1; wb += B[i]; } if (b) { s += 1; sa += A[i]; } if (a && b && !seen.leg?.[i]) { const p = lab(want.c[i * 3], want.c[i * 3 + 1], want.c[i * 3 + 2]); let d = 60; for (const o of [0, -1, 1, -W, W]) if (seen.a[i + o]) { const j = (i + o) * 3; d = Math.min(d, Math.sqrt((p[0] - L[j]) ** 2 + (p[1] - L[j + 1]) ** 2 + (p[2] - L[j + 2]) ** 2)); } e += d; m += 1; } }
    const kept = w ? wb / w : 0, clean = s ? sa / s : 0; list.push({ id, shape: kept + clean ? (2 * kept * clean) / (kept + clean) : 0, kept, clean, color: m ? Math.max(0, 1 - e / m / 50) : 0, W, H, seen, want, ...(bend && { raw }), fit: { t: best.t, b: best.b, s: best.s }, at: pin ? pin.at : { top: hi[1] + best.t * ((hi[1] - lo[1]) / (TALL - best.t - best.b)), px: (hi[1] - lo[1]) / (TALL - best.t - best.b), mid: (lo[h] + hi[h]) / 2, x0: base - REACH + best.s, k } });
  }
  const f = list.find((x) => x.id === 'front'), rest = list.filter((x) => x !== f), mix = (key) => (f ? (f[key] * 2 + rest.reduce((t, x) => t + x[key], 0)) / (2 + rest.length) : 0);
  return { list, shape: mix('shape'), color: mix('color') };
}
