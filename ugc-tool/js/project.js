// 作っている装備を、色や模様・直した内容も付いたまま、1つのデータにする・開く
import { pack, unpack } from './pack.js';
import { getFile, putFile, partsUsed } from './store.js';
import { slotOf } from './data.js';
import { isWear } from './wear.js';

const BASE = './body/'.includes('local') ? 'test' : 'own'; // どちらの立ち姿で保存してあるか（身体・足は、素体の姿勢に合わせて形を覚えているため）
const ID = /^[a-z]\d{13}\d*$/, PIC = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/;
export const cleanText = (s) => String(s ?? '').replace(/[\u0000-\u001f]/g, '').replace(/[<>"'`&]/g, (c) => '＜＞”’｀＆'['<>"\'`&'.indexOf(c)]);
export const isPic = (s) => typeof s === 'string' && s.length < 3e6 && PIC.test(s);

export async function makeProject({ items, sex, slot, name, shot }) {
  const files = {}; for (const id of new Set(partsUsed(items))) if (ID.test(id || '')) { const f = await getFile(id); if (!f) throw new Error('この端末に残っていない画像か形があるため、保存できません。'); files[id] = f; }
  return pack({ app: 'ugc', v: 1, base: BASE, name, at: Date.now(), sex, slot, shot: isPic(shot) ? shot : '', items: JSON.parse(JSON.stringify(items)), files });
}
// 開く。中の素材は、新しい番号を付けてこの端末に入れる（もとからある物と、ぶつからないように）
export async function openProject(bytes) {
  const d = await unpack(bytes); if (d?.app !== 'ugc' || typeof d.items !== 'object' || !d.items || typeof d.files !== 'object' || !d.files) throw new Error('このファイルは開けませんでした。このツールで保存したファイルを選んでください。');
  if (d.v > 1) throw new Error('新しい版で保存されています。画面を再読み込みしてから、もう一度開いてください。');
  const slots = Object.keys(d.items); if (!slots.length || slots.some((k) => !slotOf(k) || typeof d.items[k]?.asset !== 'string')) throw new Error('装備のデータが入っていませんでした。');
  if (d.base !== BASE && slots.some(isWear)) throw new Error('別の素体で作った身体・足が入っているため、ここでは開けません。');
  const ids = new Map(); for (const id of Object.keys(d.files)) if (ID.test(id)) ids.set(id, `${id[0]}${Date.now()}${String(Math.floor(Math.random() * 1e6)).padStart(6, '0')}`);
  const walk = (v) => (typeof v === 'string' ? ids.get(v) || cleanText(v) : Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [cleanText(k), walk(x)])) : v);
  const items = walk(d.items);
  // 「この図で作った形」の印は、画像の番号を文にしたものなので、新しい番号で書き直す（そのままだと、図を入れ替えたと見なされて、見くらべて直せなくなる）
  for (const [k, it] of Object.entries(d.items)) { const sh = it.shape, now = items[k]?.shape; if (now && sh?.made && sh.made === JSON.stringify(sh.views)) now.made = JSON.stringify(now.views); }
  for (const id of partsUsed(items)) if (ID.test(id || '') && ![...ids.values()].includes(id)) throw new Error('足りない画像か形があるため、開けませんでした。');
  for (const [from, to] of ids) await putFile(to, d.files[from]);
  return { items, sex: d.sex === 'male' ? 'male' : 'female', slot: slots.includes(d.slot) ? d.slot : slots[0], name: cleanText(d.name).slice(0, 30), shot: isPic(d.shot) ? d.shot : '' };
}
