// 参考画像の色に合わせる。外部のAIは使わず、主な色どうしを組にして、近い色ほど強く動かす（柄や影の濃淡は残る）
//   it.look.pal = { img: 参考画像, ref: [参考の主な色], from: [今の主な色], to: [変えたあとの色。null＝そのまま], amt: 効きめ }
import { inkOf } from './split.js';

const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }, gam = (v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055), f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116), g = (t) => (t > 0.206893 ? t ** 3 : (t - 16 / 116) / 7.787);
export const toLab = ([r, e, b]) => { r = lin(r); e = lin(e); b = lin(b); const x = f((0.4124 * r + 0.3576 * e + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * e + 0.0722 * b), z = f((0.0193 * r + 0.1192 * e + 0.9505 * b) / 1.08883); return [116 * y - 16, 500 * (x - y), 200 * (y - z)]; };
export const toRgb = ([L, a, b]) => { const q = (L + 16) / 116, x = g(q + a / 500) * 0.95047, y = g(q), z = g(q - b / 200) * 1.08883; return [3.2406 * x - 1.5372 * y - 0.4986 * z, -0.9689 * x + 1.8758 * y + 0.0415 * z, 0.0557 * x - 0.204 * y + 1.057 * z].map((v) => Math.max(0, Math.min(255, gam(Math.max(0, v))))); };
export const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
export const rgb = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
const gap = (a, b, l = 1) => ((a[0] - b[0]) * l) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

// 主な色を最大6つ。いちばん遠い色から順に種にするので、宝石のような小さくても目立つ色も拾える
export function mainColors(canvas, { cut = false, rows = canvas.height } = {}) {
  const W = canvas.width; return clusters(canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, rows).data, W * rows, cut ? inkOf(canvas).on : null);
}
export function clusters(d, count, on = null) {
  const bins = new Map(); let all = 0;
  for (let i = 0; i < count; i += 1) { const o = i * 4; if (d[o + 3] < 128 || (on && !on[i])) continue; const k = ((d[o] >> 4) << 8) | ((d[o + 1] >> 4) << 4) | (d[o + 2] >> 4), b = bins.get(k) || [0, 0, 0, 0]; b[0] += d[o]; b[1] += d[o + 1]; b[2] += d[o + 2]; b[3] += 1; bins.set(k, b); all += 1; }
  const pts = [...bins.values()].map(([r, e, b, n]) => ({ lab: toLab([r / n, e / n, b / n]), n })).filter((p) => p.n > all * 0.0004); if (!pts.length) return [];
  const seeds = [pts.reduce((a, b) => (b.n > a.n ? b : a)).lab];
  while (seeds.length < 6) { let best = null, top = 0; for (const p of pts) { const s = Math.min(...seeds.map((c) => gap(p.lab, c, 0.7))) * Math.sqrt(p.n / all); if (s > top) { top = s; best = p; } } if (!best || Math.min(...seeds.map((c) => gap(best.lab, c, 0.7))) < 150) break; seeds.push(best.lab); }
  let sum; for (let r = 0; r < 12; r += 1) { sum = seeds.map(() => [0, 0, 0, 0]); for (const p of pts) { let k = 0, m = Infinity; seeds.forEach((c, i) => { const e = gap(p.lab, c, 0.7); if (e < m) { m = e; k = i; } }); for (let q = 0; q < 3; q += 1) sum[k][q] += p.lab[q] * p.n; sum[k][3] += p.n; } sum.forEach((s, i) => { if (s[3]) seeds[i] = s.slice(0, 3).map((v) => v / s[3]); }); }
  return seeds.map((lab, i) => ({ lab, share: sum[i][3] / all })).filter((c) => c.share > 0).sort((a, b) => b.share - a.share);
}
// 今の色と参考の色を組にする。明るさと、使っている広さが近いものどうし。黒・白・灰は、色の付いたものと組みにくくする
export function pairUp(from, ref) {
  const chroma = (c) => Math.hypot(c.lab[1], c.lab[2]), cost = (a, b) => Math.abs(a.lab[0] - b.lab[0]) * 0.8 + Math.abs(chroma(a) - chroma(b)) * 0.8 + Math.sqrt(gap(a.lab, b.lab, 0)) * 0.15 + Math.abs(Math.sqrt(a.share) - Math.sqrt(b.share)) * 60;
  let best = null, top = Infinity; const n = ref.length;
  const go = (i, used, s, out) => { if (s >= top) return; if (i === from.length) { top = s; best = out; return; } for (let k = 0; k < n; k += 1) { const twice = used & (1 << k); if (twice && from.length <= n) continue; go(i + 1, used | (1 << k), s + cost(from[i], ref[k]) * (0.3 + Math.sqrt(from[i].share)) + (twice ? 12 : 0), [...out, k]); } };
  go(0, 0, 0, []); return best;
}
// 肌に近い色（明るくて、うすい赤〜黄）。身体と足では、はじめは塗り替えない
export const isSkin = ({ lab: [L, a, b] }) => { const c = Math.hypot(a, b), h = (Math.atan2(b, a) * 180) / Math.PI; return L > 72 && c > 7 && c < 32 && h > 15 && h < 78; };
// 塗り替え。細かい格子の上で色の動きを計算しておき、間をならして使う（つまみを動かしている間も軽いように）
const N = 17; let kept = { key: '' };
function table(pal) {
  const key = JSON.stringify([pal.from, pal.to]); if (kept.key === key) return kept.t;
  const a = pal.from.map((c) => toLab(rgb(c))), move = pal.to.map((c, i) => (c ? toLab(rgb(c)).map((v, k) => v - a[i][k]) : [0, 0, 0])), t = new Float32Array(N ** 3 * 3); let o = 0;
  for (let r = 0; r < N; r += 1) for (let e = 0; e < N; e += 1) for (let b = 0; b < N; b += 1) {
    const c = [r, e, b].map((v) => (v * 255) / (N - 1)), L = toLab(c), w = a.map((q) => 1 / (gap(L, q, 0.8) + 30) ** 2), s = w.reduce((x, y) => x + y, 0), out = toRgb(L.map((v, k) => Math.max(k ? -128 : 0, Math.min(k ? 128 : 100, v + move.reduce((x, m, i) => x + m[k] * w[i], 0) / s))));
    for (let k = 0; k < 3; k += 1) t[o++] = out[k] - c[k];
  }
  kept = { key, t }; return t;
}
export function recolor(d, pal) {
  const t = table(pal), S = (N - 1) / 255, amt = pal.amt ?? 1;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] * S, e = d[i + 1] * S, b = d[i + 2] * S, r0 = Math.min(N - 2, r | 0), e0 = Math.min(N - 2, e | 0), b0 = Math.min(N - 2, b | 0), x = r - r0, y = e - e0, z = b - b0, o = ((r0 * N + e0) * N + b0) * 3;
    for (let k = 0; k < 3; k += 1) { const q = (j) => t[o + j * 3 + k], A = (q(0) * (1 - z) + q(1) * z) * (1 - y) + (q(N) * (1 - z) + q(N + 1) * z) * y, B = (q(N * N) * (1 - z) + q(N * N + 1) * z) * (1 - y) + (q(N * N + N) * (1 - z) + q(N * N + N + 1) * z) * y; d[i + k] += (A * (1 - x) + B * x) * amt; }
  }
}

// 選んだ色の所だけを明るくし、ほかを暗くした絵。src：塗り替える前の絵、now：今の仕上がり、rows：ここより下（服の下地）は光らせない
export function glowOf(src, now, from, k, rows = 1) {
  const c = document.createElement('canvas'), W = c.width = now.width, H = c.height = now.height, x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0, W, H); const a = x.getImageData(0, 0, W, H).data;
  x.clearRect(0, 0, W, H); x.drawImage(now, 0, 0); const img = x.getImageData(0, 0, W, H), d = img.data, labs = from.map((h) => toLab(rgb(h))), seen = new Map(), end = W * Math.floor(H * rows);
  for (let i = 0; i < W * H; i += 1) {
    const o = i * 4, q = ((a[o] >> 2) << 12) | ((a[o + 1] >> 2) << 6) | (a[o + 2] >> 2); let n = seen.get(q);
    if (n === undefined) { const L = toLab([a[o], a[o + 1], a[o + 2]]); let m = Infinity; labs.forEach((v, j) => { const e = gap(L, v, 0.7); if (e < m) { m = e; n = j; } }); seen.set(q, n); }
    const g = d[o] * 0.3 + d[o + 1] * 0.59 + d[o + 2] * 0.11; if (n === k && i < end) { d[o] = 60 + g * 0.3; d[o + 1] = 205 + g * 0.2; d[o + 2] = 255; } else d[o] = d[o + 1] = d[o + 2] = g * 0.3;
  }
  x.putImageData(img, 0, 0); return c;
}
