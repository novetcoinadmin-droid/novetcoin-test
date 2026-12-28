// 形を切り開いて、512×512の1枚にすき間なく並べる（UV展開）
export const SIZE = 512;
const GAP = 1; // 部品どうしの間（ピクセル）。色のにじみを防ぐ

export function unwrap(pos, index, weigh = null) { // weigh：部品ごとの、絵の中での大きさの倍率
  const nf = index.length / 3, N = new Float64Array(nf * 3), A = new Float64Array(nf);
  const P = (f, k) => { const v = index[f * 3 + k] * 3; return [pos[v], pos[v + 1], pos[v + 2]]; };
  for (let f = 0; f < nf; f += 1) {
    const [a, b, c] = [P(f, 0), P(f, 1), P(f, 2)], u = b.map((x, i) => x - a[i]), v = c.map((x, i) => x - a[i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n);
    A[f] = l / 2; for (let k = 0; k < 3; k += 1) N[f * 3 + k] = l ? n[k] / l : 0;
  }
  // 隣り合う面
  const edges = new Map(), near = Array.from({ length: nf }, () => []);
  for (let f = 0; f < nf; f += 1) for (let k = 0; k < 3; k += 1) {
    const a = index[f * 3 + k], b = index[f * 3 + ((k + 1) % 3)], key = a < b ? a * 4194304 + b : b * 4194304 + a, o = edges.get(key);
    if (o === undefined) edges.set(key, f); else { near[f].push(o); near[o].push(f); }
  }
  // 向きが近い面を集めて、1つの部品にする
  const chart = new Int32Array(nf).fill(-1), charts = [];
  const grow = (faces, limit) => {
    const order = [...faces].sort((a, b) => A[b] - A[a]), free = new Set(faces);
    for (const seed of order) {
      if (!free.has(seed)) continue;
      const id = charts.length, list = [seed], sum = [0, 1, 2].map((k) => N[seed * 3 + k] * (A[seed] + 1e-12)), wait = new Set();
      free.delete(seed); chart[seed] = id; near[seed].forEach((g) => free.has(g) && wait.add(g));
      while (wait.size) {
        const l = Math.hypot(...sum) || 1; let best = -1, bd = limit;
        for (const g of wait) { const d = (N[g * 3] * sum[0] + N[g * 3 + 1] * sum[1] + N[g * 3 + 2] * sum[2]) / l; if (d > bd || (A[g] < 1e-14 && best < 0)) { bd = d; best = g; } }
        if (best < 0) break;
        wait.delete(best); free.delete(best); chart[best] = id; list.push(best);
        for (let k = 0; k < 3; k += 1) sum[k] += N[best * 3 + k] * A[best];
        near[best].forEach((g) => free.has(g) && wait.add(g));
      }
      charts.push(list);
    }
  };
  grow(Array.from({ length: nf }, (_, i) => i), 0.62);
  // 小さすぎる部品は、向きが多少ちがっても隣にくっつける（細切れを減らす）
  for (let id = 0; id < charts.length; id += 1) {
    const c = charts[id]; if (!c.length || c.length > 2) continue;
    const m = [0, 1, 2].map((k) => c.reduce((s, f) => s + N[f * 3 + k] * A[f], 0)), l = Math.hypot(...m) || 1; let best = -1, bd = 0.42;
    for (const f of c) for (const g of near[f]) { const j = chart[g]; if (j === id) continue; const s = [0, 1, 2].map((k) => charts[j].reduce((q, h) => q + N[h * 3 + k] * A[h], 0)), d = c.every((h) => N[h * 3] * s[0] + N[h * 3 + 1] * s[1] + N[h * 3 + 2] * s[2] > 0.35 * Math.hypot(...s)) ? (m[0] * s[0] + m[1] * s[1] + m[2] * s[2]) / l / (Math.hypot(...s) || 1) : 0; if (d > bd) { bd = d; best = j; } }
    if (best >= 0) { c.forEach((f) => { chart[f] = best; }); charts[best].push(...c); charts[id] = []; }
  }
  let flat = charts.filter((c) => c.length).map((c) => project(c, N, A, P));
  // 重なってしまった面は、別の部品に分ける
  flat = flat.flatMap((c) => split(c, N, A, P));
  if (weigh) flat = flat.map((c) => { const k = weigh(c.faces); return { ...c, pts: c.pts.map((t) => t.map(([x, y]) => [x * k, y * k])), w: c.w * k, h: c.h * k, area: c.area * k * k }; });

  // いちばん大きく並べられる倍率をさがす
  const area = flat.reduce((s, c) => s + c.area, 0) || 1;
  let lo = 0, hi = Math.sqrt((SIZE * SIZE) / area) * 1.1, best = null;
  for (let i = 0; i < 9; i += 1) { const s = i ? (lo + hi) / 2 : hi * 0.72, r = place(flat, s); if (r) { best = r; lo = s; } else hi = s; }
  if (!best) best = place(flat, lo || hi * 0.05) || [];
  const uvs = new Float32Array(index.length * 2);
  for (const { c, put } of best) c.faces.forEach((f, i) => { for (let k = 0; k < 3; k += 1) { const [x, y] = put(c.pts[i][k]); uvs[f * 6 + k * 2] = x / SIZE; uvs[f * 6 + k * 2 + 1] = 1 - y / SIZE; } });
  return { uvs, charts: flat.length, fill: (area * lo * lo) / (SIZE * SIZE) };
}

function project(faces, N, A, P) {
  const n = [0, 1, 2].map((k) => faces.reduce((s, f) => s + N[f * 3 + k] * (A[f] + 1e-14), 0)), l = Math.hypot(...n) || 1; n.forEach((_, i) => { n[i] /= l; });
  const t = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], X = cross(t, n), lx = Math.hypot(...X); X.forEach((_, i) => { X[i] /= lx; }); const Y = cross(n, X);
  let pts = faces.map((f) => [0, 1, 2].map((k) => { const p = P(f, k); return [dot(p, X), -dot(p, Y)]; }));
  // 囲む四角がいちばん小さくなる角度に回す
  let bestA = 0, bs = Infinity; const all = pts.flat();
  for (let a = 0; a < 90; a += 6) { const [w, h] = box(all, (a * Math.PI) / 180); if (w * h < bs) { bs = w * h; bestA = (a * Math.PI) / 180; } }
  const cs = Math.cos(bestA), sn = Math.sin(bestA); pts = pts.map((t3) => t3.map(([x, y]) => [x * cs - y * sn, x * sn + y * cs]));
  const x0 = Math.min(...pts.flat().map((p) => p[0])), y0 = Math.min(...pts.flat().map((p) => p[1]));
  pts = pts.map((t3) => t3.map(([x, y]) => [x - x0, y - y0]));
  const w = Math.max(...pts.flat().map((p) => p[0])), h = Math.max(...pts.flat().map((p) => p[1]));
  return { faces, pts, w, h, area: pts.reduce((s, [a, b, c]) => s + Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2, 0) };
}
function box(p, a) { const c = Math.cos(a), s = Math.sin(a); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const [x, y] of p) { const u = x * c - y * s, v = x * s + y * c; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); } return [x1 - x0, y1 - y0]; }

function split(c, N, A, P, depth = 0) {
  if (c.faces.length < 3 || depth > 4) return [c];
  const R = 160, s = R / (Math.max(c.w, c.h) || 1), own = new Int32Array((R + 2) * (R + 2)).fill(-1), bad = new Set();
  [...c.faces.keys()].sort((a, b) => A[c.faces[b]] - A[c.faces[a]]).forEach((i) => { let hit = 0, all = 0; const mine = []; raster(c.pts[i].map(([x, y]) => [x * s, y * s]), R + 2, R + 2, (x, y) => { all += 1; const k = y * (R + 2) + x; if (own[k] >= 0) hit += 1; else mine.push(k); }); if (all > 3 && hit / all > 0.25) bad.add(i); else mine.forEach((k) => { own[k] = i; }); });
  if (!bad.size) return [c];
  const pick = (f) => c.faces.filter((_, i) => f(bad.has(i)));
  return [project(pick((b) => !b), N, A, P), ...split(project(pick((b) => b), N, A, P), N, A, P, depth + 1)];
}

// テトリスのように、下から順に詰める。4方向のうち、いちばん低く置ける向きを選ぶ
function place(charts, s) {
  const sky = new Int32Array(SIZE).fill(0), out = [];
  for (const c of [...charts].sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h))) {
    let best = null;
    for (let r = 0; r < 4; r += 1) {
      const W = (r % 2 ? c.h : c.w) * s, H = (r % 2 ? c.w : c.h) * s, w = Math.ceil(W) + GAP * 2, h = Math.ceil(H) + GAP * 2;
      if (w > SIZE || h > SIZE) continue;
      const turn = ([x, y]) => { x *= s; y *= s; return r === 0 ? [x, y] : r === 1 ? [H0(c, s) - y, x] : r === 2 ? [c.w * s - x, c.h * s - y] : [y, c.w * s - x]; };
      const lo = new Int32Array(w).fill(SIZE), hi = new Int32Array(w).fill(-1);
      for (const t of c.pts) { const q = t.map(turn); for (let e = 0; e < 3; e += 1) line(q[e], q[(e + 1) % 3], (x, y) => { for (let d = 0; d <= GAP * 2; d += 1) { const i = x + d; if (i >= 0 && i < w) { if (y < lo[i]) lo[i] = y; if (y + GAP * 2 + 1 > hi[i]) hi[i] = y + GAP * 2 + 1; } } }); }
      for (let x = 0; x + w <= SIZE; x += 1) {
        let y = 0; for (let i = 0; i < w; i += 1) if (hi[i] >= 0) y = Math.max(y, sky[x + i] - lo[i]);
        if (y + h > SIZE) continue;
        const cost = y + h + x * 0.001; if (!best || cost < best.cost) best = { cost, x, y, w, hi, turn };
      }
    }
    if (!best) return null;
    for (let i = 0; i < best.w; i += 1) if (best.hi[i] >= 0) sky[best.x + i] = Math.max(sky[best.x + i], best.y + best.hi[i]);
    const { x, y, turn } = best; out.push({ c, put: (p) => { const [a, b] = turn(p); return [a + x + GAP, b + y + GAP]; } });
  }
  return out;
}
const H0 = (c, s) => c.h * s;
function line([x0, y0], [x1, y1], fn) { const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 1.5) + 1; for (let i = 0; i <= n; i += 1) fn(Math.floor(x0 + ((x1 - x0) * i) / n), Math.floor(y0 + ((y1 - y0) * i) / n)); }

// 三角形の中のピクセルを順にたどる。grow は外側へはみ出させる幅。fn(x, y, 重心座標)
export function raster([a, b, c], w, h, fn, grow = 0) {
  const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(d) < 1e-9) return;
  const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]) - grow)), x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0]) + grow)), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]) - grow)), y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1]) + grow));
  const la = Math.hypot(b[0] - c[0], b[1] - c[1]) / Math.abs(d) * grow, lb = Math.hypot(a[0] - c[0], a[1] - c[1]) / Math.abs(d) * grow, lc = Math.hypot(a[0] - b[0], a[1] - b[1]) / Math.abs(d) * grow;
  for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) {
    const px = x + 0.5, py = y + 0.5, u = ((b[1] - c[1]) * (px - c[0]) + (c[0] - b[0]) * (py - c[1])) / d, v = ((c[1] - a[1]) * (px - c[0]) + (a[0] - c[0]) * (py - c[1])) / d, t = 1 - u - v;
    if (u >= -la && v >= -lb && t >= -lc) fn(x, y, u, v, t);
  }
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
