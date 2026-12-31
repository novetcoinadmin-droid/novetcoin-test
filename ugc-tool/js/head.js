// 頭の絵を「顔」と「頭（髪・かぶと）」に分ける。顔はゲームのキャラクターの顔が見えるので作らず、その場所を空ける。体の大きさは顔に合わせる
// 絵は、この中で書きかえる：正面の顔は、奥の暗い髪の色に。側面の顔は、消す
import { lab } from './score.js';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), median = (l) => [...l].sort((a, b) => a - b)[l.length >> 1], far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const around = (i, W, n) => [i % W ? i - 1 : -1, (i + 1) % W ? i + 1 : -1, i - W, i + W].filter((j) => j >= 0 && j < n);
// 肌らしい色か（明るい肌から、濃い肌まで。金色・茶色の髪は、下の「いちばん多い色」で分ける）
const warm = (r, g, b) => { const hi = Math.max(r, g, b), lo = Math.min(r, g, b), s = (hi - lo) / (hi || 1); if (r < g || g < b * 0.97 || hi < 90 || s < 0.035 || s > 0.6) return false; const h = (60 * (g - b)) / (hi - lo || 1); return h > 2 && h < 38; };
// 四角い範囲で、太らせる（v=1）・細らせる（v=0）
function grow(m, W, H, R, v) { let a = m; for (const [n, len, line, step] of [[H, W, W, 1], [W, H, 1, W]]) { const o = new Uint8Array(a.length); for (let q = 0; q < n; q += 1) { const last = new Int32Array(len); let near = -1e9; for (let p = 0; p < len; p += 1) { if (a[q * line + p * step] === v) near = p; last[p] = near; } near = 1e9; for (let p = len - 1; p >= 0; p -= 1) { if (a[q * line + p * step] === v) near = p; o[q * line + p * step] = p - last[p] <= R || near - p <= R ? v : 1 - v; } } a = o; } return a; }
const close = (m, W, H, R) => grow(grow(m, W, H, R, 1), W, H, R, 0), open = (m, W, H, R) => grow(grow(m, W, H, R, 0), W, H, R, 1);
function parts(m, W) { const id = new Int32Array(m.length), out = []; for (let s = 0; s < m.length; s += 1) { if (!m[s] || id[s]) continue; const q = [s]; id[s] = out.length + 1; for (let k = 0; k < q.length; k += 1) for (const j of around(q[k], W, m.length)) if (m[j] && !id[j]) { id[j] = out.length + 1; q.push(j); } out.push(q); } return out; }
const fill = (m, W) => { const o = m.slice(), H = m.length / W, n = Uint8Array.from(m, (v) => 1 - v); for (const p of parts(n, W)) if (!p.some((i) => i < W || i >= W * (H - 1) || i % W === 0 || i % W === W - 1)) for (const i of p) o[i] = 1; return o; };
const inkBox = ({ width: W, height: H, data }) => { let x0 = W, x1 = 0, y0 = H, y1 = 0, n = 0; for (let i = 0; i < W * H; i += 1) if (data[i * 4 + 3] > 127) { const x = i % W, y = (i / W) | 0; n += 1; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return { x0, x1, y0, y1, n }; };
const px = (D, i) => [D[i * 4], D[i * 4 + 1], D[i * 4 + 2]];
// 肌の所。tone があれば、その色に近い所だけ
function skinOf({ width: W, height: H, data: D }, tone, R) { const m = new Uint8Array(W * H); for (let i = 0; i < m.length; i += 1) if (D[i * 4 + 3] > 127 && warm(...px(D, i)) && far(lab(...px(D, i)), tone) < 17) m[i] = 1; return open(m, W, H, Math.max(1, Math.round(R * 0.5))); }

// 正面の絵から顔をさがす。無ければ null（ふつうの帽子や、顔をおおうかぶと）
function faceOf(img) {
  const { width: W, height: H, data: D } = img, b = inkBox(img), bw = b.x1 - b.x0, bh = b.y1 - b.y0, tally = new Map();
  for (let y = b.y0 + Math.round(bh * 0.2); y < b.y0 + bh * 0.9; y += 2) for (let x = b.x0 + Math.round(bw * 0.25); x < b.x0 + bw * 0.75; x += 2) { const i = y * W + x, c = px(D, i); if (D[i * 4 + 3] < 200 || !warm(...c)) continue; const k = c.map((v) => v >> 4).join(), t = tally.get(k) || [0, 0, 0, 0]; t[0] += 1; c.forEach((v, e) => { t[e + 1] += v; }); tally.set(k, t); }
  // 肌の色の候補を、多い順にためす（茶色の髪は、肌より多いことがある）
  const tones = []; for (const t of [...tally.values()].sort((p, q) => q[0] - p[0])) { if (t[0] < 20 || tones.length > 4) break; const c = lab(...t.slice(1).map((v) => v / t[0])); if (tones.every((o) => far(o, c) > 14)) tones.push(c); }
  for (const tone of tones) { const f = faceWith(img, b, tone); if (f) return f; } return null;
}
function faceWith(img, b, tone) {
  const { width: W, height: H, data: D } = img, bw = b.x1 - b.x0, bh = b.y1 - b.y0, R = Math.max(2, Math.round(bh * 0.008)), skin = skinOf(img, tone, R), all = parts(close(skin, W, H, R), W).filter((p) => p.length > b.n * 0.002).map((p) => { let x = 0, y = 0; for (const i of p) { x += i % W; y += (i / W) | 0; } return { p, x: x / p.length, y: y / p.length }; });
  const cx = b.x0 + bw / 2, main = all.filter((q) => Math.abs(q.x - cx) < bw * 0.2).sort((p, q) => q.p.length - p.p.length)[0]; if (!main || main.p.length < b.n * 0.02) return null;
  let x0 = W, x1 = 0, y0 = H, y1 = 0; for (const i of main.p) { const x = i % W, y = (i / W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 - x0 > bw * 0.8 || main.p.length > b.n * 0.5) return null; // ほとんど全部が肌の色＝麦わら帽子など
  const m = new Uint8Array(W * H); for (const q of all) if (q === main || (q.x > x0 - bw * 0.02 && q.x < x1 + bw * 0.02 && q.y > y0 - bh * 0.08 && q.y < y1)) for (const i of q.p) m[i] = 1;
  // 髪の色：顔のまわりで、いちばん多い色。目や口は、肌でも髪でもない所としてさがす
  const L = []; for (let y = y0; y < y1; y += 3) for (let x = b.x0; x < b.x1; x += 3) { const i = y * W + x; if (D[i * 4 + 3] > 200 && (x < x0 - 3 || x > x1 + 3)) L.push(px(D, i)); } if (L.length < 20) return null; const hair = [0, 1, 2].map((e) => median(L.map((c) => c[e]))), tint = lab(...hair);
  const eye = new Uint8Array(W * H), dark = [0, 0], mid = (x0 + x1) / 2; for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) { const i = y * W + x; if (D[i * 4 + 3] < 128 || skin[i]) continue; const c = lab(...px(D, i)); if (far(c, tone) > 22 && far(c, tint) > 26) { eye[i] = 1; if (y < y0 + (y1 - y0) * 0.8) dark[x < mid ? 0 : 1] += 1; } }
  const need = main.p.length * 0.012; if (Math.min(...dark) < need || Math.min(...dark) < Math.max(...dark) * 0.3) return null; // 目が左右にある
  const eyes = open(eye, W, H, Math.max(1, R >> 1)), seen = new Uint8Array(W * H); for (const p of parts(close(eyes, W, H, R), W)) if (p.length > need * 0.3) for (const i of p) seen[i] = 1;
  for (const q of all) if (q !== main && q.y >= y0 && q.y < y1 + (y1 - y0) * 0.5 && q.x > x0 && q.x < x1) for (const i of q.p) m[i] = 1; // 首
  const face = round(open(fill(close(Uint8Array.from(m, (v, i) => v | seen[i]), W, H, R * 3), W), W, H, R), W, H, R * 2);
  // あご：目より下で、はばが首と同じになる所
  const wide = Array.from({ length: H }, (_, y) => { let a = -1, c = -1; for (let x = x0; x <= x1; x += 1) if (m[y * W + x]) { if (a < 0) a = x; c = x; } return a < 0 ? 0 : c - a; }); let ey = 0, en = 0; for (let i = 0; i < seen.length; i += 1) if (seen[i]) { ey += (i / W) | 0; en += 1; } ey = en ? ey / en : (y0 + y1) / 2;
  const most = Math.max(...wide.slice(Math.round(ey), y1)), neck = median(wide.slice(Math.round(mixed(ey, y1, 0.8)), y1 + 1)); let chin = y1; if (neck > most * 0.2 && neck < most * 0.75) for (let y = Math.round(ey); y < y1; y += 1) if (wide[y] && wide[y] < neck * 1.12) { chin = Math.min(y1, y + Math.round(most * 0.04)); break; }
  return { mask: face, tone, hair, R, x0, x1, y0, y1, chin, ey };
}
// ふちの角ばりを、なめらかにする（まわりの平均で半分をこえる所）
function round(m, W, H, R) { const S = new Float64Array((W + 1) * (H + 1)), o = new Uint8Array(m.length); for (let y = 0; y < H; y += 1) for (let x = 0, t = 0; x < W; x += 1) { t += m[y * W + x]; S[(y + 1) * (W + 1) + x + 1] = S[y * (W + 1) + x + 1] + t; } for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { const a = Math.max(0, x - R), b = Math.min(W, x + R + 1), c = Math.max(0, y - R), d = Math.min(H, y + R + 1); o[y * W + x] = (S[d * (W + 1) + b] - S[c * (W + 1) + b] - S[d * (W + 1) + a] + S[c * (W + 1) + a]) * 2 > (b - a) * (d - c) ? 1 : 0; } return o; }
// 髪よりも、肌に近い色合いか（明るさは半分だけ数える。かげの肌もひろう）
const warmer = (c, f) => { const h = lab(...f.hair), d = (a) => Math.hypot((c[0] - a[0]) * 0.5, c[1] - a[1], c[2] - a[2]); return d(f.tone) < d(h); };
const mixed = (a, b, t) => a + (b - a) * t;
// 白い背景が、髪の毛のすき間に囲まれて残った所を消す
function openHair({ width: W, height: H, data: D }, n0) { const m = new Uint8Array(W * H); for (let i = 0; i < m.length; i += 1) if (D[i * 4 + 3] > 127 && Math.min(D[i * 4], D[i * 4 + 1], D[i * 4 + 2]) > 240) m[i] = 1; for (const p of parts(m, W)) { if (p.length < n0 * 0.0006 || p.length > n0 * 0.04) continue; let s = 0; for (const i of p) s += 255 - Math.min(D[i * 4], D[i * 4 + 1], D[i * 4 + 2]); let edge = p, seen = new Set(p); if (s / p.length > 4.6) continue; for (let k = 0; k < 2; k += 1) { const next = []; for (const i of edge) for (const j of around(i, W, m.length)) if (!seen.has(j)) { seen.add(j); next.push(j); } edge = next; } for (const i of seen) D[i * 4 + 3] = 0; } }

// 返り値：null（顔が無い）か { face, side, turn, chin, top, … }。長さは、正面の絵の高さを1とした割合
export function splitHead(views) {
  const { front, back } = views; if (!front) return null; const f = faceOf(front); if (!f) return null; const { width: W, height: H, data: D } = front, area = f.mask.reduce((n, v) => n + v, 0);
  if (back) { const n = skinOf(back, f.tone, f.R).reduce((s, v) => s + v, 0) / (back.width * back.height); if (n > (area / W / H) * 0.35) return null; } // 後ろにも同じ色が多い＝肌ではなく、装備の色
  for (const k of ['front', 'back', 'left', 'right']) if (views[k]) openHair(views[k], inkBox(views[k]).n);
  // 側面：顔の高さで、前のほうにある肌を消す
  const id = views.left ? 'left' : views.right ? 'right' : null; let turn = false, rear = null; const y0 = f.y0 / H, y1 = f.y1 / H;
  for (const k of ['left', 'right']) { const v = views[k]; if (!v) continue; const w = v.width, h = v.height, R = Math.max(2, Math.round(h * 0.008)), s = close(skinOf(v, f.tone, R), w, h, R), keep = new Uint8Array(w * h); let xs = 0, n = 0; const list = parts(s, w).filter((p) => p.length > w * h * 0.0012 && p.reduce((t, i) => t + ((i / w) | 0), 0) / p.length > (y0 - 0.05) * h && p.reduce((t, i) => t + ((i / w) | 0), 0) / p.length < (y1 + 0.05) * h); if (!list.length) continue; for (const p of list) for (const i of p) { xs += i % w; n += 1; }
    const right = xs / n > w / 2; if (k === id) turn = right !== (k === 'left'); // このツールでは、左の絵は正面が右がわ
    for (const p of list) for (const i of p) keep[i] = 1; let lo = h, hi = 0; for (let i = 0; i < keep.length; i += 1) if (keep[i]) { lo = Math.min(lo, (i / w) | 0); hi = Math.max(hi, (i / w) | 0); }
    const ends = []; for (let y = lo; y <= hi; y += 1) { let a = -1, b = -1; for (let x = 0; x < w; x += 1) if (keep[y * w + x]) { if (a < 0) a = x; b = x; } if (a < 0) continue; const e = right ? a : b; ends.push(e); } const edge = median(ends);
    // 顔の前の輪郭（目・鼻・まゆ）も、肌の後ろのはしより前なら消す。前髪は、顔より上なので残る
    for (let y = lo; y <= hi; y += 1) { let a = -1, b = -1; for (let x = 0; x < w; x += 1) if (keep[y * w + x]) { if (a < 0) a = x; b = x; } if (a < 0) { a = edge; b = edge; } for (let x = right ? a : 0; x <= (right ? w - 1 : b); x += 1) { const i = y * w + x; if (keep[i] || far(lab(...px(v.data, i)), lab(...f.hair)) > 24) v.data[i * 4 + 3] = 0; } }
    // 残った細い線（顔の輪郭・まつげ）と、髪からはなれたかけらを消す
    { const a = Uint8Array.from({ length: w * h }, (_, i) => (v.data[i * 4 + 3] > 127 ? 1 : 0)), o = open(a, w, h, Math.round(R * 1.7)), big = parts(o, w).sort((p, q) => q.length - p.length)[0] || [], body = new Uint8Array(w * h); for (const i of big) body[i] = 1; const near = grow(body, w, h, Math.round(R * 1.8), 1); for (let y = Math.max(0, lo - R); y <= Math.min(h - 1, hi + R * 3); y += 1) for (let x = 0; x < w; x += 1) if ((right ? x > edge - R * 4 : x < edge + R * 4) && !near[y * w + x]) v.data[(y * w + x) * 4 + 3] = 0; }
    // ほおや首に残った肌は、奥の髪の色にする
    for (let y = Math.max(0, lo - R * 6); y < Math.min(h, hi + h * 0.08); y += 1) for (let x = 0; x < w; x += 1) { if (right ? x < edge - h * 0.08 : x > edge + h * 0.08) continue; const i = y * w + x; if (v.data[i * 4 + 3] === 0) continue; const c = px(v.data, i), q = lab(...c); if (warm(...c) && far(q, f.tone) < 60 && warmer(q, f)) for (let e = 0; e < 3; e += 1) v.data[i * 4 + e] = f.hair[e] * 0.75; }
    if (k === id) rear = { x: (right ? edge : w - 1 - edge) / h, w: w / h };
  }
  // 正面：顔を、奥に見える髪の色（暗め）にする
  const deep = f.hair.map((c) => c * 0.62), wide = grow(f.mask, W, H, Math.max(1, f.R >> 1), 1); for (let i = 0; i < wide.length; i += 1) if (wide[i] && D[i * 4 + 3] > 0) for (let e = 0; e < 3; e += 1) D[i * 4 + e] = deep[e];
  // 顔のまわりに残った肌（ほお・首）も、同じ色にする
  { const near = grow(f.mask, W, H, f.R * 6, 1); for (let i = 0; i < near.length; i += 1) if (near[i] && !wide[i] && D[i * 4 + 3] > 0) { const c = px(D, i); if (warm(...c) && far(lab(...c), f.tone) < 24 && far(lab(...c), f.tone) < far(lab(...c), lab(...f.hair))) { wide[i] = 1; for (let e = 0; e < 3; e += 1) D[i * 4 + e] = deep[e]; } } }
  // 首の、かげになった肌
  for (let y = Math.round(f.chin) - f.R * 3; y < Math.min(H, f.y1 + H * 0.1); y += 1) for (let x = f.x0; x <= f.x1; x += 1) { const i = y * W + x; if (y < 0 || wide[i] || D[i * 4 + 3] === 0) continue; const c = px(D, i), k = lab(...c); if (warm(...c) && far(k, f.tone) < 60 && warmer(k, f)) { wide[i] = 1; for (let e = 0; e < 3; e += 1) D[i * 4 + e] = deep[e]; } }
  let top = 0; const cx = Math.round((f.x0 + f.x1) / 2); { const l = []; for (let x = cx - Math.round(W * 0.05); x <= cx + W * 0.05; x += 1) for (let y = 0; y < H; y += 1) if (D[(y * W + x) * 4 + 3] > 127) { l.push(y); break; } top = median(l); }
  return { mask: wide, deep, turn, rear, chin: f.chin / H, top: top / H, eyes: f.ey / H, cx: (f.x0 + f.x1) / 2 / H, y0, y1 };
}
