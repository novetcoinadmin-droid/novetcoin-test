// 肩の布（マント・冒険者ローブ）。無地の基本の形と、絵の輪郭に合わせた形を作る
// 座標は肩の取り付け位置が原点（cm、右が +X、上が +Y、正面が +Z）。素体（男女とも）を測った寸法で、体と腕が布に埋まらないようにしている
// 布は「首から すそ へ（t）」「正面の合わせ目から、後ろを回って反対の合わせ目へ（s）」の格子。表地と裏地の2枚を、ふちでつなぐ
import { unwrap, raster, SIZE } from './unwrap.js';
import { spread } from './bake.js';
import { cornerNormals } from './normals.js';
import { bleed, ShapeError } from './cutout.js';
import { soften, pixel } from './shape.js';

// 並び：[t, 高さ, 幅の半分, 奥行きの半分, 中心の前後, 正面の開き（ラジアン。1.57で真横）]
const FORM = {
  bcape: { cols: 30, rows: 14, thick: 0.09, pleat: 0.13, square: 2, rows0: [[0, 3.85, 1.2, 1.2, -0.2, 0.3], [0.06, 3.4, 1.25, 1.3, -0.2, 0.28], [0.13, 3.1, 1.55, 1.36, -0.17, 0.4], [0.22, 2.65, 2.0, 1.4, -0.2, 0.72], [0.32, 2.05, 2.5, 1.55, -0.45, 1.2], [0.42, 1.3, 2.75, 1.7, -0.8, 1.6], [0.6, -0.4, 3.1, 1.95, -1.05, 1.72], [1, -4.5, 3.6, 2.35, -1.1, 1.75]] },
  brobe: { cols: 30, rows: 13, thick: 0.1, pleat: 0.1, square: 2.7, hood: true, rows0: [[0, 3.75, 1.2, 1.2, -0.2, 0.42], [0.06, 3.35, 1.27, 1.3, -0.2, 0.3], [0.13, 3.05, 1.68, 1.4, -0.1, 0.16], [0.23, 2.55, 2.3, 1.6, -0.05, 0.12], [0.34, 1.8, 2.85, 1.85, 0, 0.11], [0.46, 0.7, 3.5, 2.05, 0, 0.12], [0.62, -0.9, 3.85, 2.2, 0, 0.15], [1, -4.6, 4.15, 2.5, 0, 0.24]] },
};
export const CLOTH = new Set(Object.keys(FORM));
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t;
function rowAt(list, t) { let i = 0; while (i < list.length - 2 && t > list[i + 1][0]) i += 1; const a = list[i], b = list[i + 1], q = clamp((t - a[0]) / (b[0] - a[0]), 0, 1), pre = list[i - 1] || a, nxt = list[i + 2] || b; return a.map((v, k) => { const m0 = ((b[k] - pre[k]) / (b[0] - pre[0] || 1)) * (b[0] - a[0]), m1 = ((nxt[k] - v) / (nxt[0] - a[0] || 1)) * (b[0] - a[0]), q2 = q * q, q3 = q2 * q; return (2 * q3 - 3 * q2 + 1) * v + (q3 - 2 * q2 + q) * m0 + (-2 * q3 + 3 * q2) * b[k] + (q3 - q2) * m1; }); }
// 角度 a（0＝正面）の点。square が大きいほど、角ばった断面（腕が収まる）
const ring = (w, d, z0, a, n) => { const s = Math.sin(a), c = Math.cos(a), k = 1 / (Math.abs(s) ** n + Math.abs(c) ** n) ** (1 / n); return [w * s * k, z0 + d * c * k]; };

// 絵の各高さの [左端, 右端]（0〜1）と、各列のいちばん下（0〜1）
function outline(img, N = 96) {
  const { width: W, height: H, data } = img, on = (x, y) => data[(y * W + x) * 4 + 3] >= 128, side = [], low = [];
  for (let i = 0; i <= N; i += 1) { const y = clamp(Math.round((i / N) * (H - 1)), 1, H - 2); let a = 0, b = W - 1; while (a < b && !on(a, y)) a += 1; while (b > a && !on(b, y)) b -= 1; side.push(b > a ? [a / W, (b + 1) / W] : side.at(-1) || [0.4, 0.6]); }
  for (let i = 0; i <= N; i += 1) { const x = clamp(Math.round((i / N) * (W - 1)), 0, W - 1); let y = H - 1; while (y > 0 && !on(x, y)) y -= 1; low.push((y + 1) / H); }
  const calm = side.map((_, i) => [0, 1].map((k) => { let s = 0, n = 0; for (let q = -2; q <= 2; q += 1) if (side[i + q]) { s += side[i + q][k]; n += 1; } return s / n; })), at = (l, v) => { const u = clamp(v, 0, 1) * N, i = Math.min(N - 1, Math.floor(u)); return [l[i], l[i + 1], u - i]; };
  return { span: (v) => { const [a, b, t] = at(calm, v); return [lerp(a[0], b[0], t), lerp(a[1], b[1], t)]; }, low: (u) => { const [a, b, t] = at(low, u); return lerp(a, b, t); } };
}

export function makeCloth(base, views = null, say = () => {}) {
  const F = FORM[base], notes = [], { cols, rows } = F, top = F.rows0[0][1], long0 = top - F.rows0.at(-1)[1], wide0 = Math.max(...F.rows0.map((r) => r[2])); say('shape');
  let fit = null, H = long0, wide = wide0 * 2;
  if (views) { // 横幅は基本の形にそろえ、丈は絵の縦横の割合で決める。公式の大きさ（合計 0.300）にも収める
    const f = views.front, sideImg = views.left || views.right; if (f.width / f.height > 8) throw new ShapeError('形がうまく読み取れませんでした。武器がはっきり写った画像を選んでください。');
    H = (wide * f.height) / f.width; if (H > 9.6) { wide = Math.max(wide * 0.8, (wide * 9.6) / H); H = 9.6; } H = Math.max(H, 2.4);
    fit = { front: outline(f), back: views.back && outline(views.back), side: sideImg && outline(sideImg), toward: views.left ? 1 : -1, deep: sideImg ? clamp((H * sideImg.width) / sideImg.height, 2.6, 9) : 0 };
    if (fit.side) { let s = 0; for (let i = 0; i < 8; i += 1) { const [a, b] = fit.side.span(i / 100); s += ((a + b) / 2 - 0.5) * fit.toward * fit.deep; } fit.neck = s / 8; } // 首の所を、体の首に合わせる
  }
  // 正面の絵のまん中に、背景が縦に抜けていれば「前が開いた布」。抜けていなければ、合わせ目を閉じる
  let gap = 0; if (views) { const f = views.front, x = Math.round(f.width / 2); for (let i = 30; i < 90; i += 1) { let hole = false; for (const q of [-0.02, 0, 0.02]) if (f.data[(Math.round((i / 100) * f.height) * f.width + Math.round(x + q * f.width)) * 4 + 3] < 128) hole = true; if (hole) gap += 1 / 60; } }
  const shut = (t) => (!views ? 1 : base === 'bcape' ? clamp((t - 0.17) / 0.3, 0, 1) ** 1.3 : gap > 0.4 ? 1 : 0);
  // 体と腕が入るのに必要な広さ（幅の半分・後ろ・前）
  const body = (y) => { const r = [[3.9, 1.15, -1.35, 0.9], [3.4, 1.3, -1.45, 0.95], [3, 1.72, -1.4, 1], [2.4, 2.08, -1.25, 1.2], [1.5, 2.4, -1.2, 1.25], [0.5, 3.25, -1.65, 1.45], [-0.5, 3.45, -1.75, 1.6], [-1.5, 2.2, -1.75, 1.7], [-3, 2.4, -1, 1.3], [-6, 2.9, -1.4, 0.8]]; let i = 0; while (i < r.length - 2 && y < r[i + 1][0]) i += 1; const t = clamp((r[i][0] - y) / (r[i][0] - r[i + 1][0]), 0, 1); return r[i].map((v, k) => lerp(v, r[i + 1][k], t)); };
  const point = (s, t) => { // s：-1（向かって右の合わせ目）〜 1（左の合わせ目）。0 が背中のまん中
    const r = rowAt(F.rows0, t); r[5] *= shut(t); const a = Math.PI + s * (Math.PI - r[5]), fold = F.pleat * Math.max(0, t - 0.25) * Math.cos(s * Math.PI * 6); let [x, z] = ring(r[2] + fold, r[3] + fold, r[4], a, lerp(2, F.square, clamp(t * 3, 0, 1))), v = (top - r[1]) / long0;
    if (!fit) return [x, r[1], z];
    const u0 = x / wide0 / 2 + 0.5, backness = clamp(0.5 - Math.cos(a) * 1.5, 0, 1), hemF = fit.front.low(clamp(u0, 0.05, 0.95)), hemB = fit.back ? fit.back.low(clamp(1 - u0, 0.05, 0.95)) : hemF, hem = clamp(lerp(hemF, hemB, backness), 0.3, 1); v *= lerp(1, hem, clamp(t * 1.5, 0, 1)); // すその線
    const y = top - v * H, need = body(y), sp = fit.front.span(v), edge = r[2] * Math.max(...[1, r[5] > 1.57 ? Math.sin(r[5]) : 1]), k = x / edge, robe = base === 'brobe', hug = robe ? 1 : clamp((y - 1) / 1.1, 0, 1); // hug：体に沿わせる強さ。マントは胸から下で後ろへ離す。k：-1〜1
    const mid = ((sp[0] + sp[1]) / 2 - 0.5) * wide, half = Math.max(((sp[1] - sp[0]) / 2) * wide, lerp(Math.min(2.2, need[1]), need[1], hug)); x = mid * clamp(t * 2, 0, 1) + k * half;
    if (fit.side) { const q = fit.side.span(v), e = q.map((n) => (n - 0.5) * fit.toward * fit.deep - fit.neck - 0.2).sort((m, n) => m - n), z1 = r[4] + r[3] * (r[5] > 1.57 ? Math.cos(r[5]) : 1), z2 = r[4] - r[3]; let zf = e[1], zb = Math.min(e[0], need[2]); zf = lerp(Math.min(Math.max(zf, zb + 0.3), z1), Math.max(zf, need[3] + (robe ? 0 : 0.12)), hug); z = lerp(zb, zf, clamp((z - z2) / (z1 - z2 || 1), 0, 1.05)); }
    if (!robe) { const soft = (q) => { const c = clamp(q, 0, 1); return c * c * (3 - 2 * c); }, w = soft((2.1 - y) / 0.9) * soft((Math.abs(x) - 0.5) / 0.7); z = lerp(z, Math.min(z, y > -1.6 ? -1.25 : z), w); } // ひじから手までは、布を腕の後ろへ通す
    return [x, y, z];
  };
  const P = [], I = [], inner = [], quad = (a, b, c, d, lining) => { I.push(a, b, c, a, c, d); inner.push(lining, lining); }, g = (i, j) => j * (cols + 1) + i, n1 = (cols + 1) * (rows + 1), T = (j) => { const q = j / rows; return q < 0.45 ? q * 0.78 : lerp(0.351, 1, (q - 0.45) / 0.55); };
  for (let j = 0; j <= rows; j += 1) for (let i = 0; i <= cols; i += 1) P.push(...point((i / cols) * 2 - 1, T(j)));
  for (let j = 0; j <= rows; j += 1) for (let i = 0; i <= cols; i += 1) { // 裏地は、面の内側へ厚みの分だけずらす
    const at = (a, b) => { const o = g(clamp(a, 0, cols), clamp(b, 0, rows)) * 3; return P.slice(o, o + 3); }, u = at(i + 1, j).map((v, k) => v - at(i - 1, j)[k]), w = at(i, j + 1).map((v, k) => v - at(i, j - 1)[k]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1; at(i, j).forEach((v, k) => P.push(v + (n[k] / l) * F.thick));
  }
  for (let j = 0; j < rows; j += 1) for (let i = 0; i < cols; i += 1) { quad(g(i, j), g(i, j + 1), g(i + 1, j + 1), g(i + 1, j), 0); quad(n1 + g(i, j), n1 + g(i + 1, j), n1 + g(i + 1, j + 1), n1 + g(i, j + 1), 1); }
  for (let i = 0; i < cols; i += 1) { quad(g(i, 0), g(i + 1, 0), n1 + g(i + 1, 0), n1 + g(i, 0), 0); quad(g(i, rows), n1 + g(i, rows), n1 + g(i + 1, rows), g(i + 1, rows), 0); }
  for (let j = 0; j < rows; j += 1) { quad(g(0, j), n1 + g(0, j), n1 + g(0, j + 1), g(0, j + 1), 0); quad(g(cols, j), g(cols, j + 1), n1 + g(cols, j + 1), n1 + g(cols, j), 0); }
  const clothEnd = I.length; if (F.hood && !views) hood(P, quad); // 絵から作るときは、フードも輪郭に入っているので足さない
  // 表が外を向くようにそろえる
  for (const [from, to] of [[0, clothEnd], [clothEnd, I.length]]) { let vol = 0; for (let f = from; f < to; f += 3) { const [a, b, c] = [0, 1, 2].map((k) => P.slice(I[f + k] * 3, I[f + k] * 3 + 3)); vol += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]); } if (vol < 0) for (let f = from; f < to; f += 3) [I[f + 1], I[f + 2]] = [I[f + 2], I[f + 1]]; }
  say('uv'); const positions = Float32Array.from(P), index = Uint32Array.from(I), normals = cornerNormals(positions, index, 0.35), { uvs } = unwrap(positions, index, (l) => (inner[l[0]] ? 0.62 : 1)), mesh = { positions, index, normals, uvs, exact: true }; if (!views) return { mesh };

  // 絵を塗る。表地は向きに合う絵から、マントの裏地は正面の絵（開いた所から見えている裏地）から写す
  say('paint'); const { front, back, left, right, top: plan } = views, clear = (t) => t && bleed(t, Math.max(1, Math.round(t.height / 500)), 2000), X = { front: clear(front), back: clear(back), left: clear(left), right: clear(right), plan: clear(plan) }, softF = soften(front), softB = back ? soften(back) : softF, side = left || right, image = new Uint8ClampedArray(SIZE * SIZE * 4), done = new Uint8Array(SIZE * SIZE);
  const rowsX = Array.from({ length: 97 }, () => [9, -9]); for (let o = 0; o < n1 - cols - 1; o += 1) { const [xa, ya, xb, yb] = [P[o * 3], P[o * 3 + 1], P[(o + cols + 1) * 3], P[(o + cols + 1) * 3 + 1]].map((q, k) => (k % 2 ? clamp(((top - q) / H) * 96, 0, 96) : q)); for (let v = Math.floor(Math.min(ya, yb)); v <= Math.ceil(Math.max(ya, yb)); v += 1) { const q = xa + (xb - xa) * clamp((v - ya) / (yb - ya || 1), 0, 1); rowsX[v][0] = Math.min(rowsX[v][0], q); rowsX[v][1] = Math.max(rowsX[v][1], q); } } for (let i = 1; i < 97; i += 1) if (rowsX[i][0] > rowsX[i][1]) rowsX[i] = rowsX[i - 1];
  // 体に合わせて広げた分は、絵も一緒に広げる
  const uOf = (o, x, v, flip) => { const [a, b] = rowsX[clamp(Math.round(v * 96), 0, 96)], q = o.span(v), t = clamp((x - a) / (b - a || 1), 0.004, 0.996); return lerp(q[0], q[1], flip ? 1 - t : t); };
  const colorAt = ([x, y, z], [a, b, c], lining) => {
    const v = clamp((top - y) / H, 0.002, 0.998), uf = uOf(fit.front, x, v, false), ub = fit.back ? uOf(fit.back, x, v, true) : uf;
    if (lining) { if (base === 'bcape' && c > 0.1) return pixel(X.front, uf, v); return pixel(c > 0 ? softB : softF, c > 0 && back ? ub : uf, v).map((e, k) => (k < 3 ? e * 0.6 : e)); }
    const w = [Math.max(0, c), Math.max(0, -c), side ? Math.max(0, -a) : 0, side ? Math.max(0, a) : 0, plan ? Math.max(0, b) * 1.1 : 0].map((e) => e ** 10), n = w.reduce((s, e) => s + e, 0), out = [0, 0, 0, 255]; if (n < 1e-12) return pixel(X.front, uf, v); const add = (px, k) => { for (let q = 0; q < 3; q += 1) out[q] += (px[q] * k) / n; }, us = clamp((z + fit.neck + 0.2) / (fit.deep || 1) + 0.5, 0.01, 0.99);
    if (w[0]) add(pixel(X.front, uf, v), w[0]); if (w[1]) add(back ? pixel(X.back, ub, v) : pixel(X.front, uf, v), w[1]); if (w[2]) add(left ? pixel(X.left, us, v) : pixel(X.right, 1 - us, v), w[2]); if (w[3]) add(right ? pixel(X.right, 1 - us, v) : pixel(X.left, us, v), w[3]); if (w[4]) add(pixel(X.plan, clamp(x / wide + 0.5, 0, 1), clamp((z + (fit.deep || 5) / 2) / (fit.deep || 5), 0, 1)), w[4]); return out;
  };
  for (const grow of [0, 1]) for (let f = 0; f < index.length; f += 3) {
    const q = [0, 1, 2].map((e) => [0, 1, 2].map((k) => positions[index[f + e] * 3 + k])), N = [0, 1, 2].map((e) => [0, 1, 2].map((k) => normals[(f + e) * 3 + k])), t = [0, 1, 2].map((e) => [uvs[f * 2 + e * 2] * SIZE, (1 - uvs[f * 2 + e * 2 + 1]) * SIZE]);
    raster(t, SIZE, SIZE, (x, y, a, b, e) => { const o = y * SIZE + x; if (done[o]) return; done[o] = 1; const mix = (l) => [0, 1, 2].map((k) => a * l[0][k] + b * l[1][k] + e * l[2][k]), n = mix(N), l = Math.hypot(...n) || 1; image.set(colorAt(mix(q), n.map((k) => k / l), inner[f / 3]), o * 4); }, grow);
  }
  spread(image, done); return { mesh, image, notes };
}
// 背中にたたんだフード：首の後ろを回る、三日月形のふくらみ
function hood(P, quad) {
  const A = 14, B = 7, at = P.length / 3; for (let i = 0; i <= A; i += 1) { const s = (i / A) * 2 - 1, a = Math.PI + s * 2.15, fat = Math.max(0.04, Math.cos((s * Math.PI) / 2) ** 0.6), [x, z] = ring(1.42 + fat * 0.22, 1.3 + fat * 0.42, -0.2, a, 2), n = [Math.sin(a), Math.cos(a)]; for (let k = 0; k < B; k += 1) { const q = (k / B) * Math.PI * 2, out = Math.cos(q) * 0.52 * fat, up = Math.sin(q) * 0.42 * fat - (out > 0 ? out * 0.7 : 0) - fat * 0.12; P.push(x + n[0] * out, 3.3 + up, z + n[1] * out); } }
  for (let i = 0; i < A; i += 1) for (let k = 0; k < B; k += 1) { const a = at + i * B + k, b = at + i * B + ((k + 1) % B); quad(a, b, b + B, a + B, 0); }
}
