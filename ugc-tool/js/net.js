// サーバーとのやりとり。自分のボックス（IDとパスワード）と、共有ライブラリ（公開された形）
//   novetcoin.com ではドリペディアの Supabase（関数 ugc）、それ以外の場所では手元の確認用サーバーにつなぐ
import { unpack, pack } from './pack.js';
import { slotOf, SET, ACC } from './data.js';

const URL_ = /(^|\.)novetcoin\.com$/.test(location.hostname) ? 'https://ztosoihyqxnwvpvytxhn.supabase.co/functions/v1/ugc' : `http://${location.hostname}:8797/ugc`;
const mem = {}, load = (k) => { try { return JSON.parse(localStorage.getItem(k)) ?? mem[k]; } catch { return mem[k]; } }, store = (k, v) => { mem[k] = v; try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* この画面の間だけ覚える */ } };
export const login = () => load('ugc-login') || null;
export const penName = (v) => { if (v !== undefined) store('ugc-author', v); return String(load('ugc-author') || ''); };
const keyOf = (id) => (load('ugc-keys') || {})[id];
const setKey = (id, key) => { const k = load('ugc-keys') || {}; if (key) k[id] = key; else delete k[id]; store('ugc-keys', k); };
const who = () => { let w = load('ugc-who'); if (!/^[0-9a-f]{32}$/.test(w || '')) { w = [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join(''); store('ugc-who', w); } return w; };

async function call(method, path, { body, admin, binary } = {}) {
  const me = login(), form = body instanceof FormData, stop = new AbortController(), t = setTimeout(() => stop.abort(), 60000); let r, out;
  try {
    r = await fetch(URL_ + path, { method, signal: stop.signal, headers: { ...(body && !form ? { 'content-type': 'application/json' } : {}), ...(me ? { 'x-ugc-token': me.token } : {}), ...(admin ? { 'x-admin-token': admin } : {}) }, body: form ? body : body && JSON.stringify(body) });
    out = r.ok && binary ? new Uint8Array(await r.arrayBuffer()) : await r.json().catch(() => ({}));
  } catch { throw new Error('サーバーにつながりませんでした。電波を確かめて、もう一度お試しください。'); } finally { clearTimeout(t); }
  if (!r.ok) { if (r.status === 401 && me && path.startsWith('/mine')) store('ugc-login', null); throw Object.assign(new Error(out.error || 'うまくいきませんでした。少し待ってから、もう一度お試しください。'), { status: r.status }); }
  return out;
}
const form = (meta, files) => { const f = new FormData(); f.set('meta', JSON.stringify(meta)); for (const [k, v] of Object.entries(files)) f.set(k, v instanceof Blob ? v : new Blob([v])); return f; };

// ---------- 自分のボックス ----------
export const BOX = 20, BOX_BYTES = 6 * 1024 * 1024; // 1つのIDで保存できる数と、1個の大きさの上限
export async function enter(id, pw, fresh) { const r = await call('POST', fresh ? '/register' : '/login', { body: { id, pw } }); store('ugc-login', { id: r.id, token: r.token }); return r; }
export async function leave() { await call('POST', '/logout', { body: {} }).catch(() => {}); store('ugc-login', null); }
export const folder = {
  list: async () => (await call('GET', '/mine')).items,
  save: (meta, data) => { if (data.length > BOX_BYTES) throw new Error('この装備はデータが大きいため、ボックスには入りません。「端末に保存」を使ってください。'); return call('POST', '/mine', { body: form(meta, { data }) }); },
  open: (id) => call('GET', `/mine/${id}`, { binary: true }),
  drop: async (id) => (await call('DELETE', `/mine/${id}`)).items,
};

// ---------- 共有ライブラリ ----------
const known = (x) => (slotOf(x.slot) || (x.slot === SET && Array.isArray(x.parts) && x.parts.length)) && /^[0-9a-f-]{36}$/.test(x.id);
export const isOnline = (x) => /^[0-9a-f-]{36}$/.test(x.id);
export const canEdit = (x) => !!(x.mine || keyOf(x.id));
export const onlineList = async () => (await call('GET', '/shared')).items.filter(known);
const toBlob = async (url) => {
  const b = await (await fetch(url)).blob(); if (b.size <= 280 * 1024) return b; // 大きい画像（iPhoneではPNGになる）は、軽い形式にする
  const i = await createImageBitmap(b), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.fillStyle = '#1d4676'; x.fillRect(0, 0, c.width, c.height); x.drawImage(i, 0, 0); return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
};
// 形だけを公開する。x は端末の中の共有素材。返り値：公開したもの、または already（同じ形がもうある）
export async function publish(x) {
  const { positions, index, normals, uvs, bi, bw } = x.mesh, mesh = await pack({ positions, index, normals, uvs, ...(bi ? { bi, bw } : {}) });
  const r = await call('POST', '/shared', { body: form({ slot: x.slot, weapon: x.weapon || '', kind: x.kind || '', type: x.type || '', name: x.name, author: penName(), key: x.pub && keyOf(x.pub) }, { mesh, thumb: await toBlob(x.thumb) }) });
  if (r.item?.key) setKey(r.item.id, r.item.key); return r;
}
// セット（まとめて書き出した装備）を公開する。ids：先に公開した、中の素材の番号
export async function publishSet(x, ids) {
  const r = await call('POST', '/shared/set', { body: form({ parts: ids, look: x.look || '', name: x.name, author: penName(), key: x.pub && keyOf(x.pub) }, { thumb: await toBlob(x.thumb) }) });
  if (r.item?.key) setKey(r.item.id, r.item.key); return r;
}
// 作った小物（アクセサリー）。共有ライブラリとは別の一覧で、形と絵（色つき）を持つ
const isNetAcc = (x) => x.slot === ACC && /^[0-9a-f-]{36}$/.test(x.id);
export const accList = async () => (await call('GET', '/acc')).items.filter(isNetAcc);
export async function publishAcc(x) {
  const r = await call('POST', '/acc', { body: form({ name: x.name, type: x.type, kind: x.kind, author: x.author }, { mesh: await pack(x.mesh), skin: x.skin, thumb: await toBlob(x.thumb) }) });
  if (r.item?.key) setKey(r.item.id, r.item.key); return r;
}
export const usedSet = (id) => call('POST', `/shared/${id}/use`, { body: {} }).catch(() => {});
export async function meshOf(id) {
  const m = await unpack(await call('GET', `/shared/${id}/mesh`, { binary: true }), 8e6), n = m.positions?.length / 3, t = m.index?.length;
  if (!(m.positions instanceof Float32Array) || !(m.index instanceof Uint32Array) || !t || t % 3 || t > 6000 || !m.index.every((v) => v < n) || m.normals?.length !== t * 3 || m.uvs?.length !== t * 2) throw new Error('この素材は開けませんでした。'); return m;
}
export const viewed = (id) => call('POST', `/shared/${id}/view`, { body: {} }).catch(() => {});
export const liked = (id) => !!(load('ugc-likes') || {})[id];
export async function like(id, on) { const r = await call('POST', `/shared/${id}/like`, { body: { who: who(), on } }), l = load('ugc-likes') || {}; if (on) l[id] = 1; else delete l[id]; store('ugc-likes', l); return r.likes; }
export const report = (id) => call('POST', `/shared/${id}/report`, { body: {} });
export const edit = async (id, v) => (await call('POST', `/shared/${id}/edit`, { body: { ...v, key: keyOf(id) } })).item;
export async function remove(id) { await call('POST', `/shared/${id}/delete`, { body: { key: keyOf(id) } }); setKey(id); }
export const admin = { list: async (t) => (await call('GET', '/admin', { admin: t })).items.filter((x) => known(x) || isNetAcc(x)), act: (t, id, act) => call('POST', `/admin/${id}/${act}`, { admin: t, body: {} }) };
