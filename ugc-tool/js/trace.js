// 四面図の写し取り：3Dを作るときに使った4方向の絵を、形に合わせて少しずつゆがめ、装備の絵（512×512）に写す
//   外部のAIは使わない。形（ポリゴン）は変えない。絵に写っていない所は、近くの同じ色の所にならって色を合わせる
import { SIZE, raster } from './unwrap.js';
import { spread } from './bake.js';
import { clusters, toLab, toRgb } from './match.js';

export class TraceError extends Error {}
const LEAST = 0.45; // 写せた割合がこれより小さいときは、ちがう絵とみなす
const S = 640, G = 16, A = 1024; // S：見比べる絵の大きさ　G：位置合わせの目の細かさ　A：塗る絵（あとで半分に縮めて、なめらかにする）
const soft = (x, a, b) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
// 見比べ用の色。明るさより、色味のちがいを重く見る（影で暗くなっても、同じ布は同じ色とみなす）
const sign = (L, out, o) => { const k = 50 / (L[0] + 20); out[o] = L[0] * 0.6; out[o + 1] = L[1] * k; out[o + 2] = L[2] * k; }, FAR = [130, 0, 0];
const gap = (a, i, b, j) => (a[i] - b[j]) ** 2 + (a[i + 1] - b[j + 1]) ** 2 + (a[i + 2] - b[j + 2]) ** 2;
function pick(t, x, y, out) { x -= 0.5; y -= 0.5; const x0 = Math.floor(x), y0 = Math.floor(y), dx = x - x0, dy = y - y0; out[0] = out[1] = out[2] = 0; for (let j = 0; j < 2; j += 1) for (let i = 0; i < 2; i += 1) { const w = (i ? dx : 1 - dx) * (j ? dy : 1 - dy), o = (Math.max(0, Math.min(t.height - 1, y0 + j)) * t.width + Math.max(0, Math.min(t.width - 1, x0 + i))) * 4; for (let k = 0; k < 3; k += 1) out[k] += t.data[o + k] * w; } return out; }
const boxOf = (n, on) => { let b = [n, n, 0, 0]; for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) if (on(y * n + x)) { if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; } return b; };
// まわり r 点の中の、いちばん小さい値
function least(a, n, r) { const t = new Float32Array(a.length), out = new Float32Array(a.length); for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) { let m = 1; for (let u = Math.max(0, x - r); u <= Math.min(n - 1, x + r); u += 1) m = Math.min(m, a[y * n + u]); t[y * n + x] = m; } for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) { let m = 1; for (let v = Math.max(0, y - r); v <= Math.min(n - 1, y + r); v += 1) m = Math.min(m, t[v * n + x]); out[y * n + x] = m; } return out; }

// 形の用意
function model({ positions: P, index: I, uvs }) {
  const n = I.length / 3, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], V = (f, k) => { const v = I[f * 3 + k] * 3; return [P[v], P[v + 1], P[v + 2]]; }, key = (v) => v.map((x) => x.toFixed(4)).join(), near = new Map(), faces = [];
  for (let i = 0; i < I.length; i += 1) for (let k = 0; k < 3; k += 1) { const x = P[I[i] * 3 + k]; lo[k] = Math.min(lo[k], x); hi[k] = Math.max(hi[k], x); }
  for (let f = 0; f < n; f += 1) { const v = [V(f, 0), V(f, 1), V(f, 2)], N = cross(v[1].map((x, k) => x - v[0][k]), v[2].map((x, k) => x - v[0][k])), keys = v.map(key); for (const h of keys) { const s = near.get(h); if (s) for (let k = 0; k < 3; k += 1) s[k] += N[k]; else near.set(h, [...N]); } faces.push({ v, n: unit(N), keys, uv: [0, 1, 2].map((k) => [uvs[(f * 3 + k) * 2], 1 - uvs[(f * 3 + k) * 2 + 1]]) }); }
  for (const [h, s] of near) near.set(h, unit(s)); for (const f of faces) f.sn = f.keys.map((h) => near.get(h)); // なめらかな向き
  return { faces, lo, hi, mid: lo.map((v, k) => (v + hi[k]) / 2), big: Math.max(...hi.map((v, k) => v - lo[k])) };
}
// ま横から見た図。a＝回す角度
function look(M, crisp, a, n) {
  const c = Math.cos(a), s = Math.sin(a), k = (n * 0.92) / M.big, at = (p) => { const x = p[0] - M.mid[0], y = p[1] - M.mid[1], z = p[2] - M.mid[2]; return [n / 2 + (x * c - z * s) * k, n / 2 - y * k, x * s + z * c]; }, dir = [s, 0, c], z = new Float32Array(n * n).fill(-Infinity), id = new Int32Array(n * n).fill(-1), sg = new Float32Array(n * n * 3), t = [0, 0, 0]; for (let o = 0; o < n * n; o += 1) sg.set(FAR, o * 3);
  M.faces.forEach((f, i) => { const q = f.v.map(at); raster(q, n, n, (x, y, u, v, w) => { const o = y * n + x, d = u * q[0][2] + v * q[1][2] + w * q[2][2]; if (d <= z[o]) return; z[o] = d; id[o] = i; pick(crisp, (u * f.uv[0][0] + v * f.uv[1][0] + w * f.uv[2][0]) * crisp.width, (u * f.uv[0][1] + v * f.uv[1][1] + w * f.uv[2][1]) * crisp.height, t); sign(toLab(t), sg, o * 3); }); });
  return { at, dir, z, id, sg, n, box: boxOf(n, (o) => id[o] >= 0) };
}
// 絵の用意。外側から続く無地を背景とみなす
function picture(t, n) {
  const k = Math.max(t.width, t.height) / n, ox = (n * k - t.width) / 2, oy = (n * k - t.height) / 2, sg = new Float32Array(n * n * 3), dark = new Uint8Array(n * n), out = new Uint8Array(n * n), stack = [], W = t.width, H = t.height, tally = new Map(); let top = 0, bg = [255, 255, 255];
  const seen = (x, y) => { const o = (y * W + x) * 4, h = t.data[o + 3] < 40 ? -1 : (t.data[o] >> 4) * 256 + (t.data[o + 1] >> 4) * 16 + (t.data[o + 2] >> 4), c = (tally.get(h) || 0) + 1; tally.set(h, c); if (c > top) { top = c; bg = h < 0 ? null : [t.data[o], t.data[o + 1], t.data[o + 2]]; } }; for (let x = 0; x < W; x += 2) { seen(x, 0); seen(x, H - 1); } for (let y = 0; y < H; y += 2) { seen(0, y); seen(W - 1, y); }
  const src = (x, y) => [Math.floor((x + 0.5) * k - ox), Math.floor((y + 0.5) * k - oy)], blank = (o) => { const [x, y] = src(o % n, Math.floor(o / n)); if (x < 0 || y < 0 || x >= W || y >= H) return true; const q = (y * W + x) * 4; return t.data[q + 3] < 40 || (bg !== null && Math.max(Math.abs(t.data[q] - bg[0]), Math.abs(t.data[q + 1] - bg[1]), Math.abs(t.data[q + 2] - bg[2])) < 20); };
  const go = (o) => { if (!out[o] && blank(o)) { out[o] = 1; stack.push(o); } }; for (let i = 0; i < n; i += 1) { go(i); go((n - 1) * n + i); go(i * n); go(i * n + n - 1); } while (stack.length) { const o = stack.pop(), x = o % n; if (x) go(o - 1); if (x < n - 1) go(o + 1); if (o >= n) go(o - n); if (o < n * n - n) go(o + n); }
  const c = [0, 0, 0]; for (let o = 0; o < n * n; o += 1) { if (out[o]) { sg.set(FAR, o * 3); continue; } const [x, y] = [((o % n) + 0.5) * k - ox, (Math.floor(o / n) + 0.5) * k - oy], L = toLab(pick(t, x, y, c)); sign(L, sg, o * 3); if (L[0] < 14) dark[o] = 1; }
  const box = boxOf(n, (o) => !out[o]); if (box[2] - box[0] < n * 0.08 || box[3] - box[1] < n * 0.08) throw new TraceError('絵が見つかりませんでした。背景が無地の絵を入れてください。');
  return { t, sg, dark, box, n, color: (x, y, out3) => pick(t, x * k - ox, y * k - oy, out3), rim: least(Float32Array.from(out, (v) => 1 - v), n, Math.max(1, Math.round(n / 160))) };
}
const between = (p, v) => { const kx = (p.box[2] - p.box[0]) / (v.box[2] - v.box[0] || 1), ky = (p.box[3] - p.box[1]) / (v.box[3] - v.box[1] || 1); return (x, y) => [p.box[0] + (x - v.box[0]) * kx, p.box[1] + (y - v.box[1]) * ky]; };
// 重ねたときの合い具合（小さいほどよい）と、輪郭の重なり
function score(p, v) { const to = between(p, v), n = v.n; let e = 0, c = 0, both = 0, any = 0; for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) { const [X, Y] = to(x, y), qx = Math.round(X), qy = Math.round(Y), o = (y * n + x) * 3, inn = qx >= 0 && qy >= 0 && qx < n && qy < n, q = (qy * n + qx) * 3, a = v.id[o / 3] >= 0, b = inn && p.sg[q] !== 130; if (!a && !b) continue; any += 1; if (a && b) both += 1; c += 1; e += a && b ? Math.min(1600, gap(v.sg, o, p.sg, q)) : 1600; } const r1 = (p.box[2] - p.box[0]) / (p.box[3] - p.box[1]), r2 = (v.box[2] - v.box[0]) / (v.box[3] - v.box[1]); return { e: e / (c || 1) + Math.abs(Math.log(r1 / r2)) * 900, lap: both / (any || 1) }; }

// 位置合わせ：小さな四角ごとに、色がいちばん合うずれを探し、まわりとならす。粗い目から細かい目へ
function align(p, v) {
  const base = between(p, v), n = S / G + 1; let dx = new Float32Array(n * n), dy = new Float32Array(n * n), rest = new Float32Array(n * n).fill(1600);
  for (const [range, st, r, sm] of [[24, 4, 27, 2.2], [10, 2.5, 18, 1.5], [5, 1.25, 11, 1], [2, 0.5, 9, 0.8]]) {
    const wx = new Float32Array(n * n), wy = new Float32Array(n * n), ww = new Float32Array(n * n);
    for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) {
      const k = j * n + i, pts = []; let any = 0; for (let b = -5; b <= 5; b += 1) for (let a = -5; a <= 5; a += 1) { const x = Math.round(i * G + (a * r) / 5), y = Math.round(j * G + (b * r) / 5); if (x < 0 || y < 0 || x >= S || y >= S) continue; const [X, Y] = base(x, y); pts.push(X + dx[k], Y + dy[k], (y * S + x) * 3); if (v.id[y * S + x] >= 0) any += 1; } if (any < 6) continue;
      let best = Infinity, raw = 0, bx = 0, by = 0, sum = 0, cnt = 0; for (let b = -range; b <= range + 1e-6; b += st) for (let a = -range; a <= range + 1e-6; a += st) { let e = 0; for (let q = 0; q < pts.length; q += 3) { const X = Math.round(pts[q] + a), Y = Math.round(pts[q + 1] + b); e += X < 0 || Y < 0 || X >= S || Y >= S ? 900 : Math.min(1600, gap(v.sg, pts[q + 2], p.sg, (Y * S + X) * 3)); } const mean = e / (pts.length / 3); e = mean + (a * a + b * b) * 0.3; sum += e; cnt += 1; if (e < best) { best = e; raw = mean; bx = a; by = b; } }
      wx[k] = bx; wy[k] = by; ww[k] = Math.max(0.01, sum / cnt - best) / (30 + best); rest[k] = raw;
    }
    const nx = dx.slice(), ny = dy.slice(), R = Math.ceil(sm * 2); for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) { let a = 0, b = 0, w = 1e-6; for (let q = -R; q <= R; q += 1) for (let u = -R; u <= R; u += 1) { const x = i + u, y = j + q; if (x < 0 || y < 0 || x >= n || y >= n) continue; const k = y * n + x, g = Math.exp(-(u * u + q * q) / (2 * sm * sm)) * ww[k]; a += (dx[k] + wx[k]) * g; b += (dy[k] + wy[k]) * g; w += g; } nx[j * n + i] = a / w; ny[j * n + i] = b / w; } dx = nx; dy = ny;
  }
  const mid = (d, x, y) => { const gx = Math.max(0, Math.min(n - 1.001, x / G)), gy = Math.max(0, Math.min(n - 1.001, y / G)), i = gx | 0, j = gy | 0, u = gx - i, q = gy - j, k = j * n + i; return (d[k] * (1 - u) + d[k + 1] * u) * (1 - q) + (d[k + n] * (1 - u) + d[k + n + 1] * u) * q; };
  const to = (x, y) => { const [X, Y] = base(x, y); return [X + mid(dx, x, y), Y + mid(dy, x, y)]; };
  // 写してよい所：絵の色が、装備のその近くにもある色か。色がちがう所（ずれた飾りや輪郭線）は写さない
  const ok = new Float32Array(S * S).fill(1), okay = new Float32Array(S * S).fill(1), ink = new Uint8Array(S * S);
  for (let y = 0; y < S; y += 1) for (let x = 0; x < S; x += 1) { const o = y * S + x; if (v.id[o] < 0) continue; const [X, Y] = to(x, y), qx = Math.round(X), qy = Math.round(Y); if (qx < 0 || qy < 0 || qx >= S || qy >= S || !p.rim[qy * S + qx]) { ok[o] = okay[o] = 0; continue; } const q = (qy * S + qx) * 3; let m = Infinity; for (let b = -4; b <= 4; b += 2) for (let a = -4; a <= 4; a += 2) { const xx = x + a, yy = y + b; if (xx < 0 || yy < 0 || xx >= S || yy >= S || v.id[yy * S + xx] < 0) continue; m = Math.min(m, gap(v.sg, (yy * S + xx) * 3, p.sg, q)); } m = Math.sqrt(m); ok[o] = 1 - soft(m, 22, 44); okay[o] = 1 - soft(m, 34, 62); if (ok[o] < 0.5 && p.dark[q / 3]) ink[o] = 1; }
  return { to, okay, ink, safe: least(ok, S, 3), trust: (x, y) => 1 - soft(mid(rest, x, y), 350, 900) };
}

// pics = { front, back, left, right }（front は必要）。返すのは image（くっきり）と rich（陰影・つや入り）
export function trace(mesh, crisp, rich, pics, say = () => {}) {
  say(0); const M = model(mesh), small = 96, quarter = [0, 1, 2, 3].map((q) => look(M, crisp, (q * Math.PI) / 2, small)), mini = Object.fromEntries(Object.entries(pics).map(([k, t]) => [k, picture(t, small)])), sc = Object.fromEntries(Object.entries(mini).map(([k, p]) => [k, quarter.map((v) => score(p, v))]));
  // 3Dの正面がどちらを向いているかと、左右の側面の絵がどちら側かを、合い具合で決める
  let best = null; for (let a = 0; a < 4; a += 1) for (const s of [1, 3]) { const at = { front: a, back: (a + 2) % 4, left: (a + s) % 4, right: (a + 4 - s) % 4 }, e = Object.keys(pics).reduce((t, k) => t + sc[k][at[k]].e * (k === 'front' ? 1.5 : 1), 0); if (!best || e < best.e) best = { e, at }; }
  const lap = sc.front[best.at.front].lap; if (lap < 0.6) throw new TraceError('正面の絵と3Dの形が、あまり重なりませんでした。この3Dを作るときに使った絵を入れてください。');
  const names = Object.keys(pics), views = names.map((k, i) => { const v = look(M, crisp, (best.at[k] * Math.PI) / 2, S), p = picture(pics[k], S), r = align(p, v); say((i + 1) / (names.length + 1)); return { ...v, p, ...r, side: k === 'left' || k === 'right' }; });
  // 装備の画像を、色の仲間に分ける。広い色（布など）と、小さい飾りでは、輪郭線の扱いを変える
  const n2 = A * A, done = new Uint8Array(n2), kinds = clusters(crisp.data, crisp.width * crisp.height), ks = new Float32Array(kinds.length * 3); kinds.forEach((c, i) => sign(c.lab, ks, i * 3));
  const own = new Float32Array(n2 * 3), lift = new Float32Array(n2), sum = new Float32Array(n2 * 3), W = new Float32Array(n2), face = new Float32Array(n2), can = new Float32Array(n2), back = new Float32Array(n2 * 3), bw = new Float32Array(n2), kind = new Uint8Array(n2), at3 = new Float32Array(n2 * 3), c = [0, 0, 0], sg = [0, 0, 0], D = 9, cells = kinds.length * 2 * D ** 3, fix = new Float32Array(cells * 4), cell = (k, x, y, z) => ((k * D + z) * D + y) * D + x;
  for (const f of M.faces) raster(f.uv.map(([x, y]) => [x * A, y * A]), A, A, (x, y, u, v, t) => {
    const o = y * A + x; if (done[o]) return; done[o] = 1; const s = SIZE / A, L = toLab(pick(crisp, (x + 0.5) * s, (y + 0.5) * s, c)); own.set(L, o * 3); if (rich) lift[o] = toLab(pick(rich, (x + 0.5) * s, (y + 0.5) * s, c))[0] - L[0];
    sign(L, sg, 0); let k0 = 0, m = Infinity; for (let i = 0; i < kinds.length; i += 1) { const e = gap(sg, 0, ks, i * 3); if (e < m) { m = e; k0 = i; } }
    const p = [0, 1, 2].map((k) => u * f.v[0][k] + v * f.v[1][k] + t * f.v[2][k]), sn = [0, 1, 2].map((k) => u * f.sn[0][k] + v * f.sn[1][k] + t * f.sn[2][k]), wide = kinds[k0].share > 0.12, down = sn[1] < -0.25; kind[o] = k0 * 2 + (down ? 1 : 0); for (let k = 0; k < 3; k += 1) at3[o * 3 + k] = Math.max(0, Math.min(D - 1.001, ((p[k] - M.lo[k]) / (M.hi[k] - M.lo[k] || 1)) * (D - 1)));
    for (const V of views) {
      const q = V.at(p), X = Math.floor(q[0]), Y = Math.floor(q[1]); if (X < 0 || Y < 0 || X >= S || Y >= S) continue; const i = Y * S + X, fc = dot(f.n, V.dir), hid = V.z[i] - q[2]; if (hid > M.big * (fc < 0 ? 0.016 : 0.01)) continue;
      const fs = wide ? Math.max(0, dot(sn, V.dir)) : fc, see = V.side ? soft(fs, 0.25, 0.6) : soft(fs, 0.1, 0.36); if (fc >= 0.06) can[o] = Math.max(can[o], see);
      const ok = wide ? V.safe[i] : V.ink[i] ? 0.9 : V.okay[i]; if (ok < 0.05) continue; const [dx, dy] = V.to(q[0], q[1]), g = toLab(V.p.color(dx, dy, c)), tr = V.trust(q[0], q[1]);
      if (fc < 0.06) { if (fc < -0.2 && !wide) { const w = ok * tr * -fc; bw[o] += w; for (let k = 0; k < 3; k += 1) back[o * 3 + k] += g[k] * w; } continue; } // うすい飾りの裏側は、表と同じ絵にする
      const w = ok * tr * Math.max(0.02, soft(fs, 0.05, 0.95)) ** 1.5 * (V.side ? 0.5 : 1); W[o] += w; for (let k = 0; k < 3; k += 1) sum[o * 3 + k] += g[k] * w; face[o] = Math.max(face[o], ok * tr * see);
    }
    if (W[o] && face[o] > 0.6) { const h = [0, 1, 2].map((k) => Math.round(at3[o * 3 + k])), j = cell(kind[o], ...h) * 4; for (let k = 0; k < 3; k += 1) fix[j + k] += sum[o * 3 + k] / W[o] - L[k]; fix[j + 3] += 1; }
  });
  let got = 0, sum0 = 0; for (let o = 0; o < n2; o += 1) if (done[o]) { sum0 += can[o]; got += face[o]; } // 絵から見えるはずの所のうち、写せた割合
  const hit = got / (sum0 || 1); if (hit < LEAST) throw new TraceError('絵と3Dの形がちがうため、写し取れませんでした。ポーズも形も同じ、この3Dを作るときに使った絵を入れてください。');
  // 写せなかった所：同じ色の仲間のうち、近くの写せた所と同じだけ色を動かす
  const wideFix = new Float32Array(cells * 3), R = 3; for (let k = 0; k < kinds.length * 2; k += 1) {
    const all = [0, 0, 0, 0], kin = [0, 0, 0, 0]; for (let j = 0; j < D ** 3; j += 1) for (let e = 0; e < 4; e += 1) { all[e] += fix[(k * D ** 3 + j) * 4 + e]; kin[e] += fix[((k ^ 1) * D ** 3 + j) * 4 + e]; } const m = all[3] > 60 ? all : kin[3] > 60 ? kin : [0, 0, 0, 1];
    for (let z = 0; z < D; z += 1) for (let y = 0; y < D; y += 1) for (let x = 0; x < D; x += 1) { const a = [0, 0, 0]; let w = 40; for (let e = 0; e < 3; e += 1) a[e] = (m[e] / m[3]) * w; for (let k3 = -R; k3 <= R; k3 += 1) for (let j = -R; j <= R; j += 1) for (let i = -R; i <= R; i += 1) { const xx = x + i, yy = y + j, zz = z + k3; if (xx < 0 || yy < 0 || zz < 0 || xx >= D || yy >= D || zz >= D) continue; const q = cell(k, xx, yy, zz) * 4; if (!fix[q + 3]) continue; const g = Math.exp(-(i * i + j * j + k3 * k3) / 2.4); for (let e = 0; e < 3; e += 1) a[e] += fix[q + e] * g; w += fix[q + 3] * g; } for (let e = 0; e < 3; e += 1) wideFix[cell(k, x, y, z) * 3 + e] = a[e] / w; }
  }
  const big = new Float32Array(n2 * 3), bigR = new Float32Array(n2 * 3); let took = 0, all = 0;
  for (let o = 0; o < n2; o += 1) {
    if (!done[o]) continue; const h = [at3[o * 3], at3[o * 3 + 1], at3[o * 3 + 2]], h0 = h.map(Math.floor), L = [own[o * 3], own[o * 3 + 1], own[o * 3 + 2]]; let a = face[o];
    for (let e = 0; e < 8; e += 1) { const g = [0, 1, 2].reduce((s, k) => s * ((e >> k) & 1 ? h[k] - h0[k] : 1 - h[k] + h0[k]), 1); if (g) { const j = cell(kind[o], h0[0] + (e & 1), h0[1] + ((e >> 1) & 1), h0[2] + (e >> 2)) * 3; for (let k = 0; k < 3; k += 1) L[k] += wideFix[j + k] * g; } }
    L[0] += lift[o] * 0.5; const b = bw[o] > 0.05 ? soft(bw[o], 0.05, 0.3) * (1 - a) : 0; for (let k = 0; k < 3; k += 1) { const d = W[o] ? sum[o * 3 + k] / W[o] : L[k]; L[k] = L[k] * (1 - a - b) + d * a + (b ? (back[o * 3 + k] / bw[o]) * b : 0); }
    all += 1; took += a + b; big.set(toRgb(L), o * 3); bigR.set(toRgb([Math.max(0, L[0] + lift[o] * 0.45), L[1], L[2]]), o * 3);
  }
  const half = (src) => { const out = new Uint8ClampedArray(SIZE * SIZE * 4), got = new Uint8Array(SIZE * SIZE), r = A / SIZE; for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) { const s = [0, 0, 0]; let n = 0; for (let j = 0; j < r; j += 1) for (let i = 0; i < r; i += 1) { const o = (y * r + j) * A + x * r + i; if (!done[o]) continue; n += 1; for (let k = 0; k < 3; k += 1) s[k] += src[o * 3 + k]; } if (!n) continue; const o = y * SIZE + x; got[o] = 1; for (let k = 0; k < 3; k += 1) out[o * 4 + k] = s[k] / n; } spread(out, got); return out; };
  say(1); return { image: half(big), rich: half(bigR), took: took / (all || 1), lap, hit };
}
