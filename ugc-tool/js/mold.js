// ブロックごとに、形と絵を別々に直す計算
// 元の形は変えず、数字だけを覚える。頂点の並びも三角形の番号も変わらないので、貼った画像の場所もずれない
//   mold = { cut: [上の境目, 下の境目]（省略すると自動）, shape: { '高さ|向き': {…} }, pic: { '高さ|向き': {…} } }
//   高さ：all / a（上）/ b（中）/ c（下）　向き：all / front / left / right / back / top / bottom（views.js と同じ意味）
//   shape　向きが all → w 幅・t 厚み・l 長さ（倍）　それ以外 → o 出す・b ふくらみ（cm）
//   pic　　z 大きさ（倍）・x 左右・y 上下（cm）・r 角度（度）・fit 1なら形に合わせてのばす
import { moveArea, areaMoved, pinOf } from './area.js';
export const ZONES = ['a', 'b', 'c'], DIRS = ['front', 'left', 'right', 'back', 'top', 'bottom'];
const POLE = ['武器の部分', '柄', '持つ部分'], NAMES = { btrident: POLE, bdrape: POLE, blance: POLE, bhammer: ['武器の部分', '柄', '持つ部分'], bstaff: ['武器の部分', '柄', '持つ部分'], bsword: ['武器の部分', '鍔', '持つ部分'], bdagger: ['武器の部分', '鍔', '持つ部分'], bbow: ['上の部分', '持つ部分', '下の部分'] };
// どの作りとして直すか。画像から作った形は元の基本の形、それ以外の武器は種類で決める
export const kindOf = (it) => (it.shape && !it.shape.own ? (NAMES[it.shape.base] ? it.shape.base : '') : it.kind || { Sword: 'bsword', Dagger: 'bdagger', Staff: 'bstaff' }[it.weapon] || '');
export const canMold = (it) => !!it && (it.shape && !it.shape.own ? !!it.shape.made && !!NAMES[it.shape.base] : !!kindOf(it));
export const zoneNames = (base) => NAMES[base] || ['上', '中', '下'];
export const START = { w: 1, t: 1, l: 1, o: 0, b: 0, z: 1, x: 0, y: 0, r: 0, fit: 0 };
// 上と下は、動かして意味のある所だけ
export const canPick = (zone, dir) => (dir === 'top' ? zone === 'all' || zone === 'a' : dir === 'bottom' ? zone !== 'b' : true);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), smooth = (t) => { const s = clamp(t, 0, 1); return s * s * (3 - 2 * s); };
export const changed = (part) => !!part && Object.values(part).some((o) => Object.entries(o).some(([k, v]) => v !== START[k]));
export const shaped = (m) => changed(m?.shape) || !!m?.areas?.some(areaMoved); // 形が、元から変わっているか
export const isMold = (m) => changed(m?.shape) || changed(m?.pic);

const M = 96, tables = new WeakMap();
// 高さごとの、前後左右の広がり
function table(mesh) {
  if (tables.has(mesh.positions)) return tables.get(mesh.positions);
  const { positions: P, index: I } = mesh; let lo = 9e9, hi = -9e9; for (let i = 1; i < P.length; i += 3) { lo = Math.min(lo, P[i]); hi = Math.max(hi, P[i]); }
  const rows = Array.from({ length: M }, () => [9e9, -9e9, 9e9, -9e9]), at = (y) => ((y - lo) / (hi - lo)) * (M - 1);
  for (let f = 0; f < I.length; f += 3) for (let e = 0; e < 3; e += 1) {
    const a = I[f + e] * 3, b = I[f + ((e + 1) % 3)] * 3, ya = at(P[a + 1]), yb = at(P[b + 1]), put = (r, t) => { const x = P[a] + (P[b] - P[a]) * t, z = P[a + 2] + (P[b + 2] - P[a + 2]) * t, q = rows[r]; q[0] = Math.min(q[0], x); q[1] = Math.max(q[1], x); q[2] = Math.min(q[2], z); q[3] = Math.max(q[3], z); };
    put(Math.round(ya), 0); for (let r = Math.ceil(Math.min(ya, yb)); r <= Math.floor(Math.max(ya, yb)); r += 1) if (ya !== yb) put(r, (r - ya) / (yb - ya));
  }
  for (let r = 0; r < M; r += 1) if (rows[r][0] > 1e9) rows[r] = [...(rows[r - 1] || rows.find((q) => q[0] < 1e9))];
  const t = { lo, hi, rows, at }; tables.set(mesh.positions, t); return t;
}
// 高さの境目を、形から自動で決める
export function autoCut(mesh, base) {
  const { lo, hi, rows } = table(mesh), long = hi - lo, band = long * 0.03, wide = rows.map((r) => r[3] - r[2]), yOf = (r) => lo + (r / (M - 1)) * long, round = (v) => Number(v.toFixed(2));
  if (base === 'bbow') return [round(Math.min(hi * 0.5, 1)), round(Math.max(lo * 0.5, -1))];
  const sword = base === 'bsword' || base === 'bdagger', end = sword ? Math.round(M * 0.5) : M, from = sword ? 0 : Math.round(M * 0.35); let top = from; for (let r = from; r < end; r += 1) if (wide[r] > wide[top]) top = r;
  const near = sword ? 0.6 : 0.45; let a = top, b = top; while (a > 0 && wide[a - 1] > wide[top] * near) a -= 1; while (b < M - 1 && wide[b + 1] > wide[top] * near) b += 1;
  if (sword) { const up = b < M * 0.7 ? yOf(b) + band : yOf(top) + long * 0.05; return [round(up), round(Math.max(yOf(a) - band, lo + long * 0.04))]; }
  const c1 = Math.max(yOf(a) - band, lo + long * 0.2); return [round(c1), round(clamp(long * 0.09, lo + long * 0.05, c1 - long * 0.08))];
}

// 数字から、動かす計算を用意する
export function molder(mesh, base, mold = {}) {
  const T = table(mesh), { lo, hi, rows } = T, long = hi - lo, [c1, c2] = mold.cut || autoCut(mesh, base), band = long * 0.03, range = { a: [c1, hi], b: [c2, c1], c: [lo, c2] };
  const get = (part, z, d, k) => mold[part]?.[`${z}|${d}`]?.[k] ?? START[k], mul = (part, z, d, k) => get(part, 'all', d, k) * get(part, z, d, k), add = (part, z, d, k) => get(part, 'all', d, k) + get(part, z, d, k);
  const row = (y) => { const t = clamp(T.at(y), 0, M - 1), i = Math.floor(t), j = Math.min(M - 1, i + 1), f = t - i, v = [0, 1, 2, 3].map((k) => rows[i][k] * (1 - f) + rows[j][k] * f); return { x: (v[0] + v[1]) / 2, hx: Math.max(0.03, (v[1] - v[0]) / 2), z: (v[2] + v[3]) / 2, hz: Math.max(0.03, (v[3] - v[2]) / 2) }; };
  // 太い所と細い所の境目（頭と柄など）では、中を通る芯を細い側に入れる。頭だけ広げても、柄は太らない
  const necks = [c1, c2].map((c) => { const u = row(c + band * 2), d = row(c - band * 2), side = u.hz < d.hz * 0.6 ? 1 : d.hz < u.hz * 0.6 ? -1 : 0; return side && { side, r: side > 0 ? u : d }; });
  const lean = (n, [x, , z]) => (n ? n.side * 2.2 * band * (1 - smooth((Math.max(Math.abs(x - n.r.x) / n.r.hx, Math.abs(z - n.r.z) / n.r.hz) - 1.15) / 0.5)) : 0);
  const weigh = (p) => { const a = smooth((p[1] + lean(necks[0], p) - c1) / band / 2 + 0.5), c = 1 - smooth((p[1] + lean(necks[1], p) - c2) / band / 2 + 0.5), s = Math.max(1, a + c); return [a / s, Math.max(0, 1 - a - c), c / s]; };
  const flat = (y) => { const a = smooth((y - c1) / band / 2 + 0.5), c = 1 - smooth((y - c2) / band / 2 + 0.5); return [a, Math.max(0, 1 - a - c), c]; }; // 長さは、高さだけで決める
  // 絵は、境目でくっきり分ける（頭の絵の色が、柄に付かないように）
  const p1 = c1 + (necks[0]?.side === -1 ? band : 0), thin = band * 0.2, sharp = (y) => { const a = smooth((y - p1) / thin / 2 + 0.5), c = 1 - smooth((y - c2) / thin / 2 + 0.5); return [a, Math.max(0, 1 - a - c), c]; }, lim = [[p1, hi], [c2, p1], [lo, c2]];
  const part = ZONES.map((z) => {
    const [y0, y1] = range[z]; let x0 = 9e9, x1 = -9e9, z0 = 9e9, z1 = -9e9; rows.forEach((r, i) => { const y = lo + (i / (M - 1)) * long; if (y < y0 || y > y1) return; x0 = Math.min(x0, r[0]); x1 = Math.max(x1, r[1]); z0 = Math.min(z0, r[2]); z1 = Math.max(z1, r[3]); }); if (x0 > 1e9) [x0, x1, z0, z1] = [0, 0, 0, 0];
    return { y0, y1, c: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], w: mul('shape', z, 'all', 'w'), t: mul('shape', z, 'all', 't'), l: mul('shape', z, 'all', 'l'), push: Object.fromEntries(DIRS.slice(0, 4).map((d) => [d, [add('shape', z, d, 'o'), add('shape', z, d, 'b')]])) };
  });
  // 長さ：握る位置（高さ0）を動かさずに、下から上へ足し合わせる
  const K = 240, step = long / K, mid = (i) => lo + (i + 0.5) * step, dens = Array.from({ length: K }, (_, i) => { const w = flat(mid(i)); return part.reduce((s, p, k) => s + w[k] * p.l, 0); });
  const stretch = (y0, y1, len) => { const list = dens.map((_, i) => i).filter((i) => mid(i) > y0 && mid(i) < y1); if (!list.length || !len) return; const e = len / (list.length * step); for (const i of list) dens[i] = Math.max(0.15, dens[i] + e); };
  const [A, B, C] = part, half = (p) => (p.y0 + p.y1) / 2, up = (get('shape', 'all', 'top', 'o') + get('shape', 'a', 'top', 'o')), under = get('shape', 'a', 'bottom', 'o'), foot = get('shape', 'all', 'bottom', 'o') + get('shape', 'c', 'bottom', 'o');
  stretch(half(A), A.y1, up); stretch(A.y0, half(A), under); stretch(Math.max(B.y0, 0), B.y1, -under); stretch(C.y0, Math.min(half(C), -0.01) > C.y0 ? Math.min(half(C), -0.01) : half(C), foot);
  const sum = [0]; dens.forEach((d) => sum.push(sum.at(-1) + d * step)); const S = (y) => { const t = clamp((y - lo) / step, 0, K), i = Math.min(K - 1, Math.floor(t)); return sum[i] + (sum[i + 1] - sum[i]) * (t - i); }, zero = lo < 0 && hi > 0 ? S(0) : S(lo) - lo;
  const domes = [get('shape', 'all', 'top', 'b') + get('shape', 'a', 'top', 'b'), get('shape', 'all', 'bottom', 'b') + get('shape', 'c', 'bottom', 'b')];
  const move = ([x, y, z]) => {
    const w = weigh([x, y, z]), r = row(y), u = clamp((x - r.x) / r.hx, -1, 1), v = clamp((z - r.z) / r.hz, -1, 1); let X = x, Z = z, Y = S(y) - zero;
    part.forEach((p, k) => {
      if (!w[k]) return; X += w[k] * (x - p.c[0]) * (p.t - 1); Z += w[k] * (z - p.c[2]) * (p.w - 1);
      const h = clamp(((y - p.y0) / (p.y1 - p.y0 || 1)) * 2 - 1, -1, 1), hill = 1 - h * h, go = (d, s, side, size) => { const [o, b] = p.push[d], f = Math.max(0, s); return f ? w[k] * f * Math.max(-0.85 * size, o + b * hill * (1 - side * side)) : 0; };
      X += go('front', u, v, r.hx * p.t) - go('back', -u, v, r.hx * p.t); Z += go('left', v, u, r.hz * p.w) - go('right', -v, u, r.hz * p.w);
    });
    if (domes[0]) Y += domes[0] * smooth((y - half(A)) / (A.y1 - half(A) || 1)) * (1 - u * u) * (1 - v * v); if (domes[1]) Y -= domes[1] * smooth((half(C) - y) / (half(C) - C.y0 || 1)) * (1 - u * u) * (1 - v * v);
    return [X, Y, Z];
  };
  // 絵を伸ばさずに貼る：動いたあとの点 q に、元の絵のどこの色を使うか（元の形の座標で返す）
  const homes = part.map((p) => move(p.c)), AX = { front: [[2, -1], [1, 1]], back: [[2, 1], [1, 1]], left: [[0, 1], [1, 1]], right: [[0, -1], [1, 1]], top: [[2, -1], [0, -1]], bottom: [[2, -1], [0, 1]] }; // 絵の右と上が、どの軸のどちら向きか
  const looks = Object.fromEntries(DIRS.map((d) => [d, ZONES.map((z) => { const m = (k) => get('pic', 'all', 'all', k) * get('pic', z, 'all', k) * get('pic', 'all', d, k) * get('pic', z, d, k), a = (k) => get('pic', 'all', 'all', k) + get('pic', z, 'all', k) + get('pic', 'all', d, k) + get('pic', z, d, k), r = (a('r') * Math.PI) / 180; return { z: m('z'), x: a('x'), y: a('y'), cos: Math.cos(r), sin: Math.sin(r), fit: a('fit') > 0 }; })]));
  const look = (p, q, dir) => {
    const w = sharp(p[1]), out = [0, 0, 0], [[ai, as], [bi, bs]] = AX[dir];
    part.forEach((t, k) => {
      if (!w[k]) return; const l = looks[dir][k], e = l.fit ? p.map((v, i) => v - t.c[i]) : q.map((v, i) => v - homes[k][i]), a = (e[ai] * as - l.x) / l.z, b = (e[bi] * bs - l.y) / l.z;
      e[ai] = (a * l.cos + b * l.sin) * as; e[bi] = (-a * l.sin + b * l.cos) * bs; const at = e.map((v, i) => v + t.c[i]); if (!l.fit && Math.abs(at[1] - p[1]) > 1e-6) at[1] = clamp(at[1], lim[k][0] + (k === 0 ? band * 0.4 : 0), lim[k][1] - (k === 1 ? band * 0.4 : 0)); for (let i = 0; i < 3; i += 1) out[i] += w[k] * at[i];
    });
    return out;
  };
  // 選んだブロックに入っている度合い（0〜1）
  const inside = ([x, y, z], zone, dir) => { const w = zone === 'all' ? 1 : weigh([x, y, z])[ZONES.indexOf(zone)]; if (dir === 'all') return w; const r = row(y), p = part[zone === 'c' || (zone === 'all' && dir === 'bottom') ? 2 : zone === 'b' ? 1 : 0], s = dir === 'front' ? (x - r.x) / r.hx : dir === 'back' ? (r.x - x) / r.hx : dir === 'left' ? (z - r.z) / r.hz : dir === 'right' ? (r.z - z) / r.hz : dir === 'top' ? (y - half(p)) / (p.y1 - half(p) || 1) : (half(p) - y) / (half(p) - p.y0 || 1); return w * smooth((s - 0.25) / 0.6); };
  return { move, look, inside, cut: [c1, c2], range };
}
// 変形した頂点
export function moveAll(mesh, base, mold) { const { move } = molder(mesh, base, mold), P = mesh.positions, out = new Array(P.length); for (let i = 0; i < P.length; i += 3) { const q = move([P[i], P[i + 1], P[i + 2]]); out[i] = q[0]; out[i + 1] = q[1]; out[i + 2] = q[2]; } return (mold.areas || []).reduce((now, a) => moveArea(mesh, now, a), out); }
// 囲んだ所を回す軸の、いまの場所
export function pinAt(mesh, base, mold, area) { const list = mold.areas || [], P = moveAll(mesh, base, { ...mold, areas: list.slice(0, list.indexOf(area)) }), p = pinOf(mesh, P, area), k = capSize(moveAll(mesh, base, mold)); return p && p.map((v) => v * k); }
// 公式の上限を超えたら、全体を同じ割合で小さくする
export function capSize(P) { const lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; P.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); }); const s = hi.map((v, i) => v - lo[i]); return Math.min(1, 19.5 / Math.max(...s), 29 / (s[0] + s[1] + s[2])); }
// 押した三角形が、どのブロックか
export function blockAt(mesh, base, mold, f) {
  const { positions: P, index: I } = mesh, v = [0, 1, 2].map((k) => [0, 1, 2].map((e) => P[I[f * 3 + k] * 3 + e])), a = v[1].map((x, i) => x - v[0][i]), b = v[2].map((x, i) => x - v[0][i]), n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], y = (v[0][1] + v[1][1] + v[2][1]) / 3, { cut } = molder(mesh, base, { cut: mold?.cut });
  const zone = y > cut[0] ? 'a' : y > cut[1] ? 'b' : 'c', score = { front: n[0], back: -n[0], left: n[2], right: -n[2], top: n[1], bottom: -n[1] }; return { zone, dir: DIRS.filter((d) => canPick(zone, d)).sort((p, q) => score[q] - score[p])[0] };
}
