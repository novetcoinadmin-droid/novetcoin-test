// 囲んだ中の宝石や模様を見分けて、盛り上げる高さを出す（小物の「盛り上げる」。計算だけ）
//   囲みの中で、ふちの近くの色（台の色）とちがう、まとまった部分を宝石とみなす。見分けられなければ、囲んだ所をそのまま盛り上げる
import { depthMap, groups } from './shield.js';
import { fatness } from './mantle.js';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), FINE = 420, NEAR = 42;
const inside = (P, x, y) => { let on = false; for (let i = 0, j = P.length - 1; i < P.length; j = i, i += 1) { const [a, b] = P[i], [c, d] = P[j]; if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) on = !on; } return on; };
const flip = (m) => m.map((v) => 1 - v), shrink = (m, W, H, r) => { const d = depthMap(m, W, H, true); return m.map((v, i) => (v && d[i] > r ? 1 : 0)); }, grow = (m, W, H, r) => { const d = depthMap(flip(m), W, H, true); return m.map((v, i) => (v || d[i] <= r ? 1 : 0)); };

// poly：囲み（絵の左上が 0・右下が 1）→ { W, H, up 高さ（絵の長い辺を1とした割合）, count 見分けた数（0＝囲んだ所をそのまま） }　盛り上げる所が決められなければ null
export function relief(img, poly) {
  const k = Math.max(img.width, img.height) / FINE, W = Math.ceil(img.width / k), H = Math.ceil(img.height / k), on = new Uint8Array(W * H), col = new Float32Array(W * H * 3), zone = new Uint8Array(W * H), P = poly.map(([x, y]) => [x * W, y * H]); let all = 0;
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { const i = y * W + x, x0 = Math.floor(x * k), y0 = Math.floor(y * k), x1 = Math.max(x0 + 1, Math.min(img.width, Math.floor((x + 1) * k))), y1 = Math.max(y0 + 1, Math.min(img.height, Math.floor((y + 1) * k))), s = [0, 0, 0]; let n = 0, t = 0; for (let v = y0; v < y1 && v < img.height; v += 1) for (let u = x0; u < x1 && u < img.width; u += 1) { const o = (v * img.width + u) * 4; t += 1; if (img.data[o + 3] < 128) continue; n += 1; for (let e = 0; e < 3; e += 1) s[e] += img.data[o + e]; } if (!t || n < t / 2) continue; on[i] = 1; all += 1; for (let e = 0; e < 3; e += 1) col[i * 3 + e] = s[e] / n; if (inside(P, x + 0.5, y + 0.5)) zone[i] = 1; }
  const size = zone.reduce((a, v) => a + v, 0); if (size < 30) return null;
  for (let t = 0; t < 2; t += 1) { const was = col.slice(); for (let y = 1; y < H - 1; y += 1) for (let x = 1; x < W - 1; x += 1) { const i = y * W + x; if (!on[i]) continue; const s = [0, 0, 0]; let n = 0; for (let v = -W; v <= W; v += W) for (let u = -1; u <= 1; u += 1) { const j = i + v + u; if (!on[j]) continue; n += 1; for (let e = 0; e < 3; e += 1) s[e] += was[j * 3 + e]; } for (let e = 0; e < 3; e += 1) col[i * 3 + e] = s[e] / n; } } // 写真のざらつきをならす
  // 台の色：囲みのふち（と、飾りの外のふち）に近い所で、よく使われている色。明るさだけのちがい（影や光）は、台のうち
  const d = depthMap(zone, W, H, true), deep = d.reduce((a, v) => Math.max(a, v), 0), band = Math.max(2, deep * 0.12), bins = new Map(); let ring = 0;
  for (let i = 0; i < d.length; i += 1) if (zone[i] && d[i] <= band) { const c = [0, 1, 2].map((e) => col[i * 3 + e]), key = c.map((v) => Math.round(v / 26)).join(), b = bins.get(key) || [0, 0, 0, 0]; b[0] += 1; c.forEach((v, e) => { b[e + 1] += v; }); bins.set(key, b); ring += 1; }
  const base = [...bins.values()].filter((b) => b[0] > ring * 0.03).map((b) => [b[1] / b[0], b[2] / b[0], b[3] / b[0]]); let gem = zone.map((v, i) => (v && base.length && base.every((b) => { const c = [col[i * 3], col[i * 3 + 1], col[i * 3 + 2]], f = clamp((c[0] * b[0] + c[1] * b[1] + c[2] * b[2]) / (b[0] ** 2 + b[1] ** 2 + b[2] ** 2 || 1), 0.8, 1.2); return Math.hypot(c[0] - b[0] * f, c[1] - b[1] * f, c[2] - b[2] * f) > NEAR; }) ? 1 : 0));
  // 中のつやや小さな穴をうめ、台の彫り線のような細い線を除く
  gem = shrink(grow(gem, W, H, 1.5), W, H, 1.5).map((v, i) => (v && zone[i] ? 1 : 0)); for (const p of groups(flip(gem), W)) if (p.length < size * 0.3 && p.every((i) => zone[i] && d[i] > 1)) for (const i of p) gem[i] = 1;
  { const core = grow(shrink(gem, W, H, 2), W, H, 3); gem = gem.map((v, i) => (v && core[i] ? 1 : 0)); }
  const thick = depthMap(gem, W, H, true), parts = groups(gem, W).filter((p) => p.length >= Math.max(24, size * 0.001) && p.some((i) => thick[i] >= 5)), whole = parts.filter((p) => !p.some((i) => zone[i] && d[i] <= 1 && on[i] && cutAt(i))); // 囲みの線で切れている物は、となりの宝石なので使わない
  function cutAt(i) { const x = i % W; return [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W].some((j) => j >= 0 && j < on.length && on[j] && !zone[j]); }
  let use = whole, count = whole.length, area = use.reduce((a, p) => a + p.length, 0); if (area < size * 0.05) { if (size > all * 0.6) return null; use = [Array.from(zone.keys()).filter((i) => zone[i])]; count = 0; } // 台と宝石を見分けられないまま、全体をふくらませない
  const m = new Uint8Array(W * H); for (const p of use) for (const i of p) m[i] = 1; const e = depthMap(m, W, H, true), R = fatness(e, W, H), up = new Float32Array(W * H);
  // ふちから立ち上がり、まん中は平らに近い。大きな宝石ほど高い
  for (let i = 0; i < m.length; i += 1) if (m[i]) { const r = Math.max(R[i], e[i], 1.5); up[i] = (Math.min(r, FINE * 0.12) * 0.9 * Math.sin((clamp(e[i] / (r * 0.7), 0, 1) * Math.PI) / 2)) / FINE; }
  return { W, H, up, count };
}
// 場所（絵の割合）での高さ
export const riseAt = (r, x, y) => { const u = clamp(x * r.W - 0.5, 0, r.W - 1.001), v = clamp(y * r.H - 0.5, 0, r.H - 1.001), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, o = j * r.W + i; return (r.up[o] * (1 - a) + r.up[o + 1] * a) * (1 - b) + (r.up[o + r.W] * (1 - a) + r.up[o + r.W + 1] * a) * b; };
