// FBXを読む（バイナリFBX）。形をそのまま取り出す：ポリゴンは減らさない・大きさも変えない。単位は cm、上が +Y
import { LoadError } from './glb.js';

export const LIMIT = { bytes: 300e6, triangles: 3e6 };
const text = new TextDecoder();
async function inflate(u8) { const s = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate')); return new Uint8Array(await new Response(s).arrayBuffer()); }
const KIND = { f: Float32Array, d: Float64Array, i: Int32Array, l: BigInt64Array, b: Uint8Array, c: Uint8Array };

// ファイル全体を、名前・値・子 の木にする。大きな配列は、使うときまで開かない
function tree(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf); if (u8.length < 27 || text.decode(u8.subarray(0, 18)) !== 'Kaydara FBX Binary') {
    if (/^\s*;\s*FBX/.test(text.decode(u8.subarray(0, 200)))) throw new LoadError('文字で書かれた形式のFBXは、まだ読み込めません。「バイナリ」の形式で保存し直してください。');
    throw new LoadError('FBXファイルではないようです。FBX形式で保存したファイルを選んでください。'); }
  const big = dv.getUint32(23, true) >= 7500, word = (p) => (big ? Number(dv.getBigUint64(p, true)) : dv.getUint32(p, true)), w = big ? 8 : 4; let p = 27;
  function value() {
    const t = String.fromCharCode(u8[p++]); let v;
    if (t === 'Y') { v = dv.getInt16(p, true); p += 2; } else if (t === 'C') v = u8[p++]; else if (t === 'I') { v = dv.getInt32(p, true); p += 4; } else if (t === 'F') { v = dv.getFloat32(p, true); p += 4; } else if (t === 'D') { v = dv.getFloat64(p, true); p += 8; }
    else if (t === 'L') { v = dv.getBigInt64(p, true); p += 8; } else if (t === 'S' || t === 'R') { const n = dv.getUint32(p, true); v = t === 'S' ? text.decode(u8.subarray(p + 4, p + 4 + n)) : null; p += 4 + n; }
    else if (KIND[t]) { const n = dv.getUint32(p, true), zip = dv.getUint32(p + 4, true), len = dv.getUint32(p + 8, true), at = p + 12; p = at + len; v = async () => { const raw = zip ? await inflate(u8.subarray(at, at + len)) : u8.slice(at, at + len); return new KIND[t](raw.buffer, 0, n); }; }
    else throw new LoadError('ファイルがこわれているようです。もう一度保存し直してみてください。');
    return v;
  }
  function node() {
    const end = word(p), n = word(p + w), len = u8[p + w * 3]; if (!end) { p += w * 3 + 1; return null; } if (end > u8.length) throw new LoadError('ファイルが途中で切れているようです。もう一度保存し直してみてください。');
    p += w * 3 + 1; const name = text.decode(u8.subarray(p, p + len)); p += len; const props = []; for (let i = 0; i < n; i += 1) props.push(value());
    const kids = []; while (p < end) { const k = node(); if (!k) break; kids.push(k); } p = end; return { name, props, kids };
  }
  const top = []; while (p < u8.length - 20) { const n = node(); if (!n) break; top.push(n); } return { kids: top };
}
const kid = (n, name) => n?.kids.find((k) => k.name === name), all = (n, name) => (n ? n.kids.filter((k) => k.name === name) : []);
const props = (n) => Object.fromEntries(all(kid(n, 'Properties70'), 'P').map((k) => [k.props[0], k.props.slice(4)]));

// ---- 置き場所の計算（列ごとに並べた 4×4 の行列）
const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c += 1) for (let r = 0; r < 4; r += 1) for (let k = 0; k < 4; k += 1) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const move = ([x, y, z]) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1], size = ([x, y, z]) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1], less = (v) => v.map((x) => -x);
function spin(v, order = 0) { // FBXの回し方：XYZ なら、まず X で回す
  const one = (k, d) => { const a = (d * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), m = ID.slice(), [i, j] = [[1, 2], [2, 0], [0, 1]][k]; m[i * 5] = c; m[j * 5] = c; m[i * 4 + j] = s; m[j * 4 + i] = -s; return m; };
  return ['XYZ', 'XZY', 'YZX', 'YXZ', 'ZXY', 'ZYX'][order > 5 ? 0 : order].split('').reduce((m, a) => mul(one('XYZ'.indexOf(a), v['XYZ'.indexOf(a)]), m), ID);
}
const turned = (m) => { const o = ID.slice(); for (let c = 0; c < 3; c += 1) for (let r = 0; r < 3; r += 1) o[c * 4 + r] = m[r * 4 + c]; return o; };
function place(q) {
  const v = (n, d = [0, 0, 0]) => (q[n] ? q[n].map(Number) : d), rp = v('RotationPivot'), sp = v('ScalingPivot');
  return [move(v('Lcl Translation')), move(v('RotationOffset')), move(rp), spin(v('PreRotation')), spin(v('Lcl Rotation'), q.RotationOrder?.[0]), turned(spin(v('PostRotation'))), move(less(rp)), move(v('ScalingOffset')), move(sp), size(v('Lcl Scaling', [1, 1, 1])), move(less(sp))].reduce(mul);
}

// 角ごとの値（向き・画像の位置）を取り出す道具
async function layer(geo, kind, data, index, n) {
  const l = kid(geo, kind), a = l && kid(l, data); if (!a) return null; const d = await a.props[0](), how = kid(l, 'MappingInformationType')?.props[0], ref = kid(l, 'ReferenceInformationType')?.props[0], ix = ref !== 'Direct' && kid(l, index) ? await kid(l, index).props[0]() : null;
  return (corner, vertex, poly, k) => { let i = how === 'ByPolygonVertex' ? corner : how === 'ByPolygon' ? poly : how === 'AllSame' ? 0 : vertex; if (ix) i = ix[i]; return i < 0 ? 0 : d[i * n + k] || 0; };
}

// 読む。返すのは { positions, normals, uvs（角ごと・三角形3つずつ）, triangles, size, names }
export async function readFBX(file, note = () => {}) {
  if (file.size > LIMIT.bytes) throw new LoadError(`ファイルが大きすぎます（${Math.round(file.size / 1e6)}MB）。${LIMIT.bytes / 1e6}MBまで読み込めます。`);
  const top = tree(await file.arrayBuffer()), objs = kid(top, 'Objects'), set = props(kid(top, 'GlobalSettings')), val = (n, d) => Number(set[n]?.[0] ?? d); if (!objs) throw new LoadError('ファイルの中に3Dの形が見つかりませんでした。');
  const id = (n) => String(n.props[0]), models = new Map(all(objs, 'Model').map((m) => [id(m), m])), geos = new Map(all(objs, 'Geometry').filter((g) => kid(g, 'Vertices') && kid(g, 'PolygonVertexIndex')).map((g) => [id(g), g])), up = new Map(), pairs = [];
  for (const c of all(kid(top, 'Connections'), 'C')) { const [, a, b] = c.props.map(String); if (models.has(a) && models.has(b)) up.set(a, b); else if (geos.has(a) && models.has(b)) pairs.push([geos.get(a), b]); }
  // 上と前の向きを、Yが上・Zが手前にそろえる
  const axis = (n, d) => [val(`${n}Axis`, d), val(`${n}AxisSign`, 1)], [u, us] = axis('Up', 1), [f, fs] = axis('Front', 2), [c, cs] = axis('Coord', 0), unit = val('UnitScaleFactor', 1), base = new Array(16).fill(0); base[15] = 1; base[c * 4] = cs * unit; base[u * 4 + 1] = us * unit; base[f * 4 + 2] = fs * unit;
  const world = (i, deep = 0) => { const m = place(props(models.get(i))), p = up.get(i); return p && deep < 99 ? mul(world(p, deep + 1), m) : m; };
  const parts = []; let total = 0;
  for (const [g, m] of pairs) { const ix = await kid(g, 'PolygonVertexIndex').props[0](); let t = 0, n = 0; for (const v of ix) { n += 1; if (v < 0) { t += Math.max(0, n - 2); n = 0; } } total += t; parts.push({ g, m, ix, t }); }
  if (!total) throw new LoadError('ファイルの中に3Dの形が見つかりませんでした。'); if (total > LIMIT.triangles) throw new LoadError(`ポリゴン数が多すぎます（${Math.round(total / 1e4)}万）。${LIMIT.triangles / 1e4}万まで読み込めます。`);
  const P = new Float32Array(total * 9), N = new Float32Array(total * 9), U = new Float32Array(total * 6); let o = 0, hasUV = false; const names = [];
  for (const [i, { g, m, ix }] of parts.entries()) {
    note(i / parts.length); const q = props(models.get(m)), v3 = (n, d) => (q[n] ? q[n].map(Number) : d), M = mul(mul(base, world(m)), [move(v3('GeometricTranslation', [0, 0, 0])), spin(v3('GeometricRotation', [0, 0, 0])), size(v3('GeometricScaling', [1, 1, 1]))].reduce(mul));
    names.push(String(models.get(m).props[1]).split('\0')[0]); const V = await kid(g, 'Vertices').props[0](), nor = await layer(g, 'LayerElementNormal', 'Normals', 'NormalsIndex', 3), uv = await layer(g, 'LayerElementUV', 'UV', 'UVIndex', 2); if (uv) hasUV = true;
    const det = M[0] * (M[5] * M[10] - M[9] * M[6]) - M[4] * (M[1] * M[10] - M[9] * M[2]) + M[8] * (M[1] * M[6] - M[5] * M[2]), flip = det < 0; // 裏返しに置かれた形は、面の並びを直す
    const cof = [M[5] * M[10] - M[9] * M[6], M[9] * M[2] - M[1] * M[10], M[1] * M[6] - M[5] * M[2], M[8] * M[6] - M[4] * M[10], M[0] * M[10] - M[8] * M[2], M[4] * M[2] - M[0] * M[6], M[4] * M[9] - M[8] * M[5], M[8] * M[1] - M[0] * M[9], M[0] * M[5] - M[4] * M[1]].map((x) => (flip ? -x : x));
    const corner = (k, poly) => { const v = ix[k] < 0 ? ~ix[k] : ix[k], x = V[v * 3], y = V[v * 3 + 1], z = V[v * 3 + 2]; for (let r = 0; r < 3; r += 1) P[o * 3 + r] = M[r] * x + M[4 + r] * y + M[8 + r] * z + M[12 + r];
      if (nor) { const a = nor(k, v, poly, 0), b = nor(k, v, poly, 1), c2 = nor(k, v, poly, 2), t = [0, 1, 2].map((r) => cof[r] * a + cof[3 + r] * b + cof[6 + r] * c2), l = Math.hypot(...t) || 1; for (let r = 0; r < 3; r += 1) N[o * 3 + r] = t[r] / l; }
      if (uv) { U[o * 2] = uv(k, v, poly, 0); U[o * 2 + 1] = uv(k, v, poly, 1); } o += 1; };
    let s = 0, poly = 0; for (let k = 0; k < ix.length; k += 1) if (ix[k] < 0) { for (let j = s + 1; j < k; j += 1) { const at = o; corner(s, poly); corner(flip ? j + 1 : j, poly); corner(flip ? j : j + 1, poly);
      if (!nor) { const e = (x) => [0, 1, 2].map((r) => P[(at + x) * 3 + r] - P[at * 3 + r]), [a, b] = [e(1), e(2)], t = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.hypot(...t) || 1; for (let x = 0; x < 9; x += 1) N[at * 3 + x] = t[x % 3] / l; } } s = k + 1; poly += 1; }
  }
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < P.length; i += 1) { const k = i % 3; if (P[i] < lo[k]) lo[k] = P[i]; if (P[i] > hi[k]) hi[k] = P[i]; } if (!Number.isFinite(lo[0] + hi[0] + lo[1] + hi[1] + lo[2] + hi[2])) throw new LoadError('ファイルがこわれているようです。もう一度保存し直してみてください。');
  return { positions: P, normals: N, uvs: U, hasUV, triangles: total, lo, hi, names: [...new Set([...[...models.values()].map((m) => String(m.props[1]).split('\0')[0])])] };
}
