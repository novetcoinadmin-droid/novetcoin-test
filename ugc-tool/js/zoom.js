// 囲んだ所の拡大：見くらべる目盛りを囲みの中だけ細かくし、形の点を足し、絵の細かさも囲んだ所へ多く配る（計算だけ）
//   closeUp(v, pic, poly)  … 見くらべた結果 v（score.js の list の1つ）の、囲みのまわりだけを拡大したもの。使い方は v と同じ
//   denser(it, v, id, w)   … 囲みの中の辺を分けて、点を足す。上限（2,000）に近いときは、囲みの外の平らな所の点を先に減らす
//   sharpen(it, v, id, w)  … 囲みの中の面を、絵（512×512）の空いている所へ大きく並べ直す
import { raster, SIZE } from './unwrap.js';
import { SEE } from './score.js';
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), FULL = 1990, FINE = 520; // FINE：拡大した目盛りの、長いほうの点の数
export const spot = (v, id) => { const [, h, sg] = SEE[id], { top, px, mid } = v.at; return (P, i) => [v.W / 2 + ((P[i + h] - mid) * sg) / px, (top - P[i + 1]) / px]; };
export const near = (id) => (id === 'front' || id === 'left' ? 1 : -1);

export function closeUp(v, pic, poly) {
  const { x0, k, px, top, mid } = v.at, sg = SEE[v.id][2], X = poly.map((p) => (clamp(p[0], -0.06, 1.06) * pic.width) / k + x0), Y = poly.map((p) => (clamp(p[1], -0.06, 1.06) * pic.height) / k), m = 6 + 0.12 * Math.max(Math.max(...X) - Math.min(...X), Math.max(...Y) - Math.min(...Y)); // まわりも少し入れる
  const a = Math.max(0, Math.floor(Math.min(...X) - m)), b = Math.min(v.W, Math.ceil(Math.max(...X) + m)), c = Math.floor(Math.min(...Y) - m), d = Math.ceil(Math.max(...Y) + m); if (b - a < 4 || d - c < 4) return v;
  const Z = clamp(FINE / Math.max(b - a, d - c), 1, k * 2); if (Z < 1.15) return v; // もともと大きく囲んだときは、そのまま
  const W = Math.ceil((b - a) * Z), H = Math.ceil((d - c) * Z), p = px / Z, at = { top: top - c * px, px: p, mid: mid - sg * p * ((v.W / 2 - a) * Z - W / 2), x0: (x0 - a) * Z, y0: -c * Z, k: k / Z, z: Z }, want = new Float32Array(W * H), A = (x, y) => (x < 0 || y < 0 || x >= pic.width || y >= pic.height ? 0 : pic.data[(y * pic.width + x) * 4 + 3] / 255);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { const u = (x + 0.5 - at.x0) * at.k - 0.5, t = (y + 0.5 - at.y0) * at.k - 0.5, i = Math.floor(u), j = Math.floor(t), e = u - i, f = t - j; want[y * W + x] = (A(i, j) * (1 - e) + A(i + 1, j) * e) * (1 - f) + (A(i, j + 1) * (1 - e) + A(i + 1, j + 1) * e) * f; }
  return { id: v.id, W, H, at, want: { a: want }, seen: { a: new Uint8Array(W * H) } };
}

// ---------- 点を足す ----------
const PER = { positions: 3, bi: 4, bw: 4, cls: 1, bare: 1 }; // 点ごとの値
const open = (m) => ({ m, V: Object.fromEntries(Object.keys(PER).filter((k) => m[k]?.length).map((k) => [k, Array.from(m[k])])), F: Array.from({ length: m.index.length / 3 }, (_, f) => ({ v: [...m.index.slice(f * 3, f * 3 + 3)], t: [0, 1, 2].map((e) => [m.uvs[(f * 3 + e) * 2], m.uvs[(f * 3 + e) * 2 + 1]]), n: [0, 1, 2].map((e) => [...m.normals.slice((f * 3 + e) * 3, (f * 3 + e) * 3 + 3)]), skip: m.skip?.[f] })) });
function shut({ m, V, F }) { // 使っていない点を捨てて、もとの書き方に戻す
  const to = new Map(), index = new Uint32Array(F.length * 3); F.forEach((f, i) => f.v.forEach((v, e) => { if (!to.has(v)) to.set(v, to.size); index[i * 3 + e] = to.get(v); })); const out = { ...m, index, uvs: Float32Array.from(F.flatMap((f) => f.t.flat())), normals: Float32Array.from(F.flatMap((f) => f.n.flat())) };
  for (const k of Object.keys(V)) { const q = PER[k], a = new (m[k].constructor === Array ? Float32Array : m[k].constructor)(to.size * q); for (const [v, i] of to) for (let e = 0; e < q; e += 1) a[i * q + e] = V[k][v * q + e]; out[k] = m[k].constructor === Array ? Array.from(a) : a; } if (m.skip) out.skip = F.map((f) => f.skip); return out;
}
const half = (a, b) => a.map((x, i) => (x + b[i]) / 2);
function between(V, a, b) { // 2点のまん中に、新しい点を作る
  const n = V.positions.length / 3; for (const k of ['positions', 'cls', 'bare']) if (V[k]) for (let e = 0; e < PER[k]; e += 1) V[k].push(k === 'positions' ? (V[k][a * 3 + e] + V[k][b * 3 + e]) / 2 : k === 'bare' ? Math.min(V[k][a], V[k][b]) : V[k][a]);
  if (V.bi) { const s = new Map(); for (const v of [a, b]) for (let e = 0; e < 4; e += 1) { const w = V.bw[v * 4 + e]; if (w) s.set(V.bi[v * 4 + e], (s.get(V.bi[v * 4 + e]) || 0) + w); } const l = [...s].sort((x, y) => y[1] - x[1]).slice(0, 4), t = l.reduce((q, x) => q + x[1], 0) || 1; for (let e = 0; e < 4; e += 1) { V.bi.push(l[e]?.[0] || 0); V.bw.push((l[e]?.[1] || 0) / t); } } return n;
}
// 囲みの外の、平らな所の点を減らす。絵の置き場所は変えない。far(v)：囲みから離れた点か
function trim(M, want, far) {
  const { V, F } = M, P = V.positions, at = new Map(); F.forEach((f) => f.v.forEach((v) => { if (!at.has(v)) at.set(v, new Set()); at.get(v).add(f); })); const lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; P.forEach((p, i) => { lo[i % 3] = Math.min(lo[i % 3], p); hi[i % 3] = Math.max(hi[i % 3], p); }); const size = Math.hypot(...hi.map((h, i) => h - lo[i]));
  const pos = (v) => [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], cross = (v) => { const [a, b, c] = v.map(pos), p = b.map((x, i) => x - a[i]), q = c.map((x, i) => x - a[i]); return [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]; }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const best = (v) => { // v をとなりの点に寄せて消すときの、いちばん小さいずれ
    const L = [...at.get(v)], t = L[0].t[L[0].v.indexOf(v)], ring = new Map(); if (L.some((f) => { const q = f.t[f.v.indexOf(v)]; return Math.abs(q[0] - t[0]) + Math.abs(q[1] - t[1]) > 1e-5; })) return null; // 絵の切れ目にある点は残す
    for (const f of L) for (const u of f.v) if (u !== v) ring.set(u, (ring.get(u) || 0) + 1); if ([...ring.values()].some((n) => n !== 2)) return null; let r = null;
    for (const u of ring.keys()) { if (V.cls && V.cls[u] !== V.cls[v]) continue; if (V.bare && V.bare[u] !== V.bare[v]) continue; const own = L.filter((f) => f.v.includes(u)), ut = own[0].t[own[0].v.indexOf(u)]; if (own.some((f) => { const q = f.t[f.v.indexOf(u)]; return Math.abs(q[0] - ut[0]) + Math.abs(q[1] - ut[1]) > 1e-5; })) continue;
      const mine = [...at.get(u)].flatMap((f) => f.v), shared = [...ring.keys()].filter((x) => mine.includes(x)); if (shared.length !== 2) continue; let cost = 0; const d = pos(u).map((x, i) => x - P[v * 3 + i]);
      for (const f of L) { const n = cross(f.v), l = Math.hypot(...n) || 1e-12; cost = Math.max(cost, Math.abs(dot(n, d)) / l); if (own.includes(f)) continue; const q = cross(f.v.map((x) => (x === v ? u : x))), m = Math.hypot(...q); if (m < 1e-9 || dot(n, q) / l / m < 0.9) { cost = 9; break; } const T = f.v.map((x, e) => (x === v ? ut : f.t[e])), s = (T[1][0] - T[0][0]) * (T[2][1] - T[0][1]) - (T[1][1] - T[0][1]) * (T[2][0] - T[0][0]), s0 = (f.t[1][0] - f.t[0][0]) * (f.t[2][1] - f.t[0][1]) - (f.t[1][1] - f.t[0][1]) * (f.t[2][0] - f.t[0][0]); if (s * s0 <= 0) { cost = 9; break; } }
      if (V.bi) for (let e = 0; e < 4; e += 1) { let g = 0; for (let j = 0; j < 4; j += 1) if (V.bi[u * 4 + j] === V.bi[v * 4 + e]) g += V.bw[u * 4 + j]; if (Math.abs(g - V.bw[v * 4 + e]) > 0.12) cost = 9; }
      if (!r || cost < r.cost) r = { cost, u, ut }; } return r; };
  const dead = new Set(), todo = new Map(); for (const v of at.keys()) if (far(v)) { const r = best(v); if (r && r.cost < size * 0.0016) todo.set(v, r); }
  let n = 0; while (todo.size && n < want) { let v = -1, c = 9e9; for (const [q, r] of todo) if (r.cost < c) { c = r.cost; v = q; } todo.delete(v); const r = best(v); if (!r || r.cost > size * 0.0016) continue; if (r.cost > c + 1e-9) { todo.set(v, r); continue; }
    for (const f of at.get(v)) { if (f.v.includes(r.u)) { dead.add(f); n += 1; for (const x of f.v) if (x !== v) at.get(x).delete(f); } else { const e = f.v.indexOf(v); f.v[e] = r.u; f.t[e] = r.ut; const g = [...at.get(r.u)].find((q) => Math.abs(q.t[q.v.indexOf(r.u)][0] - r.ut[0]) + Math.abs(q.t[q.v.indexOf(r.u)][1] - r.ut[1]) < 1e-5); if (g) f.n[e] = g.n[g.v.indexOf(r.u)]; at.get(r.u).add(f); } } at.delete(v);
    for (const x of new Set([...at.get(r.u)].flatMap((f) => f.v))) if (far(x)) { const q = best(x); if (q && q.cost < size * 0.0016) todo.set(x, q); else todo.delete(x); } }
  M.F = F.filter((f) => !dead.has(f)); return n;
}
export function denser(it, v, id, w, room = 700) {
  const M = open(it.mesh), s = it.look(it.mesh), put = spot(v, id), { W, H } = v, { z } = v.at, Q = new Map(), idx = s.from ? (i) => s.from[i] : (i) => i; for (let i = 0; i < s.positions.length / 3; i += 1) Q.set(idx(i), put(s.positions, i * 3)); // 絵の上での場所
  const on = (p) => p && p[0] >= 0 && p[1] >= 0 && p[0] < W && p[1] < H && w[Math.floor(p[1]) * W + Math.floor(p[0])] > 0, pad = 0.04 * Math.max(W, H), far = (q) => { const p = Q.get(q); if (!p) return true; for (const [a, b] of [[0, 0], [pad, 0], [-pad, 0], [0, pad], [0, -pad]]) if (on([p[0] + a, p[1] + b])) return false; return true; };
  const free = FULL - M.F.length; if (free < room * 0.6) trim(M, Math.min(room, 420) - free, far);
  const E = new Map(), key = (a, b) => (a < b ? `${a},${b}` : `${b},${a}`), add = (f) => { for (let e = 0; e < 3; e += 1) { const k = key(f.v[e], f.v[(e + 1) % 3]); if (!E.has(k)) E.set(k, new Set()); E.get(k).add(f); } }, cut = (f) => { for (let e = 0; e < 3; e += 1) { const k = key(f.v[e], f.v[(e + 1) % 3]); E.get(k)?.delete(f); if (!E.get(k)?.size) E.delete(k); } };
  const turn = (f) => { const [a, b, c] = f.v.map((x) => Q.get(x)); return a && b && c ? Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) : 0; }, live = new Set(M.F); live.forEach(add);
  const miss = (x, y) => { x = Math.floor(x); y = Math.floor(y); if (x < 0 || y < 0 || x >= W || y >= H) return 0; const o = y * W + x; return (v.want.a[o] >= 0.5) !== v.seen.a[o] > 0 ? 1 : 0; }, R = 0.02 * Math.max(W, H);
  const rank = (k) => { const [a, b] = k.split(',').map(Number), p = Q.get(a), q = Q.get(b); if (!p || !q) return 0; const c = half(p, q); if (!on(c) && !(on(p) && on(q))) return 0; const l = Math.hypot(p[0] - q[0], p[1] - q[1]); if (l < 0.022 * Math.max(W, H)) return 0; const g = [...E.get(k)], rim = g.length < 2 || turn(g[0]) !== turn(g[1]), off = [[0, 0], [R, 0], [-R, 0], [0, R], [0, -R]].some(([x, y]) => miss(c[0] + x, c[1] + y)); return l * (rim && off ? 1 : off ? 0.55 : rim ? 0.45 : 0.2); }; // 輪郭の、絵とちがう所を先に分ける
  const heap = new Map(); for (const k of E.keys()) { const r = rank(k); if (r > 0.01 * Math.max(W, H)) heap.set(k, r); } const end = Math.min(FULL, live.size + room);
  while (heap.size) { let k = null, r = 0; for (const [q, x] of heap) if (x > r) { r = x; k = q; } heap.delete(k); const g = E.get(k); if (!g) continue; if (live.size + g.size > end) break; const [a, b] = k.split(',').map(Number), m = between(M.V, a, b); Q.set(m, half(Q.get(a), Q.get(b)));
    for (const f of [...g]) { cut(f); live.delete(f); const e = [0, 1, 2].find((x) => key(f.v[x], f.v[(x + 1) % 3]) === k), i = e, j = (e + 1) % 3, l = (e + 2) % 3, t = half(f.t[i], f.t[j]), n = half(f.n[i], f.n[j]); for (const q of [{ v: [f.v[i], m, f.v[l]], t: [f.t[i], t, f.t[l]], n: [f.n[i], n, f.n[l]], skip: f.skip }, { v: [m, f.v[j], f.v[l]], t: [t, f.t[j], f.t[l]], n: [n, f.n[j], f.n[l]], skip: f.skip }]) { live.add(q); add(q); for (let x = 0; x < 3; x += 1) { const u = key(q.v[x], q.v[(x + 1) % 3]), s2 = rank(u); if (s2 > 0.01 * Math.max(W, H)) heap.set(u, s2); } } } }
  M.F = [...live]; return { ...it, mesh: shut(M) };
}

// ---------- 絵の細かさを、囲んだ所へ多く配る ----------
// 囲みの中で手前に見えている面を、絵で見た形のまま、空いている所へ大きく置き直す。ほかの面はそのまま
export function sharpen(it, v, id, w, back = false) { // back：裏から見えている面（背面の画像が無く、正面の絵を裏にも使っているとき）
  const { mesh } = it, m = it.look(mesh), P = m.positions, I = m.index, put = spot(v, id), { W, H } = v, [d] = SEE[id], nr = near(id) * (back ? -1 : 1), z = new Float32Array(W * H).fill(-Infinity), T = Array.from({ length: I.length / 3 }, (_, f) => [0, 1, 2].map((e) => put(P, I[f * 3 + e] * 3))), deep = (f, a, b, c) => (a * P[I[f * 3] * 3 + d] + b * P[I[f * 3 + 1] * 3 + d] + c * P[I[f * 3 + 2] * 3 + d]) * nr;
  const faceOf = faces(mesh, m); if (!faceOf) return it; T.forEach((t, f) => raster(t, W, H, (x, y, a, b, c) => { const q = deep(f, a, b, c), o = y * W + x; if (q > z[o]) z[o] = q; }, 0)); const own = new Uint8Array(W * H), pick = []; let uvA = 0, seeA = 0;
  T.forEach((t, f) => { // 向きが正面に近く、ほかの物にかくれていない面だけ
    const n = [0, 1, 2].map((r) => m.normals[f * 9 + r] + m.normals[f * 9 + 3 + r] + m.normals[f * 9 + 6 + r]), [a, b, c] = [0, 1, 2].map((e) => [0, 1, 2].map((r) => P[I[f * 3 + e] * 3 + r])), p = b.map((x, i) => x - a[i]), q = c.map((x, i) => x - a[i]), g = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]; if ((g[d] * nr) / (Math.hypot(...g) || 1) < 0.3 || (n[d] * nr) / (Math.hypot(...n) || 1) < 0.2) return;
    let all = 0, bad = 0, hit = 0; const mine = []; raster(t, W, H, (x, y, l, k, j) => { const o = y * W + x; all += 1; if (w[o]) hit += 1; if (own[o] || deep(f, l, k, j) < z[o] - v.at.px * 4) bad += 1; else mine.push(o); }, 0); if (!all || bad > all * 0.04 || hit < all * 0.3) return; mine.forEach((o) => { own[o] = 1; }); const u = mesh.uvs, s = faceOf[f] * 6, A = Math.abs((u[s + 2] - u[s]) * (u[s + 5] - u[s + 1]) - (u[s + 3] - u[s + 1]) * (u[s + 4] - u[s])) / 2, B = Math.abs((t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[1][1] - t[0][1]) * (t[2][0] - t[0][0])) / 2; uvA += A * SIZE * SIZE; seeA += B; pick.push(f); });
  if (pick.length < 2) return it; const now = Math.sqrt(uvA / seeA), full = v.at.k * 1.5; // 目盛り1つあたりの、絵の点の数。full：元の画像より少し細かいところまで
  const busy = new Uint8Array(SIZE * SIZE); for (let f = 0; f < mesh.index.length / 3; f += 1) raster([0, 1, 2].map((e) => [mesh.uvs[f * 6 + e * 2] * SIZE, (1 - mesh.uvs[f * 6 + e * 2 + 1]) * SIZE]), SIZE, SIZE, (x, y) => { busy[y * SIZE + x] = 1; }, 1);
  const sum = new Int32Array((SIZE + 1) ** 2), S1 = SIZE + 1, count = () => { for (let y = 0; y < SIZE; y += 1) for (let x = 0, c = 0; x < SIZE; x += 1) { c += busy[y * SIZE + x]; sum[(y + 1) * S1 + x + 1] = sum[y * S1 + x + 1] + c; } }; const fits = (bw, bh) => { for (let y = 0; y + bh <= SIZE; y += 1) for (let x = 0; x + bw <= SIZE; x += 1) if (sum[(y + bh) * S1 + x + bw] - sum[y * S1 + x + bw] - sum[(y + bh) * S1 + x] + sum[y * S1 + x] === 0) return [x, y]; return null; };
  // つながっている面ごとの島に分けて、大きい順に置く
  const pts = pick.map((f) => T[f]), isle = islands(pick.map((f) => [0, 1, 2].map((e) => I[f * 3 + e]))), B = isle.map((l) => { const q = l.flatMap((i) => pts[i]), a = Math.min(...q.map((p) => p[0])), b = Math.min(...q.map((p) => p[1])); return { l, a, b, w: Math.max(...q.map((p) => p[0])) - a, h: Math.max(...q.map((p) => p[1])) - b }; }).sort((p, q) => q.w * q.h - p.w * p.h);
  count(); let out = it; const least = B.reduce((s, b) => s + b.w * b.h, 0) * 0.04; // 細切れの島は、もとの場所のまま
  for (const b of B.slice(0, 8)) { const q = b.w * b.h < least ? null : place(out, { b, pts, pick, faceOf, now, full, busy, fits }); if (q) { out = q; count(); } }
  return out;
}
const islands = (F) => { const by = new Map(), id = F.map((_, i) => i), root = (i) => { while (id[i] !== i) i = id[i] = id[id[i]]; return i; }; F.forEach((f, i) => { for (let e = 0; e < 3; e += 1) { const a = f[e], b = f[(e + 1) % 3], k = a < b ? `${a},${b}` : `${b},${a}`; if (by.has(k)) id[root(i)] = root(by.get(k)); else by.set(k, i); } }); const g = new Map(); F.forEach((_, i) => { const r = root(i); if (!g.has(r)) g.set(r, []); g.get(r).push(i); }); return [...g.values()]; };
// 見るための形（look）の面が、もとの形のどの面か
function faces(mesh, m) { const n = mesh.index.length / 3, k = m.index.length / 3; if (n === k) return Array.from({ length: n }, (_, i) => i); const out = []; let f = 0; for (let g = 0; g < k; g += 1) { const v = [0, 1, 2].map((e) => (m.from ? m.from[m.index[g * 3 + e]] : m.index[g * 3 + e])); while (f < n && !v.every((q, e) => mesh.index[f * 3 + e] === q)) f += 1; if (f === n) return null; out.push(f); f += 1; } return out; }
function place(it, { b, pts, pick, faceOf, now, full, busy, fits }) {
  const { mesh } = it; let best = null; // いちばん大きい島を、いちばん大きく置ける倍率をさがす
  for (const spin of [0, 1]) { let lo = now * 1.15, hi = full; if (hi <= lo) return null; for (let n = 0; n < 7; n += 1) { const s = n ? (lo + hi) / 2 : hi, W = Math.ceil((spin ? b.h : b.w) * s) + 4, H = Math.ceil((spin ? b.w : b.h) * s) + 4, at = W <= SIZE && H <= SIZE && fits(W, H); if (at) { if (!best || s > best.s) best = { s, at, spin }; if (!n) break; lo = s; } else { hi = s; if (n === 0 && !(Math.ceil((spin ? b.h : b.w) * lo) + 4 <= SIZE && fits(Math.ceil((spin ? b.h : b.w) * lo) + 4, Math.min(SIZE, Math.ceil((spin ? b.w : b.h) * lo) + 4)))) break; } } }
  if (!best) return null; const { s, at, spin } = best, uvs = Float32Array.from(mesh.uvs), image = Uint8ClampedArray.from(it.image), put = ([x, y]) => (spin ? [at[0] + 2 + (b.h - (y - b.b)) * s, at[1] + 2 + (x - b.a) * s] : [at[0] + 2 + (x - b.a) * s, at[1] + 2 + (y - b.b) * s]), done = new Uint8Array(SIZE * SIZE), src = it.image, get = (x, y, e) => src[(clamp(y, 0, SIZE - 1) * SIZE + clamp(x, 0, SIZE - 1)) * 4 + e];
  for (const grow of [0, 2]) for (const i of b.l) { const f = faceOf[pick[i]], q = pts[i].map(put), o = [0, 1, 2].map((e) => [mesh.uvs[f * 6 + e * 2] * SIZE, (1 - mesh.uvs[f * 6 + e * 2 + 1]) * SIZE]); raster(q, SIZE, SIZE, (x, y, l, k, j) => { const p = y * SIZE + x; if (done[p] || (grow && busy[p])) return; done[p] = 1; const u = l * o[0][0] + k * o[1][0] + j * o[2][0] - 0.5, t = l * o[0][1] + k * o[1][1] + j * o[2][1] - 0.5, a = Math.floor(u), c = Math.floor(t), g = u - a, h = t - c; for (let e = 0; e < 3; e += 1) image[p * 4 + e] = (get(a, c, e) * (1 - g) + get(a + 1, c, e) * g) * (1 - h) + (get(a, c + 1, e) * (1 - g) + get(a + 1, c + 1, e) * g) * h; image[p * 4 + 3] = 255; }, grow); q.forEach(([x, y], e) => { uvs[f * 6 + e * 2] = x / SIZE; uvs[f * 6 + e * 2 + 1] = 1 - y / SIZE; }); }
  const r = b.l.map((i) => pts[i].map(put)); for (const q of r) raster(q, SIZE, SIZE, (x, y) => { busy[y * SIZE + x] = 1; }, 1); return { ...it, mesh: { ...mesh, uvs }, image };
}
