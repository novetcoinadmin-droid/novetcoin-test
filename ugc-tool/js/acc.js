// アクセサリー（小物）の見本。どれも自作の形で、色は選べる
//   単位は cm。背中が z=0、見せる面が +Z、上が +Y。絵は 64×64 の小さな1枚で、正面から写した絵をそのまま形に貼る
import { cornerNormals } from './normals.js';

const TAU = Math.PI * 2, ring = (n, f) => Array.from({ length: n }, (_, i) => f((i / n) * TAU, i));
// 輪郭（左回り）を、まん中へ縮めながら前へふくらませる。steps＝[縮める割合, 高さ]、back＝裏の平らな面の高さ
function puff(line, c, steps, back = 0) {
  const P = [], I = [], n = line.length, rows = [[1, back], ...steps];
  for (const [k, z] of rows) for (const [x, y] of line) P.push(c[0] + (x - c[0]) * k, c[1] + (y - c[1]) * k, z);
  for (let r = 0; r + 1 < rows.length; r += 1) for (let i = 0; i < n; i += 1) { const a = r * n + i, b = r * n + ((i + 1) % n); I.push(a, b, b + n, a, b + n, a + n); }
  const cap = (row, z, flip) => { const m = P.length / 3; P.push(c[0], c[1], z); for (let i = 0; i < n; i += 1) { const a = row * n + i, b = row * n + ((i + 1) % n); I.push(...(flip ? [m, b, a] : [m, a, b])); } };
  cap(rows.length - 1, steps.at(-1)[2] ?? steps.at(-1)[1], false); cap(0, back, true); return { P, I };
}
// 玉。K＝まわりの数
function ball([x, y, z], r, K = 6, flat = 1) {
  const P = [x, y, z + r * flat], I = [], rows = [0.8, -0.35]; for (const s of rows) { const q = Math.sqrt(1 - s * s) * r; ring(K, (t) => P.push(x + Math.cos(t) * q, y + Math.sin(t) * q, z + s * r * flat)); } P.push(x, y, z - r * flat * 0.8); const e = 1 + K * 2;
  for (let i = 0; i < K; i += 1) { const a = 1 + i, b = 1 + ((i + 1) % K); I.push(0, a, b, a, a + K, b + K, a, b + K, b, e, b + K, a + K); } return { P, I };
}
const join = (parts) => { const P = [], I = []; for (const m of parts) { const o = P.length / 3; P.push(...m.P); I.push(...m.I.map((v) => v + o)); } return { P, I }; };
const flip = (line) => line.map(([x, y]) => [-x, y]).reverse();

// ---------- 輪郭 ----------
const star = ring(10, (t, i) => { const r = i % 2 ? 0.27 : 0.6; return [Math.cos(t + TAU / 4) * r, Math.sin(t + TAU / 4) * r]; });
const heart = ring(16, (t) => { const s = Math.sin(t), c = Math.cos(t); return [0.036 * 16 * s ** 3, 0.036 * (13 * c - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]; }).reverse();
const drop = [[0, 0.72], [-0.36, 0.2], [-0.36, -0.16], [0, -0.72], [0.36, -0.16], [0.36, 0.2]];
const loop = [[0.1, 0.1], [0.1, -0.1], [0.5, -0.36], [0.92, -0.42], [1.06, -0.06], [1, 0.36], [0.66, 0.46], [0.36, 0.3]].reverse();
const tail = [[0.02, -0.02], [0.2, -0.08], [0.5, -0.62], [0.68, -1.12], [0.46, -1.0], [0.24, -1.16], [0.12, -0.6]].reverse();
const petal = (a) => { const c = Math.cos(a), s = Math.sin(a); return [[0.1, -0.1], [0.42, -0.24], [0.66, 0], [0.42, 0.24], [0.1, 0.1]].map(([x, y]) => [x * c - y * s, x * s + y * c]); };
const strand = Array.from({ length: 9 }, (_, i) => { const t = i / 4 - 1; return [t * 0.8, t * t * 0.62 - 0.42]; });
const circle = (r, n = 12) => ring(n, (t) => [Math.cos(t) * r, Math.sin(t) * r]);

// 猫のような尻尾。通り道（つけ根 → 先）に沿って輪をならべる。つけ根は後ろへ出て、上へ立ち、先が少し曲がる
//   U：絵の場所。横＝つけ根から先まで、縦＝下側から上側（左右は同じ絵なので、つなぎ目が出ない）
const TAIL = [[0, 0.1, -0.35], [0, -0.1, 0.9], [0.1, 0.35, 2.1], [0.4, 1.7, 2.95], [0.75, 3.3, 3.0], [0.55, 4.7, 2.65], [-0.2, 5.6, 2.75]];
function tube(way, radius, rows, K = 8) {
  const at = (t) => { const f = Math.min(way.length - 1.0001, t * (way.length - 1)), i = Math.floor(f), u = f - i, g = (k) => way[Math.max(0, Math.min(way.length - 1, k))]; return [0, 1, 2].map((k) => { const [a, b, c, d] = [g(i - 1)[k], g(i)[k], g(i + 1)[k], g(i + 2)[k]]; return 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u ** 3); }); };
  const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const P = [], I = [], U = []; let X = [1, 0, 0];
  for (const t of rows) { const p = at(t), a = at(Math.max(0, t - 0.01)), b = at(Math.min(1, t + 0.01)), T = unit(b.map((v, k) => v - a[k])), Y = unit(cross(T, X)); X = unit(cross(Y, T)); ring(K, (q) => { const c = Math.cos(q) * radius(t), e = Math.sin(q) * radius(t); P.push(...p.map((v, k) => v + X[k] * c + Y[k] * e)); U.push(t, 0.5 + Math.sin(q) * 0.5); }); }
  for (let j = 0; j + 1 < rows.length; j += 1) for (let i = 0; i < K; i += 1) { const a = j * K + i, b = j * K + ((i + 1) % K); I.push(a, b, b + K, a, b + K, a + K); }
  for (const [t, row, back] of [[0, 0, true], [1, rows.length - 1, false]]) { const m = P.length / 3; P.push(...at(t)); U.push(t, 0.5); for (let i = 0; i < K; i += 1) { const a = row * K + i, b = row * K + ((i + 1) % K); I.push(...(back ? [m, b, a] : [m, a, b])); } }
  return { P, I, U };
}

// フリルとバラの髪飾り。頭のてっぺんを通る輪に、フリル、左右のリボン、バラを付ける。原点は、ひたいの上（押した所）で、輪はその後ろを通る
//   U の縦：0〜0.3＝フリルと帯、0.36〜0.62＝リボン、0.68〜1＝バラ
function headdress() {
  const parts = [], C = [0, -0.7, -1.95], RX = 2.08, RY = 2.5, dir = (a) => [Math.cos(a), Math.sin(a)], put = (a, r, z) => { const [c, s] = dir(a); return [C[0] + c * (RX + r), C[1] + s * (RY + r), C[2] + z]; };
  { const P = [], I = [], U = [], n = 16; for (let i = 0; i <= n; i += 1) { const a = ((4 + (172 * i) / n) / 180) * Math.PI; for (const [r, z, v] of [[0, 0.3, 0.05], [0.13, 0.26, 0.1], [0.13, -0.26, 0.1], [0, -0.3, 0.05]]) { P.push(...put(a, r, z)); U.push(i / n, v); } } for (let i = 0; i < n; i += 1) for (let k = 0; k < 4; k += 1) { const a = i * 4 + k, b = i * 4 + ((k + 1) % 4); I.push(a, b + 4, b, a, a + 4, b + 4); } I.push(0, 1, 2, 0, 2, 3); const e = n * 4; I.push(e, e + 2, e + 1, e, e + 3, e + 2); parts.push({ P, I, U }); }
  for (const f of [1, -1]) { const P = [], I = [], U = [], n = 30; for (let i = 0; i <= n; i += 1) { const a = ((8 + (164 * i) / n) / 180) * Math.PI, w = i % 2 ? 1 : -1; P.push(...put(a, 0.08, 0.14 + f * 0.03), ...put(a, 0.58 + w * 0.05, 0.2 + w * 0.2 + f * 0.015)); U.push(i / n, 0.12, i / n, 0.27); } for (let i = 0; i < n; i += 1) { const a = i * 2, t = [a, a + 2, a + 1, a + 2, a + 3, a + 1]; I.push(...(f > 0 ? [t[0], t[2], t[1], t[3], t[5], t[4]] : t)); } parts.push({ P, I, U }); }
  const move = ({ P, I }, u, [x, y, z], s, ry, rz = 0, sy = 1) => { const Q = [], U = []; for (let i = 0; i < P.length; i += 3) { const a = P[i] * s, b = P[i + 1] * s * sy, c = P[i + 2] * s, X = a * Math.cos(rz) - b * Math.sin(rz), Y = a * Math.sin(rz) + b * Math.cos(rz); U.push(...u(P[i], P[i + 1], P[i + 2])); Q.push(x + X * Math.cos(ry) + c * Math.sin(ry), y + Y, z - X * Math.sin(ry) + c * Math.cos(ry)); } parts.push({ P: Q, I, U }); };
  const cloth = (x, y, z) => [Math.max(0, Math.min(1, 0.5 + x / 2.4)), 0.4 + 0.18 * Math.max(0, Math.min(1, z / 0.3))];
  for (const s of [1, -1]) { const at = put(s > 0 ? 0.42 : Math.PI - 0.42, 0.5, 0.3), ry = s * 0.95; for (const l of [loop, flip(loop)]) move(puff(l, [l === loop ? 0.6 : -0.6, 0], [[0.55, 0.3]]), cloth, at, 0.95, ry, s * 0.35); for (const l of [tail, flip(tail)]) move(puff(l, [l === tail ? 0.35 : -0.35, -0.6], [[0.6, 0.12]]), cloth, [at[0], at[1], at[2] - 0.05], 1, ry, s * 0.08, 1.7); if (s < 0) move(ball([0, 0, 0.25], 0.22, 6), cloth, at, 1, ry); }
  { const rows = [[-0.15, 0.4, 0, 0, 0.7], [0.1, 0.78, 0.09, 0, 0.98], [0.16, 0.5, 0.05, 0.3, 0.7], [0.4, 0.56, 0.09, 0.62, 0.96], [0.36, 0.34, 0.05, 0.9, 0.7], [0.58, 0.32, 0.1, 1.2, 0.94], [0.48, 0.13, 0.1, 1.5, 0.7]], K = 10, P = [], I = [], V = []; for (const [z, r, p, t, v] of rows) for (let k = 0; k < K; k += 1) { const a = (k / K) * TAU + t, q = r * (1 + (k % 2 ? p : -p)); P.push(Math.cos(a) * q, Math.sin(a) * q, z); V.push([k / K, v]); } for (let i = 0; i < rows.length - 1; i += 1) for (let k = 0; k < K; k += 1) { const a = i * K + k, b = i * K + ((k + 1) % K); I.push(a, b, b + K, a, b + K, a + K); } for (const [r, z, up] of [[0, -0.15, 0], [rows.length - 1, 0.46, 1]]) { const m = P.length / 3; P.push(0, 0, z); V.push([0.5, 0.7]); for (let k = 0; k < K; k += 1) { const a = r * K + k, b = r * K + ((k + 1) % K); I.push(...(up ? [m, a, b] : [m, b, a])); } } let n = 0; move({ P, I }, () => V[n++], put(0.86, 0.2, 0.42), 1, 0.4); }
  const m = join(parts); return { ...m, U: parts.flatMap((p) => p.U) };
}

// ---------- 絵 ----------
const mix = (h, to, k) => { const p = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)), a = p(h), b = p(to); return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join()})`; };
const dark = (c, k) => mix(c, '#140a24', k), lite = (c, k) => mix(c, '#ffffff', k), GOLD = '#e0a93a';
function shape(x, line) { x.beginPath(); line.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.closePath(); }
function fill(x, line, a, b, from, to, edge = 0.05) { const g = x.createLinearGradient(...from, ...to); g.addColorStop(0, a); g.addColorStop(1, b); x.fillStyle = g; shape(x, line); x.fill(); if (edge) { x.strokeStyle = 'rgba(30,12,30,.6)'; x.lineWidth = edge; x.stroke(); } }
function facets(x, line, c, color, inner) { // 宝石：面ごとに明るさを変える
  const n = line.length, at = (p, k) => [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k]; line.forEach((p, i) => { const q = line[(i + 1) % n], m = Math.atan2((p[1] + q[1]) / 2 - c[1], (p[0] + q[0]) / 2 - c[0]), k = Math.cos(m - 2.1); x.fillStyle = k > 0 ? lite(color, k * 0.55) : dark(color, -k * 0.5); shape(x, [p, q, at(q, inner), at(p, inner)]); x.fill(); });
  fill(x, line.map((p) => at(p, inner)), lite(color, 0.6), dark(color, 0.12), [-0.2, 0.3], [0.2, -0.3], 0.02); x.fillStyle = 'rgba(255,255,255,.85)'; shape(x, [[-0.13, 0.2], [-0.02, 0.24], [-0.1, 0.06]].map(([a, b]) => [c[0] + a, c[1] + b])); x.fill();
}
const orb = (x, [cx, cy], r, c, glow = 0.8) => { const g = x.createRadialGradient(cx - r * 0.35, cy + r * 0.4, r * 0.05, cx, cy, r * 1.05); g.addColorStop(0, lite(c, glow)); g.addColorStop(0.45, c); g.addColorStop(1, dark(c, 0.45)); x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r, 0, TAU); x.fill(); };

const KINDS = {
  'c-ribbon': { name: 'リボン', color: '#d8385e', box: [0, -0.35, 1.2],
    make: () => join([puff(loop, [0.6, 0], [[0.8, 0.26], [0.35, 0.34]]), puff(flip(loop), [-0.6, 0], [[0.8, 0.26], [0.35, 0.34]]), puff(tail, [0.35, -0.6], [[0.6, 0.1]]), puff(flip(tail), [-0.35, -0.6], [[0.6, 0.1]]), puff([[-0.17, -0.2], [0.17, -0.2], [0.2, 0], [0.17, 0.2], [-0.17, 0.2], [-0.2, 0]], [0, 0], [[0.85, 0.36], [0.4, 0.42]])]),
    draw: (x, c) => { for (const f of [(l) => l, flip]) { fill(x, f(tail), c, dark(c, 0.4), [0, -0.1], [0, -1.1]); fill(x, f(loop), lite(c, 0.3), dark(c, 0.3), [0, 0.45], [0, -0.45]); } x.lineWidth = 0.05; x.strokeStyle = dark(c, 0.55); for (const s of [1, -1]) for (const y of [0.16, 0, -0.16]) { x.beginPath(); x.moveTo(s * 0.18, y * 0.5); x.quadraticCurveTo(s * 0.4, y, s * 0.62, y * 1.5); x.stroke(); } fill(x, [[-0.18, -0.2], [0.18, -0.2], [0.2, 0], [0.18, 0.2], [-0.18, 0.2], [-0.2, 0]], lite(c, 0.35), dark(c, 0.2), [0, 0.2], [0, -0.2]); } },
  'c-gem': { name: 'ひし形の宝石', color: '#a63bea', box: [0, 0.06, 0.86],
    make: () => join([puff(drop, [0, 0], [[1, 0.1], [0.86, 0.16], [0.5, 0.36]]), ball([0, 0.76, 0.1], 0.1, 6)]),
    draw: (x, c) => { fill(x, drop.map(([a, b]) => [a * 1.05, b * 1.05]), lite(GOLD, 0.5), dark(GOLD, 0.3), [-0.3, 0.5], [0.3, -0.5]); facets(x, drop.map(([a, b]) => [a * 0.84, b * 0.84]), [0, 0], c, 0.5); orb(x, [0, 0.76], 0.12, GOLD); } },
  'c-round': { name: '丸い宝石', color: '#2f7fe8', box: [0, 0, 0.62],
    make: () => puff(circle(0.55), [0, 0], [[1, 0.12], [0.8, 0.2], [0.55, 0.36, 0.42]]),
    draw: (x, c) => { orb(x, [0, 0], 0.6, GOLD); x.strokeStyle = lite(GOLD, 0.6); x.lineWidth = 0.03; x.beginPath(); x.arc(0, 0, 0.51, 0, TAU); x.stroke(); orb(x, [0, 0], 0.43, c, 0.9); x.fillStyle = 'rgba(255,255,255,.85)'; x.beginPath(); x.ellipse(-0.14, 0.18, 0.1, 0.06, 0.6, 0, TAU); x.fill(); } },
  'c-star': { name: '星', color: '#f0b93c', box: [0, 0, 0.68], make: () => puff(star, [0, 0], [[0.96, 0.1], [0.02, 0.26]]), draw: (x, c) => { x.fillStyle = c; shape(x, star); x.fill(); star.forEach((p, i) => { x.fillStyle = i % 2 ? lite(c, 0.45) : dark(c, 0.28); shape(x, [[0, 0], p, star[(i + 1) % 10]]); x.fill(); }); x.strokeStyle = dark(c, 0.5); x.lineWidth = 0.035; shape(x, star); x.stroke(); } },
  'c-heart': { name: 'ハート', color: '#f0508c', box: [0, -0.06, 0.68], make: () => puff(heart, [0, -0.02], [[0.94, 0.14], [0.6, 0.3, 0.34]]), draw: (x, c) => { fill(x, heart, lite(c, 0.35), dark(c, 0.3), [-0.2, 0.45], [0.2, -0.55]); x.fillStyle = 'rgba(255,255,255,.8)'; x.beginPath(); x.ellipse(-0.27, 0.22, 0.13, 0.08, 0.7, 0, TAU); x.fill(); } },
  'c-flower': { name: '花', color: '#f6a3c4', box: [0, 0, 0.74],
    make: () => join([...ring(5, (t) => { const l = petal(t + TAU / 4), a = t + TAU / 4; return puff(l, [Math.cos(a) * 0.4, Math.sin(a) * 0.4], [[0.7, 0.13]], 0.02); }), ball([0, 0, 0.12], 0.17, 6)]),
    draw: (x, c) => { ring(5, (t) => { const a = t + TAU / 4; fill(x, petal(a), dark(c, 0.22), lite(c, 0.45), [0, 0], [Math.cos(a) * 0.65, Math.sin(a) * 0.65], 0.035); }); orb(x, [0, 0], 0.19, GOLD); } },
  'c-bell': { name: '鈴', color: '#e8b23a', box: [0, 0.05, 0.62],
    make: () => join([ball([0, -0.05, 0.4], 0.45, 10), puff(circle(0.13, 6).map(([a, b]) => [a, b + 0.46]), [0, 0.46], [[0.9, 0.46]], 0.32)]),
    draw: (x, c) => { orb(x, [0, 0.46], 0.14, c); orb(x, [0, -0.05], 0.47, c); x.strokeStyle = dark(c, 0.55); x.lineWidth = 0.05; x.beginPath(); x.ellipse(0, -0.02, 0.45, 0.1, 0, Math.PI, TAU); x.stroke(); x.fillStyle = dark(c, 0.8); x.beginPath(); x.arc(0, -0.24, 0.07, 0, TAU); x.fill(); x.fillRect(-0.025, -0.44, 0.05, 0.2); } },
  'c-pearl': { name: '真珠の連なり', color: '#f3ecf4', box: [0, -0.12, 0.97], make: () => join(strand.map((p, i) => ball([...p, 0.13], i === 4 ? 0.17 : 0.13, 6))), draw: (x, c) => strand.forEach((p, i) => orb(x, p, i === 4 ? 0.18 : 0.14, c, 0.95)) },
  'c-headdress': { name: 'フリルとバラの髪飾り', color: '#7b3fa6', box: [0.5, 0.5, 0.5], fit: { mode: 'stand', s: 1 }, make: headdress,
    draw: (x, c) => { const band = (a, b, from, to) => { const g = x.createLinearGradient(0, a, 0, b); g.addColorStop(0, from); g.addColorStop(1, to); x.fillStyle = g; x.fillRect(0, a, 1, b - a); }; band(0, 0.33, dark(c, 0.85), dark(c, 0.55)); band(0.33, 0.65, dark(c, 0.6), dark(c, 0.15)); band(0.65, 1, dark(c, 0.5), lite(c, 0.3)); } },
  'c-tail': { name: '猫のしっぽ', color: '#8a7f86', box: [0.5, 0.5, 0.5],
    make: () => tube(TAIL, (t) => (0.34 + 0.13 * Math.sin(Math.min(1, t * 1.15) * Math.PI)) * Math.sqrt(Math.max(0, 1 - Math.max(0, (t - 0.9) / 0.1) ** 2)) || 0.05, [0, 0.07, 0.14, 0.21, 0.28, 0.35, 0.42, 0.49, 0.56, 0.63, 0.7, 0.77, 0.84, 0.9, 0.95, 0.985]),
    draw: (x, c) => { const g = x.createLinearGradient(0, 0, 0, 1); g.addColorStop(0, dark(c, 0.22)); g.addColorStop(0.55, c); g.addColorStop(1, lite(c, 0.18)); x.fillStyle = g; x.fillRect(0, 0, 1, 1); } },
};
const SORT = { 'c-ribbon': 'リボン・布', 'c-gem': '宝石・ブローチ', 'c-round': '宝石・ブローチ', 'c-pearl': '宝石・ブローチ', 'c-star': 'マーク・紋章', 'c-heart': 'マーク・紋章', 'c-flower': '花・植物', 'c-headdress': '髪飾り・冠', 'c-tail': '羽・しっぽ' };
export const ACCS = Object.entries(KINDS).map(([id, k]) => ({ id, name: k.name, color: k.color, fit: k.fit, type: SORT[id] || 'その他' }));
export const isAcc = (id) => id in KINDS;
const made = new Map();
export function accMesh(id) {
  if (!made.has(id)) { const { make, box: [cx, cy, r] } = KINDS[id], { P, I, U } = make(), uvs = []; for (const v of I) if (U) uvs.push(U[v * 2], U[v * 2 + 1]); else uvs.push(0.5 + (P[v * 3] - cx) / (2 * r), 0.5 + (P[v * 3 + 1] - cy) / (2 * r)); made.set(id, { positions: P, index: I, normals: Array.from(cornerNormals(P, I, 0.55)), uvs }); }
  return made.get(id);
}
export function accPaint(id, color, size = 256) {
  const { draw, box: [cx, cy, r], color: own } = KINDS[id], c = document.createElement('canvas'), k = size / (2 * r); c.width = c.height = size; const x = c.getContext('2d'), col = color || own;
  x.fillStyle = dark(col, 0.25); x.fillRect(0, 0, size, size); x.setTransform(k, 0, 0, -k, size / 2 - cx * k, size / 2 + cy * k); x.lineJoin = 'round'; draw(x, col); return c;
}
