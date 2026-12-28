// 【今は使っていない】2026-12-28 に、選んだ形を直す refit.js へ替えた（README 9.42）
// 身体・足の服の形を、絵の輪郭から作る。できるのは動かない形だけ。体に合わせて動くようにするのは、利用者が形を確かめたあとの wearfit.js
// 単位は絵の高さ＝1。絵の右が +X、上が +Y、正面が +Z（読み込んだ3Dファイルと同じ）
import { MeshoptSimplifier as S } from '../vendor/meshopt_simplifier.js';
import { unwrap, raster, SIZE } from './unwrap.js';
import { spread } from './bake.js';
import { cornerNormals } from './normals.js';
import { bleed, ShapeError } from './cutout.js';
import { pixel, compact } from './shape.js';
import { wearFit } from './wearfit.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), BAD = '形がうまく読み取れませんでした。服だけがはっきり写った画像を選んでください。';
export async function makeGarment(slot, views, say = () => {}, kind = '') {
  await S.ready; say('shape'); const { front: f, back, left, right } = views, side = left || right, W = f.width / f.height, notes = []; if (W > 5 || W < 0.15) throw new ShapeError(BAD);
  const c = Math.max(W, 1) / 150, nx = Math.ceil(W / c) + 5, ny = Math.ceil(1 / c) + 5, N = nx * ny, X = (i) => (i - (nx - 1) / 2) * c, Y = (j) => (j - 2) * c, F = new Float32Array(N).fill(-0.5);
  { const sum = new Float64Array(N), cnt = new Float64Array(N); for (let y = 0; y < f.height; y += 1) for (let x = 0; x < f.width; x += 1) { const o = Math.round((1 - (y + 0.5) / f.height) / c + 2) * nx + Math.round((((x + 0.5) / f.width - 0.5) * W) / c + (nx - 1) / 2); sum[o] += f.data[(y * f.width + x) * 4 + 3] >= 128 ? 1 : 0; cnt[o] += 1; }
    const A = sum.map((s, o) => (cnt[o] ? s / cnt[o] : 0)); for (let j = 1; j < ny - 1; j += 1) for (let i = 1; i < nx - 1; i += 1) { const o = j * nx + i; F[o] = A[o] * 0.36 + (A[o - 1] + A[o + 1] + A[o - nx] + A[o + nx]) * 0.11 + (A[o - nx - 1] + A[o - nx + 1] + A[o + nx - 1] + A[o + nx + 1]) * 0.05 - 0.5; } }
  // D：ふちからの距離　R：その場所の太さ（中に入る、いちばん大きい円の半径）。胴は太く、そでや脚は細くふくらませるために使う
  const D = new Float32Array(N), R = new Float32Array(N); for (let o = 0; o < N; o += 1) D[o] = F[o] > 0 ? 999 : 0; const near = (o, l) => { for (const [d, w] of l) D[o] = Math.min(D[o], D[o + d] + w); };
  for (let j = 1; j < ny - 1; j += 1) for (let i = 1; i < nx - 1; i += 1) near(j * nx + i, [[-1, 1], [-nx, 1], [-nx - 1, 1.414], [-nx + 1, 1.414]]); for (let j = ny - 2; j > 0; j -= 1) for (let i = nx - 2; i > 0; i -= 1) near(j * nx + i, [[1, 1], [nx, 1], [nx + 1, 1.414], [nx - 1, 1.414]]);
  for (let j = 1; j < ny - 1; j += 1) for (let i = 1; i < nx - 1; i += 1) { const r = D[j * nx + i]; if (r <= 0 || [1, -1, nx, -nx].some((d) => D[j * nx + i + d] > r + 0.7)) continue; const q = Math.ceil(r); for (let b = -q; b <= q; b += 1) for (let a = -q; a <= q; a += 1) if (a * a + b * b <= r * r) { const o = (j + b) * nx + i + a; if (F[o] > 0 && R[o] < r) R[o] = r; } }
  for (let o = 0; o < N; o += 1) if (F[o] > 0 && R[o] < D[o]) R[o] = D[o];
  for (let k = 0; k < 10; k += 1) { const G = Float32Array.from(R); for (let o = nx; o < N - nx; o += 1) if (F[o] > 0) { let s = G[o] * 2, n = 2; for (const d of [1, -1, nx, -nx]) if (F[o + d] > 0) { s += G[o + d]; n += 1; } R[o] = Math.max(D[o], s / n); } }
  // 側面の絵：高さごとの、前後のまん中と厚み
  const deep = side ? side.width / side.height : 0, toward = left ? 1 : -1; let rows = null; if (side) {
    const raw = Array.from({ length: ny }, (_, j) => { const y = clamp(Math.floor((1 - Y(j)) * side.height), 0, side.height - 1); let a = side.width, b = -1; for (let x = 0; x < side.width; x += 1) if (side.data[(y * side.width + x) * 4 + 3] >= 128) { a = Math.min(a, x); b = Math.max(b, x); } return b < a ? null : [((a + b + 1) / 2 / side.width - 0.5) * deep * toward, ((b + 1 - a) / 2 / side.width) * deep]; });
    const full = raw.map((v, i) => { for (let k = 0; !v && k < ny; k += 1) v = raw[i - k] || raw[i + k]; return v || [0, 0.1]; }); rows = full.map((_, i) => [0, 1].map((k) => { let s = 0, n = 0; for (let q = -2; q <= 2; q += 1) if (full[i + q]) { s += full[i + q][k]; n += 1; } return s / n; }));
  }
  const body = slot === 'body', wide = Math.max(...R) * c, thick = new Float32Array(N), mid = new Float32Array(N), base = rows ? rows.reduce((s, r) => s + r[0], 0) / ny : 0;
  for (let j = 0; j < ny; j += 1) for (let i = 0; i < nx; i += 1) { const o = j * nx + i; if (F[o] <= 0) continue; const r = R[o] * c, foot = !body && kind !== 'skirt' ? clamp((0.17 - Y(j)) / 0.05, 0, 1) : 0, thin = clamp((r / wide - 0.45) / 0.3, 0, 1); // thin：0＝そでや脚、1＝胴
    let h = rows ? Math.min(rows[j][1], r * (body ? 1 + thin * 0.35 : 1.3)) : r * (body ? 1 - thin * 0.25 : 1); if (rows) h += (rows[j][1] - h) * foot; const q = clamp(D[o] / Math.max(1, R[o]), 0, 1); thick[o] = Math.max(c * 0.35, h * (1 - (1 - q) ** 2.3) ** (1 / 2.3)); mid[o] = rows ? (body ? base + (rows[j][0] - base) * thin : rows[j][0]) : 0; }
  // 表と裏の2枚を、輪郭の線でつなぐ
  const P = [], I = [], ids = new Map(), vert = (key, x, y, z, t) => { if (!ids.has(key)) { const a = P.length / 3; P.push(x, y, z + t); if (t) P.push(x, y, z - t); ids.set(key, [a, t ? a + 1 : a]); } return ids.get(key); };
  for (let j = 0; j < ny - 1; j += 1) for (let i = 0; i < nx - 1; i += 1) {
    const q = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], v = q.map(([a, b]) => F[b * nx + a] > 0); if (!v.includes(true)) continue; const ring = [];
    for (let k = 0; k < 4; k += 1) { const [a, b] = q[k], [d, e] = q[(k + 1) % 4], o = b * nx + a, r = e * nx + d; if (v[k]) ring.push(vert(o, X(a), Y(b), mid[o], thick[o])); if (v[k] !== v[(k + 1) % 4]) { const t = F[o] / (F[o] - F[r]); ring.push(vert(N + Math.min(o, r) * 2 + (Math.abs(o - r) === 1 ? 0 : 1), X(a) + (X(d) - X(a)) * t, Y(b) + (Y(e) - Y(b)) * t, mid[v[k] ? o : r], 0)); } }
    for (let k = 1; k < ring.length - 1; k += 1) { const [a, b, d] = [ring[0], ring[k], ring[k + 1]]; I.push(a[0], b[0], d[0], a[1], d[1], b[1]); }
  }
  if (I.length < 600) throw new ShapeError(BAD);
  for (let t = 0; t < 3; t += 1) { const s = new Float64Array(P.length / 3), n = new Float64Array(P.length / 3); for (let k = 0; k < I.length; k += 3) for (let e = 0; e < 3; e += 1) { const a = I[k + e], b = I[k + ((e + 1) % 3)]; s[a] += P[b * 3 + 2]; n[a] += 1; } for (let k = 0; k < s.length; k += 1) if (n[k]) P[k * 3 + 2] += (s[k] / n[k] - P[k * 3 + 2]) * 0.5; }
  // 体に合わせるときに足す、手や首の下地の分を空けておく
  const pos = Float32Array.from(P), all = Uint32Array.from(I), lower = (n) => { let l = all; if (all.length > n * 3) { l = S.simplify(all, pos, 3, n * 3, 1, ['Prune'])[0]; if (l.length > n * 3) l = S.simplify(all, pos, 3, n * 3, 1, ['Permissive', 'Prune'])[0]; } return compact(pos, l); };
  let m = lower(1900); { const under = wearFit({ positions: m.pos, index: m.index }, slot, kind ? { kind } : {}).under; m = lower(Math.max(1000, 2000 - under - 60)); }
  say('uv'); const { uvs } = unwrap(m.pos, m.index), normals = cornerNormals(m.pos, m.index, 0.5);

  say('paint'); const clear = (t) => t && bleed(t, Math.max(2, Math.round(t.height / 150)), 2000, true), A = clear(f), B = clear(back), L = body ? null : clear(side), image = new Uint8ClampedArray(SIZE * SIZE * 4), done = new Uint8Array(SIZE * SIZE);
  const color = ([x, y, z], [a, , d]) => {
    const u = clamp(x / W + 0.5, 0, 1), v = 1 - y, w = [Math.max(0, d), Math.max(0, -d), L && a * Math.sign(x) > 0 ? Math.abs(a) * 0.9 : 0].map((e) => e ** 8), n = w[0] + w[1] + w[2]; if (n < 1e-9) return pixel(A, u, v); const out = [0, 0, 0], add = (p, k) => { for (let q = 0; q < 3; q += 1) out[q] += (p[q] * k) / n; };
    if (w[0]) add(pixel(A, u, v), w[0]); if (w[1]) add(B ? pixel(B, 1 - u, v) : pixel(A, u, v), w[1]); if (w[2]) add(pixel(L, clamp((z / deep) * toward + 0.5, 0, 1), v), w[2]); return out; // 足の外側は、左右とも側面の絵から
  };
  for (const grow of [0, 1]) for (let k = 0; k < m.index.length; k += 3) {
    const q = [0, 1, 2].map((e) => [0, 1, 2].map((g) => m.pos[m.index[k + e] * 3 + g])), M = [0, 1, 2].map((e) => [0, 1, 2].map((g) => normals[(k + e) * 3 + g])), t = [0, 1, 2].map((e) => [uvs[k * 2 + e * 2] * SIZE, (1 - uvs[k * 2 + e * 2 + 1]) * SIZE]);
    raster(t, SIZE, SIZE, (x, y, a, b, e) => { const o = y * SIZE + x; if (done[o]) return; done[o] = 1; const mix = (l) => [0, 1, 2].map((g) => a * l[0][g] + b * l[1][g] + e * l[2][g]), n = mix(M), l = Math.hypot(...n) || 1, p = color(mix(q), n.map((g) => g / l)); image.set([p[0], p[1], p[2], 255], o * 4); }, grow);
  }
  spread(image, done); return { mesh: { positions: m.pos, index: m.index, normals, uvs }, image, notes };
}
