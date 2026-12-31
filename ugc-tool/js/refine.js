// 絵とちがう場所を見つけて、そこだけを直す（score.js の結果を使う。計算だけ）
//   hem：足の服のすその線。布の面には、これより下（脚）の色を貼らない。off：丈が絵と合わせきれなかった（柄が二重になるので、布は貼り直さない）
//   spots(rate)                … ちがう場所。直すときと、画面で知らせるときに使う
//   repair(mesh, image, views, rate) … ちがう場所の色だけを、絵の同じ場所の色で塗り直した画像を返す
import { raster } from './unwrap.js';
import { SEE, lab, lay } from './score.js';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), FAR = 95; // FAR：横の絵の色を、正面から貼った色とどこまでちがってよいか（別の部品の色がうつらないように）

// 向きごとの、色のちがいの地図（0〜。10をこえると、見てわかるちがい）
function gaps({ W, H, seen, want }) {
  const o = new Float32Array(W * H); for (let i = 0; i < o.length; i += 1) if (want.a[i] >= 0.5 && seen.a[i] && !seen.leg?.[i]) { const p = lab(want.c[i * 3], want.c[i * 3 + 1], want.c[i * 3 + 2]), q = lab(seen.c[i * 3], seen.c[i * 3 + 1], seen.c[i * 3 + 2]); o[i] = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); }
  return o;
}
// まわり（縦横 r 点ずつ）の平均
function blur(g, W, H, r) { const o = new Float32Array(g.length), S = new Float64Array((W + 1) * (H + 1)); for (let y = 0; y < H; y += 1) { let s = 0; for (let x = 0; x < W; x += 1) { s += g[y * W + x]; S[(y + 1) * (W + 1) + x + 1] = S[y * (W + 1) + x + 1] + s; } } for (let y = r; y < H - r; y += 1) for (let x = r; x < W - r; x += 1) { const t = (y - r) * (W + 1), b = (y + r + 1) * (W + 1); o[y * W + x] = (S[b + x + r + 1] - S[b + x - r] - S[t + x + r + 1] + S[t + x - r]) / (2 * r + 1) ** 2; } return o; }
// 基準に届かない向きの、いちばんちがう所 { id, kind: 'shape' | 'color', at: 0 上 1 中 2 下 }
export function spots(rate, goal) {
  const out = []; for (const v of rate.list) for (const kind of ['shape', 'color']) {
    if (v[kind] === null || v[kind] >= goal) continue; const g = kind === 'color' && gaps(v), sum = [0, 0, 0];
    for (let i = 0; i < v.W * v.H; i += 1) sum[Math.min(2, Math.floor((Math.floor(i / v.W) / v.H) * 3))] += g ? Math.min(60, g[i]) : Number((v.want.a[i] >= 0.5) !== (v.seen.a[i] > 0));
    out.push({ id: v.id, kind, at: sum.indexOf(Math.max(...sum)) });
  }
  return out;
}
// skip：直さない面（布の裏地）　arm：身体の服のとき、腕の面。ちがう所だけでなく全体を貼り直し（つぎはぎの線を残さない）、横の絵は腕だけに使う
export function repair({ positions: P, index: I, uvs, normals: N, skip, arm, hem }, image, views, rate, size = 512) {
  const both = rate.list.some((x) => (x.id === 'left' || x.id === 'right') && x.color !== null), out = image.slice(), order = ['left', 'right', 'back', 'front'], M = 2;
  const eyes = {}, corner = (f, e) => [0, 1, 2].map((c) => P[I[f + e] * 3 + c]); for (const id of order) { // 向きごとの、色のちがいと、いちばん手前の奥行き
    const v = rate.list.find((x) => x.id === id); if (!v || v.color === null) continue; const [d, h, sg] = SEE[id], near = id === 'front' || id === 'left' ? 1 : -1, { top, px, mid } = v.at, { W, H } = v, at = (p) => [W / 2 + ((p[h] - mid) * sg) / px, (top - p[1]) / px], z = new Float32Array(W * M * H * M).fill(-Infinity);
    for (let f = 0; f < I.length; f += 3) { const q = [0, 1, 2].map((e) => corner(f, e)); raster(q.map((p) => at(p).map((n) => n * M)), W * M, H * M, (x, y, a, b, c) => { const o = y * W * M + x, t = (a * q[0][d] + b * q[1][d] + c * q[2][d]) * near; if (t > z[o]) z[o] = t; }, 0); }
    const g = gaps(v); eyes[id] = { d, h, near, W, H, at, z, g, calm: blur(g, W, H, 3), a: v.want.a, slack: px * 5 };
  }
  // その場所が、ほかの向きからも見えていて、もう絵と合っているか（合っている所を、こちらの絵でこわさない）
  const fine = (id, p, m, own) => Object.entries(eyes).some(([k, e]) => { if (k === id || m[e.d] * e.near < 0.35) return false; const [sx, sy] = e.at(p), X = Math.floor(sx), Y = Math.floor(sy); if (X < 0 || Y < 0 || X >= e.W || Y >= e.H) return false; const z = e.z[Math.min(e.H * M - 1, Math.floor(sy * M)) * e.W * M + Math.min(e.W * M - 1, Math.floor(sx * M))]; return p[e.d] * e.near > z - e.slack && e.a[Y * e.W + X] >= 0.95 && e.calm[Y * e.W + X] < Math.max(20, own * 0.7); });
  for (const id of order) {
    const v = rate.list.find((x) => x.id === id); if (!v || v.color === null) continue;
    const [d, h] = SEE[id], side = id === 'left' || id === 'right', near = id === 'front' || id === 'left' ? 1 : -1, { px, x0, k } = v.at, { W, H } = v, pic = views[id], { g, z, at, calm } = eyes[id], bad = new Uint8Array(W * H);
    for (let y = 1; y < H - 1; y += 1) for (let x = 1; x < W - 1; x += 1) if (arm || g[y * W + x] > 8) for (const o of [0, 1, -1, W, -W]) bad[y * W + x + o] = 1;
    for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if (bad[y * W + x] && [1, -1, W, -W].some((o) => !(v.want.a[y * W + x + o] >= 0.95))) bad[y * W + x] = 0; // 輪郭のふちは、背景がまざって点々になるので直さない
    const soft = new Float32Array(W * H); for (let y = 2; y < H - 2; y += 1) for (let x = 2; x < W - 2; x += 1) if (bad[y * W + x]) { let n = 0; for (let j = -2; j <= 2; j += 1) for (let i = -2; i <= 2; i += 1) n += bad[(y + j) * W + x + i]; soft[y * W + x] = clamp((n / 25 - 0.2) / 0.4, 0, 1); } // 直す所と直さない所のさかいを、なめらかにする
    let lo0 = 9e9, hi0 = -9e9; for (let i = 0; i < P.length; i += 3) { lo0 = Math.min(lo0, P[i]); hi0 = Math.max(hi0, P[i]); } let lo = 9e9, hi = -9e9; for (let i = d; i < P.length; i += 3) { lo = Math.min(lo, P[i]); hi = Math.max(hi, P[i]); } const slack = (hi - lo) * 0.03 + px * 3;
    for (let f = 0; f < I.length; f += 3) {
      if (hem?.limb?.[f / 3]) continue; // 脚とくつは、部位ごとに合わせて塗ってある。立ち方が絵とちがうので、同じ場所の色（しっぽなど）を写さない
      if (skip?.[f / 3] || (arm && side && !arm[f / 3])) continue; const q = [0, 1, 2].map((e) => corner(f, e)), a1 = q[1].map((n, c) => n - q[0][c]), a2 = q[2].map((n, c) => n - q[0][c]), n = [a1[1] * a2[2] - a1[2] * a2[1], a1[2] * a2[0] - a1[0] * a2[2], a1[0] * a2[1] - a1[1] * a2[0]], face = (n[d] * near) / (Math.hypot(...n) || 1); if (face < 0.15) continue;
      raster([0, 1, 2].map((e) => [uvs[f * 2 + e * 2] * size, (1 - uvs[f * 2 + e * 2 + 1]) * size]), size, size, (x, y, a, b, c) => {
        const p = [0, 1, 2].map((e) => a * q[0][e] + b * q[1][e] + c * q[2][e]), [sx, sy] = at(p), X = clamp(Math.floor(sx), 0, W - 1), Y = clamp(Math.floor(sy), 0, H - 1); if (!bad[Y * W + X]) return;
        const m = [0, 1, 2].map((e) => a * N[f * 3 + e] + b * N[f * 3 + 3 + e] + c * N[f * 3 + 6 + e]), l = Math.hypot(...m) || 1; if (skip && !arm && side && (m[0] / l > 0.4 || p[0] > lo0 + (hi0 - lo0) * 0.55)) return; // 布の前のほうは、正面の絵で塗ったまま
         const turn = clamp(Math.min((m[d] * near) / l - 0.3, (m[d] * near - (both ? Math.abs(m[h]) : 0)) / l + 0.1) / 0.2, 0, 1); if (!turn || (!arm && fine(id, p, m.map((n) => n / l), calm[Y * W + X]))) return; // その向きを、いちばん向いている所だけ（正面と横で取り合わないように。さかいはなめらかに）
        const deep = z[clamp(Math.floor(sy * M), 0, H * M - 1) * W * M + clamp(Math.floor(sx * M), 0, W * M - 1)]; if (p[d] * near < deep - slack) return; // 手前の物にかくれている所は直さない
        const u = clamp((sx - x0) * k, 0, pic.width - 1); let r = clamp(sy * k, 0, pic.height - 1); if (hem?.floor?.[id] && hem.cloth[f / 3]) r = lay(hem.floor[id], u / pic.width, r / pic.height) * pic.height; else if (hem?.line && hem.cloth[f / 3]) { if (hem.off) return; const [mid, out, wide, beside] = hem.line, t = clamp((Math.abs(u / pic.width - 0.5) / wide - 0.95) / 0.3, 0, 1); if (r / pic.height > (side ? beside : mid + (out - mid) * t) - 0.004) return; } let s = 0; const col = [0, 0, 0];
        for (const [i, j] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const o = (clamp(Math.round(r + j * k * 0.25), 0, pic.height - 1) * pic.width + clamp(Math.round(u + i * k * 0.25), 0, pic.width - 1)) * 4; if (pic.data[o + 3] < 200) continue; s += 1; for (let e = 0; e < 3; e += 1) col[e] += pic.data[o + e]; }
        if (s < 3) return; const o = (y * size + x) * 4, gap = side ? Math.hypot(...[0, 1, 2].map((e) => col[e] / s - image[o + e])) : 0, t = (arm ? 1 : clamp((FAR + 40 - gap) / 40, 0, 1)) * turn * soft[Y * W + X]; for (let e = 0; e < 3; e += 1) out[o + e] = out[o + e] * (1 - t) + (col[e] / s) * t;
      }, 0);
    }
  }
  return out;
}
