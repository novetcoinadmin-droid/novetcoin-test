// 肩・背中の装備が、二の腕から拳までにかぶらないように、重なる所だけを腕の後ろへ下げる
// 肩・背中の装備は胸の骨に固定され、腕の動きには付いていかない。だから、腕の通る所を先に空けておく
// 座標は肩・背中の取り付け位置が原点（cm、+Z が前）。数字は素体（男女とも）を測ったもの
import { bakeMesh, bakePoint } from './assets.js';
import { cornerNormals } from './normals.js';

const soft = (v, a, b) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const ARM_TOP = 2.6, ARM_FULL = 1.9; // 肩先はそのまま。ここから下を、二の腕としてよける
const ARM_BACK = -1.02, CELL = 0.08; // 腕のいちばん後ろ／布を調べる細かさ
export const DODGE_VERSION = 2;
// 真後ろから見て、いちばん手前の布の z。ここを基準に動かすと、布の重なりの順番と厚みが変わらず、裏地が表へ突き抜けない
function backCloth(B, I, only) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (let i = 0; i < B.length; i += 3) { x0 = Math.min(x0, B[i]); x1 = Math.max(x1, B[i]); y0 = Math.min(y0, B[i + 1]); y1 = Math.max(y1, B[i + 1]); }
  const W = Math.ceil((x1 - x0) / CELL) + 1, H = Math.ceil((y1 - y0) / CELL) + 1, Z = new Float32Array(W * H).fill(Infinity), put = (x, y, z) => { const o = y * W + x; if (z < Z[o]) Z[o] = z; };
  for (let f = 0; f < I.length; f += 3) {
    if (only && !only(f)) continue; const [a, b, c] = [0, 1, 2].map((k) => { const o = I[f + k] * 3; return [(B[o] - x0) / CELL, (B[o + 1] - y0) / CELL, B[o + 2]]; }), d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    for (const q of [a, b, c]) put(Math.round(q[0]), Math.round(q[1]), q[2]); if (Math.abs(d) < 1e-9) continue;
    for (let y = Math.ceil(Math.min(a[1], b[1], c[1])); y <= Math.max(a[1], b[1], c[1]); y += 1) for (let x = Math.ceil(Math.min(a[0], b[0], c[0])); x <= Math.max(a[0], b[0], c[0]); x += 1) {
      const u = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / d, v = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / d; if (u >= 0 && v >= 0 && u + v <= 1) put(x, y, a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]));
    }
  }
  const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? Infinity : Z[y * W + x]);
  return (x, y, z) => { const u = (x - x0) / CELL, v = (y - y0) / CELL, a = Math.floor(u), b = Math.floor(v), p = u - a, q = v - b; let s = 0, n = 0; for (const [i, j, k] of [[0, 0, (1 - p) * (1 - q)], [1, 0, p * (1 - q)], [0, 1, (1 - p) * q], [1, 1, p * q]]) { const g = at(a + i, b + j); if (g < Infinity) { s += g * k; n += k; } } const m = n > 1e-6 ? s / n : z; return only ? (n > 0.5 ? m : -Infinity) : Math.min(z, m); };
}
function move([x, y, z], gap, cloth, face) {
  const w = soft(-y, -ARM_TOP, -ARM_FULL) * soft(Math.abs(x), 0.6, 1.1); if (!w) return z; // 肩先・えり・胸の前の飾りは残す
  const limit = ARM_BACK - gap, back = cloth(x, y, z), to = Math.min(back, limit - 0.6), room = limit - to, d = z - back, all = Math.max(d, -face(x, y, -z) - back), k = 0.2; // all：後ろの布から、いちばん前の布まで
  const near = all <= room ? d : d <= k ? d : d >= all - k ? room - (all - d) : k + ((d - k) / (all - 2 * k)) * (room - 2 * k); // 後ろの布と前の布は厚みを保ち、間だけを縮めて、腕の後ろのすき間へたたむ
  return z + (to + near - z) * w;
}
// 裏地を、表の布より必ず内側（前）へ置く。D は動かしたあとの点
function tuckLining(D, I) {
  const nz = (f) => { const [a, b, c] = [0, 1, 2].map((k) => I[f + k] * 3); return (D[b] - D[a]) * (D[c + 1] - D[a + 1]) - (D[b + 1] - D[a + 1]) * (D[c] - D[a]); }, lining = new Uint8Array(D.length / 3).fill(1);
  for (let f = 0; f < I.length; f += 3) if (nz(f) < 0) for (let k = 0; k < 3; k += 1) lining[I[f + k]] = 0; // 表の布とつながる点（ふち）は動かさない
  for (let n = 0; n < 3; n += 1) {
    const outer = backCloth(D, I, (f) => nz(f) < 0), add = new Float32Array(lining.length);
    for (let f = 0; f < I.length; f += 3) { if (nz(f) < 1e-5) continue; const v = [I[f], I[f + 1], I[f + 2]]; let need = 0; // 面の中でも、表の布より後ろに出ていないか調べる
      for (const [a, b, c] of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.33, 0.33, 0.34], [0.6, 0.2, 0.2], [0.2, 0.6, 0.2], [0.2, 0.2, 0.6]]) { const q = [0, 1, 2].map((k) => a * D[v[0] * 3 + k] + b * D[v[1] * 3 + k] + c * D[v[2] * 3 + k]), o = outer(q[0], q[1], q[2]); if (o > -Infinity && o - q[2] < 0.35) need = Math.max(need, o + 0.04 - q[2]); }
      for (const i of v) if (lining[i]) add[i] = Math.max(add[i], need); }
    for (let i = 0; i < add.length; i += 1) if (add[i] > 0) D[i * 3 + 2] += Math.min(add[i], 0.5);
  }
}
// mesh：もとの形、it：大きさ・位置・向き。返す形は、mesh と同じ座標のまま
export function dodge(mesh, it, gap) {
  const B = bakeMesh(mesh, it).positions, cloth = backCloth(B, mesh.index), face = backCloth(B.map((v, k) => (k % 3 === 2 ? -v : v)), mesh.index), P = Array.from(mesh.positions), o = bakePoint(it, [0, 0, 0]), [a, b, c] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((e) => bakePoint(it, e).map((v, k) => v - o[k]));
  const X = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], bc = X(b, c), ca = X(c, a), ab = X(a, b), det = a[0] * bc[0] + a[1] * bc[1] + a[2] * bc[2]; let moved = 0;
  const D = Array.from(B); for (let i = 0; i < D.length; i += 3) { D[i + 2] = move([B[i], B[i + 1], B[i + 2]], gap, cloth, face); if (Math.abs(D[i + 2] - B[i + 2]) > 1e-4) moved += 1; }
  if (moved) tuckLining(D, mesh.index);
  for (let i = 0; i < P.length; i += 3) { const d = D[i + 2] - B[i + 2]; if (Math.abs(d) < 1e-4) continue; P[i] += (d * bc[2]) / det; P[i + 1] += (d * ca[2]) / det; P[i + 2] += (d * ab[2]) / det; }
  return { moved, mesh: { index: Array.from(mesh.index), uvs: Array.from(mesh.uvs), positions: P, normals: Array.from(cornerNormals(P, mesh.index, 0.6)) } };
}
