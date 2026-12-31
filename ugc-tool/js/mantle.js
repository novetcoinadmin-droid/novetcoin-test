// 肩の布（マント・ローブ）を「布（いちばん大きい部分）」と「飾り（肩当て・とげ・羽など）」に分けて作る
//   布：飾りを除いて、かくれていた所を布の色でうめた絵に、選んだ形を合わせる（cloth.js）　飾り：絵の輪郭から作る立体。太い物はまるく、細い物はうすく
// 座標は cloth.js と同じ（右 +X、上 +Y、正面 +Z）
import { MeshoptSimplifier as S } from '../vendor/meshopt_simplifier.js';
import { makeCloth } from './cloth.js';
import { depthMap, wider, groups } from './shield.js';
import { bleed } from './cutout.js';
import { pixel } from './shape.js';
import { lab } from './score.js';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), TALL = 300, UPPER = 0.6; export const ready = () => S.ready; // 使う前に一度待つ

// 場所ごとの、太さの半分（d：ふちからの距離）
export function fatness(d, W, H, R = new Float32Array(W * H)) {
  for (let y = 1; y < H - 1; y += 1) for (let x = 1; x < W - 1; x += 1) { const i = y * W + x, r = d[i]; if (r < 1 || [i - 1, i + 1, i - W, i + W].some((j) => d[j] > r + 0.9)) continue; const n = Math.ceil(r); for (let q = -n; q <= n; q += 1) for (let p = -n; p <= n; p += 1) { const X2 = x + p, Y2 = y + q; if (X2 < 0 || Y2 < 0 || X2 >= W || Y2 >= H || Math.hypot(p, q) >= r) continue; const j = Y2 * W + X2; if (R[j] < r) R[j] = r; } }
  return R;
}
// 輪郭（濃さ 0.5 の線）に沿って、表と裏の面を張る。put(x, y, ふちか, 表 1・裏 -1) → 点の番号
export function slab(soft, W, H, put, I) {
  const T = 0.5; for (let y = 0; y < H - 1; y += 1) for (let x = 0; x < W - 1; x += 1) { const c = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]].map(([u, v]) => [u, v, soft[v * W + u]]), poly = []; for (let e = 0; e < 4; e += 1) { const p = c[e], q = c[(e + 1) % 4]; if (p[2] >= T) poly.push([p[0], p[1], 0]); if (p[2] >= T !== q[2] >= T) { const t = (T - p[2]) / (q[2] - p[2]); poly.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, 1]); } }
  for (const n of [1, -1]) for (let e = 1; e < poly.length - 1; e += 1) { const t = [poly[0], poly[e], poly[e + 1]].map(([u, v, rim]) => put(u, v, rim, n)); if (new Set(t).size === 3) n > 0 ? I.push(t[0], t[2], t[1]) : I.push(t[0], t[1], t[2]); } }
}
// 面の数を room までへらし、使わない点を除く
export function thinned(P, I, room) {
  const pos = Float32Array.from(P), idx = Uint32Array.from(I), goal = room * 3; let low = idx; if (idx.length > goal) { low = S.simplify(idx, pos, 3, goal, 1, ['Prune'])[0]; if (low.length > goal) low = S.simplify(idx, pos, 3, goal, 1, ['Permissive'])[0]; }
  const map = new Map(), p = [], q = []; for (const v of low) { if (!map.has(v)) { map.set(v, p.length / 3); p.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); } q.push(map.get(v)); } return { P: p, I: q };
}
// 絵を、小さなマスにする。k：1マスの点の数。マス (x, y) は、絵の点 ((x - 1) * k, (y - 1) * k) のあたり
export function grid(img) {
  const k = img.height / TALL, H = TALL + 4, W = Math.ceil(img.width / k) + 4, on = new Uint8Array(W * H), col = new Array(W * H); for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { const X = Math.floor((x - 1.5) * k), Y = Math.floor((y - 1.5) * k); if (X < 0 || Y < 0 || X >= img.width || Y >= img.height) continue; const o = (Y * img.width + X) * 4; if (img.data[o + 3] >= 128) { on[y * W + x] = 1; col[y * W + x] = lab(img.data[o], img.data[o + 1], img.data[o + 2]); } }
  return { on, col, W, H, k, img };
}
// よく使われている色（多い順）
export const tones = (g, list) => { const t = new Map(); for (const i of list) { const c = g.col[i]; if (!c) continue; const q = c.map((v) => Math.round(v / 14)).join(), e = t.get(q) || [0, 0, 0, 0]; e[0] += 1; c.forEach((v, j) => { e[j + 1] += v; }); t.set(q, e); } return [...t.values()].sort((a, b) => b[0] - a[0]).slice(0, 7).filter((e) => e[0] > list.length * 0.04).map((e) => e.slice(1).map((v) => v / e[0])); };
export const near = (c, l) => l.reduce((m, t) => Math.min(m, Math.hypot(c[0] - t[0], c[1] - t[1], c[2] - t[2])), 999);
// 高さごとの左右のはし [左, 右]。無ければ null
const spans = (on, W, H) => Array.from({ length: H }, (_, y) => { let a = -1, b = -1; for (let x = 0; x < W; x += 1) if (on[y * W + x]) { if (a < 0) a = x; b = x; } return a < 0 ? null : [a, b]; });

// 布は、下へ行くほど広がる。それより外へ出ている上の方の部分 → 飾りの候補
function beyond(g) {
  const { on, W, H } = g, sp = spans(on, W, H), low = sp.slice(Math.round(H * UPPER), Math.round(H * 0.9)).filter(Boolean); if (low.length < 20) return null; const cx = low.reduce((s, v) => s + v[0] + v[1], 0) / low.length / 2, out = new Uint8Array(W * H); let l = 9e9, r = 9e9, n = 0, reach = 0;
  const lim = []; for (let y = Math.round(H * 0.85); y >= 0; y -= 1) { if (sp[y]) { if (cx - sp[y][0] > 3) l = Math.min(l, cx - sp[y][0]); if (sp[y][1] - cx > 3) r = Math.min(r, sp[y][1] - cx); } lim[y] = [l, r]; if (y > H * UPPER) continue; for (let x = 0; x < W; x += 1) if (on[y * W + x] && (cx - x > l * 1.03 + 2 || x - cx > r * 1.03 + 2)) { out[y * W + x] = 1; n += 1; reach = Math.max(reach, cx - x - l, x - cx - r); } }
  return { out, n, reach: reach / ((low.at(-1)[1] - low.at(-1)[0]) / 2 || 1) }; // reach：すその幅の半分とくらべた、飛び出しの長さ
}
// 飾りの所（1）を決める。tone：正面の絵で調べた { orn, cloth } の色
export function ornaments(g, seed, tone, most = UPPER) { // most：上から、どこまでをさがすか
  const { on, col, W, H } = g, all = on.reduce((a, v) => a + v, 0), like = on.map((v, i) => { if (!v || i >= W * H * most) return 0; const a = near(col[i], tone.orn); return a < 30 && a < near(col[i], tone.cloth) * 0.8 ? 1 : 0; }), base = like.map((v, i) => (v || seed?.[i] ? 1 : 0)), shut = wider(base, W, H, 2).map((v) => 1 - v), pack = wider(shut, W, H, 2).map((v, i) => (!v || base[i] ? 1 : 0)).map((v, i) => (v && on[i] ? 1 : 0)), mask = new Uint8Array(W * H);
  for (const p of groups(pack, W)) if (p.length > all * 0.004 && (!seed || p.some((i) => seed[i]))) for (const i of p) mask[i] = 1; // 外へ出ている所につながっている物だけ
  for (const p of groups(mask.map((v) => 1 - v), W)) if (p.length < all * 0.05 && p.every((i) => on[i] || (i % W && i % W < W - 1 && i > W && i < W * (H - 1))) && !p.some((i) => i < W || i % W === 0)) for (const i of p) if (on[i]) mask[i] = 1; // 飾りの中の宝石など
  return wider(mask, W, H, 1.6).map((v, i) => (v && on[i] ? 1 : 0));
}
// 飾りを除いた布の絵を作る。飾りにかくれていた輪郭は、肩からすそへなだらかにつなぎ、色はいちばん近い布の色でうめる　from：布の上のはし（正面で決め、ほかの向きも同じ高さ）
function clothOnly(g, mask, from) {
  const orn = wider(mask, g.W, g.H, 1.2);
  const { on, W, H, k, img } = g, main = on.map((v, i) => (v && !orn[i] ? 1 : 0)); { const big = groups(main, W).sort((a, b) => b.length - a.length)[0]; if (!big) return null; main.fill(0); for (const i of big) main[i] = 1; }
  const sp = spans(main, W, H), hemRow = sp.findLastIndex(Boolean), wide = sp[Math.round(hemRow * 0.9)]; if (!wide) return null; let y0 = from; if (y0 === undefined) y0 = sp.findIndex((v) => v && v[1] - v[0] > (wide[1] - wide[0]) * 0.14); y0 = clamp(y0, 0, hemRow - 20); const edge = [0, 1].map((e) => {
    const ok = sp.map((v, y) => { if (!v || y < y0) return null; const x = v[e], q = e ? 1 : -1; for (let d = 1; d <= 3; d += 1) if (orn[y * W + x + q * d]) return null; return x; }), line = ok.slice(); let a = -1;
    for (let y = y0; y <= hemRow; y += 1) if (ok[y] !== null) a = y; else { let b = y; while (b <= hemRow && ok[b] === null) b += 1; if (b > hemRow) b = -1; const end = b < 0 ? line[a] : ok[b], start = a < 0 ? null : line[a], mid = (wide[0] + wide[1]) / 2, neck = start ?? mid + (end - mid) * 0.42, stop = b < 0 ? hemRow + 1 : b, s0 = a < 0 ? y0 : a; for (let q = y; q < stop; q += 1) { const t = clamp((q - s0) / (stop - s0), 0, 1); line[q] = neck + (end - neck) * Math.sin((t * Math.PI) / 2) ** 0.8; } y = stop - 1; a = stop - 1; }
    return line; });
  // いちばん近い布のマス
  const from2 = new Int32Array(W * H).fill(-1), q = [], inside = depthMap(main, W, H); for (let i = 0; i < main.length; i += 1) if (main[i] && inside[i] > 3.6) { from2[i] = i; q.push(i); } for (let e = 0; e < q.length; e += 1) { const i = q[e], x = i % W; for (const j of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < from2.length && from2[j] < 0) { from2[j] = from2[i]; q.push(j); } }
  let x0 = W, x1 = 0; for (let y = y0; y <= hemRow; y += 1) { x0 = Math.min(x0, edge[0][y]); x1 = Math.max(x1, edge[1][y]); } const X0 = Math.max(0, Math.floor((x0 - 1.5) * k)), X1 = Math.min(img.width, Math.ceil((x1 - 0.5) * k)), Y0 = Math.max(0, Math.floor((y0 - 1.5) * k)), Y1 = Math.min(img.height, Math.ceil((hemRow - 0.5) * k)), w = X1 - X0, h = Y1 - Y0; if (w < 8 || h < 8) return null; const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) { const gy = clamp((y + Y0) / k + 1.5, y0, hemRow), j = Math.floor(gy), t = gy - j, n = Math.min(hemRow, j + 1), a = edge[0][j] * (1 - t) + edge[0][n] * t, b = edge[1][j] * (1 - t) + edge[1][n] * t; for (let x = 0; x < w; x += 1) { const gx = (x + X0) / k + 1.5, i = clamp(Math.floor(gy), 0, H - 1) * W + clamp(Math.floor(gx), 0, W - 1), s = ((y + Y0) * img.width + x + X0) * 4, o = (y * w + x) * 4, own = main[i] && img.data[s + 3] >= 128; if (!own && (gx < a || gx > b + 1 || (!orn[i] && sp[j] && (gx < (a + b) / 2 ? edge[0][j] === sp[j][0] : edge[1][j] === sp[j][1])))) continue; // すそのぎざぎざや、布のすき間は、そのまま
      const f = from2[i], c = (own && inside[i] > 2.6) || f < 0 ? s : (clamp(Math.floor(((f / W | 0) - 1.5) * k + ((y + Y0) % k)), 0, img.height - 1) * img.width + clamp(Math.floor(((f % W) - 1.5) * k + ((x + X0) % k)), 0, img.width - 1)) * 4; for (let e = 0; e < 3; e += 1) data[o + e] = img.data[c + e]; data[o + 3] = 255; } }
  return { img: { width: w, height: h, data }, x: X0, y: Y0, row: y0, main };
}
const only = ({ img, W, H, k }, mask) => { const data = img.data.slice(); for (let y = 0; y < img.height; y += 1) for (let x = 0; x < img.width; x += 1) if (!mask[clamp(Math.floor(y / k + 1.5), 0, H - 1) * W + clamp(Math.floor(x / k + 1.5), 0, W - 1)]) data[(y * img.width + x) * 4 + 3] = 0; return bleed({ width: img.width, height: img.height, data }, Math.max(1, Math.round(img.height / 260)), 2000); };

export function splitMantle(views) {
  const g = Object.fromEntries(['front', 'back', 'left', 'right'].filter((k) => views[k]).map((k) => [k, grid(views[k])])), f = g.front, b = beyond(f); if (!b) return null; const all = f.on.reduce((a, v) => a + v, 0); if (b.n < all * 0.012) return null;
  const cells = (g2, test) => { const l = []; for (let i = 0; i < g2.on.length; i += 1) if (g2.on[i] && test(i)) l.push(i); return l; }, cloth = tones(f, cells(f, (i) => i > f.W * f.H * (UPPER - 0.05))), seen = cells(f, (i) => b.out[i]), odd = seen.filter((i) => near(f.col[i], cloth) > 22); const same = odd.length < seen.length * 0.5; if (same && b.reach < 0.5) return null; // 布と同じ色で少し張り出しているのは、布の重ね。長く飛び出していれば、同じ色でも飾り
  const tone = { cloth, orn: same ? [] : tones(f, odd) }; if (!same && !tone.orn.length) return null; const cut = {}; for (const [k, v] of Object.entries(g)) { const seed = k === 'front' ? b.out : k === 'back' || same ? beyond(v)?.out || new Uint8Array(v.on.length) : null, mask = ornaments(v, seed, tone); if (k === 'front' && !mask.some(Boolean)) return null; const body = clothOnly(v, mask, cut.front?.body.row); if (!body) return null; cut[k] = { g: v, mask, body }; } return cut;
}

export function makeMantle(base, views, say) {
  const cut = splitMantle(views); if (!cut) return null; const use = { ...views }; for (const [k, v] of Object.entries(cut)) use[k] = v.body.img; const X = Object.fromEntries(Object.entries(cut).map(([k, v]) => [k, v.mask.some(Boolean) ? only(v.g, v.mask) : null])); let F = null, toU = null;
  const { g, mask, body } = cut.front, side = cut.left || cut.right, make = (fr, cloth) => {
    F = fr; const { on, W, H, k } = g, cw = body.img.width, ch = body.img.height, onX = (x) => (((x - 1) * k - body.x) / cw - 0.5) * F.wide, onY = (y) => F.top - (((y - 1) * k - body.y) / ch) * F.H, cell = (F.H / ch) * k;
    toU = { x: (x) => ((x / F.wide + 0.5) * cw + body.x) / g.img.width, y: (y) => (((F.top - y) / F.H) * ch + body.y) / g.img.height, z: (z) => { const s = side.body; return ((((z + F.neck + 0.2) / F.deep) * F.toward + 0.5) * s.img.width + s.x) / side.g.img.width; } };
    // 横の絵での、飾りの前後の広がりと、布の前後のはし
    let zs = null; if (side && side.mask.some(Boolean)) { const { W: w, k: kk } = side.g, s = side.body, onZ = (x) => ((((x - 1) * kk - s.x) / s.img.width - 0.5) * F.deep) * F.toward - F.neck - 0.2, l = [], c = []; for (let i = 0; i < side.mask.length; i += 1) if (side.mask[i]) l.push(onZ(i % w)); else if (s.main[i] && i < side.mask.length * UPPER) c.push(onZ(i % w)); l.sort((a, b) => a - b); c.sort((a, b) => a - b); zs = { a: l[Math.floor(l.length * 0.01)], b: l[Math.floor(l.length * 0.99)], mid: l[l.length >> 1], ca: c[Math.floor(c.length * 0.02)] ?? -1.5, cb: c[Math.floor(c.length * 0.98)] ?? 1 }; }
    const lap = wider(mask, W, H, TALL * 0.02).map((v, i) => (v && on[i] ? 1 : 0)), d = depthMap(lap, W, H), R = new Float32Array(W * H); // R：その場所の、太さの半分
    fatness(d, W, H, R);
    const most = R.reduce((a, v) => Math.max(a, v), 0), blob = most * cell > 0.7, full = zs ? (zs.b - zs.a) / 2 : most * cell, scale = blob ? clamp(full / (most * cell), 0.5, 1.5) : 1, home = blob && zs ? clamp(zs.mid, -1.2, 0.9) : -0.35;
    const far = depthMap(body.main.map((v) => 1 - v), W, H, true); let reach = 1; for (let i = 0; i < lap.length; i += 1) if (lap[i]) reach = Math.max(reach, far[i]); let tip = home; if (zs && !blob) { const back = zs.ca - zs.a, fore = zs.b - zs.cb; if (Math.max(back, fore) > 0.4) tip = home - Math.max(back, fore) - 0.4; } // 羽は後ろへなびく（側面の左右が逆の絵なら、makeWorn が入れかえに気づく）
    const soft = new Float32Array(W * H); for (let y = 1; y < H - 1; y += 1) for (let x = 1; x < W - 1; x += 1) { let s = 0; for (let q = -1; q <= 1; q += 1) for (let r = -1; r <= 1; r += 1) s += lap[(y + q) * W + x + r] * (q || r ? (q && r ? 1 : 2) : 4); soft[y * W + x] = s / 16; }
    const at = (l, x, y) => l[clamp(Math.round(y), 0, H - 1) * W + clamp(Math.round(x), 0, W - 1)], rise = (x, y) => { const r = Math.max(1, at(R, x, y)), e = Math.min(at(d, x, y), r); return Math.max(0.05, Math.sqrt(e * (2 * r - e)) * cell * (r * cell > 0.45 ? scale : 0.8)); }, lean = (x, y) => home + (tip - home) * clamp(at(far, x, y) / reach, 0, 1);
    // 布の、いちばん前と後ろの面。まるい飾りは、布にうもれないように、その上へかぶせる
    const fore = new Float32Array(W * H).fill(-99), rear = new Float32Array(W * H).fill(99); if (blob) for (let f = 0; f < cloth.I.length; f += 3) { const t = [0, 1, 2].map((e) => { const o = cloth.I[f + e] * 3; return [((cloth.P[o] / F.wide + 0.5) * cw + body.x) / k + 1, (((F.top - cloth.P[o + 1]) / F.H) * ch + body.y) / k + 1, cloth.P[o + 2]]; }), [A, B, C] = t, D = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]); if (Math.abs(D) < 1e-6) continue; const lo = (e) => Math.max(0, Math.ceil(Math.min(A[e], B[e], C[e]))), hi = (e, m) => Math.min(m - 1, Math.floor(Math.max(A[e], B[e], C[e]))); for (let y = lo(1); y <= hi(1, H); y += 1) for (let x = lo(0); x <= hi(0, W); x += 1) { const u = ((B[1] - C[1]) * (x - C[0]) + (C[0] - B[0]) * (y - C[1])) / D, v = ((C[1] - A[1]) * (x - C[0]) + (A[0] - C[0]) * (y - C[1])) / D; if (u < -0.01 || v < -0.01 || u + v > 1.01) continue; const z = u * A[2] + v * B[2] + (1 - u - v) * C[2], i = y * W + x; fore[i] = Math.max(fore[i], z); rear[i] = Math.min(rear[i], z); } }
    const face = (x, y, n) => { const z = lean(x, y) + n * rise(x, y); if (!blob || !at(mask, x, y)) return z; const lift = 0.1 + 0.3 * Math.sqrt(clamp(at(d, x, y) / Math.max(1, at(R, x, y)), 0, 1)); if (n > 0) { const q = at(fore, x, y); return q > -90 ? Math.max(z, q + lift) : z; } const q = at(rear, x, y); return q < 90 ? Math.min(z, q - lift) : z; };
    const P = [], I = [], ids = new Map(), put = (u, v, n) => { const key = `${u.toFixed(3)},${v.toFixed(3)},${n}`; if (!ids.has(key)) { ids.set(key, P.length / 3); P.push(onX(u), onY(v), n ? face(u, v, n) : lean(u, v)); } return ids.get(key); };
    slab(soft, W, H, (u, v, rim, n) => put(u, v, rim ? 0 : n), I); const { P: p, I: q } = thinned(P, I, ROOM); thick = blob; return { P: p, I: q };
  }; let thick = false;
  const color = ([x, y, z], [a, , c]) => { const u = clamp(toU.x(x), 0, 1), v = clamp(toU.y(y), 0, 1); if (thick && side && Math.abs(a) > 0.75) { const q = X.left ? 'left' : X.right ? 'right' : null; if (q) return pixel(X[q], clamp(toU.z(z), 0, 1), v); } if (c < 0 && X.back) { const b = cut.back, w = (0.5 - x / F.wide) * b.body.img.width + b.body.x; return pixel(X.back, clamp(w / b.g.img.width, 0, 1), v); } return pixel(X.front, u, v); };
  const made = makeCloth(base, use, say, { cols: 24, rows: 11, make, color }); made.mesh.skip = new Array(made.mesh.index.length / 3).fill(1); return made; // 色の直しはしない（絵で飾りに重なっている所の色が、布へうつるため）
}
const ROOM = 720;
