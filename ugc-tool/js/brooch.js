// 平たい飾り（ブローチ・バッジなど）の形を、正面の絵1枚から作る。計算だけで、画面の機能は使わない
//   絵の輪郭をそのまま使い、すき間は穴にする。太い所ほど前へふくらみ、裏は平ら。裏にも表と同じ絵が出る
//   both：立体の小物（リボン・鈴・しっぽなど）。裏にも同じだけふくらませ、太い所は太く、細い所は細く、丸い断面にする。背面の絵があれば裏に出す
//   単位は絵の高さ＝1。右が +X、上が +Y、正面が +Z、裏の面が z=0
import { MeshoptSimplifier as S } from '../vendor/meshopt_simplifier.js';
import { SIZE } from './unwrap.js';
import { cornerNormals } from './normals.js';
import { bleed, ShapeError } from './cutout.js';
import { compact } from './shape.js';
import { riseAt } from './relief.js';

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
export async function makeBrooch(views, say = () => {}, { hollow = true, tris = 1000, fill = 0.015, thin = 0.005, high: want = 0.15, both = false, bulge = 1, raise = [] } = {}) {
  await S.ready; say('shape'); const { front, back, left, right } = views, { width: W0, height: H0 } = front, data = new Uint8ClampedArray(front.data);
  if (Math.max(W0 / H0, H0 / W0) > 12) throw new ShapeError('形がうまく読み取れませんでした。飾りがはっきり写った画像を選んでください。');
  if (hollow) for (const part of whites(front)) for (const i of part) data[i * 4 + 3] = 0;
  const behind = both && back ? { width: back.width, height: back.height, data: new Uint8ClampedArray(back.data) } : null; if (behind && hollow) for (const part of whites(back)) for (const i of part) behind.data[i * 4 + 3] = 0;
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
  const C0 = new Float32Array(nx * ny); let main = null; // C0：前後のまん中　main：その高さの、いちばん太い部分か
  if (both) { // いちばん大きく入る丸を並べて、その球をつないだ高さにする（どの向きの棒でも、断面が丸くなる）
    const R2 = new Float32Array(nx * ny), L = new Float32Array(nx * ny); for (let j = 1; j + 1 < ny; j += 1) for (let i = 1; i + 1 < nx; i += 1) {
      const r = F[j * nx + i] / c; if (r <= 0) continue; let core = true; for (let v = -1; v <= 1 && core; v += 1) for (let u = -1; u <= 1; u += 1) if ((u || v) && F[(j + v) * nx + i + u] / c >= r + 0.9 * Math.hypot(u, v)) { core = false; break; } if (!core) continue;
      const n = Math.floor(r); for (let v = -n; v <= n; v += 1) for (let u = -n; u <= n; u += 1) { const q = (j + v) * nx + i + u, h = r * r - u * u - v * v; if (h > R2[q]) R2[q] = h; if (h > -r && r > L[q]) L[q] = r; }
    }
    let h = R2.map((v, q) => (F[q] > 0 ? Math.sqrt(v) : 0)); for (let t = 0; t < 3; t += 1) { const g = h.slice(); for (let j = 1; j + 1 < ny; j += 1) for (let i = 1; i + 1 < nx; i += 1) { const q = j * nx + i; if (F[q] > 0) h[q] = g[q] * 0.4 + (g[q - 1] + g[q + 1] + g[q - nx] + g[q + nx]) * 0.15; } }
    if (!side) for (let q = 0; q < h.length; q += 1) Z[q] = h[q] * c * bulge;
    else { // 横の絵：高さごとの前後の範囲に合わせる。その高さでいちばん太い部分だけを範囲いっぱいにして、ほかは控えめにする（花びらが、芯と同じ厚さにならないように）
      const depth = (side.width / side.height) * H0, sign = left ? 1 : -1, rows = [], mid = (a) => [...a].sort((x, y) => x - y)[a.length >> 1] || 0; // 左の絵は、右が正面側
      for (let y = 0; y < ny; y += 1) { const v = clamp(Math.floor(((y * c - M + 0.5) / H0) * side.height), 0, side.height - 1); let lo = -1, hi = -1, r = 0; for (let x = 0; x < side.width; x += 1) if (side.data[(v * side.width + x) * 4 + 3] >= 128) { if (lo < 0) lo = x; hi = x + 1; } for (let x = 0; x < nx; x += 1) r = Math.max(r, F[y * nx + x] > 0 ? L[y * nx + x] : 0); if (lo < 0) { rows.push(null); continue; } const a = (lo / side.width - 0.5) * depth * sign, b = (hi / side.width - 0.5) * depth * sign; rows.push({ m: (a + b) / 2, h: Math.abs(b - a) / 2, r }); }
      const good = rows.filter((x) => x?.r > 0.5), m0 = mid(good.map((x) => x.m)), k = mid(good.map((x) => x.h / x.r)); let last = good[0] || { m: 0, h: 1, r: 1 }; for (let y = 0; y < ny; y += 1) { if (!rows[y]) rows[y] = last; last = rows[y]; }
      let A = new Float32Array(nx * ny), B = new Float32Array(nx * ny), E = new Float32Array(nx * ny);
      for (let y = 0; y < ny; y += 1) for (let x = 0; x < nx; x += 1) { const q = y * nx + x, g = rows[y], e = F[q] > 0 && g.r ? clamp((L[q] / g.r - 0.6) / 0.35, 0, 1) : 0, w = e * e * (3 - 2 * e), low = g.m - g.h, up = g.m + g.h, thick = Math.min(k * L[q], g.h); E[q] = w; B[q] = thick + (g.h - thick) * w; A[q] = clamp(m0 + (g.m - m0) * w, low + B[q], up - B[q]); }
      const near = (T, t) => { for (let n = 0; n < t; n += 1) { const G = T.slice(); for (let y = 1; y + 1 < ny; y += 1) for (let x = 1; x + 1 < nx; x += 1) { const q = y * nx + x; if (F[q] <= 0) continue; let s = G[q], a = 1; for (const o of [q - 1, q + 1, q - nx, q + nx]) if (F[o] > 0) { s += G[o]; a += 1; } T[q] = s / a; } } }; near(A, 16); near(B, 10); near(E, 4);
      { const on = F.map((v) => (v > 0 ? 1 : 0)); for (let n = 0; n < 3; n += 1) { const was = on.slice(); for (let y = 1; y + 1 < ny; y += 1) for (let x = 1; x + 1 < nx; x += 1) { const q = y * nx + x; if (was[q]) continue; let s = 0, a = 0; for (let v = -1; v <= 1; v += 1) for (let u = -1; u <= 1; u += 1) { const o = q + v * nx + u; if (was[o]) { s += A[o]; a += 1; } } if (a) { A[q] = s / a; on[q] = 1; } } } } // ふちのすぐ外まで広げて、ふちの前後の位置をなめらかにする
      for (let q = 0; q < h.length; q += 1) { Z[q] = L[q] ? Math.min(1, h[q] / L[q]) * B[q] : 0; C0[q] = A[q]; } main = E;
    }
  }
  // 囲んで盛り上げた所（relief.js）。同じ所を何度か盛り上げると、その分だけ高くなる
  const lift = (back) => { const list = raise.filter((r) => (r.id === 'back') === back); if (!list.length) return null; const T = new Float32Array(nx * ny); for (let j = 0; j < ny; j += 1) for (let i = 0; i < nx; i += 1) { const q = j * nx + i; if (F[q] <= 0) continue; const x = clamp((i * c - M) / W0, 0, 1), y = clamp((j * c - M) / H0, 0, 1); for (const r of list) T[q] += riseAt(r, back ? 1 - x : x, y); T[q] = Math.min(T[q], 0.2) * long; } return T; }, upF = lift(false), upB = lift(true);
  const P = [], I = [], node = new Map(), put = (key, x, y, z) => { if (!node.has(key)) { node.set(key, P.length / 3); P.push((x - M - W0 / 2) / H0, (H0 / 2 - (y - M)) / H0, z / H0); } return node.get(key); };
  const at = (i, j, back) => put(`${back ? 'b' : 'f'}${j * nx + i}`, i * c, j * c, C0[j * nx + i] + (back ? (both ? -Z[j * nx + i] - (upB ? upB[j * nx + i] : 0) : 0) : Z[j * nx + i] + (upF ? upF[j * nx + i] : 0))), cut = (a, b) => { const [lo, hi] = a[1] * nx + a[0] < b[1] * nx + b[0] ? [a, b] : [b, a], fa = F[lo[1] * nx + lo[0]], fb = F[hi[1] * nx + hi[0]], t = clamp(fa / (fa - fb), 0.08, 0.92); return put(`e${lo[1] * nx + lo[0]}|${hi[1] * nx + hi[0]}`, (lo[0] + (hi[0] - lo[0]) * t) * c, (lo[1] + (hi[1] - lo[1]) * t) * c, C0[lo[1] * nx + lo[0]] * (1 - t) + C0[hi[1] * nx + hi[0]] * t); };
  for (let j = 0; j + 1 < ny; j += 1) for (let i = 0; i + 1 < nx; i += 1) for (const T of (i + j) % 2 ? [[[i, j], [i, j + 1], [i + 1, j]], [[i + 1, j], [i, j + 1], [i + 1, j + 1]]] : [[[i, j], [i, j + 1], [i + 1, j + 1]], [[i, j], [i + 1, j + 1], [i + 1, j]]]) { // 三角ごとに、輪郭の内側だけを残す
    const on = T.map(([x, y]) => F[y * nx + x] > 0), k = on.filter(Boolean).length; if (!k) continue;
    for (const back of [false, true]) { const poly = []; for (let e = 0; e < 3; e += 1) { const a = T[e], b = T[(e + 1) % 3]; if (on[e]) poly.push(at(...a, back)); if (on[e] !== on[(e + 1) % 3]) poly.push(cut(a, b)); } for (let e = 1; e + 1 < poly.length; e += 1) back ? I.push(poly[0], poly[e + 1], poly[e]) : I.push(poly[0], poly[e], poly[e + 1]); }
  }
  say('uv'); const pos = Float32Array.from(P), idx = Uint32Array.from(I); let low = S.simplify(idx, pos, 3, tris * 3, 1, [])[0]; if (low.length > tris * 3) low = S.simplify(idx, pos, 3, tris * 3, 1, ['Permissive', 'Prune'])[0]; if (low.length > tris * 3) low = S.simplifySloppy(idx, pos, 3, null, tris * 3, 1)[0];
  const mesh = compact(pos, low), normals = cornerNormals(mesh.pos, mesh.index, 0.6), uvs = new Float32Array(mesh.index.length * 2), wide = W0 / H0;
  // 画像の中の、正面・背面・真横の絵の場所。真横の絵は、横を向いた太い部分にだけ使う
  const half = SIZE / 2, flank = both && side ? side : null, extra = [behind, flank].filter(Boolean), tall = W0 < H0, box = [extra.length ? (tall ? [0, 0, half, SIZE] : [0, 0, SIZE, half]) : [0, 0, SIZE, SIZE], null, null];
  if (extra.length === 1) box[behind ? 1 : 2] = tall ? [half, 0, half, SIZE] : [0, half, SIZE, half]; if (extra.length === 2) { box[1] = tall ? [half, 0, half, half] : [0, half, half, half]; box[2] = [half, half, half, half]; }
  const deep = flank ? flank.width / flank.height : 1, faceRight = left ? 1 : -1;
  for (let f = 0; f < mesh.index.length; f += 3) {
    const V = [0, 1, 2].map((e) => mesh.index[f + e] * 3), p = mesh.pos, [A, B, C] = V, a = [0, 1, 2].map((q) => p[B + q] - p[A + q]), b = [0, 1, 2].map((q) => p[C + q] - p[A + q]), n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = Math.hypot(...n) || 1;
    const thickest = () => { const x = (p[A] + p[B] + p[C]) / 3, y = (p[A + 1] + p[B + 1] + p[C + 1]) / 3, i = clamp(Math.round(((x - (n[0] / len) * 0.02) * H0 + W0 / 2 + M) / c), 0, nx - 1), j = clamp(Math.round((H0 / 2 - y * H0 + M) / c), 0, ny - 1); if (main[j * nx + i] <= 0.6) return false; const hue = (t, u, v) => { const o = (clamp(Math.floor(v * t.height), 0, t.height - 1) * t.width + clamp(Math.floor(u * t.width), 0, t.width - 1)) * 4; return t.data[o + 3] >= 200 ? [t.data[o], t.data[o + 1], t.data[o + 2]] : null; }, z = (p[A + 2] + p[B + 2] + p[C + 2]) / 3, own = hue({ width: W0, height: H0, data }, (x - (n[0] / len) * 0.06) / wide + 0.5, 0.5 - y), got = hue(flank, 0.5 + (z / deep) * faceRight, 0.5 - y); return !own || (!!got && Math.hypot(own[0] - got[0], own[1] - got[1], own[2] - got[2]) < 95); }; // 手前の別の部分の色が、うつらないようにする
    const kind = flank && Math.abs(n[0]) / len > 0.8 && thickest() ? 2 : behind && n[2] < 0 ? 1 : 0, [bx, by, bw, bh] = box[kind];
    V.forEach((v, e) => { const x = kind === 2 ? clamp(0.5 + (p[v + 2] / deep) * faceRight, 0.02, 0.98) : clamp(p[v] / wide + 0.5, 0, 1), y = clamp(0.5 - p[v + 1], 0, 1); uvs[(f + e) * 2] = (bx + 4 + (kind === 1 ? 1 - x : x) * (bw - 8)) / SIZE; uvs[(f + e) * 2 + 1] = 1 - (by + 4 + y * (bh - 8)) / SIZE; });
  }
  // 絵：正面の絵をそのまま使う。うめたすき間は、まわりの色を暗くした影にする
  say('paint'); const image = new Uint8ClampedArray(SIZE * SIZE * 4);
  [{ width: W0, height: H0, data }, behind, flank].forEach((t, n) => { if (!t) return;
    const { width: w, height: h, data: src } = t, [bx, by, bw, bh] = box[n], pic = bleed(t, Math.max(2, Math.round(h / 300)), 2000).data, raw = pic.slice(), R = Math.max(2, Math.round(Math.max(w, h) * 0.006));
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) { const i = (y + M) * W + x + M, o = (y * w + x) * 4; if (src[o + 3] >= 200) continue; const gap = !n && m[i] && !solid[i], s = [0, 0, 0]; let t = 0; // 絵の無い所は、まわりの色をならして使う（1点ずつのばすと、しま模様になる）
      for (let v = Math.max(0, y - R); v <= Math.min(h - 1, y + R); v += 1) for (let u = Math.max(0, x - R); u <= Math.min(w - 1, x + R); u += 1) { const q = (v * w + u) * 4; t += 1; for (let e = 0; e < 3; e += 1) s[e] += raw[q + e]; }
      const mean = s.map((e) => e / t), dark = gap && Math.min(...mean) < 120 ? 0.45 : 1; for (let e = 0; e < 3; e += 1) pic[o + e] = mean[e] * dark; }
    for (let y = 0; y < bh; y += 1) for (let x = 0; x < bw; x += 1) { const px = (v, size, len) => clamp(((v + 0.5 - 4) / (size - 8)) * len, 0, len - 0.01), k = [Math.max(1, w / (bw - 8)), Math.max(1, h / (bh - 8))], s = [0, 0, 0]; let t = 0; for (const a of [-0.33, 0, 0.33]) for (const b of [-0.33, 0, 0.33]) { const u = clamp(Math.floor(px(x, bw, w) + a * k[0]), 0, w - 1), v = clamp(Math.floor(px(y, bh, h) + b * k[1]), 0, h - 1), o = (v * w + u) * 4; t += 1; for (let e = 0; e < 3; e += 1) s[e] += pic[o + e]; } const o = ((by + y) * SIZE + bx + x) * 4; for (let e = 0; e < 3; e += 1) image[o + e] = s[e] / t; image[o + 3] = 255; } });
  return { mesh: { positions: mesh.pos, index: mesh.index, normals, uvs }, image, notes: [], front: { width: W0, height: H0, data }, back: behind };
}
