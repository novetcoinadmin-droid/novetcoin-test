// GLBを読む。大きなファイルでもメモリを使いすぎないように、必要な場所だけをファイルから切り出す
export class LoadError extends Error {} // 利用者にそのまま見せる文のエラー

export const LIMITS = { bytes: 400e6, triangles: 8e6 }; // 安全上限（スマホの実機で測って決め直す）
const COMP = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const NUM = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

export async function openGLB(file) {
  if (file.size > LIMITS.bytes) throw new LoadError(`ファイルが大きすぎます（${Math.round(file.size / 1e6)}MB）。${LIMITS.bytes / 1e6}MBまで読み込めます。`);
  const bytes = async (a, n) => file.slice(a, a + n).arrayBuffer();
  const head = new DataView(await bytes(0, 20));
  if (file.size < 20 || head.getUint32(0, true) !== 0x46546c67) throw new LoadError('GLBファイルではないようです。GLB形式で保存したファイルを選んでください。');
  const jsonLen = head.getUint32(12, true), bin = 20 + jsonLen + 8;
  let g;
  try { g = JSON.parse(new TextDecoder().decode(await bytes(20, jsonLen))); } catch { throw new LoadError('ファイルがこわれているようです。もう一度保存し直してみてください。'); }
  const packed = (g.extensionsRequired || []).find((e) => /draco|meshopt|basisu/i.test(e));
  if (packed) throw new LoadError('圧縮された形式のGLBは、まだ読み込めません。圧縮なしで保存したファイルを選んでください。');

  // 1つの表（頂点の位置など）を読む。from〜count で途中だけも読める
  async function accessor(i, from = 0, count) {
    const a = g.accessors[i], n = NUM[a.type], T = COMP[a.componentType], size = T.BYTES_PER_ELEMENT * n;
    count ??= a.count - from;
    if (a.sparse || a.bufferView === undefined) throw new LoadError('この作り方のGLBは、まだ読み込めません。別のソフトで保存し直してみてください。');
    const v = g.bufferViews[a.bufferView], step = v.byteStride || size, at = bin + (v.byteOffset || 0) + (a.byteOffset || 0) + from * step;
    const raw = await bytes(at, step * (count - 1) + size);
    if (raw.byteLength < step * (count - 1) + size) throw new LoadError('ファイルが途中で切れているようです。もう一度保存し直してみてください。');
    let out;
    if (step === size) out = new T(raw);
    else { out = new T(count * n); const dv = new Uint8Array(raw), o = new Uint8Array(out.buffer); for (let k = 0; k < count; k += 1) o.set(dv.subarray(k * step, k * step + size), k * size); }
    if (!a.normalized) return out;
    const f = new Float32Array(out.length), max = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType];
    for (let k = 0; k < f.length; k += 1) f[k] = Math.max(out[k] / max, -1);
    return f;
  }

  const parts = [], world = [];
  const walk = (i, m) => {
    const n = g.nodes[i], w = mul(m, n.matrix || compose(n)); world[i] = w;
    if (n.mesh !== undefined) for (const p of g.meshes[n.mesh].primitives) if ((p.mode ?? 4) === 4 && p.attributes.POSITION !== undefined) parts.push({ p, m: w, skin: p.attributes.JOINTS_0 !== undefined && p.attributes.WEIGHTS_0 !== undefined ? n.skin : undefined });
    (n.children || []).forEach((c) => walk(c, w));
  };
  const roots = g.scenes?.[g.scene || 0]?.nodes ?? g.nodes.map((_, i) => i);
  roots.forEach((r) => walk(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]));
  if (!parts.length) throw new LoadError('ファイルの中に3Dの形が見つかりませんでした。');
  // 骨入りの形は、置き場所ではなく骨の位置で決まる（GLBの決まり）。骨ごとの行列を返す
  async function bones(part) {
    const s = g.skins?.[part.skin]; if (!s) return null;
    const inv = s.inverseBindMatrices === undefined ? null : await accessor(s.inverseBindMatrices), id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    return { mats: s.joints.map((j, k) => mul(world[j] || id, inv ? inv.subarray(k * 16, k * 16 + 16) : id)), joints: await accessor(part.p.attributes.JOINTS_0), weights: await accessor(part.p.attributes.WEIGHTS_0) };
  }
  const triCount = ({ p }) => Math.floor(g.accessors[p.indices ?? p.attributes.POSITION].count / 3);
  const triangles = parts.reduce((s, x) => s + triCount(x), 0);
  if (triangles > LIMITS.triangles) throw new LoadError(`ポリゴン数が多すぎます（${Math.round(triangles / 1e4)}万）。${LIMITS.triangles / 1e4}万まで読み込めます。`);

  const materials = (g.materials || []).map((mt) => {
    const b = mt.pbrMetallicRoughness || {}, t = b.baseColorTexture, im = t && g.textures[t.index].source, img = im !== undefined && g.images[im];
    const rm = b.metallicRoughnessTexture, ri = rm && (rm.texCoord || 0) === (t?.texCoord || 0) ? g.textures[rm.index].source : undefined;
    return { gloss: ri !== undefined && g.images[ri]?.bufferView !== undefined ? ri : null, factor: b.baseColorFactor || [1, 1, 1, 1], image: img && img.bufferView !== undefined ? im : null, uv: t?.texCoord || 0 };
  });
  const image = async (i) => { const im = g.images[i], v = g.bufferViews[im.bufferView]; return new Blob([await bytes(bin + (v.byteOffset || 0), v.byteLength)], { type: im.mimeType }); };
  return { parts, triCount, triangles, materials, accessor, bones, image };
}

function mul(a, b) { const o = new Array(16).fill(0); for (let c = 0; c < 4; c += 1) for (let r = 0; r < 4; r += 1) for (let k = 0; k < 4; k += 1) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; }
function compose({ translation: t = [0, 0, 0], rotation: [x, y, z, w] = [0, 0, 0, 1], scale: s = [1, 1, 1] }) {
  return [(1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
    2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
    2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0, t[0], t[1], t[2], 1];
}
