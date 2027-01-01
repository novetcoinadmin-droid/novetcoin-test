// 読み込んだ服（身体・足）を、公式の骨組みの「腕を横に広げた姿勢」に置き直し、骨の割り当てと下地を付ける
// 普通の人の体つきの服が多いので、胴・腕・脚を別々の倍率で、元素騎士の体つきに合わせる
import { underParts, buildParts, weights as W } from './wear.js';

export const FIT_VERSION = 4; // 合わせ方を変えたら増やす。前の合わせ方の服は、開いたときに作り直す
export const FIT = { w: 1, h: 1, d: 1, y: 0, z: 0, ang: 0, len: 1, fat: 1, gap: 0, turn: 0, kind: '' }; // 自動で合わせた所からの、手での直し
const { soft, pack, names } = W, mix = (a, b, t) => a + (b - a) * t, clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
const ROWS = 120, COLS = 121, SHOULDER = [0.9456, 8.5607, -0.19], TIP = 5.15;

// 正面から見た影。1段ごとに、まん中とつながっている幅などを調べる
function shadow(P, I) {
  let y0 = Infinity, y1 = -Infinity, X = 0; for (let i = 0; i < P.length; i += 3) { y0 = Math.min(y0, P[i + 1]); y1 = Math.max(y1, P[i + 1]); X = Math.max(X, Math.abs(P[i])); }
  const H = y1 - y0, on = new Uint8Array(ROWS * COLS), gx = (x) => ((x / X + 1) / 2) * (COLS - 1), gy = (y) => ((y - y0) / H) * (ROWS - 1), mark = (x, y) => { on[clamp(Math.round(y), 0, ROWS - 1) * COLS + clamp(Math.round(x), 0, COLS - 1)] = 1; };
  for (let f = 0; f < I.length; f += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => [gx(P[I[f + k] * 3]), gy(P[I[f + k] * 3 + 1])]), n = Math.ceil(Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(a[0] - c[0], a[1] - c[1]), Math.hypot(b[0] - c[0], b[1] - c[1])) * 1.5) + 1;
    for (let i = 0; i <= n; i += 1) for (let j = 0; j <= n - i; j += 1) { const u = i / n, v = j / n; mark(a[0] + (b[0] - a[0]) * u + (c[0] - a[0]) * v, a[1] + (b[1] - a[1]) * u + (c[1] - a[1]) * v); }
  }
  const M = (COLS - 1) / 2, rows = Array.from({ length: ROWS }, (_, r) => {
    const o = r * COLS; let near = -1; for (let k = 0; k <= 3 && near < 0; k += 1) { if (on[o + M + k]) near = M + k; else if (on[o + M - k]) near = M - k; }
    let l = near, h = near, all = 0; if (near >= 0) { while (l > 0 && on[o + l - 1]) l -= 1; while (h < COLS - 1 && on[o + h + 1]) h += 1; } for (let k = 0; k < COLS; k += 1) all += on[o + k];
    const u = (2 * X) / (COLS - 1); return { l: (l - M) * u, r: (h - M) * u, half: near < 0 ? 0 : ((h - l + 1) * u) / 2, all: (all * u) / 2, hit: near >= 0 };
  });
  return { y0, y1, H, X, rows, row: (y) => rows[clamp(Math.round(gy(y)), 0, ROWS - 1)], yOf: (r) => y0 + (r / (ROWS - 1)) * H };
}
const median = (l) => { const s = [...l].sort((a, b) => a - b); return s[s.length >> 1] ?? 0; };
// 向きを90度ずつ回し、左右のまん中を x=0 にする
function ready(raw, turn) {
  const P = Float64Array.from(raw.positions), q = ((turn % 4) + 4) % 4; for (let i = 0; i < P.length; i += 3) for (let k = 0; k < q; k += 1) [P[i], P[i + 2]] = [P[i + 2], -P[i]];
  for (const k of [0, 2]) { let a = Infinity, b = -Infinity; for (let i = k; i < P.length; i += 3) { a = Math.min(a, P[i]); b = Math.max(b, P[i]); } for (let i = k; i < P.length; i += 3) P[i] -= (a + b) / 2; }
  return P;
}
function links(n, I) { const near = Array.from({ length: n }, () => new Set()); for (let f = 0; f < I.length; f += 3) for (let k = 0; k < 3; k += 1) { const a = I[f + k], b = I[f + ((k + 1) % 3)]; near[a].add(b); near[b].add(a); } return near.map((s) => [...s]); }
// 胴の奥行きのまん中
const depth = (P, test) => { const z = []; for (let i = 0; i < P.length; i += 3) if (test(P[i], P[i + 1], P[i + 2])) z.push(P[i + 2]); z.sort((a, b) => a - b); const a = z[Math.floor(z.length * 0.06)] ?? 0, b = z[Math.floor(z.length * 0.94)] ?? 0; return { mid: (a + b) / 2, half: (b - a) / 2 }; };

// 手足は、少し曲がったり、ずれたりしている。長さの向きに区切って、それぞれのまん中を調べ、骨の上へまっすぐ寄せるための関数を返す
// list：[長さの向きの位置, 横1, 横2]
function centers(list, a, b, N = 9) {
  const at = Array.from({ length: N }, (_, i) => { const x = a + ((i + 0.5) / N) * (b - a), w = ((b - a) / N) * 0.8, l = list.filter((p) => Math.abs(p[0] - x) < w); if (l.length < 6) return null; return [1, 2].map((k) => { const v = l.map((p) => p[k]).sort((x, y) => x - y); return (v[Math.floor(v.length * 0.12)] + v[Math.ceil(v.length * 0.88) - 1]) / 2; }); });
  if (!at.some(Boolean)) return () => [0, 0]; const full = at.map((v, i) => { if (v) return v; let k = 1; while (!at[i - k] && !at[i + k]) k += 1; return at[i - k] || at[i + k]; });
  const even = full.map((v, i) => [0, 1].map((k) => (full[Math.max(0, i - 1)][k] + v[k] * 2 + full[Math.min(N - 1, i + 1)][k]) / 4));
  return (x) => { const u = clamp(((x - a) / (b - a)) * N - 0.5, 0, N - 1), i = Math.min(N - 2, Math.floor(u)), t = u - i; return [0, 1].map((k) => mix(even[i][k], even[i + 1][k], t)); };
}
// 基礎モデルの体の線（男女の大きいほう）：[高さ, 前, 後ろ, 横幅の半分]
const LINE = [[9.6, 0.36, -0.98, 0.74], [9.3, 0.4, -1, 0.8], [9, 0.55, -1.02, 1.1], [8.4, 0.98, -1.02, 1.28], [8, 1.1, -0.98, 1.22], [7.5, 1.06, -0.9, 1.16], [7.2, 1.05, -0.77, 1.14], [6.9, 1.03, -0.75, 1.08], [6.6, 1.1, -1.06, 1.08], [6.3, 1.18, -1.42, 1.2], [6, 1.27, -1.54, 1.42], [5.7, 1.39, -1.54, 1.54], [5.4, 1.38, -1.45, 1.66], [4.8, 1.47, -1.5, 1.93], [4.2, 1.57, -1.55, 2]], WAIST = 6.8;
const lineAt = (y) => { const i = clamp(LINE.findIndex((l) => l[0] <= y), 1, LINE.length - 1) || LINE.length - 1, A = LINE[i - 1], B = LINE[y < LINE.at(-1)[0] ? LINE.length - 1 : i], t = A === B ? 0 : clamp((A[0] - y) / (A[0] - B[0]), 0, 1); return [1, 2, 3].map((k) => mix(A[k], B[k], t)); };
const part = (l, t) => { const s = [...l].sort((a, b) => a - b); return s[clamp(Math.round(t * (s.length - 1)), 0, s.length - 1)]; };
// 胴を、高さごとに体の線へ沿わせる。すそや飾りの広がりは、loose の割合だけ残す。q：点、on：胴かどうか（0〜1）
function conform(q, on, I, gap, loose, o) {
  const pts = []; for (let f = 0; f < I.length; f += 3) { const t = [I[f], I[f + 1], I[f + 2]]; if (t.every((v) => on[v] > 0.7)) for (const [a, b, c] of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.34, 0.33, 0.33], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5]]) pts.push([0, 1, 2].map((k) => a * q[t[0]][k] + b * q[t[1]][k] + c * q[t[2]][k])); }
  if (pts.length < 40) return; const lo = Math.min(...pts.map((p) => p[1])), hi = Math.max(...pts.map((p) => p[1])), N = Math.max(3, Math.round((hi - lo) / 0.3) + 1), step = (hi - lo) / (N - 1);
  const raw = Array.from({ length: N }, (_, i) => { const l = pts.filter((p) => Math.abs(p[1] - lo - i * step) < 0.24); if (l.length < 12) return null; const w = part(l.map((p) => Math.abs(p[0])), 0.88), z = l.filter((p) => Math.abs(p[0]) < w * 0.55).map((p) => p[2]); return z.length < 8 ? null : [part(z, 0.86), part(z, 0.12), Math.max(w, 0.05)]; });
  if (!raw.some(Boolean)) return; const full = raw.map((v, i) => { if (v) return v; let k = 1; while (!raw[i - k] && !raw[i + k]) k += 1; return raw[i - k] || raw[i + k]; }), even = full.map((v, i) => v.map((x, k) => (full[Math.max(0, i - 1)][k] + x * 2 + full[Math.min(N - 1, i + 1)][k]) / 4));
  const own = (y) => { const u = clamp((y - lo) / step, 0, N - 1), i = Math.min(N - 2, Math.floor(u)); return [0, 1, 2].map((k) => mix(even[i][k], even[i + 1][k], u - i)); };
  const W = lineAt(WAIST), G = own(WAIST), sx = W[2] / G[2], sz = (W[0] - W[1]) / Math.max(0.1, G[0] - G[1]); // くびれどうしを合わせたときの倍率
  q.forEach((p, v) => {
    if (!(on[v] > 0)) return; const B = lineAt(p[1]), g = own(p[1]), mid = (B[0] + B[1]) / 2, half = (B[0] - B[1]) / 2, gm = (g[0] + g[1]) / 2, gh = Math.max(0.05, (g[0] - g[1]) / 2), w = B[2] + gap + Math.max(0, g[2] * sx - B[2]) * loose, d = half + gap + Math.max(0, gh * sz - half) * loose, ax = Math.abs(p[0]), az = Math.abs(p[2] - gm);
    let x = Math.sign(p[0]) * (ax <= g[2] ? (ax / g[2]) * w : w + (ax - g[2]) * sx * 0.8) * o.w, z = Math.sign(p[2] - gm) * (az <= gh ? (az / gh) * d : d + (az - gh) * sz * 0.8) * o.d; // 体より細くはしない
    const m = gap * (0.5 + 1.6 * soft(-p[1], -6.3, -5.4)), r = (Math.abs(x / (B[2] + m)) ** 2.5 + Math.abs(z / (half + m)) ** 2.5) ** 0.4, k = r > 0.3 && r < 1 ? (1 + 0.06 * r) / r : 1; x *= k; z = mid + z * k; p[0] = mix(p[0], x, on[v]); p[2] = mix(p[2], z, on[v]);
  });
}

function fitBody(P, J0, o) {
  let I = J0;
  const S = shadow(P, I), n = P.length / 3, near = links(n, I);
  // くびれ：胴の、下の先を除いた所で、いちばん細い所。くびれの無い服は、幅から決める
  const trunk = S.rows.filter((x) => x.hit).map((x) => x.half), usual = median(trunk), foot = Math.max(0, S.rows.findIndex((x) => x.hit && x.half > usual * 0.3));
  let wr = 0, half = Infinity; for (let r = Math.floor(foot + (ROWS - foot) * 0.28); r < ROWS * 0.8; r += 1) { const m = median(S.rows.slice(Math.max(0, r - 2), r + 3).filter((x) => x.hit).map((x) => x.half)); if (m && m < half * 0.985) { half = m; wr = r; } }
  if (half > usual * 0.9) wr = clamp(Math.round(ROWS - 1 - ((half * 3.6) / S.H) * (ROWS - 1)), foot, ROWS * 0.7);
  const waist = S.yOf(wr), U = S.y1 - waist, Z = depth(P, (x, y) => Math.abs(x) < half * 0.9 && Math.abs(y - waist) < U * 0.35);
  // 腕：胴から離れて見える所と、胴よりずっと外にある所
  const label = new Int8Array(n), arms = {}; // 1＝左腕（+X）、-1＝右腕、2＝胴
  for (let v = 0; v < n; v += 1) { const x = P[v * 3], y = P[v * 3 + 1], row = S.row(y), a = Math.abs(x), apart = row.hit && (x > 0 ? x > row.r + S.X * 0.03 : x < row.l - S.X * 0.03), out = y > waist && a > half * 1.75; if ((apart && a > half) || out) label[v] = x > 0 ? 1 : -1; else if (a < half * 0.75 || (y < waist && a < half * 1.35)) label[v] = 2; }
  for (const s of [1, -1]) {
    const pts = []; for (let v = 0; v < n; v += 1) if (label[v] === s) pts.push([P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]);
    if (pts.length < 6) continue; const c = [0, 1, 2].map((k) => pts.reduce((t, p) => t + p[k], 0) / pts.length); // 腕の向き：いちばん長くのびている向き
    let d = unit([s, -0.6, 0]); const C = [0, 1, 2].map((a) => [0, 1, 2].map((b) => pts.reduce((t, p) => t + (p[a] - c[a]) * (p[b] - c[b]), 0))); for (let k = 0; k < 40; k += 1) d = unit(C.map((r) => dot(r, d)));
    const j0 = [s * half * 0.72, S.y1 - U * 0.36, c[2]], far = unit(sub(c, j0)); if (dot(d, far) < 0) d = d.map((x) => -x); if (dot(d, far) < 0.86) d = far; // 袖が短く、向きがはっきりしないとき
    const t = (s * half * 0.72 - c[0]) / (Math.abs(d[0]) > 0.15 ? d[0] : s * 0.15), J = c.map((x, k) => x + d[k] * t); J[1] = clamp(J[1], S.y1 - U * 0.6, S.y1 - U * 0.15); d = unit(sub(c, J));
    const A = (o.ang * Math.PI) / 180 * s; d = unit([d[0] * Math.cos(A) - d[1] * Math.sin(A), d[0] * Math.sin(A) + d[1] * Math.cos(A), d[2]]);
    const L = Math.max(...pts.map((p) => dot(sub(p, J), d))); arms[s] = { J, d, L };
  }
  const both = Math.max(0, ...Object.values(arms).map((a) => a.L)); for (const a of Object.values(arms)) a.L = both;
  // どちらとも言えない点は、布づたいに近いほうへ入れる
  const cost = new Float64Array(n).fill(Infinity), own = new Int8Array(n), queue = []; for (let v = 0; v < n; v += 1) if (label[v]) { cost[v] = 0; own[v] = label[v]; queue.push(v); }
  while (queue.length) { let b = 0; if (cost[queue[0]] > 0) for (let i = 1; i < queue.length; i += 1) if (cost[queue[i]] < cost[queue[b]]) b = i; const v = queue[b]; queue[b] = queue.at(-1); queue.pop(); for (const u of near[v]) { const c = cost[v] + Math.hypot(P[v * 3] - P[u * 3], P[v * 3 + 1] - P[u * 3 + 1], P[v * 3 + 2] - P[u * 3 + 2]); if (c < cost[u] - 1e-12) { if (cost[u] === Infinity || !queue.includes(u)) queue.push(u); cost[u] = c; own[u] = own[v]; } } }
  for (let v = 0; v < n; v += 1) if (!own[v]) { let m = Infinity; for (let u = 0; u < n; u += 1) if (label[u]) { const c = Math.hypot(P[v * 3] - P[u * 3], P[v * 3 + 1] - P[u * 3 + 1], P[v * 3 + 2] - P[u * 3 + 2]); if (c < m) { m = c; own[v] = label[u]; } } }
  // 袖とすそがくっついて1枚になっている所は、切り離す（動かすと膜のように伸びるため）。空いた所には下地が入る
  const reach = Float64Array.from(own, (x, v) => (Math.abs(x) === 1 && arms[x] ? dot(sub([P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], arms[x].J), arms[x].d) / both : -1)), faces = []; for (let f = 0; f < I.length / 3; f += 1) { const t = [0, 1, 2].map((k) => I[f * 3 + k]), on = t.filter((v) => Math.abs(own[v]) === 1); if (!(on.length && on.length < 3 && Math.max(...on.map((v) => reach[v])) > 0.36)) faces.push(f); }
  I = faces.flatMap((f) => J0.slice(f * 3, f * 3 + 3)); const tied = links(n, I); near.forEach((_, v) => { near[v] = tied[v]; });
  for (const s of [1, -1]) if (arms[s]) { const A = arms[s]; A.side = unit(cross([0, 0, 1], A.d).map((x) => x * s)); A.deep = unit(cross(A.d, A.side).map((x) => x * s)); const l = []; for (let v = 0; v < n; v += 1) if (own[v] === s && reach[v] > 0.2) { const q = sub([P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], A.J); l.push([dot(q, A.d), dot(q, A.side), dot(q, A.deep)]); } A.mid = centers(l, both * 0.2, both); }
  let arm = Float64Array.from(own, (x, v) => (Math.abs(x) === 1 && arms[x] ? 1 : 0)); for (let k = 0; k < 4; k += 1) arm = arm.map((x, v) => (near[v].length ? (x + near[v].reduce((t, u) => t + arm[u], 0) / near[v].length) / 2 : x));
  // 倍率。首もと → くびれ、くびれの幅、腕の長さを、それぞれ体に合わせる
  const kx = (1.5 / half) * o.w, ky = clamp((9.5 - WAIST) / U, 0.35 * (1.5 / half), 1.5 * (1.5 / half)) * o.h, kz = clamp(1.32 / (Z.half || 1), 0.6 * (1.5 / half), 1.15 * (1.5 / half)) * o.d, ka = (both > U * 1.15 ? (TIP - SHOULDER[0]) / both : (TIP - SHOULDER[0]) / (U * 1.6)) * o.len, kt = Math.min(kx / o.w, kz / o.d * 1.15) * 0.88 * o.fat;
  const body = Array.from({ length: n }, (_, v) => [P[v * 3] * kx / o.w, 9.5 + (P[v * 3 + 1] - S.y1) * ky, (P[v * 3 + 2] - Z.mid) * kz / o.d]); conform(body, Array.from(arm, (x) => 1 - soft(x, 0.5, 1)), I, 0.1, 0.45, o);
  const out = new Array(P.length), bi = [], bw = [];
  for (let v = 0; v < n; v += 1) {
    const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], s = p[0] >= 0 ? 1 : -1, A = arms[s], al = arm[v]; let q = body[v];
    if (A && al > 0) {
      const r = sub(p, A.J), a = dot(r, A.d), [m1, m2] = A.mid(a), m0 = soft(a, 0, both * 0.3), t = al * soft(a * ka, -0.1, 0.55), e = [s * (SHOULDER[0] + a * ka), SHOULDER[1] + (dot(r, A.side) - m1 * m0) * kt, SHOULDER[2] + (dot(r, A.deep) - m2 * m0) * kt]; q = q.map((x, k) => mix(x, e[k], t));
    }
    q = [q[0], q[1] + o.y, q[2] + o.z]; for (let k = 0; k < 3; k += 1) out[v * 3 + k] = q[k];
    const i = al * soft(Math.abs(q[0]), 0.8, 1.5); for (const [b, g] of blendW(W.hem(q), W.arm([s * Math.max(1.5, Math.abs(q[0])), q[1], q[2]]), i)) { bi.push(b); bw.push(g); }
  }
  return { arms, arm, S, Z, k: [kx, ky, ka], faces, positions: out, bi, bw, kind: S.y0 < waist - U * 0.9 && !Object.keys(arms).length ? 'long' : '' };
}
const blendW = (A, B, t) => { const m = new Map(); for (const [l, k] of [[A, 1 - t], [B, t]]) for (const [b, g] of l) if (g * k > 0) m.set(b, (m.get(b) || 0) + g * k); return pack(...[...m].map(([b, g]) => [names[b], g])); };

// 基礎モデルの脚の線：[高さ, 左右の中心, 幅の半分, 前後の中心, 奥行きの半分]
const LEGS = [[4.6, 0.82, 0.56, 0.04, 0.62], [4, 0.83, 0.54, 0.04, 0.59], [3.6, 0.84, 0.48, 0.05, 0.56], [3.2, 0.86, 0.43, 0.08, 0.54], [2.8, 0.87, 0.42, 0.08, 0.54], [2.4, 0.88, 0.4, 0, 0.52], [2, 0.89, 0.37, -0.15, 0.48], [1.6, 0.89, 0.37, -0.22, 0.44], [1.2, 0.89, 0.35, -0.28, 0.42], [0.8, 0.89, 0.35, -0.29, 0.42]];
const legAt = (y) => { const i = LEGS.findIndex((l) => l[0] <= y); if (i === 0) return LEGS[0]; if (i < 0) return LEGS.at(-1); const A = LEGS[i - 1], B = LEGS[i], t = (A[0] - y) / (A[0] - B[0]); return A.map((v, k) => mix(v, B[k], t)); };
// 服の脚の中心と太さを、高さごとに調べる。面の上にまんべんなく点を取り、飾りに引っぱられないように、外れた点は使わない
function legLine(q, I, s, end, loose) {
  const l = []; for (let f = 0; f < I.length; f += 3) { const t = [0, 1, 2].map((k) => q[I[f + k]]); if (t.some((p) => p[0] * s <= 0 || loose(p) > 0.1 || p[1] > end + 0.5)) continue; const u = sub(t[1], t[0]), v = sub(t[2], t[0]), n = clamp(Math.ceil(Math.hypot(...cross(u, v)) * 40), 1, 40); for (let i = 0; i < n; i += 1) { let a = (i * 0.7549 + 0.31) % 1, b = (i * 0.5698 + 0.17) % 1; if (a + b > 1) { a = 1 - a; b = 1 - b; } l.push(t[0].map((x, k) => x + u[k] * a + v[k] * b)); } }
  const lo = 0.8, N = Math.max(3, Math.round((end - lo) / 0.32) + 1), step = (end - lo) / (N - 1), at = Array.from({ length: N }, (_, i) => { const z = l.filter((p) => Math.abs(p[1] - lo - i * step) < 0.2); if (z.length < 24) return null; return [0, 2].flatMap((k) => { const v = z.map((p) => p[k]); return [(part(v, 0.22) + part(v, 0.78)) / 2, Math.max(0.08, (part(v, 0.85) - part(v, 0.15)) / 2 / 0.89)]; }); });
  if (at.filter(Boolean).length < 3) return null; const full = at.map((v, i) => { if (v) return v; let k = 1; while (!at[i - k] && !at[i + k]) k += 1; return at[i - k] || at[i + k]; }), even = full.map((v, i) => v.map((x, k) => (full[Math.max(0, i - 1)][k] + x * 2 + full[Math.min(N - 1, i + 1)][k]) / 4));
  return (y) => { const u = clamp((y - lo) / step, 0, N - 1), i = Math.min(N - 2, Math.floor(u)); return even[i].map((x, k) => mix(x, even[i + 1][k], u - i)); };
}

// 腰の上に突き出た飾り（刀の鞘や結び目など）は、腰として測らない。腰のいちばん上の段の次を返す
function waistTop(rows) {
  const usual = median(rows.slice(Math.floor(ROWS * 0.6), Math.floor(ROWS * 0.85)).map((r) => r.half)); let t = ROWS - 1; while (t > ROWS * 0.6 && rows[t].half < usual * 0.55) t -= 1;
  return ROWS - 1 - t > ROWS * 0.08 && t > ROWS * 0.6 ? t + 1 : ROWS;
}

// 片側だけの飾り（刀の鞘など）で中心がずれているときは、足先のまん中を中心にする
function center(P) {
  let y0 = Infinity, y1 = -Infinity, a = Infinity, b = -Infinity; for (let i = 1; i < P.length; i += 3) { y0 = Math.min(y0, P[i]); y1 = Math.max(y1, P[i]); }
  const H = y1 - y0; for (let i = 0; i < P.length; i += 3) if (P[i + 1] < y0 + H * 0.06) { a = Math.min(a, P[i]); b = Math.max(b, P[i]); }
  const m = (a + b) / 2; if (b - a > H * 0.2 && Math.abs(m) > H * 0.03) for (let i = 0; i < P.length; i += 3) P[i] -= m;
}

function fitLeg(P, I, o) {
  center(P);
  const S = shadow(P, I), n = P.length / 3, N = waistTop(S.rows), y1 = N === ROWS ? S.y1 : S.yOf(N - 1), H = y1 - S.y0, top = S.rows.slice(Math.floor(N * 0.88), Math.floor(N * 0.985)), half = median(top.filter((r) => r.hit).map((r) => r.half)) || S.X, Z = depth(P, (x, y) => y > S.y0 + H * 0.88 && y <= y1);
  // まん中がつながっている、いちばん下の段＝スカートのすそ、またはズボンの股
  let br = N - 1; for (let r = N - 1; r >= 0; r -= 1) if (S.rows[r].hit && S.rows[r].half > half * 0.85) br = r; else if (r < br - 6) break;
  // 脚があるか：下の3割で、左右に分かれているか、2本がぴったり並んでいる（まん中に細いものが1本あるだけなら、羽やすその先）
  const low = S.rows.slice(2, Math.floor(N * 0.3)).filter((r) => r.all > 0), sole = S.rows.slice(1, Math.floor(N * 0.07)), feet = median(sole.map((r) => r.all)) > half * 0.3 && sole.filter((r) => r.hit && r.half > r.all * 0.75).length < sole.length * 0.3; // feet：左右の足先がある（羽の先は細くなって終わる）
  const apart = H > half * 2 * 1.6 && (feet || low.filter((r) => r.hit && r.half < r.all * 0.6).length < low.length * 0.35), wide = Math.max(...S.rows.map((r) => r.half)), above = S.rows[Math.min(N - 1, br + 3)].half, under = median(S.rows.slice(Math.max(0, br - 10), Math.max(1, br - 4)).map((r) => r.all));
  const kind = o.kind || (apart && under > above * 0.72 && wide < half * 2.2 ? 'pants' : 'skirt'), full = apart && (feet || H > half * 2 * 2.6), base = 1.28 / half, bottom = S.yOf(br);
  const kx = base * o.w, kz = clamp(1.12 / (Z.half || 1), 0.6 * base, 1.2 * base) * o.d, ky = (full ? 6.95 / H : 6.95 / (half * 2 * 3.7)) * o.h, crotch = 4.5, cut = kind === 'pants' && full && br > N * 0.2;
  const high = (y) => (cut ? (y > bottom ? 6.95 + (y - y1) * ((6.95 - crotch) / (y1 - bottom)) : crotch + (y - bottom) * (crotch / (bottom - S.y0))) * o.h + 6.95 * (1 - o.h) : 6.95 + (y - y1) * ky), hem = high(bottom);
  const q = Array.from({ length: n }, (_, v) => [P[v * 3] * kx, high(P[v * 3 + 1]), (P[v * 3 + 2] - Z.mid) * kz]), loose = (p) => soft(-p[2], 1.35, 1.95); // loose：しっぽのように、脚から大きく離れた所
  conform(q, q.map((p) => soft(p[1], 4.6, 5.6) * (1 - soft(p[1], 7.05, 7.4))), I, 0.05, 0.85, { w: 1, d: 1 });
  // 左右の脚を、体の脚の位置へ寄せる
  const end = Math.min(4, hem - 0.2), line = {}; for (const s of [1, -1]) line[s] = apart && end > 1.4 ? legLine(q, I, s, end, loose) : null;
  // 左右の脚の飾りがくっついている所は、切り離す
  const faces = []; for (let f = 0; f < I.length / 3; f += 1) { const t = [0, 1, 2].map((k) => q[I[f * 3 + k]]); if (!(apart && t.some((p) => p[0] > 0) && t.some((p) => p[0] < 0) && Math.max(...t.map((p) => p[1])) < hem - 0.3 && t.filter((p) => loose(p) > 0.5).length < 2)) faces.push(f); }
  const out = [], bi = [], bw = [];
  for (const p of q) {
    const s = p[0] >= 0 ? 1 : -1, cloth = kind === 'skirt' && !apart ? 1 : kind === 'skirt' ? soft(p[1], hem - 0.25, hem + 0.15) : soft(p[1], Math.min(3.6, hem - 0.6), Math.min(4.7, hem + 0.2)), c = line[s]?.(p[1]), inner = c && kind === 'skirt' ? (1 - soft(Math.hypot((p[0] - c[0]) / c[1], (p[2] - c[2]) / c[3]), 1.3, 1.7)) * (1 - soft(p[1], 4.5, 5.1)) : 0, free = Math.max(cloth * (1 - inner), loose(p)), g = 1 - free, side = kind === 'skirt' && feet && hem < 3 ? soft(Math.abs(p[0]), 0.2, 0.9) * (1 - soft(p[1], 3.4, 5)) * (1 - loose(p)) : 0; // side：床までの長いすそは、左右を脚についていかせる
    // inner：スカートの中に続いている太もも
    const e = [p[0], p[1] + o.y, p[2] + o.z]; if (c) { const B = legAt(p[1]), wide = clamp((B[2] + 0.03) / c[1], 0.8, 1.7), deep = p[1] < 0.8 ? mix(1, clamp((B[4] + 0.03) / c[3], 0.8, 1.7), soft(p[1], 0.3, 0.8)) : clamp((B[4] + 0.03) / c[3], 0.8, 1.7), pull = (d, h, k) => { const a = Math.abs(d); return Math.sign(d) * (a <= h * 1.15 ? a * k : h * 1.15 * k + a - h * 1.15); }; e[0] += (s * (B[1] + o.gap) + pull(p[0] - c[0], c[1], wide) - p[0]) * g; e[2] += (B[3] + pull(p[2] - c[2], c[3], deep) - p[2]) * g; } // 太さも体に合わせる。飾りは、大きくせずに外へずらす
    out.push(...e);
    const legs = W.pants([Math.abs(e[0]) < 0.05 ? s * 0.05 : e[0], e[1], e[2]]), skirt = apart || kind === 'skirt' ? W.hem([e[0], Math.max(e[1], loose(p) > 0.5 ? 4.6 : -9), e[2]]).map(([b, x]) => [names[b] === 'root' ? names.indexOf('waist') : b, x]) : legs;
    const w = kind === 'skirt' ? blendW(legs, skirt, free * (1 - side)) : blendW(legs, skirt, loose(p)); for (const [b, x] of w) { bi.push(b); bw.push(x); }
  }
  return { S, Z, y1, full, half, faces, positions: out, bi, bw, kind };
}

// ---------- 下地 ----------
function hits(P, I) { // 点 c から向き d へ進んで、布に当たるまでの長さ
  return (c, d, min) => { let m = Infinity; for (let f = 0; f < I.length; f += 3) {
    const a = I[f] * 3, b = I[f + 1] * 3, e = I[f + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[e] - P[a], vy = P[e + 1] - P[a + 1], vz = P[e + 2] - P[a + 2], hx = d[1] * vz - d[2] * vy, hy = d[2] * vx - d[0] * vz, hz = d[0] * vy - d[1] * vx, det = ux * hx + uy * hy + uz * hz; if (Math.abs(det) < 1e-10) continue;
    const sx = c[0] - P[a], sy = c[1] - P[a + 1], sz = c[2] - P[a + 2], u = (sx * hx + sy * hy + sz * hz) / det; if (u < 0 || u > 1) continue; const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux, v = (d[0] * qx + d[1] * qy + d[2] * qz) / det; if (v < 0 || u + v > 1) continue; const t = (vx * qx + vy * qy + vz * qz) / det; if (t > min && t < m) m = t; } return m; };
}
function lining(slot, cloth, I, room, kind) {
  const u = buildParts(underParts(slot)), P = u.positions, n = P.length / 3, ray = hits(cloth, I), cover = new Float64Array(n).fill(-1), size = new Float64Array(n);
  for (let v = 0; v < n; v += 1) { const c = u.mid[v]; if (!c) continue; const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], d = sub(p, c), r = (size[v] = Math.hypot(...d)), t = ray(c, d.map((x) => x / r), r * 0.3), to = Math.min(r * (kind === 'skirt' && c[0] && c[1] > 0.55 ? 0.82 : 0.96), t - 0.09); cover[v] = t < Infinity ? Math.max(0, t - r) : Infinity; for (let k = 0; k < 3; k += 1) P[v * 3 + k] = c[k] + (d[k] / r) * Math.max(to, r * 0.25); } // 服より外に出ないように、内側へ引っこめる
  // 同じ輪の中で、布のすき間に当たって当たりの無かった点も、まわりと同じ太さにそろえる（すき間から大きくはみ出さないように）
  const rings = new Map(); u.mid.forEach((c, v) => { if (c) { const k = c.map((x) => x.toFixed(3)).join(); if (!rings.has(k)) rings.set(k, []); rings.get(k).push(v); } });
  for (const l of rings.values()) { const c = u.mid[l[0]], rate = (v) => Math.hypot(P[v * 3] - c[0], P[v * 3 + 1] - c[1], P[v * 3 + 2] - c[2]) / size[v], hit = l.filter((v) => cover[v] < Infinity); if (hit.length < l.length * 0.35) continue; const m = median(hit.map(rate)); for (const v of l) { const now = rate(v); if (now > m * 1.12) { const g = (m * 1.05) / now; for (let k = 0; k < 3; k += 1) P[v * 3 + k] = c[k] + (P[v * 3 + k] - c[k]) * g; } } }
  const near = links(n, u.index); for (let v = 0; v < n; v += 1) if (!u.mid[v]) cover[v] = near[v].length > 3 ? Math.max(...near[v].map((x) => (cover[x] < 0 ? 0 : cover[x]))) : Infinity;
  // 服に手袋やくつが付いていれば、下地のほうは要らない
  const has = (s) => { let c = 0, a = Infinity, b = -Infinity; for (let v = 0; v < cloth.length; v += 3) if (cloth[v] * s > 0 && (slot === 'body' ? cloth[v] * s > 4.35 && Math.abs(cloth[v + 1] - 8.6) < 1 : cloth[v + 1] < 0.8 && Math.abs(cloth[v] * s - 0.92) < 0.9)) { c += 1; const x = slot === 'body' ? cloth[v] * s : cloth[v + 2]; a = Math.min(a, x); b = Math.max(b, x); } return c > 12 && b - a > (slot === 'body' ? 0.4 : 1.2); }, skip = new Set(slot === 'body' ? [has(1) && 2, has(-1) && 4] : [has(1) && 1, has(-1) && 2]);
  const faces = []; for (let f = 0; f < u.index.length; f += 3) { if (skip.has(u.part[f / 3])) continue; const t = [u.index[f], u.index[f + 1], u.index[f + 2]], m = [0, 1, 2].map((k) => (P[t[0] * 3 + k] + P[t[1] * 3 + k] + P[t[2] * 3 + k]) / 3); let far = Math.max(...t.map((v) => cover[v])); const c = t.map((v) => u.mid[v]).filter(Boolean); if (far < Infinity && c.length) { const o = [0, 1, 2].map((k) => c.reduce((s, x) => s + x[k], 0) / c.length), d = sub(m, o), r = Math.hypot(...d), h = ray(o, d.map((x) => x / (r || 1)), r * 0.3); far = h < Infinity ? Math.max(far, h - r) : Infinity; } faces.push([far, t]); }
  // 服がぴったり重なっている所の下地は、見えないので省く。すき間のある所・何も無い所には必ず残す
  const keep = faces.filter(([far]) => far > 0.45), rest = faces.filter(([far]) => far <= 0.45).sort((a, b) => b[0] - a[0]), list = [...keep, ...rest.slice(0, Math.max(0, room - keep.length))].map(([, t]) => t);
  const no = new Map(), out = { positions: [], bi: [], bw: [], index: [], need: keep.length };
  for (const t of list) for (const v of t) { if (!no.has(v)) { no.set(v, no.size); out.positions.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); out.bi.push(...u.bi.slice(v * 4, v * 4 + 4)); out.bw.push(...u.bw.slice(v * 4, v * 4 + 4)); } out.index.push(no.get(v)); }
  return out;
}

// ---------- 形をそのまま着せる ----------
// 読み込んだ形の特徴を最優先にする。体の線に沿わせず、縦横の割合も変えない。置く大きさは1つの倍率だけで、あとは手で直す
// kind：'solid'＝ひとかたまりで動く（着ぐるみ・乗り物など）、それ以外＝腕や脚が体と一緒に動く
export const KEEP = { ...FIT, keep: true, s: 1, x: 0 };
const turnBy = (p, axis, a) => { const c = Math.cos(a), s = Math.sin(a), x = cross(axis, p), t = dot(axis, p) * (1 - c); return p.map((v, k) => v * c + x[k] * s + axis[k] * t); };
function keepFit(P, all, slot, o) {
  const n = P.length / 3, body = slot === 'body', out = [], bi = [], bw = [], add = (w) => { for (const [b, g] of w) { bi.push(b); bw.push(g); } }, sx = o.s * o.w, sy = o.s * o.h, sz = o.s * o.d, faces = Array.from({ length: all.length / 3 }, (_, f) => f);
  const span = (e) => { let l = Infinity, h = -Infinity; for (let i = e; i < P.length; i += 3) { l = Math.min(l, P[i]); h = Math.max(h, P[i]); } return h - l; }, first = o.kind === undefined;
  let a = null; if (o.kind !== 'solid' && !(first && span(2) > span(1) * 0.9)) try { a = (body ? fitBody : fitLeg)(P, all, { ...FIT, kind: o.kind }); if (![...a.bw, ...(body ? a.k : [a.half])].every(Number.isFinite)) a = null; } catch (e) { console.warn('ひとかたまりとして着せます', e); }
  if (!a) { // 床に置く。まん中は体のまん中
    const lo = [Infinity, Infinity, Infinity], hi = lo.map((x) => -x); P.forEach((x, i) => { lo[i % 3] = Math.min(lo[i % 3], x); hi[i % 3] = Math.max(hi[i % 3], x); });
    const L = hi.map((x, i) => x - lo[i]), y0 = lo[1], k = Math.min((body ? 14 : 7) / L[1], 19 / Math.max(...L), 29 / (L[0] + L[1] + L[2])); // 体をなるべくおおえるように、公式規格に入るいちばん大きい所から始める
    for (let v = 0; v < n; v += 1) { out.push(P[v * 3] * k * sx + o.x, (P[v * 3 + 1] - y0) * k * sy + o.y, P[v * 3 + 2] * k * sz + o.z); add(pack([body ? 'root' : 'waist', 1])); }
    return { faces, positions: out, bi, bw, kind: 'solid' };
  }
  if (!body) { // 足先まである形は床に立たせる。無い形は、腰からつるす
    const k = a.full ? 6.95 / (a.y1 - a.S.y0) : 1.28 / a.half; for (let v = 0; v < n; v += 1) out.push(P[v * 3] * k * sx + o.x, (a.full ? (P[v * 3 + 1] - a.S.y0) * k * sy : 6.95 + (P[v * 3 + 1] - a.y1) * k * sy) + o.y, (P[v * 3 + 2] - a.Z.mid) * k * sz + o.z);
    return { faces: a.faces, positions: out, bi: a.bi, bw: a.bw, kind: a.kind }; // 左右の脚の間に渡った面は、動かすと膜になるので省く
  }
  // 腕があれば、付け根から向きだけを真横へ回す（太さと長さは変えない）
  const side = Object.values(a.arms), has = side.length > 0, k = has ? median(a.k) : (a.k[0] + a.k[1]) / 2, y0 = has ? side.reduce((t, A) => t + A.J[1], 0) / side.length : a.S.y1, Y = has ? SHOULDER[1] : 9.5;
  const spin = Object.fromEntries(Object.entries(a.arms).map(([s, A]) => { const to = [Number(s), 0, 0], c = cross(A.d, to), l = Math.hypot(...c); return [s, { J: A.J, axis: l > 1e-6 ? c.map((x) => x / l) : [0, 0, 1], ang: Math.atan2(l, dot(A.d, to)) }]; }));
  for (let v = 0; v < n; v += 1) {
    let p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]; const s = p[0] >= 0 ? 1 : -1, A = spin[s], al = A ? a.arm[v] : 0; if (al > 0) { p = turnBy(sub(p, A.J), A.axis, A.ang * al); p = turnBy(p, [0, 0, 1], (s * o.ang * Math.PI) / 180 * al).map((x, i) => x + A.J[i]); }
    const q = [p[0] * k * sx, Y + (p[1] - y0) * k * sy + o.y, (p[2] - a.Z.mid) * k * sz + o.z]; out.push(q[0] + o.x, q[1], q[2]);
    add(blendW(W.hem(q), W.arm([s * Math.max(1.5, Math.abs(q[0])), q[1], q[2]]), al * soft(Math.abs(q[0]), 0.8, 1.5)));
  }
  // 袖とすそが1枚につながっていて、腕を広げると大きく伸びる面だけを省く
  const far = (p, i, j, x, y, z) => Math.hypot((p[i * 3] - p[j * 3]) * x, (p[i * 3 + 1] - p[j * 3 + 1]) * y, (p[i * 3 + 2] - p[j * 3 + 2]) * z), ok = faces.filter((f) => [0, 1, 2].every((e) => { const i = all[f * 3 + e], j = all[f * 3 + ((e + 1) % 3)], was = far(P, i, j, k * sx, k * sy, k * sz); return far(out, i, j, 1, 1, 1) < was * 2.2 + 0.25; }));
  if (first && ok.length < faces.length * 0.975) return keepFit(P, all, slot, { ...o, kind: 'solid' }); // 腕を広げるとあちこち裂ける形は、体つきがちがう（着ぐるみなど）
  return { faces: ok, positions: out, bi, bw, kind: '' };
}

// raw：軽くした形。返す形は、基準の姿勢（腕を横に広げた姿勢）。faces：残した服の面の番号（そのあとに下地が続く）
export function wearFit(raw, slot, hand) {
  const o = { ...FIT, ...hand }, all = Array.from(raw.index), P = ready(raw, o.turn); if (o.keep) { const r = keepFit(P, all, slot, { ...KEEP, kind: undefined, ...hand }); return { ...r, index: r.faces.flatMap((f) => all.slice(f * 3, f * 3 + 3)), under: 0 }; }
  const a = (slot === 'body' ? fitBody : fitLeg)(P, all, o); let I = a.faces.flatMap((f) => all.slice(f * 3, f * 3 + 3)); const u = lining(slot, a.positions, I, Math.max(0, 1995 - a.faces.length), a.kind), over = a.faces.length + u.index.length / 3 - 1995, at = a.positions.length / 3;
  if (over > 0) { // 公式の上限を超えるときは、目に見えないほど小さい面から省く（下に下地がある）
    const size = (f) => { const [x, y, z] = [0, 1, 2].map((k) => all[f * 3 + k] * 3), p = a.positions, b = [0, 1, 2].map((k) => p[y + k] - p[x + k]), c = [0, 1, 2].map((k) => p[z + k] - p[x + k]); return Math.hypot(...cross(b, c)); };
    const small = new Set([...a.faces].sort((x, y) => size(x) - size(y)).slice(0, over)); a.faces = a.faces.filter((f) => !small.has(f)); I = a.faces.flatMap((f) => all.slice(f * 3, f * 3 + 3));
  }
  return { positions: [...a.positions, ...u.positions], index: [...I, ...u.index.map((v) => v + at)], bi: [...a.bi, ...u.bi], bw: [...a.bw, ...u.bw], faces: a.faces, under: u.need, kind: a.kind };
}
