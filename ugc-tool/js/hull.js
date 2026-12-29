// 帽子の形を、絵の輪郭から作る。高さごとに、正面の幅と側面の奥行きを持つ丸い断面を積み上げる
// 単位は絵の高さ＝1。右が +X、上が +Y、正面が +Z（読み込んだ3Dファイルと同じ向き。大きさと位置は place.js が決める）
import { MeshoptSimplifier as S } from '../vendor/meshopt_simplifier.js';
import { unwrap, raster, SIZE } from './unwrap.js';
import { spread } from './bake.js';
import { cornerNormals } from './normals.js';
import { bleed, ShapeError } from './cutout.js';
import { soften, pixel, compact } from './shape.js';

const TARGET = 1950, NY = 112, clamp = (x, a, b) => Math.min(b, Math.max(a, x));
// その高さで絵がある所（左から順の [左端, 右端]。0〜1）。細いすき間はつなげる
function spansAt(img, y) {
  const { width: W, height: H, data } = img, r = clamp(Math.floor(y * H), 0, H - 1), out = []; let a = -1;
  for (let x = 0; x <= W; x += 1) { const on = x < W && data[(r * W + x) * 4 + 3] >= 128; if (on && a < 0) a = x; if (!on && a >= 0) { const l = out.at(-1); if (l && a / W - l[1] < 0.015) l[1] = x / W; else out.push([a / W, x / W]); a = -1; } }
  return out.filter((s) => s[1] - s[0] > 0.012);
}
// 形に使う輪郭から、ひもや小さなぶら下がり飾りを除く（絵としては残る）。細い所を一度削ってから、同じだけ太らせる
function sturdy(img) {
  const { width: W, height: H, data } = img, R = Math.max(1, Math.round(H * 0.011)); let m = new Uint8Array(W * H); for (let i = 0; i < m.length; i += 1) m[i] = data[i * 4 + 3] >= 128 ? 1 : 0;
  const pass = (v, n, len, step, line) => { const o = new Uint8Array(m.length); for (let q = 0; q < n; q += 1) { let near = -1e9; const last = new Int32Array(len); for (let p = 0; p < len; p += 1) { if (m[q * line + p * step] === v) near = p; last[p] = near; } near = 1e9; for (let p = len - 1; p >= 0; p -= 1) { if (m[q * line + p * step] === v) near = p; o[q * line + p * step] = p - last[p] <= R || near - p <= R ? v : 1 - v; } } m = o; };
  for (const v of [0, 1]) { pass(v, H, W, 1, W); pass(v, W, H, W, 1); }
  const out = new Uint8ClampedArray(W * H * 4); for (let i = 0; i < m.length; i += 1) out[i * 4 + 3] = m[i] && data[i * 4 + 3] >= 128 ? 255 : 0; return { width: W, height: H, data: out };
}
// 正面と側面の、どの出っぱりが同じ物かを決める。本体どうし・飾りどうしを組にする（全部を掛け合わせると、曲がった先などが2つに増える）
function couple(A, B) {
  if (!A.length || !B.length) return []; const big = (l) => l.reduce((m, v) => (v[1] > m[1] ? v : m)), a = big(A), b = big(B), out = [[a, b]], rest = B.filter((v) => v !== b).sort((x, y) => y[1] - x[1]);
  for (const v of A.filter((q) => q !== a).sort((x, y) => y[1] - x[1])) { const w = rest.shift(); out.push([v, w || (v[1] > a[1] * 0.6 ? b : [b[0], Math.min(b[1], v[1])])]); } // 左右の角のように、同じくらいの大きさなら同じ奥行き
  for (const w of rest) out.push([[a[0], Math.min(a[1], w[1])], w]); return out;
}
export async function makeHat(views, say = () => {}, { ratio: thick = 1, p: round = 2, pair = true } = {}) {
  await S.ready; say('shape');
  const { front, back, left, right, top, bottom } = views, wide = front.width / front.height, side = left || right, plan = top || bottom, ratio = plan ? clamp(plan.height / plan.width, 0.4, 2) : thick, deep = side ? side.width / side.height : wide * ratio;
  if (Math.max(wide, deep) > 12) throw new ShapeError('形がうまく読み取れませんでした。武器がはっきり写った画像を選んでください。');
  const toward = left ? 1 : -1, notes = [], big = Math.max(wide, deep), c = Math.max(big, 0.6) / 88, nx = Math.ceil(wide / c) + 4, nz = Math.ceil(deep / c) + 4, cy = 1 / NY, ny = NY + 4, X = (i) => (i - (nx - 1) / 2) * c, Z = (k) => (k - (nz - 1) / 2) * c, Y = (j) => (j - 1.5) * cy;
  // 上から見た輪郭：丸いか四角いか（p）と、はみ出してはいけない範囲
  let p = round, mask = new Float32Array(nx * nz); for (let k = 0; k < nz; k += 1) for (let i = 0; i < nx; i += 1) mask[k * nx + i] = ((1 - (Math.abs((X(i) / wide) * 2) ** p + Math.abs((Z(k) / deep) * 2) ** p) ** (1 / p)) * Math.min(wide, deep)) / 2 / c + 0.5; if (plan) {
    let n = 0; for (let i = 3; i < plan.data.length; i += 4) if (plan.data[i] >= 128) n += 1; const fill = n / plan.width / plan.height; if (fill > 0.84) p = 2 + ((fill - 0.785) / 0.215) * 8;
    const fits = !side || Math.abs(Math.log(plan.height / plan.width / (deep / wide))) < 0.35; if (!fits) notes.push('上から見た絵は、正面・側面の絵と縦横の割合が合わないため、形には使わず、色だけに使いました。');
    else { let m = new Float32Array(nx * nz); for (let k = 0; k < nz; k += 1) for (let i = 0; i < nx; i += 1) { const u = X(i) / wide + 0.5, v = (Z(k) / deep) * (top ? 1 : -1) + 0.5; m[k * nx + i] = u >= 0 && u < 1 && v >= 0 && v < 1 && plan.data[(Math.floor(v * plan.height) * plan.width + Math.floor(u * plan.width)) * 4 + 3] >= 128 ? 1 : 0; }
      const b = new Float32Array(m.length); for (let k = 1; k < nz - 1; k += 1) for (let i = 1; i < nx - 1; i += 1) { let s = 0; for (let q = -1; q <= 1; q += 1) for (let r = -1; r <= 1; r += 1) s += m[(k + q) * nx + i + r]; b[k * nx + i] = (s / 9 - 0.34) * 3; } mask = b; }
  }
  // 点が形の中なら正の数。だいたい、ふちまでの距離（マスの数）
  const F = new Float32Array(nx * ny * nz).fill(-1.5), rows = [], F0 = sturdy(front), S0 = side && sturdy(side);
  for (let j = 0; j < ny; j += 1) {
    const y = Y(j); if (y < 0 || y > 1) continue; const A = spansAt(F0, 1 - y).map(([a, b]) => [((a + b) / 2 - 0.5) * wide, ((b - a) / 2) * wide]), B = side ? spansAt(S0, 1 - y).map(([a, b]) => [((a + b) / 2 - 0.5) * deep * toward, ((b - a) / 2) * deep]) : null; rows[j] = { A, B };
    const list = (pair && B ? couple(A, B) : A.flatMap((a) => (B || [[0, a[1] * ratio]]).map((b) => [a, b]))).map(([[ax, ah], [bz, bh]]) => { const e = Math.min((ah / wide) / (bh / deep), (bh / deep) / (ah / wide)), t = clamp((0.75 - e) / 0.4, 0, 1); return [ax, ah, bz, bh, p + (12 - p) * t * t]; }); // 幅と奥行きが大きく違う所は、かたむいたつばの一部。丸めずに、上から見た輪郭で切り取る
    for (let k = 0; k < nz; k += 1) for (let i = 0; i < nx; i += 1) { let d = -1.5; for (const [ax, ah, bz, bh, p] of list) { const u = Math.abs(X(i) - ax) / ah, v = Math.abs(Z(k) - bz) / bh, r = p < 2.05 ? Math.hypot(u, v) : (u ** p + v ** p) ** (1 / p); d = Math.max(d, ((1 - r) * Math.min(ah, bh)) / c); } d = Math.min(d, mask[k * nx + i]); F[(k * ny + j) * nx + i] = clamp(d, -1.5, 1.5); }
  }
  // 段々をならし、本体から離れた小さなかけらを除く
  { const G = Float32Array.from(F), w = nx, h = nx * ny; for (let k = 1; k < nz - 1; k += 1) for (let j = 2; j < ny - 2; j += 1) for (let i = 1; i < nx - 1; i += 1) { const o = (k * ny + j) * nx + i; F[o] = G[o] * 0.4 + (G[o - w] + G[o + w]) * 0.15 + (G[o - 1] + G[o + 1] + G[o - h] + G[o + h]) * 0.05 + (G[o - w * 2] + G[o + w * 2]) * 0.05; } }
  { const tag = new Int32Array(F.length), size = [0], wait = [], h = nx * ny; for (let s = 0; s < F.length; s += 1) { if (F[s] <= 0 || tag[s]) continue; const q = size.length; let n = 0; tag[s] = q; wait.push(s); while (wait.length) { const o = wait.pop(); n += 1; for (const t of [o - 1, o + 1, o - nx, o + nx, o - h, o + h]) if (F[t] > 0 && !tag[t]) { tag[t] = q; wait.push(t); } } size.push(n); } const most = size.reduce((a, b) => Math.max(a, b), 0); for (let s = 0; s < F.length; s += 1) if (tag[s] && size[tag[s]] < most * 0.04) F[s] = -0.5; }
  // 中と外の境目に面を張る
  const id = new Int32Array(F.length).fill(-1), pos = [], idx = [], at = (i, j, k) => (k * ny + j) * nx + i, E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz - 1; k += 1) for (let j = 0; j < ny - 1; j += 1) for (let i = 0; i < nx - 1; i += 1) {
    const f = [0, 1, 2, 3, 4, 5, 6, 7].map((q) => F[at(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))]); let n = 0; const s = [0, 0, 0];
    for (const [a, b] of E) if (f[a] > 0 !== f[b] > 0) { const t = f[a] / (f[a] - f[b]); n += 1; for (let q = 0; q < 3; q += 1) { const u = (a >> q) & 1, v = (b >> q) & 1; s[q] += u + (v - u) * t; } }
    if (!n) continue; id[at(i, j, k)] = pos.length / 3; pos.push(X(i) + (s[0] / n) * c, Y(j) + (s[1] / n) * cy, Z(k) + (s[2] / n) * c);
  }
  const quad = (a, b, d, e, flip) => { if (Math.min(a, b, d, e) < 0) return; flip ? idx.push(a, d, b, a, e, d) : idx.push(a, b, d, a, d, e); };
  for (let k = 1; k < nz - 1; k += 1) for (let j = 1; j < ny - 1; j += 1) for (let i = 1; i < nx - 1; i += 1) {
    const o = F[at(i, j, k)] > 0;
    if (o !== F[at(i + 1, j, k)] > 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !o);
    if (o !== F[at(i, j + 1, k)] > 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !o);
    if (o !== F[at(i, j, k + 1)] > 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !o);
  }
  if (idx.length < 180) throw new ShapeError('形がうまく読み取れませんでした。武器がはっきり写った画像を選んでください。');
  // 段々を、軽くならす
  for (let turn = 0; turn < 2; turn += 1) { const sum = new Float64Array(pos.length), cnt = new Float64Array(pos.length / 3); for (let f = 0; f < idx.length; f += 3) for (let e = 0; e < 3; e += 1) { const a = idx[f + e], b = idx[f + ((e + 1) % 3)]; cnt[a] += 1; for (let q = 0; q < 3; q += 1) sum[a * 3 + q] += pos[b * 3 + q]; } for (let i = 0; i < pos.length; i += 1) pos[i] += (sum[i] / cnt[(i / 3) | 0] - pos[i]) * 0.5; }
  say('uv'); const P = Float32Array.from(pos), I = Uint32Array.from(idx); let low = I;
  if (I.length > TARGET * 3) { low = S.simplify(I, P, 3, TARGET * 3, 1, ['Prune'])[0]; if (low.length > TARGET * 3) low = S.simplify(I, P, 3, TARGET * 3, 1, ['Permissive'])[0]; }
  const m = compact(P, low), { uvs } = unwrap(m.pos, m.index);

  // 絵を塗る。面の向きに合う絵から、同じ場所の色を写す
  say('paint'); const clear = (t) => t && bleed(t, Math.max(1, Math.round(t.height / 500)), 2000), T = { front: clear(front), back: clear(back), left: clear(left), right: clear(right), top: clear(top), bottom: clear(bottom) }, soft = soften(front);
  const inside = (t, u, v) => { const e = 0.008 * t.height; return [[0, 0], [e, 0], [-e, 0], [0, e], [0, -e]].every(([i, j]) => { const X = Math.floor(u * t.width + i), Y = Math.floor(v * t.height + j); return X >= 0 && Y >= 0 && X < t.width && Y < t.height && t.data[(Y * t.width + X) * 4 + 3] >= 200; }); }; // ふちの黒い線より内側か
  // 側面の絵が無いとき：正面の絵を、横へ巻くように写す（真横から写すと、色が線のように伸びる）
  const around = (x, y, z) => { const r = rows[clamp(Math.round(y / cy + 1.5), 0, ny - 1)]; if (!r?.A.length) return x; const [ax, ah] = r.A.reduce((b, s) => (Math.abs(x - s[0]) - s[1] < Math.abs(x - b[0]) - b[1] ? s : b)), t = Math.atan2(Math.abs(x - ax), Math.abs(z)), k = t < 1.05 ? Math.sin(t) : 0.866 + ((t - 1.05) / 0.521) * 0.1; return Math.abs(x - ax) < ah * 0.5 ? x : ax + Math.sign(x - ax) * ah * Math.min(k, 0.966); };
  const color = ([x, y, z], [a, b, d]) => {
    const up = clamp((Math.abs(b) - 0.55) / 0.2, 0, 1), v = 1 - y, u = x / wide + 0.5, s = z / deep + 0.5, out = [0, 0, 0, 255]; let sumW = 0; const add = (px, w) => { if (w < 0.002) return; sumW += w; for (let q = 0; q < 3; q += 1) out[q] += px[q] * w; };
    if (up > 0 && b > 0 && T.top) add(pixel(T.top, u, s), up); else if (up > 0 && b < 0 && T.bottom) add(pixel(T.bottom, u, 1 - s), up); else if (up > 0 && b < 0) add(pixel(soft, u, v).map((e) => e * 0.72), up); else if (up > 0 && !side) { if (b > 0.85) add(pixel(soft, u, v), up * 0.7); } else if (up > 0) { const f = 1 - up, X3 = x / wide, Z3 = z / deep, l = Math.hypot(X3, Z3) || 1; a = a * f + (X3 / l) * up; d = d * f + (Z3 / l) * up; }
    const rest = 1 - sumW; if (rest > 0.002) {
      const w = [Math.max(0, d), Math.max(0, -d), side ? Math.max(0, -a) : 0, side ? Math.max(0, a) : 0].map((e) => e ** 8), X2 = side ? x : around(x, y, z), g = X2 / wide + 0.5; if (side) { const has = [inside(front, g, v), back && inside(back, 1 - g, v), left ? inside(left, s, v) : inside(right, 1 - s, v), right ? inside(right, 1 - s, v) : inside(left, s, v)]; if (has.some(Boolean)) has.forEach((on, i) => { if (!on) w[i] *= 0.001; }); } // その場所が描かれていない絵は使わない
      const n = w[0] + w[1] + w[2] + w[3];
      if (n < 1e-9) add(pixel(T.front, g, v), rest); else { add(pixel(T.front, g, v), (w[0] / n) * rest); if (w[1]) add(T.back ? pixel(T.back, 1 - g, v) : pixel(T.front, g, v), (w[1] / n) * rest); if (w[2]) add(left ? pixel(T.left, s, v) : pixel(T.right, 1 - s, v), (w[2] / n) * rest); if (w[3]) add(right ? pixel(T.right, 1 - s, v) : pixel(T.left, s, v), (w[3] / n) * rest); }
    }
    for (let q = 0; q < 3; q += 1) out[q] /= sumW || 1; return out;
  };
  const normals = cornerNormals(m.pos, m.index, 0.6), image = new Uint8ClampedArray(SIZE * SIZE * 4), done = new Uint8Array(SIZE * SIZE);
  for (const grow of [0, 1]) for (let f = 0; f < m.index.length; f += 3) {
    const q = [0, 1, 2].map((e) => [0, 1, 2].map((k) => m.pos[m.index[f + e] * 3 + k])), N = [0, 1, 2].map((e) => [0, 1, 2].map((k) => normals[(f + e) * 3 + k])), t = [0, 1, 2].map((e) => [uvs[f * 2 + e * 2] * SIZE, (1 - uvs[f * 2 + e * 2 + 1]) * SIZE]);
    raster(t, SIZE, SIZE, (x, y, a, b, e) => { const o = y * SIZE + x; if (done[o]) return; done[o] = 1; const mix = (l) => [0, 1, 2].map((k) => a * l[0][k] + b * l[1][k] + e * l[2][k]), n = mix(N), l = Math.hypot(...n) || 1; image.set(color(mix(q), n.map((k) => k / l)), o * 4); }, grow);
  }
  spread(image, done);
  return { mesh: { positions: m.pos, index: m.index, normals, uvs }, image, notes };
}
