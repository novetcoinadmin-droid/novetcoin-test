// 作った小物の一覧。みんなに公開したもの（サーバー）と、公開していない自分のもの（この端末の中だけ）
import { loadAsset, addFile } from './assets.js';
import { thumbnail } from './viewer.js';
import { latest } from './sets.js';
import { allAcc, putShared, dropShared } from './store.js';
import { accList, publishAcc, meshOf, remove, isOnline, canEdit } from './net.js';
import { ACC } from './data.js';

let list = null, bad = '', loading = null;
const ready = new Map(); // 一覧の番号 → この画面で使える素材
export const stock = () => ({ list: latest(list || []), bad, loading: !list });
export function loadStock(again) {
  if (loading && !again) return loading;
  return (loading = (async () => { const own = await allAcc().catch(() => []); let net = []; bad = ''; try { net = await accList(); } catch (e) { bad = e.message; loading = null; } list = [...own, ...net].sort((a, b) => b.date - a.date); })());
}
export const mine = (x) => !isOnline(x) || canEdit(x);

// 大きさをそろえた形と、絵を取り出す
async function parts(asset) {
  const a = await loadAsset(asset), P = a.raw.positions, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < P.length; i += 1) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]); }
  const k = 4 / Math.max(...hi.map((v, i) => v - lo[i])), pic = a.rich || a.canvas, blob = (type) => new Promise((r) => pic.toBlob(r, type, 0.9)); let skin = await blob('image/webp'); if (skin?.type !== 'image/webp' || skin.size > 290 * 1024) skin = await blob('image/jpeg');
  return { mesh: { positions: Float32Array.from(P, (v, i) => (v - (lo[i % 3] + hi[i % 3]) / 2) * k), index: Uint32Array.from(a.raw.index), normals: Float32Array.from(a.raw.normals), uvs: Float32Array.from(a.raw.uvs) }, skin, thumb: await thumbnail(asset) };
}
// 一覧に追加する。v = { asset, name, type, author, kind, hide }。つながらないときは端末の中に残す。返り値：{ item, say }
export async function addStock(v) {
  const p = await parts(v.asset), x = { slot: ACC, name: v.name, type: v.type, author: v.author, kind: v.kind, ...p }; let item, say = 'アクセサリー一覧に追加しました';
  if (!v.hide) { try { const r = await publishAcc(x); item = r.item; if (r.already && item) say = '同じ小物が、もう一覧にあります'; } catch (e) { if (e.status === 400) throw e; say = `${e.message}この端末の一覧にだけ追加しました。`; } }
  if (!item) { item = { ...x, id: `a${Date.now()}`, tris: p.mesh.index.length / 3, date: Date.now() }; await putShared(item); if (v.hide) say = '自分の一覧に追加しました（公開していません）'; }
  ready.set(item.id, v.asset); list = [item, ...(list || []).filter((y) => y.id !== item.id)]; return { item, say };
}
// 一覧の小物を使えるようにする。元が消えても困らないように、写しを作る
export async function useStock(x) {
  if (!ready.has(x.id)) {
    const [mesh, blob] = await Promise.all([x.mesh || meshOf(x.id), x.skin instanceof Blob ? x.skin : fetch(x.skin).then((r) => { if (!r.ok) throw new Error(); return r.blob(); }).catch(() => { throw new Error('この小物は開けませんでした。'); })]), im = await createImageBitmap(blob), c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 512, 512);
    ready.set(x.id, await addFile({ mesh, image: g.getImageData(0, 0, 512, 512).data, rich: null }));
  } return ready.get(x.id);
}
export async function dropStock(x) { if (isOnline(x)) await remove(x.id); else await dropShared(x.id); list = list.filter((y) => y.id !== x.id); }
