// 盾を「本体（いちばん大きい部分）」と「飾り（羽・トゲ・角・リボンなど）」に分けて作る
//   本体：飾りを除いた絵に、選んだ形を合わせる　飾り：絵の輪郭の、うすい板　出っぱり：横の絵で、一部だけ前に出ている物（宝石・まん中の丸い金具）は、本体の上に別に乗せる
//   最後に1つにまとめ、全体の絵で色を塗る。単位と向きは shape.js と同じ（前 +X、上 +Y、絵の右 -Z）
import { MeshoptSimplifier as S } from '../vendor/meshopt_simplifier.js';
import { makeShape } from './shape.js';
import { unwrap } from './unwrap.js';
import { cornerNormals } from './normals.js';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), median = (l) => [...l].sort((a, b) => a - b)[l.length >> 1], MOST = 1950;

// 中の点から、外までの距離（on：1＝中　open：図の端の外は、数えない）
export function depthMap(on, W, H, open) { if (open) { const w = W + 2, h = H + 2, big = new Uint8Array(w * h).fill(1); for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) big[(y + 1) * w + x + 1] = on[y * W + x]; const D = Math.SQRT2, d = Float32Array.from(big, (v) => (v ? 1e6 : 0)); for (let y = 1; y < h; y += 1) for (let x = 1; x < w - 1; x += 1) { const i = y * w + x; if (d[i]) d[i] = Math.min(d[i], d[i - 1] + 1, d[i - w] + 1, d[i - w - 1] + D, d[i - w + 1] + D); } for (let y = h - 2; y >= 0; y -= 1) for (let x = w - 2; x > 0; x -= 1) { const i = y * w + x; if (d[i]) d[i] = Math.min(d[i], d[i + 1] + 1, d[i + w] + 1, d[i + w + 1] + D, d[i + w - 1] + D); } const o = new Float32Array(W * H); for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) o[y * W + x] = d[(y + 1) * w + x + 1]; return o; }
  const D = Math.SQRT2, d = Float32Array.from(on, (v) => (v ? 1e6 : 0)); for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { const i = y * W + x; if (!d[i]) continue; if (!x || !y || x === W - 1 || y === H - 1) { d[i] = 1; continue; } d[i] = Math.min(d[i], d[i - 1] + 1, d[i - W] + 1, d[i - W - 1] + D, d[i - W + 1] + D); } for (let y = H - 2; y > 0; y -= 1) for (let x = W - 2; x > 0; x -= 1) { const i = y * W + x; d[i] = Math.min(d[i], d[i + 1] + 1, d[i + W] + 1, d[i + W + 1] + D, d[i + W - 1] + D); } return d; }
export const wider = (on, W, H, r) => { const d = depthMap(on.map((v) => 1 - v), W, H, true); return on.map((v, i) => (v || d[i] <= r ? 1 : 0)); };
export function groups(on, W) { const seen = new Uint8Array(on.length), out = []; for (let s = 0; s < on.length; s += 1) { if (!on[s] || seen[s]) continue; const q = [s]; seen[s] = 1; for (let k = 0; k < q.length; k += 1) { const i = q[k], x = i % W; for (const j of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < on.length && on[j] && !seen[j]) { seen[j] = 1; q.push(j); } } out.push(q); } return out; }

// 絵を、小さなマスの上で本体と飾りに分ける。飾りが無ければ null → { on: 絵, main: 本体, W, H, k: 1マスの点の数 }
const TALL = 300;
export function splitBoard(img) {
  const k = img.height / TALL, H = TALL + 4, W = Math.ceil(img.width / k) + 4, on = new Uint8Array(W * H); for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { const X = Math.floor((x - 1.5) * k), Y = Math.floor((y - 1.5) * k); if (X >= 0 && Y >= 0 && X < img.width && Y < img.height && img.data[(Y * img.width + X) * 4 + 3] >= 128) on[y * W + x] = 1; }
  // 小さな穴はふさいで考える
  const full = on.slice(); for (const p of groups(on.map((v) => 1 - v), W)) if (!p.some((i) => i < W || i >= W * (H - 1) || i % W === 0 || i % W === W - 1)) for (const i of p) full[i] = 1;
  const d = depthMap(full, W, H), most = d.reduce((a, v) => Math.max(a, v), 0), all = full.reduce((a, v) => a + v, 0);
  let best = null; for (const t of [0.24, 0.34, 0.45]) { // 太さを変えて、いちばんよく分かれる所をさがす
    const r = most * t, core = groups(Uint8Array.from(d, (v) => (v > r ? 1 : 0)), W).sort((a, b) => b.length - a.length)[0], seed = new Uint8Array(W * H); for (const i of core) seed[i] = 1; const ball = wider(seed, W, H, r * 1.07 + 1.6).map((v, i) => (v && full[i] ? 1 : 0)), main = ball.slice(), orn = []; let n = 0;
    for (const p of groups(full.map((v, i) => (v && !ball[i] ? 1 : 0)), W)) { // 本体の角やとがった先は、本体にもどす。根もとの太さより長く出ている物だけが飾り
      const foot = p.filter((i) => [i - 1, i + 1, i - W, i + W].some((j) => ball[j])), far = new Map(foot.map((i) => [i, 0])), set = new Set(p), q = [...foot]; let long = 0; for (let e = 0; e < q.length; e += 1) { const i = q[e], g = far.get(i); long = Math.max(long, g); for (const j of [i - 1, i + 1, i - W, i + W]) if (set.has(j) && !far.has(j)) { far.set(j, g + 1); q.push(j); } }
      const xs = foot.map((i) => i % W), ys = foot.map((i) => (i / W) | 0), base = foot.length ? Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 1 : 0; if (p.length < all * 0.0015 || (foot.length && (long < base * 0.75 || long < TALL * 0.035))) { for (const i of p) main[i] = 1; continue; } orn.push(p); n += p.length; }
    if (n > all * 0.015 && (!best || n > best.n * 1.25)) best = { main, n, orn };
  }
  if (!best) return null;
  // 飾りの根もとが本体に残っていたら、それも飾りにする。本体に、もっと大きな丸を転がして、届かない所のうち、飾りにくっついている所だけ
  const { main } = best; for (const t of [0.6, 0.8]) {
    const e = depthMap(main, W, H), r = e.reduce((a, v) => Math.max(a, v), 0) * t, core = groups(Uint8Array.from(e, (v) => (v > r ? 1 : 0)), W).sort((a, b) => b.length - a.length)[0], seed = new Uint8Array(W * H); for (const i of core) seed[i] = 1; const ball = wider(seed, W, H, r * 1.07 + 1.6);
    for (const p of groups(main.map((v, i) => (v && !ball[i] ? 1 : 0)), W)) { let touch = 0, rim = 0; for (const i of p) { const near = [i - 1, i + 1, i - W, i + W]; if (near.some((j) => full[j] && !main[j])) touch += 1; else if (near.some((j) => !full[j])) rim += 1; } if (touch > 2 && touch > rim * 0.3 && p.length < all * 0.08) { for (const i of p) main[i] = 0; best.n += p.length; } }
  }
  best.n += roots(img, full, main, W, H, k);
  if (best.n > all * 0.6) return null; return { on, main: best.main, W, H, k };
}
// 羽のように、いくつも並んだ飾りは、根もとがつながって本体の一部に見える。並びの両はしのくぼみを結んだ線より外が、飾りと同じ色なら、飾りにする
function roots(img, full, main, W, H, k) {
  let sx = 0, sy = 0, n = 0, cutN = 0; for (let i = 0; i < main.length; i += 1) if (main[i]) { sx += i % W; sy += (i / W) | 0; n += 1; } const cx = sx / n, cy = sy / n, A = 360, ring = Array.from({ length: A }, (_, a) => { const c = Math.cos((a / A) * Math.PI * 2), s = Math.sin((a / A) * Math.PI * 2); let r = 0; for (let t = 0; t < W + H; t += 0.5) { const i = Math.round(cy + s * t) * W + Math.round(cx + c * t); if (main[i]) r = t; } const o = Math.round(cy + s * (r + 2.5)) * W + Math.round(cx + c * (r + 2.5)); return { r, x: cx + c * r, y: cy + s * r, orn: !!(full[o] && !main[o]) }; });
  const color = (i) => { const X = clamp(Math.floor(((i % W) - 1.5 + 0.5) * k), 0, img.width - 1), Y = clamp(Math.floor((((i / W) | 0) - 1.5 + 0.5) * k), 0, img.height - 1), o = (Y * img.width + X) * 4; return [img.data[o], img.data[o + 1], img.data[o + 2]]; };
  const tones = (list) => { const t = new Map(); for (const i of list) { const c = color(i), q = c.map((v) => v >> 5).join(), e = t.get(q) || [0, 0, 0, 0]; e[0] += 1; c.forEach((v, j) => { e[j + 1] += v; }); t.set(q, e); } return [...t.values()].sort((a, b) => b[0] - a[0]).slice(0, 4).filter((e) => e[0] > list.length * 0.08).map((e) => e.slice(1).map((v) => v / e[0])); }, near = (c, l) => l.reduce((m, t) => Math.min(m, Math.hypot(c[0] - t[0], c[1] - t[1], c[2] - t[2])), 999);
  const start = ring.findIndex((v, a) => !v.orn && Array.from({ length: 32 }, (_, q) => ring[(a + q) % A]).every((w) => !w.orn)); if (start < 0) return 0; const list = Array.from({ length: A }, (_, q) => ring[(start + q) % A]), sets = []; let g = null, quiet = 99; list.forEach((v, q) => { if (v.orn) { if (!g || quiet > 30) { g = { a: q, b: q, parts: 0 }; sets.push(g); } if (quiet > 0) g.parts += 1; g.b = q; quiet = 0; } else quiet += 1; });
  for (const { a, b, parts } of sets) { if (parts < 2 || b - a > 150) continue; const dent = (c, out) => { // 境目のくぼみ。いちばん外がわの、はっきりしたもの
      const at = (x) => list[(x + A) % A], all = []; for (let e = -18; e <= 18; e += 1) all.push([at(c + e * out), (Math.max(at(c + e * out - 4).r, at(c + e * out - 9).r) + Math.max(at(c + e * out + 4).r, at(c + e * out + 9).r)) / 2 - at(c + e * out).r]);
      const top = Math.max(...all.map((v) => v[1])); if (top < Math.sqrt(n / Math.PI) * 0.035) return null; for (let e = all.length - 2; e > 0; e -= 1) if (all[e][1] > top * 0.4 && all[e][1] >= all[e - 1][1] && all[e][1] >= all[e + 1][1]) return all[e][0]; return all.find((v) => v[1] === top)[0]; }, p = dent(a, -1), q = dent(b, 1); if (!p || !q || p === q) continue; const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy), sideOf = (x, y) => ((x - p.x) * dy - (y - p.y) * dx) / len, sign = Math.sign(sideOf(cx, cy)) || 1, out = [], mine = [];
    for (let i = 0; i < main.length; i += 1) { if (!full[i]) continue; const x = i % W, y = (i / W) | 0, s = sideOf(x, y) * sign, t = ((x - p.x) * dx + (y - p.y) * dy) / len; if (s >= -1 || t < -len * 0.05 || t > len * 1.05) continue; if (main[i]) out.push(i); else mine.push(i); }
    if (out.length < n * 0.008 || out.length > n * 0.2 || !mine.length) continue; const T = tones(mine), M = tones(Array.from({ length: main.length }, (_, i) => i).filter((i) => main[i] && Math.hypot(i % W - cx, ((i / W) | 0) - cy) < Math.sqrt(n / Math.PI) * 0.75)); let same = 0; for (const i of out) { const c = color(i), d = near(c, T); if (d < 60 && d < near(c, M)) same += 1; } if (same < out.length * 0.5) continue; for (const i of out) main[i] = 0; cutN += out.length; }
  return cutN;
}
// 絵の、main の所だけを残して、まわりを切りつめる → { img, x, y（切りつめた左上） }
function onlyMain(img, main, W, k, mirror) {
  const at = (x, y) => main[Math.round(y / k + 1.5 - 0.5) * W + Math.round((mirror ? img.width - 1 - x : x) / k + 1.5 - 0.5)]; let x0 = img.width, x1 = -1, y0 = img.height, y1 = -1; for (let y = 0; y < img.height; y += 1) for (let x = 0; x < img.width; x += 1) if (img.data[(y * img.width + x) * 4 + 3] >= 128 && at(x, y)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 < x0) return null; const w = x1 - x0 + 1, h = y1 - y0 + 1, data = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) { const s = ((y + y0) * img.width + x + x0) * 4, o = (y * w + x) * 4; for (let e = 0; e < 3; e += 1) data[o + e] = img.data[s + e]; data[o + 3] = at(x + x0, y + y0) ? img.data[s + 3] : 0; } return { img: { width: w, height: h, data }, x: x0, y: y0 };
}
// 横の絵：高さごとの、後ろのはしと前のはし（前が大きい数。絵の高さ＝1）
const N = 120; function rims(img, left) { const { width: w, height: h, data } = img; return Array.from({ length: N }, (_, r) => { const y = clamp(Math.floor(((r + 0.5) / N) * h), 0, h - 1); let a = -1, b = -1; for (let x = 0; x < w; x += 1) if (data[(y * w + x) * 4 + 3] >= 128) { if (a < 0) a = x; b = x + 1; } if (a < 0) return null; return left ? [a / h, b / h] : [(w - b) / h, (w - a) / h]; }); }
const slide = (l, r, f) => l.map((_, i) => f(l.slice(Math.max(0, i - r), i + r + 1)));
const opened = (l, r) => slide(slide(l, r, (q) => Math.min(...q)), r, (q) => Math.max(...q)); // 細い出っぱりを除いた、なだらかな線

export const faceOnly = ({ left, right, ...rest }) => rest;
// base：選んだ形（keepOf の結果）　whole：分けずに作った結果（全体の絵での場所と、色の塗り方を使う）　返り値：whole と同じ形の結果。分けられなければ null
export async function makeBoard(template, keep, views, whole, say = () => {}) {
  const { front, back } = views, cut = splitBoard(front), ref = views.left || views.right, isLeft = !!views.left; if (!cut && !ref) return null; await S.ready;
  // 飾りのある盾は、横の絵の色を使わない（横から見ると本体と飾りが重なっていて、本体の色が羽に付く）
  const plain = cut && ref ? await makeShape(keep.template, faceOnly(views), undefined, { positions: [], index: [], uvs: [] }, true, keep) : whole, F = plain.frame, one = cut ? onlyMain(front, cut.main, cut.W, cut.k) : { img: front, x: 0, y: 0 }; if (!one) return null; const top = one.y / front.height, tall = one.img.height / front.height;
  // 横の絵：本体のある高さだけを使い、一部だけ前に出た所（出っぱり）を分ける
  let side = null, bump = null, line = null; if (ref) {
    line = rims(ref, isLeft); const rows = []; for (let r = 0; r < N; r += 1) { const v = line[clamp(Math.floor((top + ((r + 0.5) / N) * tall) * N), 0, N - 1)]; rows.push(v || rows.at(-1) || line.find(Boolean)); }
    const fore = rows.map((v) => v[1]), deep = median(rows.map((v) => v[1] - v[0])); let calm = opened(fore, Math.round(N * 0.2)); { const base = rows.map((v) => v[0]); calm = slide(calm, 5, (q) => q.reduce((a, v) => a + v, 0) / q.length).map((v, i) => Math.max(base[i] + 0.004, Math.min(v, fore[i]))); }
    const over = fore.map((v, i) => v - calm[i]), peak = Math.max(...over); if (peak > Math.max(0.012, deep * 0.16)) { const m = over.indexOf(peak); let a = m, b = m; while (a > 0 && over[a - 1] > peak * 0.12) a -= 1; while (b < N - 1 && over[b + 1] > peak * 0.12) b += 1; if (b - a < N * 0.55) bump = { a: a / N, b: (b + 1) / N, over: over.slice(a, b + 1) }; }
    if (!cut && !bump) return null; // 飾りも出っぱりも無い、ふつうの盾
    // 飾りが後ろへ出ている分も除き、本体だけの横の絵を作る（色は使わないので、形だけ）
    const rear = rows.map((v) => -v[0]), hind = cut ? opened(rear, Math.round(N * 0.2)).map((v) => -v) : rows.map((v) => v[0]), face = bump ? calm : fore, h = 600, lo = Math.min(...hind), hi = Math.max(...face), w = Math.max(3, Math.ceil(((hi - lo) / tall) * h)), data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) { const r = clamp(((y + 0.5) / h) * N - 0.5, 0, N - 1), i = Math.floor(r), j = Math.min(N - 1, i + 1), t = r - i, A = hind[i] * (1 - t) + hind[j] * t, B = face[i] * (1 - t) + face[j] * t; for (let x = 0; x < w; x += 1) { const v = lo + ((x + 0.5) / h) * tall; if (v >= A && v <= B) data[(y * w + x) * 4 + 3] = 255; } } side = { width: w, height: h, data };
  }
  const other = cut && back ? onlyMain(back, cut.main, cut.W, cut.k, true) : null, sub = { front: one.img, ...(back ? { back: other?.img || back } : {}), ...(side ? { left: side } : {}) }, m = await makeShape(keep.template, sub, say, null, true, keep), G = m.frame;
  // 本体を、全体の絵の場所へ移す
  const px = F.px * F.sc, big = (G.k / F.k) * (F.sc / G.sc), P = [], I = [...m.mesh.index], src = m.mesh.positions, onZ = (x) => (F.gx - (x / F.k + F.pad)) * px, onY = (y) => (F.gy - (y / F.k + F.pad)) * px;
  for (let i = 0; i < src.length; i += 3) P.push(src[i] * big, onY((G.gy - src[i + 1] / (G.px * G.sc) - G.pad) * G.k + one.y), onZ((G.gx - src[i + 2] / (G.px * G.sc) - G.pad) * G.k + one.x));
  const unit = front.height / F.k * px, solid = { P: P.slice(), I: I.slice() }; // unit：絵の高さの、できあがりの長さ
  const probe = (y, z) => { let a = null, b = null; const { P: p, I: q } = solid; for (let f = 0; f < q.length; f += 3) { const [A, B, C] = [q[f] * 3, q[f + 1] * 3, q[f + 2] * 3], d = (p[B + 2] - p[A + 2]) * (p[C + 1] - p[A + 1]) - (p[C + 2] - p[A + 2]) * (p[B + 1] - p[A + 1]); if (Math.abs(d) < 1e-9) continue; const u = ((z - p[A + 2]) * (p[C + 1] - p[A + 1]) - (p[C + 2] - p[A + 2]) * (y - p[A + 1])) / d, v = ((p[B + 2] - p[A + 2]) * (y - p[A + 1]) - (z - p[A + 2]) * (p[B + 1] - p[A + 1])) / d; if (u < 0 || v < 0 || u + v > 1) continue; const x = p[A] + (p[B] - p[A]) * u + (p[C] - p[A]) * v; a = a === null ? x : Math.max(a, x); b = b === null ? x : Math.min(b, x); } return a === null ? null : [a, b]; }; // その場所の、本体の前と後ろの面
  const join = (p, q) => { const at = P.length / 3; for (const v of p) P.push(v); for (const v of q) I.push(v + at); };
  if (bump) { // 出っぱり：横の絵の高さと同じ大きさの、丸い山。まん中に乗せる
    const y0 = onY(one.y + bump.a * one.img.height), y1 = onY(one.y + bump.b * one.img.height), cy = (y0 + y1) / 2, ry = Math.abs(y0 - y1) / 2, { width: w, data } = one.img, row = clamp(Math.round(((bump.a + bump.b) / 2) * one.img.height), 0, one.img.height - 1); let a = w, b = 0; for (let x = 0; x < w; x += 1) if (data[(row * w + x) * 4 + 3] >= 128) { a = Math.min(a, x); b = Math.max(b, x); }
    const cz = onZ(one.x + (a + b) / 2), rz = Math.min(ry * widthOf(one.img, row, bump, (a + b) / 2), ((b - a) / 2 / F.k) * px * 0.8), p = [], q = [], K = 20, Q = 7, top2 = Math.max(...bump.over), high = (t) => { const r = clamp((0.5 - t / 2) * bump.over.length - 0.5, 0, bump.over.length - 1), i = Math.floor(r), j = Math.min(bump.over.length - 1, i + 1); return Math.max(0, bump.over[i] + (bump.over[j] - bump.over[i]) * (r - i)); }, hill = (s) => (high(s) + high(-s)) / 2; let floor = 9e9;
    for (let n = 0; n <= Q; n += 1) for (let e = 0; e < (n ? K : 1); e += 1) { const t = (e / K) * Math.PI * 2, s = n / Q, y = cy + Math.sin(t) * ry * s, z = cz + Math.cos(t) * rz * s, g = probe(y, z), x = g ? g[0] : 0; floor = Math.min(floor, g ? (g[0] + g[1]) / 2 : 0); p.push(n === Q ? x - 0.04 : x + (top2 && s < 1 ? hill(s) : 0) * unit, y, z); }
    const id = (n, e) => (n ? 1 + (n - 1) * K + (e % K) : 0); for (let e = 0; e < K; e += 1) { q.push(0, id(1, e + 1), id(1, e)); for (let n = 1; n < Q; n += 1) q.push(id(n, e), id(n, e + 1), id(n + 1, e), id(n, e + 1), id(n + 1, e + 1), id(n + 1, e)); } join(p, q);
  }
  if (cut) { const { P: p, I: q } = blades(cut, line, { onY, onZ, unit, probe, solid, room: MOST - I.length / 3 }); if (!q.length) return null; join(p, q); }
  const pos = Float32Array.from(P), index = Uint32Array.from(I), { uvs } = unwrap(pos, index), mesh = { positions: pos, index, normals: cornerNormals(pos, index, 0.6), uvs };
  const paint = views.top || views.bottom ? (await makeShape(keep.template, cut ? faceOnly(views) : views, undefined, { positions: pos, index, uvs }, true, keep)).paint : plain.paint; say('paint');
  return { mesh, image: paint(mesh), notes: whole.notes, paint, ...(cut && ref ? { tune: { face: true } } : {}), parts: { ornaments: !!cut, bump: !!bump } };
}
// 出っぱりの、縦に対する横の幅。まわりの面の色（出っぱりのすぐ上と下）になる所までを、その幅とみる（見分けられなければ、まるい物とみなす）
function widthOf({ width: w, height: h, data }, row, bump, cx) {
  const c = Math.round(cx), at = (x, y) => (clamp(Math.round(y), 0, h - 1) * w + clamp(x, 0, w - 1)) * 4, gap = (o, q) => Math.hypot(data[o] - data[q], data[o + 1] - data[q + 1], data[o + 2] - data[q + 2]), grounds = [at(c, (bump.a - 0.025) * h), at(c, (bump.b + 0.025) * h)], tall = (bump.b - bump.a) * h;
  if (grounds.some((g) => gap(at(c, row), g) < 40) || gap(...grounds) > 60) return 1; const run = (d) => { let n = 0, same = 0; while (n < w && same < h * 0.008) { n += 1; same = grounds.some((g) => gap(at(c + d * n, row), g) < 40) ? same + 1 : 0; } return n - same; }, wide = run(1) + run(-1); return wide > tall * 0.25 && wide < tall * 2 ? clamp((wide / tall) * 1.06, 0.3, 2) : 1;
}

// 飾り：輪郭の板。本体に少しもぐりこませる
function blades({ on, main, W, H, k }, line, { onY, onZ, unit, probe, solid, room }) {
  const orn = on.map((v, i) => (v && !main[i] ? 1 : 0)), lap = wider(orn, W, H, TALL * 0.03).map((v, i) => (v && on[i] ? 1 : 0)), soft = new Float32Array(W * H), d = depthMap(lap, W, H); for (let y = 1; y < H - 1; y += 1) for (let x = 1; x < W - 1; x += 1) { let s = 0; for (let q = -1; q <= 1; q += 1) for (let r = -1; r <= 1; r += 1) s += lap[(y + q) * W + x + r] * (q || r ? (q && r ? 1 : 2) : 4); soft[y * W + x] = s / 16; }
  const far = depthMap(main.map((v) => 1 - v), W, H, true), cell = unit / TALL, pic = (v) => (v - 1.5 + 0.5) * k, base = new Float32Array(W * H), P = [], I = [];
  // 前後の位置：本体のふちのまん中。横の絵で、本体の無い高さなら、その絵のまん中
  const edge = []; for (let y = 1; y < H - 1; y += 2) for (let x = 1; x < W - 1; x += 1) { const i = y * W + x; if (main[i] && lap[i] && (orn[i - 1] || orn[i + 1] || orn[i - W] || orn[i + W])) { const g = probe(onY(pic(y)), onZ(pic(x))); if (g) edge.push([x, y, (g[0] + g[1]) / 2, (g[0] - g[1]) / 2]); } }
  const flat = edge.length ? median(edge.map((e) => e[2])) : 0, thick = edge.length ? median(edge.map((e) => e[3])) : 0.2, rows = Array.from({ length: H }, (_, y) => { let n = 0; for (let x = 0; x < W; x += 1) n += main[y * W + x]; return n; });
  const most = clamp(thick * 0.9, 0.07, 0.24); let deep = null; if (line) { const free = [], both = []; line.forEach((v, r) => { if (!v) return; const y = Math.round(((r + 0.5) / N) * TALL + 1.5); (rows[y] ? both : free).push(v); }); if (free.length > 4) { const zero = median(both.map((v) => v[0])); const b = solid.P.filter((_, i) => i % 3 === 0), rear = b.reduce((a, v) => Math.min(a, v), 9e9); deep = { at: rear + (median(free.map((v) => (v[0] + v[1]) / 2)) - zero) * unit, half: (median(free.map((v) => v[1] - v[0])) / 2) * unit }; } }
  const half = deep ? clamp(deep.half, 0.06, 0.45) : most, mid = deep && Math.abs(deep.at - flat) < 1.2 ? deep.at : flat;
  const big = groups(orn, W).filter((p) => p.length > 8); const lim = new Float32Array(W * H); for (const p of groups(lap, W)) { const top = p.reduce((a, i) => Math.max(a, d[i]), 0); for (const i of p) lim[i] = top; } if (!big.length) return { P, I };
  const rise = (x, y) => { const i = clamp(Math.round(y), 0, H - 1) * W + clamp(Math.round(x), 0, W - 1), t = clamp(d[i] / Math.max(2, lim[i] * 0.8), 0, 1); return Math.min(half, lim[i] * cell * 0.8) * (0.25 + 0.75 * Math.sqrt(t * (2 - t))); };
  const lean = (x, y) => { const i = clamp(Math.round(y), 0, H - 1) * W + clamp(Math.round(x), 0, W - 1), t = clamp(far[i] / (TALL * 0.06), 0, 1); return flat + (mid - flat) * t; }; // 根もとは本体に、先は横の絵の位置に
  const ids = new Map(), put = (key, x, y, s) => { if (!ids.has(key)) { ids.set(key, P.length / 3); P.push(lean(x, y) + s, onY(pic(y)), onZ(pic(x))); } return ids.get(key); };
  const T = 0.5; for (let y = 0; y < H - 1; y += 1) for (let x = 0; x < W - 1; x += 1) { const c = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]].map(([u, v]) => [u, v, soft[v * W + u]]), poly = []; for (let e = 0; e < 4; e += 1) { const p = c[e], q = c[(e + 1) % 4]; if (p[2] >= T) poly.push([p[0], p[1], 0]); if (p[2] >= T !== q[2] >= T) { const t = (T - p[2]) / (q[2] - p[2]); poly.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, 1]); } }
    for (const n of [1, -1]) for (let e = 1; e < poly.length - 1; e += 1) { const t = [poly[0], poly[e], poly[e + 1]].map(([u, v, rim]) => put(`${u.toFixed(3)},${v.toFixed(3)},${rim ? 0 : n}`, u, v, rim ? 0 : n * rise(u, v))); if (new Set(t).size === 3) n > 0 ? I.push(t[0], t[2], t[1]) : I.push(t[0], t[1], t[2]); } }
  if (!I.length) return { P: [], I: [] }; const pos = Float32Array.from(P), idx = Uint32Array.from(I), goal = Math.min(room, Math.max(160, big.length * 110)) * 3; let low = idx; if (idx.length > goal) { low = S.simplify(idx, pos, 3, goal, 1, ['Prune'])[0]; if (low.length > goal) low = S.simplify(idx, pos, 3, goal, 1, ['Permissive'])[0]; }
  const map = new Map(), p = [], q = []; for (const v of low) { if (!map.has(v)) { map.set(v, p.length / 3); p.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); } q.push(map.get(v)); } return { P: p, I: q };
}
