// 素体と装備の3D表示
import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { loadAsset, loadMannequin, bakeMesh, bakePoint } from './assets.js';
import { WEAR, wearSlot, faceDir, bendWear } from './wear.js';
import { frameOf } from './stickers.js';
import { dressed, repainted } from './join.js';
import { SLOTS, slotOf, heldAs } from './data.js';
import { BASICS } from './basics.js';
import { GEAR } from './gear.js';

const HOME = [0, 7.6, 0, 39]; // 帽子や長い武器まで入る距離

function toGeometry(m) {
  const g = new THREE.BufferGeometry(), pos = new Float32Array(m.index.length * 3);
  m.index.forEach((v, i) => { for (let k = 0; k < 3; k += 1) pos[i * 3 + k] = m.positions[v * 3 + k]; });
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(m.normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(m.uvs, 2));
  return g;
}
const texture = (canvas) => { const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
function lights(scene) {
  scene.add(new THREE.HemisphereLight('#ffffff', '#7d86a8', 2.3));
  const d = new THREE.DirectionalLight('#fff6e6', 1.7); d.position.set(-8, 16, 14); scene.add(d);
  return d;
}

// ブロックを直すとき：色なしの表示と、選んだブロックの色づけ。look = { bare: 色なし, glow: (頂点の番号) => 0〜1 }
function dressUp(geo, baked, a, look) {
  if (!look) return new THREE.MeshLambertMaterial({ map: texture(a.canvas), alphaTest: 0.5, side: THREE.DoubleSide });
  const col = new Float32Array(baked.index.length * 3); baked.index.forEach((v, i) => { const g = look.glow ? look.glow(v) : 0; col[i * 3] = 1 - g * 0.72; col[i * 3 + 1] = 1 - g * 0.12; col[i * 3 + 2] = 1; }); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return new THREE.MeshLambertMaterial({ ...(look.bare ? { color: '#d5dae4' } : { map: texture(a.canvas), alphaTest: 0.5 }), vertexColors: true, side: THREE.DoubleSide });
}

// onTap(部位, { f, b, right }) … 装備をタップした場所（三角形の番号と重心座標）と、画面の右向き
// onTurn … 指やマウスで向きを変えたとき
export async function createViewer(host, onTap, onTurn) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.domElement.setAttribute('role', 'img'); renderer.domElement.setAttribute('aria-label', '装備を付けた素体の3D表示');
  host.append(renderer.domElement);
  const scene = new THREE.Scene(); lights(scene);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(6.4, 64), new THREE.MeshBasicMaterial({ color: '#03201a', transparent: true, opacity: 0.6 }));
  disc.rotation.x = -Math.PI / 2; disc.position.y = -0.02;
  const ring = new THREE.Mesh(new THREE.RingGeometry(6.3, 6.45, 96), new THREE.MeshBasicMaterial({ color: '#3dffb4', transparent: true, opacity: 0.55 }));
  ring.rotation.x = -Math.PI / 2; scene.add(disc, ring);

  const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 300);
  const ctl = new OrbitControls(camera, renderer.domElement);
  ctl.enablePan = false; ctl.minDistance = 8; ctl.maxDistance = 60; ctl.enableDamping = true;

  const man = await loadMannequin(), bodies = {}, bodyMat = new THREE.MeshLambertMaterial({ color: '#c9ced9' });
  for (const sex of ['female', 'male']) {
    const g = new THREE.Group();
    for (const p of man[sex].parts) {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3)); geo.setIndex(p.index); geo.computeVertexNormals();
      const part = new THREE.Mesh(geo, bodyMat); part.name = p.name; g.add(part);
    }
    scene.add(g); bodies[sex] = g;
  }
  const holders = {};
  for (const s of SLOTS) if (!s.soon) { const h = new THREE.Group(); h.matrixAutoUpdate = false; scene.add(h); holders[s.id] = h; }

  let alone = null; // { id, back: もとのカメラ, r: 大きさ, c: まん中, dir: 見ている向き, top: 上の帯の高さ }
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let goal = null, sex = 'female', token = 0;
  const shown = {}; // いま表示している装備の頂点（タップした場所を調べるため）
  const wide = () => Math.max(1, 1 / camera.aspect * 0.82); // 縦長の画面では少し離れて、全身を収める
  function look([x, y, z, d], behind, now) {
    const target = new THREE.Vector3(x, y, z), dir = new THREE.Vector3(behind ? -0.45 : -0.42, 0.16, behind ? -1 : 1).normalize();
    goal = { target, pos: target.clone().addScaledVector(dir, d * wide()) };
    if (now || still) { ctl.target.copy(goal.target); camera.position.copy(goal.pos); goal = null; }
  }
  let from = null; const aim = () => camera.position.clone().sub(ctl.target).normalize();
  ctl.addEventListener('start', () => { goal = null; if (alone) alone.whole = false; from = aim(); });
  ctl.addEventListener('end', () => { if (from && from.angleTo(aim()) > 0.05) onTurn?.(); from = null; });
  // 指やマウスを動かさずに離したときだけ、タップとみなす（回す操作と分けるため）
  const cv = renderer.domElement; let down = null;
  cv.addEventListener('pointerdown', (e) => { down = e.isPrimary ? [e.clientX, e.clientY, e.timeStamp] : null; });
  cv.addEventListener('pointerup', (e) => { if (down && e.isPrimary && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 8 && e.timeStamp - down[2] < 600) { const r = cv.getBoundingClientRect(); const h = hit(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2); if (h) onTap?.(h.id, h); } down = null; });
  const ray = new THREE.Raycaster();
  function hit(x, y, only) {
    scene.updateMatrixWorld(); camera.updateMatrixWorld(); ray.setFromCamera(new THREE.Vector2(x, y), camera);
    const list = Object.keys(shown).filter((id) => !only || id === only).map((id) => holders[id].children[0]), h = ray.intersectObjects(list, false)[0]; if (!h) return null;
    const id = Object.keys(shown).find((k) => holders[k].children[0] === h.object), { positions: P, index: I } = shown[id], inv = holders[id].matrixWorld.clone().invert(), p = h.point.clone().applyMatrix4(inv), f = h.faceIndex;
    const v = [0, 1, 2].map((k) => new THREE.Vector3(P[I[f * 3 + k] * 3], P[I[f * 3 + k] * 3 + 1], P[I[f * 3 + k] * 3 + 2])), w = THREE.Triangle.getBarycoord(p, ...v, new THREE.Vector3()); if (!w) return null;
    return { id, f, b: [w.y, w.z], at: h.point.clone(), dist: h.distance, ...Object.fromEntries([['right', [1, 0, 0]], ['up', [0, 1, 0]], ['out', [0, 0, 1]]].map(([k, d]) => [k, new THREE.Vector3(...d).transformDirection(camera.matrixWorld).transformDirection(inv).toArray()])) };
  }
  // 画面から見えている、装備のまん中あたりをさがす
  function center(id) {
    if (!shown[id]) return null; scene.updateMatrixWorld(); camera.updateMatrixWorld();
    const m = holders[id].children[0]; m.geometry.computeBoundingBox(); const c = m.geometry.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(holders[id].matrixWorld).project(camera);
    for (let r = 0; r < 0.9; r += 0.03) for (let k = 0; k < (r ? 14 : 1); k += 1) { const h = hit(c.x + Math.cos(k * 0.45) * r, c.y + Math.sin(k * 0.45) * r, id); if (h) return h; }
    return null;
  }
  // ---- 装備だけを大きく映す（囲む・消す・合わせるあいだ）----
  const DIRS = { front: [1, 0, 0], back: [-1, 0, 0], right: [0, 0, -1], left: [0, 0, 1], top: [0.001, 1, 0], under: [0.001, -1, 0] };
  const fronts = {}; // 服の正面の向き
  const kinds = {}; // 部位ごとの、武器の種類
  // 正面が +X、上が +Y を向くように立てる（装備の座標では、武器は +X、盾は斜め上、頭と肩は +Z、背中は −Z が正面）
  function upright(id) { const w = kinds[id], hand = id === 'rhand' || id === 'lhand', [f, u] = fronts[id] ? [fronts[id], [0, 1, 0]] : w === 'Shield' ? [[0.47, 0.883, 0], [0, 0, -1]] : w === 'Bag' ? BAG_VIEW : hand && w !== 'Glove' ? [[1, 0, 0], [0, 1, 0]] : [[0, 0, id === 'back' ? -1 : 1], [0, 1, 0]], F = new THREE.Vector3(...f), U = new THREE.Vector3(...u), S = F.clone().cross(U); return new THREE.Matrix4().set(F.x, F.y, F.z, 0, U.x, U.y, U.z, 0, S.x, S.y, S.z, 0, 0, 0, 0, 1); }
  function dress() { // 素体・床・ほかの装備を隠す
    const on = !!alone; disc.visible = ring.visible = !on; for (const k in bodies) bodies[k].visible = !on && k === sex; for (const k in holders) { holders[k].visible = !on || k === alone.id; const at = holders[k].userData.at; if (at) { if (on && k === alone.id) holders[k].matrix.copy(upright(k)); else holders[k].matrix.copy(at); holders[k].matrixWorldNeedsUpdate = true; } }
    if (on) { camera.setViewOffset(host.clientWidth, host.clientHeight, 0, -(alone.top - 48) / 2, host.clientWidth, host.clientHeight); } else camera.clearViewOffset(); // 上の帯と下のボタンに隠れないように、少しずらす
  }
  function stand(dir, whole) {
    const a = alone, m = holders[a.id].children[0]; if (!m) return; scene.updateMatrixWorld(); m.geometry.computeBoundingSphere(); const b = m.geometry.boundingSphere, c = b.center.clone().applyMatrix4(m.matrixWorld);
    let d = camera.position.distanceTo(ctl.target); if (whole) { ctl.target.copy(c); const free = Math.max(0.4, (host.clientHeight - a.top - 48) / host.clientHeight); d = (b.radius / Math.tan((camera.fov * Math.PI) / 360)) * 1.05 / Math.min(free, camera.aspect); }
    if (whole) a.whole = true; if (dir) a.dir = dir; const v = new THREE.Vector3(...(DIRS[a.dir] || a.dir)); ctl.minDistance = 3.5; goal = null; camera.position.copy(ctl.target).addScaledVector(v.normalize(), d); ctl.update(); if (whole) mark();
  }
  // 形の大きさが変わったとき、見ている向きのまま、全体が入る距離に直す
  let fitSoon = false;
  function refit() {
    const a = alone, m = a?.fit && holders[a.id].children[0]; if (!m || Math.abs(camera.position.distanceTo(ctl.target) / a.fit.d - 1) > 0.05 || ctl.target.distanceTo(a.fit.t) > 0.3) return; // 自分で拡大しているときは、そのまま
    const v = camera.position.clone().sub(ctl.target).normalize(); scene.updateMatrixWorld(); m.geometry.computeBoundingSphere(); const b = m.geometry.boundingSphere, free = Math.max(0.4, (host.clientHeight - a.top - 48) / host.clientHeight);
    ctl.target.copy(b.center).applyMatrix4(m.matrixWorld); camera.position.copy(ctl.target).addScaledVector(v, (b.radius / Math.tan((camera.fov * Math.PI) / 360)) * 1.05 / Math.min(free, camera.aspect)); ctl.update(); mark();
  }
  function mark() { alone.fit = { d: camera.position.distanceTo(ctl.target), t: ctl.target.clone() }; }
  function solo(id, top = 0) {
    if (!id) { if (!alone) return; const { back } = alone; alone = null; ctl.enablePan = ctl.zoomToCursor = false; ctl.minDistance = 8; ctl.target.copy(back.t); camera.position.copy(back.p); goal = null; dress(); return; }
    const first = alone?.id !== id, moved = !first && alone.whole && Math.abs(alone.top - top) > 4; if (first) { alone = { id, back: alone?.back || { t: (goal?.target || ctl.target).clone(), p: (goal?.pos || camera.position).clone() }, dir: 'front' }; }
    alone.top = top; ctl.enablePan = ctl.zoomToCursor = true; dress(); if (first) stand('front', true); else if (moved) stand(null, true);
  }
  // 押した所を、まん中に大きく映す
  function closer(h) { alone.whole = false; const p = h.at.clone(); if (kinds[alone.id] && !['Shield', 'Glove', 'Bag'].includes(kinds[alone.id])) { const m = holders[alone.id].children[0]; m.geometry.computeBoundingBox(); const c = m.geometry.boundingBox.getCenter(new THREE.Vector3()); p.x = c.x; p.z = c.z; } const v = camera.position.clone().sub(ctl.target), r = holders[alone.id].children[0].geometry.boundingSphere.radius; ctl.target.copy(p); camera.position.copy(p).addScaledVector(v.clone().normalize(), Math.max(ctl.minDistance, Math.min(v.length(), r * 1.7))); ctl.update(); }

  const fit = () => { const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); if (alone) { dress(); if (alone.whole) stand(null, true); } };
  new ResizeObserver(fit).observe(host); fit(); look(HOME, false, true);
  renderer.setAnimationLoop(() => {
    if (goal) {
      ctl.target.lerp(goal.target, 0.12); camera.position.lerp(goal.pos, 0.12);
      if (camera.position.distanceTo(goal.pos) < 0.02) goal = null;
    }
    ctl.update(); renderer.render(scene, camera);
  });

  return {
    center, solo, closer, refit: () => { fitSoon = true; },
    repaint: (id, canvas) => { const h = holders[id], w = h.userData.worn, m = (w ? h.children[1] : h.children[0])?.material.map; if (m) { m.image = w ? repainted(w, canvas) : canvas; m.needsUpdate = true; } }, // 消しゴムが塗っている画像を、そのまま映す
    turn: (dir) => (dir ? stand(dir) : stand(null, true)),
    // 装備の、この向きの面を正面から見る（v：装備の座標での向き）
    face(id, it, v) { const o = bakePoint(it, [0, 0, 0]), d = new THREE.Vector3(...bakePoint(it, v).map((x, k) => x - o[k])).transformDirection(holders[id].matrix); if (Math.abs(d.y) > 0.999) d.x += 0.02; stand(d.toArray(), true); },
    // 画面で、装備が見えている範囲 [左, 上, 幅, 高さ]（px）
    bounds(id) {
      scene.updateMatrixWorld(); camera.updateMatrixWorld(); const m = holders[id].children[0]; if (!m) return null; const P = m.geometry.attributes.position, v = new THREE.Vector3(), xs = [], ys = [];
      for (let i = 0; i < P.count; i += 1) { v.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld).project(camera); xs.push(v.x); ys.push(v.y); }
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), W = host.clientWidth / 2, H = host.clientHeight / 2; return [(x0 + 1) * W, (1 - y1) * H, (x1 - x0) * W, (y1 - y0) * H];
    },
    // 見ている場所を覚えておき、あとで同じ見え方に戻す
    pose: (p) => { if (p) { goal = null; alone.whole = false; ctl.target.fromArray(p, 0); camera.position.fromArray(p, 3); ctl.update(); } return [...ctl.target.toArray(), ...camera.position.toArray()].map((x) => Number(x.toFixed(3))); },
    // 囲む・消すあいだは、回す操作を止める
    hold: (on) => { ctl.enabled = !on; },
    // 画面の場所（0〜1）にある、装備の点。brush は画面の高さに対する太さ → 装備の座標での半径
    touch: (x, y, id, brush = 0) => { const h = hit(x * 2 - 1, 1 - y * 2, id); return h && { ...h, r: brush * h.dist * Math.tan((camera.fov * Math.PI) / 360) * 2 }; },
    // いまの見え方を、装備の座標から画面への変換として取り出す
    lens(id, it) {
      scene.updateMatrixWorld(); camera.updateMatrixWorld(); const o = bakePoint(it, [0, 0, 0]), c = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((e) => bakePoint(it, e).map((v, k) => v - o[k]));
      const own = new THREE.Matrix4().set(c[0][0], c[1][0], c[2][0], o[0], c[0][1], c[1][1], c[2][1], o[1], c[0][2], c[1][2], c[2][2], o[2], 0, 0, 0, 1).premultiply(holders[id].matrixWorld), m = own.clone().premultiply(camera.matrixWorldInverse).premultiply(camera.projectionMatrix);
      return { M: m.transpose().toArray(), eye: camera.position.clone().applyMatrix4(own.invert()).toArray(), asp: camera.aspect };
    },
    shot(size = 240) { renderer.render(scene, camera); const s = renderer.domElement, k = Math.min(s.width, s.height), c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d'); x.fillStyle = '#1d4676'; x.fillRect(0, 0, size, size); x.drawImage(s, (s.width - k) / 2, (s.height - k) / 2, k, k, 0, 0, size, size); return c.toDataURL('image/webp', 0.8); },
    // 選んだ装備を全部付けた姿の画像。素体は入らない。画面でかくしている装備も写す
    async outfit(state, ids, size = 640) {
      const list = []; for (const id of ids) { const it = state.items[id], a = await dressed(it, id), s = slotOf(id); list.push({ mesh: bakeMesh(a.mesh, it), canvas: a.canvas, at: s.wear ? null : man[state.sex].attach[it.weapon === 'Glove' ? s.gloveAttach : s.attach] }); }
      return group(list, size);
    },
    home: () => look(HOME), focus: (id) => { const s = slotOf(id); if (s?.focus) look(s.focus, s.behind); },
    async update(state) {
      const mine = ++token;
      sex = state.sex;
      const bald = !!(state.items.head?.noHair && state.items.head.visible);
      for (const k in bodies) { bodies[k].visible = k === sex; bodies[k].children.forEach((c) => { if (c.name.startsWith('hair')) c.visible = !bald; else if (c.name.startsWith('face')) c.visible = true; }); }
      await Promise.all(['body', 'leg'].map(async (id) => { fronts[id] ||= await faceDir(id); }));
      const ready = await Promise.all(Object.entries(state.items).map(async ([id, it]) => [id, it, await dressed(it, id)]));
      if (mine !== token) return; // もっと新しい更新が来ていたら、古い結果は使わない
      for (const h of Object.values(holders)) { h.children.forEach((c) => { c.geometry.dispose(); c.material.map?.dispose(); c.material.dispose(); }); h.clear(); }
      for (const k in shown) delete shown[k];
      for (const [id, it, a] of ready) {
        kinds[id] = heldAs(it);
        if ((!it.visible && id !== alone?.id) || (state.act && state.slot === 'body' && /hand|shoulder/.test(id))) continue; // 腕を動かして見る間は、手と肩の装備をどける
        const s = slotOf(id), at = s.wear ? [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]] : man[sex].attach[it.weapon === 'Glove' ? s.gloveAttach : s.attach];
        const w = a.from && !(id === state.slot && state.look) ? a : null, b = a.from || a; holders[id].userData.worn = w; // w：小物まで付けた姿　b：装備だけの姿（押した所を調べるのは、いつもこちら）
        const skin = s.wear && b.mesh; if (s.wear && !skin?.bi) continue; // 服の形でないものは着せない（素体の服を残す）
        if (mine !== token) return;
        holders[id].matrix.set(...at.flat()); holders[id].userData.at = holders[id].matrix.clone();
        const st = id === state.slot && it.stickers?.[state.pick]; holders[id].matrixWorldNeedsUpdate = true;
        const bend = async (m) => { const k = bakeMesh(m, it); return skin && state.act && id === state.slot ? bendWear(k, m, id, state.act) : k; }, baked = await bend(b.mesh), full = w && await bend(w.mesh); if (mine !== token) return; shown[id] = { positions: baked.positions, index: b.mesh.index };
        const geo = toGeometry(baked); holders[id].add(new THREE.Mesh(geo, dressUp(geo, baked, b, id === state.slot ? state.look : null)));
        if (w) { const g = toGeometry(full); holders[id].children[0].visible = false; holders[id].add(new THREE.Mesh(g, dressUp(g, full, w, null))); }
        const pin = id === state.slot && state.look?.pin; if (pin) { // 角度を変えるときの軸の印
          for (const [r, c, o] of [[0.013, '#071425', 5], [0.0085, '#3ee8ff', 6]]) { const b = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: c, depthTest: false, transparent: true })); b.position.set(...bakePoint(it, pin)); b.scale.setScalar(r * 15); b.renderOrder = o; holders[id].add(b); }
        }
        if (st && !st.lens) { // 選んでいる画像のまわりに枠を出す（書き出しには入らない）
          const fr = frameOf(b.mesh, st), q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => new THREE.Vector3(...bakePoint(it, fr.c.map((v, k) => v + ((fr.X[k] * x + fr.Y[k] * y) * fr.size) / 2 + fr.n[k] * 0.08))));
          const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(q), new THREE.LineBasicMaterial({ color: '#3ee8ff', depthTest: false, transparent: true })); line.renderOrder = 5; holders[id].add(line);
        }
      }
      // 頭を装備と入れ替える：装備が実際に見えているときだけ、素体の髪と顔を引っこめる
      if (shown.head && state.items.head?.noHead) for (const k in bodies) bodies[k].children.forEach((c) => { if (/^(hair|face)/.test(c.name)) c.visible = false; });
      // 素体の服は、替わりの服が実際に着せられたときだけ引っこめる。外す・かくす・読み込めないときは、必ず元の服に戻る
      for (const k in bodies) bodies[k].children.forEach((c) => { const id = c.name.split('_')[0]; if (id === 'body' || id === 'leg') c.visible = !shown[id]; });
      // 身体・足を作っている間は、素体をまるごと（頭・髪・白い服を一緒に）はずして、装備だけを見せる。服だけをはずすことはしない。装備が見えていないときは、素体に戻る
      if ((state.slot === 'body' || state.slot === 'leg') && shown[state.slot] && !state.withBase) for (const k in bodies) bodies[k].visible = false;
      if (alone) dress();
      if (fitSoon) { fitSoon = false; refit(); }
    },
  };
}

const BAG_VIEW = [[0.96926, -0.10203, -0.22387], [-0.16764, 0.39212, -0.90451]]; // 手さげ：左手の向きで見た、外側と上
// 一覧用の小さな画像を作る（3D本体を並べず、画像だけを見せる）
let thumbR;
const pics = new Map();
export function thumbnail(id, size = 220) { const k = `${id}|${size}`; if (!pics.has(k)) pics.set(k, draw(id, size)); return pics.get(k); }
// 作った装備だけを、枠いっぱいに写した画像（素体は入らない。背景は透明）
export function portrait(mesh, canvas, slot, weapon, size = 640, front = null) {
  thumbR ||= new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  thumbR.setSize(size, size);
  const scene = new THREE.Scene(), hand = slot === 'rhand' || slot === 'lhand', blade = hand && !['Shield', 'Glove', 'Bag'].includes(weapon); lights(scene);
  const geo = toGeometry(mesh), mat = new THREE.MeshLambertMaterial({ map: texture(canvas), side: THREE.DoubleSide, alphaTest: 0.5 }); scene.add(new THREE.Mesh(geo, mat)); geo.computeBoundingSphere();
  // 正面から少しだけ斜めに見る。盾は上が −Z、武器は +X が正面で、刃先を左上に傾ける
  const { center: c, radius: r } = geo.boundingSphere, cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, r * 8 + 1);
  if (weapon === 'Shield') cam.up.set(0, 0, -1); if (weapon === 'Bag') cam.up.set(...BAG_VIEW[1]);
  const dir = front ? [front[0] - front[2] * 0.35, 0.12, front[2] + front[0] * 0.35] : weapon === 'Shield' ? [0.47, 0.883, 0.25] : weapon === 'Bag' ? [0.99, 0.28, -0.24] : blade ? [1, 0.12, 0.25] : [-0.5, 0.25, slot === 'back' || slot === 'shoulder' ? -1 : 1];
  cam.position.copy(c).addScaledVector(new THREE.Vector3(...dir).normalize(), r * 3 + 0.1); cam.lookAt(c); if (blade) cam.rotateZ(-0.6); cam.updateMatrixWorld();
  const box = new THREE.Box3(), v = new THREE.Vector3(), P = geo.attributes.position; for (let i = 0; i < P.count; i += 1) box.expandByPoint(v.fromBufferAttribute(P, i).applyMatrix4(cam.matrixWorldInverse));
  const x = (box.min.x + box.max.x) / 2, y = (box.min.y + box.max.y) / 2, h = Math.max(box.max.x - box.min.x, box.max.y - box.min.y) * 0.56; Object.assign(cam, { left: x - h, right: x + h, top: y + h, bottom: y - h }); cam.updateProjectionMatrix();
  thumbR.render(scene, cam); const url = thumbR.domElement.toDataURL('image/webp', 0.85);
  geo.dispose(); mat.map.dispose(); mat.dispose(); return url;
}
function group(list, size) {
  thumbR ||= new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); thumbR.setSize(size, size);
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 400), box = new THREE.Box3(), v = new THREE.Vector3(), all = []; lights(scene);
  for (const { mesh, canvas, at } of list) { const g = toGeometry(mesh); if (at) g.applyMatrix4(new THREE.Matrix4().set(...at.flat())); const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: texture(canvas), side: THREE.DoubleSide, alphaTest: 0.5 })); scene.add(m); all.push(m); }
  cam.position.set(-0.5, 0.2, 1).normalize().multiplyScalar(150); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
  for (const m of all) { const P = m.geometry.attributes.position; for (let i = 0; i < P.count; i += 1) box.expandByPoint(v.fromBufferAttribute(P, i).applyMatrix4(cam.matrixWorldInverse)); }
  const x = (box.min.x + box.max.x) / 2, y = (box.min.y + box.max.y) / 2, h = Math.max(box.max.x - box.min.x, box.max.y - box.min.y) * 0.54; Object.assign(cam, { left: x - h, right: x + h, top: y + h, bottom: y - h }); cam.updateProjectionMatrix();
  thumbR.render(scene, cam); const url = thumbR.domElement.toDataURL('image/webp', 0.85);
  for (const m of all) { m.geometry.dispose(); m.material.map.dispose(); m.material.dispose(); } return url;
}
async function draw(id, size) {
  const a = await loadAsset(id);
  if (WEAR.has(id)) return portrait(a.mesh, a.canvas, wearSlot(id), '', size, await faceDir(wearSlot(id)));
  thumbR ||= new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  thumbR.setSize(size, size);
  const scene = new THREE.Scene(); lights(scene);
  const geo = toGeometry(a.mesh || a.raw), mat = new THREE.MeshLambertMaterial({ map: texture(a.canvas), side: THREE.DoubleSide, alphaTest: 0.5 });
  scene.add(new THREE.Mesh(geo, mat)); geo.computeBoundingSphere();
  const { center: c, radius: r } = geo.boundingSphere, cam = new THREE.PerspectiveCamera(28, 1, 0.1, 200);
  const side = id === 'sword' || (BASICS.has(id) && !GEAR.has(id)); // 幅が Z の武器は、横から見る
  const dir = new THREE.Vector3(side ? -1 : -0.55, 0.25, id === 'back' || id === 'shoulder' || id === 'wings' || id === 'bcape' || id === 'bwing' || id === 'bpack' ? -1 : side ? 0.35 : 1).normalize();
  cam.position.copy(c).addScaledVector(dir, r * 4.1); cam.lookAt(c); if (side) cam.rotateZ(-0.6);
  thumbR.render(scene, cam);
  const url = thumbR.domElement.toDataURL('image/webp', 0.85);
  geo.dispose(); mat.map.dispose(); mat.dispose();
  return url;
}

// 軽くする前と後を並べて見せる。片方を回すと、もう片方も同じ向きになる
export function compare(hostA, hostB, { mesh, rich: image, src, from = [-0.35, 0.25, 1] }) { // from：はじめに見る向き
  const before = src ? new THREE.BufferGeometry() : toGeometry(mesh); if (!src) before.computeBoundingSphere(); else { // hostA が無いときは、できた形だけを見せる
  before.setAttribute('position', new THREE.BufferAttribute(src.pos, 3)); before.setAttribute('color', new THREE.BufferAttribute(Uint8Array.from(src.colors), 3, true));
  before.setIndex(new THREE.BufferAttribute(src.index, 1)); before.computeVertexNormals(); before.computeBoundingSphere();
  // 頂点カラーは明るさの扱いが画像と違うので、画面用の値に直す
  const col = before.attributes.color, lin = new Float32Array(col.count * 3), c0 = new THREE.Color();
  for (let i = 0; i < col.count; i += 1) { c0.setRGB(col.getX(i), col.getY(i), col.getZ(i), THREE.SRGBColorSpace); c0.toArray(lin, i * 3); }
  before.setAttribute('color', new THREE.BufferAttribute(lin, 3)); }
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512; canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(image), 512, 512), 0, 0);
  const { center: c, radius: r } = before.boundingSphere, cam = new THREE.PerspectiveCamera(28, 1, r / 50, r * 40), views = [];
  cam.position.copy(c).add(new THREE.Vector3(...from).normalize().multiplyScalar(r * 4.2));
  for (const [host, geo, mat] of [[hostA, before, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })], [hostB, toGeometry(mesh), new THREE.MeshLambertMaterial({ map: texture(canvas), side: THREE.DoubleSide })]].filter(([h]) => h)) {
    const re = new THREE.WebGLRenderer({ antialias: true, alpha: true }); re.setPixelRatio(Math.min(devicePixelRatio, 2)); host.append(re.domElement);
    const scene = new THREE.Scene(); lights(scene); scene.add(new THREE.Mesh(geo, mat));
    const ctl = new OrbitControls(cam, re.domElement); ctl.target.copy(c); ctl.enablePan = false; ctl.update();
    const size = () => re.setSize(host.clientWidth, host.clientHeight); const ob = new ResizeObserver(size); ob.observe(host); size();
    re.setAnimationLoop(() => { cam.aspect = host.clientWidth / host.clientHeight || 1; cam.fov = (Math.atan(Math.tan((14 * Math.PI) / 180) * Math.max(1, 0.75 / cam.aspect)) * 360) / Math.PI; cam.updateProjectionMatrix(); re.render(scene, cam); }); // たて長の枠でも、横がはみ出さないように
    views.push(() => { ob.disconnect(); re.setAnimationLoop(null); ctl.dispose(); geo.dispose(); mat.map?.dispose(); mat.dispose(); re.dispose(); re.forceContextLoss(); });
  }
  let open = true; return () => { if (open) views.forEach((f) => f()); open = false; };
}
