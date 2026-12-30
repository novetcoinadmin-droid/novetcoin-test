// 平たい飾り（ブローチ・バッジなど）の形を、正面の絵1枚から作る。計算だけで、画面の機能は使わない
//   絵の輪郭をそのまま使い、すき間は穴にする。太い所ほど前へふくらみ、裏は平ら。裏にも表と同じ絵が出る
//   単位は絵の高さ＝1。右が +X、上が +Y、正面が +Z、裏の面が z=0
import { MeshoptSimplifier as S } from '../vendor/meshopt_simplifier.js';
import { SIZE } from './unwrap.js';
import { cornerNormals } from './normals.js';
import { bleed, ShapeError } from './cutout.js';
import { compact } from './shape.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
// つながった所ごとに分ける → [[点の番号…], …]
function groups(on, W, H) { const seen = new Uint8Array(W * H), out = []; for (let s = 0; s < seen.length; s += 1) { if (!on(s) || seen[s]) continue; const part = [s]; seen[s] = 1; for (let q = 0; q < part.length; q += 1) { const i = part[q], x = i % W; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < seen.length && !seen[j] && on(j)) { seen[j] = 1; part.push(j); } } out.push(part); } return out; }
// 絵の中の、ほぼ真っ白な広い所（背景の消し残り）。白いつやのような細い線は入れない
export function whites({ width: W, height: H, data }) {
  const white = (i) => data[i * 4 + 3] >= 128 && data[i * 4] > 243 && data[i * 4 + 1] > 243 && data[i * 4 + 2] > 243, r = Math.max(1, Math.round(Math.max(W, H) * 0.003)), out = [];
  for (const part of groups(white, W, H)) { if (part.length < W * H * 0.00006) continue; let deep = 0; for (const i of part) { const x = i % W; if (x >= r && x < W - r && i >= r * W && i < (H - r) * W && [r, -r, r * W, -r * W].every((o) => white(i + o))) deep += 1; } if (deep > part.length * (part.length < W * H * 0.0006 ? 0.42 : 0.3)) out.push(part); }
  return out.some((p) => p.length > W * H * 0.004) ? out : []; // 広い白が無ければ、小さな白は模様とみなす
}
// 背景から（点ごとの）距離
function distance(m, W, H) { // m：1＝中
  const d = new Float32Array(W * H), D = Math.SQRT2; for (let i = 0; i < d.length; i += 1) d[i] = m[i] ? 1e6 : 0;
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { const i = y * W + x; if (!d[i]) continue; if (!x || !y || x === W - 1 || y === H - 1) { d[i] = 1; continue; } d[i] = Math.min(d[i], d[i - 1] + 1, d[i - W] + 1, d[i - W - 1] + D, d[i - W + 1] + D); }
  for (let y = H - 2; y > 0; y -= 1) for (let x = W - 2; x > 0; x -= 1) { const i = y * W + x; d[i] = Math.min(d[i], d[i + 1] + 1, d[i + W] + 1, d[i + W + 1] + D, d[i + W - 1] + D); }
  return d;
}
const flip = (m) => m.map((v) => 1 - v);
const widen = (m, W, H, r) => { const d = distance(flip(m), W, H); return m.map((v, i) => (v || d[i] <= r ? 1 : 0)); }, narrow = (m, W, H, r) => { const d = distance(m, W, H); return m.map((v, i) => (d[i] > r ? 1 : 0)); };

// fill：これより狭いすき間は、うめて影の色にする　thin：これより細い線は、形にしない（どちらも、長い辺を1とした幅）
export async function makeBrooch(views, say = () => {}, { hollow = true, tris = 1000, fill = 0.015, thin = 0.005, high: want = 0.15 } = {}) {
  await S.ready; say('shape'); const { front, left, right } = views, { width: W0, height: H0 } = front, data = new Uint8ClampedArray(front.data);
  if (Math.max(W0 / H0, H0 / W0) > 12) throw new ShapeError('形がうまく読み取れませんでした。飾りがはっきり写った画像を選んでください。');
  if (hollow) for (const part of whites(front)) for (const i of part) data[i * 4 + 3] = 0;
  // まわりに余白を足した白黒の絵にして、整える
  const long = Math.max(W0, H0), M = Math.ceil(long * 0.03) + 2, W = W0 + M * 2, H = H0 + M * 2; let m = new Uint8Array(W * H); for (let y = 0; y < H0; y += 1) for (let x = 0; x < W0; x += 1) m[(y + M) * W + x + M] = data[(y * W0 + x) * 4 + 3] >= 128 ? 1 : 0;
  const solid = m.slice(); m = narrow(widen(m, W, H, (fill * long) / 2), W, H, (fill * long) / 2); for (let i = 0; i < m.length; i += 1) m[i] ||= solid[i];
  { const core = narrow(m, W, H, (thin * long) / 2), back = widen(core, W, H, (thin * long) / 2 + 1.5); m = m.map((v, i) => (v && back[i] ? 1 : 0)); }
  { const parts = groups((i) => m[i], W, H), most = parts.reduce((a, p) => Math.max(a, p.length), 0); if (most < 60) throw new ShapeError('形がうまく読み取れませんでした。飾りがはっきり写った画像を選んでください。'); for (const p of parts) if (p.length < most * 0.012) for (const i of p) m[i] = 0; for (const p of groups((i) => !m[i], W, H)) if (p.length < long * long * 0.0004) for (const i of p) m[i] = 1; }
  // 高さ：ふちは0、太い所ほど高い
  const d = distance(m, W, H), top = d.reduce((a, v) => Math.max(a, v), 0), side = left || right, high = side ? clamp((side.width / side.height) * (H0 / long), 0.03, 0.6) : want;
  // マスに分けて、輪郭にそった網を張る
  const n = 230, c = long / n, nx = Math.ceil(W / c) + 1, ny = Math.ceil(H / c) + 1, F = new Float32Array(nx * ny), Z = new Float32Array(nx * ny), out = distance(flip(m), W, H);
  for (let j = 0; j < ny; j += 1) for (let i = 0; i < nx; i += 1) { const x = clamp(Math.round(i * c), 0, W - 1), y = clamp(Math.round(j * c), 0, H - 1), q = y * W + x; F[j * nx + i] = m[q] ? d[q] - 0.5 : 0.5 - out[q]; Z[j * nx + i] = m[q] ? (clamp(d[q] / top, 0, 1) ** 0.62) * high * long : 0; }
  const P = [], I = [], node = new Map(), put = (key, x, y, z) => { if (!node.has(key)) { node.set(key, P.length / 3); P.push((x - M - W0 / 2) / H0, (H0 / 2 - (y - M)) / H0, z / H0); } return node.get(key); };
  const at = (i, j, back) => put(`${back ? 'b' : 'f'}${j * nx + i}`, i * c, j * c, back ? 0 : Z[j * nx + i]), cut = (a, b) => { const [lo, hi] = a[1] * nx + a[0] < b[1] * nx + b[0] ? [a, b] : [b, a], fa = F[lo[1] * nx + lo[0]], fb = F[hi[1] * nx + hi[0]], t = clamp(fa / (fa - fb), 0.08, 0.92); return put(`e${lo[1] * nx + lo[0]}|${hi[1] * nx + hi[0]}`, (lo[0] + (hi[0] - lo[0]) * t) * c, (lo[1] + (hi[1] - lo[1]) * t) * c, 0); };
  for (let j = 0; j + 1 < ny; j += 1) for (let i = 0; i + 1 < nx; i += 1) for (const T of (i + j) % 2 ? [[[i, j], [i, j + 1], [i + 1, j]], [[i + 1, j], [i, j + 1], [i + 1, j + 1]]] : [[[i, j], [i, j + 1], [i + 1, j + 1]], [[i, j], [i + 1, j + 1], [i + 1, j]]]) { // 三角ごとに、輪郭の内側だけを残す
    const on = T.map(([x, y]) => F[y * nx + x] > 0), k = on.filter(Boolean).length; if (!k) continue;
    for (const back of [false, true]) { const poly = []; for (let e = 0; e < 3; e += 1) { const a = T[e], b = T[(e + 1) % 3]; if (on[e]) poly.push(at(...a, back)); if (on[e] !== on[(e + 1) % 3]) poly.push(cut(a, b)); } for (let e = 1; e + 1 < poly.length; e += 1) back ? I.push(poly[0], poly[e + 1], poly[e]) : I.push(poly[0], poly[e], poly[e + 1]); }
  }
  say('uv'); const pos = Float32Array.from(P), idx = Uint32Array.from(I); let low = S.simplify(idx, pos, 3, tris * 3, 1, [])[0]; if (low.length > tris * 3) low = S.simplify(idx, pos, 3, tris * 3, 1, ['Permissive', 'Prune'])[0]; if (low.length > tris * 3) low = S.simplifySloppy(idx, pos, 3, null, tris * 3, 1)[0];
  const mesh = compact(pos, low), normals = cornerNormals(mesh.pos, mesh.index, 0.6), uvs = new Float32Array(mesh.index.length * 2), wide = W0 / H0, E = 4 / SIZE; mesh.index.forEach((v, i) => { uvs[i * 2] = E + clamp(mesh.pos[v * 3] / wide + 0.5, 0, 1) * (1 - E * 2); uvs[i * 2 + 1] = E + clamp(mesh.pos[v * 3 + 1] + 0.5, 0, 1) * (1 - E * 2); });
  // 絵：正面の絵をそのまま使う。うめたすき間は、まわりの色を暗くした影にする
  say('paint'); const pic = bleed({ width: W0, height: H0, data }, Math.max(2, Math.round(H0 / 300)), 2000).data, raw = pic.slice(), image = new Uint8ClampedArray(SIZE * SIZE * 4), R = Math.max(2, Math.round(long * 0.006));
  for (let y = 0; y < H0; y += 1) for (let x = 0; x < W0; x += 1) { const i = (y + M) * W + x + M, o = (y * W0 + x) * 4; if (data[o + 3] >= 200) continue; const gap = m[i] && !solid[i], s = [0, 0, 0]; let t = 0; // 絵の無い所は、まわりの色をならして使う（1点ずつのばすと、しま模様になる）
    for (let v = Math.max(0, y - R); v <= Math.min(H0 - 1, y + R); v += 1) for (let u = Math.max(0, x - R); u <= Math.min(W0 - 1, x + R); u += 1) { const q = (v * W0 + u) * 4; t += 1; for (let e = 0; e < 3; e += 1) s[e] += raw[q + e]; }
    const mean = s.map((e) => e / t), dark = gap && Math.min(...mean) < 120 ? 0.45 : 1; for (let e = 0; e < 3; e += 1) pic[o + e] = mean[e] * dark; }
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) { const px = (v, len) => clamp(((v + 0.5 - 4) / (SIZE - 8)) * len, 0, len - 0.01), k = [W0, H0].map((l) => Math.max(1, l / (SIZE - 8))), s = [0, 0, 0]; let t = 0; for (const a of [-0.33, 0, 0.33]) for (const b of [-0.33, 0, 0.33]) { const u = clamp(Math.floor(px(x, W0) + a * k[0]), 0, W0 - 1), v = clamp(Math.floor(px(y, H0) + b * k[1]), 0, H0 - 1), o = (v * W0 + u) * 4; t += 1; for (let e = 0; e < 3; e += 1) s[e] += pic[o + e]; } const o = (y * SIZE + x) * 4; for (let e = 0; e < 3; e += 1) image[o + e] = s[e] / t; image[o + 3] = 255; }
  return { mesh: { positions: mesh.pos, index: mesh.index, normals, uvs }, image, notes: [], front: { width: W0, height: H0, data } };
}
