// 武器の絵を「持ち手」と「武器の部分」に分ける。分けて作ったあとに、境目の高さ・軸・太さをそろえる（形を組むのは shape.js）
//   高さは、下の端が 0、上の端が 1
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), median = (l) => [...l].sort((a, b) => a - b)[l.length >> 1];
const M = 450; // 高さを区切る数
// 高さごとの、切れ目の並び（下から順に）
function runsOf(img) { const { width: W, height: H, data } = img; return Array.from({ length: M }, (_, i) => { const y = clamp(Math.floor((1 - (i + 0.5) / M) * H), 0, H - 1), out = []; let a = -1; for (let x = 0; x <= W; x += 1) { const on = x < W && data[(y * W + x) * 4 + 3] >= 128; if (on && a < 0) a = x; if (!on && a >= 0) { out.push([a, x]); a = -1; } } return out; }); }
const wide = (l) => (l.length ? l.at(-1)[1] - l[0][0] : 0);
// guess の近くで、上へ向かって急に太くなる所。[場所, はっきりさ]
function step(runs, guess, reach, near = 0.5) {
  const w = runs.map(wide), top = Math.max(...w), at = (a, b) => median(w.slice(clamp(a, 0, M - 1), clamp(b, 1, M))) / top, g = guess * M; let best = [guess, 0], most = 0;
  for (let i = Math.max(8, Math.round(g - reach * M)); i <= Math.min(M - 8, g + reach * M); i += 1) { const rise = Math.log(Math.max(0.02, at(i + 1, i + 7)) / Math.max(0.02, at(i - 9, i - 1))), v = rise - (near * Math.abs(i - g)) / (reach * M); if (v > most) { most = v; best = [i / M, rise]; } }
  if (!most) return best; let o = Math.round(best[0] * M), edge = 0; for (let i = o - 6, m = 0; i <= o + 6; i += 1) { const d = o < 7 ? 0 : (w[i] || 0) - (w[i - 1] || 0); if (d > m) { m = d; edge = i; } } return [(edge || o) / M, best[1]]; // だいたいの所から、いちばん段差の大きい所へ
}
// 境目を探す。guess：選んだ形の境目を、正面の絵に当てはめた高さ。分けられない絵は null
//   返り値 { at 境目, clean ここより上が武器の部分, rod 棒だけが写っている高さ, own 絵ごとの境目 }
export function findCut(views, guess) {
  const F = runsOf(views.front), [at, rise] = step(F, clamp(guess, 0.08, 0.92), 0.25); if (rise < 0.25) return null;
  const own = { front: at }; for (const id of ['left', 'right', 'back']) if (views[id]) { const [a, r] = step(runsOf(views[id]), at, 0.04); own[id] = r > 0.2 ? a : at; }
  // 横にぶら下がった飾り（鎖の宝石など）がある高さは、武器の部分に入れる
  let top = Math.floor(at * M) - 1; const plain = (i) => F[i].length === 1, usual = median(F.slice(0, top).map(wide)); while (top > 0 && !F.slice(Math.max(0, top - 6), top).every((l) => l.length === 1)) top -= 1;
  for (let i = top; i > M * 0.1; i -= 1) if (!plain(i)) top = i - 3; // 途中に飾りがあれば、その下まで
  const rod = top / M, clean = top >= Math.round(at * M) - 2 ? at : rod; if (clean < 0.08 || clean < at * 0.45 || wide(F[top]) > usual * 2.5) return null; return { at, clean, rod, own };
}
// 絵を縦に伸び縮みさせて、境目の高さを正面の絵にそろえる
export function evenUp(img, from, to) {
  if (Math.abs(from - to) < 0.003) return img; const { width: W, height: H, data } = img, out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < H; y += 1) { const v = 1 - (y + 0.5) / H, s = v < to ? (v / to) * from : from + ((v - to) / (1 - to)) * (1 - from), q = clamp(Math.floor((1 - s) * H), 0, H - 1); out.set(data.subarray(q * W * 4, (q + 1) * W * 4), y * W * 4); }
  return { width: W, height: H, data: out };
}
// 境目より上（下）だけを残した絵。色を読むときに、となりの部分の色が混ざらないようにする
export function keepPart(img, cut, below) { if (!img) return img; const { width: W, height: H } = img, data = new Uint8ClampedArray(img.data), y = clamp(Math.round((1 - cut) * H), 0, H); below ? data.fill(0, 0, y * W * 4) : data.fill(0, y * W * 4); return { width: W, height: H, data }; }

// 持ち手を、丸い棒として作る。正面の絵の幅と、側面の絵の厚みに、高さごとに合わせる
//   zAt・xAt：絵の横の場所 → 左右・前後の位置　yAt：高さ → 上下の位置　kind：高さ → 断面の角ばり（2＝丸、1＝ひし形）　top：どこまで作るか　over：武器の部分へ差しこむ高さ
export function makeRod(front, sides, { zAt, yAt, kind, top, over, most }) {
  const F = runsOf(front), S = sides.map(({ img, xAt }) => ({ r: runsOf(img), xAt })), n = Math.floor(top * M), body = F.slice(0, n).filter((l) => l.length).map((l) => Math.abs(zAt(l[0][0]) - zAt(l.at(-1)[1])) / 2), usual = median(body), rows = [];
  for (let i = 0; i < n; i += 1) { if (!F[i].length) continue; const a = zAt(F[i][0][0]), b = zAt(F[i].at(-1)[1]), w = Math.abs(a - b) / 2, d = S.map(({ r, xAt }) => (r[i].length ? [xAt(r[i][0][0]), xAt(r[i].at(-1)[1])] : null)).filter(Boolean);
    rows.push([(i + 0.5) / M, (a + b) / 2, Math.max(0.02, w), d.length ? d.reduce((s, q) => s + (q[0] + q[1]) / 2, 0) / d.length : 0, Math.max(0.02, d.length ? d.reduce((s, q) => s + Math.abs(q[0] - q[1]) / 2, 0) / d.length : Math.min(w, usual * 1.6))]); }
  rows[0][0] = 0; const last = rows.at(-1);
  // 太さの変わる所だけに区切りを入れる（まっすぐな所には要らない）
  const slim = (tol) => { const on = new Set([0, rows.length - 1]), go = (a, b) => { if (b - a < 2) return; let far = 0, at = -1; for (let i = a + 1; i < b; i += 1) { const t = (rows[i][0] - rows[a][0]) / (rows[b][0] - rows[a][0]); let e = 0; for (let c = 1; c < 5; c += 1) e = Math.max(e, Math.abs(rows[i][c] - rows[a][c] - (rows[b][c] - rows[a][c]) * t)); if (e > far) { far = e; at = i; } } if (far > tol) { on.add(at); go(a, at); go(at, b); } }; go(0, rows.length - 1); return [...on].sort((a, b) => a - b).map((i) => rows[i]); };
  let tol = usual * 0.06, list = slim(tol); const K = list.length > 18 ? 8 : 12; while (list.length * K * 2 > most) { tol *= 1.2; list = slim(tol); }
  list = [...list, [over, ...last.slice(1)]]; const pos = [], index = [];
  for (const [y, z, w, x, d] of list) { const p = 2 / kind(y); for (let k = 0; k < K; k += 1) { const a = (k / K) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); pos.push(x + Math.sign(s) * Math.abs(s) ** p * d, yAt(y), z + Math.sign(c) * Math.abs(c) ** p * w); } }
  for (let i = 0; i < list.length - 1; i += 1) for (let k = 0; k < K; k += 1) { const a = i * K + k, b = i * K + ((k + 1) % K); index.push(a, b, a + K, b, b + K, a + K); }
  for (const [i, flip] of [[0, 0], [list.length - 1, 1]]) { const c = pos.length / 3; pos.push(list[i][3], yAt(list[i][0]), list[i][1]); for (let k = 0; k < K; k += 1) { const a = i * K + k, b = i * K + ((k + 1) % K); flip ? index.push(c, a, b) : index.push(c, b, a); } }
  return { pos, index, neck: { z: last[1], w: last[2], x: last[3], d: last[4], y: yAt(over) } }; // neck：武器の部分へ差しこんだ所
}
