// 選んだ形を、画像に合わせて直す（身体・足・リュック）。えり・ボタン・手・くつなどの部品は全部残し、幅・丈・太さ・厚みだけを変える
// 画像の影と、選んだ形の影を同じ測り方で測り、その差だけを形に当てる。大きく変えると破綻するので、変える幅には上限がある
import { unwrap, raster, SIZE } from './unwrap.js';
import { spread } from './bake.js';
import { cornerNormals } from './normals.js';
import { bleed, ShapeError } from './cutout.js';
import { pixel } from './shape.js';
import { restWear, weights, toRest, stand } from './wear.js';

const N = 80, PX = 50, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t, soft = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const at = (l, t) => { const x = clamp(t, 0, 1) * (l.length - 1), i = Math.min(l.length - 2, Math.floor(x)); return mix(l[i], l[i + 1], x - i); };
const smooth = (l, w = 4) => l.map((_, i) => { let s = 0, n = 0; for (let q = -w; q <= w; q += 1) if (l[i + q] !== undefined) { s += l[i + q]; n += 1; } return s / n; });
const median = (l) => [...l].sort((a, b) => a - b)[l.length >> 1], sampled = (f, n = N) => Array.from({ length: n + 1 }, (_, i) => f(i / n)), close = (f) => sampled((t) => f(clamp(t, 0.008, 0.99)), 400); // close：幅が急に変わる所（すそ）も、混ぜずに測る

// ---------- 影 ----------
const maskOf = ({ width: W, height: H, data }) => { const m = new Uint8Array(W * H); for (let i = 0; i < m.length; i += 1) m[i] = data[i * 4 + 3] >= 128 ? 1 : 0; return { W, H, m }; };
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
function measureBody(M) {
  const { W, H, m } = M, on = (x, y) => x >= 0 && y >= 0 && x < W && y < H && m[Math.floor(y) * W + Math.floor(x)], rows = Array.from({ length: H }, (_, y) => runsOf(M, y)); let cx = W / 2;
  { const low = rows.slice(Math.floor(H * 0.55), Math.floor(H * 0.9)).map((r) => r.reduce((b, s) => (!b || Math.abs((s[0] + s[1]) / 2 - W / 2) < Math.abs((b[0] + b[1]) / 2 - W / 2) ? s : b), null)).filter(Boolean).map((s) => (s[0] + s[1]) / 2); if (low.length) { const c = median(low); if (Math.abs(c - W / 2) < W * 0.08) cx = c; } }
  // 腕の傾き：外側の列で、いちばん長くつながっている所のまん中をたどる
  const reach = Math.min(cx, W - cx), line = [1, -1].map((s) => { const pts = []; for (let k = 0.62; k <= 0.93; k += 0.02) { const x = Math.floor(cx + s * reach * k); let best = [0, 0], a = -1; for (let y = 0; y <= H; y += 1) { const o = y < H && m[y * W + x]; if (o && a < 0) a = y; if (!o && a >= 0) { if (y - a > best[1] - best[0]) best = [a, y]; a = -1; } } if (best[1]) pts.push([reach * k, (best[0] + best[1]) / 2]); } if (pts.length < 4) return null; const mx = pts.reduce((t, p) => t + p[0], 0) / pts.length, my = pts.reduce((t, p) => t + p[1], 0) / pts.length, sl = pts.reduce((t, p) => t + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((t, p) => t + (p[0] - mx) ** 2, 0); return { sl, y0: my - sl * mx }; });
  const L = line.filter(Boolean); if (!L.length) throw new ShapeError('形がうまく読み取れませんでした。服だけがはっきり写った画像を選んでください。'); let sl = L.reduce((t, l) => t + l.sl, 0) / L.length, y0 = L.reduce((t, l) => t + l.y0, 0) / L.length; if (Math.abs(sl) < 0.25) { y0 += sl * reach * 0.78; sl = 0; }
  // 胴：まん中とつながっている所。前の開いた服のすき間はつなぐ
  const half = rows.map((r) => { if (!r.length) return null; let l = null, e = null; for (const [a, b] of r) if (a - cx < W * 0.09 && cx - b < W * 0.09) { l = l === null ? a : Math.min(l, a); e = e === null ? b : Math.max(e, b); } return l === null ? null : [cx - l, e - cx]; });
  let hem = H - 1; while (hem > 0 && !half[hem]) hem -= 1; const wide = half.map((h) => (h ? (h[0] + h[1]) / 2 : 0)), gap = Math.max(2, Math.round(H * 0.035)); let pit = -1; for (let y = hem - gap; y > H * 0.08; y -= 1) if (wide[y] - wide[y + gap] > reach * 0.16 && y < H * 0.85) { pit = y + gap; break; }
  const base = median(wide.slice(Math.floor(hem * 0.5), hem + 1).filter(Boolean).concat(pit > 0 ? wide.slice(pit, Math.min(hem, pit + gap * 3)) : [])), arms = pit > 0 && reach > base * 1.2; if (!arms) pit = Math.round(hem * 0.3);
  const chest = median(wide.slice(pit, Math.max(pit + 1, Math.min(hem, pit + gap * 2)))) || base, dir = [Math.cos(Math.atan(sl)), Math.sin(Math.atan(sl))], axis = arms ? clamp(y0 + sl * chest, H * 0.02, pit) : hem * 0.12;
  const long = (s) => { let t = 0; for (let k = 0; k < W; k += 1) if (on(cx + s * (chest + dir[0] * k), axis + dir[1] * k)) t = k; return t; }, len = arms ? [long(1), long(-1)] : [0, 0];
  const across = (s, l) => { const O = [cx + s * chest, axis], raw = sampled((t) => { const q = l * clamp(t, 0, 0.995), p = [O[0] + s * dir[0] * q, O[1] + dir[1] * q], go = (g) => { let n = 0, miss = 0; while (n < H && miss < 4) { if (on(p[0] - s * dir[1] * g * n, p[1] + dir[0] * g * n)) miss = 0; else miss += 1; n += 1; } return Math.max(0, n - miss); }; const u = go(-1), d = go(1), lim = l * 0.6; return [Math.min(u, lim), Math.min(d, lim)]; }); const cut = Math.ceil(N * 0.14); for (let i = 0; i < cut; i += 1) raw[i] = raw[cut]; return { c: raw.map(([u, d]) => (d - u) / 2), r: raw.map(([u, d]) => Math.max(1, (d + u) / 2)) }; };
  const A = arms ? [across(1, len[0]), across(-1, len[1])] : null, rad = A && A[0].r.map((r, i) => (r + A[1].r[i]) / 2), tip = (g) => A.map((a) => { const w = (t) => at(a.r, t) + g * at(a.c, t); return w(0.985) / Math.max(w(0.8), w(0.86), w(0.92)); }), hand = !!rad && [0, 1].every((i) => tip(1)[i] < 0.78 && tip(-1)[i] < 0.78); // 手：先が、上下とも丸く細くなる
  const side = (k) => smooth(close((v) => { const y = Math.round(mix(axis, hem, v)); let q = Math.max(y, pit); while (!half[q] && q < hem) q += 1; return half[q]?.[k] || base; }), 3);
  return { cx, axis, hem, pit, chest, reach: chest + (len[0] + len[1]) / 2, len, dir, sl, arms, A, rad, hand, left: side(0), right: side(1), W, H };
}
// 横から見た、高さごとの [前後のまん中, 厚みの半分]（まん中からのずれ。ピクセル）
function measureSide(M) { const H = M.H, rows = Array.from({ length: H }, (_, y) => { const r = runsOf(M, y); return r.length ? [(r[0][0] + r.at(-1)[1]) / 2 - M.W / 2, (r.at(-1)[1] - r[0][0]) / 2] : null; }), full = close((v) => { let y = Math.round(v * (H - 1)); while (!rows[y] && y > 0) y -= 1; return rows[y] || [0, 1]; }); return { c: full.map((r) => r[0]), r: full.map((r) => r[1]), W: M.W, H }; }

function refitBody(T, views) {
  const { positions: P0, index: I, own, parts, bare } = T, P = Float32Array.from(P0), n = P.length / 3, box = parts.map(() => [9, 9, -9, -9, 0, 0]); for (let v = 0; v < n; v += 1) { const b = box[own[v]], x = P[v * 3]; b[4] += P[v * 3 + 1]; b[5] += 1; b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], Math.abs(x)); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], Math.abs(x)); }
  const arm = box.map((b) => b[0] * b[2] > 0 && b[3] > 1.75 && b[1] > 0.3 && b[4] / b[5] > 7.7), glove = box.map((b, i) => arm[i] && b[1] > 3.95), skin = box.map((b, i) => !!bare && arm[i] && b[3] > bare), pic = measureBody(maskOf(views.front));
  const seen = (f) => { const k = own[I[f * 3]]; return !(arm[k] && !pic.hand && (glove[k] || skin[k])); }, tpl = measureBody(shadow(P0, I, 0, seen));
  const M = shadow(P0, I, 0, seen), cmY = (px) => M.y1 - px / PX, hemT = cmY(tpl.hem + 1), axT = 8.56, free = !!bare && !pic.hand, chestT = tpl.chest / PX, endT = tpl.reach / PX;
  const byChest = chestT / pic.chest, byArm = pic.arms ? endT / pic.reach : byChest, s = free ? byChest : Math.sqrt(byChest * byArm), kx = smooth(sampled((v) => clamp(((at(pic.left, v) + at(pic.right, v)) * s * PX) / (at(tpl.left, v) + at(tpl.right, v)), 0.75, 1.55)), 5), raw = [];
  const kr = pic.arms ? smooth(pic.rad.map((r, i) => { const k = (r * s * PX) / tpl.rad[i]; raw.push(Math.abs(Math.log(k))); return clamp(k, 0.75, 1.6); }), 7) : null;
  // 丈：腕の線から すそ まで
  const lenP = (pic.hem - pic.axis) * s, hemN = clamp(axT - clamp(lenP, (axT - hemT) * 0.72, (axT - hemT) * 1.4), 3, 6.1), Q = (7.6 - hemN) / (7.6 - hemT); raw.push(Math.abs(Math.log(lenP / (axT - hemT))) * 20);
  // 半そで：そでの長さも変える（下に腕の形があるので、すき間はできない）
  const endN = free && pic.arms ? clamp(pic.reach * s, 2.1, 3.5) : 0, stretch = endN ? (endN - 0.95) / (endT - 0.95) : 1;
  const S = views.left || views.right, sp = S && measureSide(maskOf(S)), st = S && measureSide(shadow(P0, I, 2, (f) => !arm[own[I[f * 3]]])), topT = M.y1, vS = (y) => (topT - y) / (topT - hemT), kz = sampled((v) => { const y = mix(axT, hemT, v); return S ? clamp((at(sp.r, vS(y)) * s * PX) / at(st.r, vS(y)), 0.8, 1.4) : 1 + (at(kx, v) - 1) * 0.6; });
  const uv = new Float32Array(n * 2), side = null, plain = new Uint8Array(n), cls = new Uint8Array(n), tc = tpl.cx / PX + M.x0;
  for (let v = 0; v < n; v += 1) {
    const k = own[v]; let [x, y, z] = P.subarray(v * 3, v * 3 + 3); const sg = x < 0 ? 1 : 0, a = Math.abs(x), e = (axT - y) / (axT - hemT);
    if (arm[k]) {
      const t = (a - chestT) / (endT - chestT), G = pic.A?.[sg], F = tpl.A[sg], hid = (glove[k] || skin[k]) && !pic.hand; cls[v] = glove[k] ? 2 : 1; plain[v] = hid || !G ? 1 : 0;
      if (G) { const l = pic.len[sg] * Math.max(-0.25, Math.min(0.97, t)), q = clamp(((M.y1 - y) * PX - tpl.axis - at(F.c, t)) / at(F.r, t), -1, 1) * 0.96, o = at(G.c, t) + q * at(G.r, t), d = sg ? -1 : 1; uv[v * 2] = (pic.cx + d * (pic.chest + pic.dir[0] * l) - d * pic.dir[1] * o) / pic.W; uv[v * 2 + 1] = (pic.axis + pic.dir[1] * l + pic.dir[0] * o) / pic.H; }
      if (kr && !glove[k] && !(skin[k] && free)) { const g = mix(1, at(kr, t), soft(a, 0.9, 1.5) * (pic.hand ? 1 - soft(a, 4.1, 4.4) : 1)); y = axT + (y - axT) * g; z = -0.2 + (z + 0.2) * g; }
      if (endN && !skin[k]) x = Math.sign(x) * (a > 0.95 ? 0.95 + (a - 0.95) * stretch : a);
    } else {
      const hT = Math.max(0.2, at(x < tc ? tpl.left : tpl.right, e) / PX), hP = at(x < tc ? pic.left : pic.right, e), q = clamp((x - tc) / hT, -1, 1) * 0.97; uv[v * 2] = (pic.cx + q * hP) / pic.W; uv[v * 2 + 1] = (e > 0 ? mix(pic.axis, pic.hem, clamp(e, 0, 1) * 0.985) : pic.axis * (1 - clamp((y - axT) / (9.5 - axT), 0, 0.96))) / pic.H;
      const up = 1 - soft(y, 8.35, 9.15), gx = mix(1, at(kx, e), up), gz = mix(1, at(kz, e), up); x *= gx; z = -0.02 + (z + 0.02) * gz; if (y < 7.6) y = 7.6 - (7.6 - y) * Q;
    }
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
  }
  // 直せる範囲をこえている所（利用者に、理由として見せる）
  const why = [], long = lenP / (axT - hemT), sleeve = pic.arms ? byArm / byChest : 9; if (long > 1.75 || long < 0.55) why.push('丈'); if (!pic.arms) why.push('そで'); else if (free ? pic.reach * s > 3.9 : sleeve > 1.45) why.push('そでの長さ'); if (raw.reduce((t, r) => t + r, 0) / raw.length > 0.5) why.push('そでの太さ');
  return { P, uv, side, plain, cls, why, info: { sleeve, long, far: raw.reduce((t, r) => t + r, 0) / raw.length, hand: pic.hand, arms: pic.arms, tilt: pic.sl, s, Q, stretch, kx: [kx[0], kx[40], kx[80]], kr: kr && [kr[10], kr[40], kr[75]] } };
}

// ---------- 足を測る ----------
function measureLeg(M) {
  const { W, H } = M, rows = Array.from({ length: H }, (_, y) => runsOf(M, y)), cx = median(rows.filter((r) => r.length).map((r) => (r[0][0] + r.at(-1)[1]) / 2)), out = rows.map((r) => (r.length ? [cx - r[0][0], r.at(-1)[1] - cx] : [0, 0])), wide = out.map((o) => (o[0] + o[1]) / 2), waist = median(wide.slice(Math.floor(H * 0.02), Math.ceil(H * 0.07) + 1));
  const legs = rows.map((r) => { const l = r.filter((s) => (s[0] + s[1]) / 2 < cx), e = r.filter((s) => (s[0] + s[1]) / 2 >= cx); return l.length && e.length && e[0][0] > l.at(-1)[1] && l.at(-1)[1] < cx + W * 0.06 && e[0][0] > cx - W * 0.06 ? [[l[0][0], l.at(-1)[1]], [e[0][0], e.at(-1)[1]]] : null; });
  let crotch = -1, ok = 0; for (let y = H - 1; y > H * 0.2; y -= 1) { ok += legs[y] ? 1 : 0; if (legs[y] && ok / (H - y) > 0.85) crotch = y; } if (crotch > H * 0.93) crotch = -1;
  // すそ：そこから下が、ずっと細くなる所
  const g = Math.max(2, Math.round(H * 0.02)); let hem = -1, drop = 0; for (let y = Math.floor(H * 0.2); y < H * 0.93; y += 1) { let next = 0; for (let q = y + g; q < Math.min(H, y + g + H * 0.14); q += 1) next = Math.max(next, wide[q]); const d = (wide[y] - next) / wide[y]; if (d > drop + 0.004) { drop = d; hem = y; } } if (drop < 0.09) hem = -1; if (hem > 0) { while (hem < H - 1 && wide[hem + 1] > wide[hem] * 0.97) hem += 1; }
  const leg = (s) => close((t) => { const y = Math.min(H - 1, Math.round(t * (H - 1))), l = legs[y] || (crotch > 0 && y > crotch ? legs[y + 1] || legs[y - 1] : null); const [a, b] = l ? l[s] : s ? [cx, cx + out[y][1]] : [cx - out[y][0], cx]; return [(a + b) / 2 - cx, Math.max(1, (b - a) / 2)]; }), cols = (l) => [0, 1].map((i) => l.map((q) => q[i])); // 左右の脚の [まん中, 太さ]
  return { cx, W, H, waist, wide, crotch, hem, left: close((t) => out[Math.min(H - 1, Math.round(t * (H - 1)))][0]), right: close((t) => out[Math.min(H - 1, Math.round(t * (H - 1)))][1]), legs: [cols(leg(0)), cols(leg(1))] };
}
function refitLeg(T, views, base) {
  const { positions: P0, index: I, own, parts } = T, P = Float32Array.from(P0), n = P.length / 3, box = parts.map(() => [9, -9, 9, -9]); for (let v = 0; v < n; v += 1) { const b = box[own[v]]; b[0] = Math.min(b[0], P[v * 3]); b[1] = Math.max(b[1], P[v * 3]); b[2] = Math.min(b[2], P[v * 3 + 1]); b[3] = Math.max(b[3], P[v * 3 + 1]); }
  const limb = box.map((b) => b[0] * b[1] > 0 && b[2] < 3.4 && (Math.abs((b[0] + b[1]) / 2) < 1.3 || b[3] < 2.4)), trouser = parts.map((p) => p.w === weights.pants), pic = measureLeg(maskOf(views.front)), skirt = /skirt$/.test(base), onlySkirt = skirt && pic.crotch < 0 && pic.hem < 0, use = (f) => !(onlySkirt && limb[own[I[f * 3]]]);
  const M = shadow(P0, I, 0, use), tpl = measureLeg(M), top = M.y1, bot = top - M.H / PX, layered = tpl.hem > 0 || onlySkirt, hemPxT = onlySkirt ? tpl.H - 1 : tpl.hem, hemT = top - hemPxT / PX, both = layered && (pic.hem > 0 || onlySkirt), hemPxP = onlySkirt ? pic.H - 1 : pic.hem, sw = tpl.waist / PX / pic.waist, sy = onlySkirt ? sw : (top - bot) / pic.H;
  const legsTop = Math.min(9, ...box.filter((b, i) => limb[i] && b[3] > 2.2).map((b) => b[3])), pivot = skirt ? 6.2 : T.fork, want = top - hemPxP * sy, hemN = both ? clamp(want, Math.max(0.35, hemT - (pivot - hemT) * 0.5), Math.min(legsTop - 0.35, hemT + (pivot - hemT) * 0.4)) : hemT, Q = (pivot - hemN) / (pivot - hemT), raw = both ? [Math.abs(Math.log((top - Math.min(want, top - 0.3)) / (top - hemT))) * 20] : [];
  // 選んだ形の高さ（0＝上、1＝下）→ 画像の高さ
  const hT = hemPxT / (tpl.H - 1), hP = hemPxP / (pic.H - 1), turnT = !skirt && tpl.crotch > 0 && pic.crotch > 0 ? [tpl.crotch / tpl.H, pic.crotch / pic.H] : null, marks = [[0, 0], ...(turnT ? [turnT] : []), ...(both && !onlySkirt && (!turnT || (hT > turnT[0] && hP > turnT[1])) ? [[hT, hP]] : []), [1, 1]], toPic = (t) => { t = clamp(t, 0, 1); for (let i = 1; i < marks.length; i += 1) if (t <= marks[i][0]) return mix(marks[i - 1][1], marks[i][1], (t - marks[i - 1][0]) / (marks[i][0] - marks[i - 1][0] || 1)); return 1; };
  const outT = (t) => (at(tpl.left, t) + at(tpl.right, t)) / 2, outP = (t) => (at(pic.left, t) + at(pic.right, t)) / 2, legOf = (m, t) => (at(m.legs[0][1], t) + at(m.legs[1][1], t)) / 2, ratio = (a, b, lo, hi) => { const k = (a * sw * PX) / b; raw.push(Math.abs(Math.log(k))); return clamp(k, lo, hi); };
  const last = both ? hT : 1, kx = smooth(sampled((t) => ratio(outP(toPic(Math.min(t, last * 0.98))), outT(Math.min(t, last * 0.98)), 0.72, 1.6)), 3), bare = !(onlySkirt || (skirt && pic.crotch < 0)), kl = bare ? smooth(sampled((t) => ratio(legOf(pic, toPic(t)), legOf(tpl, t), 0.75, 1.5)), 4) : sampled(() => 1);
  const S = views.left || views.right, sp = S && measureSide(maskOf(S)), Ms = S && shadow(P0, I, 2, use), st = S && measureSide(Ms), toward = views.left ? 1 : -1, kz = sampled((t) => { if (!S) return 1 + (at(kx, t) - 1) * 0.6; const q = Math.min(t, 0.86); return clamp((at(sp.r, toPic(q)) * sw * PX) / at(st.r, q), 0.78, 1.45); });
  const uv = new Float32Array(n * 2), side = S && new Float32Array(n * 2), plain = new Uint8Array(n), cls = new Uint8Array(n), tc = tpl.cx / PX + M.x0;
  for (let v = 0; v < n; v += 1) {
    const k = own[v]; let [x, y, z] = P.subarray(v * 3, v * 3 + 3); // くつは、絵でも足もとの所だけから色を取る
    const t = (top - y) / (top - bot), sg = x < 0 ? 0 : 1, sgn = sg ? 1 : -1, low = limb[k] ? 1 : trouser[k] ? 1 - soft(y, T.fork - 0.15, T.fork + 0.5) : 0, foot = limb[k] && box[k][3] < 1.6; cls[v] = foot ? 2 : limb[k] ? 1 : trouser[k] ? 3 : 0;
    const tt = limb[k] && both ? Math.max(t, hT + 0.03) : t, r = foot ? 1 - (1 - toPic(tt)) * 0.6 : toPic(tt), lt = tpl.legs[sg], lp = pic.legs[sg], one = (l, i, u) => at(l[i], u);
    const qLeg = clamp(((x - tc) * PX - one(lt, 0, tt)) / one(lt, 1, tt), -1, 1) * 0.96, uLeg = pic.cx + one(lp, 0, r) + qLeg * one(lp, 1, r), hw = Math.max(0.2, at(x < tc ? tpl.left : tpl.right, t) / PX), uAll = pic.cx + clamp((x - tc) / hw, -1, 1) * 0.97 * at(x < tc ? pic.left : pic.right, r);
    uv[v * 2] = (low > 0.5 ? uLeg : uAll) / pic.W; uv[v * 2 + 1] = clamp(r, 0.006, 0.994); plain[v] = limb[k] && !bare ? 1 : 0;
    if (S) { const zc = Ms.x0 + (st.W / 2 + at(st.c, t)) / PX, q = clamp((z - zc) / (at(st.r, t) / PX), -1, 1) * 0.96; side[v * 2] = 0.5 + (at(sp.c, r) + q * at(sp.r, r) * toward) / sp.W; side[v * 2 + 1] = uv[v * 2 + 1]; }
    const g = at(kl, t), gx = at(kx, t), gz = at(kz, t), c = T.legX(y) * sgn, foot1 = foot ? clamp(g, 0.88, 1.2) : g, xl = c + (x - c) * foot1, xa = x * gx; let nx = mix(xa, xl, low); if (low > 0.5 && x * sgn > 0.02) nx = sgn * Math.max(0.02, nx * sgn);
    const zl = limb[k] ? (foot ? z : -0.1 + (z + 0.1) * mix(1, g, 0.8)) : z * mix(1, gz, soft(t, 0, 0.12)); x = mix(x, nx, limb[k] ? 1 : soft(t, 0, 0.06)); z = zl; if (!limb[k] && both && y < pivot) y = pivot - (pivot - y) * Q;
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
  }
  const why = []; if (skirt ? pic.crotch > 0 && pic.hem < 0 : pic.crotch < 0) why.push('スカートとズボンのちがい'); else if (tpl.hem > 0 && pic.hem < 0) why.push('丈'); else if (both) { const k = (top - want) / (top - hemT); if (k > 1.9 || k < 0.45) why.push('丈'); } if (raw.reduce((t, r) => t + r, 0) / raw.length > 0.45) why.push('太さ');
  return { P, uv, side, plain, cls, why, info: { far: raw.reduce((t, r) => t + r, 0) / raw.length, crotch: pic.crotch / pic.H, hem: pic.hem / pic.H, tHem: tpl.hem / tpl.H, tCrotch: tpl.crotch / tpl.H, onlySkirt, sw, sy, Q, kx: [kx[8], kx[40]], kl: [kl[50], kl[70]] } };
}

// ---------- 絵を写す ----------
const mostColor = ({ data: D }) => { const n = new Map(); for (let i = 0; i < D.length; i += 32) { if (D[i + 3] < 200) continue; const k = (D[i] >> 5) * 64 + (D[i + 1] >> 5) * 8 + (D[i + 2] >> 5), v = n.get(k) || [0, 0, 0, 0]; v[0] += 1; for (let q = 0; q < 3; q += 1) v[q + 1] += D[i + q]; n.set(k, v); } const v = [...n.values()].sort((a, b) => b[0] - a[0])[0] || [1, 228, 231, 238]; return v.slice(1).map((x) => x / v[0]); };
function paint(P, I, uvs, normals, R, views, front = 1) {
  const clear = (t) => t && bleed(t, Math.max(2, Math.round(t.height / 150)), 2000, true), A = clear(views.front), B = clear(views.back), L = R.side && clear(views.left || views.right), image = new Uint8ClampedArray(SIZE * SIZE * 4), done = new Uint8Array(SIZE * SIZE), solid = mostColor(views.front).map((c) => c * 0.88 + 6);
  for (const grow of [0, 1]) for (let k = 0; k < I.length; k += 3) {
    const V = [0, 1, 2].map((e) => I[k + e]), t = [0, 1, 2].map((e) => [uvs[k * 2 + e * 2] * SIZE, (1 - uvs[k * 2 + e * 2 + 1]) * SIZE]), flat = V.every((v) => R.plain[v]), sx = Math.sign(P[V[0] * 3] + P[V[1] * 3] + P[V[2] * 3]);
    raster(t, SIZE, SIZE, (x, y, a, b, e) => {
      const o = y * SIZE + x; if (done[o]) return; done[o] = 1; if (flat) return image.set([...solid, 255], o * 4); const m3 = (f) => a * f(0) + b * f(1) + e * f(2), nx = m3((q) => normals[(k + q) * 3]), nz = m3((q) => normals[(k + q) * 3 + 2]) * front, l = Math.hypot(nx, m3((q) => normals[(k + q) * 3 + 1]), nz) || 1, u = clamp(m3((q) => R.uv[V[q] * 2]), 0, 1), v = clamp(m3((q) => R.uv[V[q] * 2 + 1]), 0, 1);
      const w = [Math.max(0, nz / l), Math.max(0, -nz / l), L && (nx / l) * sx > 0 ? (Math.abs(nx) / l) * 0.9 : 0].map((g) => g ** 8), n = w[0] + w[1] + w[2], c = [0, 0, 0], add = (p, g) => { for (let q = 0; q < 3; q += 1) c[q] += p[q] * g; }; if (n < 1e-9) add(pixel(A, u, v), 1); else { if (w[0]) add(pixel(A, u, v), w[0] / n); if (w[1]) add(B ? pixel(B, 1 - u, v) : pixel(A, u, v), w[1] / n); if (w[2]) add(pixel(L, clamp(m3((q) => R.side[V[q] * 2]), 0, 1), v), w[2] / n); }
      image.set([c[0], c[1], c[2], 255], o * 4);
    }, grow);
  }
  spread(image, done); return image;
}

// 返り値の mesh は、腕を横に広げた姿勢のまま（rest）。画面側で立ち姿に直す
export function refitWear(base, views, say = () => {}) {
  say('shape'); const T = restWear(base), W = views.front.width / views.front.height; if (W > 5 || W < 0.15) throw new ShapeError('形がうまく読み取れませんでした。服だけがはっきり写った画像を選んでください。');
  const R = T.slot === 'body' ? refitBody(T, views) : refitLeg(T, views, base);
  const { P } = R, bi = [], bw = []; if (T.lean) { bi.push(...T.bi); bw.push(...T.bw); } else T.own.forEach((k, v) => { for (const [i, g] of T.parts[k].w([P[v * 3], P[v * 3 + 1], P[v * 3 + 2]])) { bi.push(i); bw.push(g); } });
  say('uv'); const { uvs } = unwrap(P, T.index), index = Uint32Array.from(T.index), normals = cornerNormals(P, index); say('paint');
  return { mesh: { positions: P, index, normals, uvs, bi: Uint8Array.from(bi), bw: Float32Array.from(bw), cls: R.cls, bare: R.plain }, image: paint(P, index, uvs, normals, R, views), notes: [], rest: true, why: R.why, info: R.info };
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
  return stand({ positions: P, index: mesh.index, bi: mesh.bi, bw: mesh.bw, cls: mesh.cls, bare: mesh.bare }, mesh.uvs);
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
