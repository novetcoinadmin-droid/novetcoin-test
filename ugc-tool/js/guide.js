// 画像AIに、元素騎士の体型で四面図を描いてもらうための材料を作る
//   体型の見本：測った比率から自分で描いた、無地のマネキン（公式の形や画像は使わない）
//   参考の絵：三面図1枚、または正面・側面・背面の3枚を1枚に並べたもの
const TAU = Math.PI * 2, mix = (a, b, t) => a + (b - a) * t;
// 形：輪を重ねる。数字は [位置, 中心1, 中心2, 半径1, 半径2]
const BODY = [[9.95, 0, -0.3, 0.44, 0.44], [9.45, 0, -0.3, 0.5, 0.5], [9.2, 0, -0.28, 0.82, 0.58], [8.95, 0, -0.2, 1.08, 0.72], [8.5, 0, -0.04, 1.2, 0.93], [8, 0, 0.06, 1.18, 1.02], [7.5, 0, 0.1, 1.12, 0.95], [7.1, 0, 0.14, 1.05, 0.88], [6.8, 0, 0.13, 1.02, 0.86], [6.4, 0, 0.06, 1.12, 0.88], [6, 0, 0, 1.26, 0.94], [5.4, 0, -0.03, 1.42, 0.98], [4.9, 0, 0, 1.4, 0.88], [4.55, 0, 0.03, 1.15, 0.72], [4.3, 0, 0.04, 0.7, 0.5], [4.2, 0, 0.04, 0.01, 0.01]];
const LEG = [[4.9, 0.74, 0.02, 0.66, 0.8], [4.4, 0.8, 0.04, 0.62, 0.68], [4, 0.83, 0.04, 0.56, 0.6], [3.4, 0.85, 0.07, 0.48, 0.55], [2.8, 0.87, 0.08, 0.44, 0.54], [2.4, 0.88, 0, 0.42, 0.52], [2, 0.89, -0.15, 0.38, 0.48], [1.2, 0.89, -0.28, 0.35, 0.42], [0.7, 0.89, -0.29, 0.35, 0.42], [0.35, 0.89, -0.28, 0.34, 0.4]];
const FOOT = [[-0.76, 0.34, 0.89, 0.01, 0.01], [-0.74, 0.34, 0.89, 0.12, 0.14], [-0.62, 0.36, 0.89, 0.34, 0.33], [-0.2, 0.42, 0.89, 0.42, 0.39], [0.25, 0.32, 0.89, 0.32, 0.41], [0.6, 0.24, 0.89, 0.24, 0.37], [0.78, 0.18, 0.89, 0.12, 0.2], [0.8, 0.18, 0.89, 0.01, 0.01]];
const ARM = [[0.5, 8.48, -0.18, 0.01, 0.01], [0.62, 8.48, -0.18, 0.3, 0.36], [0.85, 8.5, -0.2, 0.42, 0.48], [1.5, 8.56, -0.21, 0.42, 0.46], [2.9, 8.56, -0.22, 0.36, 0.4], [4.1, 8.6, -0.18, 0.32, 0.34], [4.35, 8.63, -0.15, 0.36, 0.38], [4.75, 8.65, -0.14, 0.38, 0.42], [5.05, 8.64, -0.14, 0.32, 0.36], [5.2, 8.62, -0.14, 0.12, 0.14], [5.22, 8.62, -0.14, 0.01, 0.01]];
const HEAD = Array.from({ length: 15 }, (_, i) => { const a = (i / 14) * Math.PI, s = Math.max(0.02, Math.sin(a)); return [11.55 + 2.15 * Math.cos(a), 0, -0.1, 1.95 * s, 1.95 * s]; });
const SWAP = { x: [0, 1, 2], y: [1, 0, 2], z: [2, 1, 0] };
function quads(axis, rows, name, side = 1) {
  const K = 36, N = 5, at = SWAP[axis], fine = rows.flatMap((r, i) => (i === rows.length - 1 ? [r] : Array.from({ length: N }, (_, k) => r.map((v, j) => mix(v, rows[i + 1][j], k / N)))));
  const ring = fine.map((r) => Array.from({ length: K }, (_, k) => { const p = [0, 0, 0], a = (k / K) * TAU; p[at[0]] = r[0]; p[at[1]] = r[1] + r[3] * Math.cos(a); p[at[2]] = r[2] + r[4] * Math.sin(a); p[0] *= side; return p; }));
  return ring.slice(1).flatMap((b, i) => b.map((_, k) => { const n = (k + 1) % K, m = [0, 1, 2].map((j) => mix(fine[i][j], fine[i + 1][j], 0.5)), c = [0, 0, 0]; c[at[0]] = m[0]; c[at[1]] = m[1]; c[at[2]] = m[2]; c[0] *= side; return { name, c, p: [ring[i][k], ring[i][n], b[n], b[k]] }; }));
}
// 腕を下げた姿（マントや背中の装備のとき）
const lower = (q) => { const turn = ([x, y, z]) => { const s = Math.sign(x) || 1, a = -1.1, u = Math.abs(x) - 0.86, v = y - 8.5; return [s * (0.86 + u * Math.cos(a) - v * Math.sin(a)), 8.5 + u * Math.sin(a) + v * Math.cos(a), z]; }; return { ...q, p: q.p.map(turn), c: turn(q.c) }; };

// 部位ごとの見せ方：half＝横の半分　y＝下と上　on＝装備が付く所　say＝お願い文
const KIND = {
  head: { half: 3.6, y: [8.6, 15.6], on: (q) => q.name === 'head' && q.c[1] > 11.6, what: '頭にかぶる装備', fit: '頭の幅、かぶる深さ', only: '頭にかぶる装備だけを描き、顔・髪・首・体は描かない' },
  body: { half: 5.6, y: [4.2, 10.3], on: (q) => (q.name === 'body' && q.c[1] > 5.3 && q.c[1] < 9.5) || q.name === 'arm', what: '上半身の服と両手', fit: '肩幅、胸と腰の太さ、腰のくびれの高さ、袖の太さと長さ、手の位置と大きさ、すその位置', only: '上半身の服と両手だけを描き、頭・顔・髪・下半身は描かない', must: '両手は必ず描く。4つの絵とも、手首から指先まで袖口とつなげる。1枚目に手袋があればその手袋、なければ素手にする。手は軽く握った、単純な形にする', pose: '腕は見本と同じく真横に水平に伸ばし、袖と胴をくっつけない' },
  leg: { half: 2.9, y: [-0.3, 7.4], on: (q) => (q.name === 'body' && q.c[1] < 6.9) || q.name === 'leg' || q.name === 'foot', what: '下半身の服と靴', fit: '腰の幅と高さ、脚の太さと長さ、ひざと足首の高さ、足の大きさ', only: '腰から下の服と靴だけを描き、肌・上半身・手は描かない', pose: '脚は見本と同じくまっすぐ立て、左右の脚をくっつけない' },
  shoulder: { half: 4.4, y: [-0.3, 10.6], down: true, on: (q) => (q.name === 'body' && q.c[1] > 8.2 && q.c[1] < 9.6) || (q.name === 'arm' && q.c[1] > 7.7), what: '肩に付ける装備', fit: '肩幅、首まわりの大きさ、全体の丈', only: '肩の装備だけを描き、体・頭・服は描かない' },
  back: { half: 5.2, y: [-0.3, 13.9], down: true, on: (q) => q.name === 'body' && q.c[1] > 6.8 && q.c[1] < 9.4, what: '背中に付ける装備', fit: '背中の幅、付く高さ、全体の丈', only: '背中の装備だけを描き、体・頭・服は描かない' },
};
export const canGuide = (slot) => slot in KIND;
const LAYOUT = [['正面', ([x, y, z]) => [x, y, z]], ['背面', ([x, y, z]) => [-x, y, -z]], ['左側面', ([x, y, z]) => [z, y, -x]], ['右側面', ([x, y, z]) => [-z, y, x]]]; // [画面の横, 高さ, 手前]
const sheet = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.imageSmoothingQuality = 'high'; x.textAlign = 'center'; x.textBaseline = 'middle'; return [c, x]; };
const label = (x, text, cx, cy) => { x.fillStyle = '#333'; x.font = 'bold 26px sans-serif'; x.fillText(window.UGCLang.t(text), cx, cy); };

export function modelSheet(slot) {
  const { half, y: [y0, y1], on, down } = KIND[slot], W = 768, BAND = 46, k = W / (2 * half), H = Math.round((y1 - y0) * k), [c, x] = sheet(W * 2, (H + BAND) * 2);
  const arms = [1, -1].flatMap((s) => quads('x', ARM, 'arm', s)), all = [...quads('y', BODY, 'body'), ...quads('y', HEAD, 'head'), ...(down ? arms.map(lower) : arms), ...[1, -1].flatMap((s) => [...quads('y', LEG, 'leg', s), ...quads('z', FOOT, 'foot', s)])].map((q) => ({ ...q, on: on(q) }));
  LAYOUT.forEach(([name, see], i) => {
    const ox = (i % 2) * W, oy = Math.floor(i / 2) * (H + BAND); x.save(); x.beginPath(); x.rect(ox, oy, W, H); x.clip();
    const seen = all.map((q) => {
      const p = q.p.map(see), m = [0, 1, 2].map((j) => (p[0][j] + p[1][j] + p[2][j] + p[3][j]) / 4), o = see(q.c), u = [0, 1, 2].map((j) => p[2][j] - p[0][j]), v = [0, 1, 2].map((j) => p[3][j] - p[1][j]);
      let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...n) || 1, s = n[0] * (m[0] - o[0]) + n[1] * (m[1] - o[1]) + n[2] * (m[2] - o[2]) < 0 ? -1 : 1; n = n.map((e) => (e / l) * s);
      return { p, z: m[2], n, on: q.on };
    }).filter((q) => q.n[2] > -0.05).sort((a, b) => a.z - b.z);
    for (const q of seen) { const t = Math.min(1, 0.6 + 0.3 * Math.max(0, q.n[2]) + 0.16 * Math.max(0, q.n[1])); x.fillStyle = x.strokeStyle = `rgb(${(q.on ? [255, 190, 92] : [206, 211, 219]).map((e) => Math.round(e * t)).join()})`; x.lineWidth = 1; x.beginPath(); q.p.forEach((p, j) => x[j ? 'lineTo' : 'moveTo'](ox + W / 2 + p[0] * k, oy + (y1 - p[1]) * k)); x.closePath(); x.fill(); x.stroke(); }
    x.restore(); label(x, name, ox + W / 2, oy + H + BAND / 2);
  });
  return c;
}

export const PARTS = [['front', '正面'], ['side', '側面'], ['back', '背面']];
// 3枚の絵を、高さをそろえて1枚に並べる
export function joinSheet(pics) {
  const list = PARTS.filter(([id]) => pics[id]), H = 900, PAD = 40, BAND = 60, wide = list.map(([id]) => Math.round((pics[id].width / pics[id].height) * H)), [c, x] = sheet(wide.reduce((s, w) => s + w + PAD, PAD), H + PAD + BAND); let at = PAD;
  list.forEach(([id, name], i) => { x.drawImage(pics[id], at, PAD, wide[i], H); label(x, name, at + wide[i] / 2, PAD + H + BAND / 2); at += wide[i] + PAD; });
  return c;
}
export async function openPicture(file, white = false) { // white：透明な所を白にする
  let b; try { b = await createImageBitmap(file); } catch { throw new Error('この画像は開けませんでした。PNGかJPEGの画像を選んでください。'); }
  const k = Math.min(1, (white ? 4096 : 1800) / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k)); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; if (white) { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); } x.drawImage(b, 0, 0, c.width, c.height); b.close(); return c;
}

// お願い文。mode：'one'＝三面図1枚、'three'＝向きごとの絵
export function promptFor(slot, { mode, pics, name }) {
  const K = KIND[slot], has = PARTS.filter(([id]) => pics[id]).map(([, n]) => n), none = PARTS.filter(([id]) => !pics[id]).map(([, n]) => n), item = name ? `「${name}」（${K.what}）` : K.what;
  const first = mode === 'one' ? 'デザインの三面図です。細部の拡大図・色見本・文字が入っている場合は、デザインを知るための参考にだけ使ってください' : `デザインの絵です（${has.join('・')}）。${none.length ? `${none.join('と')}の絵はないので、ある絵とつながるように補ってください` : '3つとも同じ装備です'}`;
  return window.UGCLang.lines(`画像を2枚添付します。
1枚目：${first}。
2枚目：着せる体の見本です。頭が大きく手足が短い、ゲームのキャラクターの体型です。オレンジ色の所が、装備の付く場所です。

1枚目の${item}を、2枚目の体型に合わせて描き直し、四面図を1枚の画像にしてください。3Dモデルを作るための資料に使います。

【体型】
・1枚目の体つきや頭身は使わず、必ず2枚目に合わせる
・合わせる所：${K.fit}
・4つの絵とも、2枚目と同じ大きさ・同じ位置に描く

【デザイン】
・1枚目の形、色、柄、飾りの数と位置を変えない。新しい飾りを足さない
・体型に合わせて縮めるとき、細かすぎる飾りは少し大きめに、はっきり描く
・4つの絵で、同じ飾りは同じ高さにそろえる

【並べ方】2枚目と同じ、2列2段
・左上：正面
・右上：背面
・左下：左側面（正面の絵の左側から見た姿。前が絵の右を向く）
・右下：右側面（正面の絵の右側から見た姿。前が絵の左を向く）

【描き方】
・${K.only}。見本のマネキンやオレンジ色も描かない${K.must ? `\n・${K.must}` : ''}${K.pose ? `\n・${K.pose}` : ''}
・遠近感をつけず、真正面・真横・真後ろからまっすぐ見た図にする
・背景は白一色。影・文字・線・枠は入れない
・どの絵も切れずに全体を入れ、となりの絵と重ねない`);
}
