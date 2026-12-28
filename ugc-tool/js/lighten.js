// 自動軽量化の本体。GLB → 中くらいの形（色の元） → 2,000以下の形 → 512px画像1枚
// 画面を止めないように lighten-worker.js の中で動かす
import { MeshoptSimplifier as S } from '../vendor/meshopt_simplifier.js';
import { LoadError } from './glb.js';
import { fineBake } from './fine.js';
import { cornerNormals } from './normals.js';

const TARGET = 1950; // 公式上限 2,000 に少し余裕を残す
const MID = 240000; // 色を写す元にする、中くらいの形
const CHUNK = 1000000; // 一度に処理する三角形の数（メモリを使いすぎないため）

export async function lighten(glb, loadPixels, say = () => {}) {
  await S.ready;
  say('read');
  let src = await gather(glb, say);
  const before = glb.triangles;
  say('reduce');
  if (src.index.length / 3 > MID) src = pack(src, S.simplifyWithAttributes(src.index, src.pos, 3, src.uv, 2, [0.5, 0.5], null, MID * 3, 0.05, ['Permissive'])[0]);
  const low = toLow(src, TARGET);
  if (low.index.length < 12) throw new LoadError('形がうまく読み取れませんでした。別のファイルで試してください。');
  say('paint');
  const pixels = await Promise.all(glb.materials.map((m) => (m.image === null ? null : loadPixels(m.image))));
  const gloss = []; for (const m of glb.materials) gloss.push(m.gloss === null ? null : await loadPixels(m.gloss, 512)); // つやと金属の画像。メモリを使いすぎないよう、1枚ずつ小さくして読む
  const { atlas, image, rich } = fineBake(low, src, S.generatePositionRemap(src.pos, 3), glb.materials, pixels, gloss, (r) => say('paint', r));
  return { before, mesh: { positions: Float32Array.from(low.pos), index: low.index, normals: cornerNormals(low.pos, low.index), uvs: atlas.uvs }, image, rich, src };
}

// 全部の部品を1つにまとめる。大きいものは、少しずつ読みながら減らす
async function gather(glb, say) {
  const out = [];
  let done = 0;
  for (const part of glb.parts) {
    const { p, m } = part, count = glb.triCount(part), mat = p.material ?? -1;
    const raw = await glb.accessor(p.attributes.POSITION), n = raw.length / 3, pos = new Float32Array(raw.length), rig = await glb.bones(part), mix = new Float64Array(16);
    for (let i = 0; i < n; i += 1) { const m = rig ? blend(rig, i, mix) || part.m : part.m, x = raw[i * 3], y = raw[i * 3 + 1], z = raw[i * 3 + 2]; for (let k = 0; k < 3; k += 1) pos[i * 3 + k] = m[k] * x + m[4 + k] * y + m[8 + k] * z + m[12 + k]; }
    const tc = p.attributes[`TEXCOORD_${glb.materials[mat]?.uv || 0}`];
    const uv = tc === undefined ? new Float32Array(n * 2) : Float32Array.from(await glb.accessor(tc));
    const flip = det(rig ? rig.mats[rig.joints[0]] || m : m) < 0;
    for (let a = 0; a < count; a += CHUNK) {
      const c = Math.min(CHUNK, count - a);
      let index = p.indices === undefined ? Uint32Array.from({ length: c * 3 }, (_, i) => a * 3 + i) : new Uint32Array(await glb.accessor(p.indices, a * 3, c * 3));
      for (let i = 0; i < index.length; i += 1) if (index[i] >= n) throw new LoadError('ファイルがこわれているようです。もう一度保存し直してみてください。');
      if (flip) for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
      let piece = pack({ pos, uv, index }, index);
      if (glb.triangles > CHUNK) { // 切れ目がずれないように、まわりの線は動かさない
        const goal = Math.max(1, Math.round((c / glb.triangles) * 900000));
        if (c > goal) [index] = S.simplifyWithAttributes(piece.index, piece.pos, 3, piece.uv, 2, [0.5, 0.5], null, goal * 3, 0.01, ['Permissive', 'LockBorder']);
        else index = piece.index;
        piece = pack(piece, index);
      }
      piece.mat = new Int32Array(piece.pos.length / 3).fill(mat);
      out.push(piece); done += c; say('read', done / glb.triangles);
    }
  }
  if (out.length === 1) return out[0];
  const nv = out.reduce((s, o) => s + o.pos.length / 3, 0), ni = out.reduce((s, o) => s + o.index.length, 0);
  const all = { pos: new Float32Array(nv * 3), uv: new Float32Array(nv * 2), mat: new Int32Array(nv), index: new Uint32Array(ni) };
  let v = 0, t = 0;
  for (const o of out) { all.pos.set(o.pos, v * 3); all.uv.set(o.uv, v * 2); all.mat.set(o.mat, v); for (let i = 0; i < o.index.length; i += 1) all.index[t + i] = o.index[i] + v; v += o.pos.length / 3; t += o.index.length; }
  // 分けて読んだ切れ目をつなぐ：位置もUVも材質も同じ頂点は1つにする
  const map = new Map(), to = new Uint32Array(nv), f = new Uint32Array(all.pos.buffer), g = new Uint32Array(all.uv.buffer);
  for (let i = 0; i < nv; i += 1) { const k = `${f[i * 3]},${f[i * 3 + 1]},${f[i * 3 + 2]},${g[i * 2]},${g[i * 2 + 1]},${all.mat[i]}`; const h = map.get(k); if (h === undefined) { map.set(k, i); to[i] = i; } else to[i] = h; }
  return pack(all, all.index.map((i) => to[i]));
}

// 骨入りの点：効いている骨の行列を、重みでまぜる
function blend({ mats, joints, weights }, i, out) {
  let sum = 0; out.fill(0); for (let k = 0; k < 4; k += 1) { const w = weights[i * 4 + k], M = mats[joints[i * 4 + k]]; if (!(w > 0) || !M) continue; sum += w; for (let e = 0; e < 16; e += 1) out[e] += M[e] * w; }
  if (!(sum > 0)) return null; for (let e = 0; e < 16; e += 1) out[e] /= sum; return out;
}

// 使っている頂点だけを残す
function pack(m, index) {
  const map = new Int32Array(m.pos.length / 3).fill(-1), out = new Uint32Array(index.length);
  let n = 0;
  for (let i = 0; i < index.length; i += 1) { const v = index[i]; if (map[v] < 0) map[v] = n++; out[i] = map[v]; }
  const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), mat = m.mat && new Int32Array(n);
  for (let v = 0; v < map.length; v += 1) { const k = map[v]; if (k < 0) continue; pos.set(m.pos.subarray(v * 3, v * 3 + 3), k * 3); uv.set(m.uv.subarray(v * 2, v * 2 + 2), k * 2); if (mat) mat[k] = m.mat[v]; }
  return { pos, uv, mat, index: out };
}

// 2,000以下にする。色の継ぎ目は気にせず、形だけを見て減らす（画像はあとで作り直すため）
function toLow(src, TARGET) {
  const same = S.generatePositionRemap(src.pos, 3), w = src.index.map((i) => same[i]), clean = [];
  for (let i = 0; i < w.length; i += 3) if (w[i] !== w[i + 1] && w[i + 1] !== w[i + 2] && w[i] !== w[i + 2]) clean.push(w[i], w[i + 1], w[i + 2]);
  let index = Uint32Array.from(clean);
  if (index.length / 3 > TARGET) {
    const goal = TARGET * 3;
    let r = S.simplify(index, src.pos, 3, goal, 1, ['Prune', 'Permissive', 'RegularizeLight'])[0];
    if (r.length < goal * 0.5 || r.length > goal) r = S.simplify(index, src.pos, 3, goal, 1, ['Permissive'])[0]; // 細かい部品を消しすぎたとき
    if (r.length > goal) r = S.simplifySloppy(index, src.pos, 3, null, goal, 1)[0];
    index = r;
  }
  const p = pack({ pos: src.pos, uv: src.uv }, index);
  return { pos: p.pos, index: p.index };
}

const det = (m) => m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);
