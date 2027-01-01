// セット：まとめて書き出した装備。中の素材（1部位に1つ）の番号と、全部を付けた画像を持つ。形は中の素材のほうにある
import { SLOTS, SET, slotName, typeOf } from './data.js';
import { publish, publishSet } from './net.js';
import { putShared } from './store.js';

const at = (p) => SLOTS.findIndex((s) => s.id === p.slot);
export const isSet = (x) => x.slot === SET;
// 中の素材を集める。own：この端末の中の素材（全部）　net：公開されている素材。消された・非表示のものは入らない
export const partsOf = (x, own, net) => x.parts.map((id) => own.find((p) => p.id === id) || net.find((p) => p.id === id)).filter(Boolean).sort((a, b) => at(a) - at(b));
export const slotNames = (list) => list.map((p) => slotName(p.slot)).join('・');

// 部位を選ぶ所。押すと選ぶ・外す。on(選んだ素材) を、選び方が変わるたびに呼ぶ
export const pickParts = (x, parts) => `<h3>部位を選ぶ</h3><div class="cards set">${parts.map((p) => `<button class="card" type="button" data-p="${p.id}" aria-pressed="false"><span class="pic"></span><span class="txt"><b>${slotName(p.slot)}</b><span class="note">${typeOf(p)}</span></span></button>`).join('')}</div>${parts.length < x.parts.length ? `<p class="warn">このセットの装備のうち${x.parts.length - parts.length}つは、もうありません。画像には写っています。</p>` : ''}`;
export function startPick(root, parts, on) {
  const chosen = new Set(), list = () => parts.filter((p) => chosen.has(p.id));
  for (const p of parts) { const b = root.querySelector(`[data-p="${p.id}"]`), i = new Image(); i.alt = ''; i.onerror = () => { i.parentElement.textContent = '画像なし'; }; i.src = p.thumb; b.querySelector('.pic').replaceChildren(i); b.onclick = () => { if (chosen.has(p.id)) chosen.delete(p.id); else chosen.add(p.id); b.setAttribute('aria-pressed', chosen.has(p.id)); on(list()); }; }
  on([]); return list;
}
// 端末の中だけにあるセットを公開する。中の素材を先に公開してから、セットを公開する
export async function openSet(x, parts, net) {
  const ids = [];
  for (const p of parts) { let id = net.some((n) => n.id === p.id) ? p.id : net.some((n) => n.id === p.pub) ? p.pub : ''; if (!id) { const r = await publish(p); id = r.item?.id || r.id; if (r.item) await putShared({ ...p, pub: id }); } if (!id) throw new Error(`${slotName(p.slot)}の装備は、公開できません。`); ids.push(id); }
  const r = await publishSet(x, ids); if (r.item) await putShared({ ...x, pub: r.item.id }); return r;
}
