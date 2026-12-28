// 元素騎士UGC用のFBX書き出し（バイナリFBX 7.4）。外部ライブラリなし・ブラウザだけで動く。
//
// 出力の構造は、公式サンプル（sword_sample.fbx）と、公式Webで表示できたFBXに合わせている：
//   ugc_item_root（Null）→ メッシュ1つ → 材質1つ → 画像1枚（画像はFBXに埋め込まない）
//   カメラ・ライト・アニメーションは入れない。
//
// 座標：Yが上、単位はcm（Three.js と同じ向き）。右手武器は、握る位置が原点、刃先が +Y、刃の幅が Z、厚みが X。

import { BONES } from './wear.js';

// 型を指定する小さな入れ物
const I = (v) => ({ t: 'I', v });
const L = (v) => ({ t: 'L', v: BigInt(v) });
const D = (v) => ({ t: 'D', v });
const C = (v) => ({ t: 'C', v });
const S = (v) => ({ t: 'S', v: utf8(v) });
const R = (v) => ({ t: 'R', v });
const Ai = (v) => ({ t: 'i', v: v instanceof Int32Array ? v : Int32Array.from(v) });
const Ad = (v) => ({ t: 'd', v: v instanceof Float64Array ? v : Float64Array.from(v) });
const N = (name, props = [], kids = []) => ({ name, props, kids });
// FBXの名前は「名前 \0 \1 種類」の形で入れる
const named = (name, cls) => S(`${name}\u0000\u0001${cls}`);

const encoder = new TextEncoder();
function utf8(s) { return encoder.encode(s); }

const P = (name, type, sub, flags, ...vals) => N('P', [S(name), S(type), S(sub), S(flags), ...vals]);
const int = (n, v) => P(n, 'int', 'Integer', '', I(v));
const bool = (n, v) => P(n, 'bool', '', '', I(v));
const en = (n, v) => P(n, 'enum', '', '', I(v));
const dbl = (n, v) => P(n, 'double', 'Number', '', D(v));
const vec = (n, x, y, z) => P(n, 'Vector3D', 'Vector', '', D(x), D(y), D(z));
const rgb = (n, x, y, z) => P(n, 'ColorRGB', 'Color', '', D(x), D(y), D(z));
const col = (n, x, y, z) => P(n, 'Color', '', 'A', D(x), D(y), D(z));
const num = (n, v) => P(n, 'Number', '', 'A', D(v));
const str = (n, v, sub = '') => P(n, 'KString', sub, '', S(v));
const lcl = (n, x, y, z) => P(n, n, '', 'A', D(x), D(y), D(z));
const props70 = (...p) => N('Properties70', [], p);

const FILE_ID = Uint8Array.from([0x28, 0xb3, 0x2a, 0xeb, 0xb6, 0x24, 0xcc, 0xc2, 0xbf, 0xc8, 0xb0, 0x2a, 0xa9, 0x2b, 0xfc, 0xf1]);
const FOOT_ID = Uint8Array.from([0xfa, 0xbc, 0xab, 0x09, 0xd0, 0xc8, 0xd4, 0x66, 0xb1, 0x76, 0xfb, 0x83, 0x1c, 0xf7, 0x26, 0x7e]);
const FOOT_MAGIC = Uint8Array.from([0xf8, 0x5a, 0x8c, 0x6a, 0xde, 0xf5, 0xd9, 0x7e, 0xec, 0xe9, 0x0c, 0xe3, 0x75, 0x8f, 0x29, 0x0b]);
const VERSION = 7400;
const APP = 'Doripedia UGC';

function modelTemplate() {
  const z3 = (n) => vec(n, 0, 0, 0), o3 = (n) => vec(n, 1, 1, 1);
  const xyz = (f, base, v) => ['X', 'Y', 'Z'].map((a) => f(base + a, v));
  return [
    en('QuaternionInterpolate', 0), z3('RotationOffset'), z3('RotationPivot'), z3('ScalingOffset'), z3('ScalingPivot'),
    bool('TranslationActive', 0), z3('TranslationMin'), z3('TranslationMax'), ...xyz(bool, 'TranslationMin', 0), ...xyz(bool, 'TranslationMax', 0),
    en('RotationOrder', 0), bool('RotationSpaceForLimitOnly', 0), ...xyz(dbl, 'RotationStiffness', 0), dbl('AxisLen', 10),
    z3('PreRotation'), z3('PostRotation'), bool('RotationActive', 0), z3('RotationMin'), z3('RotationMax'),
    ...xyz(bool, 'RotationMin', 0), ...xyz(bool, 'RotationMax', 0), en('InheritType', 0),
    bool('ScalingActive', 0), z3('ScalingMin'), o3('ScalingMax'), ...xyz(bool, 'ScalingMin', 0), ...xyz(bool, 'ScalingMax', 0),
    z3('GeometricTranslation'), z3('GeometricRotation'), o3('GeometricScaling'),
    ...xyz(dbl, 'MinDampRange', 0), ...xyz(dbl, 'MaxDampRange', 0), ...xyz(dbl, 'MinDampStrength', 0), ...xyz(dbl, 'MaxDampStrength', 0), ...xyz(dbl, 'PreferedAngle', 0),
    P('LookAtProperty', 'object', '', ''), P('UpVectorProperty', 'object', '', ''),
    bool('Show', 1), bool('NegativePercentShapeSupport', 1), int('DefaultAttributeIndex', -1), bool('Freeze', 0), bool('LODBox', 0),
    lcl('Lcl Translation', 0, 0, 0), lcl('Lcl Rotation', 0, 0, 0), lcl('Lcl Scaling', 1, 1, 1),
    P('Visibility', 'Visibility', '', 'A', D(1)), P('Visibility Inheritance', 'Visibility Inheritance', '', '', I(1)),
  ];
}

function definitions() {
  const type = (name, count, tpl, list) => N('ObjectType', [S(name)], [N('Count', [I(count)]), ...(tpl ? [N('PropertyTemplate', [S(tpl)], [props70(...list)])] : [])]);
  return N('Definitions', [], [
    N('Version', [I(100)]), N('Count', [I(8)]),
    type('GlobalSettings', 1),
    type('NodeAttribute', 1, 'FbxNull', [rgb('Color', 0.8, 0.8, 0.8), dbl('Size', 100), en('Look', 1)]),
    type('Geometry', 1, 'FbxMesh', [rgb('Color', 0.8, 0.8, 0.8), vec('BBoxMin', 0, 0, 0), vec('BBoxMax', 0, 0, 0), bool('Primary Visibility', 1), bool('Casts Shadows', 1), bool('Receive Shadows', 1)]),
    type('Model', 2, 'FbxNode', modelTemplate()),
    type('Material', 1, 'FbxSurfacePhong', [
      str('ShadingModel', 'Phong'), bool('MultiLayer', 0), col('EmissiveColor', 0, 0, 0), num('EmissiveFactor', 1), col('AmbientColor', 0.2, 0.2, 0.2), num('AmbientFactor', 1),
      col('DiffuseColor', 0.8, 0.8, 0.8), num('DiffuseFactor', 1), col('TransparentColor', 0, 0, 0), num('TransparencyFactor', 0), num('Opacity', 1),
      vec('NormalMap', 0, 0, 0), vec('Bump', 0, 0, 0), dbl('BumpFactor', 1), rgb('DisplacementColor', 0, 0, 0), dbl('DisplacementFactor', 1), rgb('VectorDisplacementColor', 0, 0, 0), dbl('VectorDisplacementFactor', 1),
      col('SpecularColor', 0.2, 0.2, 0.2), num('SpecularFactor', 1), num('Shininess', 20), num('ShininessExponent', 20), col('ReflectionColor', 0, 0, 0), num('ReflectionFactor', 1)]),
    type('Texture', 1, 'FbxFileTexture', [
      en('TextureTypeUse', 0), en('AlphaSource', 2), dbl('Texture alpha', 1), bool('PremultiplyAlpha', 1), en('CurrentTextureBlendMode', 1), en('CurrentMappingType', 0), str('UVSet', 'default'),
      en('WrapModeU', 0), en('WrapModeV', 0), bool('UVSwap', 0), vec('Translation', 0, 0, 0), vec('Rotation', 0, 0, 0), vec('Scaling', 1, 1, 1), vec('TextureRotationPivot', 0, 0, 0), vec('TextureScalingPivot', 0, 0, 0), bool('UseMaterial', 0), bool('UseMipMap', 0)]),
    type('Video', 1, 'FbxVideo', [
      int('Width', 0), int('Height', 0), str('Path', '', 'Url'), en('AccessMode', 0), int('StartFrame', 0), int('StopFrame', 0), P('Offset', 'KTime', 'Time', '', L(0)), dbl('PlaySpeed', 0),
      bool('FreeRunning', 0), bool('Loop', 0), en('InterlaceMode', 0), bool('ImageSequence', 0), int('ImageSequenceOffset', 0), dbl('FrameRate', 0), int('LastFrame', 0)]),
  ]);
}

// 三角形の辺（同じ辺は1回だけ）。値は「その辺が始まる角」の通し番号
function edgeList(index) {
  const seen = new Set(), out = [];
  for (let i = 0; i < index.length; i += 1) {
    const a = index[i], b = index[i % 3 === 2 ? i - 2 : i + 1];
    const k = a < b ? `${a}_${b}` : `${b}_${a}`;
    if (!seen.has(k)) { seen.add(k); out.push(i); }
  }
  return out;
}

// mesh: { positions:[x,y,z…]（cm）, index:[三角形の頂点番号…], normals:[角ごと x,y,z…], uvs:[角ごと u,v…（vは下が0）] }
function buildTree(mesh, { name, textureFile }) {
  const { positions, index, normals, uvs } = mesh;
  if (index.length % 3 || normals.length !== index.length * 3 || uvs.length !== index.length * 2) throw new Error('メッシュのデータの数が合っていません');
  const id = { nul: 138277347, geo: 162218169, mesh: 917919213, root: 155859126, mtl: 76153475, tex: 743712148, vid: 54549461 };

  // 面の最後の頂点は「-番号-1」で書く決まり
  const poly = Int32Array.from(index, (v, i) => (i % 3 === 2 ? -v - 1 : v));
  // 同じUVはまとめる
  const uvMap = new Map(), uvOut = [], uvIdx = new Int32Array(index.length);
  for (let i = 0; i < index.length; i += 1) {
    const u = uvs[i * 2], v = uvs[i * 2 + 1], k = `${u},${v}`;
    if (!uvMap.has(k)) { uvMap.set(k, uvOut.length / 2); uvOut.push(u, v); }
    uvIdx[i] = uvMap.get(k);
  }
  const layer = (kind, label, mapping, ref, ...data) => N(kind, [I(0)], [N('Version', [I(101)]), N('Name', [S(label)]), N('MappingInformationType', [S(mapping)]), N('ReferenceInformationType', [S(ref)]), ...data]);
  const layerRef = (t) => N('LayerElement', [], [N('Type', [S(t)]), N('TypedIndex', [I(0)])]);
  const now = new Date();
  const dt = '01/01/1970 00:00:00.000';

  return [
    N('FBXHeaderExtension', [], [
      N('FBXHeaderVersion', [I(1003)]), N('FBXVersion', [I(VERSION)]), N('EncryptionType', [I(0)]),
      N('CreationTimeStamp', [], [N('Version', [I(1000)]), N('Year', [I(now.getFullYear())]), N('Month', [I(now.getMonth() + 1)]), N('Day', [I(now.getDate())]), N('Hour', [I(now.getHours())]), N('Minute', [I(now.getMinutes())]), N('Second', [I(now.getSeconds())]), N('Millisecond', [I(now.getMilliseconds())])]),
      N('Creator', [S(APP)]),
      N('SceneInfo', [named('GlobalInfo', 'SceneInfo'), S('UserData')], [
        N('Type', [S('UserData')]), N('Version', [I(100)]),
        N('MetaData', [], [N('Version', [I(100)]), ...['Title', 'Subject', 'Author', 'Keywords', 'Revision', 'Comment'].map((k) => N(k, [S('')]))]),
        props70(
          str('DocumentUrl', '/foobar.fbx', 'Url'), str('SrcDocumentUrl', '/foobar.fbx', 'Url'),
          P('Original', 'Compound', '', ''), str('Original|ApplicationVendor', APP), str('Original|ApplicationName', APP), str('Original|ApplicationVersion', '1.0'), P('Original|DateTime_GMT', 'DateTime', '', '', S(dt)), str('Original|FileName', '/foobar.fbx'),
          P('LastSaved', 'Compound', '', ''), str('LastSaved|ApplicationVendor', APP), str('LastSaved|ApplicationName', APP), str('LastSaved|ApplicationVersion', '1.0'), P('LastSaved|DateTime_GMT', 'DateTime', '', '', S(dt)),
        ),
      ]),
    ]),
    N('FileId', [R(FILE_ID)]),
    N('CreationTime', [S('1970-01-01 10:00:00:000')]),
    N('Creator', [S(APP)]),
    N('GlobalSettings', [], [N('Version', [I(1000)]), props70(
      int('UpAxis', 1), int('UpAxisSign', 1), int('FrontAxis', 2), int('FrontAxisSign', 1), int('CoordAxis', 0), int('CoordAxisSign', 1), int('OriginalUpAxis', -1), int('OriginalUpAxisSign', 1),
      dbl('UnitScaleFactor', 1), dbl('OriginalUnitScaleFactor', 1), rgb('AmbientColor', 0, 0, 0), str('DefaultCamera', 'Producer Perspective'),
      en('TimeMode', 11), P('TimeSpanStart', 'KTime', 'Time', '', L(0)), P('TimeSpanStop', 'KTime', 'Time', '', L(46186158000)), dbl('CustomFrameRate', 24),
    )]),
    N('Documents', [], [N('Count', [I(1)]), N('Document', [L(25846587), S('Scene'), S('Scene')], [props70(P('SourceObject', 'object', '', ''), str('ActiveAnimStackName', '')), N('RootNode', [L(0)])])]),
    N('References'),
    definitions(),
    N('Objects', [], [
      N('NodeAttribute', [L(id.nul), named('ugc_item_root', 'NodeAttribute'), S('Null')], [N('TypeFlags', [S('Null')]), props70()]),
      N('Geometry', [L(id.geo), named(`${name}_mesh`, 'Geometry'), S('Mesh')], [
        props70(), N('GeometryVersion', [I(124)]),
        N('Vertices', [Ad(positions)]), N('PolygonVertexIndex', [Ai(poly)]), N('Edges', [Ai(edgeList(index))]),
        layer('LayerElementNormal', '', 'ByPolygonVertex', 'Direct', N('Normals', [Ad(normals)])),
        // 頂点カラーは白（公式の表示では、ここの色が画像の色に掛け合わされる）
        layer('LayerElementColor', 'colorSet1', 'ByPolygonVertex', 'IndexToDirect', N('Colors', [Ad([1, 1, 1, 1])]), N('ColorIndex', [Ai(new Int32Array(index.length))])),
        layer('LayerElementUV', 'map1', 'ByPolygonVertex', 'IndexToDirect', N('UV', [Ad(uvOut)]), N('UVIndex', [Ai(uvIdx)])),
        layer('LayerElementMaterial', '', 'AllSame', 'IndexToDirect', N('Materials', [Ai([0])])),
        N('Layer', [I(0)], [N('Version', [I(100)]), layerRef('LayerElementNormal'), layerRef('LayerElementColor'), layerRef('LayerElementUV'), layerRef('LayerElementMaterial')]),
      ]),
      ...[[id.mesh, `${name}_mesh`, 'Mesh'], [id.root, 'ugc_item_root', 'Null']].map(([i, n, t]) => N('Model', [L(i), named(n, 'Model'), S(t)], [
        N('Version', [I(232)]), props70(int('DefaultAttributeIndex', 0), en('InheritType', 1)),
        N('MultiLayer', [I(0)]), N('MultiTake', [I(0)]), N('Shading', [C(true)]), N('Culling', [S('CullingOff')]),
      ])),
      N('Material', [L(id.mtl), named(`${name}_mtl`, 'Material'), S('')], [
        N('Version', [I(102)]), N('ShadingModel', [S('Phong')]), N('MultiLayer', [I(0)]),
        props70(col('DiffuseColor', 1, 1, 1), col('AmbientColor', 0.05, 0.05, 0.05), num('AmbientFactor', 0), col('SpecularColor', 1, 1, 1), num('SpecularFactor', 0.25), num('Shininess', 20), num('ShininessExponent', 20), col('ReflectionColor', 1, 1, 1), num('ReflectionFactor', 0)),
      ]),
      N('Texture', [L(id.tex), named('base_color_texture', 'Texture'), S('')], [
        N('Type', [S('TextureVideoClip')]), N('Version', [I(202)]), N('TextureName', [named('base_color_texture', 'Texture')]), N('Media', [named(textureFile, 'Video')]),
        N('FileName', [S(textureFile)]), N('RelativeFilename', [S(textureFile)]), props70(bool('UseMaterial', 1)),
      ]),
      N('Video', [L(id.vid), named(textureFile, 'Video'), S('Clip')], [
        N('Type', [S('Clip')]), props70(str('Path', textureFile, 'Url')), N('UseMipMap', [I(0)]), N('Filename', [S(textureFile)]), N('RelativeFilename', [S(textureFile)]),
      ]),
    ]),
    N('Connections', [], [
      [id.mesh, id.root], [id.root, 0], [id.geo, id.mesh], [id.nul, id.root], [id.mtl, id.mesh], [id.tex, id.mtl, 'DiffuseColor'], [id.vid, id.tex],
    ].map(([a, b, p]) => N('C', [S(p ? 'OP' : 'OO'), L(a), L(b), ...(p ? [S(p)] : [])]))),
    N('Takes', [], [N('Current', [S('')])]),
  ];
}

// ---------- バイナリ化 ----------
const ARRAY = { i: 4, d: 8 };

async function deflate(bytes) {
  if (typeof CompressionStream === 'undefined') return null; // 古いブラウザでは圧縮しない（FBXとしては正しい）
  const st = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(st).arrayBuffer());
}

function arrayBytes({ t, v }) {
  const out = new Uint8Array(v.length * ARRAY[t]), dv = new DataView(out.buffer);
  for (let i = 0; i < v.length; i += 1) t === 'i' ? dv.setInt32(i * 4, v[i], true) : dv.setFloat64(i * 8, v[i], true);
  return out;
}

async function encodeProp(p) {
  const { t, v } = p;
  let out, dv;
  const make = (n) => { out = new Uint8Array(1 + n); out[0] = t.charCodeAt(0); dv = new DataView(out.buffer); };
  if (t === 'I') { make(4); dv.setInt32(1, v, true); }
  else if (t === 'L') { make(8); dv.setBigInt64(1, v, true); }
  else if (t === 'D') { make(8); dv.setFloat64(1, v, true); }
  else if (t === 'C') { make(1); out[1] = v ? 1 : 0; }
  else if (t === 'S' || t === 'R') { make(4 + v.length); dv.setUint32(1, v.length, true); out.set(v, 5); }
  else {
    const raw = arrayBytes(p);
    const zip = raw.length > 128 ? await deflate(raw) : null;
    const body = zip || raw;
    make(12 + body.length);
    dv.setUint32(1, v.length, true); dv.setUint32(5, zip ? 1 : 0, true); dv.setUint32(9, body.length, true);
    out.set(body, 13);
  }
  return out;
}

const SENTINEL = 13; // 子の終わりを示す空白の長さ（7.4）
// 子が無くても終わりの空白を書く要素（Blender の書き出しと同じ）
const ALWAYS_BLOCK = new Set(['Properties70', 'References', 'AnimationStack', 'AnimationLayer']);

async function prepare(n) {
  const name = utf8(n.name);
  const props = await Promise.all(n.props.map(encodeProp));
  const kids = [];
  for (const k of n.kids) kids.push(await prepare(k));
  const plen = props.reduce((a, b) => a + b.length, 0);
  const block = kids.length > 0 || (n.props.length === 0) || ALWAYS_BLOCK.has(n.name);
  const size = 13 + name.length + plen + kids.reduce((a, b) => a + b.size, 0) + (block ? SENTINEL : 0);
  return { name, props, plen, kids, block, size };
}

// 身体・足：公式サンプル（f_body_sample.fbx）と同じ骨組みを付ける。メッシュと ch1:skeleton は、どちらも一番上に置く（ugc_item_root は使わない）
function addSkin(tree, { bi, bw }, name) {
  const top = (n) => tree.find((x) => x.name === n), objs = top('Objects').kids, cons = top('Connections').kids, defs = top('Definitions').kids;
  const G = 138277347, GEO = 162218169, MESH = 917919213, ROOT = 155859126, id = (g, i = 0) => 300000000 + g * 1000 + i, link = (a, b) => cons.push(N('C', [S('OO'), L(a), L(b)]));
  const at = {}, full = BONES.map(([n, p, t]) => { at[n] = t.map((v, k) => v + (p ? at[p][k] : 0)); return at[n]; }), move = (x, y, z) => Ad([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]), none = move(0, 0, 0);
  for (const o of objs) if ((o.props[0].v === BigInt(G) || o.props[0].v === BigInt(ROOT))) o.props[1] = named('ch1:skeleton', o.name);
  const gone = cons.findIndex((c) => c.props[1].v === BigInt(MESH) && c.props[2].v === BigInt(ROOT)); cons[gone] = N('C', [S('OO'), L(MESH), L(0)]);
  const info = [N('MultiLayer', [I(0)]), N('MultiTake', [I(0)]), N('Shading', [C(true)]), N('Culling', [S('CullingOff')])];
  objs.push(N('Deformer', [L(id(3)), named('ch1:skeleton', 'Deformer'), S('Skin')], [N('Version', [I(101)]), N('Link_DeformAcuracy', [D(50)])])); link(id(3), GEO);
  BONES.forEach(([n, p, t], b) => {
    objs.push(N('Model', [L(id(1, b)), named(`ch1:${n}`, 'Model'), S('LimbNode')], [N('Version', [I(232)]), props70(lcl('Lcl Translation', ...t), int('DefaultAttributeIndex', 0), en('InheritType', 1)), ...info]));
    objs.push(N('NodeAttribute', [L(id(2, b)), named(`ch1:${n}`, 'NodeAttribute'), S('LimbNode')], [N('TypeFlags', [S('Skeleton')]), props70(dbl('Size', 3.3))]));
    const ix = [], w = []; for (let v = 0; v < bi.length / 4; v += 1) { let g = 0; for (let j = 0; j < 4; j += 1) if (bi[v * 4 + j] === b) g += bw[v * 4 + j]; if (g > 0) { ix.push(v); w.push(g); } }
    const [x, y, z] = full[b];
    objs.push(N('Deformer', [L(id(4, b)), named(`ch1:${n}`, 'SubDeformer'), S('Cluster')], [N('Version', [I(100)]), N('UserData', [S(''), S('')]), ...(ix.length ? [N('Indexes', [Ai(ix)]), N('Weights', [Ad(w)])] : []), N('Transform', [move(-x, -y, -z)]), N('TransformLink', [move(x, y, z)]), N('TransformAssociateModel', [none])]));
    link(id(1, b), p ? id(1, BONES.findIndex((q) => q[0] === p)) : ROOT); link(id(2, b), id(1, b)); link(id(4, b), id(3)); link(id(1, b), id(4, b));
  });
  const node = (i, m) => N('PoseNode', [], [N('Node', [L(i)]), N('Matrix', [m])]);
  objs.push(N('Pose', [L(id(5)), named(name, 'Pose'), S('BindPose')], [N('Type', [S('BindPose')]), N('Version', [I(100)]), N('NbPoseNodes', [I(BONES.length + 2)]), node(MESH, none), node(ROOT, none), ...full.map((p, b) => node(id(1, b), move(...p)))]));
  const type = (n, c) => N('ObjectType', [S(n)], [N('Count', [I(c)])]), set = (n, c) => { const t = defs.find((d) => d.name === 'ObjectType' && new TextDecoder().decode(d.props[0].v) === n); t.kids[0] = N('Count', [I(c)]); };
  set('Model', BONES.length + 2); set('NodeAttribute', BONES.length + 1); defs.push(type('Deformer', BONES.length + 1), type('Pose', 1)); defs.find((d) => d.name === 'Count').props[0] = I(8 + BONES.length * 3 + 2);
}

export async function writeFBX(mesh, opts) {
  const nodes = [];
  const tree = buildTree(mesh, opts); if (mesh.skin) addSkin(tree, mesh.skin, opts.name);
  for (const n of tree) nodes.push(await prepare(n));
  const bodyEnd = 27 + nodes.reduce((a, b) => a + b.size, 0) + SENTINEL;
  const afterId = bodyEnd + 16 + 4;
  const pad = 16 - (afterId % 16);
  const out = new Uint8Array(afterId + pad + 4 + 120 + 16), dv = new DataView(out.buffer);
  out.set(utf8('Kaydara FBX Binary  '), 0); out[21] = 0x1a; dv.setUint32(23, VERSION, true);
  let p = 27;
  const put = (n) => {
    dv.setUint32(p, p + n.size, true); dv.setUint32(p + 4, n.props.length, true); dv.setUint32(p + 8, n.plen, true);
    out[p + 12] = n.name.length; out.set(n.name, p + 13); p += 13 + n.name.length;
    for (const b of n.props) { out.set(b, p); p += b.length; }
    for (const k of n.kids) put(k);
    if (n.block) p += SENTINEL;
  };
  nodes.forEach(put);
  p += SENTINEL;
  out.set(FOOT_ID, p); p += 16 + 4 + pad;
  dv.setUint32(p, VERSION, true); p += 4 + 120;
  out.set(FOOT_MAGIC, p);
  return out;
}
