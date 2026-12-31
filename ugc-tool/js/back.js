// 背中の装備（羽・リュック）。無地の基本の形と、絵の輪郭に合わせた形を作る
// 座標は背中の取り付け位置が原点（cm、右が +X、上が +Y、体の正面が +Z）。「正面の絵」は、背負ったときに後ろから見える面（−Z 側）
import { MeshoptSimplifier as S } from '../vendor/meshopt_simplifier.js';
import { unwrap, raster, SIZE } from './unwrap.js';
import { spread } from './bake.js';
import { cornerNormals } from './normals.js';
import { bleed, ShapeError } from './cutout.js';
import { pixel, compact } from './shape.js';
import { refitPack } from './refit.js';
import { makeHat } from './hull.js';
import { depthMap, wider, groups } from './shield.js';
import { grid, tones, near } from './mantle.js';

export const BACK = new Set(['bwing', 'bpack']);
const TALL = 300, TARGET = 1900, BODY = -1.75, clamp = (x, a, b) => Math.min(b, Math.max(a, x)); // BODY：体と腕のすぐ後ろ
const finish = (pos, index, soft) => { const positions = Float32Array.from(pos), I = Uint32Array.from(index); return { positions, index: I, normals: cornerNormals(positions, I, soft), uvs: unwrap(positions, I).uvs, exact: true }; };
export const makeBack = (base, views = null, say = () => {}) => (base === 'bwing' ? makeWing(views, say) : makePack(views, say));

// ---- 羽：輪郭を切り抜いた薄い板。まん中ほど厚く、ふちは薄い。外側ほど後ろへ反る ----
function feathers() { // 無地の羽。腕の骨と、そこから広がる羽根
  const list = [], arm = [[0.3, 0, 0.42], [1.5, 1.7, 0.5], [3.1, 2.75, 0.42], [4.6, 3.05, 0.25]]; for (let i = 0; i < 3; i += 1) list.push([...arm[i], ...arm[i + 1]]);
  for (let k = 0; k < 9; k += 1) { const t = k / 8, u = t * 2.999, i = Math.floor(u), f = u - i, a = arm[i], b = arm[i + 1], ang = -1.35 + t * 1.75, len = 2.3 + 1.6 * Math.sin(t * 2.6), x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f; list.push([x, y, 0.3, x + Math.cos(ang) * len * 0.62, y + Math.sin(ang) * len * 0.62, 0.36], [x + Math.cos(ang) * len * 0.62, y + Math.sin(ang) * len * 0.62, 0.36, x + Math.cos(ang) * len, y + Math.sin(ang) * len, 0.05]); }
  return (x, y) => { let best = -9; const q = Math.abs(x); for (const [ax, ay, ar, bx, by, br] of list) { const dx = bx - ax, dy = by - ay, t = clamp(((q - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0, 1); best = Math.max(best, ar + (br - ar) * t - Math.hypot(q - ax - dx * t, y - ay - dy * t)); } return best; };
}
// 羽のまん中の付け根（宝石・丸い金具など）。羽と色のちがう、まとまった部分を見つけ、丸くふくらませる → (x, y) => 足す厚み（cm）。無ければ null
function hubOf(views, { W, H, y0 }) {
  const g = grid(views.front), at = (x, y) => clamp(Math.round((1 - (y - y0) / H) * TALL + 1), 0, g.H - 1) * g.W + clamp(Math.round((0.5 - x / W) * (g.W - 4) + 1), 0, g.W - 1), mid = (g.W - 1) / 2, side = [], wide = g.W / 2; for (let i = 0; i < g.on.length; i += 1) if (g.on[i] && Math.abs((i % g.W) - mid) > wide * 0.35) side.push(i); if (side.length < 200) return null;
  const wing = tones(g, side), own = g.on.map((v, i) => (v && Math.abs((i % g.W) - mid) < wide * 0.3 && near(g.col[i], wing) > 22 ? 1 : 0)), shut = wider(wider(own, g.W, g.H, 2).map((v) => 1 - v), g.W, g.H, 2).map((v, i) => (!v || own[i] ? 1 : 0)); for (const p of groups(shut.map((v) => 1 - v), g.W)) if (p.length < 1500 && p.every((i) => g.on[i])) for (const i of p) shut[i] = 1; // 中の宝石なども含める
  const d = depthMap(shut, g.W, g.H, true); let best = 0, o = -1; for (let i = 0; i < d.length; i += 1) if (d[i] > best && Math.abs((i % g.W) - mid) < wide * 0.12) { best = d[i]; o = i; } const cell = H / TALL, r = best * cell; if (r < 0.22) return null; // 細い所しか無い
  const ox = o % g.W, oy = (o / g.W) | 0, s = views.left || views.right; let high = r * 0.55; if (s) { const q = grid(s), core = tones(g, Array.from({ length: g.on.length }, (_, i) => i).filter((i) => shut[i] && Math.hypot((i % g.W) - ox, ((i / g.W) | 0) - oy) < best)); let n = 0; for (let y = Math.round(oy - best * 0.4); y <= oy + best * 0.4; y += 1) { let m = 0; for (let x = 0; x < q.W; x += 1) { const i = y * q.W + x; if (q.on[i] && near(q.col[i], core) < 14 && near(q.col[i], wing) > 22) m += 1; } n = Math.max(n, m); } if (n > 2) high = clamp(n * cell * 0.8, r * 0.3, r * 1.1); } // 側面の絵に同じ色があれば、その厚み
  return (x, y) => { const px = (0.5 - x / W) * (g.W - 4) + 1, py = (1 - (y - y0) / H) * TALL + 1, q = Math.hypot(px - ox, py - oy) / (best * 1.02); return q < 1 && shut[at(x, y)] ? high * Math.sqrt(1 - q ** 2.5) : 0; };
}
async function makeWing(views, say) {
  await S.ready; say('shape'); const f = views?.front, side = views?.left || views?.right; let W = 13.4, H = 7.6, y0 = -3.6;
  if (f) { if (Math.max(f.width / f.height, f.height / f.width) > 9) throw new ShapeError('形がうまく読み取れませんでした。武器がはっきり写った画像を選んでください。'); W = Math.min(12.4, (8.6 * f.width) / f.height); H = (W * f.height) / f.width; y0 = 0; }
  const c = Math.max(W, H) / 170, nx = Math.ceil(W / c) + 5, ny = Math.ceil(H / c) + 5, X = (i) => (i - (nx - 1) / 2) * c, Y = (j) => y0 + (j - 2) * c, F = new Float32Array(nx * ny).fill(-0.5);
  if (f) { // マスごとに、絵がある割合を測る。絵の左は +X（後ろから見ているため）
    const sum = new Float64Array(nx * ny), cnt = new Float64Array(nx * ny); for (let y = 0; y < f.height; y += 1) for (let x = 0; x < f.width; x += 1) { const i = Math.round((0.5 - (x + 0.5) / f.width) * (W / c) + (nx - 1) / 2), j = Math.round((1 - (y + 0.5) / f.height) * (H / c) + 2), o = j * nx + i; sum[o] += f.data[(y * f.width + x) * 4 + 3] >= 128 ? 1 : 0; cnt[o] += 1; }
    const A = sum.map((s, o) => (cnt[o] ? s / cnt[o] : 0)); for (let j = 1; j < ny - 1; j += 1) for (let i = 1; i < nx - 1; i += 1) { const o = j * nx + i; F[o] = A[o] * 0.36 + (A[o - 1] + A[o + 1] + A[o - nx] + A[o + nx]) * 0.11 + (A[o - nx - 1] + A[o - nx + 1] + A[o + nx - 1] + A[o + nx + 1]) * 0.05 - 0.45; }
  } else { const g = feathers(); for (let j = 1; j < ny - 1; j += 1) for (let i = 1; i < nx - 1; i += 1) F[j * nx + i] = clamp((g(X(i) / 0.86, Y(j) / 0.86) * 0.86) / c, -0.5, 0.5); }
  // ふちからの距離（厚みに使う）
  const D = new Float32Array(nx * ny); for (let o = 0; o < D.length; o += 1) D[o] = F[o] > 0 ? 99 : 0; const near = (o, l) => { for (const [d, w] of l) D[o] = Math.min(D[o], D[o + d] + w); };
  for (let j = 1; j < ny - 1; j += 1) for (let i = 1; i < nx - 1; i += 1) near(j * nx + i, [[-1, 1], [-nx, 1], [-nx - 1, 1.414], [-nx + 1, 1.414]]); for (let j = ny - 2; j > 0; j -= 1) for (let i = nx - 2; i > 0; i -= 1) near(j * nx + i, [[1, 1], [nx, 1], [nx + 1, 1.414], [nx - 1, 1.414]]);
  const hub = f && hubOf(views, { W, H, y0 });
  // 左右に分かれた絵なら、付け根を背中へ寄せる。付け根の高さは、肩甲骨の辺りに合わせる
  const gap = [99, 99]; let mid = false; for (let j = 0; j < ny; j += 1) for (let i = 0; i < nx; i += 1) if (F[j * nx + i] > 0) { const x = X(i); if (Math.abs(x) < c) mid = true; gap[x < 0 ? 0 : 1] = Math.min(gap[x < 0 ? 0 : 1], Math.abs(x)); }
  const pull = gap.map((g) => (mid || g > 90 ? 0 : Math.max(0, g - 0.2))), rootX = mid ? [0.4, 0.4] : gap.map((g) => g + 0.4); let s = 0, n = 0, low = Infinity; for (let j = 0; j < ny; j += 1) for (let i = 0; i < nx; i += 1) if (F[j * nx + i] > 0) { low = Math.min(low, Y(j)); if (Math.abs(X(i)) < rootX[X(i) < 0 ? 0 : 1]) { s += Y(j); n += 1; } }
  const lift = Math.max(1.2 - (n ? s / n : y0 + H / 2), -5 - low), sweep = side ? clamp((H * side.width) / side.height - 0.3, 0.3, 4.2) : 1.9, half = W / 2;
  // 輪郭に沿って面を切る。表と裏の2枚と、ふち
  const P = [], I = [], ids = new Map(), N = nx * ny, vert = (key, x, y, d) => { if (!ids.has(key)) { ids.set(key, P.length / 6); const q = Math.min(1, Math.abs(x) / half), z = BODY - sweep * q ** 1.4, t = 0.035 + Math.min(0.13, d * c * 0.4); const more = hub ? hub(x, y) : 0; P.push(x, y, z - t - more, x, y, z + t + more * 0.25); } return ids.get(key); };
  for (let j = 0; j < ny - 1; j += 1) for (let i = 0; i < nx - 1; i += 1) {
    const q = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], v = q.map(([a, b]) => F[b * nx + a] > 0); if (!v.includes(true)) continue; const ring = [];
    for (let k = 0; k < 4; k += 1) { const [a, b] = q[k], [d, e] = q[(k + 1) % 4], o = b * nx + a, r = e * nx + d; if (v[k]) ring.push([vert(o, X(a), Y(b), D[o]), 0]); if (v[k] !== v[(k + 1) % 4]) { const t = F[o] / (F[o] - F[r]); ring.push([vert(N + Math.min(o, r) * 2 + (Math.abs(o - r) === 1 ? 0 : 1), X(a) + (X(d) - X(a)) * t, Y(b) + (Y(e) - Y(b)) * t, 0), v[k] ? 1 : 2]); } }
    for (let k = 1; k < ring.length - 1; k += 1) { const [a, b, d] = [ring[0][0], ring[k][0], ring[k + 1][0]]; I.push(a * 2, d * 2, b * 2, a * 2 + 1, b * 2 + 1, d * 2 + 1); }
    ring.forEach(([a, kind], k) => { const [b, next] = ring[(k + 1) % ring.length]; if (kind === 1 && next === 2) I.push(a * 2, b * 2, b * 2 + 1, a * 2, b * 2 + 1, a * 2 + 1); });
  }
  if (I.length < 300) throw new ShapeError('形がうまく読み取れませんでした。武器がはっきり写った画像を選んでください。');
  for (let i = 0; i < P.length; i += 3) P[i + 1] += lift; const pos = Float32Array.from(P), all = Uint32Array.from(I); let less = all; if (all.length > TARGET * 3) { less = S.simplify(all, pos, 3, TARGET * 3, 1)[0]; if (less.length > TARGET * 3) less = S.simplify(all, pos, 3, TARGET * 3, 1, ['Permissive'])[0]; }
  say('uv'); const m = compact(pos, less), mesh = finish(m.pos, m.index, 0.5), tint = views && paint(mesh, views, (x, y) => [0.5 - x / W, 1 - (y - lift - y0) / H], say); for (let i = 0; i < mesh.positions.length; i += 3) mesh.positions[i] -= Math.sign(mesh.positions[i]) * pull[mesh.positions[i] < 0 ? 0 : 1];
  return { mesh, image: tint, notes: [] };
}
// 後ろから見える面には正面の絵、体の側には背面の絵（無ければ正面の絵）を写す
function paint(mesh, views, uv, say) {
  say('paint'); const clear = (t) => t && bleed(t, Math.max(1, Math.round(t.height / 500)), 2000), A = clear(views.front), B = clear(views.back), { positions: P, index: I, normals: N, uvs } = mesh, image = new Uint8ClampedArray(SIZE * SIZE * 4), done = new Uint8Array(SIZE * SIZE);
  for (const grow of [0, 1]) for (let f = 0; f < I.length; f += 3) {
    const at = [0, 1, 2].map((e) => uv(P[I[f + e] * 3], P[I[f + e] * 3 + 1])), nz = [0, 1, 2].map((e) => N[(f + e) * 3 + 2]), t = [0, 1, 2].map((e) => [uvs[f * 2 + e * 2] * SIZE, (1 - uvs[f * 2 + e * 2 + 1]) * SIZE]);
    raster(t, SIZE, SIZE, (x, y, a, b, e) => { const o = y * SIZE + x; if (done[o]) return; done[o] = 1; const u = clamp(a * at[0][0] + b * at[1][0] + e * at[2][0], 0, 1), v = clamp(a * at[0][1] + b * at[1][1] + e * at[2][1], 0, 1), z = a * nz[0] + b * nz[1] + e * nz[2], p = z > 0.3 && B ? pixel(B, 1 - u, v) : pixel(A, u, v); image.set([p[0], p[1], p[2], 255], o * 4); }, grow);
  }
  spread(image, done); return image;
}

// ---- リュック：厚みのある形。絵からは、この形を直して作る（refit.js） ----
async function makePack(views, say) {
  if (!views) return { mesh: blankPack() };
  return refitPack(blankPack(), views, say);
}
// 無地の形とは作りのちがうリュック（動物の形など）：絵の輪郭から形を作り、半回転させて背中に付ける
export async function carvePack(views, say = () => {}, more = {}) {
  const { mesh, image, notes } = await makeHat(views, say, { ratio: 0.6, p: 3.2, pair: false, ...more }), P = mesh.positions, lo = [9, 9, 9], hi = [-9, -9, -9]; P.forEach((p, i) => { lo[i % 3] = Math.min(lo[i % 3], p); hi[i % 3] = Math.max(hi[i % 3], p); });
  const k = Math.min(5.6 / (hi[0] - lo[0]), 5 / (hi[1] - lo[1]), 3.8 / (hi[2] - lo[2])), positions = P.map((p, i) => (i % 3 === 0 ? -(p - (lo[0] + hi[0]) / 2) * k : i % 3 === 1 ? 0.3 + (p - (lo[1] + hi[1]) / 2) * k : -0.95 - (p - lo[2]) * k));
  return { mesh: { ...mesh, positions, normals: mesh.normals.map((e, i) => (i % 3 === 1 ? e : -e)), exact: true }, image, notes };
}
function blankPack() { // 本体・ふた・前と横のポケット・上に巻いた毛布
  const P = [], I = [];
  const loft = (rows, p, seg, map) => { // rows：[軸の位置, 幅の半分, 厚みの半分]。両はしは閉じる
    const at = P.length / 3, from = I.length; for (const [h, w, d] of rows) for (let k = 0; k < seg; k += 1) { const a = (k / seg) * Math.PI * 2, x = Math.cos(a), z = Math.sin(a), r = (Math.abs(x) ** p + Math.abs(z) ** p) ** (-1 / p); P.push(...map(h, x * r * w, z * r * d)); }
    for (let j = 0; j < rows.length - 1; j += 1) for (let k = 0; k < seg; k += 1) { const a = at + j * seg + k, b = at + j * seg + ((k + 1) % seg); I.push(a, a + seg, b + seg, a, b + seg, b); } for (const j of [0, rows.length - 1]) for (let k = 1; k < seg - 1; k += 1) { const a = at + j * seg; j ? I.push(a, a + k + 1, a + k) : I.push(a, a + k, a + k + 1); }
    let vol = 0; for (let f = from; f < I.length; f += 3) { const [a, b, c] = [0, 1, 2].map((k) => P.slice(I[f + k] * 3, I[f + k] * 3 + 3)); vol += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]); } if (vol < 0) for (let f = from; f < I.length; f += 3) [I[f + 1], I[f + 2]] = [I[f + 2], I[f + 1]];
  };
  const up = (cx, cz) => (h, x, z) => [cx + x, h, cz + z];
  loft([[-2.1, 1.35, 0.8], [-1.95, 1.6, 1], [-1.2, 1.78, 1.13], [0, 1.8, 1.12], [1.1, 1.65, 1.02], [1.7, 1.45, 0.9], [1.85, 1.15, 0.7]], 4.5, 20, up(0, -2.3));
  loft([[0.55, 1.72, 1.2], [0.6, 1.82, 1.28], [1.3, 1.78, 1.22], [1.85, 1.55, 1.05], [2.05, 1.1, 0.75]], 4.5, 20, up(0, -2.3)); // ふた
  loft([[-1.75, 0.85, 0.3], [-1.6, 1.05, 0.45], [-0.5, 1.08, 0.45], [-0.1, 0.95, 0.3]], 4, 16, up(0, -3.45));
  for (const s of [-1, 1]) loft([[-1.6, 0.25, 0.5], [-1.45, 0.4, 0.68], [-0.4, 0.4, 0.68], [-0.15, 0.25, 0.5]], 4, 12, up(s * 1.85, -2.3));
  loft([[-2.15, 0.45, 0.45], [-2.05, 0.6, 0.6], [2.05, 0.6, 0.6], [2.15, 0.45, 0.45]], 2, 16, (h, a, b) => [h, 2.5 + a, -2.3 + b]);
  return finish(P, I, 0.6);
}
