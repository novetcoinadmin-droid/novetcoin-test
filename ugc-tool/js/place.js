// 読み込んだ形を、部位ごとのちょうどよい向き・大きさ・位置に置く（単位 cm。各部位の公式の取り付け位置が原点）
// 読み込んだ形は、上が +Y・正面が +Z（GLBの決まり）と考える。武器だけは、いちばん長い向きを見て立て直す
const LONG = { Sword: 11, Dagger: 6.5, Staff: 17, Gun: 11.5 };
const HOLD = { Sword: 0.19, Dagger: 0.2, Staff: 0.42, Gun: 0.24 }; // 下から何割の所を握るか（見つからないとき）
const MAX_SIDE = 19.5, MAX_SUM = 29; // 公式上限 0.200 / 0.300 に少し余裕を残す

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const neg = (a) => a.map((x) => -x);
const E = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
function bounds(p) { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < p.length; i += 1) { const k = i % 3; if (p[i] < lo[k]) lo[k] = p[i]; if (p[i] > hi[k]) hi[k] = p[i]; } return { lo, hi, size: hi.map((x, k) => x - lo[k]), mid: hi.map((x, k) => (x + lo[k]) / 2) }; }
// from の3方向を to の3方向へ向ける
const turn = (v, from, to) => { const o = [0, 0, 0]; for (let q = 0; q < v.length; q += 3) { for (let k = 0; k < 3; k += 1) o[k] = 0; for (let j = 0; j < 3; j += 1) { const d = v[q] * from[j][0] + v[q + 1] * from[j][1] + v[q + 2] * from[j][2]; for (let k = 0; k < 3; k += 1) o[k] += d * to[j][k]; } v[q] = o[0]; v[q + 1] = o[1]; v[q + 2] = o[2]; } };
const median = (a) => a.sort((x, y) => x - y)[a.length >> 1];

export function placeMesh(raw, slot, weapon, flip) {
  const pos = Array.from(raw.positions), nor = Array.from(raw.normals);
  const spin = (from, to) => { turn(pos, from, to); turn(nor, from, to); };
  const move = (s, t) => { for (let i = 0; i < pos.length; i += 1) pos[i] = pos[i] * s + t[i % 3]; };
  const fit = (s, size) => Math.min(s, MAX_SIDE / Math.max(...size), MAX_SUM / (size[0] + size[1] + size[2]));
  if (raw.exact) { if (flip) spin([neg(E[0]), E[1], neg(E[2])], E); return { positions: pos, normals: nor, index: Array.from(raw.index), uvs: Array.from(raw.uvs) }; } // もう体に合わせてある形（肩の布）
  let b = bounds(pos); if (raw.seat && slot === 'head' && !flip) { const { s, at } = raw.seat, k = Math.min(1, fit(s, b.size) / s); move(s * k, at.map((v) => v * k)); return { positions: pos, normals: nor, index: Array.from(raw.index), uvs: Array.from(raw.uvs) }; } // 顔に合わせて、大きさと位置が決まっている髪・かぶと
  const [a0, a1] = [0, 1, 2].sort((x, y) => b.size[y] - b.size[x]);

  if (LONG[weapon] && (slot === 'rhand' || slot === 'lhand')) {
    // 長い向きを上（+Y）、2番目に長い向きを Z（刃の幅）にそろえる
    spin([cross(E[a0], E[a1]), E[a0], E[a1]], E); b = bounds(pos);
    const peak = widest(pos, b); // いちばん幅が広い所（鍔や飾り）の高さ。0＝下、1＝上
    const upside = weapon === 'Staff' ? peak < 0.4 : peak > 0.6; // 剣は鍔が下、杖は飾りが上
    if ((raw.up ? false : upside) !== !!flip) { // raw.up：向きがもう合っている形（自動の見分け方では逆さになるもの）
      spin([neg(E[0]), neg(E[1]), E[2]], E); b = bounds(pos); }
    const p2 = widest(pos, b), hold = raw.hold && !flip ? raw.hold : (weapon === 'Sword' || weapon === 'Dagger') && p2 > 0.12 && p2 < 0.42 ? p2 * 0.55 : HOLD[weapon];
    const y = b.lo[1] + b.size[1] * hold, xs = [], zs = [];
    for (let i = 0; i < pos.length; i += 3) if (Math.abs(pos[i + 1] - y) < b.size[1] * 0.07) { xs.push(pos[i]); zs.push(pos[i + 2]); }
    const s = fit(LONG[weapon] / b.size[1], b.size);
    move(s, [-(xs.length ? median(xs) : b.mid[0]) * s, -y * s, -(zs.length ? median(zs) : b.mid[2]) * s]);
    if (weapon === 'Gun') { const c = Math.SQRT1_2; spin(E, [[1, 0, 0], [0, c, c], [0, -c, c]]); }
  } else if (weapon === 'Shield') {
    if (flip) spin([neg(E[0]), neg(E[1]), E[2]], E);
    const s = fit(7.5 / Math.max(b.size[0], b.size[1]), b.size), face = [0.47, 0.883, 0], up = [0, 0, -1];
    move(s, b.mid.map((x) => -x * s)); spin(E, [cross(up, face), up, face]); move(1, [1.1, 0.95, 0]);
  } else if (weapon === 'Bag') { // 手さげ：体の向き（+Y が上、+Z が前、+X が左手の外側）で置く。手の向きへは、仕上げ（bakeMesh）で直す
    if (ridge(pos, b)) { spin(E, [[0, 0, -1], [0, 1, 0], [1, 0, 0]]); } if (flip) spin(E, [[-1, 0, 0], [0, 1, 0], [0, 0, -1]]); b = bounds(pos); // 持ち手の棒を前後に向ける＝広い面が外を向く
    const g = handle(pos, raw.index, b), s = fit(Math.min(3.4 / b.size[1], 4.2 / Math.max(b.size[0], b.size[2])), b.size); move(s, g.map((x) => -x * s));
  } else if (weapon === 'Glove') {
    const side = slot === 'rhand' ? -1 : 1, out = [side * (flip ? -1 : 1), 0, 0];
    const up = a0 === 1 ? E[2] : E[1], from = [E[a0], up, cross(E[a0], up)];
    spin(from, [out, E[1], cross(out, E[1])]); b = bounds(pos);
    const s = fit(4.6 / b.size[0], b.size); move(s, [-b.mid[0] * s + side * (b.size[0] * s * 0.5 + 0.2), -b.mid[1] * s + 0.2, -b.mid[2] * s]);
  } else {
    if ((slot === 'back') !== !!flip) spin([neg(E[0]), E[1], neg(E[2])], E); // 背中は、見せたい面を後ろへ向ける
    b = bounds(pos); const [x, y, z] = b.size;
    const s = fit(slot === 'head' ? (raw.wide || 5.2) / Math.max(x, z) : slot === 'shoulder' ? 7.2 / Math.max(x, z) : 8.5 / Math.max(x, y), b.size);
    const at = slot === 'head' ? [0, (y * s) / 2 + 0.2, -0.2] : slot === 'shoulder' ? [0, 3, -0.5] : [0, 3, -1.1 - (z * s) / 2];
    const add = raw.shift || [0, 0, 0]; // 帽子のように、決まった高さに乗せたい形のための調整
    move(s, b.mid.map((m, k) => at[k] + add[k] - m * s));
  }
  return { positions: pos, normals: nor, index: Array.from(raw.index), uvs: Array.from(raw.uvs) };
}

// いちばん上の部分（持ち手）が、左右に長いか
const crest = (pos, b) => { const t = [[], []], y = b.hi[1] - b.size[1] * 0.04; for (let i = 0; i < pos.length; i += 3) if (pos[i + 1] >= y) { t[0].push(pos[i]); t[1].push(pos[i + 2]); } return t.map((a) => a.reduce(([l, h], x) => [Math.min(l, x), Math.max(h, x)], [Infinity, -Infinity])); };
function ridge(pos, b) { const [x, z] = crest(pos, b).map(([l, h]) => h - l); return x >= z * 0.95; }
// にぎる点：持ち手の棒の中心。持ち手が無ければ、いちばん上の面
function handle(pos, index, b) {
  const [cx, cz] = crest(pos, b).map(([l, h]) => (l + h) / 2), H = b.size[1], x = cx + H * 1.3e-3, z = cz + H * 0.7e-3, hit = [];
  for (let i = 0; i < index.length; i += 3) { const [a, c, d] = [0, 1, 2].map((k) => index[i + k] * 3), det = (pos[c] - pos[a]) * (pos[d + 2] - pos[a + 2]) - (pos[d] - pos[a]) * (pos[c + 2] - pos[a + 2]); if (Math.abs(det) < 1e-12) continue;
    const u = ((x - pos[a]) * (pos[d + 2] - pos[a + 2]) - (pos[d] - pos[a]) * (z - pos[a + 2])) / det, v = ((pos[c] - pos[a]) * (z - pos[a + 2]) - (x - pos[a]) * (pos[c + 2] - pos[a + 2])) / det; if (u >= 0 && v >= 0 && u + v <= 1) hit.push(pos[a + 1] + u * (pos[c + 1] - pos[a + 1]) + v * (pos[d + 1] - pos[a + 1])); }
  const y = hit.sort((p, q) => q - p).filter((v, i) => !i || hit[i - 1] - v > H * 2e-3), bar = y.length > 1 && y[0] - y[1] < H * 0.15;
  return [cx, bar ? (y[0] + y[1]) / 2 : y.length ? y[0] : b.hi[1] - H * 0.02, cz];
}

function widest(pos, b) {
  const N = 40, lo = new Array(N).fill(Infinity), hi = new Array(N).fill(-Infinity);
  for (let i = 0; i < pos.length; i += 3) { const k = Math.min(N - 1, Math.floor(((pos[i + 1] - b.lo[1]) / (b.size[1] || 1)) * N)); lo[k] = Math.min(lo[k], pos[i + 2]); hi[k] = Math.max(hi[k], pos[i + 2]); }
  const w = hi.map((h, k) => Math.max(0, h - lo[k])), top = Math.max(...w); let s = 0, t = 0;
  w.forEach((x, k) => { if (x > top * 0.8) { s += x; t += x * (k + 0.5); } });
  return s ? t / s / N : 0.5;
}
