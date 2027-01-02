// 盾と帽子の基本の形（画像から作るときの土台）。武器の基本の形（basics.js）と同じ書き方で作り、
// 部位に置くときは、読み込んだ3Dファイルと同じ向き（上が +Y・正面が +Z）に直して place.js に任せる
import { cornerNormals } from './normals.js';
import { CLOTH } from './cloth.js';
import { BACK } from './back.js';
import { WEAR, wearSlot } from './wear.js';
const RING = Array.from({ length: 16 }, (_, k) => [Math.cos((k / 16) * Math.PI * 2), Math.sin((k / 16) * Math.PI * 2)]);
const PLATE = [[1, 0], [0.85, 0.45], [0.5, 0.85], [0, 1], [-0.5, 0.85], [-0.85, 0.45], [-1, 0], [-0.6, -0.3], [0, -0.35], [0.6, -0.3]]; // 前がふくらみ、後ろが平ら
const CASE = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]], ROD = Array.from({ length: 10 }, (_, k) => [Math.cos((k / 10) * Math.PI * 2), Math.sin((k / 10) * Math.PI * 2)]); // 四角（辺のまん中にも点）、丸い棒
export const GEAR_SHAPES = {
  // 手さげケース：底の板、箱、ふたの板、持ち手の受け、アーチの持ち手。境目の高さ（basics.js の KEYS）に点を置かない（置くと、となりの部品の幅で広がる）
  bcase: () => [
    { cut: CASE, rows: [[0, 0, 1.5, 1.5], [0.19, 0, 1.5, 1.5]] }, { cut: CASE, rows: Array.from({ length: 6 }, (_, k) => [0.2 + k * 0.858, 0, 1.4, 1.4]) }, { cut: CASE, rows: [[4.5, 0, 1.5, 1.5], [4.71, 0, 1.5, 1.5]] },
    ...[1, -1].map((s) => ({ cut: ROD, rows: [[4.72, 0.83 * s, 0.17, 0.17], [4.8, 0.83 * s, 0.17, 0.17]] })),
    { cut: ROD, rows: [[4.72, 0.83, 0.09, 0.09], ...Array.from({ length: 13 }, (_, k) => { const a = (k / 12) * Math.PI; return [4.85 + Math.sin(a) * 0.62, Math.cos(a) * 0.83, 0.09, 0.09]; }), [4.72, -0.83, 0.09, 0.09]] },
  ],
  bshield: () => [{ cut: PLATE, rows: [[-3.75, 0, 0.03, 0.05], [-3.2, 0, 0.7, 0.28], [-2.2, 0, 1.55, 0.45], [-1, 0, 2.2, 0.55], [0.4, 0, 2.55, 0.6], [2, 0, 2.65, 0.58], [3.1, 0, 2.6, 0.45], [3.6, 0, 2.3, 0.2]] }],
  bround: () => [{ cut: PLATE, rows: Array.from({ length: 13 }, (_, k) => { const t = -Math.cos((k / 12) * Math.PI), w = Math.max(0.02, Math.sqrt(1 - t * t)); return [t * 3, 0, w * 3, 0.05 + w * 0.65]; }) }],
  bhat: () => [{ cut: RING, rows: [[0, 0, 2.55, 2.55], [0.06, 0, 2.6, 2.6], [0.16, 0, 2.55, 2.55], [0.2, 0, 1.75, 1.75]] }, { cut: RING, rows: [[0.12, 0, 1.75, 1.75], [0.9, 0, 1.5, 1.5], [1.7, 0, 1.05, 1.05], [2.6, 0, 0.55, 0.55], [3.4, 0, 0.05, 0.05]] }],
  bcap: () => [{ cut: RING, rows: Array.from({ length: 9 }, (_, k) => { const t = k / 8; return [t * 2.6, 0, Math.max(0.04, 2.1 * Math.sqrt(1 - t ** 2.6)), Math.max(0.04, 2.1 * Math.sqrt(1 - t ** 2.6))]; }) }],
};
export const GEAR = new Set([...Object.keys(GEAR_SHAPES), ...CLOTH, ...BACK, ...WEAR]), isGarment = (id) => WEAR.has(id), isCloth = (id) => CLOTH.has(id), isBack = (id) => BACK.has(id), isHat = (id) => id === 'bhat' || id === 'bcap', isCase = (id) => id === 'bcase'; // isCase：手さげ。箱なので、盾とちがい奥行きも絵に合わせる
export const GEAR_TYPE = { bcase: '手さげ', bshield: '盾', bround: '盾', bhat: '帽子', bcap: '帽子', bcape: 'マント', brobe: 'ローブ', bwing: '羽', bpack: 'リュック' };
export const garmentSlot = wearSlot;
const SHIFT = { bhat: [0, 1.75, 0.1], bcap: [0, 0.8, 0.12] }, WIDE = { bcap: 4.75 }; // つばのない帽子は、頭の幅に合わせる
// 武器の書き方の向き（正面 +X、絵の左 +Z）から、読み込んだファイルの向き（正面 +Z、絵の右 +X）へ
export function toRaw({ positions: A, index, uvs }, id) {
  const positions = new Float32Array(A.length); for (let i = 0; i < A.length; i += 3) { positions[i] = -A[i + 2]; positions[i + 1] = A[i + 1]; positions[i + 2] = A[i]; }
  return settle({ positions, index, uvs, normals: cornerNormals(positions, index, 0.6) }, id);
}
export const settle = (mesh, id) => (SHIFT[id] ? { ...mesh, shift: SHIFT[id], ...(WIDE[id] ? { wide: WIDE[id] } : {}) } : mesh);
