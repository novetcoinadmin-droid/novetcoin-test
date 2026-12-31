// 画像と見くらべて、囲んだ所だけを直す（計算だけ。画面は check.js、呼び出しは shape-worker.js）
//   it = { mesh, image, views, look(mesh) }　look：絵と同じ向き（正面が +X）にした形。from があれば、元の点の番号
//   mark = { id 向き, poly [[横, 縦]…] 絵の左上が 0・右下が 1, kind 'color' 色や模様 | 'shape' 輪郭 | 'bump' でこぼこ }
import { raster } from './unwrap.js';
import { SEE, score, lay } from './score.js';
import { cornerNormals } from './normals.js';
import { bleed } from './cutout.js';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), SIZE = 512, ease = (t) => { const v = clamp(t, 0, 1); return v * v * (3 - 2 * v); };
export const rateOf = (it) => score(it.look(it.mesh), it.image, it.views, SIZE);

// 囲みの内側か。内側の点は、ふちからの距離（ふちは少しずつ弱くする）
const inside = (P, x, y) => { let on = false; for (let i = 0, j = P.length - 1; i < P.length; j = i, i += 1) { const [a, b] = P[i], [c, d] = P[j]; if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) on = !on; } return on; };
const edge = (P, x, y) => { let m = 9e9; for (let i = 0, j = P.length - 1; i < P.length; j = i, i += 1) { const [a, b] = P[i], [c, d] = P[j], l = (c - a) ** 2 + (d - b) ** 2 || 1e-9, t = clamp(((x - a) * (c - a) + (y - b) * (d - b)) / l, 0, 1); m = Math.min(m, Math.hypot(x - a - t * (c - a), y - b - t * (d - b))); } return m; };
// 見くらべた目盛り（横 W・縦 H の点）での、囲みの強さ。絵の枠の外まで囲んだら、はみ出した分も全部入れる
function area(v, pic, poly) { const { x0, k } = v.at, far = (t) => (t < 0 ? t * 8 : t > 1 ? 1 + (t - 1) * 8 : t), P = poly.map(([x, y]) => [(far(x) * pic.width) / k + x0, (far(y) * pic.height) / k]), w = new Float32Array(v.W * v.H), box = [0, 1].map((c) => [Math.min(...P.map((p) => p[c])), Math.max(...P.map((p) => p[c]))]), soft = clamp(Math.min(box[0][1] - box[0][0], box[1][1] - box[1][0]) * 0.12, 1.5, 6); for (let y = Math.max(0, Math.floor(box[1][0])); y <= Math.min(v.H - 1, box[1][1]); y += 1) for (let x = Math.max(0, Math.floor(box[0][0])); x <= Math.min(v.W - 1, box[0][1]); x += 1) if (inside(P, x + 0.5, y + 0.5)) w[y * v.W + x] = Math.max(0.02, ease(edge(P, x + 0.5, y + 0.5) / soft)); return w; }
const place = (v, id) => { const [, h, sg] = SEE[id], { top, px, mid } = v.at; return (P, i) => [v.W / 2 + ((P[i + h] - mid) * sg) / px, (top - P[i + 1]) / px]; };
const read = (F, W, H, x, y) => { const u = clamp(x - 0.5, 0, W - 1.001), v = clamp(y - 0.5, 0, H - 1.001), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, o = j * W + i; return (F[o] * (1 - a) + F[o + 1] * a) * (1 - b) + (F[o + W] * (1 - a) + F[o + W + 1] * a) * b; };
// 囲みの中で、輪郭がどれだけ重なっているか
const lap = (v, w) => { let both = 0, any = 0; for (let i = 0; i < w.length; i += 1) if (w[i]) { const a = v.want.a[i] >= 0.5, b = v.seen.a[i] > 0; both += a && b; any += a || b; } return any ? both / any : 1; };
const gone = (v, w) => { let miss = 0, all = 0; for (let i = 0; i < w.length; i += 1) if (w[i] && v.want.a[i] >= 0.5) { all += 1; miss += !v.seen.a[i]; } return all ? miss / all : 0; };

// 絵と同じ向きにした形で動かした分（D）を、元の形に戻して足す。向きを変える計算は、少しだけ動かして調べる（腕を下ろした姿などでも同じに扱える）
function move(it, D) {
  const { mesh, look } = it, P = Float32Array.from(mesh.positions), n = P.length / 3, base = look({ ...mesh, positions: P }), E = 0.01, J = [0, 1, 2].map((k) => { const Q = P.slice(); for (let i = k; i < Q.length; i += 3) Q[i] += E; return look({ ...mesh, positions: Q }).positions; }), out = P.slice(), moved = new Uint8Array(n);
  for (let v = 0; v < base.positions.length / 3; v += 1) {
    const d = [D[v * 3], D[v * 3 + 1], D[v * 3 + 2]]; if (Math.hypot(...d) < 1e-6) continue; const o = base.from ? base.from[v] : v, m = [0, 1, 2].map((r) => [0, 1, 2].map((k) => (J[k][v * 3 + r] - base.positions[v * 3 + r]) / E));
    const det = (a) => a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]), q = det(m); if (Math.abs(q) < 0.05) continue;
    for (let k = 0; k < 3; k += 1) out[o * 3 + k] += det(m.map((r, i) => r.map((x, j) => (j === k ? d[i] : x)))) / q; moved[o] = 1;
  }
  const fresh = cornerNormals(out, mesh.index, 0.6), normals = Float32Array.from(mesh.normals); for (let f = 0; f < mesh.index.length; f += 3) if (moved[mesh.index[f]] || moved[mesh.index[f + 1]] || moved[mesh.index[f + 2]]) for (let c = 0; c < 9; c += 1) normals[f * 3 + c] = fresh[f * 3 + c];
  return { ...it, mesh: { ...mesh, positions: out, normals } };
}

// ---------- 色や模様：囲んだ所を、絵の同じ場所の色で塗り直す ----------
// ほかの向きの画像のほうが正面からよく見えている面は、その画像の色のまま残す（側面の色が正面へにじまないように）　most：どこまでゆずるか
const facing = (n, id) => (n[SEE[id][0]] * (id === 'front' || id === 'left' ? 1 : -1));
export function dye(it, rate, mark, most = 0.6) {
  const v = rate.list.find((x) => x.id === mark.id); if (!v) return it; const m = it.look(it.mesh), P = m.positions, I = m.index, pic = it.views[mark.id], w = area(v, pic, mark.poly), at = place(v, mark.id), [d] = SEE[mark.id], near = mark.id === 'front' || mark.id === 'left' ? 1 : -1, { x0, k, px } = v.at, { W, H } = v, M = 2, bend = m.hem?.floor?.[mark.id]; let count = 0; const z = new Float32Array(W * M * H * M).fill(-Infinity);
  const REACH = 24, tex = bleed(pic, 1, 40), ink = new Uint32Array((pic.width + 1) * (pic.height + 1)), w1 = pic.width + 1; for (let y = 0; y < pic.height; y += 1) for (let x = 0, c = 0; x < pic.width; x += 1) { c += pic.data[(y * pic.width + x) * 4 + 3] > 127; ink[(y + 1) * w1 + x + 1] = ink[y * w1 + x + 1] + c; }
  const inked = (x, y) => { const a = Math.max(0, x - REACH), b = Math.min(pic.width, x + REACH + 1), c = Math.max(0, y - REACH), e = Math.min(pic.height, y + REACH + 1); return ink[e * w1 + b] - ink[c * w1 + b] - ink[e * w1 + a] + ink[c * w1 + a] > 0; };
  const image = Uint8ClampedArray.from(it.image), done = new Uint8Array(SIZE * SIZE), others = Object.keys(it.views).filter((q) => q !== mark.id && SEE[q]), T = (f, e) => at(P, I[f + e] * 3);
  for (let f = 0; f < I.length; f += 3) raster([0, 1, 2].map((e) => T(f, e).map((n) => n * M)), W * M, H * M, (x, y, a, b, c) => { const o = y * W * M + x, q = (a * P[I[f] * 3 + d] + b * P[I[f + 1] * 3 + d] + c * P[I[f + 2] * 3 + d]) * near; if (q > z[o]) z[o] = q; }, 0);
  for (const grow of [0, 1]) for (let f = 0; f < I.length; f += 3) {
    const q = [0, 1, 2].map((e) => T(f, e)), flat = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]); if (Math.abs(flat) < 1e-6) continue; const g = f * 2;
    raster([0, 1, 2].map((e) => [m.uvs[g + e * 2] * SIZE, (1 - m.uvs[g + e * 2 + 1]) * SIZE]), SIZE, SIZE, (x, y, a, b, c) => {
      const o = y * SIZE + x; if (done[o]) return; const n = [0, 1, 2].map((r) => a * m.normals[f * 3 + r] + b * m.normals[f * 3 + 3 + r] + c * m.normals[f * 3 + 6 + r]), turn = ease(((n[d] * near) / (Math.hypot(...n) || 1) - 0.08) / 0.2); if (!turn) return; const own = facing(n, mark.id), rival = Math.max(0, ...others.map((q) => facing(n, q))) * most, mine = rival ? ease((own / rival - 1) / 0.4 + 0.5) : 1; if (!mine) return; // その向きから見えない面は、そのまま
      const sx = a * q[0][0] + b * q[1][0] + c * q[2][0], sy = a * q[0][1] + b * q[1][1] + c * q[2][1]; if (sx < 0 || sy < 0 || sx >= W || sy >= H) return; const s = w[Math.floor(sy) * W + Math.floor(sx)] * turn * mine; if (!s) return;
      const deep = (a * P[I[f] * 3 + d] + b * P[I[f + 1] * 3 + d] + c * P[I[f + 2] * 3 + d]) * near; if (deep < z[Math.floor(sy * M) * W * M + Math.floor(sx * M)] - px * 4) return; // 手前の物にかくれている所
      const X = clamp((sx - x0) * k - 0.5, 0, pic.width - 1.001), Y = clamp((bend ? lay(bend, ((sx - x0) * k) / pic.width, (sy * k) / pic.height) * pic.height : sy * k) - 0.5, 0, pic.height - 1.001), i = Math.floor(X), j = Math.floor(Y), u = X - i, t = Y - j; if (!inked(i, j)) return; done[o] = 1; count += 1; // 画像に絵が無い所の色は拾わない
      for (let e = 0; e < 3; e += 1) { const p = (dx, dy) => tex.data[((j + dy) * pic.width + i + dx) * 4 + e], col = (p(0, 0) * (1 - u) + p(1, 0) * u) * (1 - t) + (p(0, 1) * (1 - u) + p(1, 1) * u) * t; image[o * 4 + e] = it.image[o * 4 + e] * (1 - s) + col * s; }
    }, grow);
  }
  return { ...it, image, count };
}

// ---------- 輪郭：囲んだ所の輪郭を、絵の輪郭へ寄せる ----------
// 1列ずつ、形の輪郭の切れ目を絵の切れ目へ動かす。囲みのふちは動かさず、間は同じ割合でのばす　tall：縦の列（先の長さなど）
// となり合う点が、ばらばらに動かないようにする（ばらばらだと、ふちがギザギザになる）。囲みの外の点は動かさない
function calm(D, { positions: P, index: I }, w, put, W, H) {
  const n = P.length / 3, near = Array.from({ length: n }, () => new Set()), held = new Uint8Array(n); for (let f = 0; f < I.length; f += 3) for (let e = 0; e < 3; e += 1) { near[I[f + e]].add(I[f + ((e + 1) % 3)]); near[I[f + e]].add(I[f + ((e + 2) % 3)]); }
  for (let i = 0; i < n; i += 1) { const [x, y] = put(P, i * 3); held[i] = !(D[i * 3] || D[i * 3 + 1] || D[i * 3 + 2]) && !(x >= 0 && y >= 0 && x < W && y < H && w[Math.floor(y) * W + Math.floor(x)]) ? 1 : 0; }
  let A = D; for (let t = 0; t < 3; t += 1) { const B = A.slice(); for (let i = 0; i < n; i += 1) { if (held[i] || !near[i].size) continue; for (let k = 0; k < 3; k += 1) { let q = 0; for (const j of near[i]) q += A[j * 3 + k]; B[i * 3 + k] = A[i * 3 + k] * 0.5 + (q / near[i].size) * 0.5; } } A = B; } return A;
}
function pull(it, v, id, w, tall) {
  const { W, H } = v, n = tall ? W : H, l = tall ? H : W, at = (i, j) => (tall ? j * W + i : i * W + j), F = new Float32Array(W * H), on = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) {
    let a = -1, b = -1; for (let j = 0; j < l; j += 1) if (w[at(i, j)]) { if (a < 0) a = j; b = j + 1; } if (b - a < 4) continue;
    // 形のかたまりと、絵のかたまりを、重なりで組にする。相手がはっきりしない列は動かさない（刃を、となりの鍔の先まで引っぱらないように）
    const runs = (g) => { const o = []; let p = 0; for (let j = a; j < b; j += 1) { const q = g(at(i, j)); if (q && !p) o.push([j, b]); if (!q && p) o.at(-1)[1] = j; p = q; } return o; }, S = runs((o) => v.seen.a[o] > 0), G = runs((o) => v.want.a[o] >= 0.5), same = S.length === G.length, pairs = [];
    S.forEach((s, e) => { const like = (g) => (Math.min(s[1], g[1]) - Math.max(s[0], g[0])) / (Math.max(s[1], g[1]) - Math.min(s[0], g[0])), g = same ? G[e] : G.reduce((m, q) => (!m || like(q) > like(m) ? q : m), null); if (!g || (!same && like(g) < 0.5) || (s[0] === a) !== (g[0] === a) || (s[1] === b) !== (g[1] === b)) return; if (s[0] > a) pairs.push([s[0], g[0]]); if (s[1] < b) pairs.push([s[1], g[1]]); });
    if (pairs.some((p, e) => e && (p[0] <= pairs[e - 1][0] || p[1] <= pairs[e - 1][1]))) continue;
    if (!pairs.length) continue; on[i] = 1; const pts = [[a, a], ...pairs, [b, b]]; let e = 0; for (let j = a; j < b; j += 1) { while (e < pts.length - 2 && j + 0.5 >= pts[e + 1][0]) e += 1; const [p, q] = [pts[e], pts[e + 1]], t = clamp((j + 0.5 - p[0]) / (q[0] - p[0] || 1), 0, 1); F[at(i, j)] = p[1] - p[0] + (q[1] - q[0] - p[1] + p[0]) * t; }
  }
  // となりの列となじませる。まず、まわりとかけ離れた列（頭と柄の境目など）を真ん中の値で消し、それから平均する
  const near = (A, R, pick) => { const o = new Float32Array(W * H), q = []; for (let i = 0; i < n; i += 1) for (let j = 0; j < l; j += 1) { if (!w[at(i, j)]) continue; q.length = 0; for (let r = -R; r <= R; r += 1) if (i + r >= 0 && i + r < n && on[i + r] && w[at(i + r, j)]) q.push(A[at(i + r, j)]); if (q.length) o[at(i, j)] = pick(q); } return o; };
  const G = near(near(F, 5, (q) => { q.sort((x, y) => x - y); return q[q.length >> 1]; }), 2, (q) => q.reduce((x, y) => x + y, 0) / q.length);
  // 輪郭の点は、囲みの外へわずかに出ていることがあるので、1点だけ外へ広げておく
  const wide = G.slice(); for (let y = 1; y < H - 1; y += 1) for (let x = 1; x < W - 1; x += 1) if (!w[y * W + x]) { let m = 0; for (const o of [1, -1, W, -W]) if (Math.abs(G[y * W + x + o]) > Math.abs(m)) m = G[y * W + x + o]; wide[y * W + x] = m; }
  const m = it.look(it.mesh), P = m.positions, D = new Float32Array(P.length), put = place(v, id), [, h, sg] = SEE[id], { px } = v.at; for (let i = 0; i < P.length; i += 3) { const [x, y] = put(P, i); if (x < 0 || y < 0 || x >= W || y >= H) continue; const s = read(wide, W, H, x, y); if (tall) D[i + 1] = -s * px; else D[i + h] = s * px * sg; }
  return move(it, calm(D, m, w, put, W, H));
}
// 位置合わせはそのままで、動かしたあとの輪郭だけを写し直す（位置合わせからやり直すと、何秒もかかる）
function redraw(it, v, id) { const { positions: P, index: I } = it.look(it.mesh), put = place(v, id), a = new Uint8Array(v.W * v.H); for (let f = 0; f < I.length; f += 3) raster([0, 1, 2].map((e) => put(P, I[f + e] * 3)), v.W, v.H, (x, y) => { a[y * v.W + x] = 1; }, 0); return { ...v, seen: { ...v.seen, a } }; }
// 動かしたせいで裏返った面の割合（多いと、しわやとげになる）
function folds(a, b, id) { const [, h] = SEE[id], P = a.look(a.mesh), Q = b.look(b.mesh).positions, I = P.index, S = (R, f) => { const [x, y, z] = [I[f] * 3, I[f + 1] * 3, I[f + 2] * 3]; return (R[y + h] - R[x + h]) * (R[z + 1] - R[x + 1]) - (R[y + 1] - R[x + 1]) * (R[z + h] - R[x + h]); }; let bad = 0, all = 0; for (let f = 0; f < I.length; f += 3) { const p = S(P.positions, f), q = S(Q, f); if (Math.abs(p - q) < 1e-6) continue; all += Math.abs(p); if (p * q < 0) bad += Math.min(Math.abs(p), Math.abs(q)); } return all ? bad / all : 0; }
// 囲みのふちが装備を横切る所では、動かした分を少しずつ弱めて、外側となめらかにつなぐ（段差にならないように）
function melt(a, b, v0, v1, id, w) {
  const { W, H } = v0, d = new Float32Array(W * H).fill(1e6), solid = (o) => v0.seen.a[o] || v1.seen.a[o]; let x0 = W, x1 = 0, y0 = H, y1 = 0; for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { const o = y * W + x; if (!w[o]) { if (solid(o)) d[o] = 0; } else { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
  const step = (o, q, c) => { if (d[q] + c < d[o]) d[o] = d[q] + c; }; for (let y = 1; y < H; y += 1) for (let x = 1; x < W - 1; x += 1) { const o = y * W + x; step(o, o - 1, 1); step(o, o - W, 1); step(o, o - W - 1, 1.41); step(o, o - W + 1, 1.41); } for (let y = H - 2; y >= 0; y -= 1) for (let x = W - 2; x > 0; x -= 1) { const o = y * W + x; step(o, o + 1, 1); step(o, o + W, 1); step(o, o + W + 1, 1.41); step(o, o + W - 1, 1.41); }
  const soft = Math.max(4, Math.min(x1 - x0, y1 - y0) * 0.3), m = a.look(a.mesh), put = place(v0, id), P = a.mesh.positions, Q = b.mesh.positions, out = Float32Array.from(P); for (let i = 0; i < m.positions.length / 3; i += 1) { const o = (m.from ? m.from[i] : i) * 3, [x, y] = put(m.positions, i * 3), f = ease(d[clamp(Math.floor(y), 0, H - 1) * W + clamp(Math.floor(x), 0, W - 1)] / soft); for (let k = 0; k < 3; k += 1) out[o + k] = P[o + k] + (Q[o + k] - P[o + k]) * f; }
  const fresh = cornerNormals(out, a.mesh.index, 0.6), normals = Float32Array.from(a.mesh.normals), I = a.mesh.index, far = (i) => Math.abs(out[i * 3] - P[i * 3]) + Math.abs(out[i * 3 + 1] - P[i * 3 + 1]) + Math.abs(out[i * 3 + 2] - P[i * 3 + 2]) > 1e-5; for (let f = 0; f < I.length; f += 3) if (far(I[f]) || far(I[f + 1]) || far(I[f + 2])) for (let c = 0; c < 9; c += 1) normals[f * 3 + c] = fresh[f * 3 + c]; return { ...b, mesh: { ...b.mesh, positions: out, normals } };
}
function outline(it, rate, mark) {
  const { id } = mark, first = redraw(it, rate.list.find((x) => x.id === id), id), w = area(first, it.views[id], mark.poly), from = lap(first, w); let best = it, top = from, v = first;
  for (let n = 0; n < 5; n += 1) { let won = false; for (const tall of [false, true]) { const q = pull(best, v, id, w, tall), r = redraw(q, v, id), s = lap(r, w); if (s > top + 0.004 && folds(best, q, id) < 0.03) { best = q; top = s; v = r; won = true; } } if (!won) break; }
  if (best !== it) { best = melt(it, best, first, v, id, w); v = redraw(best, v, id); top = lap(v, w); }
  return { it: best, from, to: top, miss: gone(v, w) };
}

// ---------- でこぼこ：囲んだ所の、手前と奥のでこぼこをならす（輪郭は変えない） ----------
function flatten(it, rate, mark) {
  const v = rate.list.find((x) => x.id === mark.id), m = it.look(it.mesh), P = m.positions, I = m.index, n = P.length / 3, w = area(v, it.views[mark.id], mark.poly), put = place(v, mark.id), [d] = SEE[mark.id], near = mark.id === 'front' || mark.id === 'left' ? 1 : -1, next = Array.from({ length: n }, () => new Set()), N = new Float32Array(P.length);
  for (let f = 0; f < I.length; f += 1) { const a = I[f], g = f - (f % 3); for (let e = 0; e < 3; e += 1) if (I[g + e] !== a) next[a].add(I[g + e]); for (let c = 0; c < 3; c += 1) N[a * 3 + c] += m.normals[f * 3 + c]; }
  const s = Float32Array.from({ length: n }, (_, i) => { const [x, y] = put(P, i * 3); if (x < 0 || y < 0 || x >= v.W || y >= v.H) return 0; return w[Math.floor(y) * v.W + Math.floor(x)] * ease(((N[i * 3 + d] * near) / (Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1) - 0.1) / 0.3); });
  let z = Float32Array.from({ length: n }, (_, i) => P[i * 3 + d]); const was = z.slice(); for (let r = 0; r < 16; r += 1) for (const t of [0.6, -0.5]) z = z.map((q, i) => { if (!s[i] || !next[i].size) return q; let a = 0, c = 0; for (const j of next[i]) { const g = 1 / (Math.hypot(P[j * 3] - P[i * 3], P[j * 3 + 1] - P[i * 3 + 1], P[j * 3 + 2] - P[i * 3 + 2]) + 0.02); a += z[j] * g; c += g; } return q + (a / c - q) * t * s[i]; });
  const D = new Float32Array(P.length); let sum = 0, c = 0; for (let i = 0; i < n; i += 1) if (s[i]) { D[i * 3 + d] = z[i] - was[i]; sum += Math.abs(z[i] - was[i]); c += 1; } return { it: move(it, D), moved: c ? sum / c : 0, count: c };
}

// 囲んだ所を直す。返り値 { it, rate, say 利用者に見せる文, ok 直せたか, kind 直したやり方 }
export function touch(it, rate, mark) {
  if (mark.kind === 'auto') { const a = touch(it, rate, { ...mark, kind: 'shape' }); if (a.ok && a.gain >= 0.04) return a; const b = touch(it, rate, { ...mark, kind: 'color' }); return b.ok && a.lack ? { ...b, say: `${b.say}${a.lack}` } : b; } // おまかせ：輪郭を寄せてから色。輪郭がもうだいたい合っていれば、色だけ（わずかな伸びのために、形をいじらない）
  const v = rate.list.find((x) => x.id === mark.id); if (!v) return { it, rate, ok: false, say: 'この向きの画像が無いので、直せません。' };
  const w = area(v, it.views[mark.id], mark.poly); let hit = 0; for (let i = 0; i < w.length; i += 1) if (w[i] && (v.seen.a[i] || v.want.a[i] >= 0.5)) hit += 1; if (hit < 12) return { it, rate, ok: false, say: '囲んだ所に、装備がありません。もう少し大きく囲んでください。' };
  if (mark.kind === 'bump') { const r = flatten(it, rate, mark); if (!r.count || r.moved < 1e-4) return { it, rate, ok: false, say: 'ここは、もうなめらかです。' }; return { it: r.it, rate: rateOf(r.it), ok: true, kind: 'bump', say: 'でこぼこをならしました。' }; }
  if (mark.kind === 'color') { const q = dye(it, rate, mark); if (q.count < 20) return { it, rate, ok: false, say: 'ここは、ほかの向きの画像の色を使っている所です。向きを変えて囲んでください。' }; return { it: q, rate: score(it.look(q.mesh), q.image, q.views, SIZE, rate), ok: true, kind: 'color', say: '囲んだ所を、画像の色で塗り直しました。' }; }
  const r = outline(it, rate, mark), pc = (t) => `${Math.round(t * 100)}%`, lack = r.miss > 0.15 ? '足りない飾りは、輪郭を動かすだけでは作れません。「アクセサリー」の「画像から小物を作る」で足せます。' : '';
  if (r.to < r.from + (r.from > 0.96 ? 0.012 : 0.004)) return { it, rate, ok: false, say: r.from > 0.96 ? 'ここの輪郭は、もう画像とほぼ同じです。' : `ここの輪郭は、これ以上近づけられませんでした。${lack}`, lack };
  const now = rateOf(r.it), q = dye(r.it, now, mark, 1); return { it: q, rate: score(it.look(q.mesh), q.image, q.views, SIZE, now), ok: true, kind: 'shape', gain: r.to - r.from, say: `囲んだ所の輪郭を、画像に寄せました（重なり ${pc(r.from)} → ${pc(r.to)}）。${lack}` };
}

// 見くらべる画面に出す、絵と同じ向き・同じ大きさの姿　{ 向き: { width, height, data, pic } }　まわりに EDGE の余白
export const EDGE = 0.06;
export function shots(it, rate, tall = 760) {
  const m = it.look(it.mesh), P = m.positions, I = m.index, out = {};
  for (const v of rate.list) {
    const pic = it.views[v.id], s = tall / Math.max(pic.width, pic.height), e = EDGE * Math.max(pic.width, pic.height), W = Math.round((pic.width + e * 2) * s), H = Math.round((pic.height + e * 2) * s), data = new Uint8ClampedArray(W * H * 4), z = new Float32Array(W * H).fill(-Infinity), put = place(v, v.id), [d, h, sg] = SEE[v.id], near = v.id === 'front' || v.id === 'left' ? 1 : -1, { x0, k } = v.at;
    for (let f = 0; f < I.length; f += 3) raster([0, 1, 2].map((c) => { const [x, y] = put(P, I[f + c] * 3); return [((x - x0) * k + e) * s, (y * k + e) * s]; }), W, H, (x, y, a, b, c) => {
      const o = y * W + x, q = (a * P[I[f] * 3 + d] + b * P[I[f + 1] * 3 + d] + c * P[I[f + 2] * 3 + d]) * near; if (q <= z[o]) return; z[o] = q; const g = f * 2, X = clamp(Math.floor((a * m.uvs[g] + b * m.uvs[g + 2] + c * m.uvs[g + 4]) * SIZE), 0, SIZE - 1), Y = clamp(Math.floor((1 - (a * m.uvs[g + 1] + b * m.uvs[g + 3] + c * m.uvs[g + 5])) * SIZE), 0, SIZE - 1), n = [0, 1, 2].map((r) => a * m.normals[f * 3 + r] + b * m.normals[f * 3 + 3 + r] + c * m.normals[f * 3 + 6 + r]), l = Math.hypot(...n) || 1, lit = 0.62 + 0.42 * clamp((n[d] * near * 0.75 + n[1] * 0.45 - n[h] * sg * 0.35) / l, 0, 1); // 左上からの光
      for (let r = 0; r < 3; r += 1) data[o * 4 + r] = it.image[(Y * SIZE + X) * 4 + r] * lit; data[o * 4 + 3] = 255;
    }, 0);
    out[v.id] = { width: W, height: H, data, pic: { width: pic.width, height: pic.height, data: pic.data.slice() } };
  }
  return out;
}
