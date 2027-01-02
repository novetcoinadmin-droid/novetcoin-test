// エフェクトモード：FBX・テクスチャ・設定ファイルの3つを、そのまま表示する（ポリゴンを減らさない・画像を小さくしない・どこにも送らない）
import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { LoadError } from './glb.js';
import { loadMannequin } from './assets.js';
import { slotOf, EFFECT_SLOTS } from './data.js';
import { findHollow } from './hollow.js';
import { startRain } from './rain.js';
import { readFBX } from './fbx-reader.js';
import { readEffect, createEffect } from './particles.js';

const $ = (id) => document.getElementById(id), stage = $('stage'), bad = $('bad'), msg = $('msg');
const renderer = new THREE.WebGLRenderer({ antialias: true }); renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.domElement.setAttribute('role', 'img'); renderer.domElement.setAttribute('aria-label', '装備とエフェクトの3D表示'); stage.prepend(renderer.domElement);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 0.1, 2000), ctl = new OrbitControls(camera, renderer.domElement); ctl.enableDamping = true;
scene.add(new THREE.HemisphereLight('#ffffff', '#8d94a8', 2.5)); const sun = new THREE.DirectionalLight('#fff6e6', 1.5); camera.add(sun); sun.position.set(-4, 7, 9); scene.add(camera);

// ---- 背景。編集画面と同じ、ドリペディアの緑のデジタル空間（元素メーカーと同じ空にはしない：管理人の判断）。光を足すエフェクトが正しく重なるように、3Dの中の背景として描く
startRain(stage); const rain = $('rain'); let wet = 0, sea = null;
function backdrop(now) { if (!rain.width || !rain.height) return; if (!sea || sea.userData.w !== rain.width || sea.userData.h !== rain.height) { sea?.dispose(); sea = new THREE.CanvasTexture(rain); sea.colorSpace = THREE.SRGBColorSpace; sea.generateMipmaps = false; sea.minFilter = THREE.LinearFilter; sea.userData = { w: rain.width, h: rain.height }; scene.background = sea; } else if (now - wet > 80) { wet = now; sea.needsUpdate = true; } }
// ---- 基礎モデル（編集画面と同じ素体・取り付け位置・足もとの台）
const disc = new THREE.Mesh(new THREE.CircleGeometry(6.4, 64), new THREE.MeshBasicMaterial({ color: '#03201a', transparent: true, opacity: 0.6 })), ring = new THREE.Mesh(new THREE.RingGeometry(6.3, 6.45, 96), new THREE.MeshBasicMaterial({ color: '#3dffb4', transparent: true, opacity: 0.55 })); disc.rotation.x = ring.rotation.x = -Math.PI / 2; disc.position.y = -0.02; scene.add(disc, ring);
const held = new THREE.Group(); held.matrixAutoUpdate = false; scene.add(held); // 装備とエフェクトを入れる所。選んだ部位の取り付け位置に動く
const look = { sex: 'female', slot: 'rhand', glove: false, bald: false }, bodies = {}, PARTS = EFFECT_SLOTS; let man = null;
const ready = loadMannequin().then((m) => { man = m; const mat = new THREE.MeshLambertMaterial({ color: '#c9ced9' }); for (const sex of ['female', 'male']) { const g = new THREE.Group(); for (const p of m[sex].parts) { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3)); geo.setIndex(p.index); geo.computeVertexNormals(); const o = new THREE.Mesh(geo, mat); o.name = p.name; g.add(o); } scene.add(g); bodies[sex] = g; } wear(); home(); });
ready.catch((e) => { console.error(e); bad.textContent = '素体を読み込めませんでした。ページを読み込み直してください。'; bad.hidden = false; });
$('slot').innerHTML = PARTS.map((id) => `<button data-slot="${id}">${slotOf(id).name}</button>`).join('');
function wear() {
  const hand = /hand/.test(look.slot), s = slotOf(look.slot); for (const b of $('slot').children) b.setAttribute('aria-pressed', b.dataset.slot === look.slot); for (const b of $('sex').children) b.setAttribute('aria-pressed', b.dataset.sex === look.sex); for (const b of $('grip').children) b.setAttribute('aria-pressed', (b.dataset.grip === 'glove') === look.glove);
  $('gripRow').hidden = !hand; $('hair').hidden = look.slot !== 'head'; $('hair').textContent = look.bald ? '髪を出す' : '髪をかくす'; if (!man) return;
  for (const k in bodies) { bodies[k].visible = k === look.sex; bodies[k].children.forEach((c) => { if (c.name.startsWith('hair')) c.visible = !(look.bald && look.slot === 'head'); }); }
  held.matrix.set(...man[look.sex].attach[hand && look.glove ? s.gloveAttach : s.attach].flat()); held.updateMatrixWorld(true); effect?.settle();
}
$('slot').onclick = (e) => { const k = e.target.dataset.slot; if (k) { look.slot = k; wear(); home(); } }; $('sex').onclick = (e) => { const k = e.target.dataset.sex; if (k) { look.sex = k; wear(); } }; $('grip').onclick = (e) => { const k = e.target.dataset.grip; if (k) { look.glove = k === 'glove'; wear(); } }; $('hair').onclick = () => { look.bald = !look.bald; wear(); };

// ---- 装備
const gear = new THREE.Group(), plain = () => new THREE.MeshLambertMaterial({ color: '#e8d9b0' }); // 面は、元素メーカーと同じく表だけを描く（窓の奥だけ黒い剣などは、裏も描くと中が隠れる）
 held.add(gear); let mesh = null, form = null, map = null, effect = null, playing = true, shown = true;
const ZERO = { len: 0, x: 0, y: 0, z: 0, a: 0, b: 0, c: 0 }, fit = { ...ZERO }; let side = 1; // 手で合わせた分。len 0＝ファイルのままの大きさ。side：正面から見て、左右が X（1）か Z（0）か
const span = () => Math.max(...form.hi.map((v, i) => v - form.lo[i]));
function seat() { // 形のまん中を軸に回し、大きさは、ファイルの原点（握る所）を軸に変える
  if (!form) return; const k = fit.len ? fit.len / span() : 1, R = Math.PI / 180, mid = new THREE.Vector3(...form.hi.map((v, i) => (v + form.lo[i]) / 2)), q = new THREE.Quaternion().setFromEuler(side ? new THREE.Euler(fit.c * R, fit.b * R, -fit.a * R, 'YXZ') : new THREE.Euler(fit.a * R, fit.b * R, -fit.c * R, 'YXZ'));
  gear.scale.setScalar(k); gear.quaternion.copy(q); gear.position.copy(mid).multiplyScalar(k).sub(mid.clone().multiplyScalar(k).applyQuaternion(q)).add(side ? new THREE.Vector3(fit.x, fit.y, fit.z) : new THREE.Vector3(fit.z, fit.y, -fit.x)); gear.updateMatrixWorld(true);
  const len = fit.len || span(); for (const n of Object.keys(ZERO)) { const v = n === 'len' ? len : fit[n]; $(`f_${n}`).value = v; $(`o_${n}`).textContent = 'abc'.includes(n) ? `${Math.round(v)}°` : `${v.toFixed(1)}cm`; } $('len').textContent = `${len.toFixed(1)}cm`; }
function skin() { if (!mesh) return; if (mesh.material !== back?.material) back?.material.dispose(); mesh.material.dispose(); mesh.material = map ? new THREE.MeshLambertMaterial({ map, alphaTest: 0.5 }) : plain(); dig(); }

// ---- 装備の中（窓）：完全に透ける／黒。黒い面は、稲妻などのうしろに回るように、奥行きを書き込まない
let back = null, plate = null, alpha = null, inside = '', hollow = null; const BLACK = new THREE.MeshBasicMaterial({ color: '#000000', depthWrite: false });
function dig() { // 窓をさがし直す。ファイルを読んだ直後は、ファイルのままの見た目にする
  for (const o of [back, plate]) if (o) { o.geometry.dispose(); o.removeFromParent(); } back = plate = null; hollow = findHollow(form, alpha); inside = ''; mesh.geometry.setIndex(null); mesh.geometry.setDrawRange(0, form.triangles * 3);
  if (hollow) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(hollow.plate, 3)); plate = new THREE.Mesh(g, BLACK); plate.renderOrder = 1; gear.add(plate);
    if (hollow.own) { const keep = [], rest = []; for (let t = 0; t < form.triangles; t += 1) (hollow.own[t] ? rest : keep).push(t * 3, t * 3 + 1, t * 3 + 2); mesh.geometry.setDrawRange(0, Infinity); mesh.geometry.setIndex(keep); const b = new THREE.BufferGeometry(); for (const n of ['position', 'normal', 'uv']) b.setAttribute(n, mesh.geometry.attributes[n]); b.setIndex(rest); back = new THREE.Mesh(b, mesh.material); gear.add(back); } else inside = 'clear'; }
  hole(); }
function hole() { if (back) back.visible = !inside; if (plate) plate.visible = inside === 'black'; for (const b of $('inside').children) { b.disabled = !hollow; b.setAttribute('aria-pressed', b.dataset.in === inside || (!inside && !!hollow && b.dataset.in === 'black')); } $('noHole').hidden = !!hollow; $('insideRow').hidden = !mesh; }
$('inside').onclick = (e) => { const k = e.target.dataset.in; if (k && hollow) { inside = k; hole(); } };
const below = () => stage.querySelector('.stage-tools').offsetHeight + 14; // 下のボタンの高さ。その分だけ、上に寄せて映す
// 全体（素体と装備）か、装備だけを大きく映す
function frame(list, dir, room) { // 見る向きから、形の端を測って、枠いっぱいに入れる
  const out = new THREE.Vector3(...dir).normalize(), right = new THREE.Vector3(0, 1, 0).cross(out).normalize(), up = out.clone().cross(right), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], v = new THREE.Vector3(); scene.updateMatrixWorld(true);
  for (const o of list) { const P = o.geometry.attributes.position, step = Math.max(1, Math.floor(P.count / 20000)); for (let i = 0; i < P.count; i += step) { v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld); [right, up, out].forEach((a, k) => { const x = v.dot(a); if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }); } } if (lo[0] > hi[0]) return;
  const half = Math.tan((camera.fov * Math.PI) / 360), free = 1 - below() / stage.clientHeight, d = Math.max((hi[1] - lo[1]) / 2 / half / free, (hi[0] - lo[0]) / 2 / half / camera.aspect) * room + (hi[2] - lo[2]) / 2;
  ctl.target.set(0, 0, 0); [right, up, out].forEach((a, k) => ctl.target.addScaledVector(a, (lo[k] + hi[k]) / 2)); camera.position.copy(ctl.target).addScaledVector(out, d); ctl.minDistance = 2; ctl.maxDistance = 150; ctl.update(); }
const DIR = () => (look.slot === 'back' || look.slot === 'shoulder' ? [-0.45, 0.16, -1] : [-0.42, 0.16, 1]);
function home() { if (!man) return; frame([...bodies[look.sex].children, ...(mesh ? [mesh] : [])], DIR(), 1.12); }
function near() { if (!mesh) return; frame([mesh], DIR(), 1.12); }
$('near').onclick = near;
$('home').onclick = home;
$('fit').oninput = (e) => { const k = e.target.dataset.fit; if (k) { fit[k] = +e.target.value; seat(); } };
$('asis').onclick = () => { Object.assign(fit, ZERO); seat(); home(); };

// テクスチャの、透けている所だけを取り出す（行は下から上）
function veil(b) { const k = Math.min(1, 1024 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k)); const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(b, 0, 0, c.width, c.height); const d = x.getImageData(0, 0, c.width, c.height).data, a = new Uint8Array(c.width * c.height); for (let i = 0; i < a.length; i += 1) a[i] = d[i * 4 + 3]; return a.some((v) => v < 128) ? { w: c.width, h: c.height, a } : null; }

// ---- 3つのファイル
const KIND = [['fbx', /\.fbx$/i], ['tex', /\.(png|jpe?g|webp)$/i], ['set', /\.json$/i]], kindOf = (f) => KIND.find(([, r]) => r.test(f.name))?.[0] || (f.type.startsWith('image/') ? 'tex' : ''), turnOf = { fbx: 0, tex: 0, set: 0 };
const LOAD = {
  async fbx(f, fresh) { const m = await readFBX(f); if (!fresh()) return; form = m; const g = new THREE.BufferGeometry(); for (const [n, a, k] of [['position', m.positions, 3], ['normal', m.normals, 3], ['uv', m.uvs, 2]]) g.setAttribute(n, new THREE.BufferAttribute(a, k)); if (mesh) { mesh.geometry.dispose(); mesh.material.dispose(); mesh.removeFromParent(); } mesh = new THREE.Mesh(g, plain()); gear.add(mesh); Object.assign(fit, ZERO); side = +(m.hi[0] - m.lo[0] >= m.hi[2] - m.lo[2]);
    const n = span(), odd = n > 40 || n < 1.5; $('f_len').min = Math.min(2, n); $('f_len').max = Math.max(30, Math.ceil(n)); if (odd) fit.len = 14; // 元素メーカー用の大きさ（長くても20cm）と、かけ離れている
    skin(); $('far').hidden = !odd; $('fit').open = odd; seat(); home(); $('tri').textContent = m.triangles.toLocaleString(); if (!m.hasUV) throw new LoadError('この3Dファイルには、画像を貼る位置の情報がありません。テクスチャは正しく表示されません。'); },
  async tex(f, fresh) { let b; try { b = await createImageBitmap(f, { imageOrientation: 'flipY', premultiplyAlpha: 'none' }); } catch { throw new LoadError('画像を読み込めませんでした。PNG・JPG・WebPの画像を選んでください。'); } if (!fresh()) return; const top = renderer.capabilities.maxTextureSize, t = new THREE.Texture(b); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; map?.dispose(); map = t; alpha = veil(b); skin(); $('px').textContent = `${b.width}×${b.height}`; if (Math.max(b.width, b.height) > top) throw new LoadError('画像が大きすぎて、この端末では表示できません。'); },
  async set(f, fresh) { const j = await readEffect(f), e = await createEffect(j); if (!fresh()) { e.free(); return; } effect?.free(); effect = e; e.group.visible = shown; held.add(e.group); held.updateMatrixWorld(true); e.settle(); $('fx').textContent = j.name; },
};
async function take(files) {
  bad.hidden = true; const got = new Map(), errs = []; for (const f of files) { const k = kindOf(f); if (!k) errs.push('使えないファイルがありました。FBX・画像・JSONのファイルを選んでください。'); else if (got.has(k)) errs.push('同じ種類のファイルが2つ以上ありました。1つずつ選んでください。'); else got.set(k, f); }
  await Promise.all([...got].map(async ([k, f]) => { const me = (turnOf[k] += 1), li = document.querySelector(`[data-kind=${k}]`), fresh = () => me === turnOf[k]; li.classList.add('busy'); try { await LOAD[k](f, fresh); if (fresh()) { li.classList.add('has'); li.querySelector('.got').textContent = f.name; } } catch (e) { if (fresh()) errs.push(e instanceof LoadError ? e.message : 'ファイルを読み込めませんでした。もう一度お試しください。'); if (!(e instanceof LoadError)) console.error(e); } finally { if (fresh()) li.classList.remove('busy'); } }));
  tell(); if (errs.length) { bad.textContent = errs[0]; bad.hidden = false; }
}
function tell() { const left = [[mesh, '3Dファイル'], [map, 'テクスチャ'], [effect, '設定ファイル']].filter(([x]) => !x).map(([, n]) => n); msg.hidden = !!(mesh || effect); $('info').hidden = !(mesh || map || effect); for (const [x, ids] of [[mesh, ['tri', 'len']], [map, ['px']], [effect, ['fx']]]) for (const i of ids) { $(i).hidden = !x; $(i).previousElementSibling.hidden = !x; } $('fit').hidden = !mesh; $('near').disabled = !mesh; $('play').disabled = $('glow').disabled = !effect; stage.dataset.left = left.length; }
for (const i of document.querySelectorAll('input[type=file]')) i.onchange = () => { const f = [...i.files]; i.value = ''; if (!f.length) return; const k = i.closest('li')?.dataset.kind; if (k && kindOf(f[0]) !== k) { bad.textContent = { fbx: 'ここには、FBX形式の3Dファイルを選んでください。', tex: 'ここには、PNG・JPG・WebPの画像を選んでください。', set: 'ここには、JSON形式の設定ファイルを選んでください。' }[k]; bad.hidden = false; return; } take(f); };
for (const n of ['dragenter', 'dragover']) addEventListener(n, (e) => { e.preventDefault(); $('drop').classList.add('over'); }); for (const n of ['dragleave', 'drop']) addEventListener(n, (e) => { e.preventDefault(); if (n === 'drop' || !e.relatedTarget) $('drop').classList.remove('over'); }); addEventListener('drop', (e) => { const f = [...e.dataTransfer.files]; if (f.length) take(f); });
$('play').onclick = () => { playing = !playing; $('play').textContent = playing ? '止める' : '動かす'; };
$('glow').onclick = () => { shown = !shown; if (effect) effect.group.visible = shown; $('glow').textContent = shown ? 'エフェクトを消す' : 'エフェクトを出す'; $('glow').setAttribute('aria-pressed', shown); };

// ---- 描く
const size = () => { const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return; renderer.setSize(w, h); camera.aspect = w / h; camera.setViewOffset(w, h, 0, below() / 2, w, h); }; new ResizeObserver(size).observe(stage); size(); let last = 0;
renderer.setAnimationLoop((now) => { const dt = Math.min(0.1, (now - last) / 1000); last = now; backdrop(now); ctl.update(); camera.updateMatrixWorld(); if (effect && shown) { if (playing) effect.step(dt); effect.draw(camera); } renderer.render(scene, camera); });
tell();
