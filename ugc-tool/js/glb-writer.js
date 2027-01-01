// 書き出した装備を、1つのGLB（形・画像・服の骨組み入り）にする。自分のボックスに残すためのもの。元素メーカーに出すのはFBX
//   中の単位はm（FBXはcm）。向きはFBXと同じで、Yが上
import { BONES, stand } from './wear.js';
import { openGLB } from './glb.js';

export function writeGLB({ positions: P, index, normals: N, uvs: U, skin }, { name, png }) {
  // 面の角ごとの向きと絵の場所が同じ所は、1つの点にまとめる
  const key = new Map(), from = [], I = new Uint16Array(index.length); index.forEach((v, i) => {
    const k = [v, ...[0, 1, 2].map((q) => N[i * 3 + q].toFixed(4)), U[i * 2].toFixed(6), U[i * 2 + 1].toFixed(6)].join(); if (!key.has(k)) { key.set(k, from.length); from.push([v, i]); } I[i] = key.get(k); });
  const n = from.length, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  from.forEach(([v, i], o) => { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; for (let q = 0; q < 3; q += 1) { pos[o * 3 + q] = P[v * 3 + q] / 100; nor[o * 3 + q] = N[i * 3 + q] / l; lo[q] = Math.min(lo[q], pos[o * 3 + q]); hi[q] = Math.max(hi[q], pos[o * 3 + q]); } uv[o * 2] = U[i * 2]; uv[o * 2 + 1] = 1 - U[i * 2 + 1]; });
  const parts = [], views = [], accessors = []; let at = 0;
  const view = (a, target) => { const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); views.push({ buffer: 0, byteOffset: at, byteLength: b.length, ...(target ? { target } : {}) }); parts.push([at, b]); at += Math.ceil(b.length / 4) * 4; return views.length - 1; };
  const put = (a, componentType, type, count, target, more = {}) => { accessors.push({ bufferView: view(a, target), componentType, type, count, ...more }); return accessors.length - 1; };
  const attributes = { POSITION: put(pos, 5126, 'VEC3', n, 34962, { min: lo, max: hi }), NORMAL: put(nor, 5126, 'VEC3', n, 34962), TEXCOORD_0: put(uv, 5126, 'VEC2', n, 34962) }, nodes = [{ name, mesh: 0 }], roots = [0], skins = [];
  if (skin) {
    const J = new Uint8Array(n * 4), W = new Float32Array(n * 4); from.forEach(([v], o) => { let s = 0; for (let j = 0; j < 4; j += 1) s += skin.bw[v * 4 + j]; for (let j = 0; j < 4; j += 1) { const w = skin.bw[v * 4 + j] / (s || 1); W[o * 4 + j] = w; J[o * 4 + j] = w ? skin.bi[v * 4 + j] : 0; } });
    attributes.JOINTS_0 = put(J, 5121, 'VEC4', n, 34962); attributes.WEIGHTS_0 = put(W, 5126, 'VEC4', n, 34962);
    const full = {}, inv = new Float32Array(BONES.length * 16), no = Object.fromEntries(BONES.map(([b], i) => [b, i + 1])); BONES.forEach(([b, up, t], i) => { full[b] = t.map((v, q) => v + (up ? full[up][q] : 0)); inv.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...full[b].map((v) => -v / 100), 1], i * 16); nodes.push({ name: b, translation: t.map((v) => v / 100) }); if (up) (nodes[no[up]].children ||= []).push(i + 1); else roots.push(i + 1); });
    skins.push({ joints: BONES.map((b, i) => i + 1), inverseBindMatrices: put(inv, 5126, 'MAT4', BONES.length) }); nodes[0].skin = 0;
  }
  const indices = put(I, 5123, 'SCALAR', I.length, 34963), image = view(png);
  const json = { asset: { version: '2.0', generator: 'Doripedia UGC' }, scene: 0, scenes: [{ nodes: roots }], nodes, meshes: [{ name, primitives: [{ attributes, indices, material: 0 }] }], ...(skins.length ? { skins } : {}), materials: [{ name: `${name}_mtl`, pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.9 } }], textures: [{ source: 0, sampler: 0 }], samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }], images: [{ bufferView: image, mimeType: 'image/png' }], accessors, bufferViews: views, buffers: [{ byteLength: at }] };
  const text = new TextEncoder().encode(JSON.stringify(json)), J4 = Math.ceil(text.length / 4) * 4, out = new Uint8Array(28 + J4 + at), d = new DataView(out.buffer);
  [0x46546c67, 2, out.length, J4, 0x4e4f534a].forEach((v, i) => d.setUint32(i * 4, v, true)); out.fill(32, 20, 20 + J4); out.set(text, 20); d.setUint32(20 + J4, at, true); d.setUint32(24 + J4, 0x004e4942, true); for (const [o, b] of parts) out.set(b, 28 + J4 + o); return out;
}
// 自分のボックスに残すGLBには、編集に戻すためのデータ（project.js）も、うしろに付けておく。端末に保存するときは外す（参照画像などが入っているため）
const WORK = 0x57434755; // 'UGCW'
export function withWork(glb, work) {
  const n = Math.ceil((work.length + 4) / 4) * 4, out = new Uint8Array(glb.length + 8 + n), d = new DataView(out.buffer); out.set(glb); d.setUint32(8, out.length, true);
  d.setUint32(glb.length, n, true); d.setUint32(glb.length + 4, WORK, true); d.setUint32(glb.length + 8, work.length, true); out.set(work, glb.length + 12); return out;
}
export function splitWork(b) {
  const d = new DataView(b.buffer, b.byteOffset, b.length); let at = 12;
  while (at + 8 <= b.length) { const n = d.getUint32(at, true); if (d.getUint32(at + 4, true) === WORK && at + 8 + n === b.length) { const k = d.getUint32(at + 8, true), glb = b.slice(0, at); if (k > n - 4) break; new DataView(glb.buffer).setUint32(8, at, true); return { glb, work: b.slice(at + 12, at + 12 + k) }; } at += 8 + n; }
  return { glb: b, work: null };
}
// 書き出したGLBを、編集できる形に戻す。点は、向きや絵の場所で分かれているので、同じ所にあるものを1つにまとめる
export async function readOwn(b) {
  const g = await openGLB(new Blob([b])), { p } = g.parts[0], A = p.attributes, [pos, nor, uv, I] = await Promise.all([A.POSITION, A.NORMAL, A.TEXCOORD_0, p.indices].map((i) => g.accessor(i))), [J, W] = A.JOINTS_0 === undefined ? [] : await Promise.all([A.JOINTS_0, A.WEIGHTS_0].map((i) => g.accessor(i)));
  const key = new Map(), to = [], positions = [], bi = [], bw = [], index = [], normals = [], uvs = [];
  for (let v = 0; v < pos.length / 3; v += 1) { const k = [...pos.subarray(v * 3, v * 3 + 3), ...(J ? [...J.subarray(v * 4, v * 4 + 4), ...W.subarray(v * 4, v * 4 + 4)] : [])].join(); if (!key.has(k)) { key.set(k, key.size); for (let q = 0; q < 3; q += 1) positions.push(pos[v * 3 + q] * 100); if (J) for (let q = 0; q < 4; q += 1) { bi.push(J[v * 4 + q]); bw.push(W[v * 4 + q]); } } to.push(key.get(k)); }
  for (const v of I) { index.push(to[v]); normals.push(...nor.subarray(v * 3, v * 3 + 3)); uvs.push(uv[v * 2], 1 - uv[v * 2 + 1]); }
  const pic = await createImageBitmap(await g.image(g.materials[0].image)), c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d'); x.drawImage(pic, 0, 0, 512, 512); const m = { positions, index, normals, uvs };
  return { mesh: J ? await stand({ ...m, bi, bw }, uvs) : m, image: x.getImageData(0, 0, 512, 512).data };
}
