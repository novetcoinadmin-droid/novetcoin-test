// 絵に合わせて形を変える処理を、裏側で動かす
//   { template, views }        … 形を作る → { done: { mesh, image, notes } }
//   { redo, template, views, from }  … from：部品を残して作った形なら、その名前。 作った形に、絵を塗る用意をする → { ready: true }
//   { mold, base, n }          … 用意した形の絵だけを塗り直す → { painted: 画像, n }
import { makeShape } from './shape.js';
import { score } from './score.js';
import { makeHat } from './hull.js';
import { makeCloth } from './cloth.js';
import { makeBack } from './back.js';
import { refitWear, likeness } from './refit.js';
import { buildBasic, keepOf } from './basics.js';
import { isGarment, isCloth, isBack, isHat, GEAR, toRaw, settle } from './gear.js';
import { ShapeError } from './cutout.js';
// 武器は2とおりで作り、絵と見くらべて、近いほうを使う
//   部品を残す作り方：選んだ形の部品がそのまま残り、立体がきれい　輪郭から作る作り方：選んだ形に無い飾り（炎・鎖・羽など）も形になる
const GAIN = 0.06; // 輪郭からのほうが、これだけ近いときに乗りかえる
//   盾は、横の絵では飾りと本体の区別がつかないので、正面と背面の近さで決める
async function makeWeapon(base, template, views, say, keep) {
  const plate = GEAR.has(base), near = ({ shape, list }) => { if (!plate) return shape; const l = list.filter((x) => x.id === 'front' || x.id === 'back'); return l.reduce((t, x) => t + x.shape, 0) / l.length; }, gain = plate ? 0.04 : GAIN;
  const rate = (m) => { const v = score(m.mesh, m.image, views); if (plate) { const w = { front: 2, back: 1 }; let t = 0, c = 0; for (const x of v.list) if (w[x.id]) { t += x.color * w[x.id]; c += w[x.id]; } else x.color = null; v.color = t / c; } return v; }, a = await makeShape(keep.template, views, say, null, plate, keep), sa = rate(a); a.rate = sa; a.kept = true; if (keep.line || near(sa) > 1 - gain) return a;
  let b; try { b = await makeShape(template, views, say, null, plate, null); } catch (e) { if (e instanceof ShapeError) return a; throw e; }
  b.rate = rate(b); b.kept = false; return near(b.rate) > near(sa) + gain ? b : a;
}
let kept = null; // { paint, mesh }
// 選んだ形と、正面の絵の形が、離れすぎていないか（身体・足は refit.js が理由つきで調べる）。細い物ほど、少しのずれで重なりが減る
const LEAST = { bbow: 0.1, bwing: 0.3, bsword: 0.3, bdagger: 0.3, bstaff: 0.3, bhammer: 0.3, btrident: 0.25, bdrape: 0.3, blance: 0.3 };
async function apart(base, front) { const flat = isCloth(base) || isBack(base), mesh = isCloth(base) ? makeCloth(base).mesh : isBack(base) ? (await makeBack(base)).mesh : buildBasic(base); const like = (flip) => likeness(mesh, front, flat ? 0 : 2, flip); return Math.max(like(!isCloth(base)), base === 'bbow' ? like(false) : 0) < (LEAST[base] ?? 0.5); }
onmessage = async ({ data: { template, views, redo, mold, base, n, from } }) => {
  try {
    if (mold) { const image = kept.paint(kept.mesh, base, mold); postMessage({ painted: image, n }, [image.buffer]); return; }
    if (redo) { const keep = keepOf(from); kept = { ...(await makeShape(keep?.template || template, views, undefined, redo, false, keep)), mesh: redo }; postMessage({ ready: true }); return; }
    const say = (step) => postMessage({ step }), keep = keepOf(base); const made = isGarment(base) ? refitWear(base, views, say) : isCloth(base) ? makeCloth(base, views, say) : isBack(base) ? await makeBack(base, views, say) : isHat(base) ? await makeHat(views, say) : keep ? await makeWeapon(base, template, views, say, keep) : await makeShape(keep?.template || template, views, say, null, GEAR.has(base), keep); let { mesh } = made; const { image, notes } = made;
    if (isHat(base)) mesh = settle(mesh, base); else if (GEAR.has(base) && !isCloth(base) && !isBack(base) && !isGarment(base)) { if (!made.kept && !views.left && !views.right) for (let i = 0; i < mesh.positions.length; i += 3) if (mesh.positions[i] < 0) mesh.positions[i] *= 0.35; mesh = toRaw(mesh, base); } // 盾の裏は、平らに近づける
    const r = { mesh, image, notes, why: made.why || [], kept: made.kept ?? true, rate: made.rate && { shape: made.rate.shape, color: made.rate.color, list: made.rate.list.map(({ id, shape, color }) => ({ id, shape, color })) }, apart: !isGarment(base) && !(made.rate?.shape > 0.85) && await apart(base, views.front) };
    postMessage({ done: r }, [r.mesh.positions.buffer, r.mesh.index.buffer, r.mesh.normals.buffer, r.mesh.uvs.buffer, r.image.buffer]);
  } catch (e) { if (!(e instanceof ShapeError)) console.error(e); postMessage({ error: e instanceof ShapeError ? e.message : '形を作る途中で止まりました。別の画像で試してください。' }); }
};
