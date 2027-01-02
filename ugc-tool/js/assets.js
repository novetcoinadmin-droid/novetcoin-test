// 形のデータと画像を読み込む。どの形も同じ入れ物 { mesh:{positions,index,normals,uvs}, canvas } にそろえる
import { buildSword, paintSword } from './sword.js';
import { buildWings, paintWings } from './wings.js';
import { placeMesh } from './place.js';
import { BASICS, buildBasic } from './basics.js';
import { GEAR, toRaw, isCloth, isBack } from './gear.js';
import { makeCloth } from './cloth.js';
import { makeBack } from './back.js';
import { WEAR, buildWear, renew, toSaved, fromSaved } from './wear.js';
import { getFile, putFile } from './store.js';
import { isAcc, accMesh, accPaint } from './acc.js';
import { isBag, heldAs } from './data.js';

const TEMPLATE = new Set(['staff', 'shield', 'wagasa', 'hat', 'pauldron', 'katana']);
export const canFlip = (id) => /^f\d/.test(id) || TEMPLATE.has(id) || GEAR.has(id); // 自動で置いた形は、向きを逆にできる
let samples;
const cache = new Map();
const loadSamples = () => (samples ||= fetch('./body/samples.json').then((r) => r.json()));
export const loadMannequin = () => fetch('./body/mannequin.json').then((r) => r.json());

export function loadAsset(id) {
  if (!cache.has(id)) cache.set(id, load(id));
  return cache.get(id);
}

// 手さげ：左手の取り付け位置の向き（公式の立ち姿）と、体の向きの間を直す。位置・向きのつまみが、画面の左右・上下・前後と合う
const LHAND = [[0.96926, -0.10203, -0.22387], [-0.16764, 0.39212, -0.90451], [0.18007, 0.91424, 0.36296]];
const toBody = ([x, y, z]) => LHAND.map((r) => r[0] * x + r[1] * y + r[2] * z), toHand = ([x, y, z]) => [0, 1, 2].map((k) => LHAND[0][k] * x + LHAND[1][k] * y + LHAND[2][k] * z);
const each = (a, f) => { const o = []; for (let i = 0; i < a.length; i += 3) o.push(...f([a[i], a[i + 1], a[i + 2]])); return o; }, seat = (it) => (isBag(it) ? toHand : (v) => v);
// 装備（items の1つ）の形と画像。読み込んだファイルは、部位と武器の種類に合わせて置き直す
const placed = new Map();
export async function assetOf(it, slot) {
  const a = await loadAsset(it.asset);
  const bag = isBag(it), k = [it.asset, slot, heldAs(it), !!it.flip].join('|');
  if (!a.raw) { let b = a; if (bag && a.mesh) { if (!placed.has(k)) placed.set(k, { ...a, mesh: { ...a.mesh, positions: each(a.mesh.positions, toBody), normals: each(a.mesh.normals, toBody) } }); b = placed.get(k); } return live.has(it.asset) ? { ...b, canvas: live.get(it.asset), rich: null } : b; } // もう手の向きで置いてある形は、体の向きに直して扱う
  if (!placed.has(k)) { if (placed.size > 12) placed.clear(); placed.set(k, { ...a, mesh: placeMesh(a.raw, slot, heldAs(it), it.flip) }); }
  return placed.get(k);
}
// 軽くし終わった素材を登録する
//   image＝くっきりした絵、rich＝それに陰影とつやを描き込んだ絵（無い形もある）
export async function addFile({ mesh, image, rich, before, src }) {
  const id = `f${Date.now()}`, data = { mesh, image, rich, before };
  cache.set(id, Promise.resolve({ ...fromFile(data), src }));
  await putFile(id, data).catch((e) => console.warn('端末に残せませんでした', e)); // 残せなくても、今の画面では使える
  return id;
}
// 絵に合わせて作った形を登録する。もう置き場所が決まっているので、自動配置はしない
export async function addMade({ mesh, image, rich, own = true }, keep = true) { // keep：つまみを動かしている間の形は、端末に残さない
  const id = `m${Date.now()}`, data = { mesh, image, rich, own }; cache.set(id, Promise.resolve(fromMade(data))); if (!keep) return id;
  await putFile(id, { ...data, mesh: await toSaved(mesh) }).catch((e) => console.warn('端末に残せませんでした', e)); return id;
}
// 形はそのままで、絵だけを塗り直したもの。つまみを動かしている間は live に仮置きし、手を離したら新しい素材として残す
const live = new Map();
const toCanvas = (image) => { const c = document.createElement('canvas'); c.width = c.height = 512; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(image), 512, 512), 0, 0); return c; };
export function setLive(id, image) { if (image) live.set(id, toCanvas(image)); else live.delete(id); }
export async function addSkin(from, image) {
  const old = await loadAsset(from), id = `m${Date.now()}`; cache.set(id, Promise.resolve({ ...old, canvas: toCanvas(image), rich: null }));
  await putFile(id, { mesh: await toSaved(old.mesh), image }).catch((e) => console.warn('端末に残せませんでした', e)); return id;
}
// 共有ライブラリの形を使う。色と模様は無いので、無地の画像を付ける。元が消えても困らないように、写しを作る
export async function addShared({ mesh: got }) { const mesh = await renew(await fromSaved(got)), c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d'); x.fillStyle = '#e4e7ee'; x.fillRect(0, 0, 512, 512); return addMade({ mesh, image: x.getImageData(0, 0, 512, 512).data }); }
function fromMade(d) { const { raw, canvas, rich } = fromFile(d); return { mesh: Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.from(v)])), canvas, rich, own: d.own !== false, solo: true }; }
function fromFile({ mesh, image, rich, before }) {
  return { raw: mesh, canvas: toCanvas(image), rich: rich ? toCanvas(rich) : null, own: true, before };
}
async function load(id) {
  const canvas = document.createElement('canvas');
  if (id === 'sword') { paintSword(canvas); return { mesh: buildSword(), canvas, own: true }; }
  if (/^m\d/.test(id)) { const d = await getFile(id); if (!d) throw new Error('この形は端末に残っていません'); const a = fromMade(d); return { ...a, mesh: await renew(await fromSaved(a.mesh)) }; }
  if (/^f\d/.test(id)) { const d = await getFile(id); if (!d) throw new Error('この素材は端末に残っていません'); return fromFile(d); }
  if (isAcc(id)) return { mesh: accMesh(id), canvas: accPaint(id), own: true, solo: true };
  if (id === 'wings') { paintWings(canvas); return { mesh: buildWings(), canvas, own: true }; }
  if (WEAR.has(id)) { canvas.width = canvas.height = 512; const c = canvas.getContext('2d'); c.fillStyle = '#e4e7ee'; c.fillRect(0, 0, 512, 512); return { mesh: await buildWear(id), canvas, own: true, solo: true }; }
  if (GEAR.has(id)) { canvas.width = canvas.height = 512; const c = canvas.getContext('2d'); c.fillStyle = '#e4e7ee'; c.fillRect(0, 0, 512, 512); return { raw: isCloth(id) ? makeCloth(id).mesh : isBack(id) ? (await makeBack(id)).mesh : toRaw(buildBasic(id), id), canvas, own: true }; }
  if (BASICS.has(id)) { canvas.width = canvas.height = 512; const c = canvas.getContext('2d'); c.fillStyle = '#e4e7ee'; c.fillRect(0, 0, 512, 512); return { mesh: buildBasic(id), canvas, own: true, solo: true }; }
  if (TEMPLATE.has(id)) { // 自作のテンプレート（templates/。tools/ で作る）
    const img = new Image(); img.src = `./templates/${id}.png`; const [raw] = await Promise.all([fetch(`./templates/${id}.json`).then((r) => r.json()), img.decode()]);
    canvas.width = canvas.height = 512; canvas.getContext('2d').drawImage(img, 0, 0); if (id === 'hat') raw.shift = [0, 1.75, 0.1];
    return { raw, canvas, own: true };
  }
  const key = id === 'oshield' ? 'shield' : id, img = new Image(); img.src = `./body/${key}.png`; // 公式サンプル（ローカル専用）
  const [all] = await Promise.all([loadSamples(), img.decode()]);
  canvas.width = img.width; canvas.height = img.height; canvas.getContext('2d').drawImage(img, 0, 0);
  return { mesh: all[key], canvas, own: false };
}

// 色を掛け合わせた画像を作る。plain のときは模様なし（共有素材は色・模様を配らないため）
export function tintedCanvas(asset, tint, plain) {
  const out = document.createElement('canvas'); out.width = asset.canvas.width; out.height = asset.canvas.height;
  const c = out.getContext('2d');
  if (plain) { c.fillStyle = tint; c.fillRect(0, 0, out.width, out.height); return out; }
  c.drawImage(asset.canvas, 0, 0);
  c.globalCompositeOperation = 'multiply'; c.fillStyle = tint; c.fillRect(0, 0, out.width, out.height);
  return out;
}

// 位置・回転・大きさ・左右反転を、頂点に反映した新しいメッシュを返す（書き出しと規格チェックに使う）
const rotator = ([a, b, c]) => { // X → Y → Z の順に回す
  const [rx, ry, rz] = [a, b, c].map((d) => (d * Math.PI) / 180);
  return ([x, y, z]) => {
    [y, z] = [y * Math.cos(rx) - z * Math.sin(rx), y * Math.sin(rx) + z * Math.cos(rx)];
    [x, z] = [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)];
    [x, y] = [x * Math.cos(rz) - y * Math.sin(rz), x * Math.sin(rz) + y * Math.cos(rz)];
    return [x, y, z];
  };
};
// 横幅・高さ・奥行きを別々に変える。it.k＝3方向の倍率、it.c＝のばす中心（体に付ける物は形のまん中、手に持つ物は握る所）、it.tilt＝銃の持ち方で、形が45度かたむけて置いてあるか
const C45 = Math.SQRT1_2, FRAME = { Gun: [[1, 0, 0], [0, C45, C45], [0, -C45, C45]], Shield: [[-0.883, 0.47, 0], [0, 0, -1], [0.47, 0.883, 0]].map((v) => { const l = Math.hypot(...v); return v.map((x) => x / l); }) }, PLAIN3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
export const stretched = (it) => !!it.k && it.k.some((v) => v !== 1);
const along = (it, back) => { if (!stretched(it)) return (v) => v; const A = (isBag(it) || (it.weapon === 'Gun' && !it.tilt) ? null : FRAME[it.weapon]) || PLAIN3, k = back ? it.k.map((v) => 1 / v) : it.k; return (v) => { const d = A.map((a, i) => (a[0] * v[0] + a[1] * v[1] + a[2] * v[2]) * k[i]); return [0, 1, 2].map((e) => A[0][e] * d[0] + A[1][e] * d[1] + A[2][e] * d[2]); }; };
const stretch = (it) => { if (!stretched(it)) return (v) => v; const f = along(it), c = it.c || [0, 0, 0]; return (v) => f([v[0] - c[0], v[1] - c[1], v[2] - c[2]]).map((x, e) => x + c[e]); };
// 体から見た左右・上下・前後が、装備のどの軸にいちばん近いか（回してあっても、つまみの名前と見た目が合うように）
export function bodyAxes(it) { const R = PLAIN3.map(rotator(it.r)); return [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]].map((p) => [p, p.reduce((s, a, b) => s + Math.abs(R[a][b]), 0)]).reduce((m, x) => (x[1] > m[1] + 1e-6 ? x : m))[0]; }
// 動かしたあとの向き → 動かす前の向き。点は bakePoint で動かす
export function unbakeDir(it, v) { if (isBag(it)) v = toBody(v); const rot = rotator(it.r), ax = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(rot), o = ax.map((a) => a[0] * v[0] + a[1] * v[1] + a[2] * v[2]); if (it.mirror) o[0] = -o[0]; return along(it, true)(o); }
export function bakePoint(it, p) { const [x, y, z] = stretch(it)(p); return seat(it)(rotator(it.r)([x * it.s * (it.mirror ? -1 : 1), y * it.s, z * it.s]).map((v, k) => v + it.t[k])); }
export function bakeMesh(mesh, it) {
  const rot = rotator(it.r), sit = seat(it);
  const m = it.mirror ? -1 : 1, pull = stretch(it), lean = along(it, true), long = stretched(it);
  const positions = [], normals = [], uvs = [], index = [];
  for (let i = 0; i < mesh.positions.length; i += 3) { const p = pull([mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]]); positions.push(...sit(rot([p[0] * it.s * m, p[1] * it.s, p[2] * it.s]).map((v, k) => v + it.t[k]))); }
  const order = it.mirror ? [0, 2, 1] : [0, 1, 2]; // 反転すると面が裏返るので、並び順を戻す
  for (let i = 0; i < mesh.index.length; i += 3) for (const k of order) {
    const j = i + k;
    index.push(mesh.index[j]); uvs.push(mesh.uvs[j * 2], mesh.uvs[j * 2 + 1]);
    let n = lean([mesh.normals[j * 3], mesh.normals[j * 3 + 1], mesh.normals[j * 3 + 2]]); if (long) { const l = Math.hypot(...n) || 1; n = n.map((v) => v / l); }
    normals.push(...sit(rot([n[0] * m, n[1], n[2]])));
  }
  return { positions, index, normals, uvs };
}
