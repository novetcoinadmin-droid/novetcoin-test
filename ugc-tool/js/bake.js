// 元の形の色を、新しい512px画像へ写す。各ピクセルについて、元の形のいちばん近い場所の色を取る
import { SIZE, raster } from './unwrap.js';

export function bake(low, atlas, src, materials, pixels) {
  const { pos: P, index: I } = src, tree = build(P, I), out = new Uint8ClampedArray(SIZE * SIZE * 4), done = new Uint8Array(SIZE * SIZE);
  const L = low.pos, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < L.length; i += 1) { lo[i % 3] = Math.min(lo[i % 3], L[i]); hi[i % 3] = Math.max(hi[i % 3], L[i]); }
  const back = (Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) * 0.03) ** 2; // 裏側の面を選んでしまわないための上乗せ
  let last = -1;
  const paint = (grow) => {
    for (let f = 0; f < low.index.length / 3; f += 1) {
      const t = [0, 1, 2].map((k) => [atlas.uvs[f * 6 + k * 2] * SIZE, (1 - atlas.uvs[f * 6 + k * 2 + 1]) * SIZE]), v = [0, 1, 2].map((k) => low.index[f * 3 + k] * 3);
      const e = [0, 1, 2].map((k) => L[v[1] + k] - L[v[0] + k]), g = [0, 1, 2].map((k) => L[v[2] + k] - L[v[0] + k]);
      const n = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]], l = Math.hypot(...n) || 1;
      raster(t, SIZE, SIZE, (x, y, a, b, c) => {
        const o = y * SIZE + x; if (done[o]) return; done[o] = 1;
        if (grow) { a = Math.min(1, Math.max(0, a)); b = Math.min(1 - a, Math.max(0, b)); c = 1 - a - b; }
        const p = [0, 1, 2].map((k) => a * L[v[0] + k] + b * L[v[1] + k] + c * L[v[2] + k]);
        const h = nearest(tree, P, I, p, [n[0] / l, n[1] / l, n[2] / l], back, last); last = h.f;
        out.set(color(h, src, materials, pixels), o * 4);
      }, grow);
    }
  };
  paint(0); paint(1);
  spread(out, done);
  return out;
}

function color({ f, w }, { uv, mat, index }, materials, pixels) {
  const v = [index[f * 3], index[f * 3 + 1], index[f * 3 + 2]], m = materials[mat[v[0]]], img = m && pixels[mat[v[0]]], fc = m ? m.factor.map((x, i) => (i < 3 ? 255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055) : 255)) : [220, 220, 220];
  if (!img) return [fc[0], fc[1], fc[2], 255];
  const { width: W, height: H, data } = img, wrap = (x) => x - Math.floor(x);
  const x = wrap(w[0] * uv[v[0] * 2] + w[1] * uv[v[1] * 2] + w[2] * uv[v[2] * 2]) * W - 0.5, y = wrap(w[0] * uv[v[0] * 2 + 1] + w[1] * uv[v[1] * 2 + 1] + w[2] * uv[v[2] * 2 + 1]) * H - 0.5;
  const x0 = Math.floor(x), y0 = Math.floor(y), dx = x - x0, dy = y - y0, r = [0, 0, 0, 255];
  for (const [i, j, k] of [[0, 0, (1 - dx) * (1 - dy)], [1, 0, dx * (1 - dy)], [0, 1, (1 - dx) * dy], [1, 1, dx * dy]]) { const q = (((y0 + j + H) % H) * W + ((x0 + i + W) % W)) * 4; for (let c = 0; c < 3; c += 1) r[c] += data[q + c] * k * (fc[c] / 255); }
  return r;
}

// 塗られていない所へ、まわりの色をのばす（遠くから見たときに、すき間の色がにじまないように）
export function spread(px, done) {
  let edge = []; for (let i = 0; i < done.length; i += 1) if (done[i]) edge.push(i);
  while (edge.length) { const next = []; for (const i of edge) { const x = i % SIZE, y = (i / SIZE) | 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const u = x + a, v = y + b, j = v * SIZE + u; if (u < 0 || v < 0 || u >= SIZE || v >= SIZE || done[j]) continue; done[j] = 1; px.copyWithin(j * 4, i * 4, i * 4 + 4); next.push(j); } } edge = next; }
  for (let i = 3; i < px.length; i += 4) px[i] = 255;
}

// ---------- いちばん近い面をさがすための木 ----------
export function build(P, I) {
  const n = I.length / 3, order = new Uint32Array(n), C = new Float32Array(n * 3), box = [], kids = [];
  for (let f = 0; f < n; f += 1) { order[f] = f; for (let k = 0; k < 3; k += 1) C[f * 3 + k] = (P[I[f * 3] * 3 + k] + P[I[f * 3 + 1] * 3 + k] + P[I[f * 3 + 2] * 3 + k]) / 3; }
  const make = (a, b) => {
    const id = kids.length / 2, B = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], c0 = [Infinity, Infinity, Infinity], c1 = [-Infinity, -Infinity, -Infinity];
    for (let i = a; i < b; i += 1) { const f = order[i]; for (let k = 0; k < 3; k += 1) { for (let j = 0; j < 3; j += 1) { const x = P[I[f * 3 + j] * 3 + k]; if (x < B[k]) B[k] = x; if (x > B[k + 3]) B[k + 3] = x; } const c = C[f * 3 + k]; if (c < c0[k]) c0[k] = c; if (c > c1[k]) c1[k] = c; } }
    box.push(...B); kids.push(0, 0);
    const e = [c1[0] - c0[0], c1[1] - c0[1], c1[2] - c0[2]], ax = e[0] > e[1] ? (e[0] > e[2] ? 0 : 2) : e[1] > e[2] ? 1 : 2;
    if (b - a <= 6 || e[ax] <= 0) { kids[id * 2] = -a - 1; kids[id * 2 + 1] = b; return id; }
    const mid = (c0[ax] + c1[ax]) / 2; let i = a, j = b - 1;
    while (i <= j) { if (C[order[i] * 3 + ax] < mid) i += 1; else { const t = order[i]; order[i] = order[j]; order[j] = t; j -= 1; } }
    if (i === a || i === b) i = (a + b) >> 1;
    const l = make(a, i), r = make(i, b); kids[id * 2] = l; kids[id * 2 + 1] = r; return id;
  };
  make(0, n);
  return { order, box: Float32Array.from(box), kids: Int32Array.from(kids) };
}

const stack = new Int32Array(256), sd = new Float64Array(256);
export function nearest({ order, box, kids }, P, I, p, n, back, hint) {
  let best = Infinity, bf = 0, bw = [1, 0, 0];
  const test = (f) => {
    const a = I[f * 3] * 3, b = I[f * 3 + 1] * 3, c = I[f * 3 + 2] * 3;
    const abx = P[b] - P[a], aby = P[b + 1] - P[a + 1], abz = P[b + 2] - P[a + 2], acx = P[c] - P[a], acy = P[c + 1] - P[a + 1], acz = P[c + 2] - P[a + 2], apx = p[0] - P[a], apy = p[1] - P[a + 1], apz = p[2] - P[a + 2];
    // 三角形の上でいちばん近い点（重心座標）
    const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz; let v, w;
    const aa = abx * abx + aby * aby + abz * abz, cc = acx * acx + acy * acy + acz * acz, ac = abx * acx + aby * acy + abz * acz;
    const d3 = d1 - aa, d4 = d2 - ac, d5 = d1 - ac, d6 = d2 - cc, vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4;
    if (d1 <= 0 && d2 <= 0) { v = 0; w = 0; } else if (d3 >= 0 && d4 <= d3) { v = 1; w = 0; } else if (vc <= 0 && d1 >= 0 && d3 <= 0) { v = d1 / (d1 - d3 || 1); w = 0; } else if (d6 >= 0 && d5 <= d6) { v = 0; w = 1; } else if (vb <= 0 && d2 >= 0 && d6 <= 0) { v = 0; w = d2 / (d2 - d6 || 1); } else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { w = (d4 - d3) / (d4 - d3 + (d5 - d6) || 1); v = 1 - w; } else { const q = 1 / (va + vb + vc); v = vb * q; w = vc * q; }
    const x = apx - v * abx - w * acx, y = apy - v * aby - w * acy, z = apz - v * abz - w * acz; let d = x * x + y * y + z * z;
    if (d >= best) return;
    if ((aby * acz - abz * acy) * n[0] + (abz * acx - abx * acz) * n[1] + (abx * acy - aby * acx) * n[2] < 0) { d += back; if (d >= best) return; }
    best = d; bf = f; bw = [1 - v - w, v, w];
  };
  if (hint >= 0) test(hint);
  const dist = (i) => { let s = 0; for (let k = 0; k < 3; k += 1) { const a = box[i * 6 + k] - p[k], b = p[k] - box[i * 6 + k + 3], m = a > b ? a : b; if (m > 0) s += m * m; } return s; };
  let top = 0; stack[0] = 0; sd[0] = dist(0); top = 1;
  while (top) {
    top -= 1; if (sd[top] >= best) continue; const i = stack[top], l = kids[i * 2], r = kids[i * 2 + 1];
    if (l < 0) { for (let k = -l - 1; k < r; k += 1) test(order[k]); continue; }
    const a = dist(l), b = dist(r), near1 = a < b; stack[top] = near1 ? r : l; sd[top++] = near1 ? b : a; stack[top] = near1 ? l : r; sd[top++] = near1 ? a : b;
  }
  return { f: bf, w: bw };
}
