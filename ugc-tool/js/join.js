// 装備に小物を重ねて、形1つ・画像1枚にまとめる。もとの装備と小物は変えないので、いつでも直せて、外せる
//   it.acc = [{ asset, name, color, mode: 'flat' 面に沿う | 'stand' まっすぐ, at: 付ける場所, s: 大きさ, d: ずらす量, r: 向き, tri: 使うポリゴン数（読み込んだ形だけ）, sit: 裏が平らな飾り }]
import { MeshoptSimplifier as S } from '../vendor/meshopt_simplifier.js';
import { loadAsset } from './assets.js';
import { isAcc, accMesh, accPaint } from './acc.js';
import { finish } from './stickers.js';
import { cornerNormals } from './normals.js';
import { unwrap, raster, SIZE } from './unwrap.js';
import { build, nearest, spread } from './bake.js';

export const MAX_ACC = 8, MAX_FILE = 2, LEAST_HOST = 600, FULL = 2000; // 小物の数、読み込んだ形の数、装備に残す最低限のポリゴン数、公式上限
const FILE_SIZE = 4; // 読み込んだ形の、はじめの大きさ（いちばん長い辺。cm）
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const mixed = (A, X) => [0, 1, 2].map((k) => A[0] * X[0][k] + A[1] * X[1][k] + A[2] * X[2][k]);

// ---------- 付ける場所 ----------
// 三角形の上の点と、その三角形から見た「画面の上」「手前」の向きで覚える。装備の形や置き方を変えても、同じ所に付いてくる
const triOf = (mesh, v) => v.map((i) => [mesh.positions[i * 3], mesh.positions[i * 3 + 1], mesh.positions[i * 3 + 2]]);
const axes = (p) => { const T = unit(sub(p[1], p[0])), N = unit(cross(sub(p[1], p[0]), sub(p[2], p[0]))); return [T, cross(N, T), N]; };
export function anchor(mesh, f, [b, c], up, out) {
  const v = [0, 1, 2].map((k) => mesh.index[f * 3 + k]), p = triOf(mesh, v), A = axes(p), inn = (d) => A.map((a) => dot(a, unit(d)));
  return { f, v, b: [b, c], up: inn(up), out: inn(out), p: mixed([1 - b - c, b, c], p), n: mesh.positions.length / 3 };
}
function settle(mesh, at, stable) { // 形が作り直されて頂点が変わったときは、いちばん近い面に付け直す
  if ((at.n === mesh.positions.length / 3 || Math.max(...at.v) < stable) && at.v.every((i) => i * 3 < mesh.positions.length)) return at;
  let best = Infinity, f = 0; for (let i = 0; i < mesh.index.length / 3; i += 1) { const q = triOf(mesh, [0, 1, 2].map((k) => mesh.index[i * 3 + k])), d = [0, 1, 2].reduce((s, k) => s + ((q[0][k] + q[1][k] + q[2][k]) / 3 - at.p[k]) ** 2, 0); if (d < best) { best = d; f = i; } }
  return { ...at, f, v: [0, 1, 2].map((k) => mesh.index[f * 3 + k]), b: [1 / 3, 1 / 3] };
}
const spin = (r) => { const [a, b, c] = r.map((d) => (d * Math.PI) / 180); return ([x, y, z]) => { [y, z] = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)]; [x, z] = [x * Math.cos(b) + z * Math.sin(b), -x * Math.sin(b) + z * Math.cos(b)]; return [x * Math.cos(c) - y * Math.sin(c), x * Math.sin(c) + y * Math.cos(c), z]; }; };
function frame(host, x, stable) { // 付ける場所の原点 o と、小物の軸 F
  const at = settle(host, x.at, stable), p = triOf(host, at.v), A = axes(p), w = [1 - at.b[0] - at.b[1], ...at.b], o = mixed(w, p), up = mixed(at.up, A), out = unit(mixed(at.out, A));
  let Z = out; if (x.mode === 'flat') { const same = at.v.every((v, k) => host.index[at.f * 3 + k] === v), n = same ? unit(mixed(w, [0, 1, 2].map((k) => host.normals.slice((at.f * 3 + k) * 3, (at.f * 3 + k) * 3 + 3)))) : A[2]; Z = dot(n, out) < 0 ? n.map((v) => -v) : n; }
  let Y = sub(up, Z.map((v) => v * dot(up, Z))); if (Math.hypot(...Y) < 0.15) Y = sub(out, Z.map((v) => v * dot(out, Z))); if (Math.hypot(...Y) < 0.01) Y = cross(Z, [1, 0.3, 0]); Y = unit(Y);
  return { F: [cross(Y, Z), Y, Z], o, at, w };
}
function stick(host, m, x, stable) { // 小物の形を、装備の座標へ動かす
  const { F, o, at, w } = frame(host, x, stable), turn = spin(x.r), P = [], N = [];
  for (let i = 0; i < m.positions.length; i += 3) { const q = turn([m.positions[i], m.positions[i + 1], m.positions[i + 2]]).map((v, k) => v * x.s + x.d[k]), e = mixed(q, F); P.push(e[0] + o[0], e[1] + o[1], e[2] + o[2]); }
  for (let i = 0; i < m.normals.length; i += 3) N.push(...mixed(turn([m.normals[i], m.normals[i + 1], m.normals[i + 2]]), F));
  const lead = at.v[w.indexOf(Math.max(...w))]; return { P, N, lead };
}

// ---------- ポリゴンを減らす ----------
const thins = new WeakMap();
function thin(mesh, goal) { // 返す map は、絵を並べ直したときの「新しい絵の点 → もとの絵の場所」
  if (mesh.index.length / 3 <= goal) return { mesh };
  if (!thins.has(mesh)) thins.set(mesh, new Map()); const memo = thins.get(mesh); if (memo.has(goal)) return memo.get(goal); if (memo.size > 4) memo.delete(memo.keys().next().value);
  const pack = (index, from) => { const to = new Map(), out = { positions: [], index: [], ...(mesh.bi ? { bi: [], bw: [] } : {}) }; for (const i of index) { const v = from ? from[i] : i; if (!to.has(v)) { to.set(v, to.size); for (let k = 0; k < 3; k += 1) out.positions.push(mesh.positions[v * 3 + k]); if (mesh.bi) for (let k = 0; k < 4; k += 1) { out.bi.push(mesh.bi[v * 4 + k]); out.bw.push(mesh.bw[v * 4 + k]); } } out.index.push(to.get(v)); } out.normals = Array.from(cornerNormals(out.positions, out.index)); return out; };
  // はじめに、絵の並びを変えずに減らしてみる
  const key = new Map(), from = [], pos = [], uv = [], idx = new Uint32Array(mesh.index.length);
  mesh.index.forEach((v, i) => { const u = mesh.uvs[i * 2], w = mesh.uvs[i * 2 + 1], k = `${v}|${u.toFixed(5)}|${w.toFixed(5)}`; if (!key.has(k)) { key.set(k, from.length); from.push(v); uv.push(u, w); pos.push(mesh.positions[v * 3], mesh.positions[v * 3 + 1], mesh.positions[v * 3 + 2]); } idx[i] = key.get(k); });
  let r = S.simplifyWithAttributes(idx, Float32Array.from(pos), 3, Float32Array.from(uv), 2, [0.5, 0.5], null, goal * 3, 0.03, [])[0], done;
  if (r.length / 3 <= goal) { const out = pack(r, from); out.uvs = []; for (const i of r) out.uvs.push(uv[i * 2], uv[i * 2 + 1]); done = { mesh: out }; } else { // 減らしきれないときは、形だけを見て減らし、絵を並べ直す
    const I = Uint32Array.from(mesh.index), P = Float32Array.from(mesh.positions); r = S.simplify(I, P, 3, goal * 3, 1, [])[0]; if (r.length / 3 > goal) r = S.simplify(I, P, 3, goal * 3, 1, ['Permissive'])[0]; if (r.length / 3 > goal) r = S.simplifySloppy(I, P, 3, null, goal * 3, 1)[0];
    const out = pack(r); out.uvs = Array.from(unwrap(out.positions, out.index).uvs); done = { mesh: out, map: trail(out, { P, I, uvs: mesh.uvs }) };
  }
  memo.set(goal, done); return done;
}
function trail(low, { P, I, uvs }) {
  const tree = build(P, I), L = low.positions, map = new Float32Array(SIZE * SIZE * 2).fill(-1); let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], last = -1; for (let i = 0; i < L.length; i += 1) { lo[i % 3] = Math.min(lo[i % 3], L[i]); hi[i % 3] = Math.max(hi[i % 3], L[i]); } const back = (Math.hypot(...sub(hi, lo)) * 0.03) ** 2;
  for (let f = 0; f < low.index.length / 3; f += 1) { const p = triOf(low, [0, 1, 2].map((k) => low.index[f * 3 + k])), n = unit(cross(sub(p[1], p[0]), sub(p[2], p[0]))), t = [0, 1, 2].map((k) => [low.uvs[f * 6 + k * 2] * SIZE, (1 - low.uvs[f * 6 + k * 2 + 1]) * SIZE]);
    raster(t, SIZE, SIZE, (x, y, a, b, c) => { const o = (y * SIZE + x) * 2; if (map[o] >= 0) return; const h = nearest(tree, P, I, mixed([a, b, c], p), n, back, last), g = h.f ?? h[0], w = h.w ?? h[1]; last = g; map[o] = map[o + 1] = 0; for (let k = 0; k < 3; k += 1) { map[o] += uvs[g * 6 + k * 2] * w[k]; map[o + 1] += (1 - uvs[g * 6 + k * 2 + 1]) * w[k]; } }, 0.5); }
  return map;
}
const reads = new WeakMap(); // 並べ直した絵。元の絵が同じなら使い回す
function remap(canvas, map) {
  if (!map) return canvas; const old = reads.get(map); if (old?.canvas === canvas) return old.out;
  const W = canvas.width, H = canvas.height, d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data, px = new Uint8ClampedArray(SIZE * SIZE * 4), got = new Uint8Array(SIZE * SIZE);
  for (let o = 0; o < got.length; o += 1) { if (map[o * 2] < 0) continue; got[o] = 1; const x = Math.max(0, Math.min(W - 1.001, map[o * 2] * W - 0.5)), y = Math.max(0, Math.min(H - 1.001, map[o * 2 + 1] * H - 0.5)), i = x | 0, j = y | 0, u = x - i, v = y - j, q = (j * W + i) * 4, e = i + 1 < W ? 4 : 0, n = j + 1 < H ? W * 4 : 0; for (let k = 0; k < 3; k += 1) px[o * 4 + k] = (d[q + k] * (1 - u) + d[q + e + k] * u) * (1 - v) + (d[q + n + k] * (1 - u) + d[q + n + e + k] * u) * v; }
  spread(px, got); const out = document.createElement('canvas'); out.width = out.height = SIZE; out.getContext('2d').putImageData(new ImageData(px, SIZE, SIZE), 0, 0); reads.set(map, { canvas, out }); return out;
}

// ---------- 合体 ----------
const sized = new WeakMap(); // 読み込んだ形は、まん中を原点に、決まった大きさへそろえる
function centered(raw, sit) { // sit：裏が平らな飾り。まん中でなく、裏の面を原点にして、装備にうまらないようにする
  if (!sized.has(raw)) { const P = raw.positions, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < P.length; i += 1) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]); } const k = FILE_SIZE / Math.max(...sub(hi, lo)); sized.set(raw, { positions: Array.from(P, (v, i) => (v - (sit && i % 3 === 2 ? lo[2] : (lo[i % 3] + hi[i % 3]) / 2)) * k), index: Array.from(raw.index), normals: Array.from(raw.normals), uvs: Array.from(raw.uvs) }); } return sized.get(raw); }
export const accTris = (x) => (isAcc(x.asset) ? accMesh(x.asset).index.length / 3 : x.tri);
export const roomFor = (list) => FULL - LEAST_HOST - list.reduce((s, x) => s + accTris(x), 0); // あと何ポリゴン足せるか
const last = new Map();
// 立体の小物が、装備の丸みに埋まらない高さ（d の「浮かせる」）。真上から見たマス目ごとに、装備の表面と小物の表・裏の高さをくらべる
export async function restOn(host, x) {
  await S.ready; const m = centered((await loadAsset(x.asset)).raw, x.sit), { F, o } = frame(host, x, 0), turn = spin(x.r), Q = [], lo = [9e9, 9e9], hi = [-9e9, -9e9], G = 48;
  for (let i = 0; i < m.positions.length; i += 3) { const q = turn([m.positions[i], m.positions[i + 1], m.positions[i + 2]]).map((v, k) => v * x.s + (k < 2 ? x.d[k] : 0)); Q.push(q); for (let k = 0; k < 2; k += 1) { lo[k] = Math.min(lo[k], q[k]); hi[k] = Math.max(hi[k], q[k]); } }
  const size = Math.max(hi[0] - lo[0], hi[1] - lo[1]) || 1, top = new Float32Array(G * G).fill(-9e9), low = new Float32Array(G * G).fill(9e9), skin = new Float32Array(G * G).fill(-9e9);
  const lay = (t, put) => { const g = t.map((q) => [((q[0] - lo[0]) / size) * G, ((q[1] - lo[1]) / size) * G]); if ([0, 1].some((k) => Math.max(...g.map((q) => q[k])) < 0 || Math.min(...g.map((q) => q[k])) > G)) return; raster(g, G, G, (u, v, a, b, c) => put(v * G + u, a * t[0][2] + b * t[1][2] + c * t[2][2])); };
  for (let i = 0; i < m.index.length; i += 3) lay([0, 1, 2].map((k) => Q[m.index[i + k]]), (q, z) => { top[q] = Math.max(top[q], z); low[q] = Math.min(low[q], z); });
  for (let i = 0; i < host.index.length; i += 3) { const p = triOf(host, [0, 1, 2].map((k) => host.index[i + k])); if (dot(cross(sub(p[1], p[0]), sub(p[2], p[0])), F[2]) <= 0) continue; lay(p.map((v) => F.map((a) => dot(sub(v, o), a))), (q, z) => { if (Math.abs(z) < size) skin[q] = Math.max(skin[q], z); }); }
  let touch = -9e9, thick = 0; const need = []; for (let q = 0; q < G * G; q += 1) if (top[q] > -1e9) { thick = Math.max(thick, top[q] - low[q]); if (skin[q] > -1e9) { touch = Math.max(touch, skin[q] - low[q]); need.push(skin[q] - top[q]); } }
  if (!need.length) return 0; need.sort((a, b) => a - b); const v = Math.max(need[Math.floor(need.length * 0.98)] + 0.04, touch - thick * 0.3); return Math.round(Math.max(-4, Math.min(4, v)) * 20) / 20;
}
// 小物まで付けた、書き出しと同じ仕上がり。返すのは finish と同じ入れ物で、小物が無ければ finish のまま
export async function dressed(it, slot) {
  const a = await finish(it, slot), list = it.acc || []; if (!list.length) return a;
  const sum = JSON.stringify(list), old = last.get(slot); if (old?.from === a && old.sum === sum) return old; await S.ready;
  const stable = it.fit ? (await loadAsset(it.fit.from)).raw.positions.length / 3 : 0, parts = [];
  for (const x of list) { if (isAcc(x.asset)) { parts.push({ x, mesh: accMesh(x.asset), file: false }); continue; } const f = await loadAsset(x.asset), t = thin(centered(f.raw, x.sit), x.tri); parts.push({ x, mesh: t.mesh, map: t.map, pic: f.rich || f.canvas, file: true }); }
  const used = parts.reduce((s, p) => s + p.mesh.index.length / 3, 0), host = thin(a.mesh, Math.max(200, FULL - used)), files = parts.filter((p) => p.file), small = parts.filter((p) => !p.file);
  // 画像：上に装備、その下に読み込んだ形、いちばん下に小物を並べる
  let y = SIZE; if (small.length) { y -= 64; small.forEach((p, i) => { p.box = [i * 64, y, 64, 64]; }); } for (const p of files) { const h = Math.round(Math.max(96, Math.min(232, (SIZE * p.x.tri) / FULL)) / 4) * 4; y -= h; p.box = [0, y, SIZE, h]; }
  const paint = JSON.stringify([y, host.mesh.index.length, parts.map((p) => [p.x.asset, p.x.color, p.x.tri])]), keep = old?.from.canvas === a.canvas && old.paint === paint;
  const canvas = keep ? old.canvas : document.createElement('canvas'); if (!keep) { canvas.width = canvas.height = SIZE; const c = canvas.getContext('2d', { willReadFrequently: true }); c.imageSmoothingQuality = 'high'; drawHost(c, remap(a.canvas, host.map), y); for (const p of parts) { const [bx, by, w, h] = p.box, img = p.file ? remap(p.pic, p.map) : accPaint(p.x.asset, p.x.color); c.drawImage(img, bx, by, w, h); c.drawImage(img, bx + 1, by + 1, w - 2, h - 2); } }
  const M = { positions: [...host.mesh.positions], normals: [...host.mesh.normals], index: [...host.mesh.index], uvs: [], ...(a.mesh.bi ? { bi: Array.from(host.mesh.bi), bw: Array.from(host.mesh.bw) } : {}) }, lay = (uvs, [bx, by, w, h]) => { for (let i = 0; i < uvs.length; i += 2) M.uvs.push((bx + uvs[i] * w) / SIZE, 1 - (by + (1 - uvs[i + 1]) * h) / SIZE); };
  lay(host.mesh.uvs, [0, 0, SIZE, y - 2]);
  for (const p of parts) { const { P, N, lead } = stick(a.mesh, p.mesh, p.x, stable), o = M.positions.length / 3; for (const v of P) M.positions.push(v); for (const v of N) M.normals.push(v); for (const i of p.mesh.index) M.index.push(i + o); lay(p.mesh.uvs, [p.box[0] + 1, p.box[1] + 1, p.box[2] - 2, p.box[3] - 2]); if (a.mesh.bi) for (let i = 0; i < P.length / 3; i += 1) for (let k = 0; k < 4; k += 1) { M.bi.push(a.mesh.bi[lead * 4 + k]); M.bw.push(a.mesh.bw[lead * 4 + k]); } } // 服では、付けた所の骨と一緒に動かす
  const r = { ...a, from: a, sum, paint, mesh: M, canvas, rows: y, map: host.map, host: host.mesh.index.length / 3, before: a.mesh.index.length / 3 }; last.set(slot, r); return r;
}
function drawHost(c, pic, y) { c.drawImage(pic, 0, 0, SIZE, y); c.drawImage(pic, 0, 0, SIZE, y - 2); }
// 消しゴムや色の点滅のとき：装備の絵だけを差し替えた画像
export function repainted(d, canvas) { const c = document.createElement('canvas'); c.width = c.height = SIZE; const x = c.getContext('2d'); x.drawImage(d.canvas, 0, 0); drawHost(x, remap(canvas, d.map), d.rows); return c; }
