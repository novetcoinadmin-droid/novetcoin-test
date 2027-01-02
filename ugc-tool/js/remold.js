// 共有ライブラリなどの「できあがった形」を、画像に合わせて直す（計算だけ。呼び出しは shape-worker.js）
// 部品の並びや面のつながりは変えず、輪郭どうしを重ねて、形の全体をゴムのようになめらかに動かす。それから、画像を表面に写す
//   own = { positions, index, slot, weapon, bi, bw, cls }　身体・足は、腕を広げた姿勢（rest）で渡す
//   lookOwn(own 設定, sl) … 絵と同じ向き（正面が +X・上が +Y・絵の右が -Z）にした形
import { unwrap, raster } from './unwrap.js';
import { cornerNormals } from './normals.js';
import { ShapeError } from './cutout.js';
import { lookBody, lookLeg, tiltOf, gauge, openGaps, peel, openLegs, trim, paint } from './refit.js';
import { settleSkin, settleSkirt } from './wear.js';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), soft = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, TALL = 260, PAD = 30, MAX_SIDE = 19.5, MAX_SUM = 29;
const S0 = 0.95, S1 = 8.56; // 腕を下ろすときの、肩の位置（refit.js の lookBody と同じ）

// ---------- 向き ----------
const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); }, X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1], neg = (v) => v.map((x) => -x);
// [正面, 上, 絵の左] が、元の形のどの向きか
function axesOf({ slot, weapon, turned }) {
  if (slot === 'rhand' || slot === 'lhand') {
    if (weapon === 'Shield') { const f = unit([0.47, 0.883, 0]), u = [0, 0, -1]; return [f, u, [-(u[1] * f[2] - u[2] * f[1]), -(u[2] * f[0] - u[0] * f[2]), -(u[0] * f[1] - u[1] * f[0])]]; }
    if (weapon === 'Bag') return [[0.96926, -0.10203, -0.22387], [-0.16764, 0.39212, -0.90451], [0.18007, 0.91424, 0.36296]].map((v, i) => (turned && i !== 1 ? neg(v) : v));
    if (weapon === 'Glove') return [Z, Y, neg(X)]; const c = Math.SQRT1_2, a = weapon === 'Gun' ? [X, [0, c, c], [0, -c, c]] : [X, Y, Z]; return turned ? [neg(a[0]), a[1], neg(a[2])] : a;
  }
  return slot === 'back' ? [neg(Z), Y, X] : [Z, Y, neg(X)];
}
const spin = (A, M) => { const o = new Float32Array(A.length); for (let i = 0; i < A.length; i += 3) for (let k = 0; k < 3; k += 1) o[i + k] = A[i] * M[k][0] + A[i + 1] * M[k][1] + A[i + 2] * M[k][2]; return o; };
const back = (A, M) => { const o = new Float32Array(A.length); for (let i = 0; i < A.length; i += 3) for (let k = 0; k < 3; k += 1) o[i + k] = A[i] * M[0][k] + A[i + 1] * M[1][k] + A[i + 2] * M[2][k]; return o; };
export const lookOwn = (o, sl = 0) => (o.slot === 'body' ? (m) => lookBody(m, { sl }) : o.slot === 'leg' ? (m) => lookLeg(m, {}) : (m) => { const M = axesOf(o); return { ...m, positions: spin(m.positions, M), normals: spin(m.normals, M) }; });
// 身体だけ：腕を絵の角度に下ろす・戻す
function arms(Q, cls, sl, P = null) { // P：戻すときの、元の形（腕の下ろし具合を決めるため）
  const a = Math.atan(sl), o = Q.slice(); for (let v = 0; v < Q.length / 3; v += 1) { if (!cls[v]) continue; const src = P || Q, s = Math.sign(-src[v * 3 + 2]) || 1, t = soft(Math.abs(src[v * 3 + 2]), S0 - 0.35, S0 + 0.45) * a * (P ? -1 : 1), x = -Q[v * 3 + 2] - s * S0, y = Q[v * 3 + 1] - S1; o[v * 3 + 1] = Math.cos(t) * y - s * Math.sin(t) * x + S1; o[v * 3 + 2] = -(Math.cos(t) * x + s * Math.sin(t) * y + s * S0); } return o;
}

// ---------- 輪郭 ----------
// 絵を、高さ TALL の影にする
function inkOf({ width, height, data }) { const k = height / TALL, W = Math.max(3, Math.round(width / k)), m = new Uint8Array((W + PAD * 2) * (TALL + PAD * 2)), L = W + PAD * 2; for (let y = 0; y < TALL; y += 1) for (let x = 0; x < W; x += 1) { let n = 0; for (const a of [0.25, 0.75]) for (const b of [0.25, 0.75]) n += data[(Math.min(height - 1, Math.floor((y + b) * k)) * width + Math.min(width - 1, Math.floor((x + a) * (width / W)))) * 4 + 3] > 127; m[(y + PAD) * L + x + PAD] = n > 1 ? 1 : 0; } return { W: L, H: TALL + PAD * 2, m, wide: W }; }
function shade(U, I, W, H, use = null) { const m = new Uint8Array(W * H); for (let f = 0; f < I.length; f += 3) { if (use && !use[f / 3]) continue; raster([0, 1, 2].map((e) => [U[I[f + e] * 2], U[I[f + e] * 2 + 1]]), W, H, (x, y) => { m[y * W + x] = 1; }, 0.3); } return m; }
function lap(a, b) { let both = 0, any = 0; for (let i = 0; i < a.length; i += 1) { both += a[i] & b[i]; any += a[i] | b[i]; } return both / (any || 1); }
// 輪郭の点 [x, y, 外への向き x, y]
function rim(m, W, H, step) {
  const out = []; for (let y = 3; y < H - 3; y += 1) for (let x = 3; x < W - 3; x += 1) { const i = y * W + x; if (!m[i] || (m[i - 1] && m[i + 1] && m[i - W] && m[i + W]) || (x * 7 + y * 13) % step) continue; let a = 0, b = 0; for (let j = -3; j <= 3; j += 1) for (let k = -3; k <= 3; k += 1) if (m[i + j * W + k]) { a -= k; b -= j; } const l = Math.hypot(a, b); out.push(l > 1 ? [x + 0.5, y + 0.5, a / l, b / l] : [x + 0.5, y + 0.5, 0, 0]); } return out;
}
const nearest = (p, list) => { let best = null, top = 1e9; for (const q of list) { const turn = p[2] * q[2] + p[3] * q[3], d = ((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2) * (1 + 2.5 * (1 - turn)) + (1 - turn) * 30; if (d < top) { top = d; best = q; } } return best; };
// 裏返った面の割合（しわやとげのもと）
function folds(A, B, I) { let bad = 0, all = 0; const S = (U, f) => { const [a, b, c] = [I[f] * 2, I[f + 1] * 2, I[f + 2] * 2]; return (U[b] - U[a]) * (U[c + 1] - U[a + 1]) - (U[b + 1] - U[a + 1]) * (U[c] - U[a]); }; for (let f = 0; f < I.length; f += 3) { const p = S(A, f), q = S(B, f); all += Math.abs(p); if (p * q < 0) bad += Math.min(Math.abs(p), Math.abs(q)); } return all ? bad / all : 0; }
// 形の影 U を、絵の影 T に重ねる。大きくなめらかな動きから、だんだん細かい動きへ。flat：横にだけ動かす
function melt(U, I, T, use = null, flat = false) {
  const { W, H, m } = T, goal = rim(m, W, H, 3), n = U.length / 2, start = U; let now = U, mask = shade(now, I, W, H, use), best = lap(mask, m);
  for (const [sig, times] of [[60, 4], [34, 5], [20, 6], [12, 6], [7.5, 6]]) for (let t = 0; t < times; t += 1) {
    const mine = rim(mask, W, H, 3), pull = []; if (!mine.length) return { U: now, lap: best };
    for (const p of mine) { const q = nearest(p, goal); if (q) pull.push([p[0], p[1], q[0] - p[0], q[1] - p[1]]); } for (const q of goal) { const p = nearest(q, mine); if (p) pull.push([p[0], p[1], q[0] - p[0], q[1] - p[1]]); }
    const far = Math.max(8, sig * 1.1), k = -0.5 / sig ** 2, move = new Float32Array(n * 2); for (const d of pull) { if (flat) d[3] = 0; const l = Math.hypot(d[2], d[3]); if (l > far) { d[2] *= far / l; d[3] *= far / l; } }
    for (let v = 0; v < n; v += 1) { let w = 0.02, a = 0, b = 0; const x = now[v * 2], y = now[v * 2 + 1]; for (const d of pull) { const r = (d[0] - x) ** 2 + (d[1] - y) ** 2; if (r * k < -9) continue; const g = Math.exp(r * k); w += g; a += d[2] * g; b += d[3] * g; } move[v * 2] = a / w; move[v * 2 + 1] = b / w; }
    let won = false; for (const s of [0.8, 0.35]) { const next = now.map((x, i) => x + move[i] * s), q = shade(next, I, W, H, use), r = lap(q, m); if (r > best + 0.0008 && folds(start, next, I) < 0.035) { now = next; mask = q; best = r; won = true; break; } } if (!won) break;
  }
  return { U: now, lap: best };
}
// 高さごとの左右の端。鍔や石突きのように、高さのずれた部品を合わせる
const ends = (m, W, H) => Array.from({ length: H }, (_, y) => { let a = -1, b = -1; for (let x = 0; x < W; x += 1) if (m[y * W + x]) { if (a < 0) a = x; b = x + 1; } return a < 0 ? null : [a, b]; });
function rows(U, I, T, use) {
  const { W, H, m } = T, A = ends(shade(U, I, W, H, use), W, H), B = ends(m, W, H), N = 130, at = (l, i) => l[Math.round(PAD + (i / N) * (TALL - 1))] || [W / 2, W / 2], a = Array.from({ length: N + 1 }, (_, i) => at(A, i)), b = Array.from({ length: N + 1 }, (_, i) => at(B, i)), C = new Float32Array((N + 1) ** 2).fill(1e9), F = new Int8Array((N + 1) ** 2), L = N + 1, STEP = [[1, 1, 0], [1, 2, 2], [2, 1, 2], [1, 3, 6], [3, 1, 6]];
  C[0] = 0; for (let i = 1; i <= N; i += 1) for (let j = Math.max(1, i - 40); j <= Math.min(N, i + 40); j += 1) { const e = Math.abs(a[i][0] - b[j][0]) + Math.abs(a[i][1] - b[j][1]); STEP.forEach(([p, q, r], s) => { if (i < p || j < q) return; const c = C[(i - p) * L + j - q] + (e * (p + q)) / 2 + r * 0.6; if (c < C[i * L + j]) { C[i * L + j] = c; F[i * L + j] = s; } }); }
  if (C[N * L + N] > 9e8) return null; const path = [[N, N]]; let i = N, j = N; while (i > 0 && j > 0) { const [p, q] = STEP[F[i * L + j]]; i -= p; j -= q; path.push([i, j]); } path.reverse();
  const to = new Float32Array(L); for (let s = 1; s < path.length; s += 1) for (let x = path[s - 1][0]; x <= path[s][0]; x += 1) to[x] = path[s - 1][1] + ((path[s][1] - path[s - 1][1]) * (x - path[s - 1][0])) / (path[s][0] - path[s - 1][0]);
  const calm = to.map((_, x) => { let s = 0, c = 0; for (let q = -2; q <= 2; q += 1) if (x + q >= 0 && x + q <= N) { s += to[x + q]; c += 1; } return s / c; }); calm[0] = 0; calm[N] = N;
  return U.map((v, k) => { if (k % 2 === 0) return v; const t = clamp(((v - PAD) / TALL) * N, 0, N), x = Math.min(N - 1, Math.floor(t)); return PAD + ((calm[x] + (calm[x + 1] - calm[x]) * (t - x)) / N) * TALL; });
}
const boxOf = (Q, I, k, use) => { let a = 1e9, b = -1e9; for (let f = 0; f < I.length; f += 1) if (!use || use[(f / 3) | 0]) { const x = Q[I[f] * 3 + k]; a = Math.min(a, x); b = Math.max(b, x); } return [a, b]; };

// 高さごとに、形の左右の端を絵の端へ合わせる（柄のように細い所は、輪郭を寄せるだけでは太くならないため）
function spread(U, I, T, use) {
  const { W, H, m } = T, A = ends(shade(U, I, W, H, use), W, H), B = ends(m, W, H), F = Array.from({ length: H }, (_, y) => (A[y] && B[y] ? [(A[y][0] + A[y][1]) / 2, (B[y][0] + B[y][1]) / 2, clamp((B[y][1] - B[y][0]) / (A[y][1] - A[y][0]), 0.2, 6)] : null)), mid = (l) => l.sort((a, b) => a - b)[l.length >> 1];
  const S = F.map((_, y) => { const l = []; for (let q = -3; q <= 3; q += 1) if (F[y + q]) l.push(F[y + q]); return l.length ? [0, 1, 2].map((k) => mid(l.map((f) => f[k]))) : null; });
  return U.map((v, k) => { if (k % 2) return v; const y = clamp(Math.floor(U[k + 1]), 0, H - 1), f = S[y]; return f ? f[1] + (v - f[0]) * f[2] : v; });
}
// 面の少ない形は、曲がれるように、長い辺から順に細かくする（見た目は変わらない）
const FINE = 1500;
function refine(own) {
  let { positions, index, bi, bw, cls } = own; if (index.length / 3 > FINE * 0.8) return own; const P = Array.from(positions), I = Array.from(index), B = bi && Array.from(bi), G = bw && Array.from(bw), C = cls && Array.from(cls), key = (a, b) => (a < b ? a * 65536 + b : b * 65536 + a), at = new Map(), add = (f) => { for (let e = 0; e < 3; e += 1) { const k = key(I[f * 3 + e], I[f * 3 + ((e + 1) % 3)]), l = at.get(k); if (l) l.add(f); else at.set(k, new Set([f])); } }, cut = (f) => { for (let e = 0; e < 3; e += 1) at.get(key(I[f * 3 + e], I[f * 3 + ((e + 1) % 3)]))?.delete(f); }, long = (k) => { const a = Math.floor(k / 65536), b = k % 65536; return Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]); };
  for (let f = 0; f < I.length / 3; f += 1) add(f); let list = [...at.keys()].map((k) => [long(k), k]).sort((a, b) => b[0] - a[0]), least = 0.25;
  while (I.length / 3 < FINE && list.length && list[0][0] > least) {
    const more = [], top = list[0][0] * 0.8; for (const [d, k] of list) { if (d < top) { more.push([d, k]); continue; } const fs = [...(at.get(k) || [])]; if (!fs.length || I.length / 3 + fs.length > FINE) continue; const a = Math.floor(k / 65536), b = k % 65536, c = P.length / 3; for (let e = 0; e < 3; e += 1) P.push((P[a * 3 + e] + P[b * 3 + e]) / 2);
      if (B) { const t = new Map(); for (const v of [a, b]) for (let j = 0; j < 4; j += 1) if (G[v * 4 + j]) t.set(B[v * 4 + j], (t.get(B[v * 4 + j]) || 0) + G[v * 4 + j] / 2); const q = [...t].sort((x, y) => y[1] - x[1]).slice(0, 4), s = q.reduce((n, x) => n + x[1], 0) || 1; for (let j = 0; j < 4; j += 1) { B.push(q[j]?.[0] || 0); G.push(q[j] ? q[j][1] / s : 0); } } if (C) C.push(C[a] && C[b] ? C[a] : 0);
      for (const f of fs) { cut(f); const g = I.length / 3, v = [I[f * 3], I[f * 3 + 1], I[f * 3 + 2]]; I.push(...v.map((x) => (x === a ? c : x))); for (let e = 0; e < 3; e += 1) if (v[e] === b) I[f * 3 + e] = c; add(f); add(g); } for (const v of new Set(fs.flatMap((f) => [I[f * 3], I[f * 3 + 1], I[f * 3 + 2]]))) if (v !== c) more.push([long(key(v, c)), key(v, c)]); more.push([long(key(a, c)), key(a, c)], [long(key(b, c)), key(b, c)]); }
    const seen = new Set(); list = more.filter(([, k]) => at.get(k)?.size && !seen.has(k) && seen.add(k)).sort((a, b) => b[0] - a[0]);
  }
  return { ...own, positions: P, index: I, bi: B, bw: G, cls: C };
}

// 身体だけ：重ねる前に、胴の丈と腕の長さの割合を、絵にそろえた形も用意する。測れない絵のときは null
function proportion(P, I, cls, sl, front) {
  let g; try { g = gauge(front); } catch (e) { if (e instanceof ShapeError) return null; throw e; } if (!g.steep || sl < 0.5) return null; const want = (g.axis + (g.dir[1] * (g.len[0] + g.len[1])) / 2) / g.hem; // 絵での、えりから そで先 までと、すそ までの比べ
  let top = -9e9, hem = 9e9, tip = 9e9; const Q = arms(spin(P, [Z, Y, neg(X)]), cls, sl); for (let v = 0; v < P.length / 3; v += 1) { const y = Q[v * 3 + 1]; top = Math.max(top, y); if (cls[v]) tip = Math.min(tip, y); else hem = Math.min(hem, y); }
  const goal = top - (top - tip) / want, k = clamp((S1 - goal) / (S1 - hem), 0.3, 3), out = P.slice(); if (!(k > 0) || Math.abs(k - 1) < 0.05) return null; for (let v = 0; v < P.length / 3; v += 1) if (!cls[v] && P[v * 3 + 1] < S1) out[v * 3 + 1] = S1 - (S1 - P[v * 3 + 1]) * k; return out;
}

// ---------- 直す ----------
const ready = new WeakSet();
function prepare(slot, views) { for (const k of Object.keys(views)) { const v = views[k]; if (!v || ready.has(v)) continue; ready.add(v); if (slot === 'body') { if (k === 'front' || k === 'back') openGaps(v, true); peel(v); } if (slot === 'leg') { openLegs(v); peel(v); trim(v); } } }
// 正面の影どうしを重ねる。いくつかの始め方を試し、いちばん重なったものを使う
function fitFront(Q, I, pic, easy, use) {
  const T = inkOf(pic), [z0, z1] = boxOf(Q, I, 2, use), [y0, y1] = boxOf(Q, I, 1, use), U = new Float32Array((Q.length / 3) * 2); for (let v = 0; v < U.length / 2; v += 1) { U[v * 2] = PAD + ((z1 - Q[v * 3 + 2]) / (z1 - z0)) * T.wide; U[v * 2 + 1] = PAD + ((y1 - Q[v * 3 + 1]) / (y1 - y0)) * TALL; }
  const first = lap(shade(U, I, T.W, T.H, use), T.m), list = [melt(U, I, T, use)]; if (!easy) { const R = rows(U, I, T, use); if (R) { list.push(melt(R, I, T, use), melt(spread(R, I, T, use), I, T, use)); } } const best = list.reduce((a, b) => (b.lap > a.lap + 0.005 ? b : a)); return { ...best, first, T, z: [z0, z1], y: [y0, y1] };
}
export function remold(given, views, say = () => {}) {
  say('shape'); const own = refine(given), { index: I, slot, weapon, cls } = own, wear = slot === 'body' || slot === 'leg', hand = slot === 'rhand' || slot === 'lhand'; prepare(slot, views); const W0 = views.front.width / views.front.height; if (wear && (W0 > 5 || W0 < 0.15)) throw new ShapeError('形がうまく読み取れませんでした。服だけがはっきり写った画像を選んでください。');
  const sl = slot === 'body' ? tiltOf(views.front).sl : 0; let set = { slot, weapon }, M = axesOf(set), Q0 = spin(own.positions, M), Q = sl ? arms(Q0, cls, sl) : Q0;
  let F = fitFront(Q, I, views.front, wear);
  if (slot === 'body') { const P2 = proportion(own.positions, I, cls, sl, views.front), Q2 = P2 && arms(spin(P2, M), cls, sl), G = Q2 && fitFront(Q2, I, views.front, true); if (G && G.lap > F.lap + 0.01) { Q = Q2; G.first = F.first; F = G; } }
  if (hand && weapon !== 'Shield' && weapon !== 'Glove') { const s2 = { ...set, turned: true }, M2 = axesOf(s2), Q2 = spin(own.positions, M2), G = fitFront(Q2, I, views.front, false); if (G.first > F.first + 0.05 && G.lap > F.lap) { set = s2; M = M2; Q0 = Q = Q2; F = G; } } // 表と裏が逆に作られた武器
  const n = Q.length / 3, { U, T } = F;
  // 絵の1点が何cmか。武器は長さ、ほかは見た目の広さを、元の形とそろえる（大きさは、あとで手で直せる）
  const [z0, z1] = F.z, [y0, y1] = F.y, kh = (y1 - y0) / TALL, kw = (z1 - z0) / T.wide; let s = hand && weapon !== 'Shield' ? kh : Math.sqrt(kh * kw); if (slot === 'leg') s = clamp(kw, kh / 1.25, kh * 1.25) === kw ? kh : s;
  // 厚み：横の絵があれば、その輪郭に合わせる。無ければ、元の形の厚みの割合のまま
  const trunk = slot === 'body' ? Uint8Array.from({ length: I.length / 3 }, (_, f) => (cls[I[f * 3]] ? 0 : 1)) : null, [x0, x1] = boxOf(Q, I, 0, trunk), mid = (x0 + x1) / 2, D = new Float32Array(n), swapAt = {}; let side = null, sideLap = null, swap = false;
  if (views.left || views.right) {
    const tryOne = (pic, toward) => { const t = inkOf(pic), V = new Float32Array(n * 2); for (let v = 0; v < n; v += 1) { const q = (Q[v * 3] - x0) / (x1 - x0); V[v * 2] = PAD + (toward > 0 ? q : 1 - q) * t.wide; V[v * 2 + 1] = U[v * 2 + 1]; } const a = melt(V, I, t, trunk, true), b = melt(spread(V, I, t, trunk), I, t, trunk, true); return { ...(b.lap > a.lap + 0.01 ? b : a), t, toward, first: lap(shade(V, I, t.W, t.H, trunk), t.m) }; };
    const pick = (flip) => ['left', 'right'].filter((k) => views[k]).map((k) => tryOne(views[k], (k === 'left') !== flip ? 1 : -1)), a = pick(false), b = pick(true), sum = (l, k) => l.reduce((m, x) => m + x[k], 0) / l.length; swap = sum(b, 'first') > sum(a, 'first') + 0.03 && sum(b, 'lap') > sum(a, 'lap') + 0.01; const use = swap ? b : a; sideLap = sum(use, 'lap'); side = use[0]; swapAt.list = use.length;
    for (let v = 0; v < n; v += 1) { let d = 0; for (const r of use) d += ((r.U[v * 2] - PAD - r.t.wide / 2) * r.toward) / use.length; D[v] = d * s; }
  } else { const g = s / Math.sqrt(kh * kw); for (let v = 0; v < n; v += 1) D[v] = (Q[v * 3] - mid) * g; }
  const N = new Float32Array(Q.length); for (let v = 0; v < n; v += 1) { N[v * 3] = D[v]; N[v * 3 + 1] = -(U[v * 2 + 1] - PAD) * s; N[v * 3 + 2] = -(U[v * 2] - PAD - T.wide / 2) * s; }
  // 置く場所。武器は握る所、背中は体に当たる面、服はえりや腰の高さ、頭は下の端を、元の形とそろえる
  const lo = [0, 1, 2].map((k) => boxOf(N, I, k)), size = lo.map(([a, b]) => b - a), cap = Math.min(1, MAX_SIDE / Math.max(...size), MAX_SUM / (size[0] + size[1] + size[2])); if (cap < 1) for (let i = 0; i < N.length; i += 1) N[i] *= cap;
  const was = [0, 1, 2].map((k) => boxOf(Q, I, k)), is = lo.map((b) => b.map((x) => x * cap)), c = (b) => (b[0] + b[1]) / 2, to = [0, 1, 2].map((k) => c(was[k]) - c(is[k]));
  if (hand && weapon !== 'Shield') { const list = [...Array(n).keys()].map((v) => [Q[v * 3] ** 2 * 0.3 + Q[v * 3 + 1] ** 2 * 3 + Q[v * 3 + 2] ** 2 * 0.3, v]).sort((a, b) => a[0] - b[0]).slice(0, 24); for (let k = 0; k < 3; k += 1) { let q = 0, w = 0; for (const [d, v] of list) { const g = 1 / (d + 0.05); q += (Q[v * 3 + k] - N[v * 3 + k]) * g; w += g; } to[k] = q / w; } }
  else if (wear) to[1] = was[1][1] - is[1][1]; else if (slot === 'head') to[1] = was[1][0] - is[1][0]; if (slot === 'back') to[0] = was[0][0] - is[0][0];
  if (trunk) { const a = boxOf(Q, I, 0, trunk), b = boxOf(N, I, 0, trunk); to[0] = c(a) - c(b); } for (let v = 0; v < n; v += 1) for (let k = 0; k < 3; k += 1) N[v * 3 + k] += to[k];
  const P = back(sl ? arms(N, cls, sl, N) : N, M), pos = Float32Array.from(P), index = Uint32Array.from(I); let skin = {}; if (wear) { const q = slot === 'body' ? settleSkin(pos, index, own.bi, own.bw) : settleSkirt(pos, own.bi, own.bw); skin = { bi: Uint8Array.from(q.bi), bw: Float32Array.from(q.bw), cls: Uint8Array.from(cls), bare: new Uint8Array(n) }; }
  // 絵を写す。重ね合わせた場所の色を、そのまま使う
  say('uv'); const uvs = unwrap(pos, index).uvs, normals = cornerNormals(pos, index, wear ? undefined : 0.6), seenN = cornerNormals(N, index, wear ? undefined : 0.6), rawN = new Float32Array(seenN.length), rawP = new Float32Array(N.length); for (let i = 0; i < seenN.length; i += 3) { rawN[i] = -seenN[i + 2]; rawN[i + 1] = seenN[i + 1]; rawN[i + 2] = seenN[i]; } for (let i = 0; i < N.length; i += 3) { rawP[i] = -N[i + 2]; rawP[i + 1] = N[i + 1]; rawP[i + 2] = N[i]; }
  const uv = new Float32Array(n * 2), sd = side && new Float32Array(n * 2); for (let v = 0; v < n; v += 1) { uv[v * 2] = clamp((U[v * 2] - PAD) / T.wide, 0, 1); uv[v * 2 + 1] = clamp((U[v * 2 + 1] - PAD) / TALL, 0.003, 0.997); if (sd) { sd[v * 2] = clamp((side.U[v * 2] - PAD) / side.t.wide, 0, 1); sd[v * 2 + 1] = uv[v * 2 + 1]; } }
  say('paint'); const image = paint(rawP, index, uvs, rawN, { uv, side: sd, plain: new Uint8Array(n) }, views);
  return { mesh: { positions: pos, index, normals, uvs, ...skin, ...(slot === 'shoulder' ? {} : {}) }, image, notes: [], set, sl, swap, near: { first: F.first, lap: F.lap, side: sideLap }, kept: true };
}
