// 選んだ形を、画像に合わせて直す（身体・足・リュック）。えり・ボタン・手・くつなどの部品は全部残し、幅・丈・太さ・厚みだけを変える
// 画像の影と、選んだ形の影を同じ測り方で測り、その差だけを形に当てる。大きく変えると破綻するので、変える幅には上限がある
import { lay } from './score.js';
import { unwrap, raster, SIZE } from './unwrap.js';
import { spread } from './bake.js';
import { cornerNormals } from './normals.js';
import { bleed, ShapeError } from './cutout.js';
import { pixel } from './shape.js';
import { restWear, weights, toRest, stand, settleSkin, settleSkirt } from './wear.js';

const N = 80, PX = 50, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t, soft = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const at = (l, t) => { const x = clamp(t, 0, 1) * (l.length - 1), i = Math.min(l.length - 2, Math.floor(x)); return mix(l[i], l[i + 1], x - i); };
const smooth = (l, w = 4) => l.map((_, i) => { let s = 0, n = 0; for (let q = -w; q <= w; q += 1) if (l[i + q] !== undefined) { s += l[i + q]; n += 1; } return s / n; });
const median = (l) => [...l].sort((a, b) => a - b)[l.length >> 1], sampled = (f, n = N) => Array.from({ length: n + 1 }, (_, i) => f(i / n)), close = (f) => sampled((t) => f(clamp(t, 0.008, 0.99)), 400); // close：幅が急に変わる所（すそ）も、混ぜずに測る

// ---------- 影 ----------
const maskOf = ({ width: W, height: H, data }) => { const m = new Uint8Array(W * H); for (let i = 0; i < m.length; i += 1) m[i] = data[i * 4 + 3] >= 128 ? 1 : 0; return { W, H, m, data }; };
// 形を正面（axis 0）か横（axis 2）から見た影。端はぴったり。1cm＝PXピクセル
export function shadow(P, I, axis, use = () => true) {
  let a0 = Infinity, a1 = -Infinity, y0 = Infinity, y1 = -Infinity; const fs = []; for (let f = 0; f < I.length; f += 3) { if (!use(f / 3)) continue; fs.push(f); for (let k = 0; k < 3; k += 1) { const v = I[f + k] * 3; a0 = Math.min(a0, P[v + axis]); a1 = Math.max(a1, P[v + axis]); y0 = Math.min(y0, P[v + 1]); y1 = Math.max(y1, P[v + 1]); } }
  const W = Math.max(2, Math.ceil((a1 - a0) * PX)), H = Math.max(2, Math.ceil((y1 - y0) * PX)), m = new Uint8Array(W * H);
  for (const f of fs) { const [a, b, c] = [0, 1, 2].map((k) => { const v = I[f + k] * 3; return [(P[v + axis] - a0) * PX, (y1 - P[v + 1]) * PX]; }), D = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (Math.abs(D) < 1e-6) continue;
    for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))); y <= Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1]))); y += 1) for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))); x <= Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0]))); x += 1) { const u = ((x + 0.5 - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y + 0.5 - a[1])) / D, v = ((b[0] - a[0]) * (y + 0.5 - a[1]) - (x + 0.5 - a[0]) * (b[1] - a[1])) / D; if (u >= -0.02 && v >= -0.02 && u + v <= 1.02) m[y * W + x] = 1; } }
  return { W, H, m, x0: a0, y1 };
}
const runsOf = ({ W, m }, y) => { const out = []; let a = -1; for (let x = 0; x <= W; x += 1) { const on = x < W && m[y * W + x]; if (on && a < 0) a = x; if (!on && a >= 0) { if (x - a > W * 0.006) out.push([a, x]); a = -1; } } return out; };
// 縦横の割合もふくめて、2つの影がどれだけ重なるか（1＝同じ）
export function alike(A, B, flip = false) { const s = Math.sqrt((A.W * A.H) / (B.W * B.H)), n = 90, w = Math.max(A.W, B.W * s), h = Math.max(A.H, B.H * s); let both = 0, any = 0; for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) { const x = ((i + 0.5) / n - 0.5) * w, y = ((j + 0.5) / n - 0.5) * h, on = ({ W, H, m }, k, f) => { const u = Math.floor((f ? -x : x) / k + W / 2), v = Math.floor(y / k + H / 2); return u >= 0 && v >= 0 && u < W && v < H && m[v * W + u]; }, a = on(A, 1, false), b = on(B, s, flip); both += a && b ? 1 : 0; any += a || b ? 1 : 0; } return both / any; }
// 服のほかの部位：選んだ形の影と、正面の絵の影の重なり
export const likeness = ({ positions, index }, front, axis, flip) => alike(maskOf(front), shadow(positions, index, axis), flip);

// ---------- 身体を測る ----------
// 胴のまん中 cx、腕の線（付け根 O・向き・長さ）、わきの下、すそ、胴の左右の幅、腕の太さ
// 腕と胴の間に囲まれて残った白い背景を消す。左右に対であり、外がわに腕（太い部分）がある所だけ（白い そで や服の模様は消さない）
export function openGaps({ width: W, height: H, data: D }, lone = false) { // lone：片方だけ囲まれて残ったすき間も消す（反対側が、もう背景として消えているとき）
  const n = W * H, id = new Int32Array(n), list = [], pale = (i) => D[i * 4 + 3] > 127 && Math.min(D[i * 4], D[i * 4 + 1], D[i * 4 + 2]) > 240; let body = 0; for (let i = 0; i < n; i += 1) if (D[i * 4 + 3] > 127) body += 1;
  for (let s = 0; s < n; s += 1) { if (id[s] || !pale(s)) continue; const part = [s]; id[s] = list.length + 1; let x0 = W, x1 = 0, y0 = H, y1 = 0, sum = 0, xs = 0; for (let q = 0; q < part.length; q += 1) { const i = part[q], x = i % W, y = (i / W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); xs += x; sum += Math.hypot(254 - D[i * 4], 254 - D[i * 4 + 1], 254 - D[i * 4 + 2]); for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < n && !id[j] && pale(j)) { id[j] = list.length + 1; part.push(j); } } list.push({ part, x: xs / part.length / W - 0.5, y0, y1, x0, x1, far: sum / part.length }); }
  const ok = list.filter((g) => { if (g.part.length < body * 0.004 || g.part.length > body * 0.1 || g.far > 7 || Math.abs(g.x) < 0.08 || g.y1 - g.y0 < (g.x1 - g.x0) * 1.2) return false; const y = (g.y0 + g.y1) >> 1, s = Math.sign(g.x); let x = s > 0 ? g.x1 + 1 : g.x0 - 1, k = 0; while (x >= 0 && x < W && D[(y * W + x) * 4 + 3] > 127) { x += s; k += 1; } return k > W * 0.05; });
  const open = (g) => { const x = Math.round((0.5 - g.x) * W), y = (g.y0 + g.y1) >> 1; return lone && [-0.07, -0.04, 0, 0.04, 0.07].some((d) => D[(y * W + clamp(Math.round(x + d * W), 0, W - 1)) * 4 + 3] < 128); };
  for (const g of ok) if (open(g) || ok.some((o) => o !== g && Math.abs(o.x + g.x) < 0.06 && Math.abs(o.y0 - g.y0) < H * 0.08 && o.part.length / g.part.length < 2 && g.part.length / o.part.length < 2)) for (const i of g.part) { const x = i % W, y = (i / W) | 0; for (let v = Math.max(0, y - 2); v <= Math.min(H - 1, y + 2); v += 1) for (let u = Math.max(0, x - 2); u <= Math.min(W - 1, x + 2); u += 1) { const j = (v * W + u) * 4; if (D[j] + D[j + 1] + D[j + 2] > 500) D[j + 3] = 0; } }
}
// 輪郭の外に残った、背景の白いふちをけずる（貼ったときに、白い点線になって見えるため）
export function peel({ width: W, height: H, data: D }) {
  const lum = new Float32Array(W * H); for (let i = 0; i < lum.length; i += 1) lum[i] = (D[i * 4] + D[i * 4 + 1] + D[i * 4 + 2]) / 3; const R = 4;
  for (let n = 0; n < 4; n += 1) { const cut = []; for (let y = 1; y < H - 1; y += 1) for (let x = 1; x < W - 1; x += 1) { const i = y * W + x; if (D[i * 4 + 3] < 128 || lum[i] < 95 || ![1, -1, W, -W].some((o) => D[(i + o) * 4 + 3] < 128)) continue; let low = 255; for (let v = Math.max(0, y - R); v <= Math.min(H - 1, y + R); v += 1) for (let u = Math.max(0, x - R); u <= Math.min(W - 1, x + R); u += 1) { const j = v * W + u; if (D[j * 4 + 3] > 127) low = Math.min(low, lum[j]); } if (lum[i] - low > 45) cut.push(i); } if (!cut.length) break; for (const i of cut) D[i * 4 + 3] = 0; }
}
// 腕が胴にくっついて描かれた絵：すその下に出ている そで口 の太さで、腕と胴のさかいに切れ目を入れる
function partArms(M) {
  const { W, H } = M, rows = Array.from({ length: H }, (_, y) => runsOf(M, y)), cx = W / 2; if (hanging(rows, cx, H)) return M;
  const mid = rows.map((r) => r.some(([a, b]) => a <= cx && b >= cx)), hem = mid.lastIndexOf(true), low = []; for (let y = hem + 1; y < H; y += 1) { const r = rows[y]; if (r.length === 2 && r[0][1] < cx - W * 0.15 && r[1][0] > cx + W * 0.15) low.push(r); } if (hem < H * 0.5 || low.length < H * 0.025) return M;
  const wide = median(low.flatMap((r) => r.map(([a, b]) => b - a))), full = rows.map((r) => (r.length ? r.at(-1)[1] - r[0][0] : 0)), top = full.findIndex((w) => w > W * 0.5), pit = Math.round(top + wide * 1.5); if (top < 0 || pit > hem - H * 0.12) return M;
  const half = (rows[hem].at(-1)[1] - rows[hem][0][0]) / 2 - wide, m = M.m.slice(); for (let y = pit; y <= hem; y += 1) { const r = rows[y]; if (!r.length) continue; for (const x of [Math.max(cx - half, r[0][0] + wide * 0.5), Math.min(cx + half, r.at(-1)[1] - wide * 0.5)]) for (let u = -2; u <= 2; u += 1) m[y * W + Math.round(x) + u] = 0; } return hanging(Array.from({ length: H }, (_, y) => runsOf({ W, m }, y)), cx, H) ? { ...M, m } : M;
}
function hanging(rows, cx, H) {
  const arms = [-1, 1].map((s) => { const l = []; rows.forEach((r, y) => { const k = r.findIndex(([a, b]) => a - cx < H * 0.03 && cx - b < H * 0.03); if (k < 0) return; const o = s < 0 ? r.slice(0, k) : r.slice(k + 1); if (o.length) l.push([y, o[0][0], o.at(-1)[1]]); }); return l; }); if (arms.some((l) => l.length < H * 0.12)) return null;
  // いちばん長く続く所だけを使う。腕だけが胴より下に出ている所は、胴が無くても続きとして数える
  const long = arms.map((l) => { let best = [], c = []; for (const p of l) { if (c.length && p[0] - c.at(-1)[0] > H * 0.02) c = []; c.push(p); if (c.length > best.length) best = c; } return best; }); if (long.some((l) => l.length < H * 0.1)) return null;
  const line = long.map((l, i) => { const s = i ? 1 : -1; let { 0: y } = l.at(-1), [, a, b] = l.at(-1); const all = [...l]; for (y += 1; y < H; y += 1) { const r = rows[y].filter(([p, q]) => q > a - H * 0.03 && p < b + H * 0.03 && (s < 0 ? p < cx : q > cx)); if (!r.length) break; [a, b] = [r[0][0], r.at(-1)[1]]; all.push([y, a, b]); }
    const n = all.length, my = all.reduce((t, p) => t + p[0], 0) / n, mx = all.reduce((t, p) => t + (p[1] + p[2]) / 2, 0) / n, m = all.reduce((t, p) => t + (p[0] - my) * ((p[1] + p[2]) / 2 - mx), 0) / all.reduce((t, p) => t + (p[0] - my) ** 2, 0), top = all.slice(0, Math.max(3, Math.round(H * 0.04))); return { runs: new Map(all.map((p) => [p[0], p])), m, out: m * s, wide: median(top.map((p) => (p[2] - p[1]) / 2)), end: (all.findLast((p) => p[2] - p[1] > 1.2 * median(top.map((q) => (q[2] - q[1]) / 2))) || all.at(-1))[0], pit: all[0][0], c: mx - m * my }; });
  const out = clamp((line[0].out + line[1].out) / 2, 0.09, 9); if (out > 1.1) return null; const sl = 1 / out, up = Math.sin(Math.atan(sl)); return { sl, pit: Math.min(line[0].pit, line[1].pit), arms: line.map((l) => ({ ...l, r: l.wide * up })) };
}
function measureBody(M) {
  const { W, H, m } = M, on = (x, y) => x >= 0 && y >= 0 && x < W && y < H && m[Math.floor(y) * W + Math.floor(x)], rows = Array.from({ length: H }, (_, y) => runsOf(M, y)); let cx = W / 2;
  { const low = rows.slice(Math.floor(H * 0.55), Math.floor(H * 0.9)).map((r) => r.reduce((b, s) => (!b || Math.abs((s[0] + s[1]) / 2 - W / 2) < Math.abs((b[0] + b[1]) / 2 - W / 2) ? s : b), null)).filter(Boolean).map((s) => (s[0] + s[1]) / 2); if (low.length) { const c = median(low); if (Math.abs(c - W / 2) < W * 0.08) cx = c; } }
  // 腕の傾き：外側の列で、いちばん長くつながっている所のまん中をたどる
  const reach = Math.min(cx, W - cx), line = [1, -1].map((s) => { const pts = []; for (let k = 0.62; k <= 0.93; k += 0.02) { const x = Math.floor(cx + s * reach * k); let best = [0, 0], a = -1; for (let y = 0; y <= H; y += 1) { const o = y < H && m[y * W + x]; if (o && a < 0) a = y; if (!o && a >= 0) { if (y - a > best[1] - best[0]) best = [a, y]; a = -1; } } if (best[1]) pts.push([reach * k, (best[0] + best[1]) / 2]); } if (pts.length < 4) return null; const mx = pts.reduce((t, p) => t + p[0], 0) / pts.length, my = pts.reduce((t, p) => t + p[1], 0) / pts.length, sl = pts.reduce((t, p) => t + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((t, p) => t + (p[0] - mx) ** 2, 0); return { sl, y0: my - sl * mx }; });
  const L = line.filter(Boolean); if (!L.length && !hanging(rows, cx, H)) throw new ShapeError('形がうまく読み取れませんでした。服だけがはっきり写った画像を選んでください。'); let sl = L.length ? L.reduce((t, l) => t + l.sl, 0) / L.length : 0, y0 = L.length ? L.reduce((t, l) => t + l.y0, 0) / L.length : 0; if (Math.abs(sl) < 0.25) { y0 += sl * reach * 0.78; sl = 0; }
  // 腕を下ろした絵（胴と腕の間にすき間が見える）：すき間のある行だけで、腕のまん中の線を引く。列でたどると、腕の線に胴がまざる
  const hang = hanging(rows, cx, H);
  // 胴：まん中とつながっている所。前の開いた服のすき間はつなぐ
  const half = rows.map((r) => { if (!r.length) return null; let l = null, e = null; for (const [a, b] of r) if (a - cx < W * 0.09 && cx - b < W * 0.09) { l = l === null ? a : Math.min(l, a); e = e === null ? b : Math.max(e, b); } return l === null ? null : [cx - l, e - cx]; });
  let hem = H - 1; while (hem > 0 && !half[hem]) hem -= 1; const wide = half.map((h) => (h ? (h[0] + h[1]) / 2 : 0)), gap = Math.max(2, Math.round(H * 0.035)); let pit = -1; for (let y = hem - gap; y > H * 0.08; y -= 1) if (wide[y] - wide[y + gap] > reach * 0.16 && y < H * 0.85) { pit = y + gap; break; }
  const base = median(wide.slice(Math.floor(hem * 0.5), hem + 1).filter(Boolean).concat(pit > 0 ? wide.slice(pit, Math.min(hem, pit + gap * 3)) : [])), arms = !!hang || (pit > 0 && reach > base * 1.2); if (hang) { pit = hang.pit; sl = hang.sl; } if (!arms) pit = Math.round(hem * 0.3);
  const chest = median(wide.slice(pit, Math.max(pit + 1, Math.min(hem, pit + gap * 2)))) || base, dir = [Math.cos(Math.atan(sl)), Math.sin(Math.atan(sl))]; let axis = arms ? clamp(y0 + sl * chest, H * 0.02, pit) : hem * 0.12, ox = chest; // ox：腕の付け根の、まん中からの距離
  if (hang) { const O = [-1, 1].map((s, i) => { const l = hang.arms[i], x = (y) => l.m * y + l.c; let y = pit; while (y > 0 && on(x(y), y)) y -= 1; y += dir[1] * l.r; return [Math.abs(x(y) - cx), y]; }); ox = (O[0][0] + O[1][0]) / 2; axis = clamp((O[0][1] + O[1][1]) / 2, H * 0.02, pit); }
  const long = (s) => { let t = 0; for (let k = 0; k < W; k += 1) if (on(cx + s * (ox + dir[0] * k), axis + dir[1] * k)) t = k; return t; }, len = hang ? [1, 0].map((i) => (hang.arms[i].end - axis) / dir[1]) : arms ? [long(1), long(-1)] : [0, 0];
  const across = (s, l) => { const O = [cx + s * ox, axis], raw = sampled((t) => { const q = l * clamp(t, 0, 0.995), p = [O[0] + s * dir[0] * q, O[1] + dir[1] * q], go = (g) => { let n = 0, miss = 0; while (n < H && miss < 4) { if (on(p[0] - s * dir[1] * g * n, p[1] + dir[0] * g * n)) miss = 0; else miss += 1; n += 1; } return Math.max(0, n - miss); }; const u = go(-1), d = go(1), lim = l * 0.6; return [Math.min(u, lim), Math.min(d, lim)]; }); const cut = Math.ceil(N * 0.14); if (hang) { const p = Math.min(N - 2, Math.ceil((((pit - axis) / dir[1]) / l + 0.05) * N)), dp = raw[p][1]; for (let i = 0; i < p; i += 1) raw[i][1] = Math.min(raw[i][1], Math.max(dp, raw[i][0])); const R = hang.arms[s > 0 ? 1 : 0].runs; for (let i = p; i <= N; i += 1) { const y = axis + (dir[1] * l * i) / N, q = R.get(Math.round(Math.min(y, axis + dir[1] * l * 0.985))); if (!q) continue; const h = s * ((q[1] + q[2]) / 2 - (O[0] + (s * dir[0] * l * i) / N)); raw[i] = [((q[2] - q[1]) / 2 + h) * dir[1], ((q[2] - q[1]) / 2 - h) * dir[1]]; } } else for (let i = 0; i < cut; i += 1) raw[i] = raw[cut]; /* わきより上は、胴とつながっているので、内がわを広く測りすぎない */ return { c: raw.map(([u, d]) => (d - u) / 2), r: raw.map(([u, d]) => Math.max(1, (d + u) / 2)) }; };
  const A = arms ? [across(1, len[0]), across(-1, len[1])] : null, rad = A && A[0].r.map((r, i) => (r + A[1].r[i]) / 2), flesh = () => { let n = 0, k = 0; A.forEach((a, i) => { const d = i ? -1 : 1; for (let t = 0.9; t < 0.975; t += 0.01) for (const g of [-0.5, 0, 0.5]) { const l = len[i] * t, o = at(a.c, t) + g * at(a.r, t), x = Math.floor(cx + d * (ox + dir[0] * l) - d * dir[1] * o), y = Math.floor(axis + dir[1] * l + dir[0] * o); if (!on(x, y)) continue; const j = (y * W + x) * 4, [r, v, b] = [M.data[j], M.data[j + 1], M.data[j + 2]]; n += 1; if (r > 165 && r > v + 8 && v > b + 4 && r - b > 24 && r - b < 105 && r - v < 75) k += 1; } }); return k > n * 0.5; }, tip = (g) => A.map((a) => { const w = (t) => at(a.r, t) + g * at(a.c, t); return w(0.985) / Math.max(w(0.8), w(0.86), w(0.92)); }), hand = hang ? !!M.data && flesh() : !!rad && [0, 1].every((i) => tip(1)[i] < 0.78 && tip(-1)[i] < 0.78); // 手：先が、上下とも丸く細くなる
  // そで と胴の色がちがう服か（わきの下に、そで の色を写さないようにするため）
  const mean = (list) => { const o = [0, 0, 0]; let n = 0; for (const [x, y] of list) if (on(x, y)) { const j = (Math.floor(y) * W + Math.floor(x)) * 4; n += 1; for (let e = 0; e < 3; e += 1) o[e] += M.data[j + e]; } return o.map((v) => v / (n || 1)); }, steps = [...Array(24).keys()];
  let sleeve = null; const twoTone = !!hang && !!M.data && (() => { const a = mean([1, -1].flatMap((d, i) => steps.map((k) => { const l = len[i] * (0.15 + k * 0.02), o = at(A[i].c, 0.15 + k * 0.02); return [cx + d * (ox + dir[0] * l) - d * dir[1] * o, axis + dir[1] * l + dir[0] * o]; }))), b = mean([1, -1].flatMap((d) => steps.map((k) => [cx + d * chest * 0.75, pit + (hem - pit) * k * 0.02]))); sleeve = a; return Math.hypot(...a.map((v, e) => v - b[e])) > 70; })();
  const side = (k) => smooth(close((v) => { const y = Math.round(mix(axis, hem, v)); let q = Math.max(y, pit); while (!half[q] && q < hem) q += 1; return half[q]?.[k] || base; }), 3);
  return { cx, axis, hem, pit, chest, reach: ox + (len[0] + len[1]) / 2, ox, len, steep: !!hang, twoTone, sleeve, edge: (v) => { let y = clamp(Math.round(v * H), 0, H - 1); while (!half[y] && y < hem) y += 1; return half[y] || [base, base]; }, dir, sl, arms, A, rad, hand, left: side(0), right: side(1), W, H };
}
// 横から見た、高さごとの [前後のまん中, 厚みの半分]（まん中からのずれ。ピクセル）
function measureSide(M, only = false) { const H = M.H, rows = Array.from({ length: H }, (_, y) => { const q = runsOf(M, y), r = only && q.length ? [thick(q)] : q; return r.length ? [(r[0][0] + r.at(-1)[1]) / 2 - M.W / 2, (r.at(-1)[1] - r[0][0]) / 2] : null; }), full = close((v) => { let y = Math.round(v * (H - 1)); while (!rows[y] && y > 0) y -= 1; return rows[y] || [0, 1]; }); return { c: full.map((r) => r[0]), r: full.map((r) => r[1]), W: M.W, H }; }

// 胴の境目（くびれ）。腕の線が 0、すそが 1。上にも下にも、そこより太い所があるときだけ、くびれとみなす
function waist(m) {
  const w = (t) => (at(m.left, t) + at(m.right, t)) / 2, from = clamp((m.pit - m.axis) / (m.hem - m.axis), 0.2, 0.45); let best = null; for (let t = from + 0.08; t <= 0.86; t += 0.01) if (!best || w(t) < best[1]) best = [t, w(t)];
  const most = (a, b) => { let k = 0; for (let t = a; t <= b; t += 0.01) k = Math.max(k, w(t)); return k; }; return best && most(from, best[0]) > best[1] * 1.03 && most(best[0], 0.97) > best[1] * 1.03 ? best[0] : null;
}
// half：胴を、くびれを境に上（胸側）と下（腰側）に分けて合わせる
function refitBody(T, views, half = false) {
  const { positions: P0, index: I, own, parts, bare } = T, P = Float32Array.from(P0), n = P.length / 3, box = parts.map(() => [9, 9, -9, -9, 0, 0]); for (let v = 0; v < n; v += 1) { const b = box[own[v]], x = P[v * 3]; b[4] += P[v * 3 + 1]; b[5] += 1; b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], Math.abs(x)); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], Math.abs(x)); }
  const arm = box.map((b) => b[0] * b[2] > 0 && b[3] > 1.75 && b[1] > 0.3 && b[4] / b[5] > 7.7), glove = box.map((b, i) => arm[i] && b[1] > 3.95), skin = box.map((b, i) => !!bare && arm[i] && b[3] > bare), pic = measureBody(partArms(maskOf(views.front)));
  const seen = (f) => { const k = own[I[f * 3]]; return !(arm[k] && !pic.hand && (glove[k] || skin[k])); }, tpl = measureBody(shadow(P0, I, 0, seen));
  const M = shadow(P0, I, 0, seen), cmY = (px) => M.y1 - px / PX, hemT = cmY(tpl.hem + 1), axT = 8.56, free = !!bare && !pic.hand, chestT = tpl.chest / PX, endT = tpl.reach / PX;
  const byChest = chestT / pic.chest, byArm = pic.arms ? endT / pic.reach : byChest, s = free ? byChest : Math.sqrt(byChest * byArm), kx = smooth(sampled((v) => clamp(((at(pic.left, v) + at(pic.right, v)) * s * PX) / (at(tpl.left, v) + at(tpl.right, v)), 0.75, 1.55)), 5), raw = [];
  const kr = pic.arms ? smooth(pic.rad.map((_, j) => { const i = pic.steep ? Math.min(j, Math.round(N * 0.86)) : j, r = pic.rad[i], k = (r * s * PX) / tpl.rad[i]; raw.push(Math.abs(Math.log(k))); return clamp(k, 0.75, 1.6); }), 4) : null;
  // 丈：腕の線から すそ まで
  const lenP = (pic.hem - pic.axis) * s, hemN = clamp(axT - clamp(lenP, (axT - hemT) * 0.72, (axT - hemT) * 1.4), 3, 6.1), Q = (7.6 - hemN) / (7.6 - hemT); raw.push(Math.abs(Math.log(lenP / (axT - hemT))) * 20);
  // 半そで：そでの長さも変える（下に腕の形があるので、すき間はできない）
  const endN = free && pic.arms ? clamp(pic.reach * s, 2.1, 3.5) : 0, stretch = endN ? (endN - 0.95) / (endT - 0.95) : 1;
  const S = views.left || views.right, sp = S && measureSide(maskOf(S)), st = S && measureSide(shadow(P0, I, 2, (f) => !arm[own[I[f * 3]]])), topT = M.y1, vS = (y) => (topT - y) / (topT - hemT), kz = sampled((v) => { const y = mix(axT, hemT, v); return S ? clamp((at(sp.r, vS(y)) * s * PX) / at(st.r, vS(y)), 0.8, 1.4) : 1 + (at(kx, v) - 1) * 0.6; });
  // 上下に分けるとき：選んだ形の高さ e → 絵の高さ。境目（くびれ）を、絵の境目の高さへ動かす。無い服は、まん中あたりで分ける（高さは動かさない）
  const wT = half && waist(tpl), wP = half && waist(pic), cutT = wT && wP ? wT : 0.6, cutP = wT && wP ? clamp(wP, wT - 0.1, wT + 0.1) : 0.6, high = (e) => (e < cutT ? (e / cutT) * cutP : cutP + ((e - cutT) / (1 - cutT)) * (1 - cutP));
  // すその丸みや切れ込みで、下の数行だけ細く写る。横の輪郭が終わる高さより下は、そこの幅のままとみなす（すそがしぼまないように）
  // 幅が急に飛ぶ所は、胴に触れている そで まで数えた所。境目から上下へたどり、飛ぶ前の幅のままにする
  const calm = (l, from) => { const o = [...l], S = o.length - 1, mid = Math.round(from * S), back = Math.round(S * 0.03); for (const d of [1, -1]) { let stop = null; for (let i = mid + d; i >= 0 && i <= S; i += d) { if (stop === null && l[i] > l[clamp(i - d * back, 0, S)] * 1.3 && (i - mid) * d > back) { let j = i; while ((j - mid) * d > 0 && Math.abs(l[j] - l[j - d]) > l[mid] * 0.012) j -= d; stop = l[j]; for (let q = j; q !== i; q += d) o[q] = stop; } if (stop !== null) { if (l[i] <= stop * 1.08) stop = null; else o[i] = stop; } } } return o; };
  const held = (m, from) => [m.left, m.right].map((l0) => { const l = calm(l0, from); let k = 0; for (let t = 0.8; t <= 1; t += 0.005) k = Math.max(k, at(l, t)); let e = 1; while (e > 0.8 && at(l, e) < k * 0.94) e -= 0.005; const o = [...l]; for (let i = Math.ceil(e * (o.length - 1)); i < o.length; i += 1) o[i] = at(l, e); return o; }), pW = half ? held(pic, cutP) : [pic.left, pic.right], tW = half ? held(tpl, cutT) : [tpl.left, tpl.right];
  const pitE = (pic.pit - pic.axis) / (pic.hem - pic.axis);
  // 幅：上は なめらかに、下（すそ）は絵の輪郭にぴったり。境目では、両方を同じ幅にする
  const span = (e, p) => ((at(pW[0], p) + at(pW[1], p)) * s * PX) / (at(tW[0], e) + at(tW[1], e)), placeY = (y0, e) => { const y = y0 < 7.6 ? 7.6 - (7.6 - y0) * Q : y0; return half ? mix(y, axT - high(e) * (axT - hemN), soft(8.3 - y0, 0, 0.9)) : y; }, rowOf = (y) => clamp((axT - y) / (axT - hemN), 0, 1);
  const wideAt = half && sampled((e) => span(e, rowOf(placeY(axT - e * (axT - hemT), e)))), upW = half && smooth(wideAt.map((k) => clamp(k, 0.75, 1.55)), 5), lowW = half && smooth(wideAt.map((k) => clamp(k, 0.7, 2)), 1), kw = half && sampled((e) => mix(at(upW, e), at(lowW, e), soft(e, cutT - 0.06, cutT + 0.06)));
  // 胸側の胴の端：わきより上は、絵では胴とそで がつながっている。そで と色がちがう服は、そで でない色が終わる所までを胴とする。[左, 右]（高さごとの、幅に対する割合）
  const trunkEdge = half && pic.twoTone && pic.sleeve ? [-1, 1].map((d, i) => { const { width: W, height: H, data } = views.front, w0 = at(pW[i], 0.2), y0 = Math.floor(pic.axis - pic.H * 0.04), y1 = pic.pit, raw = []; for (let y = y0; y <= y1; y += 1) { let run = 0, end = 0; for (let k = 0; k < w0 * 1.05; k += 1) { const o = (y * W + Math.floor(pic.cx + d * k)) * 4, far = data[o + 3] > 127 && Math.hypot(data[o] - pic.sleeve[0], data[o + 1] - pic.sleeve[1], data[o + 2] - pic.sleeve[2]) > 60; run = far ? run + 1 : 0; if (run >= W * 0.02) end = k; } raw.push(end ? clamp(end / w0, 0.62, 1) : 1); } const R = Math.round(H * 0.02), mid = raw.map((_, j) => median(raw.slice(Math.max(0, j - R), j + R + 1))); return (row) => { const j = row * H - y0; return j < 0 ? 1 : at(mid, Math.min(1, j / (mid.length - 1))) * (1 - soft(j, mid.length, mid.length + R)) + soft(j, mid.length, mid.length + R); }; }) : null;
  const inked = (u, w) => { const { width: W, height: H, data } = views.front; return data[(clamp(Math.floor((w + 0.006) * H), 0, H - 1) * W + clamp(Math.floor(u * W), 0, W - 1)) * 4 + 3] > 127; };
  const uv = new Float32Array(n * 2), side = null, plain = new Uint8Array(n), cls = new Uint8Array(n), tc = tpl.cx / PX + M.x0;
  for (let v = 0; v < n; v += 1) {
    const k = own[v]; let [x, y, z] = P.subarray(v * 3, v * 3 + 3); const sg = x < 0 ? 1 : 0, a = Math.abs(x), e = (axT - y) / (axT - hemT);
    if (arm[k]) {
      const t = (a - chestT) / (endT - chestT), G = pic.A?.[sg], F = tpl.A[sg], hid = (glove[k] || skin[k]) && !pic.hand; cls[v] = glove[k] ? 2 : 1; plain[v] = hid || !G ? 1 : 0;
      if (G) { const l = pic.len[sg] * Math.max(-0.25, Math.min(0.95, t)), q = clamp(((M.y1 - y) * PX - tpl.axis - at(F.c, t)) / at(F.r, t), -1, 1) * 0.9, o = at(G.c, t) + q * at(G.r, t), d = sg ? -1 : 1; uv[v * 2] = (pic.cx + d * (pic.ox + pic.dir[0] * l) - d * pic.dir[1] * o) / pic.W; uv[v * 2 + 1] = (pic.axis + pic.dir[1] * l + pic.dir[0] * o) / pic.H; }
      if (kr && !glove[k] && !(skin[k] && free)) { const g = mix(1, at(kr, t), soft(a, 0.9, 1.5) * (pic.hand ? 1 - soft(a, 4.1, 4.4) : 1)); y = axT + (y - axT) * g; z = -0.2 + (z + 0.2) * g; }
      if (endN && !skin[k]) x = Math.sign(x) * (a > 0.95 ? 0.95 + (a - 0.95) * stretch : a);
    } else {
      const i = x < tc ? 0 : 1, y2 = placeY(y, e), eP = half && e > 0 ? rowOf(y2) : e; const row = (e > 0 ? mix(pic.axis, pic.hem, clamp(eP, 0, 1) * 0.985) : pic.axis * (1 - clamp((y - axT) / (Math.max(9.2, M.y1) - axT), 0, 0.96))) / pic.H, own1 = tpl.edge(((M.y1 - y) * PX) / tpl.H)[i], own2 = pic.edge(row)[i]; // 首まわりは、絵の えり の幅に合わせる
      const low = pic.twoTone ? (pic.pit + pic.H * 0.02) / pic.H : 0; const hT = Math.max(0.2, Math.min(at(tW[i], e), e < 0 ? own1 : 1e9) / PX), hP = half && eP > 0.8 ? at(pW[i], eP) : Math.min(at(pW[i], eP) * (half && !pic.twoTone ? 1 + 0.22 * soft(pitE - eP, 0, 0.14) : 1), own2) /* そでぐりは、わきより上で外へ広がる */, q0 = clamp((x - tc) / hT, -1, 1) * 0.93, q = trunkEdge ? q0 * mix(1, trunkEdge[i](row) * 0.96, soft(Math.abs(q0), 0.3, 0.9)) : e > 0 && low > row ? q0 * (1 - 0.16 * soft(Math.abs(q0), 0.5, 0.93)) : q0; /* わきの高さの横は、絵では そで にかくれている。そで の色を写さないように、少し内がわを使う */ const u = (pic.cx + q * hP) / pic.W; let w = row; if (half && eP > 0.8) for (const lim = row - 0.12; w > lim && !inked(u, w);) w -= 0.004; uv[v * 2] = u; uv[v * 2 + 1] = w; // 絵の輪郭の外に出たら、上へ戻って服の色を使う
      const up = 1 - soft(y, 8.35, 9.15), gx = mix(1, at(half ? kw : kx, e), up), gz = mix(1, at(kz, e), up); x *= gx; z = -0.02 + (z + 0.02) * gz; y = y2;
    }
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
  }
  // 直せる範囲をこえている所（利用者に、理由として見せる）
  const why = [], long = lenP / (axT - hemT), sleeve = pic.arms ? byArm / byChest : 9; if (long > 1.75 || long < 0.55) why.push('丈'); if (!pic.arms) why.push('そで'); else if (free ? pic.reach * s > 3.9 : sleeve > 1.45) why.push('そでの長さ'); if (raw.reduce((t, r) => t + r, 0) / raw.length > 0.5) why.push('そでの太さ');
  return { P, uv, side, plain, cls, why, tilt: { sl: pic.arms ? pic.sl : 0, out: pic.arms && pic.sl > 0.9 ? clamp(pic.ox * s - SHOULDER[0], 0, 0.4) : 0, pit: pic.twoTone ? axT - ((pic.pit - pic.axis) / (pic.hem - pic.axis)) * (axT - hemN) : 99, wide: (tpl.chest / PX) * kx[0] }, info: { cut: half && [cutT, cutP, !!(wT && wP)], sleeve, long, far: raw.reduce((t, r) => t + r, 0) / raw.length, hand: pic.hand, arms: pic.arms, tilt: pic.sl, s, Q, stretch, kx: [kx[0], kx[40], kx[80]], kr: kr && [kr[10], kr[40], kr[75]] } };
}

// くらべるための姿（画面にも書き出しにも使わない）：両腕を、絵と同じ角度に下ろし、正面を +X に向ける。絵に無い手は、くらべないのではずす
const SHOULDER = [0.95, 8.56];
export const gauge = (front) => measureBody(front.m ? front : partArms(maskOf(front))); // 身体の服の、腕の長さ・胴の幅・丈を測る
export const tiltOf = (front) => { const m = measureBody(partArms(maskOf(front))); return { sl: m.arms ? m.sl : 0, hand: m.hand }; };
export function lookBody({ positions: P, normals: N, index: I, uvs: U, cls, bare }, { sl, out = 0, pit = 99, wide = 1 }) {
  const a = Math.atan(sl), q = new Float32Array(P.length), turn = (v) => (cls[v] ? soft(Math.abs(P[v * 3]), SHOULDER[0] - 0.35, SHOULDER[0] + 0.45) * a : 0), spin = (x, y, z, t, s) => [Math.cos(t) * x + s * Math.sin(t) * y, Math.cos(t) * y - s * Math.sin(t) * x, z];
  for (let v = 0; v < P.length / 3; v += 1) { const s = Math.sign(P[v * 3]) || 1, [x, y, z] = spin(P[v * 3] - s * SHOULDER[0], P[v * 3 + 1] - SHOULDER[1], P[v * 3 + 2], turn(v), s); q.set([z, y + SHOULDER[1], -(x + s * (SHOULDER[0] + (out * turn(v)) / (a || 1)))], v * 3); }
  const index = [], normals = [], uvs = [], arm = [], skip = []; for (let f = 0; f < I.length; f += 3) { if (bare[I[f]] && bare[I[f + 1]] && bare[I[f + 2]]) continue; arm.push(cls[I[f]] ? 1 : 0); skip.push([0, 1, 2].some((e) => { const v = I[f + e]; return !cls[v] && P[v * 3 + 1] > pit && P[v * 3 + 1] < 8.7 && Math.abs(P[v * 3]) > wide * 0.86; }) ? 1 : 0); for (let e = 0; e < 3; e += 1) { const v = I[f + e], s = Math.sign(P[v * 3]) || 1, [x, y, z] = spin(N[(f + e) * 3], N[(f + e) * 3 + 1], N[(f + e) * 3 + 2], turn(v), s); index.push(v); normals.push(z, y, -x); uvs.push(U[(f + e) * 2], U[(f + e) * 2 + 1]); } }
  const used = new Map(), positions = [], idx = index.map((v) => { if (!used.has(v)) { used.set(v, used.size); positions.push(q[v * 3], q[v * 3 + 1], q[v * 3 + 2]); } return used.get(v); }); return { positions: Float32Array.from(positions), index: Uint32Array.from(idx), normals: Float32Array.from(normals), uvs: Float32Array.from(uvs), arm, skip, from: [...used.keys()] };
}

// 足の服のくらべるための姿：正面を +X に向ける。絵に無い脚やくつは、くらべないのではずす
export function lookLeg({ positions: P, normals: N, index: I, uvs: U, bare, cls }, { line, off, floor, legs } = {}) {
  const index = [], normals = [], uvs = [], arm = [], cloth = [], limb = [], used = new Map(), positions = [];
  for (let f = 0; f < I.length; f += 3) { if (bare[I[f]] && bare[I[f + 1]] && bare[I[f + 2]]) continue; arm.push(1); limb.push(legs && (cls[I[f]] === 1 || cls[I[f]] === 2) ? 1 : 0); cloth.push(cls[I[f]] === 0 || (cls[I[f]] === 3 && (line || floor)) ? 1 : 0); for (let e = 0; e < 3; e += 1) { const v = I[f + e], n = (f + e) * 3; if (!used.has(v)) { used.set(v, used.size); positions.push(P[v * 3 + 2], P[v * 3 + 1], -P[v * 3]); } index.push(used.get(v)); normals.push(N[n + 2], N[n + 1], -N[n]); uvs.push(U[(f + e) * 2], U[(f + e) * 2 + 1]); } }
  return { positions: Float32Array.from(positions), index: Uint32Array.from(index), normals: Float32Array.from(normals), uvs: Float32Array.from(uvs), arm, hem: (line || floor) && { line, cloth, off, floor, limb }, from: [...used.keys()] };
}

// ---------- 足を測る ----------
// 脚と脚の間に囲まれて残った白い背景と、足もとの薄い影を消す
export function openLegs({ width: W, height: H, data: D }) {
  const n = W * H, on = (i) => D[i * 4 + 3] > 127, low = (i) => Math.min(D[i * 4], D[i * 4 + 1], D[i * 4 + 2]), high = (i) => Math.max(D[i * 4], D[i * 4 + 1], D[i * 4 + 2]), id = new Uint8Array(n); let body = 0; for (let i = 0; i < n; i += 1) if (on(i)) body += 1;
  for (let s = 0; s < n; s += 1) {
    if (id[s] || !on(s) || low(s) <= 240) continue; const part = [s]; id[s] = 1; let x0 = W, x1 = 0, y0 = H, y1 = 0, xs = 0, far = 0; for (let q = 0; q < part.length; q += 1) { const i = part[q], x = i % W, y = (i / W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); xs += x; far += 254 - low(i); for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < n && !id[j] && on(j) && low(j) > 240) { id[j] = 1; part.push(j); } }
    if (Math.abs(xs / part.length / W - 0.5) > 0.1 || y1 - y0 < H * 0.12 || x1 - x0 > W * 0.45 || y1 - y0 < (x1 - x0) * 0.9 || (y1 < H * 0.4 && !part.some((i) => i + W < n && !on(i + W))) || far / part.length > 5 || part.length > body * 0.25) continue; // まん中にあり、縦に長く、紙のように真っ白な所だけ
    for (let near = part.slice(), step = 0; step < Math.max(3, Math.round(H * 0.007)); step += 1) { const next = []; for (const i of near) { const x = i % W; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < n && !id[j] && on(j) && low(j) > 205 && high(j) - low(j) < 22) { id[j] = 1; next.push(j); part.push(j); } } near = next; } // ふちのぼけた所も、少しだけ追いかける
    for (const i of part) { const x = i % W, y = (i / W) | 0; for (let v = Math.max(0, y - 2); v <= Math.min(H - 1, y + 2); v += 1) for (let u = Math.max(0, x - 2); u <= Math.min(W - 1, x + 2); u += 1) { const j = v * W + u; if (low(j) > 170) D[j * 4 + 3] = 0; } }
  }
  // 脚のふちに残った、白い小さなかけら
  id.fill(0); for (let s = 0; s < n; s += 1) { if (id[s] || !on(s) || low(s) <= 222) continue; const part = [s]; id[s] = 1; let edge = 0, xs = 0, ys = 0; for (let q = 0; q < part.length; q += 1) { const i = part[q], x = i % W; xs += x; ys += (i / W) | 0; let open = false; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) { if (j < 0 || j >= n) continue; if (!on(j)) open = true; else if (!id[j] && low(j) > 222) { id[j] = 1; part.push(j); } } if (open) edge += 1; } if (part.length < body * 0.002 && edge > part.length * 0.25 && Math.abs(xs / part.length / W - 0.5) < 0.22 && ys / part.length > H * 0.3) for (const i of part) D[i * 4 + 3] = 0; }
  // 影：下のほうで、背景につながっている、薄くて色みの無い所。白いくつを消さないように、色のなだらかな所だけ
  const from = Math.floor(H * 0.86), pale = (i) => on(i) && low(i) > 172 && high(i) - low(i) < 30, queue = [], gone = new Uint8Array(n), take = (i) => { if (!gone[i] && pale(i)) { gone[i] = 1; queue.push(i); } };
  for (let y = from; y < H; y += 1) for (let x = 0; x < W; x += 1) { const i = y * W + x; if (on(i) && (x === 0 || x === W - 1 || y === H - 1 || !on(i - 1) || !on(i + 1) || !on(i - W))) take(i); }
  for (let q = 0; q < queue.length; q += 1) { const i = queue[q], x = i % W; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= from * W && j < n && Math.abs(low(j) - low(i)) < 12) take(j); }
  let left = 0; for (let i = from * W; i < n; i += 1) if (on(i) && !gone[i]) left += 1; if (queue.length > body * 0.002 && left > queue.length * 0.8) for (const i of queue) D[i * 4 + 3] = 0;
}
// 余白がなくなるまで切りつめる
export function trim(v) { const { width: W, height: H, data: D } = v; let x0 = W, x1 = -1, y0 = H, y1 = -1; for (let i = 0; i < W * H; i += 1) if (D[i * 4 + 3] > 127) { const x = i % W, y = (i / W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } if (x1 < 0 || (x0 < 2 && y0 < 2 && x1 > W - 3 && y1 > H - 3)) return; const w = x1 - x0 + 1, h = y1 - y0 + 1, o = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y += 1) o.set(D.subarray(((y + y0) * W + x0) * 4, ((y + y0) * W + x0 + w) * 4), y * w * 4); v.width = w; v.height = h; v.data = o; }
// ズボンの絵に、くつが描かれているか。すその先で、太くなる・丸くなる・色が変わる のどれか
function shod({ data: D }, m) {
  const { W, H, legs } = m, w = (a, b) => { const l = []; for (let y = Math.floor(H * a); y < H * b; y += 1) if (legs[y]) l.push(legs[y][0][1] - legs[y][0][0], legs[y][1][1] - legs[y][1][0]); return l; }, tone = (a, b) => { const c = [0, 0, 0]; let n = 0; for (let y = Math.floor(H * a); y < H * b; y += 1) if (legs[y]) for (const [p, q] of legs[y]) for (let x = Math.round(mix(p, q, 0.3)); x < mix(p, q, 0.7); x += 2) { const i = (y * W + x) * 4; if (D[i + 3] < 128) continue; n += 1; for (let e = 0; e < 3; e += 1) c[e] += D[i + e]; } return c.map((v) => v / (n || 1)); };
  const up = w(0.76, 0.88), end = w(0.9, 1), tip = w(0.985, 1), a = tone(0.76, 0.88), b = tone(0.94, 0.985); if (!up.length || !end.length) return true; const big = Math.max(...end) / median(up), flat = tip.length ? median(tip) / Math.max(...end) : 0, far = Math.hypot(...a.map((v, i) => v - b[i])); return { big, flat, far, on: big > 1.22 || flat < 0.55 || far > 34 };
}
const thick = (l) => l.reduce((m, r) => (r[1] - r[0] > m[1] - m[0] ? r : m)); // いちばん太い所（しっぽや飾りを、脚と取りちがえない）
function measureLeg(M) {
  const { W, H } = M, rows = Array.from({ length: H }, (_, y) => runsOf(M, y)), cx = median(rows.filter((r) => r.length).map((r) => (r[0][0] + r.at(-1)[1]) / 2)), out = rows.map((r) => (r.length ? [cx - r[0][0], r.at(-1)[1] - cx] : [0, 0])), wide = out.map((o) => (o[0] + o[1]) / 2), waist = median(wide.slice(Math.floor(H * 0.02), Math.ceil(H * 0.07) + 1));
  const legs = rows.map((r) => { const l = r.filter((s) => (s[0] + s[1]) / 2 < cx), e = r.filter((s) => (s[0] + s[1]) / 2 >= cx); return l.length && e.length && e[0][0] > l.at(-1)[1] && l.at(-1)[1] < cx + W * 0.06 && e[0][0] > cx - W * 0.06 ? [thick(l), thick(e)] : null; });
  let crotch = -1, ok = 0; for (let y = H - 1; y > H * 0.2; y -= 1) { ok += legs[y] ? 1 : 0; if (legs[y] && ok / (H - y) > 0.85) crotch = y; } if (crotch > H * 0.93) crotch = -1; const fill = wide.map((w, y) => (crotch > 0 && y > crotch && legs[y] ? (legs[y][0][1] - legs[y][0][0] + legs[y][1][1] - legs[y][1][0]) / 2 : w)); // 足を開いて立つ絵でも、すそで細くなるのがわかるように、すき間を除いた幅で見る
  // すそ：そこから下が、ずっと細くなる所
  const g = Math.max(2, Math.round(H * 0.02)); let hem = -1, drop = 0; for (let y = Math.floor(H * 0.2); y < H * 0.93; y += 1) { let next = 0; for (let q = y + g; q < Math.min(H, y + g + H * 0.14); q += 1) next = Math.max(next, fill[q]); const d = (fill[y] - next) / fill[y]; if (d > drop + 0.004) { drop = d; hem = y; } } if (drop < 0.09) hem = -1; if (hem > 0) { while (hem < H - 1 && fill[hem + 1] > fill[hem] * 0.97) hem += 1; } if (hem > H * 0.86 && crotch < 0) hem = -1; // スカートだけの絵の、丸いすそ
  const leg = (s) => close((t) => { const y = Math.min(H - 1, Math.round(t * (H - 1))), l = legs[y] || (crotch > 0 && y > crotch ? legs[y + 1] || legs[y - 1] : null); const [a, b] = l ? l[s] : s ? [cx, cx + out[y][1]] : [cx - out[y][0], cx]; return [(a + b) / 2 - cx, Math.max(1, (b - a) / 2)]; }), cols = (l) => [0, 1].map((i) => l.map((q) => q[i])); // 左右の脚の [まん中, 太さ]
  return { rows: legs, cx, W, H, waist, wide, crotch, hem, left: close((t) => out[Math.min(H - 1, Math.round(t * (H - 1)))][0]), right: close((t) => out[Math.min(H - 1, Math.round(t * (H - 1)))][1]), legs: [cols(leg(0)), cols(leg(1))] };
}
// すその線：脚まで描かれた絵で、脚の前の所の、服と脚の色が切りかわる高さ（すそは、横のほうが低く描かれることが多い）。[脚の前, 横, 脚の外がわまでの幅]。割合で返す
function hemLine({ width: W, height: H, data: D }, m) {
  const y0 = m.hem, half = Math.max(...[y0 + Math.round(H * 0.05), y0 + Math.round(H * 0.08)].map((y) => { const r = m.rows[Math.min(H - 1, y)]; return r ? Math.max(m.cx - r[0][0], r[1][1] - m.cx) : m.wide[Math.min(H - 1, y)]; })), tone = (a, b) => { const c = [0, 0, 0]; let n = 0; for (let y = Math.max(0, Math.round(a)); y <= Math.min(H - 1, Math.round(b)); y += 1) for (let x = Math.max(0, Math.round(m.cx - half)); x < Math.min(W, m.cx + half); x += 2) { const i = (y * W + x) * 4; if (D[i + 3] < 128) continue; n += 1; for (let e = 0; e < 3; e += 1) c[e] += D[i + e]; } return n ? c.map((v) => v / n) : null; }, gap = (a, b) => Math.hypot(...a.map((v, e) => v - b[e]));
  let y = y0, most = 25; for (let q = y0 - Math.round(H * 0.08); q <= y0; q += 1) { const up = tone(q - H * 0.04, q - H * 0.004), down = tone(q + H * 0.004, q + H * 0.04); if (up && down && gap(up, down) > most) { most = gap(up, down); y = q; } } // 上と下で、色がいちばんちがう高さ
  return [y / H, y0 / H, half / W];
}
// 横の絵の、すその高さ（しっぽは見ない）。見つからなければ -1
function sideHem(M) { const H = M.H, w = Array.from({ length: H }, (_, y) => { const r = runsOf(M, y); if (!r.length) return 1; const q = thick(r); return q[1] - q[0] + 1; }), g = Math.max(2, Math.round(H * 0.02)); let hem = -1, drop = 0; for (let y = Math.floor(H * 0.15); y < H * 0.8; y += 1) { const d = 1 - Math.max(...w.slice(y + g, y + g + Math.round(H * 0.1))) / w[y]; if (d > drop + 0.004) { drop = d; hem = y; } } return drop > 0.12 ? hem / H : -1; }
// 絵のすその線。横の位置（0〜1）ごとに、いちばん下の高さ（0〜1）
function floorOf({ W, H, m }) {
  const low = Array.from({ length: 81 }, (_, i) => { const x = Math.min(W - 1, Math.round((i / 80) * (W - 1))); for (let y = H - 1; y >= 0; y -= 1) if (m[y * W + x]) return y / (H - 1); return -1; }), ok = low.map((v, i) => [v, i]).filter((q) => q[0] > 0.6); if (!ok.length) return [1, 1];
  const l = smooth(low.map((v, i) => (v > 0.6 ? v : ok.reduce((a, q) => (Math.abs(q[1] - i) < Math.abs(a[1] - i) ? q : a))[0])), 2); return l;
}
// 腰の服の幅。すその丸みで急に細くなった所は、細くなる前の幅のままにする
const heldHem = (l) => { const o = [...l], S = o.length - 1, step = Math.max(2, Math.round(S * 0.03)); let i = S; while (i > S * 0.75 && (o[i - step] - o[i]) / o[i - step] > 0.02) i -= 1; for (let q = i; q <= S; q += 1) o[q] = o[i]; return o; };
// three：腰（服のすそまで）・脚・くつ に分けて合わせてから、境目をそろえる
function refitLeg(T, views, base, three = false) {
  const { positions: P0, index: I, own, parts } = T, P = Float32Array.from(P0), n = P.length / 3, box = parts.map(() => [9, -9, 9, -9]); for (let v = 0; v < n; v += 1) { const b = box[own[v]]; b[0] = Math.min(b[0], P[v * 3]); b[1] = Math.max(b[1], P[v * 3]); b[2] = Math.min(b[2], P[v * 3 + 1]); b[3] = Math.max(b[3], P[v * 3 + 1]); }
  const limb = box.map((b) => b[0] * b[1] > 0 && b[2] < 3.4 && (Math.abs((b[0] + b[1]) / 2) < 1.3 || b[3] < 2.4)), trouser = parts.map((p) => p.w === weights.pants), pic = measureLeg(maskOf(views.front)), skirt = /skirt$/.test(base), foot = box.map((b, i) => limb[i] && b[3] < 1.6), short = !skirt && limb.some((l, i) => l && !foot[i] && box[i][3] > 2.2), onlySkirt = (skirt && pic.crotch < 0 && pic.hem < 0) || (short && pic.hem < 0 && pic.crotch > pic.H * 0.42), shoe = skirt || short || pic.crotch < 0 ? null : shod(views.front, { ...pic, legs: pic.rows }), noShoe = !!shoe && !shoe.on, use = (f) => !(onlySkirt && limb[own[I[f * 3]]]) && !(noShoe && foot[own[I[f * 3]]]); // onlySkirt：スカートや短パンだけの絵　noShoe：くつの無いズボンの絵
  const M = shadow(P0, I, 0, use), tpl = measureLeg(M), long = !skirt && !short, cuff = long && !noShoe && tpl.hem > tpl.H * 0.75 && pic.hem > pic.H * 0.72 ? [tpl.hem / tpl.H, pic.hem / pic.H] : null, top = M.y1, bot = top - M.H / PX, layered = !long && (tpl.hem > 0 || onlySkirt), hemPxT = onlySkirt ? tpl.H - 1 : tpl.hem, hemT = top - hemPxT / PX, both = layered && (pic.hem > 0 || onlySkirt), hemPxP = onlySkirt ? pic.H - 1 : pic.hem, sw = tpl.waist / PX / pic.waist, sy = onlySkirt ? sw : (top - bot) / pic.H;
  const legsTop = Math.min(9, ...box.filter((b, i) => limb[i] && b[3] > 2.2).map((b) => b[3])), pivot = skirt ? 6.2 : T.fork, want = top - hemPxP * sy, hemN = both ? clamp(want, Math.max(0.35, hemT - (pivot - hemT) * 0.5), Math.min(short ? 9 : legsTop - 0.35, hemT + (pivot - hemT) * (short ? 0.75 : 0.4))) : hemT, lift = short ? Math.max(0, hemN + 0.35 - legsTop) : 0, Q = (pivot - hemN) / (pivot - hemT), raw = both ? [Math.abs(Math.log((top - Math.min(want, top - 0.3)) / (top - hemT))) * 20] : [];
  // 選んだ形の高さ（0＝上、1＝下）→ 画像の高さ。長ズボン（long）のすそは、くつとの境目の目印にだけ使い、丈は変えない
  const hT = hemPxT / (tpl.H - 1), hP = hemPxP / (pic.H - 1), turnT = !skirt && tpl.crotch > 0 && pic.crotch > 0 ? [tpl.crotch / tpl.H, pic.crotch / pic.H] : null, marks = [[0, 0], ...(turnT ? [turnT] : []), ...(both && !onlySkirt && (!turnT || (hT > turnT[0] && hP > turnT[1])) ? [[hT, hP]] : []), ...(cuff && (!turnT || (cuff[0] > turnT[0] && cuff[1] > turnT[1])) ? [cuff] : []), [1, 1]], toPic = (t) => { t = clamp(t, 0, 1); for (let i = 1; i < marks.length; i += 1) if (t <= marks[i][0]) return mix(marks[i - 1][1], marks[i][1], (t - marks[i - 1][0]) / (marks[i][0] - marks[i - 1][0] || 1)); return 1; };
  // しっぽや飾りが重なって、片脚だけ太く写った所は、もう片方の太さにする（内がわのふちは動かさない）
  if (three && pic.crotch > 0) { const [a, b] = pic.legs; for (let i = 0; i < a[1].length; i += 1) for (const [p, q, d] of [[a, b, -1], [b, a, 1]]) if (p[1][i] > q[1][i] * 1.25 && q[1][i] > pic.waist * 0.2) { const w = q[1][i] * 1.05; p[0][i] -= d * (p[1][i] - w); p[1][i] = w; } }
  if (three && onlySkirt) for (const l of pic.legs) l[1] = heldHem(l[1]);
  const open = three && onlySkirt, gP = open ? [heldHem(pic.left), heldHem(pic.right)] : [pic.left, pic.right];
  const outT = (t) => (at(tpl.left, t) + at(tpl.right, t)) / 2, outP = (t) => (at(gP[0], t) + at(gP[1], t)) / 2, legOf = (m, t) => (at(m.legs[0][1], t) + at(m.legs[1][1], t)) / 2, ratio = (a, b, lo, hi) => { const k = (a * sw * PX) / b; raw.push(Math.abs(Math.log(k))); return clamp(k, lo, hi); };
  const last = both ? hT : 1; let kx = smooth(sampled((t) => ratio(outP(toPic(Math.min(t, last * 0.98))), outT(Math.min(t, last * 0.98)), 0.72, skirt ? 2.3 : 1.6)), 3); const bare = !(onlySkirt || (skirt && pic.crotch < 0)), kl = bare || (onlySkirt && !skirt) ? smooth(sampled((t) => ratio(legOf(pic, toPic(t)), legOf(tpl, t), 0.6, 1.5)), 4) : sampled(() => 1);
  let kr = null; const ring = box.map((b, i) => three && !limb[i] && b[3] - b[2] < 0.7 && Math.abs(b[0] + b[1]) < 0.1 && b[1] * PX > outT((top - (b[2] + b[3]) / 2) / (top - bot)) * 0.92); // 腰に巻いた帯
  if (three) { // 仕上がりの輪郭をもう一度測り、腰まわりの段のように、絵より張り出した所・足りない所だけを直す
    const wide = (k) => { const Q0 = Float32Array.from(P0); for (let v = 0; v < n; v += 1) if (!limb[own[v]]) { const t = (top - P0[v * 3 + 1]) / (top - bot); Q0[v * 3] *= mix(1, at(k, t), soft(t, 0, 0.06)); } const m = measureLeg(shadow(Q0, I, 0, (f) => !limb[own[I[f * 3]]] && !ring[own[I[f * 3]]])); return (t) => (at(m.left, t / endT) + at(m.right, t / endT)) / 2; }, endT = clamp((top - Math.min(...box.filter((b, i) => !limb[i]).map((b) => b[2]))) / (top - bot), 0.1, 1), stop = long ? tpl.crotch / tpl.H - 0.02 : last * 0.98;
    for (let turn = 0; turn < 3; turn += 1) { const w = wide(kx); kx = smooth(kx.map((k, i) => { const t = Math.min(i / N, stop), go = clamp((outP(toPic(t)) * sw * PX) / w(t), 0.8, 1.2); return i / N > stop && long ? k : clamp(k * go ** 0.8, 0.6, 2.4); }), 1); }
    const rs = ring.map((on, i) => { if (!on) return null; const m = shadow(P0, I, 0, (f) => own[I[f * 3]] === i), w = measureLeg(m); return (t) => clamp((outP(toPic(t)) * sw * PX * 1.02) / ((at(w.left, ((m.y1 - top + t * (top - bot)) * PX) / m.H) + at(w.right, ((m.y1 - top + t * (top - bot)) * PX) / m.H)) / 2), 0.7, 1.4); }); kr = (k, t) => rs[k](t);
  }
  // 脚とくつ：服で隠れる所を除いて、脚だけの太さをくらべる。高さは、服のすそ → くつの上 → 足の裏 の順にそろえる
  const own3 = three && both && !onlySkirt && limb.some((l, i) => l && !foot[i]), tN = (top - hemN) / (top - bot), Mb = own3 && shadow(P0, I, 0, (f) => limb[own[I[f * 3]]]), bare3 = own3 && measureLeg(Mb), legT = (t, s, i) => at(bare3.legs[s][i], ((Mb.y1 - top + t * (top - bot)) * PX) / Mb.H) + (i ? 0 : bare3.cx - tpl.cx + (Mb.x0 - M.x0) * PX);
  const footY = own3 && foot.some(Boolean) ? Math.max(...box.filter((b, i) => foot[i]).map((b) => b[3])) : bot, tF = (top - footY) / (top - bot), rF = own3 ? clamp(1 - (footY - bot) / sy / pic.H, hP + 0.12, 0.98) : 1, legPic = (t) => (t >= tF ? mix(rF, 1, (t - tF) / (1 - tF || 1)) : mix(Math.min(hP + 0.015, rF), rF, clamp((t - tN) / (tF - tN || 1), 0, 1)));
  const kL = own3 && smooth(sampled((t) => { const q = Math.max(t, tN + 0.02); return clamp((legOf(pic, legPic(q)) * 2 * sw * PX) / (legT(q, 0, 1) + legT(q, 1, 1)), 0.6, 1.5); }), 3), floor = open && Object.fromEntries(Object.keys(views).filter((k) => views[k]).map((k) => [k, floorOf(maskOf(views[k]))])); // 丸く描かれたすその線は、lay で、まっすぐなすそに合わせる
  const S = views.left || views.right, sp = S && measureSide(maskOf(S), true), Ms = S && shadow(P0, I, 2, use), st = S && measureSide(Ms, true), toward = views.left ? 1 : -1, kz = sampled((t) => { if (!S) return 1 + (at(kx, t) - 1) * 0.6; const q = Math.min(t, 0.86); return clamp((at(sp.r, toPic(q)) * sw * PX) / at(st.r, q), 0.6, 1.6); });
  const line = both && !onlySkirt ? hemLine(views.front, pic) : null, hs = line && S ? sideHem(maskOf(S)) : -1, hemS = hs > 0 && Math.abs(hs - hP) < 0.1 ? hs : line ? (line[0] + line[1]) / 2 : hP, uv = new Float32Array(n * 2), side = S && new Float32Array(n * 2), rear = floor?.back && new Float32Array(n), plain = new Uint8Array(n), cls = new Uint8Array(n), tc = tpl.cx / PX + M.x0, hemAt = (u) => (line ? mix(line[0], line[1], soft(Math.abs(u - pic.cx / pic.W), line[2] * 0.95, line[2] * 1.25)) : hP);
  for (let v = 0; v < n; v += 1) {
    const k = own[v]; let [x, y, z] = P.subarray(v * 3, v * 3 + 3); // くつは、絵でも足もとの所だけから色を取る
    const t = (top - y) / (top - bot), sg = x < 0 ? 0 : 1, sgn = sg ? 1 : -1, low = limb[k] ? 1 : trouser[k] ? 1 - soft(y, T.fork - 0.15, T.fork + 0.5) : 0, shoeOn = foot[k]; cls[v] = shoeOn ? 2 : limb[k] ? 1 : trouser[k] ? 3 : 0;
    const apart = own3 && limb[k], tt = limb[k] && both ? Math.max(t, hT + 0.03) : t, r = apart ? legPic(t) : shoeOn ? 1 - (1 - toPic(tt)) * 0.6 : both && !limb[k] && t <= hT + 0.12 ? Math.min(toPic(tt), hP) : toPic(tt), lt = tpl.legs[sg], lp = pic.legs[sg], one = (l, i, u) => (apart && l === lt ? legT(Math.max(t, tN), sg, i) : at(l[i], u));
    const qLeg = clamp(((x - tc) * PX - one(lt, 0, tt)) / one(lt, 1, tt), -1, 1) * 0.96, uLeg = pic.cx + one(lp, 0, r) + qLeg * one(lp, 1, r), hw = Math.max(0.2, at(x < tc ? tpl.left : tpl.right, t) / PX), uAll = pic.cx + clamp((x - tc) / hw, -1, 1) * 0.97 * at(x < tc ? gP[0] : gP[1], r);
    uv[v * 2] = (low > 0.5 ? uLeg : uAll) / pic.W; uv[v * 2 + 1] = clamp(line && !limb[k] && r > hP - 0.14 ? hP - 0.14 + ((r - hP + 0.14) / 0.14) * (hemAt(uv[v * 2]) * 0.985 - hP + 0.14) : floor && !limb[k] ? lay(floor.front, uv[v * 2], r) : r, 0.006, 0.994); plain[v] = (limb[k] && !bare) || (noShoe && shoeOn) ? 1 : 0;
    if (rear) rear[v] = limb[k] ? uv[v * 2 + 1] : clamp(lay(floor.back, 1 - uv[v * 2], r), 0.006, 0.994);
    if (S) { const zc = Ms.x0 + (st.W / 2 + at(st.c, t)) / PX, q = clamp((z - zc) / (at(st.r, t) / PX), -1, 1) * 0.96; side[v * 2] = 0.5 + (at(sp.c, r) + q * at(sp.r, r) * toward) / sp.W; side[v * 2 + 1] = line && !limb[k] && r > hP - 0.14 ? clamp(hP - 0.14 + ((r - hP + 0.14) / 0.14) * (hemS * 0.985 - hP + 0.14), 0.006, 0.994) : floor && !limb[k] ? clamp(lay(floor[views.left ? 'left' : 'right'], side[v * 2], r), 0.006, 0.994) : uv[v * 2 + 1]; }
    const g = at(apart ? kL : kl, t), gx = ring[k] ? kr(k, t) : at(kx, t), gz = at(kz, t), c = T.legX(y) * sgn, foot1 = shoeOn ? clamp(g, 0.88, 1.2) : g, xl = c + (x - c) * foot1, xa = x * gx; let nx = mix(xa, xl, low); if (low > 0.5 && x * sgn > 0.02) nx = sgn * Math.max(0.02, nx * sgn);
    const zl = limb[k] ? (shoeOn ? z : -0.1 + (z + 0.1) * mix(1, g, 0.8)) : z * mix(1, gz, soft(t, 0, 0.12)); x = mix(x, nx, limb[k] ? 1 : ring[k] ? 1 : soft(t, 0, 0.06)); z = zl; if (!limb[k] && both && y < pivot) y = pivot - (pivot - y) * Q; else if (lift && limb[k] && !shoeOn) y += lift * soft(y, 2.2, legsTop); // 短いズボンの下で、脚が途切れないように
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
  }
  const why = []; if (skirt ? pic.crotch > 0 && pic.hem < 0 : pic.crotch < 0) why.push('スカートとズボンのちがい'); else if (!long && tpl.hem > 0 && pic.hem < 0) why.push('丈'); else if (both) { const k = (top - want) / (top - hemT); if (k > 1.9 || k < 0.52) why.push('丈'); } if (!skirt && !short && pic.crotch > pic.H * 0.42) why.push('丈'); if (raw.reduce((t, r) => t + r, 0) / raw.length > 0.45) why.push('太さ');
  return { P, uv, side, rear, own: !!floor, plain, cls, why, tilt: { floor: floor || null, legs: !!own3, line: line && [...line, hemS], off: !!line && Math.abs(hemN - want) > 0.3 }, info: { three: three && [own3 ? 3 : 1, ring.filter(Boolean).length, +rF.toFixed(2), +tF.toFixed(2), +tN.toFixed(2)], line, shoe, noShoe, want, hemN, far: raw.reduce((t, r) => t + r, 0) / raw.length, crotch: pic.crotch / pic.H, hem: pic.hem / pic.H, tHem: tpl.hem / tpl.H, tCrotch: tpl.crotch / tpl.H, onlySkirt, sw, sy, Q, kx: [kx[8], kx[40]], kl: [kl[50], kl[70]] } };
}

// ---------- 絵を写す ----------
const mostColor = ({ data: D }) => { const n = new Map(); for (let i = 0; i < D.length; i += 32) { if (D[i + 3] < 200) continue; const k = (D[i] >> 5) * 64 + (D[i + 1] >> 5) * 8 + (D[i + 2] >> 5), v = n.get(k) || [0, 0, 0, 0]; v[0] += 1; for (let q = 0; q < 3; q += 1) v[q + 1] += D[i + q]; n.set(k, v); } const v = [...n.values()].sort((a, b) => b[0] - a[0])[0] || [1, 228, 231, 238]; return v.slice(1).map((x) => x / v[0]); };
export function paint(P, I, uvs, normals, R, views, front = 1) {
  const clear = (t) => t && bleed(t, Math.max(2, Math.round(t.height / 150)), 2000, true), A = clear(views.front), B = clear(views.back), L = R.side && clear(views.left || views.right), image = new Uint8ClampedArray(SIZE * SIZE * 4), done = new Uint8Array(SIZE * SIZE), solid = mostColor(views.front).map((c) => c * 0.88 + 6);
  for (const grow of [0, 1]) for (let k = 0; k < I.length; k += 3) {
    const V = [0, 1, 2].map((e) => I[k + e]), t = [0, 1, 2].map((e) => [uvs[k * 2 + e * 2] * SIZE, (1 - uvs[k * 2 + e * 2 + 1]) * SIZE]), flat = V.every((v) => R.plain[v]), sx = Math.sign(P[V[0] * 3] + P[V[1] * 3] + P[V[2] * 3]);
    raster(t, SIZE, SIZE, (x, y, a, b, e) => {
      const o = y * SIZE + x; if (done[o]) return; done[o] = 1; if (flat) return image.set([...solid, 255], o * 4); const m3 = (f) => a * f(0) + b * f(1) + e * f(2), nx = m3((q) => normals[(k + q) * 3]), nz = m3((q) => normals[(k + q) * 3 + 2]) * front, l = Math.hypot(nx, m3((q) => normals[(k + q) * 3 + 1]), nz) || 1, u = clamp(m3((q) => R.uv[V[q] * 2]), 0, 1), v = clamp(m3((q) => R.uv[V[q] * 2 + 1]), 0, 1);
      const w = [Math.max(0, nz / l), Math.max(0, -nz / l), L && (nx / l) * sx > 0 ? (Math.abs(nx) / l) * 0.9 : 0].map((g) => g ** 8), n = w[0] + w[1] + w[2], c = [0, 0, 0], add = (p, g) => { for (let q = 0; q < 3; q += 1) c[q] += p[q] * g; }; if (n < 1e-9) add(pixel(A, u, v), 1); else { if (w[0]) add(pixel(A, u, v), w[0] / n); if (w[1]) add(B ? pixel(B, 1 - u, R.rear ? clamp(m3((q) => R.rear[V[q]]), 0, 1) : v) : pixel(A, u, v), w[1] / n); if (w[2]) add(pixel(L, clamp(m3((q) => R.side[V[q] * 2]), 0, 1), R.own ? clamp(m3((q) => R.side[V[q] * 2 + 1]), 0, 1) : v), w[2] / n); }
      image.set([c[0], c[1], c[2], 255], o * 4);
    }, grow);
  }
  spread(image, done); return image;
}

// 返り値の mesh は、腕を横に広げた姿勢のまま（rest）。画面側で立ち姿に直す
const done = new WeakSet(); // もう下ごしらえをした絵（同じ絵を2回けずらないように）
export function refitWear(base, views, say = () => {}, half = false) {
  say('shape'); const T = restWear(base); if (T.slot === 'body') { const all = views; views = Object.fromEntries(Object.entries(views).filter(([, v]) => v && !done.has(v))); for (const v of Object.values(views)) done.add(v); for (const k of ['front', 'back']) if (views[k]) openGaps(views[k]); for (const k of Object.keys(views)) if (views[k]) peel(views[k]); views = all; } else for (const k of Object.keys(views)) if (views[k] && !done.has(views[k])) { done.add(views[k]); openLegs(views[k]); peel(views[k]); trim(views[k]); } const W = views.front.width / views.front.height; if (W > 5 || W < 0.15) throw new ShapeError('形がうまく読み取れませんでした。服だけがはっきり写った画像を選んでください。');
  const R = T.slot === 'body' ? refitBody(T, views, half) : refitLeg(T, views, base, half);
  const { P } = R, bi = [], bw = []; if (T.lean) { bi.push(...T.bi); bw.push(...T.bw); } else T.own.forEach((k, v) => { for (const [i, g] of T.parts[k].w([P[v * 3], P[v * 3 + 1], P[v * 3 + 2]])) { bi.push(i); bw.push(g); } }); { const s = T.slot === 'body' ? settleSkin(P, T.index, bi, bw) : settleSkirt(P, bi, bw); bi.splice(0, bi.length, ...s.bi); bw.splice(0, bw.length, ...s.bw); }
  say('uv'); const { uvs } = unwrap(P, T.index), index = Uint32Array.from(T.index), normals = cornerNormals(P, index); say('paint');
  return { mesh: { positions: P, index, normals, uvs, bi: Uint8Array.from(bi), bw: Float32Array.from(bw), cls: R.cls, bare: R.plain }, image: paint(P, index, uvs, normals, R, views), notes: [], rest: true, tilt: R.tilt, why: R.why, info: R.info };
}

// ---------- 手での微調整（身体・足） ----------
// 直した形を、横幅 w・厚み d・丈 l・そでや脚の太さ a の倍率で、もう少しだけ変える。面の並びと絵の貼り方は変わらない
export const TUNE = { w: 1, d: 1, l: 1, a: 1 };
export async function tuneWear(mesh, slot, hand) {
  const h = { ...TUNE, ...hand }, r = await toRest(mesh, mesh), P = r.positions, body = slot === 'body', mids = [];
  if (!body) for (let b = 0; b < 14; b += 1) { let lo = 9, hi = 0; for (let v = 0; v < P.length / 3; v += 1) if ((mesh.cls[v] === 1 || (mesh.cls[v] === 3 && P[v * 3 + 1] < 4.6)) && Math.abs(P[v * 3 + 1] - b * 0.4) < 0.55) { const a = Math.abs(P[v * 3]); lo = Math.min(lo, a); hi = Math.max(hi, a); } mids.push(hi ? (lo + hi) / 2 : 0); } // 高さごとの、脚のまん中
  for (let b = 1; b < mids.length; b += 1) mids[b] ||= mids[b - 1]; for (let b = mids.length - 2; b >= 0; b -= 1) mids[b] ||= mids[b + 1]; const legAt = (y) => at(mids, y / 5.2) || 0.92;
  for (let v = 0; v < P.length / 3; v += 1) {
    let [x, y, z] = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]; const c = mesh.cls[v], a = Math.abs(x), sg = Math.sign(x) || 1;
    if (body) { if (c === 1) { const g = mix(1, h.a, soft(a, 0.9, 1.5)); y = 8.56 + (y - 8.56) * g; z = -0.2 + (z + 0.2) * g; } else if (!c) { const up = 1 - soft(y, 8.35, 9.15); x *= mix(1, h.w, up); z *= mix(1, h.d, up); if (y < 7.6) y = 7.6 - (7.6 - y) * h.l; } }
    else { const top = 1 - soft(y, 6.3, 6.75), low = c === 1 ? 1 : c === 3 ? 1 - soft(y, 4.45, 5.1) : 0, leg = sg * Math.max(0.02, legAt(y) + (a - legAt(y)) * h.a); if (c !== 2) { x = mix(x * mix(1, h.w, top), a > 0.02 ? leg : x, low); z = mix(z * mix(1, h.d, top), -0.1 + (z + 0.1) * mix(1, h.a, 0.8), low); } if (!c && y < 6.2) y = Math.max(0.3, 6.2 - (6.2 - y) * h.l); }
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
  }
  const skin = body ? settleSkin(P, mesh.index, mesh.bi, mesh.bw) : settleSkirt(P, mesh.bi, mesh.bw); return stand({ positions: P, index: mesh.index, ...skin, cls: mesh.cls, bare: mesh.bare }, mesh.uvs);
}

// ---------- リュック ----------
export function refitPack(blank, views, say = () => {}) {
  say('shape'); const P0 = blank.positions, I = blank.index, P = Float32Array.from(P0), n = P.length / 3, Mf = shadow(P0, I, 0), Ms = shadow(P0, I, 2), F = maskOf(views.front), S = views.left || views.right, toward = views.left ? -1 : 1, tf = measureSide(Mf), ts = measureSide(Ms), pf = measureSide(F), ps = S && measureSide(maskOf(S)), s = Mf.H / F.H; // 高さをそろえて比べる
  // 部品ごとに分ける。ふたやポケットなどの小さい部品は、形をくずさず、まん中の高さの倍率だけで変える
  const up = Array.from({ length: n }, (_, v) => v), root = (v) => { while (up[v] !== v) v = up[v] = up[up[v]]; return v; }; for (let f = 0; f < I.length; f += 3) { up[root(I[f + 1])] = root(I[f]); up[root(I[f + 2])] = root(I[f]); } const box = new Map(); for (let v = 0; v < n; v += 1) { const r = root(v), b = box.get(r) || [9, -9]; b[0] = Math.min(b[0], P0[v * 3 + 1]); b[1] = Math.max(b[1], P0[v * 3 + 1]); box.set(r, b); }
  const kx = smooth(sampled((t) => clamp((at(pf.r, t) * s) / at(tf.r, t), 0.6, 1.7)), 2), kz = sampled((t) => (S ? clamp((at(ps.r, t) * (Ms.H / ps.H)) / at(ts.r, t), 0.65, 1.6) : 1 + (at(kx, t) - 1) * 0.5)), uv = new Float32Array(n * 2), side = S && new Float32Array(n * 2), top = Mf.y1, high = Mf.H / PX;
  const kMid = median(kx), zMid = median(kz); // 本体は、横のポケットのふくらみにつられないようにする
  for (let v = 0; v < n; v += 1) { const [x, y, z] = P0.slice(v * 3, v * 3 + 3), t = (top - y) / high, r = t, b = box.get(root(v)), whole = b[1] - b[0] > high * 0.6, tm = whole ? t : (top - (b[0] + b[1]) / 2) / high, qx = clamp((x - Mf.x0 - (tf.W / 2 + at(tf.c, t)) / PX) / (at(tf.r, t) / PX), -1, 1), zc = Ms.x0 + (ts.W / 2 + at(ts.c, t)) / PX, qz = clamp((z - zc) / (at(ts.r, t) / PX), -1, 1); uv[v * 2] = 0.5 + (at(pf.c, r) - qx * 0.96 * at(pf.r, r)) / pf.W; uv[v * 2 + 1] = clamp(r, 0.006, 0.994); if (S) { side[v * 2] = 0.5 + (at(ps.c, r) + qz * 0.96 * at(ps.r, r) * toward) / ps.W; side[v * 2 + 1] = uv[v * 2 + 1]; }
    P[v * 3] = x * (whole ? clamp(at(kx, t), kMid * 0.92, kMid * 1.08) : at(kx, tm)); P[v * 3 + 2] = -1.2 + (z + 1.2) * (whole ? clamp(at(kz, t), zMid * 0.92, zMid * 1.08) : at(kz, tm)); }
  const lo = [9, 9, 9], hi = [-9, -9, -9]; P.forEach((p, i) => { lo[i % 3] = Math.min(lo[i % 3], p); hi[i % 3] = Math.max(hi[i % 3], p); }); const k = Math.min(1, 5.6 / (hi[0] - lo[0]), 5 / (hi[1] - lo[1]), 3.8 / (hi[2] - lo[2])); for (let i = 0; i < P.length; i += 3) { P[i] *= k; P[i + 1] = 0.3 + (P[i + 1] - 0.3) * k; P[i + 2] = -1.2 + (P[i + 2] + 1.2) * k; }
  // 絵は、できた形にまっすぐ重ねて写す（高さごとに幅を合わせると、ひもやベルトが折れ曲がる）。絵の輪郭の外に出る所だけ、内側の色を使う
  for (let i = 0; i < 3; i += 1) { lo[i] = 9; hi[i] = -9; } P.forEach((p, i) => { lo[i % 3] = Math.min(lo[i % 3], p); hi[i % 3] = Math.max(hi[i % 3], p); });
  const lay = (q, m, r) => { const c = 0.5 + at(m.c, r) / m.W, w = (0.965 * at(m.r, r)) / m.W; return clamp(q, c - w, c + w); };
  for (let v = 0; v < n; v += 1) { const r = clamp((hi[1] - P[v * 3 + 1]) / (hi[1] - lo[1]), 0.006, 0.994); uv[v * 2] = lay(0.5 - (P[v * 3] - (lo[0] + hi[0]) / 2) / (hi[0] - lo[0]), pf, r); uv[v * 2 + 1] = r; if (S) { side[v * 2] = lay(0.5 + (toward * (P[v * 3 + 2] - (lo[2] + hi[2]) / 2)) / (hi[2] - lo[2]), ps, r); side[v * 2 + 1] = r; } }
  say('uv'); const { uvs } = unwrap(P, I), index = Uint32Array.from(I), normals = cornerNormals(P, index, 0.6); say('paint');
  return { mesh: { positions: P, index, normals, uvs, exact: true }, image: paint(P, index, uvs, normals, { uv, side, plain: new Uint8Array(n) }, views, -1), notes: [] };
}
