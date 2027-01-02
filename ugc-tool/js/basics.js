// 色なしの基本の形（右手武器）。画像に合わせて変形するための土台
// 単位 cm。握る位置が原点、上（刃先）が +Y、正面から見た幅が Z、厚みが X
// どの部品も「中心の線」と「その場所の幅・厚み」の並びでできている。並びの数字を変えれば、形が変わる
//   rows: [Y, Z, 幅の半分, 厚みの半分]
import { cornerNormals } from './normals.js';
import { unwrap } from './unwrap.js';
import { GEAR_SHAPES } from './gear.js';
import { CLOTH } from './cloth.js';
import { BACK } from './back.js';
import { WEAR } from './wear.js';

const ROUND = Array.from({ length: 10 }, (_, k) => [Math.cos((k / 10) * Math.PI * 2), Math.sin((k / 10) * Math.PI * 2)]);
const BLADE = [[1, 0], [0.5, 0.8], [0, 1], [-0.5, 0.8], [-1, 0], [-0.5, -0.8], [0, -1], [0.5, -0.8]]; // 両側がとがった断面
const BOX = [[1, 0.5], [0.8, 1], [0, 1], [-0.8, 1], [-1, 0.5], [-1, -0.5], [-0.8, -1], [0, -1], [0.8, -1], [1, -0.5]]; // 角を少し落とした四角
const ring = (n, f = () => 1) => Array.from({ length: n }, (_, k) => { const a = (k / n) * Math.PI * 2, r = f(k); return [r * Math.cos(a), r * Math.sin(a)]; }), DISC = ring(18), FOLD = ring(16, (k) => (k % 2 ? 0.84 : 1)), SQUARE = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // なめらかな丸、ひだのある丸、ひし形
const mix = (a, b, t) => a + (b - a) * t;
// 途中を足して、変形しやすいように細かく区切る
function fine(rows, n) { const out = []; for (let i = 0; i < rows.length - 1; i += 1) for (let k = 0; k < n; k += 1) out.push(rows[i].map((v, j) => mix(v, rows[i + 1][j], k / n))); out.push(rows.at(-1)); return out; }

const SHAPES = {
  // 片手剣：刃・鍔・握り・柄頭
  bsword: () => [
    { cut: BLADE, rows: fine([[1.4, 0, 0.6, 0.17], [2.4, 0, 0.56, 0.16], [5.4, 0, 0.56, 0.14], [7.6, 0, 0.5, 0.11], [8.5, 0, 0.26, 0.07], [8.95, 0, 0.01, 0.01]], 3) },
    { cut: BOX, across: true, rows: fine([[1.25, -1.5, 0.2, 0.18], [1.25, -0.5, 0.24, 0.26], [1.25, 0.5, 0.24, 0.26], [1.25, 1.5, 0.2, 0.18]], 2) },
    { cut: ROUND, rows: fine([[-1.4, 0, 0.24, 0.24], [-0.4, 0, 0.29, 0.27], [0.4, 0, 0.27, 0.25], [1.1, 0, 0.27, 0.25]], 2) },
    { cut: ROUND, rows: [[-2.05, 0, 0.14, 0.14], [-1.9, 0, 0.36, 0.34], [-1.65, 0, 0.42, 0.38], [-1.4, 0, 0.3, 0.28]] },
  ],
  // 短剣
  bdagger: () => [
    { cut: BLADE, rows: fine([[1.15, 0, 0.5, 0.15], [2.2, 0, 0.52, 0.14], [4.0, 0, 0.42, 0.11], [5.0, 0, 0.2, 0.06], [5.45, 0, 0.01, 0.01]], 3) },
    { cut: BOX, across: true, rows: fine([[1.0, -0.95, 0.15, 0.15], [1.0, 0, 0.2, 0.24], [1.0, 0.95, 0.15, 0.15]], 2) },
    { cut: ROUND, rows: fine([[-1.0, 0, 0.21, 0.21], [-0.1, 0, 0.27, 0.25], [0.9, 0, 0.23, 0.22]], 3) },
    { cut: ROUND, rows: [[-1.45, 0, 0.12, 0.12], [-1.33, 0, 0.28, 0.27], [-1.15, 0, 0.31, 0.29], [-1.0, 0, 0.22, 0.21]] },
  ],
  // 杖：柄と、頭の飾り
  bstaff: () => [
    { cut: ROUND, rows: fine([[-6.6, 0, 0.16, 0.16], [-6.3, 0, 0.24, 0.24], [-2, 0, 0.21, 0.21], [2.5, 0, 0.21, 0.21], [6.2, 0, 0.26, 0.26]], 4) },
    { cut: ROUND, rows: [[6.1, 0, 0.3, 0.3], [6.35, 0, 0.62, 0.52], [6.6, 0, 0.66, 0.55], [6.85, 0, 0.45, 0.4]] },
    { cut: ROUND, rows: Array.from({ length: 11 }, (_, k) => { const a = (k / 10) * Math.PI, r = Math.max(0.04, Math.sin(a)); return [8.0 - Math.cos(a) * 1.3, 0, r * 1.25, r * 0.7]; }) },
  ],
  // ハンマー：横長の頭と柄
  bhammer: () => [
    { cut: ROUND, rows: fine([[-3.3, 0, 0.2, 0.2], [-3.0, 0, 0.3, 0.3], [-1, 0, 0.27, 0.27], [1, 0, 0.27, 0.27], [5.0, 0, 0.27, 0.27]], 3) },
    { cut: BOX, across: true, rows: fine([[6.0, -2.3, 1.05, 0.85], [6.0, -1.9, 1.2, 1.0], [6.0, -1.4, 0.95, 0.8], [6.0, 0, 0.9, 0.78], [6.0, 1.4, 0.95, 0.8], [6.0, 1.9, 1.2, 1.0], [6.0, 2.3, 1.05, 0.85]], 2) },
    { cut: ROUND, rows: [[6.8, 0, 0.42, 0.42], [7.1, 0, 0.4, 0.4], [7.3, 0, 0.18, 0.18]] },
  ],
  // 三叉の槍：まん中の刃、左右の曲がった刃、つなぎ目、柄、とがった石突き
  btrident: () => [
    { cut: SQUARE, rows: [[5.0, 0, 0.42, 0.4], [5.6, 0, 0.95, 0.46], [6.15, 0, 0.8, 0.44], [6.9, 0, 0.36, 0.3], [7.5, 0, 0.34, 0.26], [8.2, 0, 0.62, 0.24], [9.0, 0, 0.36, 0.15], [9.8, 0, 0.01, 0.01]] },
    ...[1, -1].map((s) => ({ cut: SQUARE, rows: fine([[5.75, 0.2 * s, 0.62, 0.38], [5.62, 0.85 * s, 0.6, 0.34], [5.9, 1.45 * s, 0.56, 0.3], [6.5, 1.85 * s, 0.48, 0.25], [7.25, 1.95 * s, 0.33, 0.19], [7.85, 1.82 * s, 0.17, 0.11], [8.35, 1.6 * s, 0.01, 0.01]], 2) })),
    { cut: ROUND, rows: [[4.45, 0, 0.32, 0.32], [4.5, 0, 0.5, 0.5], [4.72, 0, 0.5, 0.5], [4.78, 0, 0.38, 0.38], [5.05, 0, 0.46, 0.44]] },
    { cut: ROUND, rows: fine([[-2.95, 0, 0.3, 0.3], [4.5, 0, 0.3, 0.3]], 6) },
    ...[-1.1, 0.8, 2.7].map((y) => ({ cut: ROUND, rows: [[y - 0.1, 0, 0.29, 0.29], [y - 0.08, 0, 0.35, 0.35], [y + 0.08, 0, 0.35, 0.35], [y + 0.1, 0, 0.29, 0.29]] })), // 柄の節
    { cut: SQUARE, rows: [[-4.3, 0, 0.01, 0.01], [-3.45, 0, 0.6, 0.6], [-3.2, 0, 0.52, 0.52], [-3.1, 0, 0.36, 0.36], [-2.8, 0, 0.42, 0.42], [-2.7, 0, 0.3, 0.3]] },
  ],
  // 布を巻いた形の槍：すその波打つ、ひだのある円すい、柄、ひし形の石突き。最後の数字は、すその波の深さ
  bdrape: () => [
    { cut: FOLD, rows: [[2.3, 0, 0.5, 0.42], [1.45, 0, 1.55, 1.2, 0.3], [1.3, 0, 1.85, 1.42, 0.34], [1.75, 0, 1.6, 1.24, 0.2], [2.6, 0, 1.38, 1.08, 0.06], [4.2, 0, 1.12, 0.9], [6.3, 0, 0.8, 0.65], [8.6, 0, 0.42, 0.35], [10.9, 0, 0.01, 0.01]] },
    { cut: FOLD, rows: [[0.98, 0, 0.3, 0.3], [1.25, 0, 0.72, 0.62, 0.22], [1.75, 0, 0.95, 0.8, 0.3], [2.0, 0, 0.5, 0.45]] }, // 柄の先の、花びらの形の受け
    { cut: ROUND, rows: fine([[-2.2, 0, 0.2, 0.2], [-0.6, 0, 0.25, 0.25], [2.2, 0, 0.25, 0.25]], 3) },
    { cut: SQUARE, rows: [[-3.7, 0, 0.01, 0.01], [-2.75, 0, 0.46, 0.46], [-2.0, 0, 0.17, 0.17]] },
  ],
  // ランス：太い円すい、くびれ、つば、柄、とがった石突き
  blance: () => [
    { cut: DISC, rows: [[4.2, 0, 0.8, 0.8], [4.2, 0, 1.18, 1.18], [4.32, 0, 1.24, 1.24], [5.4, 0, 1.06, 1.06], [7.4, 0, 0.72, 0.72], [9.6, 0, 0.34, 0.34], [11.5, 0, 0.01, 0.01]] },
    { cut: DISC, rows: [[2.5, 0, 1.0, 1.0], [2.72, 0, 1.12, 1.12], [3.1, 0, 0.84, 0.84], [3.7, 0, 0.8, 0.8], [4.4, 0, 1.0, 1.0]] },
    { cut: DISC, rows: [[1.7, 0, 0.3, 0.3], [1.5, 0, 1.36, 1.36], [1.62, 0, 1.5, 1.5], [1.86, 0, 1.44, 1.44], [2.36, 0, 1.3, 1.3], [2.48, 0, 1.38, 1.38], [2.62, 0, 1.3, 1.3], [2.66, 0, 1.0, 1.0]] },
    ...[[1.36, 0], [-1.36, 0], [0, 1.36], [0, -1.36]].map(([x, z]) => ({ cut: ROUND, x, rows: [[1.93, z, 0.08, 0.08], [1.99, z, 0.2, 0.2], [2.12, z, 0.25, 0.25], [2.25, z, 0.2, 0.2], [2.31, z, 0.08, 0.08]] })), // つばの鋲
    { cut: ROUND, rows: fine([[-1.7, 0, 0.27, 0.27], [1.6, 0, 0.27, 0.27]], 5) },
    { cut: ROUND, rows: [[-1.75, 0, 0.27, 0.27], [-1.7, 0, 0.38, 0.38], [-1.5, 0, 0.38, 0.38], [-1.45, 0, 0.27, 0.27]] },
    { cut: SQUARE, rows: [[-3.7, 0, 0.01, 0.01], [-2.35, 0, 0.56, 0.56], [-1.7, 0, 0.3, 0.3]] },
  ],
  ...GEAR_SHAPES, // 盾と帽子
  // 弓：曲がった本体と、弦
  bbow: () => {
    const N = 26, body = Array.from({ length: N + 1 }, (_, k) => { const u = (k / N) * 2 - 1, a = Math.abs(u); return [u * 5.4, 0.15 - 2.1 * a ** 1.7 + (a > 0.86 ? (a - 0.86) * 4.2 : 0), mix(0.32, 0.12, a), mix(0.3, 0.12, a)]; });
    const end = body.at(-1)[1] - 0.05;
    return [{ cut: BOX, rows: body }, { cut: ROUND, rows: fine([[-0.75, 0.13, 0.36, 0.34], [0, 0.15, 0.4, 0.38], [0.75, 0.13, 0.36, 0.34]], 2) }, { cut: [[1, 0], [0, 1], [-1, 0], [0, -1]], rows: fine([[-5.2, end, 0.045, 0.045], [5.2, end, 0.045, 0.045]], 6) }];
  },
};
// 画像から作るとき、部品を残して寸法だけを直す武器と盾。数字は段差の高さ（すそ・つば・刃の付け根など）で、絵の同じ段差に合わせる
const KEYS = { btrident: [-2.72, 5.05, 8.36], bdrape: [-2.75, -2.0, 0.92], blance: [-2.35, -1.44, 1.46, 2.67, 4.17], bsword: [-1.4, 1.02, 1.5], bdagger: [-1.0, 0.8, 1.2], bstaff: [6.1, 6.78], bhammer: [4.8], bbow: [], bshield: [], bround: [], bcase: [0.195, 4.495, 4.715] };
export const HAND = { btrident: 4.45, bdrape: 0.92, blance: 1.46, bsword: 1.02, bdagger: 0.8, bstaff: 6.1, bhammer: 4.8 }; // 持ち手と武器の部分の境目の高さ（parts.js）
const DENSE = { bsword: 2, bdagger: 2, bstaff: 2, bhammer: 2, bbow: 2, bshield: 6, bround: 3, bcase: 2 }; // 絵の曲がりに沿えるように、区切りを増やす倍率
export const BASICS = new Set([...Object.keys(SHAPES), ...CLOTH, ...BACK, ...WEAR]); // 肩の布は cloth.js が作る

// 並びの数字から、面のある形を作る
export function buildParts(parts) {
  const positions = [], index = [];
  for (const { cut, rows, x = 0 } of parts) { // x：前後のずれ
    const K = cut.length, at = positions.length / 3;
    rows.forEach(([y, z, w, t, wave = 0], i) => {
      const p = rows[Math.max(0, i - 1)], n = rows[Math.min(rows.length - 1, i + 1)], dy = n[0] - p[0], dz = n[1] - p[1], l = Math.hypot(dy, dz) || 1; // 中心の線の向き
      cut.forEach(([a, b], k) => positions.push(x + b * t, y - (a * w * dz) / l - (k % 2 ? 0 : wave), z + (a * w * dy) / l)); // wave：すその波
    });
    for (let i = 0; i < rows.length - 1; i += 1) for (let k = 0; k < K; k += 1) { const a = at + i * K + k, b = at + i * K + ((k + 1) % K); index.push(a, b, a + K, b, b + K, a + K); }
    for (const [i, flip] of [[0, 0], [rows.length - 1, 1]]) { const c = positions.length / 3; positions.push(x, rows[i][0], rows[i][1]); for (let k = 0; k < K; k += 1) { const a = at + i * K + k, b = at + i * K + ((k + 1) % K); flip ? index.push(c, a, b) : index.push(c, b, a); } }
  }
  return { positions, index };
}
export const partsOf = (id) => SHAPES[id]();
export function buildBasic(id, parts = partsOf(id)) {
  const m = buildParts(parts);
  return { ...m, normals: Array.from(cornerNormals(m.positions, m.index)), uvs: Array.from(unwrap(m.positions, m.index).uvs) };
}
// { template, keys, line } line：弓の弦が始まる頂点の番号。部品を残す作り方をしない形は null
export function keepOf(id) {
  if (!KEYS[id]) return null; const n = DENSE[id], parts = partsOf(id).map((p) => (n ? { ...p, rows: fine(p.rows, n) } : p)), count = (list) => list.reduce((s, p) => s + p.rows.length * p.cut.length + 2, 0);
  return { template: buildParts(parts), keys: KEYS[id], ...(id === 'bbow' ? { line: count(parts.slice(0, -1)) } : {}) };
}
