// 読み込んだ素材と仮保存を、この端末のブラウザの中に残す
//   files: 素材と画像　drafts: 仮保存（どの素材をどう使ったか）　shared: 共有ライブラリ（書き出した形と、そのときの画面。公開したものは、サーバーにもある（net.js））
const open = () => new Promise((ok, ng) => { const r = indexedDB.open('ugc-mock', 3); r.onupgradeneeded = () => { for (const n of ['files', 'drafts', 'shared']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n); }; r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); }; r.onerror = () => ng(r.error); r.onblocked = () => ng(new Error('ほかのタブで開いている編集画面を閉じてください')); });
async function run(name, mode, fn) { const db = await open(); try { return await new Promise((ok, ng) => { const t = db.transaction(name, mode), q = fn(t.objectStore(name)); t.oncomplete = () => ok(q.result); t.onerror = () => ng(t.error); t.onabort = () => ng(t.error); }); } finally { db.close(); } }
export const putFile = (id, data) => run('files', 'readwrite', (s) => s.put(data, id));
export const getFile = (id) => run('files', 'readonly', (s) => s.get(id));
export const putDraft = (d) => run('drafts', 'readwrite', (s) => s.put(d, d.id));
export const dropDraft = (id) => run('drafts', 'readwrite', (s) => s.delete(id));
export const allDrafts = async () => (await run('drafts', 'readonly', (s) => s.getAll())).sort((a, b) => b.at - a.at);
const everything = async () => (await run('shared', 'readonly', (s) => s.getAll())).sort((a, b) => b.date - a.date);
export const allShared = async () => (await everything()).filter((x) => x.slot !== 'acc'), allAcc = async () => (await everything()).filter((x) => x.slot === 'acc'); // acc：公開していない、自分の小物
export const getShared = (id) => run('shared', 'readonly', (s) => s.get(id));
export const putShared = (x) => run('shared', 'readwrite', (s) => s.put(x, x.id));
export const dropShared = (id) => run('shared', 'readwrite', (s) => s.delete(id));
export async function countShared(id, key, by = 1) { const x = await getShared(id); if (!x) return null; x[key] = Math.max(0, (x[key] || 0) + by); await putShared(x); return x; }
export const partsUsed = (items) => Object.values(items).flatMap((it) => [it.asset, ...(it.dodge ? [it.dodge.from] : []), ...(it.fit ? [it.fit.from] : []), ...(it.stickers || []).map((x) => x.img), ...(it.look?.pal ? [it.look.pal.img] : []), ...(it.acc || []).map((x) => x.asset), ...(it.trace ? [it.trace.from, ...Object.values(it.trace.pics), ...(it.trace.pal ? [it.trace.pal.img] : [])] : []), ...Object.values(it.shape?.views || {}).map((v) => v.img), ...(it.shape?.ref ? [it.shape.ref] : []), ...(it.shape?.own ? [it.shape.own] : [])]);
// 使っていない素材を片づける。仮保存で使っているものと、この画面を開いたあとに作ったもの（id の数字は作った時刻）は残す
const fresh = (id) => Number(/^[a-z](\d{13})/.exec(id)?.[1] || 0) >= performance.timeOrigin - 1000;
export async function tidy(items) { const used = new Set([...partsUsed(items), ...(await allDrafts()).flatMap((d) => partsUsed(d.items))]); for (const k of await run('files', 'readonly', (s) => s.getAllKeys())) if (!used.has(k) && !fresh(k)) await run('files', 'readwrite', (s) => s.delete(k)); }
