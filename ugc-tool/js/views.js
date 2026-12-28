// 6つの向き（正面・側面左・側面右・背面・上から・下から）の絵の下ごしらえ（背景を消して、まっすぐ立てる）
//   v = { img: 画像, tol: 背景の消し具合, turn: 回す角度, flip: 左右を逆 }
import { imageOf } from './stickers.js';
import { removeBackground, longAngle, upright } from './cutout.js';
import { readTemplate, bestTurn } from './shape.js';
import { buildBasic } from './basics.js';
import { GEAR, isHat, isCloth, isBack, isGarment, garmentSlot } from './gear.js';

// id は生成の処理（shape.js）でも同じ意味で使う。say＝枠の下のひとこと　fix＝直す小窓の案内　ask＝画像AIへの頼み方
const SAME = '添付した絵と同じ武器を、同じデザイン・同じ色・同じ大きさのまま', PLAIN = '武器は切れずに全体を入れ、背景は白一色、影・文字・手・人物はなし。遠近感をつけず、まっすぐ見た図にしてください。';
export const VIEWS = [
  { id: 'front', name: '正面', say: 'いちばん見せたい面', fix: '<b>上が先、下が握る側</b>になるようにしてください。', ask: `この武器を、真正面から見た絵にしてください。武器はまっすぐ縦に立て、上が先、下が握る側。${PLAIN}` },
  { id: 'left', name: '側面左', say: '正面の絵の左側から見た姿', fix: '<b>上が先、下が握る側</b>で、<b>武器の正面が右</b>を向くようにしてください。', ask: `${SAME}、正面の絵の「左側」へ回りこんで、真横から見た絵にしてください。武器はまっすぐ縦に立て、上が先、下が握る側。武器の正面が、絵の右を向くようにしてください。左右で違う部分は、左側にある物だけを描いてください。${PLAIN}` },
  { id: 'right', name: '側面右', say: '正面の絵の右側から見た姿', fix: '<b>上が先、下が握る側</b>で、<b>武器の正面が左</b>を向くようにしてください。', ask: `${SAME}、正面の絵の「右側」へ回りこんで、真横から見た絵にしてください。武器はまっすぐ縦に立て、上が先、下が握る側。武器の正面が、絵の左を向くようにしてください。左右で違う部分は、右側にある物だけを描いてください。${PLAIN}` },
  { id: 'back', name: '背面', say: '真後ろから見た姿', fix: '<b>上が先、下が握る側</b>になるようにしてください。正面とは左右が逆に見えます。', ask: `${SAME}、真後ろから見た絵にしてください。武器はまっすぐ縦に立て、上が先、下が握る側。${PLAIN}` },
  { id: 'top', name: '上から', say: '先の真上から見下ろした姿', flat: true, fix: '<b>武器の正面が下</b>になるようにしてください。左右は正面の絵と同じです。', ask: `${SAME}、武器の先の真上から、まっすぐ見下ろした絵にしてください。武器の正面が絵の下側、左右は正面の絵と同じ。柄は先の部分に隠れて見えません。${PLAIN}` },
  { id: 'bottom', name: '下から', say: '握る側の真下から見上げた姿', flat: true, fix: '<b>武器の正面が上</b>になるようにしてください。左右は正面の絵と同じです。', ask: `${SAME}、武器の握る側の真下から、まっすぐ見上げた絵にしてください。武器の正面が絵の上側、左右は正面の絵と同じ。柄はまん中に丸く見えます。${PLAIN}` },
];
// 3面図・5面図に入れる向き（左から並べる順）
export const SETS = { 3: ['front', 'left', 'back'], 5: ['front', 'left', 'right', 'back', 'top'] };
const HOW = { front: '真正面から見た図', left: '正面の絵の左側から真横に見た図（武器の正面が絵の右を向く）', right: '正面の絵の右側から真横に見た図（武器の正面が絵の左を向く）', back: '真後ろから見た図', top: '武器の先の真上から見下ろした図（武器の正面が絵の下側）' };
// 武器の言い方で書いた文を、盾と帽子の言い方に直す
export const nounOf = (base) => (!GEAR.has(base) ? '武器' : isGarment(base) ? '服' : base === 'bcape' ? 'マント' : base === 'brobe' ? 'ローブ' : base === 'bwing' ? '羽' : base === 'bpack' ? 'リュック' : isHat(base) ? '帽子' : '盾');
const UPRIGHT = (base) => (isGarment(base) ? (garmentSlot(base) === 'body' ? '両腕を真横にまっすぐ伸ばして着た形' : '左右の脚を少し開いて、まっすぐ立ってはいた形') : isCloth(base) ? 'まっすぐ着たときの向き' : isBack(base) ? 'まっすぐ背負ったときの上下の向き' : isHat(base) ? 'まっすぐかぶったときの向き' : 'まっすぐ立てた向き');
export const speak = (text, base) => (!GEAR.has(base) ? text : [...(isGarment(base) ? [['背景は白一色', '背景は、服に使っていない色の一色（例：明るい緑）'], ['真正面から見た', garmentSlot(base) === 'body' ? '真正面から見た（そでと胴は、くっつけない）' : '真正面から見た（左右の脚は、くっつけない）']] : []), ...(isBack(base) ? [['いちばん見せたい面', '背負ったとき、後ろから見える面'], ['真後ろから見た姿', '背中に当たる側'], ['真正面から見た', `表側（${base === 'bpack' ? 'ふたやポケットのある面' : '背負った人の後ろから見える面'}）をまっすぐ見た`], ['真後ろから見た', `裏側（${base === 'bpack' ? '肩ひもがある、背中に当たる面' : '背中に当たる面'}）をまっすぐ見た`]] : []), ['<b>上が先、下が握る側</b>', '<b>上下がまっすぐ</b>'], ['武器はまっすぐ縦に立て、上が先、下が握る側', `${UPRIGHT(base)}にして、高さは正面の絵と同じ`], ['1〜4は武器をまっすぐ縦に立て、上が先、下が握る側', UPRIGHT(base)], ['武器をまっすぐ縦に立て、上が先、下が握る側', UPRIGHT(base)], ['柄は先の部分に隠れて見えません。', ''], ['柄はまん中に丸く見えます。', ''], ['武器の先の真上', '真上'], ['武器の握る側の真下', '真下'], ['先の真上', '真上'], ['握る側の真下', '真下'], ['人物はなし', isCloth(base) ? '人物・マネキン・ハンガーはなし（布だけ）' : isHat(base) ? '人物・頭・髪はなし' : isGarment(base) ? `人物・顔・髪・手・肌・マネキンはなし（透明な人が着ているような、服だけの絵${garmentSlot(base) === 'leg' ? '。くつまで入れる' : ''}）` : isBack(base) ? `人物・マネキンはなし（${nounOf(base)}だけ）` : '人物はなし'], ['武器', nounOf(base)]].reduce((t, [a, b]) => t.replaceAll(a, b), text));
export const sheetAsk = (n) => `添付した武器の${n}面図を、1枚の横長の画像にしてください。同じデザイン・同じ色のまま、左から順に、横1列に並べます。\n${SETS[n].map((k, i) => `${i + 1}. ${HOW[k]}`).join('\n')}\n${n === 5 ? '1〜4は' : 'どの図も'}武器をまっすぐ縦に立て、上が先、下が握る側。大きさと高さをそろえてください。図と図の間は、はっきり空けてください。背景は白一色、影・文字・線・手・人物はなし。遠近感をつけず、まっすぐ見た図にしてください。`;
const FLAT = new Set(VIEWS.filter((v) => v.flat).map((v) => v.id));
// 向きの見本の図（黄色＝武器の正面）
const G = '#7d95b8', D = '#5b7397', Y = '#ffc94d', shaft = `<rect x="22" y="26" width="4" height="32" rx="2" fill="${D}"/>`;
const PICS = { front: `${shaft}<circle cx="24" cy="17" r="13" fill="${Y}"/>`, back: `${shaft}<circle cx="24" cy="17" r="13" fill="${G}"/>`, left: `${shaft}<rect x="13" y="4" width="22" height="26" rx="4" fill="${G}"/><rect x="30" y="4" width="5" height="26" rx="2" fill="${Y}"/>`, right: `${shaft}<rect x="13" y="4" width="22" height="26" rx="4" fill="${G}"/><rect x="13" y="4" width="5" height="26" rx="2" fill="${Y}"/>`, top: `<rect x="11" y="20" width="26" height="22" rx="4" fill="${G}"/><rect x="11" y="37" width="26" height="5" rx="2" fill="${Y}"/>`, bottom: `<rect x="11" y="20" width="26" height="22" rx="4" fill="${G}"/><rect x="11" y="20" width="26" height="5" rx="2" fill="${Y}"/><circle cx="24" cy="32" r="4" fill="${D}" stroke="#0a1a30"/>` };
export const viewPic = (id, base) => `<svg viewBox="0 0 48 60" aria-hidden="true">${GEAR.has(base) ? `<g transform="translate(0 ${id === 'top' || id === 'bottom' ? 0 : 13})">${shaftless(PICS[id])}</g>` : PICS[id]}</svg>`;
// 前は「側面」が1枚だけだった。その保存は「側面左」として開く
export function renameViews(items) { for (const it of Object.values(items || {})) { const sh = it.shape, old = sh && JSON.stringify(sh.views); if (!sh?.views?.side) continue; const { side, ...rest } = sh.views; sh.views = { ...rest, left: rest.left || side }; if (sh.made === old) sh.made = JSON.stringify(sh.views); } return items; }
const clean = new Map(), ready = new Map(), tpls = new Map();
const keep = (m, k, make, max) => { if (!m.has(k)) { if (m.size >= max) m.delete(m.keys().next().value); const p = make(); m.set(k, p); p.catch?.(() => m.delete(k)); } return m.get(k); };
const shaftless = (svg) => svg.replace(shaft, '').replace(/<circle cx="24" cy="32".*?\/>/, '');
const template = (base) => { if (!tpls.has(base)) { const mesh = buildBasic(base); tpls.set(base, { mesh, info: readTemplate(mesh) }); } return tpls.get(base); };
export const templateMesh = (base) => { if (isCloth(base) || isBack(base) || isGarment(base)) return null; const { positions, index } = template(base).mesh; return { positions, index }; };

const cut = (v) => keep(clean, `${v.img}|${v.tol}`, async () => { const c = await imageOf(v.img); if (!c) throw new Error('画像がこの端末に残っていません。もう一度選んでください。'); return removeBackground(c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height), v.tol); }, 8);
// 選んだばかりの絵：立てる向きを自動で決める
export async function newView(img, base, kind) { const v = { img, tol: isGarment(base) ? 18 : 40, turn: 0, flip: false, ...(FLAT.has(kind) ? { flat: true } : {}) }, c = await cut(v); if (!v.flat && !GEAR.has(base)) v.turn = Math.round(bestTurn(c, longAngle(c), template(base).info, kind === 'left' || kind === 'right') * 10) / 10; return v; }
export const viewPixels = (v) => keep(ready, JSON.stringify(v), async () => { const c = await cut(v); if (!v.flat) return upright(c, v.turn, v.flip, 900); const s = upright(c, v.turn, v.flip, 100); return upright(c, v.turn, v.flip, Math.max(24, Math.round(900 * Math.min(1, 100 / s.width)))); }, 14); // 上下の絵は横に長いことがあるので、長いほうを900にする
export async function viewCanvas(v, max) { const p = await viewPixels(v), a = document.createElement('canvas'); a.width = p.width; a.height = p.height; a.getContext('2d').putImageData(new ImageData(p.data, p.width, p.height), 0, 0); const k = max / Math.max(p.width, p.height), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(p.width * k)); c.height = Math.max(1, Math.round(p.height * k)); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(a, 0, 0, c.width, c.height); return c; }
