// テンプレートの形を、絵の輪郭に合わせて変える。変えた形にUVを作り、絵を貼った512px画像まで作る
// 単位と向きは basics.js と同じ：握る位置が原点、上が +Y、幅が Z、厚みが X。正面の絵は +X 側から見た姿（絵の右 = -Z）
import { MeshoptSimplifier as S } from '../vendor/meshopt_simplifier.js';
import { unwrap, raster, SIZE } from './unwrap.js';
import { spread } from './bake.js';
import { cornerNormals } from './normals.js';
import { bleed, upright, ShapeError } from './cutout.js';
import { molder, moveAll } from './mold.js';
import { findCut, evenUp, keepPart, makeRod } from './parts.js';

const ROWS = 240, N = 120, TARGET = 1950, MAX_SIDE = 19.5, MAX_SUM = 29;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// ---------- テンプレートを調べる ----------
// 下から順に、幅・厚み・断面の丸みを並べた表にする
export function readTemplate({ positions: P, index: I }) {
  let lo = Infinity, hi = -Infinity; for (let i = 1; i < P.length; i += 3) { lo = Math.min(lo, P[i]); hi = Math.max(hi, P[i]); }
  const long = hi - lo, rows = Array.from({ length: N }, () => []);
  for (let f = 0; f < I.length; f += 3) { // 各高さで切った断面の点を集める
    const v = [0, 1, 2].map((k) => [P[I[f + k] * 3], P[I[f + k] * 3 + 1], P[I[f + k] * 3 + 2]]), ys = v.map((p) => ((p[1] - lo) / long) * N - 0.5);
    for (let r = Math.max(0, Math.ceil(Math.min(...ys))); r <= Math.min(N - 1, Math.floor(Math.max(...ys))); r += 1) for (let e = 0; e < 3; e += 1) { const a = ys[e], b = ys[(e + 1) % 3]; if ((a - r) * (b - r) <= 0 && a !== b) { const t = (r - a) / (b - a); rows[r].push([v[e][0] + (v[(e + 1) % 3][0] - v[e][0]) * t, v[e][2] + (v[(e + 1) % 3][2] - v[e][2]) * t]); } }
  }
  const width = [], thick = [], cut = [];
  for (const p of rows) {
    if (!p.length) { width.push(0); thick.push(0); cut.push([1, 1, 1, 1, 0]); continue; }
    const z0 = Math.min(...p.map((q) => q[1])), z1 = Math.max(...p.map((q) => q[1])), t = Math.max(...p.map((q) => Math.abs(q[0]))), c = p.reduce((m, q) => (Math.abs(q[0]) > Math.abs(m[0]) ? q : m), p[0])[1], hw = Math.max(z1 - c, c - z0, 1e-6);
    width.push(z1 - z0); thick.push(t);
    cut.push([0, 0.25, 0.5, 0.75, 1].map((s) => { const near = p.filter((q) => Math.abs(q[1] - c) / hw >= s - 0.16).map((q) => Math.abs(q[0])); return near.length && t ? Math.max(...near) / t : 0; }));
  }
  return { long, lo, grip: clamp((0 - lo) / long, 0, 1), width, thick, cut };
}

// ---------- 絵を調べる ----------
const spans = (img, y) => { const { width: W, data } = img, out = []; let a = -1; for (let x = 0; x <= W; x += 1) { const on = x < W && data[(y * W + x) * 4 + 3] >= 128; if (on && a < 0) a = x; if (!on && a >= 0) { out.push([a, x]); a = -1; } } return out; };
function profile(img) { // 下から順に [左端, 右端]
  return Array.from({ length: N }, (_, i) => { const y = clamp(Math.floor((1 - (i + 0.5) / N) * img.height), 0, img.height - 1), s = spans(img, y); return s.length ? [s[0][0], s.at(-1)[1]] : null; });
}
const profile2 = (img) => Array.from({ length: N }, (_, i) => spans(img, clamp(Math.floor((1 - (i + 0.5) / N) * img.height), 0, img.height - 1))); // 切れ目ごとに分けたもの
const widths = (img) => profile(img).map((s) => (s ? s[1] - s[0] : 0));

// 幅の変わり方が似るように、絵の高さとテンプレートの高さを対応づける（鍔は鍔に、握りは握りに合う）
function match(a, b) {
  const na = Math.max(...a) || 1, nb = Math.max(...b) || 1, C = new Float64Array(N * N).fill(Infinity), from = new Int8Array(N * N), steps = [[1, 1, 0], [1, 0, 0.03], [0, 1, 0.03]];
  for (let i = 0; i < N; i += 1) for (let j = 0; j < N; j += 1) {
    if (Math.abs(i - j) > N * 0.3) continue;
    const here = Math.abs(a[i] / na - b[j] / nb) + (Math.abs(i - j) / N) * 0.12; if (!i && !j) { C[0] = here; continue; }
    steps.forEach(([di, dj, pen], k) => { if (i >= di && j >= dj) { const c = C[(i - di) * N + j - dj] + here + pen; if (c < C[i * N + j]) { C[i * N + j] = c; from[i * N + j] = k; } } });
  }
  const sum = new Float64Array(N), cnt = new Float64Array(N); let i = N - 1, j = N - 1;
  while (true) { sum[i] += j; cnt[i] += 1; if (!i && !j) break; const [di, dj] = steps[from[i * N + j]]; i -= di; j -= dj; }
  let map = Array.from(sum, (s, k) => s / (cnt[k] || 1)); map = map.map((_, k) => { let s = 0, c = 0; for (let q = -2; q <= 2; q += 1) if (map[k + q] !== undefined) { s += map[k + q]; c += 1; } return s / c; });
  return { map, cost: C[N * N - 1] / N };
}
const pick = (arr, x) => { const i = clamp(Math.floor(x), 0, arr.length - 1), j = Math.min(arr.length - 1, i + 1), t = clamp(x - i, 0, 1); return arr[i] * (1 - t) + arr[j] * t; };

// 元の形の段差を、絵の同じ段差に合わせる。段差の間は、同じ割合でのばす。返り値：元の形の高さ → 絵の高さ
function align(img, tpl, keys) {
  const wi = Math.max(...img) || 1, wt = Math.max(...tpl.width) || 1, a = img.map((v) => Math.log(Math.max(v / wi, 0.04))), b = tpl.width.map((v) => Math.log(Math.max(v / wt, 0.04)));
  const at = [0, ...keys.map((y) => ((y - tpl.lo) / tpl.long) * N), N], pickAt = (l, x) => l[clamp(Math.floor(x), 0, N - 1)], from = []; let best = new Float64Array(N + 1).fill(Infinity); best[0] = 0;
  for (let s = 1; s < at.length; s += 1) {
    const long = at[s] - at[s - 1], M = clamp(Math.round(long), 3, 14), next = new Float64Array(N + 1).fill(Infinity), back = new Int16Array(N + 1);
    for (let j = 1; j <= N; j += 1) { if (s === at.length - 1 && j < N) continue; for (let i = Math.max(0, Math.floor(j - long * 4)); i <= j - Math.max(1, long * 0.25); i += 1) {
      if (!Number.isFinite(best[i])) continue; const q = Array.from({ length: M }, (_, m) => pickAt(a, i + ((m + 0.5) / M) * (j - i)) - pickAt(b, at[s - 1] + ((m + 0.5) / M) * long)), k = [...q].sort((x, y) => x - y)[M >> 1];
      const c = best[i] + ((long + 4) / N) * (q.reduce((t, v) => t + Math.abs(v - k), 0) / M + 0.12 * Math.abs(k) + 0.1 * Math.abs(Math.log((j - i) / long))); if (c < next[j]) { next[j] = c; back[j] = i; } } }
    best = next; from.push(back);
  }
  const put = [N]; for (let s = from.length - 1; s >= 0; s -= 1) put.unshift(from[s][put[0]]);
  if (!Number.isFinite(best[N])) return Array.from({ length: N }, (_, r) => r);
  return Array.from({ length: N }, (_, r) => { const x = r + 0.5; let s = 0; while (s < at.length - 2 && x >= at[s + 1]) s += 1; return put[s] + ((x - at[s]) / (at[s + 1] - at[s])) * (put[s + 1] - put[s]) - 0.5; });
}

// 絵の上下が逆でないかを、テンプレートとの似かたで決める
export function bestTurn(cut, base, tpl, side) {
  const t = side ? tpl.thick : tpl.width, cost = (deg) => match(widths(upright(cut, deg, false, ROWS)), t).cost, a = cost(base), b = cost(base + 180);
  return b < a * 0.8 ? base + 180 : base; // はっきり違うときだけ逆にする（弓のように上下が似たものは、選んだ絵の向きのまま）
}

// 持ち手と武器の部分の境目。hand：選んだ形での高さ
const cutOf = (tpl, views, hand) => findCut(views, clamp((pick(align(widths(views.front), tpl, [hand]), ((hand - tpl.lo) / tpl.long) * N - 0.5) + 0.5) / N, 0, 1));
// 境目の高さを、正面の絵にそろえた絵。分けられない絵は null（分けて作るときは、くらべるのも色を直すのも、この絵を使う）
export function lineUp(template, views, hand) { const cut = cutOf(readTemplate(template), views, hand); if (!cut) return null; const v = { ...views }; for (const id of ['left', 'right', 'back']) if (v[id]) v[id] = evenUp(v[id], cut.own[id], cut.at); return v; }

// ---------- 形を作る ----------
// views: 名前で意味が決まる。{ front 正面, left 側面左, right 側面右, back 背面, top 上から, bottom 下から }（正面だけ必須）
//   left   ＝正面の絵の左側（+Z）から見た姿。絵の右が武器の正面
//   right  ＝正面の絵の右側（-Z）から見た姿。絵の左が武器の正面
//   top    ＝真上から見た姿。絵の右は正面の絵と同じ右、絵の下が武器の正面
//   bottom ＝真下から見た姿。絵の右は正面の絵と同じ右、絵の上が武器の正面
// 左右の片方だけのときは、左右対称とみなす。形には 正面（輪郭）・左右（厚み）・上下（真横に切った形）を使う
// redo：もう作った形 { positions, index, uvs } を渡すと、形は作り直さず、絵を塗る用意だけをする
// 返り値の paint(形, 種類, mold) で、ブロックの数字に合わせて絵だけを塗り直せる
export async function makeShape(template, views, say = () => {}, redo = null, plate = false, keep = null, tune = null) { // keep：basics.js の keepOf。渡すと、選んだ形の部品を残し、寸法だけを絵に合わせる
  // plate：盾のような板。前と後ろの絵を、ふちまで使う
  await S.ready; say('shape');
  const bare = plate && !keep; // 盾を、輪郭から作る
  const tpl = readTemplate(template);
  // tune.hand：持ち手と武器の部分に分けて作る。数字は、選んだ形の境目の高さ
  let split = null; if (tune?.hand !== undefined && !keep && !plate) {
    split = cutOf(tpl, views, tune.hand); if (!split && !redo) throw new ShapeError('分けられない絵'); if (split) split.grip = (tpl.grip / ((tune.hand - tpl.lo) / tpl.long)) * split.at;
  }
  const fit = (v, h) => { const k = v.height / h, w = Math.max(3, Math.round(v.width / k)); return { k, w }; };
  const img = views.front, { k, w } = fit(img, ROWS), pad = 3, W = w + pad * 2, H = ROWS + pad * 2, a = new Float32Array(W * H);
  for (let y = 0; y < ROWS; y += 1) for (let x = 0; x < w; x += 1) { let s = 0, c = 0; const m = Math.max(1, Math.round(k)); for (let j = 0; j < m; j += 1) for (let i = 0; i < m; i += 1) { const X = Math.min(img.width - 1, Math.floor(x * k + i)), Y = Math.min(img.height - 1, Math.floor(y * k + j)); s += img.data[(Y * img.width + X) * 4 + 3]; c += 1; } a[(y + pad) * W + x + pad] = s / c / 255; }
  let soft = blur(a, W, H); for (let i = 0; i < soft.length; i += 1) soft[i] = Math.max(soft[i], a[i] * 0.55); // 細い線が消えないように
  const px = tpl.long / ROWS, to = keep && align(widths(img), tpl, keep.keys), map = to ? Array.from({ length: N }, (_, i) => { let r = 0; while (r < N - 2 && to[r + 1] < i) r += 1; return clamp(r + (i - to[r]) / (to[r + 1] - to[r] || 1), 0, N - 1); }) : match(widths(img), tpl.width).map, level = (y) => pick(map, clamp((1 - (y - pad) / ROWS) * N - 0.5, 0, N - 1));
  const L = views.left && depthOf(views.left, tpl, 1), Q = views.right && depthOf(views.right, tpl, -1), side = !!(L || Q), notes = [];
  const fp = profile(img), rowOf = (y) => clamp((1 - (y - pad) / ROWS) * N - 0.5, 0, N - 1), spanAt = (y) => { const s = fp[Math.round(rowOf(y))]; return s ? [s[0] / k + pad, s[1] / k + pad] : null; };
  const X0 = Math.min(...fp.filter(Boolean).map((v) => v[0])) / k + pad, X1 = Math.max(...fp.filter(Boolean).map((v) => v[1])) / k + pad;
  // その高さでの左右の位置。0＝左端 1＝右端。丸い形は左右が同じだけ細くなるので端に合わせ、片側だけ欠けた形は、欠けた所をそのまま欠けとみなす
  const across = (x, y) => { const v = spanAt(y); if (!v) return 0.5; const t = Math.max(0, Math.min(v[0] - X0, X1 - v[1])); return clamp((x - X0 - t) / Math.max(1e-6, X1 - X0 - t * 2), 0, 1); };
  const sided = (key, x, y) => { const at = rowOf(y); if (!L || !Q) return pick((L || Q)[key], at); const t = across(x, y), m = t * t * (3 - 2 * t); return pick(L[key], at) * (1 - m) + pick(Q[key], at) * m; }; // 左側は左の絵、右側は右の絵、まん中はなめらかにつなぐ
  // 輪郭から作るとき：横の絵で片側だけ出っぱる物（鎖の宝石など）は、本体から分けて、その物だけを前後にずらす
  const lone = !keep && !plate && side && looseOf(L || Q, img, k, px, pad);
  const sec = sectionOf(views, fp, k, px, side && [L, Q].filter(Boolean), notes);

  // 輪郭からの距離と、その部分の太さ
  const D = distance(soft, W, H), R = ridge(D, W, H); let h = new Float32Array(W * H); const body = new Float32Array(W * H), mid = new Float32Array(W * H); // body：その部分のまん中の厚み　mid：厚みの中心の、前後のずれ
  const run = (i, step) => { let c = 0; while (D[i] > 0) { c += 1; i += step; } return c; }; // 輪郭の端までの距離
  for (let y = 0; y < H; y += 1) {
    const t = level(y), flat = pick(tpl.thick, t), cut = tpl.cut[Math.round(clamp(t, 0, N - 1))], part = sec ? pick(sec.weight, rowOf(y)) : 0;
    for (let x = 0; x < W; x += 1) {
      const i = y * W + x, thick = side ? sided('half', x, y) : flat; mid[i] = side ? sided('mid', x, y) : 0; const own = lone && lone(x, y); if (own) mid[i] = own.mid;
      if (part > 0) mid[i] += part * pick(sec.mid, across(x, y) * (sec.mid.length - 1)) * (side ? thick : sec.half);
      if (D[i] <= 0) continue; const s = 1 - clamp(D[i] / R[i], 0, 1), q = s * 4, j = Math.min(3, Math.floor(q)); body[i] = Math.min(own ? own.half : thick, R[i] * px * (bare ? 0.9 : side ? 2.2 : 1.15) + 0.03); h[i] = body[i] * (cut[j] + (cut[j + 1] - cut[j]) * (q - j));
      if (part > 0) { // 上（下）から見た輪郭のとおりに、真横に切った形を作る
        const full = side ? thick : sec.half, f = pick(sec.open, across(x, y) * (sec.open.length - 1)); let round = 1;
        if (!side) { const e = Math.min(run(i, -W), run(i, W), Math.max(1, sec.foot - y)) / sec.soft; round = e < 1 ? Math.sqrt(1 - (1 - e) ** 2) : 1; } // 側面の絵が無いときは、上と下の端を丸める
        body[i] += (full - body[i]) * part; h[i] += (full * f * round - h[i]) * part;
      }
    }
  }
  if (bare) { // 盾の面は広いので、しわが目立たないように、内側だけで多めにならす（まわりの何も無い所は平均に入れない）
    const on = Float32Array.from(D, (v) => (v > 0 ? 1 : 0)), part = blur(on, W, H); for (let n = 0; n < 24; n += 1) { const b = blur(h, W, H); for (let i = 0; i < b.length; i += 1) if (on[i]) { const v = b[i] / part[i], hold = clamp(D[i] / 5, 0, 1); h[i] += (v - h[i]) * hold; } }
  }
  for (let n = 0; n < 3; n += 1) { const b = blur(h, W, H); for (let i = 0; i < b.length; i += 1) h[i] = D[i] > 0 ? b[i] : 0; }
  // ならすと、細い部品ほど薄くなる。本体（柄や刃）と、ぶら下がった飾りは、部品ごとに横の絵の厚みへ戻す。正面にだけ見える炎や羽は、横の絵では厚みが分からないので、そのまま
  if (lone) {
    const up = new Float32Array(W * H).fill(1), add = new Float32Array(W * H), thin = []; // thin：本体の、先細りの所　near：近くの高さで、いちばん広い本体の幅
    const broad = Array.from({ length: H }, (_, y) => { let m = 0; for (let x = 0; x < W; x += 1) if (D[y * W + x] > 0) { let e = x; while (e < W && D[y * W + e] > 0) e += 1; if (lone.main(x, e - 1, y)) m = Math.max(m, e - x); x = e; } return m; }), near = broad.map((_, y) => Math.max(...broad.slice(Math.max(0, y - 16), y + 17))), wideAt = (y) => clamp(near[y] / (X1 - X0) / 0.2 - 1.5, 0, 1);
    for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if (D[y * W + x] > 0) {
      let e = x, top = x; while (e < W && D[y * W + e] > 0) { if (h[y * W + e] > h[y * W + top]) top = e; e += 1; }
      const own = lone(top, y), goal = lone.main(x, e - 1, y) || own ? (own ? own.half : sided('half', top, y)) : 0, need = goal / Math.max(1e-4, h[y * W + top]), most = MOST - (MOST - 1.35) * (own ? 0 : wideAt(y)), f = clamp(need, 1, most); for (let q = x; q < e; q += 1) up[y * W + q] = f;
      // 先細りの所は、太い所のふちとまちがえて厚みがほとんど無くなるので、その高さの幅で丸みを付け直す
      const lack = goal ? clamp((need - most) / (most * 0.3), 0, 1) : 0, main = !own && goal > 0; if (main) thin[y] = Math.max(thin[y] || 0, lack); if (lack > 0) { let far = 0; for (let q = x; q < e; q += 1) far = Math.max(far, D[y * W + q]); for (let q = x; q < e; q += 1) { const t = 1 - D[y * W + q] / far; add[y * W + q] = goal * TAPER * lack * Math.sqrt(1 - t * t) * (main ? -1 : 1); } }
      x = e;
    }
    // 本体は、上と下の端から続いている先細りだけ（刃の途中で直すと、波打って見える）。使う所は正の数、使わない所は0にする
    const ok = new Map(), ys = Object.keys(thin).map(Number); for (const l of [ys, [...ys].reverse()]) { let n = 0; const part = []; for (const y of l) { if (!thin[y] && (n += 1) > 2) break; part.push(y); } part.forEach((y, i) => { const fade = 16 * wideAt(y); ok.set(y, Math.max(ok.get(y) || 0, fade < 1 ? 1 : Math.min(1, (part.length - i) / fade))); }); } // 広い刃では、終わりをなだらかにつなぐ
    for (let i = 0; i < add.length; i += 1) if (add[i] < 0) add[i] = -add[i] * (ok.get(Math.floor(i / W)) || 0);
    const was = h.slice(); for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { const i = y * W + x; if (D[i] <= 0) continue; let t = 0, c = 0, g = 0; for (let q = -2; q <= 2; q += 1) { const j = i + q * W; if (D[j] > 0) { t += up[j]; c += 1; if (Math.abs(q) < 2) g += add[j] / 3; } } h[i] = Math.max(was[i] * (t / c), g); }
  }
  for (let i = 0; i < h.length; i += 1) if (D[i] > 0) h[i] = Math.max(h[i], 0.035);

  // 握る所を原点にする
  const gy = pad + (1 - (split ? split.grip : (nearestTo(map, tpl.grip * N) + 0.5) / N)) * ROWS, rowSpans = []; for (let q = -5; q <= 5; q += 1) { const s = spans(img, clamp(Math.floor((gy - pad + q) * k), 0, img.height - 1)); if (s.length) rowSpans.push(s.reduce((m, v) => (v[1] - v[0] > m[1] - m[0] ? v : m))); }
  const gx = pad + (rowSpans.length ? rowSpans.reduce((s, v) => s + (v[0] + v[1]) / 2, 0) / rowSpans.length : img.width / 2) / k;
  // tune：{ core, thin } まん中の本体（幅の core 倍まで）の外にある飾りの厚みを、thin 倍にする。絵とくらべて、近くなる数字を選ぶ（shape-worker.js）
  if (tune?.core && lone) for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { const i = y * W + x; if (D[i] <= 0) continue; const own = lone(x, y); if (own && own.half < 9 && Math.abs(own.mid - pick((L || Q).mid, rowOf(y))) > 1e-6) continue; const t = clamp((Math.abs(x - gx) / ((X1 - X0) / 2) - tune.core) / 0.12, 0, 1); h[i] = Math.max(0.035, h[i] * (1 - (1 - tune.thin) * t * t * (3 - 2 * t))); }
  const center = (x, y) => sample(mid, W, H, x, y);
  const at = (x, y, dir) => { const t = dir * sample(h, W, H, x, y); return [t + center(x, y), (gy - y) * px, (gx - x) * px]; };

  // 輪郭の内側だけに面を張る（ふちは、となりのマスとの間を計算してなめらかにする）
  const pos = [], uv = [], mat = [], idx = [], made = [new Map(), new Map()], v = (n, x, y, edge) => {
    const key = `${x.toFixed(3)},${y.toFixed(3)}`, m = made[edge ? 0 : n]; if (m.has(key)) return m.get(key);
    const id = pos.length / 3; pos.push(...(edge ? [center(x, y), (gy - y) * px, (gx - x) * px] : at(x, y, n ? -1 : 1))); m.set(key, id); if (edge) made[1].set(key, id); return id;
  };
  const cut = (p, q) => { const t = (0.5 - p[2]) / (q[2] - p[2]); return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, 0.5, true]; };
  const floor = split ? Math.floor(pad + (1 - split.clean) * ROWS) - 1 : H - 1; // 分けて作るときは、ここより上だけに張る
  if (split) soft = soft.slice().fill(0, (floor + 1) * W);
  for (let y = 0; y < H - 1; y += 1) for (let x = 0; x < W - 1; x += 1) {
    const c = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]].map(([u, w2]) => [u, w2, soft[w2 * W + u], false]), poly = [];
    for (let e = 0; e < 4; e += 1) { const p = c[e], q = c[(e + 1) % 4]; if (p[2] >= 0.5) poly.push(p); if ((p[2] >= 0.5) !== (q[2] >= 0.5)) poly.push(cut(p, q)); }
    for (let i = 1; i < poly.length - 1; i += 1) for (const n of [0, 1]) { const t = [poly[0], poly[i], poly[i + 1]].map((p) => v(n, p[0], p[1], p[3])); if (new Set(t).size === 3) n ? idx.push(t[0], t[1], t[2]) : idx.push(t[0], t[2], t[1]); }
  }
  if (idx.length < 60) throw new ShapeError('形がうまく読み取れませんでした。武器がはっきり写った画像を選んでください。');

  // 公式の大きさにおさめる
  const rod = split && makeRod(img, [L && { img: views.left, xAt: L.at }, Q && { img: views.right, xAt: Q.at }].filter(Boolean), { zAt: (x) => (gx - x / k - pad) * px, yAt: (v) => (gy - pad - (1 - v) * ROWS) * px, kind: (v) => { const i = Math.round(clamp(pick(map, v * N - 0.5), 0, N - 1)), l = tpl.cut.slice(Math.max(0, i - 2), i + 3).map((c) => c[2]).sort((a, b) => a - b); return l[l.length >> 1] < 0.76 ? 1 : 2; }, top: split.rod, over: split.clean + 0.012, most: 620 });
  const lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; [...pos, ...(rod?.pos || [])].forEach((x, i) => { lo[i % 3] = Math.min(lo[i % 3], x); hi[i % 3] = Math.max(hi[i % 3], x); });
  const sz = hi.map((x, i) => x - lo[i]), sc = Math.min(1, MAX_SIDE / Math.max(...sz), MAX_SUM / (sz[0] + sz[1] + sz[2]));
  const P = Float32Array.from(pos, (x) => x * sc), I = Uint32Array.from(idx);

  let low = I, m = redo && { pos: redo.positions, index: redo.index }, atlas = redo && { uvs: redo.uvs };
  if (!redo && keep) { say('uv'); m = resize(template, tpl, to, { ...keep, plate, runs: keep.line && profile2(img).map((l) => l.map((v) => [(gx - (v[1] / k + pad)) * px, (gx - (v[0] / k + pad)) * px])) }, fp.map((s) => s && [(gx - (s[1] / k + pad)) * px, (gx - (s[0] / k + pad)) * px]), (r) => (gy - pad - (1 - (r + 0.5) / N) * ROWS) * px, side && ((r) => [L && Q ? (pick(L.half, r) + pick(Q.half, r)) / 2 : pick((L || Q).half, r), L && Q ? (pick(L.mid, r) + pick(Q.mid, r)) / 2 : pick((L || Q).mid, r)]), sc); atlas = unwrap(m.pos, m.index); }
  else if (!redo) { say('uv'); const T = TARGET - (rod ? rod.index.length / 3 : 0); if (I.length / 3 > T) { low = S.simplify(I, P, 3, T * 3, 1, ['Prune'])[0]; if (low.length > T * 3 || low.length < T) low = S.simplify(I, P, 3, T * 3, 1, ['Permissive'])[0]; }
  m = compact(P, low); if (rod) { const at = m.pos.length / 3; m = { pos: Float32Array.from([...m.pos, ...rod.pos.map((v) => v * sc)]), index: Uint32Array.from([...m.index, ...rod.index.map((v) => v + at)]) }; } // 面を減らすと先が短く欠けるので、上と下の端を、絵の端まで伸ばす
    const ends = [(gy - pad) * px * sc, (gy - pad - ROWS) * px * sc], span = (ends[0] - ends[1]) * 0.06; let up = -9e9, down = 9e9; for (let i = 1; i < m.pos.length; i += 3) { up = Math.max(up, m.pos[i]); down = Math.min(down, m.pos[i]); }
    const more = clamp(ends[0] - up, 0, span), less = clamp(down - ends[1], 0, span); for (let i = 1; i < m.pos.length; i += 3) { const y = m.pos[i]; m.pos[i] += more * clamp((y - up + span) / span, 0, 1) - less * clamp((down + span - y) / span, 0, 1); }
    atlas = unwrap(m.pos, m.index); }

  // 仕上がりの画像の1点ごとに、どの絵の、どこの色を使うかを決める
  //   前＝正面、後ろ＝背面、左右の横＝側面左・側面右、上と下を向いた面＝上から・下から。絵が無い厚い横の面は、ふちの色をなじませて塗る（そのまま写すと、色が線のように伸びる）
  say('paint');
  let tidy = keep && !plate; // 面の向きだけで、使う絵を決める
  const { back, left, right, top, bottom } = views, bp = back && profile(back), lp = left && profile(left), rp = right && profile(right);
  let near = Float32Array.from(D); for (let n = 0; n < 4; n += 1) near = blur(near, W, H); // 輪郭からの距離（内側の向きを知るため）
  const clear = (t, out) => t && bleed(t, Math.max(1, Math.round(t.height / 500)), out), texOf = (img, back, left, right) => ({ front: clear(img, keep ? 2000 : undefined), back: clear(back, keep ? 2000 : undefined), left: clear(left, !keep && !plate ? 2000 : undefined), right: clear(right, !keep && !plate ? 2000 : undefined), top: clear(top, 2000), bottom: clear(bottom, 2000), frontRim: soften(img), backRim: back && soften(back) }), whole = split ? null : texOf(img, back, left, right), part = split && [false, true].map((b) => texOf(...[img, back, left, right].map((v) => keepPart(v, split.clean, b)))), cutY = split && (gy - pad - (1 - split.clean) * ROWS) * px; let tex = whole; // 分けて作るときは、色も部分ごとに読む
  const seen = (top || bottom) && heights(m.pos, m.index, sc), beside = !keep && !plate && side && flanks(m.pos, m.index, sc), runs = beside && profile2(img), alone = beside && runs.map((_, i) => runs.slice(Math.max(0, i - 4), i + 5).every((l) => l.length < 2)); // alone：正面の絵で、離れた飾りが無い高さ // beside：輪郭から作った武器の、真横から見えている面
  const same = !keep && back && mirrored(img, back); // 背面が、正面をちょうど裏返した輪郭なら、そのままの位置で写す
  // 輪郭の外へ出た所は、ふちの色で埋める
  const held = (mx, my) => { const y = clamp(my, pad + 0.5, pad + ROWS - 0.5), v = spanAt(y); if (!v) return [mx, y, false]; const gap = Math.min(1.5, (v[1] - v[0]) / 4), x = clamp(mx, v[0] + gap, v[1] - gap); return [x, y, Math.abs(x - mx) > 2]; };
  // p：元の形での場所。どの絵を使うかはこれで決める　look(向き)：その絵の、どこの色を使うか（ブロックで直したときだけ）
  const colorAt = (p, n, look) => {
    if (split) { const { neck } = rod, stuck = p[1] >= cutY && p[1] < neck.y + 0.01 && Math.abs(p[2] - neck.z) < neck.w * 1.02 && Math.abs(p[0] - neck.x) < neck.d * 1.02, below = p[1] < cutY || stuck; if (stuck) p = [p[0], cutY - px, p[2]]; tex = part[below ? 1 : 0]; tidy = below; }
    const a = beside ? clamp((Math.abs(n[2]) / (Math.abs(n[0]) + 1e-6) - (split && tidy ? 1 : 0.75)) / 0.6, 0, 1) : 0, c = facing(p, n, look); if (!a || !beside.open(p, n[2] > 0)) return c;
    // 横を向いた面は、横の絵の同じ高さ・同じ前後の所の色。正面との境目は、少しずつまぜる。ほかの部品の陰になる面には使わない
    const kind = (n[2] > 0 && left) || !right ? 'left' : 'right', q = look ? look(n[2] > 0 ? 'left' : 'right') : p, d = pixel(tex[kind], clamp((kind === 'left' ? L : Q).col(q[0]), 0, 1), clamp((gy - q[1] / px - pad) / ROWS, 0, 1)); if (!c) return d;
    // 横の絵では、手前の飾りと奥の刃の区別がつかない。離れた飾りがある高さで、正面の色と大きくちがうときは、別の部品の色とみて使わない
    const gap = Math.hypot(c[0] - d[0], c[1] - d[1], c[2] - d[2]), row = clamp(Math.floor((1 - (gy - q[1] / px - pad) / ROWS) * N), 0, N - 1), b = a * (alone[row] ? 1 : clamp((FAR + 40 - gap) / 40, 0, 1)); return c.map((v, e) => v * (1 - b) + d[e] * b);
  };
  const facing = (p, [nx, ny, nz], look, flat) => {
    if (seen && Math.abs(ny) > (plate ? 0.9 : 0.55)) { const c = ny > 0 ? top : bottom; if (c && seen.open(p, ny > 0)) { const name = ny > 0 ? 'top' : 'bottom', [u, v] = seen.at(look ? look(name) : p); return pixel(tex[name], u, ny > 0 ? v : 1 - v); } } // ほかの部分の陰になっている面には使わない
    let mx = gx - p[2] / px, my = gy - p[1] / px; const wide = sample(body, W, H, mx, my), off = p[0] - center(mx, my), front = Math.abs(nx) > 0.35 ? nx > 0 : off >= 0;
    const i = clamp(Math.round(my), 1, H - 2) * W + clamp(Math.round(mx), 1, W - 2), dx = near[i + 1] - near[i - 1], sideways = Math.abs(dx) > Math.abs(near[i + W] - near[i - W]) * 0.9, deep = Math.abs(off) < wide * 0.6;
    const place = () => { const X = (mx - pad) / w, Y = (my - pad) / ROWS, r = clamp((1 - Y) * N - 0.5, 0, N - 1); return { X, Y, at2: (list, e) => { const a = list[Math.floor(r)], b = list[Math.ceil(r)] || a; return a ? a[e] + ((b || a)[e] - a[e]) * (r % 1) : null; } }; };
    const face = clamp((Math.abs(nz) - 0.6) / 0.25, 0, 1); if (side && !flat && (tidy ? Math.abs(nz) > Math.abs(nx) * (split ? 1.25 : 1) : (plate ? Math.abs(nx) < 0.3 && face > 0 : sideways || face === 1) && wide > 0.26 && Math.abs(off) < wide * (0.55 + face * 0.6))) { // 横の面。左側には側面左、右側には側面右。片方しか無ければ、反対側にも同じ絵を裏返して使う
      const toLeft = tidy || face > 0 ? nz > 0 : dx > 0, kind = (toLeft && left) || !right ? 'left' : 'right', t = views[kind], list = kind === 'left' ? lp : rp; let far = off;
      if (look) { const q = look(toLeft ? 'left' : 'right'); my = clamp(gy - q[1] / px, pad + 0.5, pad + ROWS - 0.5); far = q[0] - center(mx, my); }
      const { Y, at2 } = place(), d0 = at2(list, 0), d1 = at2(list, 1), s = clamp(far / (sided('half', mx, my) || 1) / 2 + 0.5, look ? 0.03 : 0, look ? 0.97 : 1); // s：0＝後ろ 1＝前
      const c = pixel(tex[kind], d0 === null ? 0.5 : (d0 + (kind === 'left' ? s : 1 - s) * (d1 - d0)) / t.width, Y); if (!bare) return c;
      const f = facing(p, [nx, ny, nz], look, true), k = clamp((FAR + 40 - Math.hypot(c[0] - f[0], c[1] - f[1], c[2] - f[2])) / 40, 0, 1); return f.map((v, e) => v + (c[e] - v) * k); // 羽に本体の色がうつらないように、正面と近い色のときだけ使う
    }
    let rim = split && tidy ? false : tidy ? !side && Math.abs(nx) < 0.5 : !plate && wide > 0.5 && deep && Math.abs(nx) < 0.75; if (look) { const q = look(front ? 'front' : 'back'), [x, y, out] = held(gx - q[2] / px, gy - q[1] / px); mx = x; my = y; rim ||= out; }
    const { X, Y, at2 } = place(), soft = rim ? 'Rim' : ''; if (front || !back) return pixel(tex[`front${soft}`], X, Y);
    if (same) return pixel(tex[`back${soft}`], 1 - X, Y); const f0 = at2(fp, 0), f1 = at2(fp, 1), b0 = at2(bp, 0), b1 = at2(bp, 1); let u = 1 - X; if (f0 !== null && b0 !== null) u = (b1 - clamp((X * img.width - f0) / (f1 - f0 || 1), 0, 1) * (b1 - b0)) / back.width; // 背面の絵は左右が逆。端と端を合わせる
    return pixel(tex[`back${soft}`], u, Y);
  };
  const paint = ({ positions: A, index: J, uvs }, base, mold) => {
    const image = new Uint8ClampedArray(SIZE * SIZE * 4), done = new Uint8Array(SIZE * SIZE), kit = mold && molder({ positions: A, index: J }, base, mold), moved = kit && moveAll({ positions: A, index: J }, base, { ...mold, areas: null }); // 四点枠で直した所は、絵も一緒にのびる
   
    for (const grow of [0, 1]) for (let f = 0; f < J.length; f += 3) {
      const corner = (list) => [0, 1, 2].map((e) => [0, 1, 2].map((c) => list[J[f + e] * 3 + c])), q = corner(A).map((v) => v.map((x) => x / sc)), z = kit && corner(moved), t = [0, 1, 2].map((e) => [uvs[f * 2 + e * 2] * SIZE, (1 - uvs[f * 2 + e * 2 + 1]) * SIZE]), a1 = [0, 1, 2].map((c) => q[1][c] - q[0][c]), a2 = [0, 1, 2].map((c) => q[2][c] - q[0][c]), n = [a1[1] * a2[2] - a1[2] * a2[1], a1[2] * a2[0] - a1[0] * a2[2], a1[0] * a2[1] - a1[1] * a2[0]], nl = Math.hypot(...n) || 1, nv = n.map((e) => e / nl);
      raster(t, SIZE, SIZE, (x, y, a, b, c) => { const o = y * SIZE + x; if (done[o]) return; done[o] = 1; const mix = (l) => [0, 1, 2].map((e) => a * l[0][e] + b * l[1][e] + c * l[2][e]), p = mix(q); image.set(colorAt(p, nv, kit && ((dir) => kit.look(p.map((v) => v * sc), mix(z), dir).map((v) => v / sc))), o * 4); }, grow);
    }
    spread(image, done); return image;
  };
  const frame = { gx, gy, pad, k, px, sc }; // 絵の点と、できあがりの場所の関係（shield.js）
  if (redo) return { paint, frame };
  return { frame, mesh: { positions: Float32Array.from(m.pos), index: m.index, normals: keep ? cornerNormals(m.pos, m.index) : cornerNormals(m.pos, m.index, 0.6), uvs: atlas.uvs }, image: paint({ positions: m.pos, index: m.index, uvs: atlas.uvs }), notes, paint, split };
}

// 選んだ形の部品を残したまま、高さ・幅・厚みを絵に合わせる
//   to：元の形の高さ → 絵の高さ　keys：段差の高さ　spans：絵の高さごとの [Zの小さい端, 大きい端]　yAt：絵の高さ → Y　deep：絵の高さ → [厚みの半分, 前後のずれ]
function resize({ positions: P, index }, tpl, to, { keys, plate, line, runs }, spans, yAt, deep, sc) {
  if (line) return resizeBow({ positions: P, index }, tpl, line, runs, yAt, deep, sc);
  const at = (y) => ((y - tpl.lo) / tpl.long) * N - 0.5, rows = extent(P, index, 2, at), flat = extent(P, index, 0, at), size = (q) => q[1] - q[0], mid = (q) => (q[0] + q[1]) / 2;
  // 幅と厚みの倍率。細すぎる所とずれた所は、まわりの値でならす。盾は輪郭が大事なので、あまりならさない
  const wide = Math.max(...rows.map(size)), cuts = [0, ...keys.map((k) => clamp(Math.ceil(at(k)), 0, N)), N], zone = (r) => { let q = 0; while (q < keys.length && r >= cuts[q + 1]) q += 1; return q; }, near = plate ? 1 : 3, limit = (v) => (plate ? clamp(v, 0.05, 40) : clamp(v, 0.35, 2.8));
  const even = (list, gap) => cuts.slice(1).map((end, q) => smooth(list.slice(cuts[q], end), near, gap)), take = (parts, r, q) => pick(parts[q], r - cuts[q]); // 段差をまたいで混ぜない
  const spanAt = (r) => spans[Math.round(clamp(to[r], 0, N - 1))], thin = (r) => size(rows[r]) < wide * (plate ? 0.01 : 0.05) || !spanAt(r);
  const kz = even(rows.map((q, r) => (thin(r) ? null : limit(size(spanAt(r)) / size(q)))), 1), cz = even(rows.map((q, r) => (thin(r) ? null : mid(spanAt(r)) - mid(q) * take(kz, r, zone(r)))), 0);
  const grip = mid(flat[clamp(Math.floor(tpl.grip * N), 0, N - 1)]), whole = Math.max(...spans.filter(Boolean).map(size)) / wide;
  const kx = deep ? even(flat.map((q, r) => (thin(r) || size(q) < 0.08 ? null : limit((deep(to[r])[0] * 2) / size(q)))), 1) : plate ? cuts.slice(1).map((end, q) => new Array(end - cuts[q]).fill(clamp(whole, 0.5, 2))) : kz, cx = deep ? even(flat.map((q, r) => (thin(r) || size(q) < 0.08 ? null : deep(to[r])[1] + grip - mid(q) * take(kx, r, zone(r)))), 0) : null;
  const pos = new Float32Array(P.length); for (let i = 0; i < P.length; i += 3) { const y = P[i + 1], r = at(y), q = r < 0 ? r : r > N - 1 ? r : pick(to, r); let z = 0; while (z < keys.length && y >= keys[z]) z += 1; pos[i] = (P[i] * take(kx, r, z) + (cx ? take(cx, r, z) : 0)) * sc; pos[i + 1] = yAt(q) * sc; pos[i + 2] = (P[i + 2] * take(kz, r, z) + take(cz, r, z)) * sc; }
  return { pos, index: Uint32Array.from(index) };
}
// 高さごとの、広がりの両端。c：0＝前後 2＝左右
function extent(P, index, c, at) {
  const rows = Array.from({ length: N }, () => [9e9, -9e9]);
  for (let f = 0; f < index.length; f += 3) for (let e = 0; e < 3; e += 1) { const a = index[f + e] * 3, b = index[f + ((e + 1) % 3)] * 3, ya = at(P[a + 1]), yb = at(P[b + 1]); if (ya !== yb) for (let r = Math.max(0, Math.ceil(Math.min(ya, yb))); r <= Math.min(N - 1, Math.max(ya, yb)); r += 1) { const v = P[a + c] + ((P[b + c] - P[a + c]) * (r - ya)) / (yb - ya); rows[r][0] = Math.min(rows[r][0], v); rows[r][1] = Math.max(rows[r][1], v); } }
  return rows.map((q) => (q[0] > 1e9 ? [0, 0] : q));
}
function smooth(part, near, gap) {
  const L = part.length; if (L > 4) { part[0] = null; part[L - 1] = null; }
  const mid = part.map((_, i) => { for (let w = near; w < L + near; w += near) { const list = part.slice(Math.max(0, i - w), i + w + 1).filter((v) => v !== null).sort((x, y) => x - y); if (list.length) return list[list.length >> 1]; } return gap; });
  return mid.map((_, i) => { const list = mid.slice(Math.max(0, i - near), i + near + 1); return list.reduce((s, v) => s + v, 0) / list.length; });
}
// 弓：本体は絵の本体に、弦は本体の両端を結ぶ線に合わせる。絵に弦が無くてもよい。ふくらむ向きが逆の絵なら、左右を入れ替える
function resizeBow({ positions: P, index }, tpl, line, runs, yAt, deep, sc) {
  const at = (y) => ((y - tpl.lo) / tpl.long) * N - 0.5, mean = (list) => list.reduce((s, v) => s + v, 0) / (list.length || 1), size = (q) => q[1] - q[0], mid = (q) => (q[0] + q[1]) / 2, full = Math.max(...runs.filter((l) => l.length).map((l) => l[0][1])) - Math.min(...runs.filter((l) => l.length).map((l) => l.at(-1)[0]));
  const part = (a, b, f) => mean(runs.slice(a, b).filter((l) => l.length).map(f)), thick = (l) => l.reduce((m, q) => (size(q) > size(m) ? q : m)), turn = part(N * 0.4, N * 0.6, (l) => mid(thick(l))) < (part(N * 0.03, N * 0.15, (l) => mid(thick(l))) + part(N * 0.85, N * 0.97, (l) => mid(thick(l)))) / 2 - full * 0.05 ? -1 : 1; // -1：ふくらみが逆
  const body = runs.map((l) => { if (!l.length) return null; const list = l.filter((q) => size(q) > full * 0.02); const s = list.length ? list : l; return turn > 0 ? s.reduce((m, q) => (q[1] > m[1] ? q : m)) : s.reduce((m, q) => (q[0] < m[0] ? q : m)); });
  const own = index.filter((_, i) => index[i - (i % 3)] < line), Q = Float32Array.from(P); if (turn < 0) for (let i = 2; i < Q.length; i += 3) Q[i] = -Q[i];
  const rows = extent(Q, own, 2, at), flat = extent(Q, own, 0, at), k = smooth(rows.map((q, r) => (body[r] && size(q) > 0.03 ? clamp(size(body[r]) / size(q), 0.35, 4) : null)), 2, 1), c = smooth(rows.map((q, r) => (body[r] ? mid(body[r]) - mid(q) * k[r] : null)), 2, 0);
  const kx = deep ? smooth(flat.map((q, r) => (size(q) < 0.08 ? null : clamp((deep(r)[0] * 2) / size(q), 0.35, 2.8))), 3, 1) : k.map((v) => clamp(v, 0.6, 1.6)), z = (r, v) => v * pick(k, r) + pick(c, r), pos = new Float32Array(P.length);
  let lo = 9e9, hi = -9e9, base = 0, n = 0; for (let i = line * 3; i < Q.length; i += 3) { lo = Math.min(lo, Q[i + 1]); hi = Math.max(hi, Q[i + 1]); base += Q[i + 2]; n += 1; } base /= n; const z0 = z(at(lo), mid(rows[clamp(Math.round(at(lo)), 0, N - 1)])), z1 = z(at(hi), mid(rows[clamp(Math.round(at(hi)), 0, N - 1)]));
  for (let i = 0; i < Q.length; i += 3) { const r = at(Q[i + 1]), string = i >= line * 3, t = (Q[i + 1] - lo) / (hi - lo); pos[i] = (string ? Q[i] : Q[i] * pick(kx, r)) * sc; pos[i + 1] = yAt(r) * sc; pos[i + 2] = (string ? z0 + (z1 - z0) * t + Q[i + 2] - base : z(r, Q[i + 2])) * sc; }
  const I = Uint32Array.from(index); if (turn < 0) for (let f = 0; f < I.length; f += 3) [I[f + 1], I[f + 2]] = [I[f + 2], I[f + 1]];
  return { pos, index: I };
}

// 武器の色だけを使って、まわりとなじませる（背景の色は混ぜない）
export function soften({ width: W, height: H, data }) {
  const R = Math.max(4, Math.round(H * 0.022)); let a = new Float32Array(W * H * 4);
  for (let i = 0; i < W * H; i += 1) if (data[i * 4 + 3] >= 200) { for (let k = 0; k < 3; k += 1) a[i * 4 + k] = data[i * 4 + k]; a[i * 4 + 3] = 1; }
  const pass = (n, m, step, line) => { const o = new Float32Array(a.length); for (let q = 0; q < m; q += 1) { const s = [0, 0, 0, 0]; for (let p = -R; p < n; p += 1) { const add = p + R, del = p - R - 1; for (let k = 0; k < 4; k += 1) { if (add < n) s[k] += a[(q * line + add * step) * 4 + k]; if (del >= 0) s[k] -= a[(q * line + del * step) * 4 + k]; if (p >= 0) o[(q * line + p * step) * 4 + k] = s[k]; } } } a = o; };
  for (let n = 0; n < 2; n += 1) { pass(W, H, 1, W); pass(H, W, W, 1); }
  const out = new Uint8ClampedArray(W * H * 4); for (let i = 0; i < W * H; i += 1) { const w = a[i * 4 + 3] || 1; for (let k = 0; k < 3; k += 1) out[i * 4 + k] = a[i * 4 + k] / w; out[i * 4 + 3] = 255; }
  return { width: W, height: H, data: out };
}
// 側面の絵から、各高さの厚みと中心のずれ。toward：絵の右が武器の正面なら 1、左が正面なら -1
function depthOf(img, tpl, toward) {
  const p = profile(img), px = tpl.long / img.height, g = p[clamp(Math.floor(tpl.grip * N), 0, N - 1)], zero = g ? (g[0] + g[1]) / 2 : img.width / 2, half = [], mid = [];
  p.forEach((s, i) => { half.push(s ? Math.max(0.03, ((s[1] - s[0]) / 2) * px) : half[i - 1] ?? 0.05); mid.push(s ? ((s[0] + s[1]) / 2 - zero) * px * toward : mid[i - 1] ?? 0); });
  const even = (a) => a.map((_, i) => { let s = 0, c = 0; for (let q = -1; q <= 1; q += 1) if (a[i + q] !== undefined) { s += a[i + q]; c += 1; } return s / c; });
  return { half: even(half), mid: even(even(mid)), at: (x) => (x - zero) * px * toward, col: (x) => (zero + (x / px) * toward) / img.width };
}
// 高さごとに、横の絵の本体（柄や刃）と、片側だけ出っぱった物を分ける。返り値：(x, y) → { half, mid }（分ける必要が無い所は null）
function looseOf(S, img, k, px, pad) {
  const gap = Math.round(N * 0.12), main = S.mid.map((_, i) => { const l = S.mid.slice(Math.max(0, i - gap), i + gap + 1).sort((a, b) => a - b); return l[l.length >> 1]; }), runs = profile2(img);
  // 正面の絵の、本体の列：下から順に、前の高さといちばん重なる切れ目をたどる
  const wide = (q) => q[1] - q[0], start = Math.floor(N * 0.4); const body = new Array(N).fill(null); const follow = (from, step) => { let was = null; for (let i = from; i >= 0 && i < N; i += step) { const l = runs[i]; if (!l.length) continue; const q = was ? l.reduce((m, v) => { const o = (z) => Math.min(z[1], was[1]) - Math.max(z[0], was[0]); return o(v) > o(m) ? v : m; }) : l.reduce((m, v) => (wide(v) > wide(m) ? v : m)); body[i] = q; was = q; } }; follow(start, -1); follow(start, 1);
  const rows = S.mid.map((m, i) => { const off = m - main[i], half = S.half[i], own = half - Math.abs(off); if (Math.abs(off) < half * 0.22 || own < 0.03 || runs[i].length < 2) return null; return { main: { half: own, mid: main[i] }, off, half, m }; });
  const find = (x, y) => { const i = clamp(Math.round((1 - (y - pad) / ROWS) * N - 0.5), 0, N - 1), q = rows[i]; if (!q || !body[i]) return null; const X = (x - pad) * k; if (X >= body[i][0] - k && X <= body[i][1] + k) return q.main; const other = runs[i].find((v) => X >= v[0] - k && X <= v[1] + k), half = Math.min(q.half, other ? (wide(other) * px) / k / 2 : q.half); return { half, mid: q.m + Math.sign(q.off) * (q.half - half) }; };
  find.main = (x0, x1, y) => { const b = body[clamp(Math.round((1 - (y - pad) / ROWS) * N - 0.5), 0, N - 1)]; return !!b && (x1 - pad) * k > b[0] && (x0 - pad) * k < b[1]; }; // その横一列の切れ目が、本体か
  return find;
}
// 背面の輪郭が、正面を左右に返したものと、ほぼ同じか
function mirrored(a, b) { if (Math.abs(a.width / a.height - b.width / b.height) > 0.02) return false; let both = 0, any = 0; for (let y = 0; y < 200; y += 1) for (let x = 0; x < 100; x += 1) { const on = (t, u) => t.data[(Math.floor(((y + 0.5) / 200) * t.height) * t.width + Math.floor(u * t.width)) * 4 + 3] >= 128, p = on(a, (x + 0.5) / 100), q = on(b, 1 - (x + 0.5) / 100); if (p && q) both += 1; if (p || q) any += 1; } return both > any * 0.85; }
// 上から（無ければ下から）の絵の輪郭で、いちばん太い部分を真横に切った形を知る（丸いか、四角いか）
//   open・mid：左端から右端への、厚みと前後のずれ（最大の厚みを1とする）　half：最大の厚みの半分（cm）　weight：高さごとに、この形をどれだけ使うか
function sectionOf(views, fp, k, px, sides, notes) {
  const img = views.top || views.bottom, name = views.top ? '上から' : '下から', toward = views.top ? 1 : -1; if (!img) return null;
  const rows = fp.map((s) => (s ? ((s[1] - s[0]) / k) * px : 0)), wide = Math.max(...rows), peak = rows.indexOf(wide), weight = new Array(N).fill(0); let lo = peak, hi = peak;
  while (lo > 0 && rows[lo - 1] > wide * 0.5) lo -= 1; while (hi < N - 1 && rows[hi + 1] > wide * 0.5) hi += 1;
  for (let i = lo; i <= hi; i += 1) { const t = clamp((rows[i] / wide - 0.5) / 0.2, 0, 1); weight[i] = t * t * (3 - 2 * t); }
  let half = (wide * img.height) / img.width / 2;
  if (sides?.length) { const real = Math.max(...sides.flatMap((s) => s.half.slice(lo, hi + 1))), gap = half / real; if (gap > 1.8 || gap < 1 / 1.8) { notes.push(`「${name}」の絵は、正面・側面の絵と縦横の割合が合わないため、形には使わず、色だけに使いました。`); return null; } }
  if (half > wide) { half = wide; notes.push(`「${name}」の絵では奥行きがとても長いため、正面の幅の2倍までにしました。`); }
  const M = 64, open = [], mid = [], c = img.height / 2;
  for (let i = 0; i <= M; i += 1) { const x = clamp(Math.floor((i / M) * img.width), 0, img.width - 1); let a = -1, b = -1; for (let y = 0; y < img.height; y += 1) if (img.data[(y * img.width + x) * 4 + 3] >= 128) { if (a < 0) a = y; b = y + 1; } open.push(a < 0 ? open.at(-1) ?? 0.02 : (b - a) / 2 / c); mid.push(a < 0 ? mid.at(-1) ?? 0 : (((a + b) / 2 - c) / c) * toward); }
  return { open, mid, half, weight, soft: Math.max(3, ((hi - lo + 1) / N) * ROWS * 0.1), foot: (1 - lo / N) * ROWS + 3 };
}
// 真上・真下から見て、いちばん手前にある面かどうかを調べる
function heights(P, I, sc) {
  const G = 160, lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; P.forEach((v, i) => { const x = v / sc; lo[i % 3] = Math.min(lo[i % 3], x); hi[i % 3] = Math.max(hi[i % 3], x); });
  const at = (p) => [clamp((hi[2] - p[2]) / (hi[2] - lo[2] || 1), 0, 1), clamp((p[0] - lo[0]) / (hi[0] - lo[0] || 1), 0, 1)], up = new Float32Array(G * G).fill(-9e9), down = new Float32Array(G * G).fill(9e9); // 絵の右＝-Z、絵の下＝正面（+X）
  for (let f = 0; f < I.length; f += 3) { const q = [0, 1, 2].map((e) => [0, 1, 2].map((c) => P[I[f + e] * 3 + c] / sc)); raster(q.map((p) => at(p).map((v) => v * G)), G, G, (x, y, a, b, c) => { const o = y * G + x, v = a * q[0][1] + b * q[1][1] + c * q[2][1]; if (v > up[o]) up[o] = v; if (v < down[o]) down[o] = v; }); }
  const slack = (hi[1] - lo[1]) * 0.03 + 0.05;
  return { at, open(p, above) { const [u, v] = at(p), o = Math.min(G - 1, Math.floor(v * G)) * G + Math.min(G - 1, Math.floor(u * G)); return above ? p[1] > up[o] - slack : p[1] < down[o] + slack; } };
}
const MOST = 1.7, TAPER = 0.95; // 厚みを戻すときの上限（倍。幅の広い刃は、でこぼこも大きくなるので 1.35 まで）と、先細りの所の厚み（横の絵に対する割合）
const FAR = 70;
// 正面の絵に、本体から離れた飾り（炎・三日月・羽など）が、どれくらいの高さにわたってあるか（0〜1）
export const ornate = (img) => profile2(img).filter((l) => l.length > 1).length / N;
// 真横から見て、いちばん手前にある面かどうかを調べる
function flanks(P, I, sc) {
  const A = 96, B = 420, lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; P.forEach((v, i) => { const x = v / sc; lo[i % 3] = Math.min(lo[i % 3], x); hi[i % 3] = Math.max(hi[i % 3], x); });
  const at = (p) => [clamp((p[0] - lo[0]) / (hi[0] - lo[0] || 1), 0, 1), clamp((hi[1] - p[1]) / (hi[1] - lo[1] || 1), 0, 1)], up = new Float32Array(A * B).fill(-9e9), down = new Float32Array(A * B).fill(9e9);
  for (let f = 0; f < I.length; f += 3) { const q = [0, 1, 2].map((e) => [0, 1, 2].map((c) => P[I[f + e] * 3 + c] / sc)); raster(q.map((p) => { const [u, v] = at(p); return [u * A, v * B]; }), A, B, (x, y, a, b, c) => { const o = y * A + x, v = a * q[0][2] + b * q[1][2] + c * q[2][2]; if (v > up[o]) up[o] = v; if (v < down[o]) down[o] = v; }); }
  const slack = (hi[2] - lo[2]) * 0.05 + 0.03; return { open(p, toLeft) { const [u, v] = at(p), o = Math.min(B - 1, Math.floor(v * B)) * A + Math.min(A - 1, Math.floor(u * A)); return toLeft ? p[2] > up[o] - slack : p[2] < down[o] + slack; } };
}
export function pixel({ width: W, height: H, data }, u, v) { const x = clamp(u * W - 0.5, 0, W - 1), y = clamp(v * H - 0.5, 0, H - 1), i = Math.floor(x), j = Math.floor(y), p = Math.min(W - 1, i + 1), q = Math.min(H - 1, j + 1), a = x - i, b = y - j, o = [0, 0, 0, 255]; for (let k = 0; k < 3; k += 1) o[k] = (data[(j * W + i) * 4 + k] * (1 - a) + data[(j * W + p) * 4 + k] * a) * (1 - b) + (data[(q * W + i) * 4 + k] * (1 - a) + data[(q * W + p) * 4 + k] * a) * b; return o; }
const nearestTo = (map, x) => map.reduce((b, v, i) => (Math.abs(v - x) < Math.abs(map[b] - x) ? i : b), 0);
function blur(a, W, H) { const o = new Float32Array(a.length); for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { let s = 0, c = 0; for (let j = -1; j <= 1; j += 1) for (let i = -1; i <= 1; i += 1) { const u = x + i, v = y + j; if (u < 0 || v < 0 || u >= W || v >= H) continue; const w = (i ? 1 : 2) * (j ? 1 : 2); s += a[v * W + u] * w; c += w; } o[y * W + x] = s / c; } return o; }
function sample(a, W, H, x, y) { const i = clamp(Math.floor(x), 0, W - 1), j = clamp(Math.floor(y), 0, H - 1), p = Math.min(W - 1, i + 1), q = Math.min(H - 1, j + 1), u = x - i, v = y - j; return (a[j * W + i] * (1 - u) + a[j * W + p] * u) * (1 - v) + (a[q * W + i] * (1 - u) + a[q * W + p] * u) * v; }
function distance(m, W, H) { // 輪郭までの距離（だいたい）
  const d = new Float32Array(W * H); for (let i = 0; i < d.length; i += 1) d[i] = m[i] >= 0.5 ? 1e6 : 0; const s = Math.SQRT2;
  const go = (i, j, w) => { if (d[j] + w < d[i]) d[i] = d[j] + w; };
  for (let y = 1; y < H - 1; y += 1) for (let x = 1; x < W - 1; x += 1) { const i = y * W + x; go(i, i - 1, 1); go(i, i - W, 1); go(i, i - W - 1, s); go(i, i - W + 1, s); }
  for (let y = H - 2; y > 0; y -= 1) for (let x = W - 2; x > 0; x -= 1) { const i = y * W + x; go(i, i + 1, 1); go(i, i + W, 1); go(i, i + W + 1, s); go(i, i + W - 1, s); }
  return d;
}
function ridge(d, W, H) { // その部分の「まん中の太さ」を、外側へ向かって伝える
  const r = Float32Array.from(d), order = Array.from(d.keys()).filter((i) => d[i] > 0).sort((a, b) => d[b] - d[a]);
  for (const i of order) for (const j of [i - 1, i + 1, i - W, i + W, i - W - 1, i - W + 1, i + W - 1, i + W + 1]) if (d[j] > 0 && d[j] < d[i] && r[i] > r[j]) r[j] = r[i];
  return r;
}
export function compact(P, index) { const map = new Map(), pos = [], out = new Uint32Array(index.length); index.forEach((v, i) => { if (!map.has(v)) { map.set(v, pos.length / 3); pos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); } out[i] = map.get(v); }); return { pos: Float32Array.from(pos), index: out }; }
