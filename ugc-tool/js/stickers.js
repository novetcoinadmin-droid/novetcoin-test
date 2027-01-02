// 画像を、シールのように装備の表面へ貼る
// 貼った場所は「何番目の三角形の、どのあたりか」で覚える。大きさ・持ち方・向きを変えても、貼った場所はずれない
//   { img, f: 三角形の番号, b: [重心座標2つ], size: 装備の長さに対する割合, base: 貼ったときの向き, angle: 自分で回した角度, flip }
import { assetOf, tintedCanvas } from './assets.js';
import { graded } from './grade.js';
import { getFile, putFile } from './store.js';
import { unwrap, raster, SIZE } from './unwrap.js';
import { bake } from './bake.js';
import { moveAll, capSize, shaped, kindOf } from './mold.js';
import { cornerNormals } from './normals.js';
import { heldAs } from './data.js';

export const MAX_STICKERS = 20;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };

// ---------- 画像 ----------
const images = new Map();
// 絵のまわりの余白（透明、または同じ色のふち）を除いた範囲。余白があると、装備の大きさに合わせても絵が小さく見えるため
function contentBox(c) {
  const { width: W, height: H } = c, d = c.getContext('2d').getImageData(0, 0, W, H).data, at = (x, y) => (y * W + x) * 4, edge = [];
  for (let x = 0; x < W; x += 1) edge.push(at(x, 0), at(x, H - 1)); for (let y = 0; y < H; y += 1) edge.push(at(0, y), at(W - 1, y));
  const clear = edge.filter((o) => d[o + 3] < 16).length > edge.length * 0.3, mid = [0, 1, 2].map((k) => edge.map((o) => d[o + k]).sort((a, b) => a - b)[edge.length >> 1]), far = (o) => Math.max(...mid.map((m, k) => Math.abs(d[o + k] - m)));
  if (!clear && edge.filter((o) => far(o) < 14).length < edge.length * 0.97) return null;
  const cols = new Int32Array(W), rows = new Int32Array(H); for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { const o = at(x, y); if (clear ? d[o + 3] > 40 : far(o) > 30) { cols[x] += 1; rows[y] += 1; } }
  const on = (n) => n > 1, x0 = cols.findIndex(on), x1 = cols.findLastIndex(on), y0 = rows.findIndex(on), y1 = rows.findLastIndex(on), w = x1 - x0 + 1, h = y1 - y0 + 1;
  return x0 < 0 || y0 < 0 || w < W * 0.1 || h < H * 0.1 ? null : [x0, y0, w, h];
}
export async function addImage(file, max = 512, trim = false) {
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { throw new Error('この画像は開けませんでした。PNGかJPEGの画像を選んでください。'); }
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  const box = trim && contentBox(c); if (box) { const cut = x.getImageData(...box); [, , c.width, c.height] = box; x.putImageData(cut, 0, 0); }
  const id = `i${Date.now()}${Math.floor(Math.random() * 1000)}`; images.set(id, Promise.resolve(c));
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  await putFile(id, blob).catch((e) => console.warn('端末に残せませんでした', e));
  return id;
}
export function imageOf(id) {
  if (!images.has(id)) images.set(id, (async () => { const b = await getFile(id); if (!b) return null; const bmp = await createImageBitmap(b), c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0); bmp.close(); return c; })());
  return images.get(id);
}
// 貼る大きさに合わせて縮めておく（細かい所がギザギザにならないように）
const shrunk = new Map();
function pixelsFor(id, canvas, want) {
  const step = [32, 64, 128, 256, 512].find((s) => s >= want) || 512, key = `${id}|${step}`;
  if (!shrunk.has(key)) {
    let c = canvas;
    while (Math.max(c.width, c.height) > step) { const n = document.createElement('canvas'), k = Math.max(0.5, step / Math.max(c.width, c.height)); n.width = Math.max(1, Math.round(c.width * k)); n.height = Math.max(1, Math.round(c.height * k)); const x = n.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, n.width, n.height); c = n; if (Math.max(n.width, n.height) <= step) break; }
    if (shrunk.size > 40) shrunk.clear();
    shrunk.set(key, c.getContext('2d').getImageData(0, 0, c.width, c.height));
  }
  return shrunk.get(key);
}

// ---------- 形の下ごしらえ ----------
const facts = new WeakMap();
function factsOf(mesh) {
  if (facts.has(mesh)) return facts.get(mesh);
  const { positions: P, index: I } = mesh, n = I.length / 3, at = (i) => [P[I[i] * 3], P[I[i] * 3 + 1], P[I[i] * 3 + 2]], F = [], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let f = 0; f < n; f += 1) {
    const p = [at(f * 3), at(f * 3 + 1), at(f * 3 + 2)], c = [0, 1, 2].map((k) => (p[0][k] + p[1][k] + p[2][k]) / 3), x = cross(sub(p[1], p[0]), sub(p[2], p[0])), l = Math.hypot(...x);
    p.forEach((q) => q.forEach((v, k) => { lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); }));
    F.push({ p, c, n: l ? x.map((v) => v / l) : [0, 0, 0], area: l / 2, r: Math.max(...p.map((q) => Math.hypot(...sub(q, c)))) });
  }
  const area = F.reduce((s, f) => s + f.area, 0);
  let uv = 0; for (let i = 0; i < mesh.uvs.length; i += 6) uv += Math.abs((mesh.uvs[i + 2] - mesh.uvs[i]) * (mesh.uvs[i + 5] - mesh.uvs[i + 1]) - (mesh.uvs[i + 3] - mesh.uvs[i + 1]) * (mesh.uvs[i + 4] - mesh.uvs[i])) / 2;
  const v = { F, long: Math.max(...hi.map((h, k) => h - lo[k])), density: Math.sqrt((uv * SIZE * SIZE) / (area || 1)) };
  facts.set(mesh, v); return v;
}

// 貼る面の中心・向き・大きさ
export function frameOf(mesh, st) {
  const { F, long } = factsOf(mesh), t = F[Math.min(st.f, F.length - 1)], size = st.size * long, w = [1 - st.b[0] - st.b[1], st.b[0], st.b[1]];
  const c = [0, 1, 2].map((k) => w[0] * t.p[0][k] + w[1] * t.p[1][k] + w[2] * t.p[2][k]), s = t.n.map((x) => x * (t.area + 1e-9));
  for (const f of F) if (dot(f.n, t.n) > 0.4 && Math.hypot(...sub(f.c, c)) < size * 0.5) for (let k = 0; k < 3; k += 1) s[k] += f.n[k] * f.area; // でこぼこの面では、まわりの向きをならす
  const n = unit(s); let e = sub(t.p[1], t.p[0]); e = sub(e, n.map((x) => x * dot(e, n))); if (Math.hypot(...e) < 1e-6) { e = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]; e = sub(e, n.map((x) => x * dot(e, n))); }
  const X0 = unit(e), Y0 = cross(n, X0), a = st.base + (st.angle * Math.PI) / 180, X = X0.map((x, k) => x * Math.cos(a) + Y0[k] * Math.sin(a));
  return { c, n, X, Y: cross(n, X), X0, Y0, size };
}
// 画面で見て右になる向きから、「貼ったときの向き」を決める
export function baseAngle(mesh, st, right) { const { X0, Y0 } = frameOf(mesh, { ...st, base: 0, angle: 0 }); return Math.atan2(dot(right, Y0), dot(right, X0)); }

// ---------- 画像にまとめる ----------
// 同じ場所の画像を使い回している形（左右対称など）は、貼ると別の所にも出てしまう。先に、場所ごとに別々の画像へ作り直す
const uniques = new WeakMap();
export function unique(a) {
  if (a.raw || a.solo) return a; // 基本の形と、 読み込んだファイルは、軽くするときに作り直してある
  if (!uniques.has(a.mesh)) {
    const { positions, index, uvs } = a.mesh, atlas = unwrap(positions, index), pos = new Float32Array(index.length * 3), uv = new Float32Array(index.length * 2);
    for (let i = 0; i < index.length; i += 1) { for (let k = 0; k < 3; k += 1) pos[i * 3 + k] = positions[index[i] * 3 + k]; uv[i * 2] = uvs[i * 2]; uv[i * 2 + 1] = 1 - uvs[i * 2 + 1]; }
    const px = a.canvas.getContext('2d').getImageData(0, 0, a.canvas.width, a.canvas.height);
    const out = bake({ pos: positions, index }, atlas, { pos, uv, mat: new Int32Array(index.length), index: Uint32Array.from({ length: index.length }, (_, i) => i) }, [{ factor: [1, 1, 1, 1], image: 0 }], [px]);
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = SIZE; canvas.getContext('2d').putImageData(new ImageData(out, SIZE, SIZE), 0, 0);
    uniques.set(a.mesh, { ...a, mesh: { ...a.mesh, uvs: Array.from(atlas.uvs) }, canvas });
  }
  return uniques.get(a.mesh);
}

// 装備1つの、形と仕上がりの画像（色＋貼った画像）
// ブロックで直した形。同じ数字なら使い回す
const molds = new WeakMap(), shapeKey = (mold) => (shaped(mold) ? JSON.stringify([mold.cut || 0, mold.shape || 0, (mold.areas || []).map((a) => [a.id, a.v, a.how || 0])]) : '');
export function molded(mesh, base, mold) {
  const k = shapeKey(mold); if (!k || !base) return mesh; if (!molds.has(mesh)) molds.set(mesh, new Map()); const m = molds.get(mesh); if (m.has(k)) return m.get(k); if (m.size > 8) m.delete(m.keys().next().value);
  let P = moveAll(mesh, base, mold); const s = capSize(P); if (s < 1) P = P.map((v) => v * s); const r = { ...mesh, positions: P, normals: Array.from(cornerNormals(P, mesh.index, 0.6)), capped: s < 1 }; m.set(k, r); return r;
}
// 貼った画像は、貼ったとき（または、初めて消しゴムを使ったとき）の形の上で覚えている。あとで形を変えても、装備の同じ所に付いたままになる
const meshOf = (a, it, st) => molded(a.mesh, kindOf(it), st.lens || st.erase?.length ? st.mold : it.mold);
export const freezeMold = (it) => (shapeKey(it.mold) ? { mold: { cut: it.mold.cut, ...JSON.parse(JSON.stringify({ shape: it.mold.shape, areas: it.mold.areas })) } } : {});
const skinOf = (a, it) => tintedCanvas({ canvas: graded(a, it) }, it.tint, it.plain); // 画像を貼る前の、仕上げと色を済ませた絵
const finished = new Map(), keyOf = (it) => JSON.stringify([it.asset, it.tint, it.look, it.plain, heldAs(it), it.flip, it.stickers || [], shapeKey(it.mold)]);
export async function finish(it, slot) {
  const plainAsset = await assetOf(it, slot), list = it.stickers || [];
  const a = list.length ? unique(plainAsset) : plainAsset, key = keyOf(it), old = finished.get(slot), mesh = molded(a.mesh, kindOf(it), it.mold);
  if (old?.key === key && old.mesh === mesh && old.skin === a.canvas) return old;
  const paint = JSON.stringify([it.tint, it.look, it.plain, list, list.some((s) => !s.lens && !s.erase?.length) ? shapeKey(it.mold) : '']); // 形だけが変わったときは、絵を作り直さない
  let canvas = old?.paint === paint && old.skin === a.canvas && old.base === a.mesh ? old.canvas : null; if (canvas) { const r = { ...old, key, mesh }; finished.set(slot, r); return r; }
  canvas = skinOf(a, it);
  if (list.length) {
    const c = document.createElement('canvas'); c.width = c.height = SIZE; const x = c.getContext('2d'); x.drawImage(canvas, 0, 0, SIZE, SIZE);
    const px = x.getImageData(0, 0, SIZE, SIZE);
    for (const st of list) { const img = await imageOf(st.img); if (img) (st.lens ? patch : stamp)(px.data, meshOf(a, it, st), st, img); }
    x.putImageData(px, 0, 0); canvas = c;
  }
  const r = { key, mesh, canvas, own: a.own, paint, skin: a.canvas, base: a.mesh }; finished.set(slot, r); return r;
}

// 消しゴムの用意。なぞる間は全体を作り直さず、なぞった所だけを「その画像を貼る前の色」に戻す（スマホでも、すぐ消えて見えるように）
export async function openEraser(it, slot) {
  const done = await finish(it, slot), key = keyOf(it), { mesh, canvas } = done, list = it.stickers || [], asset = unique(await assetOf(it, slot)), base = skinOf(asset, it), n = SIZE * SIZE, frozen = freezeMold(it), on = list.map((s) => (s.lens || s.erase?.length ? meshOf(asset, it, s) : mesh)); // on：画像ごとの、覚えている形
  const x0 = document.createElement('canvas').getContext('2d'); x0.canvas.width = x0.canvas.height = SIZE; x0.drawImage(base, 0, 0, SIZE, SIZE); const plain = x0.getImageData(0, 0, SIZE, SIZE).data, imgs = await Promise.all(list.map((s) => imageOf(s.img)));
  const paint = (skip, step) => { const d = new Uint8ClampedArray(plain); list.forEach((s, i) => { if (i !== skip && imgs[i]) (s.lens ? patch : stamp)(d, on[i], s, imgs[i]); step?.(d, i); }); return new Uint32Array(d.buffer); };
  const owner = new Int16Array(n).fill(-1); let prev = new Uint32Array(new Uint8ClampedArray(plain).buffer); // 点ごとに、いちばん上に見えている画像の番号
  paint(-1, (d, i) => { const now = new Uint32Array(d.slice().buffer); for (let o = 0; o < n; o += 1) if (now[o] !== prev[o]) owner[o] = i; prev = now; });
  const at = new Float32Array(n * 3), seen = new Uint8Array(n), dots = [], I = mesh.index;
  for (const grow of [0, 1]) for (let f = 0; f < I.length; f += 3) raster([0, 1, 2].map((k) => [mesh.uvs[(f + k) * 2] * SIZE, (1 - mesh.uvs[(f + k) * 2 + 1]) * SIZE]), SIZE, SIZE, (x, y, a, b, c) => { const o = y * SIZE + x; if (seen[o]) return; seen[o] = 1; if (owner[o] < 0) return; dots.push(o); const P = on[owner[o]].positions; for (let k = 0; k < 3; k += 1) at[o * 3 + k] = a * P[I[f] * 3 + k] + b * P[I[f + 1] * 3 + k] + c * P[I[f + 2] * 3 + k]; }, grow);
  const x = canvas.getContext('2d'), px = x.getImageData(0, 0, SIZE, SIZE), out = new Uint32Array(px.data.buffer), unders = new Map(), under = (i) => { if (!unders.has(i)) unders.set(i, paint(i)); return unders.get(i); };
  let last = key; if (list.length) under(list.length - 1);
  const within = (o, e) => { const a = at[o * 3] - e[0], b = at[o * 3 + 1] - e[1], c = at[o * 3 + 2] - e[2]; return a * a + b * b + c * c < e[3] * e[3]; };
  return {
    frozen, canvas, fits: (now) => keyOf(now) === last,
    // 当たった場所を、その画像が覚えている形の上の球 [x, y, z, 半径] にする
    ball(i, h, r) { const P = on[i].positions, w = [1 - h.b[0] - h.b[1], h.b[0], h.b[1]]; return [...[0, 1, 2].map((k) => Number(w.reduce((s, v, q) => s + v * P[I[h.f * 3 + q] * 3 + k], 0).toFixed(3))), Number(r.toFixed(3))]; },
    // なぞった所にある、いちばん上の画像
    top(h, r) { for (let i = list.length - 1; i >= 0; i -= 1) { const e = this.ball(i, h, r); if (dots.some((o) => owner[o] === i && within(o, e))) return i; } return -1; },
    rub(i, e) { const u = under(i); let hit = 0; for (const o of dots) if (owner[o] === i && within(o, e)) { out[o] = u[o]; owner[o] = -1; hit += 1; } return hit; },
    show() { x.putImageData(px, 0, 0); },
    keep(now) { last = keyOf(now); finished.set(slot, { ...done, key: last, paint: '' }); }, // 見えている結果を、そのまま仕上がりとして使う
  };
}

// 消しゴムでなぞった所か（なぞった点の集まり [x, y, z, 半径]）
const erased = (st, p) => { for (const e of st.erase || []) { const x = p[0] - e[0], y = p[1] - e[1], z = p[2] - e[2]; if (x * x + y * y + z * z < e[3] * e[3]) return true; } return false; };
function blend(out, z, d, W, H, sx, sy, soft) {
  const x0 = Math.floor(sx), y0 = Math.floor(sy), dx = sx - x0, dy = sy - y0; let R = 0, G = 0, B = 0, A = 0;
  for (const [i, j, k] of [[0, 0, (1 - dx) * (1 - dy)], [1, 0, dx * (1 - dy)], [0, 1, (1 - dx) * dy], [1, 1, dx * dy]]) { const g = (Math.min(H - 1, Math.max(0, y0 + j)) * W + Math.min(W - 1, Math.max(0, x0 + i))) * 4, al = (d[g + 3] / 255) * k * soft; R += d[g] * al; G += d[g + 1] * al; B += d[g + 2] * al; A += al; }
  out[z] = R + out[z] * (1 - A); out[z + 1] = G + out[z + 1] * (1 - A); out[z + 2] = B + out[z + 2] * (1 - A);
}

// 囲んだ範囲に画像を入れる。囲んだときの見え方（lens）から、見えている面だけに写す
//   lens: { M: 装備の座標→画面（4×4、行の順）, eye: 目の位置, asp: 画面の縦横比 }  poly: 囲んだ線（画面の座標）
//   size・angle・dx・dy：囲んだ範囲の中での、画像の大きさ・角度・ずらし
function patch(out, mesh, st, canvas) {
  const { F } = factsOf(mesh), { M, eye, asp } = st.lens, G = 384, xs = st.poly.map((p) => p[0]), ys = st.poly.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), bw = x1 - x0, bh = y1 - y0;
  const see = (p) => { const w = M[12] * p[0] + M[13] * p[1] + M[14] * p[2] + M[15]; return [((M[0] * p[0] + M[1] * p[1] + M[2] * p[2] + M[3]) / w) * asp, (M[4] * p[0] + M[5] * p[1] + M[6] * p[2] + M[7]) / w, w]; };
  const grid = ([x, y]) => [((x - x0) / bw) * G, ((y - y0) / bh) * G], depth = new Float32Array(G * G).fill(Infinity), front = new Int32Array(G * G).fill(-1), near = [], turned = []; let flat = 0, area = 0;
  F.forEach((f, i) => { // 手前の面を調べる（かくれている面には写さない）
    const s = f.p.map(see); if (s.some((q) => q[2] < 0.3)) return; const g = s.map(grid); if (Math.max(...g.map((q) => q[0])) < 0 || Math.min(...g.map((q) => q[0])) > G || Math.max(...g.map((q) => q[1])) < 0 || Math.min(...g.map((q) => q[1])) > G) return;
    raster(g, G, G, (x, y, a, b, c) => { const w = 1 / (a / s[0][2] + b / s[1][2] + c / s[2][2]), o = y * G + x; if (w < depth[o]) { depth[o] = w; front[o] = i; } }, 1);
    if (dot(f.n, unit(sub(eye, f.c))) > 0.08) { near.push(i); const u = mesh.uvs, k = i * 6; flat += Math.abs((u[k + 2] - u[k]) * (u[k + 5] - u[k + 1]) - (u[k + 3] - u[k + 1]) * (u[k + 4] - u[k])); area += Math.abs((s[1][0] - s[0][0]) * (s[2][1] - s[0][1]) - (s[1][1] - s[0][1]) * (s[2][0] - s[0][0])); } else turned.push(i);
  });
  const ia = canvas.width / canvas.height, fit = ia > bw / bh ? [bh * ia, bh] : [bw, bw / ia], iw = fit[0] * st.size, ih = fit[1] * st.size, dens = Math.sqrt((flat * SIZE * SIZE) / (area || 1)), img = pixelsFor(st.img, canvas, Math.max(iw, ih) * dens * 1.3), W = img.width, H = img.height;
  const cx = (x0 + x1) / 2 + st.dx * bw, cy = (y0 + y1) / 2 + st.dy * bh, t = (st.angle * Math.PI) / 180, cs = Math.cos(t), sn = Math.sin(t), fade = Math.max(1.2 / dens, 0.004), done = new Uint8Array(SIZE * SIZE), P = st.poly, n = P.length;
  const inside = (x, y) => { // 囲んだ線の内側か。線の近くは、まわりとなじむように薄くする
    let on = false, d = Infinity; for (let i = 0, j = n - 1; i < n; j = i, i += 1) { const [ax, ay] = P[i], [bx, by] = P[j]; if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) on = !on; const ux = bx - ax, uy = by - ay, k = Math.max(0, Math.min(1, ((x - ax) * ux + (y - ay) * uy) / (ux * ux + uy * uy || 1))), qx = x - ax - ux * k, qy = y - ay - uy * k, e = qx * qx + qy * qy; if (e < d) d = e; }
    return on ? Math.min(1, Math.sqrt(d) / fade) : 0;
  };
  // 裏向き・真横向きの面も、いちばん手前に見えている所だけは写す（布の裏地が少し突き出た所などが、元の色のまま残らないように）
  const shown = new Set(front), rest = new Set(turned.filter((i) => shown.has(i))), mine = (i, gx, gy) => { const x = Math.floor(gx), y = Math.floor(gy); for (let v = -1; v <= 1; v += 1) for (let u = -1; u <= 1; u += 1) if (front[Math.min(G - 1, Math.max(0, y + v)) * G + Math.min(G - 1, Math.max(0, x + u))] === i) return true; return false; };
  for (const grow of [0, 1]) for (const i of [...near, ...rest]) {
    const { p } = F[i], uv = [0, 1, 2].map((k) => [mesh.uvs[i * 6 + k * 2] * SIZE, (1 - mesh.uvs[i * 6 + k * 2 + 1]) * SIZE]);
    raster(uv, SIZE, SIZE, (x, y, a, b, c) => {
      const o = y * SIZE + x; if (done[o]) return; done[o] = 1;
      const q = [0, 1, 2].map((k) => a * p[0][k] + b * p[1][k] + c * p[2][k]), [X, Y, w] = see(q); if (X < x0 || X > x1 || Y < y0 || Y > y1) return;
      const [gx, gy] = grid([X, Y]), z = depth[Math.min(G - 1, Math.floor(gy)) * G + Math.min(G - 1, Math.floor(gx))]; if (rest.has(i) ? !mine(i, gx, gy) : w > z + 0.22) return;
      const soft = inside(X, Y); if (!soft || erased(st, q)) return;
      const rx = X - cx, ry = Y - cy; let u = (rx * cs + ry * sn) / iw; const v = -(-rx * sn + ry * cs) / ih; if (Math.abs(u) > 0.5 || Math.abs(v) > 0.5) return; if (st.flip) u = -u;
      blend(out, o * 4, img.data, W, H, (u + 0.5) * W - 0.5, (v + 0.5) * H - 0.5, soft);
    }, grow);
  }
}
// 傘の、張ってある面の向き（画像を合わせる画面で、最初にその面を見せるため）。骨から面のほうへ向かい、面の向きの平均にそろえる
export function canopyDir(mesh) {
  const { F } = factsOf(mesh), all = F.flatMap((f) => f.p), area = F.reduce((s, f) => s + f.area, 0);
  let d = unit([0, 1, 2].map((k) => F.reduce((s, f) => s + f.c[k] * f.area, 0) / area - (Math.min(...all.map((p) => p[k])) + Math.max(...all.map((p) => p[k]))) / 2));
  for (let n = 0; n < 8; n += 1) { const m = [0, 0, 0]; for (const f of F) if (dot(f.n, d) > 0.3) f.n.forEach((x, k) => { m[k] += x * f.area; }); d = unit(m); }
  return d;
}
// 向きや武器の種類を変えて形が置き直されたとき、囲んだ範囲も一緒に動かす
export function followArea(area, from, to) { // 角度の軸も、置き直した向きに合わせる
  if (!area.pin) return area; const far = (p) => follow({ erase: [[...p, 0]] }, from, to).erase[0].slice(0, 3), o = far([0, 0, 0]), go = (p) => sub(far(p), o); return { ...area, pin: go(area.pin), ax: unit(go(area.ax)) };
}
export function follow(st, from, to) {
  if (!st.lens && !st.erase) return st; const pick = factsOf(from).F.reduce((m, f, i, all) => (f.area > all[m].area ? i : m), 0), basis = (m) => { const { p } = factsOf(m).F[pick], a = sub(p[1], p[0]), b = sub(p[2], p[0]), l = Math.hypot(...a), c = unit(cross(a, b)).map((x) => x * l); return { o: p[0], a, b, c }; }, A = basis(from), B = basis(to);
  const inv = (q, { o, a, b, c }) => { const d = sub(q, o), bc = cross(b, c), det = dot(a, bc); return [dot(d, bc) / det, dot(d, cross(c, a)) / det, dot(d, cross(a, b)) / det]; }, map = (q, X, Y) => { const [i, j, k] = inv(q, X); return Y.o.map((v, e) => v + i * Y.a[e] + j * Y.b[e] + k * Y.c[e]); }, scale = Math.hypot(...B.a) / Math.hypot(...A.a), next = { ...st };
  if (st.erase) next.erase = st.erase.map((e) => [...map(e, A, B), e[3] * scale]);
  if (st.lens) { const O = map([0, 0, 0], B, A), col = [0, 1, 2].map((k) => sub(map([0, 1, 2].map((e) => (e === k ? 1 : 0)), B, A), O)), M = st.lens.M, m = []; for (let r = 0; r < 4; r += 1) { for (let k = 0; k < 3; k += 1) m.push(M[r * 4] * col[k][0] + M[r * 4 + 1] * col[k][1] + M[r * 4 + 2] * col[k][2]); m.push(M[r * 4] * O[0] + M[r * 4 + 1] * O[1] + M[r * 4 + 2] * O[2] + M[r * 4 + 3]); } next.lens = { ...st.lens, M: m, eye: map(st.lens.eye, A, B) }; }
  return next;
}

// 形全体の動き（のびちぢみ・ずれ）に合わせて、貼った画像を動かす。A・B：同じ並びの点。n：比べる点の数
export function followAll(st, A, B, n) {
  if (!st.lens && !st.erase) return st; const S = Array.from({ length: 4 }, () => new Array(7).fill(0)); // B ≒ A×行列 になるように、最小二乗で求める
  for (let v = 0; v < n; v += 1) { const p = [A[v * 3], A[v * 3 + 1], A[v * 3 + 2], 1]; for (let r = 0; r < 4; r += 1) { for (let c = 0; c < 4; c += 1) S[r][c] += p[r] * p[c]; for (let c = 0; c < 3; c += 1) S[r][4 + c] += p[r] * B[v * 3 + c]; } }
  for (let i = 0; i < 4; i += 1) { let m = i; for (let r = i; r < 4; r += 1) if (Math.abs(S[r][i]) > Math.abs(S[m][i])) m = r; [S[i], S[m]] = [S[m], S[i]]; const d = S[i][i]; if (Math.abs(d) < 1e-9) return st; S[i] = S[i].map((x) => x / d); for (let r = 0; r < 4; r += 1) if (r !== i) { const g = S[r][i]; S[r] = S[r].map((x, c) => x - g * S[i][c]); } }
  const [a, b, c, o] = S.map((r) => r.slice(4)), bc = cross(b, c), det = dot(a, bc); if (Math.abs(det) < 1e-6) return st;
  const go = (p) => o.map((x, e) => x + p[0] * a[e] + p[1] * b[e] + p[2] * c[e]), back = (p) => { const d = sub(p, o); return [dot(d, bc) / det, dot(d, cross(c, a)) / det, dot(d, cross(a, b)) / det]; }, next = { ...st };
  if (st.erase) next.erase = st.erase.map((e) => [...go(e), e[3] * Math.cbrt(Math.abs(det))]);
  if (st.lens) { const O = back([0, 0, 0]), col = [0, 1, 2].map((k) => sub(back([0, 1, 2].map((e) => (e === k ? 1 : 0))), O)), M = st.lens.M, m = []; for (let r = 0; r < 4; r += 1) { for (let k = 0; k < 3; k += 1) m.push(M[r * 4] * col[k][0] + M[r * 4 + 1] * col[k][1] + M[r * 4 + 2] * col[k][2]); m.push(M[r * 4] * O[0] + M[r * 4 + 1] * O[1] + M[r * 4 + 2] * O[2] + M[r * 4 + 3]); } next.lens = { ...st.lens, M: m, eye: go(st.lens.eye) }; }
  return next;
}

function stamp(out, mesh, st, canvas) {
  const { F, density } = factsOf(mesh), { c, n, X, Y, size } = frameOf(mesh, st), img = pixelsFor(st.img, canvas, size * density * 1.3), W = img.width, H = img.height, d = img.data;
  const hw = (size / 2) * Math.min(1, W / H), hh = (size / 2) * Math.min(1, H / W), done = new Uint8Array(SIZE * SIZE), near = [];
  F.forEach((f, i) => { if (dot(f.n, n) > 0.15 && Math.hypot(...sub(f.c, c)) - f.r < size * 0.9) near.push(i); }); // 裏側や、離れた面には写さない
  for (const grow of [0, 1]) for (const i of near) {
    const { p } = F[i], t = [0, 1, 2].map((k) => [mesh.uvs[i * 6 + k * 2] * SIZE, (1 - mesh.uvs[i * 6 + k * 2 + 1]) * SIZE]);
    raster(t, SIZE, SIZE, (x, y, a, b, e) => {
      const o = y * SIZE + x; if (done[o]) return; done[o] = 1;
      const at = [0, 1, 2].map((k) => a * p[0][k] + b * p[1][k] + e * p[2][k]); if (erased(st, at)) return;
      const q = at.map((v, k) => v - c[k]); if (Math.abs(dot(q, n)) > size * 0.6) return;
      let u = dot(q, X) / hw; const v = -dot(q, Y) / hh, soft = Math.min(1, Math.min((1 - Math.abs(u)) * hw, (1 - Math.abs(v)) * hh) * density + 0.5); if (soft <= 0) return; if (st.flip) u = -u; // soft：ふちの1ピクセルをなめらかにする
      blend(out, o * 4, d, W, H, ((u + 1) / 2) * W - 0.5, ((v + 1) / 2) * H - 0.5, soft);
    }, grow);
  }
}
