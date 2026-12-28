// 1枚に入った四面図を、向きごとの4枚に切り分ける
//   切れ目は、まん中あたりで絵がいちばん少ない線を自動で選ぶ。4枚は同じ倍率・同じ大きさの画像にする
export const SIDES = ['正面', '背面', '左側面', '右側面'];
export const LAYOUTS = [['grid', '2列2段'], ['row', '横に4つ']];
const START = { grid: [0.5, 0.5, 0.5], row: [0.25, 0.5, 0.75] }; // grid＝[上下の境目, 上の段の左右, 下の段の左右]　row＝左から順の境目
export const CUTS = { grid: ['上下の境目', '上の段の、左右の境目', '下の段の、左右の境目'], row: ['1つ目の境目', '2つ目の境目', '3つ目の境目'] };

// 背景ではない所の地図。背景の色は、画像のふちでいちばん多い色とみなす
export function inkOf(canvas) {
  const W = canvas.width, H = canvas.height, d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data, count = new Map(); let best = [255, 255, 255], top = 0;
  const see = (x, y) => { const o = (y * W + x) * 4, k = (d[o] >> 4) * 256 + (d[o + 1] >> 4) * 16 + (d[o + 2] >> 4), n = (count.get(k) || 0) + 1; count.set(k, n); if (n > top) { top = n; best = [d[o], d[o + 1], d[o + 2]]; } };
  for (let x = 0; x < W; x += 1) { see(x, 0); see(x, H - 1); } for (let y = 0; y < H; y += 1) { see(0, y); see(W - 1, y); }
  const on = new Uint8Array(W * H); for (let i = 0; i < on.length; i += 1) on[i] = Math.max(Math.abs(d[i * 4] - best[0]), Math.abs(d[i * 4 + 1] - best[1]), Math.abs(d[i * 4 + 2] - best[2])) > 20 ? 1 : 0;
  return { W, H, on, bg: best };
}
const tally = ({ W, on }, [x0, y0, x1, y1], tall) => { const n = new Float64Array(tall ? x1 - x0 : y1 - y0); for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) if (on[y * W + x]) n[tall ? x - x0 : y - y0] += 1; return n; };
// a〜b の間で、絵がいちばん少ない帯のまん中。同じなら、広くて目安に近い帯を選ぶ
function gap(n, want, reach) {
  const L = n.length, a = Math.max(0, Math.floor((want - reach) * L)), b = Math.min(L - 1, Math.ceil((want + reach) * L)); let low = Infinity; for (let i = a; i <= b; i += 1) low = Math.min(low, n[i]);
  let best = want, score = -Infinity; for (let i = a; i <= b; i += 1) { if (n[i] > low + 1) continue; let j = i; while (j < b && n[j + 1] <= low + 1) j += 1; const mid = (i + j) / 2 / L, s = Math.min((j - i + 1) / L, 0.1) - Math.abs(mid - want) * 0.5; if (s > score) { score = s; best = mid; } i = j; }
  return best;
}
export const guessLayout = ({ W, H }) => (W / H > 2.4 ? 'row' : 'grid');
export function findCuts(ink, layout) {
  const { W, H } = ink; if (layout === 'row') { const n = tally(ink, [0, 0, W, H], true); return START.row.map((t) => gap(n, t, 0.09)); }
  const y = gap(tally(ink, [0, 0, W, H], false), 0.5, 0.16), m = Math.round(y * H); return [y, gap(tally(ink, [0, 0, W, m], true), 0.5, 0.16), gap(tally(ink, [0, m, W, H], true), 0.5, 0.16)];
}
const boxes = ({ W, H }, layout, c) => { if (layout === 'row') { const x = [0, ...c.map((t) => Math.round(t * W)), W]; return [0, 1, 2, 3].map((i) => [x[i], 0, Math.max(x[i] + 1, x[i + 1]), H]); } const y = Math.round(c[0] * H), a = Math.round(c[1] * W), b = Math.round(c[2] * W); return [[0, 0, a, y], [a, 0, W, y], [0, y, b, H], [b, y, W, H]]; };

// 切った4枚と、心配な所（touch＝切れ目が絵にかかっている、empty＝何も入っていない）
export function cutSheet(canvas, ink, layout, cuts) {
  const { W, H, on, bg } = ink, found = boxes(ink, layout, cuts).map((b) => {
    const xs = tally(ink, b, true), ys = tally(ink, b, false), first = (n) => n.findIndex((v) => v > 1), last = (n) => n.findLastIndex((v) => v > 1); if (first(xs) < 0 || first(ys) < 0) return { b, empty: true };
    let hit = 0; const [x0, y0, x1, y1] = b; if (x0 > 0) for (let y = y0; y < y1; y += 1) hit += on[y * W + x0]; if (x1 < W) for (let y = y0; y < y1; y += 1) hit += on[y * W + x1 - 1]; if (y0 > 0) for (let x = x0; x < x1; x += 1) hit += on[y0 * W + x]; if (y1 < H) for (let x = x0; x < x1; x += 1) hit += on[(y1 - 1) * W + x];
    return { b, touch: hit > 3, box: [x0 + first(xs), y0 + first(ys), last(xs) - first(xs) + 1, last(ys) - first(ys) + 1] };
  });
  const full = found.filter((f) => f.box), size = Math.ceil(Math.max(16, ...full.flatMap((f) => [f.box[2], f.box[3]])) * 1.08), k = Math.max(1, Math.min(4, 1024 / size)), side = Math.round(size * k);
  const pics = found.map((f) => { const c = document.createElement('canvas'); c.width = c.height = side; const x = c.getContext('2d'); x.fillStyle = `rgb(${bg.join()})`; x.fillRect(0, 0, side, side); x.imageSmoothingQuality = 'high'; if (f.box) { const [a, b, w, h] = f.box; x.drawImage(canvas, a, b, w, h, ((size - w) / 2) * k, ((size - h) / 2) * k, w * k, h * k); } return c; });
  return { pics, touch: found.some((f) => f.touch), empty: found.some((f) => f.empty) };
}

// ---------- 3面図・5面図（武器） ----------
// 図に添えた文字や、ごみのような小さい物を除く
function bigOnly({ W, H, on }) {
  const id = new Int32Array(W * H), size = [0], wait = [];
  for (let s = 0; s < on.length; s += 1) { if (!on[s] || id[s]) continue; const k = size.length; let c = 0; id[s] = k; wait.push(s); while (wait.length) { const i = wait.pop(), x = i % W, y = (i / W) | 0; c += 1; for (let v = Math.max(0, y - 1); v <= Math.min(H - 1, y + 1); v += 1) for (let u = Math.max(0, x - 1); u <= Math.min(W - 1, x + 1); u += 1) { const j = v * W + u; if (on[j] && !id[j]) { id[j] = k; wait.push(j); } } } size.push(c); }
  const least = size.reduce((m, v) => Math.max(m, v), 0) * 0.012; return on.map((v, i) => (v && size[id[i]] >= least ? 1 : 0));
}
// 1枚の絵を n 個の向きに分ける。横並び・縦並び・2段のどれでもよい。返り値は、左上から順の画像。分けられないときは null
export function splitViews(canvas, n) {
  const W = canvas.width, H = canvas.height, d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data; let clear = 0; for (let i = 3; i < d.length; i += 4) if (d[i] < 128) clear += 1;
  const see = clear > W * H * 0.02, ink = see ? { W, H, on: Uint8Array.from({ length: W * H }, (_, i) => (d[i * 4 + 3] >= 128 ? 1 : 0)) } : inkOf(canvas); // 背景が透明な絵は、透明かどうかで見分ける
  ink.on = bigOnly(ink); let least; // least：その並びで切ったときの、いちばんせまいすき間
  // 絵の無いすき間のうち、広いものから k-1 本で切る
  const cut = (box, k, tall) => {
    const t = tally(ink, box, tall), at = tall ? 0 : 1, full = tall ? W : H, runs = []; let a = -1; for (let i = 0; i <= t.length; i += 1) { const on = i < t.length && t[i] > 1; if (on && a < 0) a = i; if (!on && a >= 0) { runs.push([a, i]); a = -1; } }
    const gaps = runs.slice(1).map((r, i) => ({ w: r[0] - runs[i][1], m: (r[0] + runs[i][1]) >> 1 })).sort((p, q) => q.w - p.w).slice(0, k - 1); if (!runs.length || gaps.length < k - 1 || gaps.some((g) => g.w < full * 0.006)) return null; for (const g of gaps) least = Math.min(least, g.w);
    const ends = [0, ...gaps.map((g) => g.m).sort((p, q) => p - q), t.length]; return ends.slice(1).map((e, i) => { const b = [...box]; b[at] = box[at] + ends[i]; b[at + 2] = box[at] + e; return b; });
  };
  const all = [0, 0, W, H], grid = (rows) => { const r = cut(all, rows.length, false), c = r?.map((b, i) => cut(b, rows[i], true)); return c?.every(Boolean) ? c.flat() : null; };
  // 正しい並びなら、切った所はどこも広く空いている。まちがった並びは、武器の中の細いすき間で切ることになる
  let found = null, best = 0; for (const rows of n === 5 ? [null, [1, 1, 1, 1, 1], [3, 2], [2, 3], [4, 1], [1, 4]] : [null, [1, 1, 1], [2, 1], [1, 2]]) { least = Infinity; const f = rows ? grid(rows) : cut(all, n, true); if (f && least > best) { best = least; found = f; } } if (!found) return null;
  const tight = found.map((b) => { const xs = tally(ink, b, true), ys = tally(ink, b, false), a = (l) => l.findIndex((v) => v > 0), z = (l) => l.findLastIndex((v) => v > 0); return [b[0] + a(xs), b[1] + a(ys), z(xs) - a(xs) + 1, z(ys) - a(ys) + 1]; });
  const rows = []; for (const b of [...tight].sort((p, q) => p[1] - q[1])) { const c = b[1] + b[3] / 2, r = rows.find((l) => l.some((o) => c > o[1] && c < o[1] + o[3])); r ? r.push(b) : rows.push([b]); }
  return rows.flatMap((r) => r.sort((p, q) => p[0] - q[0])).map(([x, y, w, h]) => {
    const pad = Math.max(8, Math.round(Math.max(w, h) * 0.06)), c = document.createElement('canvas'), g = c.getContext('2d'); c.width = w + pad * 2; c.height = h + pad * 2;
    if (!see) { g.fillStyle = `rgb(${ink.bg.join()})`; g.fillRect(0, 0, c.width, c.height); } g.drawImage(canvas, x, y, w, h, pad, pad, w, h); return c;
  });
}
