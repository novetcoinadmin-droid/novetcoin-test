// 絵に合わせて形を変える処理を、裏側で動かす
//   { template, views }        … 形を作る → { done: { mesh, image, notes } }
//   { brooch: 設定, views }    … アクセサリーを作る。設定の both が無ければ平たい飾り、あれば立体の小物
//   { redo, template, views, from }  … from：部品を残して作った形なら、その名前。 作った形に、絵を塗る用意をする → { ready: true }
//   { mold, base, n }          … 用意した形の絵だけを塗り直す → { painted: 画像, n }
import { makeShape, ornate, lineUp } from './shape.js';
import { score } from './score.js';
import { touch, sides, rateOf, shots } from './touch.js';
import { cornerNormals } from './normals.js';
import { repair, spots } from './refine.js';
import { makeHat } from './hull.js';
import { splitHead } from './head.js';
import { makeCharms, splitBag } from './charms.js';
import { makeMantle, ready } from './mantle.js';
import { makeBoard, faceOnly } from './shield.js';
import { makeBrooch } from './brooch.js';
import { relief } from './relief.js';
import { makeCloth } from './cloth.js';
import { makeBack, carvePack } from './back.js';
import { refitWear, lookBody, lookLeg, likeness } from './refit.js';
import { buildBasic, keepOf, HAND } from './basics.js';
import { remold, lookOwn } from './remold.js';
import { isGarment, garmentSlot, isCloth, isBack, isHat, isCase, GEAR, toRaw, settle } from './gear.js';
import { ShapeError } from './cutout.js';
// 武器は2とおりで作り、絵と見くらべて、近いほうを使う
//   部品を残す作り方：選んだ形の部品がそのまま残り、立体がきれい　輪郭から作る作り方：選んだ形に無い飾り（炎・鎖・羽など）も形になる
const GOAL = 0.9, TUNES = [{ core: 0.3, thin: 0.6 }, { core: 0.3, thin: 0.35 }]; // GOAL：一致度の基準。これより低ければ、自動でもう一度直す
const EVEN = 0.01; // 分けて作ったとき、これより点が下がったら、分ける前のほうを使う
const GAIN = 0.06; // 輪郭からのほうが、これだけ近いときに乗りかえる
//   盾は、横の絵では飾りと本体の区別がつかないので、正面と背面の近さで決める
async function makeWeapon(base, template, views, say, keep) {
  const plate = GEAR.has(base) && !isCase(base), near = ({ shape, list }) => { if (!plate) return shape; const l = list.filter((x) => x.id === 'front' || x.id === 'back'); return l.reduce((t, x) => t + x.shape, 0) / l.length; }, gain = plate ? 0.04 : GAIN;
  const rate = (m, prior) => { const v = score(m.mesh, m.image, views, 512, prior); if (plate) { const w = { front: 2, back: 1 }; let t = 0, c = 0; for (const x of v.list) if (w[x.id]) { t += x.color * w[x.id]; c += w[x.id]; } else x.color = null; v.color = t / c; } return v; }; // 盾の横は薄く、色はくらべない
  const outline = async (tune) => { try { const m = await makeShape(template, views, say, null, plate, null, tune); return { ...m, rate: rate(m), kept: false, tune }; } catch (e) { if (e instanceof ShapeError) return null; throw e; } };
  const a = await makeShape(keep.template, views, say, null, plate, keep); a.rate = rate(a); a.kept = true; let best = a;
  if (near(a.rate) <= (keep.line ? GOAL : 1 - gain)) { const b = await outline(null); if (b && near(b.rate) > near(a.rate) + gain) best = b; }
  // 盾：本体（いちばん大きい部分）と飾りに分けて作り直す。絵とくらべて、分ける前より悪くなければ、こちらを使う（本体がゆがまない）
  if (plate) { const b = await makeBoard(template, keep, views, a, say).catch((e) => { if (e instanceof ShapeError) return null; throw e; }); if (b) { b.rate = rate(b); b.kept = true; if (near(b.rate) >= near(best.rate) - 0.015 && b.rate.color >= best.rate.color - 0.03) { best = b; best.info = { cut: 'board' }; } } }
  const tunes = !plate && (views.left || views.right) && ornate(views.front) > 0.15 ? TUNES : []; // 横から見て飾りが本体をかくしているとき：飾りを薄くしてみる
  best = await polish(best, views, say, rate, best.kept ? [] : tunes.map((tune) => () => outline(tune))); if (best.kept || plate || HAND[base] === undefined) return best;
  // 持ち手と武器の部分に分けて作り直す。絵とくらべて、分ける前より悪くなければ、こちらを使う（持ち手が丸くきれいになる）
  const even = lineUp(template, views, HAND[base]); if (!even) return best; const tune = { ...best.tune, hand: HAND[base] }, look = (m, prior) => score(m.mesh, m.image, even, 512, prior);
  let two; try { two = { ...await makeShape(template, even, say, null, false, null, tune), kept: false, tune }; } catch (e) { if (e instanceof ShapeError) return best; throw e; } two.rate = look(two);
  two = await polish(two, even, say, look); if (two.fix && best.fix) two.fix.from = best.fix.from; const was = look(best);
  return two.rate.shape >= was.shape - EVEN && two.rate.color >= was.color - EVEN ? two : best;
}
// 一致度が基準に届かなければ、絵とちがう場所を直して、もう一度くらべる。良くなったときだけ使い、届くか、良くならなくなったら終わる
//   others：別の作り方の候補（1回目だけ試す）　pose：点を付けるときの向きに直した形
async function polish(best, views, say, rate, others = [], pose = (m) => m.mesh) {
  const ok = (r) => r.shape >= GOAL && r.color >= GOAL, better = (n, o) => n.shape + n.color > o.shape + o.color + 0.003 && n.shape > o.shape - 0.01 && n.color > o.color - 0.01, first = { shape: best.rate.shape, color: best.rate.color }; let rounds = 0;
  const paintOver = (m) => { const image = repair(pose(m), m.image, views, m.rate), n = { ...m, image, fixed: (m.fixed || 0) + 1 }; n.rate = rate(n, m.rate); return better(n.rate, m.rate) ? n : m; };
  while ((!ok(best.rate) || (!rounds && best.tilt?.floor)) && rounds < 3) { // すそをまっすぐに合わせた服は、1回は必ず直して、ずれた模様をそろえる
    rounds += 1; say('fix', { n: rounds, shape: best.rate.shape, color: best.rate.color }); let next = paintOver(best);
    if (rounds === 1) for (const make of others) { const t = await make(); if (!t) continue; const m = paintOver(t); if (better(m.rate, next.rate)) next = m; }
    if (next === best) break; const gain = next.rate.shape + next.rate.color - best.rate.shape - best.rate.color; best = next; if (gain < 0.015) break; // ほとんど伸びなくなったら終わる
  }
  best.fix = rounds ? { n: rounds, from: first, left: spots(best.rate, GOAL) } : null; return best;
}
const spin = (A) => { const o = new Float32Array(A.length); for (let i = 0; i < A.length; i += 3) { o[i] = A[i + 2]; o[i + 1] = A[i + 1]; o[i + 2] = -A[i]; } return o; }, pose = ({ mesh }) => ({ ...mesh, positions: spin(mesh.positions), normals: spin(mesh.normals) }); // 正面を +Z から +X へ
// 帽子と肩の布。形は1とおり。点を付けるときだけ、武器と同じ向き（正面が +X）にそろえる　make：形を作る処理
async function makeWorn(make, views, say, cloth, look = pose, fair = (v) => v, tell = null) { // cloth：肩の布と背中は、側面の形だけで見分ける　look：正面を +X に向けた形　fair：点の付け方の調整
  const sum = (m, v) => { const r = score(look(m), m.image, v, 512, null, 200); if (cloth) { const l = r.list.filter((x) => x.id === 'left' || x.id === 'right'); return l.reduce((n, x) => n + x.shape, 0) / l.length; } return r.shape < GOAL || r.color < GOAL ? r.shape + r.color : 9; }; let m = await make(views, say), use = views, other = (id) => id;
  // 側面の左と右が入れちがっていないか（「着る人から見た左」で描かれた絵が多い）。入れかえたほうがはっきり近ければ、入れかえて使う
  if (views.left || views.right) { const now = sum(m, views), turned = { ...views, left: views.right, right: views.left }, gain = tell && (await tell(turned)) - (await tell(views)), t = now < 9 && (!tell || gain > 0.02) && await make(turned, say); if (t && (tell || sum(t, turned) > now + (cloth ? 0.02 : 0.012))) { m = t; use = turned; other = (id) => ({ left: 'right', right: 'left' })[id] || id; m.notes = [...m.notes, '側面の「左」と「右」が入れかわっていたので、入れかえて作りました。']; } }
  const rate = (q, prior) => fair(score(look(q), q.image, use, 512, prior)); m.rate = rate(m); const best = await polish(m, use, say, rate, [], look);
  for (const x of [...best.rate.list, ...(best.fix?.left || [])]) x.id = other(x.id); best.used = use; best.swap = use !== views; return best;
}
// 頭。顔が描かれていれば、顔と頭（髪・かぶと）に分け、顔の場所を空けて作る。無ければ、これまでどおり
async function makeHead(views, say) {
  const cut = splitHead(views); if (!cut) return makeWorn(makeHat, views, say); const flip = (id) => (cut.turn ? { left: 'right', right: 'left' }[id] || id : id), use = Object.fromEntries(Object.entries(views).map(([k, v]) => [flip(k), v]));
  const m = await makeHat(use, say, { cut }), rate = (q, prior) => score(pose(q), q.image, use, 512, prior); m.rate = rate(m); const best = await polish(m, use, say, rate, [], pose);
  for (const x of [...best.rate.list, ...(best.fix?.left || [])]) x.id = flip(x.id); best.used = use; best.swap = cut.turn; best.notes = [...best.notes, '顔が描かれていたので、顔は作らず、ゲームのキャラクターの顔が見えるように空けました。']; best.info = { cut: 'face' }; return best;
}
// 肩。布から飛び出した飾り（肩当て・とげ・羽など）があれば、布と飾りに分けて作る。無ければ、これまでどおり
async function makeShoulder(base, views, say) {
  await ready(); return makeWorn((v, f) => { const one = makeCloth(base, v, f), two = makeMantle(base, v, f); if (!two) return one; const near = (m) => { const l = score(pose(m), m.image, v, 512, null, 200).list.filter((x) => x.id === 'front' || x.id === 'back'); return l.reduce((t, x) => t + x.shape, 0) / l.length; }; return near(two) >= near(one) - 0.015 ? { ...two, info: { cut: 'mantle' } } : one; }, views, say, true);
}
// 背中。正面の絵は、背負ったとき後ろから見える面（−Z）
const turn = (A) => { const o = new Float32Array(A.length); for (let i = 0; i < A.length; i += 3) { o[i] = -A[i + 2]; o[i + 1] = A[i + 1]; o[i + 2] = A[i]; } return o; }, behind = ({ mesh }) => ({ ...mesh, positions: turn(mesh.positions), normals: turn(mesh.normals) });
function makeCarried(base, views, say) {
  if (base === 'bwing') return makeWorn((v, f) => makeBack(base, v, f), views, say, true, behind, (v) => { const l = v.list.filter((x) => x.id === 'front' || x.id === 'back'); for (const x of v.list) if (!l.includes(x)) x.color = null; v.color = l.reduce((t, x) => t + x.color * (x.id === 'front' ? 2 : 1), 0) / (l.length + 1); return v; }); // 羽の横は薄く、色はくらべない
  const front = (m, v) => { const l = score(behind(m), m.image, v, 512, null, 200).list.filter((x) => x.id === 'front' || x.id === 'back'); return l.reduce((t, x) => t + x.shape, 0) / l.length; };
  const bag = async (v, f, more) => { // リュック：選んだ形を直すのが基本。形がはっきり離れているときだけ、絵の輪郭から作る
    const a = await makeBack(base, v, f), seen = score(behind(a), a.image, v, 512, null, 200), near = seen.shape, fits = Math.min(...seen.list.map((x) => x.shape)) > 0.95; if (near > 1 - GAIN && fits) return a; // どれか1つの向きだけ離れているのは、無地にある部品（丸めた毛布など）が絵に無いとき
    const b = await carvePack(v, f, more).catch((e) => { if (e instanceof ShapeError) return null; throw e; }); return b && score(behind(b), b.image, v, 512, null, 200).shape > near + (fits ? 0.04 : 0.02) ? b : a;
  };
  return makeWorn(async (v, f) => { // 飾り（羽・とげ・鈴など）があれば、袋と分けて作る。分けないほうは、飾りが奥まで伸びて輪になるので、輪郭が少し近いだけなら選ばない
    await ready(); const one = await bag(v, f), two = await makeCharms(v, f, (u) => bag(u, f, { target: 1250 })); return two && front(two, v) >= front(one, v) - 0.05 ? { ...two, info: { cut: 'charms' } } : one;
  }, views, say, true, behind, undefined, async (v) => { // 左右の見分けは、前後のちがいがある無地の形で行う（絵の輪郭から作る形は、どちら向きでも同じ点になる）
    const u = splitBag(v), w = u ? Object.fromEntries(Object.entries(u).map(([k, x]) => [k, x.body.img])) : v, m = await makeBack(base, w), l = score(behind(m), m.image, w, 512, null, 200).list.filter((x) => x.id === 'left' || x.id === 'right'); return l.reduce((n, x) => n + x.shape, 0) / l.length; });
}
// 部位の中を分けて合わせたものと、分けずに合わせたものを作り、絵に近いほうを使う（身体は上下、足は腰・脚・くつ）
const makeParted = (base, views, say, look, near = 0.01) => { const sum = (m, v) => score(look(m), m.image, v, 512, null, 200); return makeWorn((v, f) => { const one = refitWear(base, v, f), two = refitWear(base, v, f, true), a = sum(one, v), b = sum(two, v); return b.shape + b.color >= a.shape + a.color - near && b.shape >= a.shape - 0.015 ? two : one; }, views, say, true, look); };
// 身体。点を付けるときだけ、腕を絵と同じ角度に下ろす（できあがる形や、動きに使うデータは変えない）
const makeTop = (base, views, say) => makeParted(base, views, say, (m) => lookBody(m.mesh, m.tilt));
const makeBottom = (base, views, say) => makeParted(base, views, say, (m) => lookLeg(m.mesh, m.tilt || {}), 0.03); // すその角をまっすぐにした分だけ、丸いすその絵とは点が少し離れる
// 共有ライブラリの形を、絵に合わせて直す（remold.js）。own：土台にする形
async function makeOwn(own, views, say) {
  const m = remold(own, views, say), use = m.swap ? Object.fromEntries(Object.entries({ ...views, left: views.right, right: views.left }).filter(([, v]) => v)) : views, look = lookOwn(m.set, m.sl), other = (id) => (m.swap ? { left: 'right', right: 'left' }[id] || id : id), rate = (q, prior) => score(look(q.mesh), q.image, use, 512, prior);
  m.rate = rate(m); const best = await polish(m, use, say, rate, [], (q) => look(q.mesh)); for (const x of [...best.rate.list, ...(best.fix?.left || [])]) x.id = other(x.id); return { ...best, used: use, look, apart: own.weapon ? m.near.lap < 0.7 : m.near.first < 0.63 || m.near.lap < 0.8 }; // first：直す前の重なり、lap：直したあとの重なり。細長い武器は、少しのずれで first が減るので見ない
}
// 平たい飾り。基準に届かなければ、すき間や細い線をもっと残した形も試す
async function makeFlat(views, say, set) {
  if (set.both) return makeSolid(views, say, set);
  let front = null; const make = async (more) => { const m = await makeBrooch(views, say, { ...set, ...more }); front ||= m.front; m.rate = rate(m); return m; }, rate = (q, prior) => score(pose(q), q.image, { front }, 512, prior);
  const m = await make({}), best = await polish(m, { front }, say, rate, [{ fill: 0.008, thin: 0.003 }].map((x) => () => make(x)), pose); return best;
}
// 立体の小物。直すときは正面と背面だけを見て、最後に真横もくらべる（真横の絵は、手前の部分しか写らない）
async function makeSolid(views, say, set) {
  let seen = null; const make = async (more) => { const m = await makeBrooch(views, say, { ...set, ...more }); seen ||= { front: m.front, ...(m.back ? { back: m.back } : {}) }; m.rate = rate(m); return m; }, rate = (q, prior) => score(pose(q), q.image, seen, 512, prior);
  const m = await polish(await make({}), seen, say, rate, [{ fill: 0.008, thin: 0.003 }].map((x) => () => make(x)), pose); if (views.left || views.right) { const { back, front, ...sides } = views; m.rate = score(pose(m), m.image, { ...seen, ...sides }, 512); } return m;
}
// 絵とちがう場所を直した分と、囲んで直した分（marks）を、塗り直した画像にも足す（ブロックで動かして色が変わった所は、動かしたほうを使う）
function again(plain, mesh, views, times, marks) {
  let image = plain, rate = null; for (let n = 0; n < times; n += 1) { rate = score(mesh, image, views, 512, rate); image = repair(mesh, image, views, rate); }
  for (const m of marks) if (m.kind !== 'bump') { const it = { mesh, image, views, look: (q) => q }; rate = score(mesh, image, views, 512, rate); image = sides(it, rate, m).image; }
  const same = (a, b, i) => a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2], spot = []; for (let i = 0; i < plain.length; i += 4) if (!same(plain, image, i)) spot.push(i);
  return (to) => { for (const i of spot) if (same(plain, to, i)) for (let e = 0; e < 3; e += 1) to[i + e] = image[i + e]; };
}
let kept = null; // { paint, mesh, over }
// ---------- 画像と見くらべて、囲んだ所を直す ----------
let now = null, steps = []; // now = { mesh, image, views, look, rate }　steps：1つ前に戻すための控え
// できあがった形を、絵と同じ向き（正面が +X）にする。base が無いのは、画像から作った小物
const lookOf = (base, tilt) => (!base ? (mesh) => pose({ mesh }) : isGarment(base) ? (garmentSlot(base) === 'body' ? (m) => lookBody(m, tilt) : (m) => lookLeg(m, tilt || {})) : isBack(base) ? (mesh) => behind({ mesh }) : GEAR.has(base) ? (mesh) => pose({ mesh }) : (m) => m);
// 小物の「盛り上げる」：囲んだ中の宝石を見分け、その高さを足して作り直す。前に囲んで直した所は、同じ順でもう一度直す
async function lift(mark) {
  const no = (say) => ({ it: now, rate: now.rate, ok: false, say }); if (!now.src || (mark.id !== 'front' && !(mark.id === 'back' && now.views.back))) return no('盛り上げられるのは、正面か背面の絵で囲んだときだけです。');
  const r = relief(now.views[mark.id], mark.poly); if (!r) return no('盛り上げる所を見分けられませんでした。宝石を1つずつ、少し大きめに囲んでください。');
  const raise = [...(now.raise || []), { ...r, id: mark.id }], made = await makeFlat(now.src.views, () => {}, { ...now.src.brooch, raise }); let it = { ...now, mesh: made.mesh, image: made.image, raise }, rate = rateOf(it); for (const m of now.log || []) { const q = touch(it, rate, m); if (q.ok) { it = q.it; rate = q.rate; } }
  return { it, rate, ok: true, kind: 'raise', say: `${r.count ? `囲んだ中の${r.count}か所を盛り上げました。` : '囲んだ所を盛り上げました。'}「回して見る」で確かめてください。もう一度囲むと、さらに高くなります。` };
}
const showNow = (more = {}) => { const { mesh, image, rate, views } = now, pics = shots(now, rate); postMessage({ checked: { mesh, image, shots: pics, back: steps.length, rate: { shape: rate.shape, color: rate.color, list: rate.list.map(({ id, shape, color }) => ({ id, shape, color })) }, ids: Object.keys(views), ...more } }); };
function begin(mesh, image, views, base, tilt, look = lookOf(base, tilt)) { const v = Object.fromEntries(['front', 'left', 'right', 'back'].filter((k) => views[k]).map((k) => [k, views[k]])); now = { mesh, image, views: v, look }; now.rate = rateOf(now); steps = []; }
// 選んだ形と、正面の絵の形が、離れすぎていないか（身体・足は refit.js が理由つきで調べる）。細い物ほど、少しのずれで重なりが減る
const LEAST = { bbow: 0.1, bwing: 0.3, bsword: 0.3, bdagger: 0.3, bstaff: 0.3, bhammer: 0.3, btrident: 0.25, bdrape: 0.3, blance: 0.3 };
async function apart(base, front) { const flat = isCloth(base) || isBack(base), mesh = isCloth(base) ? makeCloth(base).mesh : isBack(base) ? (await makeBack(base)).mesh : buildBasic(base); const like = (flip) => likeness(mesh, front, flat ? 0 : 2, flip); return Math.max(like(!isCloth(base)), base === 'bbow' ? like(false) : 0) < (LEAST[base] ?? 0.5); }
onmessage = async ({ data: { template, views, redo, mold, base, n, from, tune, fixed, brooch, marks = [], check, mark, back, own } }) => {
  try {
    if (check) { if (check.mesh) begin(check.mesh, check.image, (tune?.hand !== undefined && lineUp(template, views, tune.hand)) || views, base, check.tilt); showNow(); return; } // check.mesh：わざと崩した形で試すとき（確認用）
    if (mark) { const r = mark.kind === 'raise' ? await lift(mark) : touch(now, now.rate, mark); if (r.ok) { steps.push(now); now = { ...r.it, rate: r.rate, log: r.kind === 'raise' ? now.log : [...(now.log || []), { ...mark, kind: r.kind, both: r.both, more: r.more }] }; } showNow({ say: r.say, ok: r.ok, kind: r.kind, both: r.both, more: r.more }); return; }
    if (back) { if (steps.length) now = steps.pop(); showNow({ say: '1つ前に戻しました。', undone: true }); return; }
    if (mold) { const image = kept.paint(kept.mesh, base, mold); if (kept.over) kept.over(image); postMessage({ painted: image, n }, [image.buffer]); return; }
    if (own) { const say = (step, fix) => postMessage({ step, fix }), m = await makeOwn(own, views, say); postMessage({ done: { mesh: m.mesh, image: m.image, notes: m.swap ? ['側面の「左」と「右」が入れかわっていたので、入れかえて作りました。'] : [], why: [], tilt: null, kept: true, tune: null, fixed: m.fixed || 0, swap: m.swap, fix: m.fix || null, rate: { shape: m.rate.shape, color: m.rate.color, list: m.rate.list.map(({ id, shape, color }) => ({ id, shape, color })) }, apart: m.apart } }); begin(m.mesh, m.image, m.used, base, null, m.look); return; }
    if (redo) { const keep = keepOf(from); redo.normals ||= cornerNormals(redo.positions, redo.index, keep ? undefined : 0.6); // 色を直すときに、面の向きを使う
      if (tune?.hand !== undefined) views = lineUp(template, views, tune.hand) || views; kept = { ...(await makeShape(keep?.template || template, tune?.face ? faceOnly(views) : views, undefined, redo, false, keep, tune)), mesh: redo }; if (fixed || marks.length) kept.over = again(kept.paint(redo), redo, views, fixed || 0, marks); postMessage({ ready: true }); return; }
    const say = (step, fix) => postMessage({ step, fix }), keep = keepOf(base); const made = brooch ? await makeFlat(views, say, brooch) : isGarment(base) ? (garmentSlot(base) === 'body' ? await makeTop(base, views, say) : await makeBottom(base, views, say)) : isCloth(base) ? await makeShoulder(base, views, say) : isBack(base) ? await makeCarried(base, views, say) : isHat(base) ? await makeHead(views, say) : keep ? await makeWeapon(base, template, views, say, keep) : await makeShape(keep?.template || template, views, say, null, GEAR.has(base), keep); let { mesh } = made; const { image, notes } = made;
    if (isHat(base)) mesh = made.seat ? { ...mesh, seat: made.seat } : settle(mesh, base); else if (GEAR.has(base) && !isCloth(base) && !isBack(base) && !isGarment(base)) { if (!made.kept && !isCase(base) && !views.left && !views.right) for (let i = 0; i < mesh.positions.length; i += 3) if (mesh.positions[i] < 0) mesh.positions[i] *= 0.35; mesh = toRaw(mesh, base); } // 盾の裏は、平らに近づける
    const r = { mesh, image, notes, why: made.rate?.shape > 0.85 ? [] : made.why || [], tilt: made.tilt || null, kept: made.kept ?? true, tune: made.tune || null, cut: made.info?.cut ?? made.info?.three, fixed: made.fixed || 0, swap: !!made.swap, fix: made.fix || null, rate: made.rate && { shape: made.rate.shape, color: made.rate.color, list: made.rate.list.map(({ id, shape, color }) => ({ id, shape, color })) }, apart: !brooch && !isGarment(base) && !(made.rate?.shape > 0.85) && await apart(base, views.front) };
    const shown = brooch ? { front: made.front, ...(made.back ? { back: made.back } : {}), ...(views.left ? { left: views.left } : {}), ...(views.right ? { right: views.right } : {}) } : made.used || views; postMessage({ done: r });
    begin(mesh, image, (made.tune?.hand !== undefined && lineUp(template, shown, made.tune.hand)) || shown, base, made.tilt); if (brooch) now.src = { views, brooch };
  } catch (e) { if (!(e instanceof ShapeError)) console.error(e); postMessage({ error: e instanceof ShapeError ? e.message : '形を作る途中で止まりました。別の画像で試してください。' }); }
};
