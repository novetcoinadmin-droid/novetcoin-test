// 部位・見本素材・共有素材（モック用の見本データ）
export const SLOTS = [
  { id: 'head', name: '頭', equip: 'Head', attach: 'Head_attach', focus: [0, 11, 0, 17] },
  { id: 'face', name: '顔', soon: true },
  { id: 'body', name: '身体', equip: 'Body', wear: true, focus: [0, 7, 0, 21] },
  { id: 'leg', name: '足', equip: 'Leg', wear: true, focus: [0, 3.6, 0, 20] },
  { id: 'rhand', name: '右手', equip: 'R-Hand', attach: 'R_hand_attach', gloveAttach: 'R_glove_attach', focus: [-3, 7, -2, 24], weapons: [['Sword', '片手剣'], ['Dagger', '短剣'], ['Staff', '杖'], ['Glove', 'グローブ'], ['Gun', '銃']] },
  { id: 'lhand', name: '左手', equip: 'L-Hand', attach: 'L_hand_attach', gloveAttach: 'L_glove_attach', focus: [1.5, 6, 2, 19], weapons: [['Shield', '盾'], ['Sword', '片手剣'], ['Glove', 'グローブ']], more: [['Bag', '手さげ（カバン・ケース）']] },
  { id: 'shoulder', name: '肩', equip: 'Shoulder', attach: 'Back_Shoulder_attach', focus: [0, 8, 0, 22] },
  { id: 'back', name: '背中', equip: 'Back', attach: 'Back_Shoulder_attach', focus: [0, 7, 0, 22], behind: true },
];
export const EFFECT_ON = true; // エフェクトモードの入口を出す（公開用では、build_public.mjs が切り替える）
export const EFFECT_SLOTS = ['rhand']; // エフェクトモードを使える部位。まずは右手だけ（2027-01-03 管理人）。左手・頭・肩・背中も動くことは確かめてある
export const slotOf = (id) => SLOTS.find((s) => s.id === id);
// 手さげ：持ち手の上をにぎって、下にさげる物。公式の武器の種類には無いので、左手で攻撃の動きが無い「盾」として書き出す。種類（type）が手さげのものを、体の向きに合わせて置く
export const BAG = '手さげ', isBag = (it) => it?.type === BAG, heldAs = (it) => (isBag(it) ? 'Bag' : it.weapon), hold = (it, v) => { it.weapon = v === 'Bag' ? 'Shield' : v; if (v === 'Bag') it.type = BAG; else delete it.type; return it; };
export const ACC = 'acc'; // みんなのアクセサリー（作った小物）。共有ライブラリには並べない
export const SET = 'set', slotName = (id) => (id === SET ? 'セット' : id === ACC ? 'アクセサリー' : slotOf(id)?.name || ''); // セット：まとめて書き出した装備

// 基本のテンプレート。slots：使える部位と、そのときの武器の種類
export const TEMPLATES = [
  // plain：色なしの基本の形（画像に合わせて変形する土台）。公式の武器の種類に弓・ハンマー・槍は無いので、動きの近いものを選んでいる。左手の公式の種類は盾・片手剣・グローブだけなので、盾のほかは片手剣にする
  { id: 'bshield', name: '盾', plain: true, slots: { lhand: 'Shield' } },
  { id: 'bround', name: '丸い盾', plain: true, slots: { lhand: 'Shield' } },
  { id: 'bcase', name: '手さげケース', plain: true, slots: { lhand: 'Bag' } },
  { id: 'bsword', name: '片手剣', plain: true, slots: { rhand: 'Sword', lhand: 'Sword' } },
  { id: 'bdagger', name: '短剣', plain: true, slots: { rhand: 'Dagger', lhand: 'Sword' } },
  { id: 'bstaff', name: '杖', plain: true, slots: { rhand: 'Staff', lhand: 'Sword' } },
  { id: 'bhammer', name: 'ハンマー', plain: true, slots: { rhand: 'Sword', lhand: 'Sword' } },
  { id: 'btrident', name: '槍A', plain: true, slots: { rhand: 'Sword', lhand: 'Sword' } },
  { id: 'bdrape', name: '槍B', plain: true, slots: { rhand: 'Sword', lhand: 'Sword' } },
  { id: 'blance', name: '槍C', plain: true, slots: { rhand: 'Sword', lhand: 'Sword' } },
  { id: 'bbow', name: '弓', plain: true, slots: { rhand: 'Gun', lhand: 'Sword' } },
  { id: 'bhat', name: 'つばのある帽子', plain: true, slots: { head: '' } },
  { id: 'bcap', name: 'つばのない帽子・かぶと', plain: true, slots: { head: '' } },
  { id: 'bcape', name: 'マント', plain: true, slots: { shoulder: '' } },
  { id: 'brobe', name: '冒険者ローブ', plain: true, slots: { shoulder: '' } },
  { id: 'bwing', name: '羽・翼', plain: true, slots: { back: '' } },
  { id: 'bpack', name: 'リュック', plain: true, slots: { back: '' } },
  { id: 'wswim', name: '水着（筋肉と羽織り）', plain: true, slots: { body: '' } },
  { id: 'wswimpants', name: '水着（海パンとサンダル）', plain: true, slots: { leg: '' } },
  { id: 'wmsuit', name: '男性用スーツ（上）', plain: true, slots: { body: '' } },
  { id: 'wmsuitpants', name: '男性用スーツ（スラックスと革ぐつ）', plain: true, slots: { leg: '' } },
  { id: 'wsuit', name: '女性用スーツ（上）', plain: true, slots: { body: '' } },
  { id: 'wsuitskirt', name: '女性用スーツ（スカートとパンプス）', plain: true, slots: { leg: '' } },
  { id: 'wsailor', name: 'セーラー服（上）', plain: true, slots: { body: '' } },
  { id: 'wsailorskirt', name: 'セーラー服（スカートと革ぐつ）', plain: true, slots: { leg: '' } },
  { id: 'wgaku', name: '学ラン（上）', plain: true, slots: { body: '' } },
  { id: 'wgakupants', name: '学ラン（ズボンと革ぐつ）', plain: true, slots: { leg: '' } },
  { id: 'wgoth', name: 'フリルのドレス（上）', plain: true, slots: { body: '' } },
  { id: 'wgothskirt', name: 'フリルのドレス（スカートとブーツ）', plain: true, slots: { leg: '' } },
  { id: 'wmaid', name: 'メイド服（上）', plain: true, slots: { body: '' } },
  { id: 'wmaidskirt', name: 'メイド服（スカートとブーツ）', plain: true, slots: { leg: '' } },
  { id: 'wjacket', name: 'ジャケット付きの服', plain: true, slots: { body: '' } },
  { id: 'wboots', name: 'ズボンとブーツ', plain: true, slots: { leg: '' } },
  { id: 'wshirt', name: '長そでの服', plain: true, slots: { body: '' } },
  { id: 'wcoat', name: 'すその長い服', plain: true, slots: { body: '' } },
  { id: 'wpants', name: 'ズボンとくつ', plain: true, slots: { leg: '' } },
  { id: 'wskirt', name: 'スカートとくつ', plain: true, slots: { leg: '' } },
  { id: 'sword', name: '剣', slots: { rhand: 'Sword', lhand: 'Sword' } },
  { id: 'katana', name: '三枚刃の刀', slots: { rhand: 'Sword' } },
  { id: 'staff', name: '杖', slots: { rhand: 'Staff' } },
  { id: 'shield', name: '盾', slots: { lhand: 'Shield', back: '' } },
  { id: 'wagasa', name: '和傘', slots: { rhand: 'Staff', back: '' } },
  { id: 'hat', name: '帽子', slots: { head: '' } },
  { id: 'pauldron', name: '肩当て', slots: { shoulder: '' } },
  { id: 'wings', name: '羽', slots: { back: '' } },
];

// 共有ライブラリのタグ：部位ごとの、装備の種類
export const TYPES = {
  acc: ['リボン・布', '宝石・ブローチ', '花・植物', '髪飾り・冠', '羽・しっぽ', 'マーク・紋章', 'その他'],
  rhand: ['片手剣', '短剣', '杖', '槍', 'ハンマー', '弓', '銃', 'グローブ', 'その他'],
  lhand: ['盾', '手さげ', '片手剣', '短剣', '杖', '槍', 'ハンマー', '弓', 'グローブ', 'その他'],
  head: ['帽子', 'かぶと', '髪かざり', 'その他'],
  body: ['長そでの服', 'ジャケット', 'メイド服', 'ドレス', '制服', 'スーツ', '水着', 'すその長い服', 'その他'],
  leg: ['ズボン', 'スカート', 'メイド服', 'ドレス', '制服', 'スーツ', '水着', 'その他'],
  shoulder: ['肩当て', 'マント', 'ローブ', 'その他'],
  back: ['羽', 'リュック', 'マント', '傘', '武器・盾', 'その他'],
};
const BY_SHAPE = { hat: '帽子', pauldron: '肩当て', wings: '羽', wagasa: '傘', shield: '武器・盾', wshirt: '長そでの服', wjacket: 'ジャケット', wboots: 'ズボン', wcoat: 'すその長い服', wpants: 'ズボン', wskirt: 'スカート', wmaid: 'メイド服', wmaidskirt: 'メイド服', wgoth: 'ドレス', wgothskirt: 'ドレス', wgaku: '制服', wgakupants: '制服', wsailor: '制服', wsailorskirt: '制服', wsuit: 'スーツ', wsuitskirt: 'スーツ', wmsuit: 'スーツ', wmsuitpants: 'スーツ', wswim: '水着', wswimpants: '水着' };
// 種類を自動で決める。自分で直したもの（type）があれば、それを使う
export function typeOf({ slot, type, weapon, kind, asset }) {
  if (slot === SET) return 'セット';
  const list = TYPES[slot] || ['その他']; if (list.includes(type)) return type;
  const weapons = slotOf(slot).weapons;
  const name = weapon && weapons ? (slot === 'lhand' && weapon === 'Sword' && { bdagger: '短剣', bstaff: '杖', bbow: '弓' }[kind]) || (['btrident', 'bdrape', 'blance'].includes(kind) && weapon === 'Sword' ? '槍' : kind === 'bhammer' && weapon === 'Sword' ? 'ハンマー' : kind === 'bbow' && weapon === 'Gun' ? '弓' : weapons.find(([v]) => v === weapon)?.[1]) : BY_SHAPE[asset];
  return list.includes(name) ? name : 'その他';
}
// しぼり込みのボタンに出す件数。0件のものは出さない（選んでいるものは残す）
export const tally = (list, key, all, now) => all.map((v) => [v, list.filter((x) => key(x) === v).length]).filter(([v, n]) => n || v === now);

export const SORTS = [['date', '新着'], ['likes', 'いいね'], ['views', '閲覧'], ['uses', '使用']];

export const SERVICES = [['Tripo AI', 'https://www.tripo3d.ai/'], ['Meshy AI', 'https://www.meshy.ai/'], ['Hyper3D Rodin', 'https://hyper3d.ai/'], ['Sloyd', 'https://www.sloyd.ai/']];
export const MAKER_URL = 'https://prd-app.genso.game/app/equipment_webgl/index.html?lang=ja';
