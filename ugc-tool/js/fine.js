// 読み込んだ3Dの絵の仕上げ：外部のAIを使わず、元の細かい3Dの凹凸・影・金属の情報を、512×512の絵に描き込む
//   image＝くっきり（見える面と柄のある面に広く割り当て、大きな元画像から4点の平均で写す）　rich＝さらに陰影とつや。2枚の混ぜ具合は grade.js
import { SIZE, raster, unwrap } from './unwrap.js';
import { build, nearest, spread } from './bake.js';

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), soft = (x, a, b) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
// 半球に広げた向き（まん中ほど多い）
const DIRS = Array.from({ length: 28 }, (_, i) => { const u = (i + 0.5) / 28, a = i * 2.39996, r = Math.sqrt(u); return [r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - u)]; });
const spin = (n) => { const t = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], X = norm([t[1] * n[2] - t[2] * n[1], t[2] * n[0] - t[0] * n[2], t[0] * n[1] - t[1] * n[0]]), Y = [n[1] * X[2] - n[2] * X[1], n[2] * X[0] - n[0] * X[2], n[0] * X[1] - n[1] * X[0]]; return (d) => [0, 1, 2].map((k) => X[k] * d[0] + Y[k] * d[1] + n[k] * d[2]); };

// 線を飛ばして、far までにぶつかる所までの距離（ぶつからなければ far）
const stack = new Int32Array(256);
function ray({ order, box, kids }, P, I, o, d, far) {
  let best = far; const iv = [1 / (d[0] || 1e-12), 1 / (d[1] || 1e-12), 1 / (d[2] || 1e-12)]; let top = 1; stack[0] = 0;
  while (top) {
    const i = stack[top -= 1]; let a = 0, b = best; for (let k = 0; k < 3; k += 1) { const u = (box[i * 6 + k] - o[k]) * iv[k], v = (box[i * 6 + k + 3] - o[k]) * iv[k]; if (u < v) { if (u > a) a = u; if (v < b) b = v; } else { if (v > a) a = v; if (u < b) b = u; } } if (a > b) continue;
    const l = kids[i * 2], r = kids[i * 2 + 1]; if (l >= 0) { stack[top++] = l; stack[top++] = r; continue; }
    for (let q = -l - 1; q < r; q += 1) {
      const f = order[q] * 3, A = I[f] * 3, B = I[f + 1] * 3, C = I[f + 2] * 3, ex = P[B] - P[A], ey = P[B + 1] - P[A + 1], ez = P[B + 2] - P[A + 2], gx = P[C] - P[A], gy = P[C + 1] - P[A + 1], gz = P[C + 2] - P[A + 2];
      const hx = d[1] * gz - d[2] * gy, hy = d[2] * gx - d[0] * gz, hz = d[0] * gy - d[1] * gx, det = ex * hx + ey * hy + ez * hz; if (det > -1e-18 && det < 1e-18) continue;
      const sx = o[0] - P[A], sy = o[1] - P[A + 1], sz = o[2] - P[A + 2], u = (sx * hx + sy * hy + sz * hz) / det; if (u < 0 || u > 1) continue;
      const qx = sy * ez - sz * ey, qy = sz * ex - sx * ez, qz = sx * ey - sy * ex, v = (d[0] * qx + d[1] * qy + d[2] * qz) / det; if (v < 0 || u + v > 1) continue;
      const t = (gx * qx + gy * qy + gz * qz) / det; if (t > 0 && t < best) best = t;
    }
  }
  return best;
}
const extent = (P) => { const a = [Infinity, Infinity, Infinity], b = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < P.length; i += 1) { a[i % 3] = Math.min(a[i % 3], P[i]); b[i % 3] = Math.max(b[i % 3], P[i]); } return Math.max(b[0] - a[0], b[1] - a[1], b[2] - a[2]); };

// 外から見えにくい面（服の内側など）は、絵の中での広さを減らす。そのぶん、見える面が細かくなる
function seen({ pos: P, index: I }, big) {
  const tree = build(P, I); return Float32Array.from({ length: I.length / 3 }, (_, f) => {
    const [a, b, c] = [0, 1, 2].map((k) => { const v = I[f * 3 + k] * 3; return [P[v], P[v + 1], P[v + 2]]; }), u = b.map((x, i) => x - a[i]), v = c.map((x, i) => x - a[i]), n = norm([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]), to = spin(n), o = [0, 1, 2].map((k) => (a[k] + b[k] + c[k]) / 3 + n[k] * big * 0.002);
    return DIRS.reduce((s, d) => s + (ray(tree, P, I, o, to(d), big * 2) >= big * 2 ? 1 : 0), 0) / DIRS.length;
  });
}
// 元の細かい形の、点ごとの向きとへこみ具合（＋＝くぼみ、−＝出っぱり）
function relief(P, I, same) {
  const n = P.length / 3, N = new Float32Array(n * 3), cav = new Float32Array(n), cnt = new Float32Array(n), e = I.length, at = (i) => same[I[i]];
  for (let i = 0; i < e; i += 3) { const a = at(i) * 3, b = at(i + 1) * 3, c = at(i + 2) * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const v of [a, b, c]) { N[v] += x; N[v + 1] += y; N[v + 2] += z; } }
  for (let v = 0; v < n; v += 1) { const l = Math.hypot(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]) || 1; for (let k = 0; k < 3; k += 1) N[v * 3 + k] /= l; }
  for (let i = 0; i < e; i += 3) for (let k = 0; k < 3; k += 1) { const a = at(i + k), b = at(i + ((k + 1) % 3)), d = [0, 1, 2].map((q) => P[b * 3 + q] - P[a * 3 + q]), l = Math.hypot(...d) || 1; cav[a] += (N[a * 3] * d[0] + N[a * 3 + 1] * d[1] + N[a * 3 + 2] * d[2]) / l; cav[b] -= (N[b * 3] * d[0] + N[b * 3 + 1] * d[1] + N[b * 3 + 2] * d[2]) / l; cnt[a] += 1; cnt[b] += 1; }
  let c = cav.map((x, v) => x / (cnt[v] || 1)); for (let r = 0; r < 3; r += 1) { const s = c.slice(), m = new Float32Array(n).fill(1); for (let i = 0; i < e; i += 3) for (let k = 0; k < 3; k += 1) { const a = at(i + k), b = at(i + ((k + 1) % 3)); s[a] += c[b]; m[a] += 1; s[b] += c[a]; m[b] += 1; } c = s.map((x, v) => x / m[v]); }
  const size = Float32Array.from(c, Math.abs).sort(), top = size[Math.floor(n * 0.93)] || 1; return { N, cav: c.map((x) => clamp(x / top, -1, 1)) };
}
function sample(img, u, v, out) {
  const { width: W, height: H, data } = img, x = (u - Math.floor(u)) * W - 0.5, y = (v - Math.floor(v)) * H - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), dx = x - x0, dy = y - y0; out[0] = out[1] = out[2] = 0;
  for (let j = 0; j < 2; j += 1) for (let i = 0; i < 2; i += 1) { const k = (i ? dx : 1 - dx) * (j ? dy : 1 - dy), q = (((y0 + j + H) % H) * W + ((x0 + i + W) % W)) * 4; for (let c = 0; c < 3; c += 1) out[c] += data[q + c] * k; } return out;
}

// 柄の細かさ。無地の面は小さくても見た目が変わらないので、柄のある面へ広さを回す
function detail(low, { pos: P, index: I, uv, mat }, tree, materials, pixels, back) {
  const n = low.index.length / 3, vary = new Float32Array(n), area = new Float32Array(n), L = low.pos, c = [0, 0, 0]; let last = -1;
  for (let f = 0; f < n; f += 1) {
    const [a, b, d] = [0, 1, 2].map((k) => { const v = low.index[f * 3 + k] * 3; return [L[v], L[v + 1], L[v + 2]]; }), u = b.map((x, i) => x - a[i]), v = d.map((x, i) => x - a[i]), m = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; area[f] = Math.hypot(...m) / 2; const N = norm(m), l = [];
    for (let i = 0; i < 12; i += 1) { let x = (i * 0.7549 + 0.3) % 1, y = (i * 0.5698 + 0.2) % 1; if (x + y > 1) { x = 1 - x; y = 1 - y; } const h = nearest(tree, P, I, a.map((e, k) => e + u[k] * x + v[k] * y), N, back, last); last = h.f; const q = [0, 1, 2].map((k) => I[h.f * 3 + k]), t = materials[mat[q[0]]] && pixels[mat[q[0]]]; if (!t) continue; sample(t, q.reduce((s, e, k) => s + uv[e * 2] * h.w[k], 0), q.reduce((s, e, k) => s + uv[e * 2 + 1] * h.w[k], 0), c); l.push([...c]); }
    if (l.length) vary[f] = Math.hypot(...[0, 1, 2].map((k) => { const m = l.reduce((s, e) => s + e[k], 0) / l.length; return Math.sqrt(l.reduce((s, e) => s + (e[k] - m) ** 2, 0) / l.length); })) / 255;
  }
  return { vary, area };
}

export function fineBake(low, src, same, materials, pixels, gloss, say = () => {}) {
  const { pos: P, index: I, uv, mat } = src, big = extent(P), vis = seen(low, big), tree = build(P, I), busy = detail(low, src, tree, materials, pixels, (big * 0.045) ** 2);
  const atlas = unwrap(low.pos, low.index, (faces) => { const area = faces.reduce((s, f) => s + busy.area[f], 0) || 1, avg = (a) => faces.reduce((s, f) => s + a[f] * busy.area[f], 0) / area; return (0.42 + 0.58 * soft(avg(vis), 0.02, 0.22)) * (0.5 + 0.5 * soft(avg(busy.vary), 0.015, 0.11)); });
  const n2 = SIZE * SIZE, sum = new Float32Array(n2 * 3), hits = new Uint8Array(n2), done = new Uint8Array(n2), G = new Float32Array(n2 * 7), L = low.pos, back = (big * 0.045) ** 2, tint = [0, 0, 0]; let last = -1;
  const one = (f, w, o) => { const v = [I[f * 3], I[f * 3 + 1], I[f * 3 + 2]], m = materials[mat[v[0]]], img = m && pixels[mat[v[0]]], a = w[0] * uv[v[0] * 2] + w[1] * uv[v[1] * 2] + w[2] * uv[v[2] * 2], b = w[0] * uv[v[0] * 2 + 1] + w[1] * uv[v[1] * 2 + 1] + w[2] * uv[v[2] * 2 + 1], fc = m ? m.factor : [0.7, 0.7, 0.7]; if (img) sample(img, a, b, tint); else tint.fill(255); for (let k = 0; k < 3; k += 1) sum[o * 3 + k] += tint[k] * Math.sqrt(fc[k]); hits[o] += 1; return [v, m, a, b]; };
  const face = (f) => { const v = [0, 1, 2].map((k) => low.index[f * 3 + k] * 3), e = [0, 1, 2].map((k) => L[v[1] + k] - L[v[0] + k]), g = [0, 1, 2].map((k) => L[v[2] + k] - L[v[0] + k]); return { v, n: norm([e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]]), t: [0, 1, 2].map((k) => [atlas.uvs[f * 6 + k * 2] * SIZE, (1 - atlas.uvs[f * 6 + k * 2 + 1]) * SIZE]) }; };
  const rel = relief(P, I, same), nf = low.index.length / 3, bin = new Float32Array(n2 / 4), who = new Int32Array(n2 / 4).fill(-1);
  for (const grow of [0, 1]) for (let f = 0; f < nf; f += 1) {
    if (!grow && f % 50 === 0) say(f / nf);
    const { v, n, t } = face(f), at = (a, b, c) => [0, 1, 2].map((k) => a * L[v[0] + k] + b * L[v[1] + k] + c * L[v[2] + k]);
    const edge = [[t[1][1] - t[2][1], t[2][0] - t[1][0]], [t[2][1] - t[0][1], t[0][0] - t[2][0]]], det = edge[0][0] * (t[0][0] - t[2][0]) + edge[0][1] * (t[0][1] - t[2][1]);
    raster(t, SIZE, SIZE, (x, y, a, b) => {
      const o = y * SIZE + x; if (done[o]) return; done[o] = 1;
      for (const [sx, sy] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) {
        const u = clamp(a + (edge[0][0] * sx + edge[0][1] * sy) / det), w = clamp(b + (edge[1][0] * sx + edge[1][1] * sy) / det, 0, 1 - u), p = at(u, w, 1 - u - w), h = nearest(tree, P, I, p, n, back, last); last = h.f; const [vs, m, tu, tv] = one(h.f, h.w, o);
        if (hits[o] > 1) continue;
        const g = o * 7; for (let k = 0; k < 3; k += 1) { G[g + k] = 0; for (let j = 0; j < 3; j += 1) G[g + k] += rel.N[same[vs[j]] * 3 + k] * h.w[j]; } for (let j = 0; j < 3; j += 1) G[g + 3] += rel.cav[same[vs[j]]] * h.w[j];
        const N = norm([G[g], G[g + 1], G[g + 2]]), s = N[0] * n[0] + N[1] * n[1] + N[2] * n[2] < 0 ? -1 : 1; for (let k = 0; k < 3; k += 1) G[g + k] = N[k] * s; G[g + 3] *= s;
        const r = gloss[mat[vs[0]]]; if (r) { const q = sample(r, tu, tv, [0, 0, 0]); G[g + 4] = q[1] / 255; G[g + 5] = q[2] / 255; } else { G[g + 4] = 0.8; }
        const bn = (y >> 1) * (SIZE / 2) + (x >> 1); if (who[bn] === f) { G[g + 6] = bin[bn]; continue; } // 影は、同じ面の4点で1回だけ計算する
        const to = spin([G[g], G[g + 1], G[g + 2]]), R = big * 0.2, from = [0, 1, 2].map((k) => vs.reduce((s, e, j) => s + P[e * 3 + k] * h.w[j], 0) + (n[k] + G[g + k]) * big * 0.004); let open = 0; for (const d of DIRS) { const q = to(d); if (q[0] * n[0] + q[1] * n[1] + q[2] * n[2] < 0) { open += 0.6; continue; } open += Math.sqrt(ray(tree, P, I, from, q, R) / R); } G[g + 6] = bin[bn] = open / DIRS.length; who[bn] = f;
      }
    }, grow);
  }
  const ao = new Float32Array(n2); // 影は4点ごとに計算したので、となりとならして、ます目を消す
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) { const o = y * SIZE + x; if (!done[o]) continue; let s = 0, m = 0; for (let j = -1; j < 2; j += 1) for (let i = -1; i < 2; i += 1) { const a = x + i, b = y + j, q = b * SIZE + a; if (a < 0 || b < 0 || a >= SIZE || b >= SIZE || !done[q]) continue; s += G[q * 7 + 6]; m += 1; } ao[o] = s / m; }
  const rgb = new Float32Array(n2 * 3); for (let o = 0; o < n2; o += 1) if (hits[o]) for (let k = 0; k < 3; k += 1) rgb[o * 3 + k] = sum[o * 3 + k] / hits[o] / 255;
  const crisp = new Uint8ClampedArray(n2 * 4), out = new Uint8ClampedArray(n2 * 4), KEY = norm([0.35, 0.75, 0.6]);
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) {
    const o = y * SIZE + x; if (!done[o]) continue; const c = [0, 1, 2].map((k) => { let s = 0, m = 0; for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = x + i, b = y + j; if (a < 0 || b < 0 || a >= SIZE || b >= SIZE || !done[b * SIZE + a]) continue; s += rgb[(b * SIZE + a) * 3 + k]; m += 1; } const v = rgb[o * 3 + k]; return clamp(v + (m ? clamp(v - s / m, -0.12, 0.12) : 0) * 0.55); });
    for (let k = 0; k < 3; k += 1) crisp[o * 4 + k] = c[k] * 255;
    {
      const g = o * 7, N = [G[g], G[g + 1], G[g + 2]], cav = G[g + 3], shine = 1 - G[g + 4], metal = G[g + 5], open = clamp(ao[o] * 1.12), shade = mix(0.42, 1.05, soft(open, 0.15, 0.95)) * (0.94 + 0.1 * N[1]) * (1 - 0.24 * Math.max(0, cav)), lum = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11, rich = 1.06 + 0.3 * (1 - open), key = Math.max(0, N[0] * KEY[0] + N[1] * KEY[1] + N[2] * KEY[2]), edge = Math.max(0, -cav);
      for (let k = 0; k < 3; k += 1) { let v = clamp(lum + (c[k] - lum) * rich) * shade; v += (1 - v) * edge * 0.13 * (0.4 + c[k]); // ふちの明るさ
        const spec = key ** 14 * soft(shine, 0.25, 0.7) * 0.35 + metal * (key ** 9 * 0.6 - 0.22 * soft(-N[1], -0.25, 0.5)); v = spec > 0 ? v + (1 - v) * spec * mix(1, 0.55 + 0.45 * c[k], metal) : v * (1 + spec); c[k] = clamp(v); }
    }
    for (let k = 0; k < 3; k += 1) out[o * 4 + k] = c[k] * 255;
  }
  spread(crisp, done); spread(out, done); return { atlas, image: crisp, rich: out };
}
